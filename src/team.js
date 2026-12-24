import { getFunctions, httpsCallable } from "firebase/functions";
import { sendPasswordResetEmail } from "firebase/auth";
import { app, auth } from "./firebase";

const functions = getFunctions(app, "us-central1");
const createTeamUserCall = httpsCallable(functions, "createTeamUser");

export async function createTeamUser(account) {
  const result = await createTeamUserCall(account);
  return result.data;
}

export function sendTeamPasswordReset(email) {
  return sendPasswordResetEmail(auth, email);
}
