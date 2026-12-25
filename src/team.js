import { getFunctions, httpsCallable } from "firebase/functions";
import { sendPasswordResetEmail } from "firebase/auth";
import { app, auth } from "./firebase";

const functions = getFunctions(app, "us-central1");
const createTeamUserCall = httpsCallable(functions, "createTeamUser");
const approveAccessRequestCall = httpsCallable(functions, "approveAccessRequest");
const recordFundraisingPaymentCall = httpsCallable(functions, "recordFundraisingPayment");

export async function createTeamUser(account) {
  const result = await createTeamUserCall(account);
  return result.data;
}

export async function approveAccessRequest(requestId) {
  const result = await approveAccessRequestCall({ requestId });
  return result.data;
}

export async function recordFundraisingPayment(payment) {
  const result = await recordFundraisingPaymentCall(payment);
  return result.data;
}

export function sendTeamPasswordReset(email) {
  return sendPasswordResetEmail(auth, email);
}
