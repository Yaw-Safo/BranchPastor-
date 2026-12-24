import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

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

export const createTeamUser = onCall(
  { region: "us-central1", maxInstances: 5 },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in to manage team access.");
    }

    const caller = await db.doc(`users/${request.auth.uid}`).get();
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
      throw new HttpsError(
        "internal",
        "Could not create the account. Please try again.",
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
