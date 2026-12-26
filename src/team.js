import { getFunctions, httpsCallable } from "firebase/functions";
import { sendPasswordResetEmail } from "firebase/auth";
import { app, auth } from "./firebase";

const functions = getFunctions(app, "us-central1");
const createTeamUserCall = httpsCallable(functions, "createTeamUser");
const listRegisteredBranchesCall = httpsCallable(functions, "listRegisteredBranches");
const beginAccountSignupCall = httpsCallable(functions, "beginAccountSignup");
const activatePendingSignupCall = httpsCallable(functions, "activatePendingSignup");
const recordFundraisingPaymentCall = httpsCallable(functions, "recordFundraisingPayment");

export async function createTeamUser(account) {
  const result = await createTeamUserCall(account);
  return result.data;
}

export async function listRegisteredBranches(region) {
  const result = await listRegisteredBranchesCall({ region });
  return result.data;
}

export async function beginAccountSignup(signup) {
  const result = await beginAccountSignupCall(signup);
  return result.data;
}

export async function activatePendingSignup() {
  const result = await activatePendingSignupCall();
  return result.data;
}

export async function recordFundraisingPayment(payment) {
  const result = await recordFundraisingPaymentCall(payment);
  return result.data;
}

export function sendTeamPasswordReset(email) {
  return sendPasswordResetEmail(auth, email);
}
