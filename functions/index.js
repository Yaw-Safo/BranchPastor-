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
async function recalculateMembershipActivityStatuses(memberIds, now = new Date()) {
  const ids = [...new Set(memberIds.filter((memberId) => typeof memberId === "string" && memberId))];
  if (!ids.length) return;
  const todayKey = now.toISOString().slice(0, 10);
  const activityWindow = getMembershipActivityWindow(todayKey);
  if (!activityWindow) return;
  const { from, to } = activityWindow;
  const [attendanceSnapshot, financeSnapshot, settingsSnapshot] = await Promise.all([
    db.collection("attendance_events").where("date", ">=", from).where("date", "<=", to).get(),
    db.collection("financial_transactions").where("date", ">=", from).where("date", "<=", to).get(),
    db.doc("church_settings/main").get(),
  ]);
  const attendanceEvents = attendanceSnapshot.docs.map((document) => document.data());
  const financialRecords = financeSnapshot.docs.map((document) => document.data());
  const configuredCategories = settingsSnapshot.data()?.financeCategories;
  const financeCategories = new Map(
    Array.isArray(configuredCategories)
      ? configuredCategories.map((category) => [category.id, category])
      : [],
  );

  await Promise.all(ids.map(async (memberId) => {
    const memberRef = db.doc(`members/${memberId}`);
    const calculatedStatus = getMembershipActivityStatus(
      memberId,
      attendanceEvents,
      financialRecords,
      financeCategories,
      to,
    );
    await db.runTransaction(async (transaction) => {
      const memberSnapshot = await transaction.get(memberRef);
      if (
        !memberSnapshot.exists ||
        memberSnapshot.get("membershipStatus") === "Left" ||
        memberSnapshot.get("membershipStatus") === calculatedStatus
      ) return;
      transaction.update(memberRef, { membershipStatus: calculatedStatus });
    });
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
    if (caller.get("role") !== "super_admin") {
      throw new HttpsError(
        "permission-denied",
        "Only a Super Administrator can create team accounts.",
      );
    }

    const { displayName, email, role } = request.data ?? {};
    if (
      typeof displayName !== "string" ||
      displayName.trim().length < 2 ||
      displayName.trim().length > 100
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Enter a name between 2 and 100 characters.",
      );
    }

    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : "";
    if (
      normalizedEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Enter a valid email address.",
      );
    }
    if (typeof role !== "string" || !ALLOWED_ROLES.has(role)) {
      throw new HttpsError("invalid-argument", "Choose a valid team role.");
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
        createdAt: FieldValue.serverTimestamp(),
        createdBy: request.auth.uid,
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
    };
  },
);
