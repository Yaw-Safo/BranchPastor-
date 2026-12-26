import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { createHash } from "node:crypto";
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
const ALLOWED_ACCESS_LEVELS = new Set(["regional", "branch"]);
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
  if (explicit) return "";
  const rawWorkspaceId = profile.get("workspaceId");
  const workspaceId = typeof rawWorkspaceId === "string" ? rawWorkspaceId : "";
  if (!workspaceId) return "";
  const rawBranch = profile.get("branch");
  return typeof rawBranch === "string" && rawBranch.trim() ? "branch" : "regional";
}

function inviteCodeHash(inviteCode) {
  return createHash("sha256").update(inviteCode.trim()).digest("hex");
}

async function resolveRegionalWorkspace(region) {
  let snapshot;
  try {
    snapshot = await db.collection("workspaces").where("region", "==", region).get();
  } catch (error) {
    console.error("Could not verify the Regional workspace.", {
      code: error.code || "unknown",
    });
    throw new HttpsError("internal", "Could not verify this Regional workspace. Check the Cloud Function logs.");
  }
  if (snapshot.size !== 1) {
    throw new HttpsError(
      "failed-precondition",
      snapshot.empty
        ? "This region does not have a workspace yet. Ask the project owner to issue a Regional invite."
        : "More than one workspace exists for this region. Ask the project owner to resolve the duplicate workspaces.",
    );
  }
  const document = snapshot.docs[0];
  return {
    id: document.id,
    name: typeof document.get("name") === "string" && document.get("name")
      ? document.get("name")
      : `${region} Region Workspace`,
  };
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
  const matches = snapshot.docs.filter((document) =>
    typeof document.get("name") === "string" &&
    document.get("name").trim().toLowerCase() === normalizedName &&
    document.get("region") === region,
  );
  if (matches.length > 1) {
    throw new HttpsError("failed-precondition", "Duplicate branch names exist in this workspace. Ask the Regional administrator to resolve them.");
  }
  const branch = matches[0];
  return branch ? { id: branch.id, name: branch.get("name") } : null;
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
    const callerStatus = caller.exists ? caller.get("status") : "";
    if (
      !caller.exists ||
      caller.get("role") !== "super_admin" ||
      accessLevelFromProfile(caller) !== "regional" ||
      (callerStatus && callerStatus !== "ACTIVE")
    ) {
      throw new HttpsError(
        "permission-denied",
        "Only a Regional Super Administrator can create team accounts.",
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
    if (!callerWorkspaceId || !GHANA_REGIONS.has(callerRegion)) {
      throw new HttpsError("failed-precondition", "Your Regional administrator profile is missing its workspace or region.");
    }

    const {
      displayName,
      email,
      role,
      accessLevel,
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
    if (accessLevel !== "branch") {
      throw new HttpsError(
        "permission-denied",
        "Regional administrators can create Branch access accounts only.",
      );
    }

    const targetRegion = callerRegion;
    let targetBranch = typeof branch === "string" ? branch.trim() : "";
    if (!GHANA_REGIONS.has(targetRegion)) {
      throw new HttpsError("invalid-argument", "Choose a valid region for this account.");
    }
    if (targetBranch.length < 2 || targetBranch.length > 120) {
      throw new HttpsError("invalid-argument", "Enter the branch this account will manage.");
    }

    const targetWorkspaceId = callerWorkspaceId;
    const targetWorkspaceName = callerWorkspaceName || `${callerRegion} Region Workspace`;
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
    targetBranch = registeredBranch.name;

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

export const listRegisteredBranches = onCall(
  { region: "us-central1", maxInstances: 5 },
  async (request) => {
    const region = typeof request.data?.region === "string" ? request.data.region.trim() : "";
    if (!GHANA_REGIONS.has(region)) {
      throw new HttpsError("invalid-argument", "Choose a valid region.");
    }
    const workspace = await resolveRegionalWorkspace(region);
    let snapshot;
    try {
      snapshot = await db.collection("branches")
        .where("workspaceId", "==", workspace.id)
        .get();
    } catch (error) {
      console.error("Could not list registered branches for signup.", {
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not load registered branches. Check the Cloud Function logs.");
    }
    return snapshot.docs
      .filter((branch) => branch.get("region") === region)
      .map((branch) => ({
        id: branch.id,
        name: branch.get("name"),
      }))
      .filter((branch) => typeof branch.name === "string" && branch.name.trim())
      .sort((left, right) => left.name.localeCompare(right.name));
  },
);

export const beginAccountSignup = onCall(
  { region: "us-central1", maxInstances: 5 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to begin account setup.");
    }
    const accessLevel = request.data?.accessLevel;
    const region = typeof request.data?.region === "string" ? request.data.region.trim() : "";
    const branchName = typeof request.data?.branch === "string" ? request.data.branch.trim() : "";
    const inviteCode = typeof request.data?.inviteCode === "string" ? request.data.inviteCode.trim() : "";
    const displayName = typeof request.data?.displayName === "string" ? request.data.displayName.trim() : "";
    const email = typeof request.auth.token.email === "string"
      ? request.auth.token.email.trim().toLowerCase()
      : "";
    if (!["regional", "branch"].includes(accessLevel) || !GHANA_REGIONS.has(region)) {
      throw new HttpsError("invalid-argument", "Choose Regional or Branch access and a valid region.");
    }
    if (displayName.length < 2 || displayName.length > 100 || !email) {
      throw new HttpsError("invalid-argument", "A valid name and authenticated email address are required.");
    }

    const userRef = db.doc(`users/${request.auth.uid}`);
    const intentRef = db.doc(`signup_intents/${request.auth.uid}`);
    const existingProfile = await userRef.get();
    if (existingProfile.exists) {
      throw new HttpsError("already-exists", "This account already has a workspace profile.");
    }

    let workspace;
    let branch = null;
    let inviteRef = null;
    if (accessLevel === "regional") {
      if (inviteCode.length < 16 || inviteCode.length > 128) {
        throw new HttpsError("invalid-argument", "Enter the Regional invite code from the project owner.");
      }
      const inviteHash = inviteCodeHash(inviteCode);
      inviteRef = db.doc(`regional_invites/${inviteHash}`);
      const inviteSnapshot = await inviteRef.get();
      if (!inviteSnapshot.exists) {
        throw new HttpsError("failed-precondition", "That Regional invite is invalid, expired, or already used.");
      }
      const expiresAt = inviteSnapshot.get("expiresAt");
      if (
        inviteSnapshot.get("region") !== region ||
        inviteSnapshot.get("usedAt") ||
        !expiresAt?.toDate ||
        expiresAt.toDate() <= new Date()
      ) {
        throw new HttpsError("failed-precondition", "That Regional invite is invalid, expired, or already used.");
      }
      const workspaceId = inviteSnapshot.get("workspaceId");
      const workspaceSnapshot = typeof workspaceId === "string"
        ? await db.doc(`workspaces/${workspaceId}`).get()
        : null;
      if (!workspaceSnapshot?.exists || workspaceSnapshot.get("region") !== region) {
        throw new HttpsError("failed-precondition", "The Regional invite is not linked to a valid workspace.");
      }
      workspace = {
        id: workspaceSnapshot.id,
        name: workspaceSnapshot.get("name") || `${region} Region Workspace`,
      };
    } else {
      if (branchName.length < 2 || branchName.length > 120) {
        throw new HttpsError("invalid-argument", "Choose a registered branch.");
      }
      workspace = await resolveRegionalWorkspace(region);
      branch = await resolveRegisteredBranch(workspace.id, region, branchName);
      if (!branch) {
        throw new HttpsError("failed-precondition", "Choose a branch already registered in this region.");
      }
    }

    try {
      await db.runTransaction(async (transaction) => {
        const [existingIntent, existingUser] = await Promise.all([
          transaction.get(intentRef),
          transaction.get(userRef),
        ]);
        if (existingUser.exists) {
          throw new HttpsError("already-exists", "This account already has a workspace profile.");
        }
        if (existingIntent.exists) {
          throw new HttpsError("already-exists", "Account setup has already started. Verify your email, then sign in.");
        }
        transaction.create(intentRef, {
          accessLevel,
          displayName,
          email,
          region,
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          ...(accessLevel === "regional"
            ? { inviteHash: inviteCodeHash(inviteCode) }
            : { branch: branch.name, branchId: branch.id }),
          createdAt: FieldValue.serverTimestamp(),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        });
      });
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      console.error("Could not save the account signup intent.", {
        uid: request.auth.uid,
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not begin account setup. Check the Cloud Function logs.");
    }
    return { accessLevel, region };
  },
);

export const activatePendingSignup = onCall(
  { region: "us-central1", maxInstances: 5 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to activate your account.");
    }
    let authUser;
    try {
      authUser = await auth.getUser(request.auth.uid);
    } catch (error) {
      console.error("Could not verify the signup account.", {
        uid: request.auth.uid,
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not verify your account. Check the Cloud Function logs.");
    }
    if (!authUser.emailVerified) {
      throw new HttpsError("failed-precondition", "Verify your email address before activating this account.");
    }

    const intentRef = db.doc(`signup_intents/${request.auth.uid}`);
    const userRef = db.doc(`users/${request.auth.uid}`);
    try {
      await db.runTransaction(async (transaction) => {
        const [intent, existingUser] = await Promise.all([
          transaction.get(intentRef),
          transaction.get(userRef),
        ]);
        if (existingUser.exists) {
          throw new HttpsError("already-exists", "This account already has a workspace profile.");
        }
        if (!intent.exists) {
          throw new HttpsError("failed-precondition", "Account setup has expired. Start signup again.");
        }
        const intentExpiresAt = intent.get("expiresAt");
        if (!intentExpiresAt?.toDate || intentExpiresAt.toDate() <= new Date()) {
          throw new HttpsError("failed-precondition", "Account setup has expired. Start signup again.");
        }
        if (intent.get("email") !== authUser.email?.trim().toLowerCase()) {
          throw new HttpsError("permission-denied", "The verified email does not match this signup.");
        }
        const accessLevel = intent.get("accessLevel");
        const region = intent.get("region");
        if (!["regional", "branch"].includes(accessLevel) || !GHANA_REGIONS.has(region)) {
          throw new HttpsError("failed-precondition", "The pending signup details are invalid.");
        }
        const workspaceRef = db.doc(`workspaces/${intent.get("workspaceId")}`);
        const workspace = await transaction.get(workspaceRef);
        if (!workspace.exists || workspace.get("region") !== region) {
          throw new HttpsError("failed-precondition", "The Regional workspace is no longer available.");
        }
        let inviteRef = null;
        let branch = null;
        if (accessLevel === "regional") {
          const inviteHash = intent.get("inviteHash");
          if (typeof inviteHash !== "string" || !/^[a-f0-9]{64}$/.test(inviteHash)) {
            throw new HttpsError("failed-precondition", "The Regional invite details are invalid.");
          }
          inviteRef = db.doc(`regional_invites/${inviteHash}`);
          const invite = await transaction.get(inviteRef);
          if (!invite.exists) {
            throw new HttpsError("failed-precondition", "That Regional invite is invalid, expired, or already used.");
          }
          const expiresAt = invite.get("expiresAt");
          if (
            invite.get("region") !== region ||
            invite.get("workspaceId") !== workspace.id ||
            invite.get("usedAt") ||
            !expiresAt?.toDate ||
            expiresAt.toDate() <= new Date()
          ) {
            throw new HttpsError("failed-precondition", "That Regional invite is invalid, expired, or already used.");
          }
        } else {
          const branchId = intent.get("branchId");
          if (typeof branchId !== "string") {
            throw new HttpsError("failed-precondition", "The registered branch details are invalid.");
          }
          const branchSnapshot = await transaction.get(db.doc(`branches/${branchId}`));
          if (
            !branchSnapshot.exists ||
            branchSnapshot.get("workspaceId") !== workspace.id ||
            branchSnapshot.get("region") !== region ||
            branchSnapshot.get("name") !== intent.get("branch")
          ) {
            throw new HttpsError("failed-precondition", "The selected branch is no longer registered in this region.");
          }
          branch = branchSnapshot.get("name");
        }
        const now = FieldValue.serverTimestamp();
        transaction.create(userRef, {
          uid: request.auth.uid,
          displayName: authUser.displayName || intent.get("displayName"),
          email: authUser.email,
          role: accessLevel === "regional" ? "super_admin" : "church_admin",
          accessLevel,
          workspaceId: workspace.id,
          workspaceName: workspace.get("name") || `${region} Region Workspace`,
          region,
          ...(branch ? { branch } : {}),
          status: "ACTIVE",
          createdAt: now,
          createdBy: request.auth.uid,
          emailVerifiedAt: now,
        });
        if (inviteRef) {
          transaction.update(inviteRef, {
            usedAt: now,
            usedBy: request.auth.uid,
          });
        }
        transaction.delete(intentRef);
      });
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      console.error("Could not activate a pending signup.", {
        uid: request.auth.uid,
        code: error.code || "unknown",
      });
      throw new HttpsError("internal", "Could not activate this account. Check the Cloud Function logs.");
    }
    return { uid: request.auth.uid };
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
