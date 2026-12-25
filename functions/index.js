import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { onDocumentCreated, onDocumentWritten } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { getMembershipActivityStatus, getMembershipActivityWindow } from "./membershipActivity.js";

initializeApp();

const auth = getAuth();
const db = getFirestore();
const ALLOWED_ROLES = new Set([
  "super_admin",
  "church_admin",
  "education_coordinator",
  "data_entry_officer",
  "read_only",
]);
const ALLOWED_ACCESS_LEVELS = new Set(["national", "regional", "branch"]);
const GHANA_REGIONS = new Set([
  "Greater Accra",
  "Ashanti",
  "Western",
  "Central",
  "Eastern A",
  "Eastern B",
  "Brong Ahafo (BA)",
  "Volta",
  "Outside Ghana",
]);

function accessLevelFromProfile(profile) {
  const explicit = profile.get("accessLevel");
  if (ALLOWED_ACCESS_LEVELS.has(explicit)) return explicit;
  const rawWorkspaceId = profile.get("workspaceId");
  const workspaceId = typeof rawWorkspaceId === "string" ? rawWorkspaceId : "";
  if (!workspaceId) return "national";
  const rawBranch = profile.get("branch");
  return typeof rawBranch === "string" && rawBranch.trim() ? "branch" : "regional";
}

async function resolveRegionalWorkspace(region, callerUid, ownerUid = callerUid, requestedName = "") {
  const existing = await db.collection("workspaces")
    .where("region", "==", region)
    .limit(1)
    .get();
  if (!existing.empty) {
    const workspace = existing.docs[0];
    return {
      id: workspace.id,
      name: typeof workspace.get("name") === "string" && workspace.get("name")
        ? workspace.get("name")
        : `${region} Region Workspace`,
    };
  }
  const workspaceRef = db.collection("workspaces").doc();
  const name = requestedName || `${region} Region Workspace`;
  await workspaceRef.set({
    id: workspaceRef.id,
    name,
    region,
    accessLevel: "regional",
    ownerUid,
    createdBy: callerUid,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { id: workspaceRef.id, name };
}

async function resolveRegisteredBranch(workspaceId, region, branchName) {
  let snapshot;
  try {
    snapshot = await db.collection("branches")
      .where("workspaceId", "==", workspaceId)
      .get();
  } catch (error) {
    console.error("Could not verify a branch assignment.", {
      code: error.code || "unknown",
    });
    throw new HttpsError("internal", "Could not verify the registered branch. Check the Cloud Function logs.");
  }
  const normalizedName = branchName.trim().toLowerCase();
  const branch = snapshot.docs.find((document) =>
    typeof document.get("name") === "string" &&
    document.get("name").trim().toLowerCase() === normalizedName &&
    document.get("region") === region,
  );
  return branch ? branch.get("name") : "";
}

async function recalculateMembershipActivityStatuses(memberIds, now = new Date()) {
  const ids = [...new Set(memberIds.filter((memberId) => typeof memberId === "string" && memberId))];
  if (!ids.length) return;
  const todayKey = now.toISOString().slice(0, 10);
  const activityWindow = getMembershipActivityWindow(todayKey);
  if (!activityWindow) return;
  const { from, to } = activityWindow;

  const memberSnapshots = await Promise.all(ids.map((memberId) => db.doc(`members/${memberId}`).get()));
  const membersByWorkspace = new Map();
  for (const snapshot of memberSnapshots) {
    if (!snapshot.exists) continue;
    const rawWorkspaceId = snapshot.get("workspaceId");
    const workspaceId = typeof rawWorkspaceId === "string" ? rawWorkspaceId : "";
    if (!membersByWorkspace.has(workspaceId)) membersByWorkspace.set(workspaceId, []);
    membersByWorkspace.get(workspaceId).push(snapshot);
  }
  if (!membersByWorkspace.size) return;

  const [attendanceSnapshot, financeSnapshot] = await Promise.all([
    db.collection("attendance_events").where("date", ">=", from).where("date", "<=", to).get(),
    db.collection("financial_transactions").where("date", ">=", from).where("date", "<=", to).get(),
  ]);
  const allAttendance = attendanceSnapshot.docs.map((document) => document.data());
  const allFinance = financeSnapshot.docs.map((document) => document.data());

  await Promise.all([...membersByWorkspace.entries()].map(async ([workspaceId, snapshots]) => {
    const settingsSnapshot = await db.doc(`church_settings/${workspaceId || "main"}`).get();
    const configuredCategories = settingsSnapshot.data()?.financeCategories;
    const financeCategories = new Map(
      Array.isArray(configuredCategories)
        ? configuredCategories.map((category) => [category.id, category])
        : [],
    );
    const inWorkspace = (record) => workspaceId
      ? record.workspaceId === workspaceId
      : !record.workspaceId;
    const attendanceEvents = allAttendance.filter(inWorkspace);
    const financialRecords = allFinance.filter(inWorkspace);

    await Promise.all(snapshots.map(async (memberSnapshot) => {
      const memberRef = memberSnapshot.ref;
      const calculatedStatus = getMembershipActivityStatus(
        memberSnapshot.id,
        attendanceEvents,
        financialRecords,
        financeCategories,
        to,
      );
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(memberRef);
        if (
          !current.exists ||
          current.get("membershipStatus") === "Left" ||
          current.get("membershipStatus") === calculatedStatus
        ) return;
        transaction.update(memberRef, { membershipStatus: calculatedStatus });
      });
    }));
  }));
}

function memberIdsFromAttendanceChange(event) {
  const memberIds = new Set();
  for (const snapshot of [event.data?.before, event.data?.after]) {
    if (snapshot?.exists) {
      Object.keys(snapshot.data()?.memberMarks || {}).forEach((memberId) => memberIds.add(memberId));
    }
  }
  return [...memberIds];
}

export const updateMembershipStatusFromAttendance = onDocumentWritten(
  { document: "attendance_events/{eventId}", region: "us-central1", maxInstances: 10 },
  async (event) => {
    await recalculateMembershipActivityStatuses(memberIdsFromAttendanceChange(event));
  },
);

export const updateMembershipStatusFromContribution = onDocumentWritten(
  { document: "financial_transactions/{transactionId}", region: "us-central1", maxInstances: 10 },
  async (event) => {
    const memberIds = [event.data?.before, event.data?.after]
      .filter((snapshot) => snapshot?.exists)
      .map((snapshot) => snapshot.data()?.memberId);
    await recalculateMembershipActivityStatuses(memberIds);
  },
);

export const initializeMembershipActivityStatus = onDocumentCreated(
  { document: "members/{memberId}", region: "us-central1", maxInstances: 10 },
  async (event) => {
    await recalculateMembershipActivityStatuses([event.params.memberId]);
  },
);

export const refreshMembershipActivityStatuses = onSchedule(
  {
    schedule: "0 3 * * *",
    timeZone: "Africa/Accra",
    region: "us-central1",
    maxInstances: 1,
    timeoutSeconds: 540,
  },
  async () => {
    const membersSnapshot = await db.collection("members").get();
    await recalculateMembershipActivityStatuses(membersSnapshot.docs.map((member) => member.id));
  },
);

export const createTeamUser = onCall(
  { region: "us-central1", maxInstances: 5 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to manage team access.");
    }

    let caller;
    try {
      caller = await db.doc(`users/${request.auth.uid}`).get();
    } catch (error) {
      console.error("Could not verify the team-account caller's role.", {
        code: error.code || "unknown",
      });
      throw new HttpsError(
        "internal",
        "The team-account service could not verify your administrator profile. Check the Cloud Function logs.",
      );
    }
    if (!caller.exists || caller.get("role") !== "super_admin") {
      throw new HttpsError(
        "permission-denied",
        "Only a National or Regional Super Administrator can create team accounts.",
      );
    }

    const callerAccessLevel = accessLevelFromProfile(caller);
    if (callerAccessLevel === "branch") {
      throw new HttpsError(
        "permission-denied",
        "Branch access accounts can manage members but cannot create team accounts.",
      );
    }

    const callerWorkspaceId = typeof caller.get("workspaceId") === "string"
      ? caller.get("workspaceId")
      : "";
    const callerWorkspaceName = typeof caller.get("workspaceName") === "string"
      ? caller.get("workspaceName")
      : "";
    const callerRegion = typeof caller.get("region") === "string"
      ? caller.get("region").trim()
      : "";

    const {
      displayName,
      email,
      role,
      accessLevel,
      region,
      branch,
    } = request.data ?? {};
    if (
      typeof displayName !== "string" ||
      displayName.trim().length < 2 ||
      displayName.trim().length > 100
    ) {
      throw new HttpsError("invalid-argument", "Enter a name between 2 and 100 characters.");
    }

    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (
      normalizedEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      throw new HttpsError("invalid-argument", "Enter a valid email address.");
    }
    if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) {
      throw new HttpsError("invalid-argument", "Choose a valid team role.");
    }
    if (typeof accessLevel !== "string" || !ALLOWED_ACCESS_LEVELS.has(accessLevel)) {
      throw new HttpsError("invalid-argument", "Choose National, Regional or Branch access.");
    }
    if (callerAccessLevel === "regional" && accessLevel !== "branch") {
      throw new HttpsError(
        "permission-denied",
        "Regional administrators can create Branch access accounts only.",
      );
    }
    if (callerAccessLevel === "national" && accessLevel !== "regional") {
      throw new HttpsError(
        "permission-denied",
        "National administrators can create Regional access accounts only.",
      );
    }

    const requestedRegion = typeof region === "string" ? region.trim() : "";
    let targetRegion = requestedRegion;
    let targetBranch = typeof branch === "string" ? branch.trim() : "";
    if (callerAccessLevel === "regional") targetRegion = callerRegion;

    if (accessLevel === "national") {
      if (targetRegion && !GHANA_REGIONS.has(targetRegion)) {
        throw new HttpsError("invalid-argument", "Choose a valid region.");
      }
      targetBranch = "";
    } else {
      if (!GHANA_REGIONS.has(targetRegion)) {
        throw new HttpsError("invalid-argument", "Choose a valid region for this account.");
      }
      if (accessLevel === "branch" && (targetBranch.length < 2 || targetBranch.length > 120)) {
        throw new HttpsError("invalid-argument", "Enter the branch this account will manage.");
      }
      if (accessLevel !== "branch") targetBranch = "";
    }

    let targetWorkspaceId = "";
    let targetWorkspaceName = "";
    if (accessLevel === "national") {
      targetWorkspaceId = callerWorkspaceId;
      targetWorkspaceName = callerWorkspaceName;
    } else if (callerAccessLevel === "regional" && callerWorkspaceId) {
      targetWorkspaceId = callerWorkspaceId;
      targetWorkspaceName = callerWorkspaceName || `${callerRegion} Region Workspace`;
    } else {
      const workspace = await resolveRegionalWorkspace(targetRegion, request.auth.uid);
      targetWorkspaceId = workspace.id;
      targetWorkspaceName = workspace.name;
    }
    if (accessLevel === "branch") {
      const registeredBranch = await resolveRegisteredBranch(
        targetWorkspaceId,
        targetRegion,
        targetBranch,
      );
      if (!registeredBranch) {
        throw new HttpsError(
          "failed-precondition",
          "Add this branch to the regional branch register before assigning Branch access.",
        );
      }
      targetBranch = registeredBranch;
    }

    let newUser;
    try {
      newUser = await auth.createUser({
        email: normalizedEmail,
        displayName: displayName.trim(),
        emailVerified: false,
      });
    } catch (error) {
      if (error.code === "auth/email-already-exists") {
        throw new HttpsError(
          "already-exists",
          "An account with this email address already exists.",
        );
      }
      console.error("Firebase Authentication could not create a team account.", {
        code: error.code || "unknown",
      });
      if (error.code === "auth/insufficient-permission") {
        throw new HttpsError(
          "failed-precondition",
          "The Cloud Function service account cannot create Firebase Authentication users. Grant it Firebase Authentication Admin access.",
        );
      }
      throw new HttpsError(
        "internal",
        "Firebase Authentication could not create the account. Check the createTeamUser Cloud Function logs.",
      );
    }

    try {
      await db.doc(`users/${newUser.uid}`).create({
        displayName: displayName.trim(),
        email: normalizedEmail,
        role,
        accessLevel,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: request.auth.uid,
        ...(targetWorkspaceId
          ? {
              workspaceId: targetWorkspaceId,
              workspaceName: targetWorkspaceName,
            }
          : {}),
        ...(targetRegion ? { region: targetRegion } : {}),
        ...(targetBranch ? { branch: targetBranch } : {}),
      });
    } catch (error) {
      console.error("Could not save the team account profile.", {
        code: error.code || "unknown",
      });
      try {
        await auth.deleteUser(newUser.uid);
      } catch (cleanupError) {
        console.error("Failed to roll back an account after profile creation failed.", {
          uid: newUser.uid,
          profileError: error.message,
          cleanupError: cleanupError.message,
        });
        throw new HttpsError(
          "internal",
          `The account was created but its profile could not be saved. Contact support and provide account ID ${newUser.uid}.`,
        );
      }
      throw new HttpsError(
        "internal",
        "Could not save the team profile. The new account was removed; please try again.",
      );
    }

    return {
      uid: newUser.uid,
      email: normalizedEmail,
      displayName: displayName.trim(),
      role,
      accessLevel,
      region: targetRegion,
      branch: targetBranch,
      workspaceId: targetWorkspaceId,
    };
  },
);

export const approveAccessRequest = onCall(
  { region: "us-central1", maxInstances: 5 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to approve access requests.");
    }

    const requestId = typeof request.data?.requestId === "string"
      ? request.data.requestId.trim()
      : "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(requestId)) {
      throw new HttpsError("invalid-argument", "Choose a valid access request.");
    }

    const requestRef = db.doc(`access_requests/${requestId}`);
    const callerRef = db.doc(`users/${request.auth.uid}`);
    let accessRequest;
    let callerSnapshot;
    try {
      [accessRequest, callerSnapshot] = await Promise.all([
        requestRef.get(),
        callerRef.get(),
      ]);
    } catch (error) {
      console.error("Could not verify an access request approval.", {
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not verify the access request or reviewer. Check the Cloud Function logs.");
    }
    if (!accessRequest.exists || accessRequest.get("status") !== "PENDING") {
      throw new HttpsError("failed-precondition", "This access request is no longer pending.");
    }

    const accessLevel = accessRequest.get("accessLevel");
    const region = accessRequest.get("region");
    const branch = accessRequest.get("branch");
    const displayName = accessRequest.get("displayName");
    const requestedWorkspaceName = accessRequest.get("workspaceName");
    if (
      !["regional", "branch"].includes(accessLevel) ||
      !GHANA_REGIONS.has(region) ||
      typeof displayName !== "string" ||
      displayName.trim().length < 2 ||
      (accessLevel === "branch" && (typeof branch !== "string" || branch.trim().length < 2 || branch.trim().length > 120)) ||
      (accessLevel === "regional" && (typeof requestedWorkspaceName !== "string" || requestedWorkspaceName.trim().length < 3))
    ) {
      throw new HttpsError("failed-precondition", "This access request contains invalid details.");
    }

    let authUser;
    try {
      authUser = await auth.getUser(requestId);
    } catch (error) {
      if (error.code === "auth/user-not-found") {
        throw new HttpsError("not-found", "The account for this access request no longer exists.");
      }
      console.error("Could not verify the account for an access request.", {
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not verify the requested account. Check the Cloud Function logs.");
    }

    const canApprove = (caller, requestedLevel, requestedRegion) => {
      const callerStatus = caller.exists ? caller.get("status") : "";
      if (
        !caller.exists ||
        caller.get("role") !== "super_admin" ||
        (callerStatus && callerStatus !== "ACTIVE")
      ) return false;
      const callerLevel = accessLevelFromProfile(caller);
      if (requestedLevel === "regional") return callerLevel === "national";
      return callerLevel === "regional" &&
        caller.get("region") === requestedRegion;
    };
    if (!canApprove(callerSnapshot, accessLevel, region)) {
      throw new HttpsError(
        "permission-denied",
        accessLevel === "regional"
          ? "Only a National Super Administrator can approve Regional access."
          : "Only a Super Administrator in the matching region can approve Branch access.",
      );
    }

    let workspace;
    if (accessLevel === "regional") {
      workspace = await resolveRegionalWorkspace(
        region,
        request.auth.uid,
        requestId,
        requestedWorkspaceName.trim(),
      );
    } else {
      const workspaceSnapshot = await db.collection("workspaces")
        .where("region", "==", region)
        .limit(1)
        .get();
      if (workspaceSnapshot.empty) {
        throw new HttpsError(
          "failed-precondition",
          "This region does not have an approved workspace yet. Approve its Regional access request first.",
        );
      }
      const workspaceDocument = workspaceSnapshot.docs[0];
      workspace = {
        id: workspaceDocument.id,
        name: workspaceDocument.get("name") || `${region} Region Workspace`,
      };
    }
    let approvedBranch = "";
    if (accessLevel === "branch") {
      approvedBranch = await resolveRegisteredBranch(workspace.id, region, branch.trim());
      if (!approvedBranch) {
        throw new HttpsError(
          "failed-precondition",
          "This branch is not in the regional branch register. Ask the Regional administrator to add it first.",
        );
      }
    }

    const userRef = db.doc(`users/${requestId}`);
    try {
      await db.runTransaction(async (transaction) => {
        const [latestRequest, latestCaller, existingUser] = await Promise.all([
          transaction.get(requestRef),
          transaction.get(callerRef),
          transaction.get(userRef),
        ]);
        if (!latestRequest.exists || latestRequest.get("status") !== "PENDING") {
          throw new HttpsError("failed-precondition", "This access request is no longer pending.");
        }
        if (!canApprove(latestCaller, accessLevel, region)) {
          throw new HttpsError("permission-denied", "Your administrator access no longer permits this approval.");
        }
        if (existingUser.exists) {
          throw new HttpsError("already-exists", "This account already has an assigned profile.");
        }
        const now = FieldValue.serverTimestamp();
        transaction.create(userRef, {
          uid: requestId,
          displayName: authUser.displayName || displayName.trim(),
          email: authUser.email || accessRequest.get("email"),
          role: "super_admin",
          accessLevel,
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          region,
          ...(accessLevel === "branch" ? { branch: approvedBranch } : {}),
          status: "ACTIVE",
          createdAt: accessRequest.get("createdAt") || now,
          createdBy: requestId,
          approvedAt: now,
          approvedBy: request.auth.uid,
          updatedAt: now,
        });
        transaction.update(requestRef, {
          status: "APPROVED",
          approvedAt: now,
          approvedBy: request.auth.uid,
        });
      });
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      console.error("Could not approve an access request.", {
        uid: requestId,
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not approve this access request. Check the Cloud Function logs.");
    }

    return {
      uid: requestId,
      accessLevel,
      region,
      branch: approvedBranch,
      workspaceId: workspace.id,
    };
  },
);

export const recordFundraisingPayment = onCall(
  { region: "us-central1", maxInstances: 10 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to record a fundraising payment.");
    }

    const campaignId = typeof request.data?.campaignId === "string" ? request.data.campaignId.trim() : "";
    const branchTargetId = typeof request.data?.branchTargetId === "string" ? request.data.branchTargetId.trim() : "";
    const memberId = typeof request.data?.memberId === "string" ? request.data.memberId.trim() : "";
    const amountPesewas = request.data?.amountPesewas;
    const paymentMethod = request.data?.paymentMethod;
    if (
      !/^[A-Za-z0-9_-]{1,128}$/.test(campaignId) ||
      !/^[A-Za-z0-9_-]{1,260}$/.test(branchTargetId) ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(memberId) ||
      !Number.isSafeInteger(amountPesewas) ||
      amountPesewas <= 0 ||
      amountPesewas > 10000000000 ||
      !["Cash", "Mobile money", "Bank transfer", "Other"].includes(paymentMethod)
    ) {
      throw new HttpsError("invalid-argument", "Enter a valid member, branch target, campaign, amount, and payment method.");
    }

    const callerRef = db.doc(`users/${request.auth.uid}`);
    const campaignRef = db.doc(`fundraising_campaigns/${campaignId}`);
    const branchTargetRef = db.doc(`fundraising_branch_targets/${branchTargetId}`);
    const memberRef = db.doc(`members/${memberId}`);
    const balanceRef = db.doc(`fundraising_payment_balances/${branchTargetId}_${memberId}`);
    const financeRef = db.collection("financial_transactions").doc();
    try {
      await db.runTransaction(async (transaction) => {
        const [caller, campaign, branchTarget, member, balance] = await Promise.all([
          transaction.get(callerRef),
          transaction.get(campaignRef),
          transaction.get(branchTargetRef),
          transaction.get(memberRef),
          transaction.get(balanceRef),
        ]);
        if (!caller.exists || (caller.get("status") && caller.get("status") !== "ACTIVE")) {
          throw new HttpsError("permission-denied", "An active administrator profile is required.");
        }
        if (!campaign.exists || campaign.get("status") !== "ACTIVE") {
          throw new HttpsError("failed-precondition", "This fundraising campaign is not active.");
        }
        if (
          !branchTarget.exists ||
          branchTarget.get("status") !== "ACTIVE" ||
          branchTarget.get("campaignId") !== campaignId
        ) {
          throw new HttpsError("failed-precondition", "This branch does not have an active target for the campaign.");
        }
        if (!member.exists) {
          throw new HttpsError("not-found", "The member for this payment could not be found.");
        }

        const callerLevel = accessLevelFromProfile(caller);
        const branchAccess = callerLevel === "branch";
        if (!branchAccess) {
          throw new HttpsError("permission-denied", "Only Branch accounts can record member fundraising payments.");
        }

        const campaignWorkspaceId = campaign.get("workspaceId");
        const memberWorkspaceId = member.get("workspaceId") || "";
        const callerWorkspaceId = caller.get("workspaceId") || "";
        const callerBranch = caller.get("branch") || "";
        const memberBranch = member.get("branch") || "";
        const targetBranch = branchTarget.get("branch");
        const groupId = member.get("duesGroupId");
        const groupTarget = branchTarget.get("duesGroupTargets")?.[groupId];
        const perMemberTarget = branchTarget.get("perMemberTargets")?.[groupId];
        if (
          typeof campaignWorkspaceId !== "string" ||
          !campaignWorkspaceId ||
          branchTarget.get("workspaceId") !== campaignWorkspaceId ||
          memberWorkspaceId !== campaignWorkspaceId ||
          memberBranch !== targetBranch ||
          member.get("membershipStatus") === "Left" ||
          !Number.isSafeInteger(groupTarget) ||
          groupTarget <= 0 ||
          !Number.isSafeInteger(perMemberTarget) ||
          perMemberTarget <= 0 ||
          (branchAccess && (
            callerWorkspaceId !== campaignWorkspaceId ||
            !callerBranch ||
            targetBranch !== callerBranch
          ))
        ) {
          throw new HttpsError("permission-denied", "This member or campaign is outside your fundraising access.");
        }

        const currentPaid = balance.exists ? balance.get("amountPaidPesewas") : 0;
        if (!Number.isSafeInteger(currentPaid) || currentPaid < 0 || currentPaid > perMemberTarget) {
          throw new HttpsError("internal", "The saved campaign payment balance is invalid.");
        }
        if (amountPesewas > perMemberTarget - currentPaid) {
          throw new HttpsError("failed-precondition", "The payment is greater than the member's remaining campaign share.");
        }

        const currentTime = FieldValue.serverTimestamp();
        const memberName = [
          member.get("firstName"),
          member.get("middleName"),
          member.get("surname"),
        ].filter((part) => typeof part === "string" && part.trim()).join(" ");
        const dateParts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
          timeZone: "Africa/Accra",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date()).map((part) => [part.type, part.value]));
        const date = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
        transaction.create(financeRef, {
          type: "other_income",
          amountPesewas,
          date,
          description: `${campaign.get("name")} contribution`,
          category: `Fundraising · ${campaign.get("name")}`.slice(0, 80),
          categoryId: `fundraising_${campaignId}`.slice(0, 100),
          paymentMethod,
          memberId,
          memberName,
          recordedBy: request.auth.uid,
          createdAt: currentTime,
          workspaceId: campaignWorkspaceId,
          branch: memberBranch,
          fundraisingCampaignId: campaignId,
          fundraisingBranchTargetId: branchTargetId,
          fundraisingGroupId: groupId,
        });
        transaction.set(balanceRef, {
          campaignId,
          memberId,
          workspaceId: campaignWorkspaceId,
          branch: memberBranch,
          amountPaidPesewas: currentPaid + amountPesewas,
          createdAt: balance.exists ? balance.get("createdAt") : currentTime,
          updatedAt: currentTime,
          updatedBy: request.auth.uid,
        });
      });
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      console.error("Could not record a fundraising payment.", {
        uid: request.auth.uid,
        campaignId,
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not record the fundraising payment. Check the Cloud Function logs.");
    }

    return { transactionId: financeRef.id };
  },
);
