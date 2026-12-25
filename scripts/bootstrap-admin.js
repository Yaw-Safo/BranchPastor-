import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

function ask(prompt) {
  const terminal = createInterface({ input: stdin, output: stdout });
  return terminal.question(prompt).finally(() => terminal.close());
}

function askHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Run this command in an interactive terminal to enter the password safely.");
  }

  return new Promise((resolve, reject) => {
    let value = "";
    stdout.write(prompt);
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();

    function finish(error) {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    }

    function onData(characters) {
      for (const character of characters) {
        if (character === "\u0003") {
          finish(new Error("Setup cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else if (character >= " ") {
          value += character;
        }
      }
    }

    stdin.on("data", onData);
  });
}

async function main() {
  const projectId =
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID;
  if (!projectId) {
    throw new Error(
      "Set GCLOUD_PROJECT (or GOOGLE_CLOUD_PROJECT) to the Firebase project ID.",
    );
  }

  const app = initializeApp({
    credential: applicationDefault(),
    projectId,
  });
  const auth = getAuth(app);
  const db = getFirestore(app);
  const bootstrapRef = db.doc("system/bootstrap");
  const usersRef = db.collection("users");

  const [bootstrap, existingAdmins] = await Promise.all([
    bootstrapRef.get(),
    usersRef.where("role", "==", "super_admin").limit(1).get(),
  ]);
  if (bootstrap.exists || !existingAdmins.empty) {
    throw new Error(
      "First-admin setup is already complete. Ask an existing Super Administrator to manage user access.",
    );
  }

  const displayName = (await ask("Administrator name: ")).trim();
  const email = (await ask("Administrator email: ")).trim();
  const password = await askHidden("Password (minimum 12 characters, input hidden): ");
  const passwordConfirmation = await askHidden("Confirm password: ");

  if (!displayName) throw new Error("Administrator name cannot be empty.");
  if (password.length < 12) {
    throw new Error("Choose a password with at least 12 characters.");
  }
  if (password !== passwordConfirmation) {
    throw new Error("The password entries do not match.");
  }

  const user = await auth.createUser({
    displayName,
    email,
    password,
  });
  const profileRef = usersRef.doc(user.uid);

  try {
    await db.runTransaction(async (transaction) => {
      const currentBootstrap = await transaction.get(bootstrapRef);
      if (currentBootstrap.exists) {
        throw new Error("Another first-admin setup has already completed.");
      }
      transaction.create(bootstrapRef, {
        uid: user.uid,
        email,
        createdAt: FieldValue.serverTimestamp(),
      });
      transaction.create(profileRef, {
        displayName,
        role: "super_admin",
        accessLevel: "national",
        createdAt: FieldValue.serverTimestamp(),
        createdBy: user.uid,
      });
    });
  } catch (error) {
    let currentBootstrap;
    try {
      currentBootstrap = await bootstrapRef.get();
    } catch (verificationError) {
      throw new Error(
        `Could not verify whether setup completed. Check Firestore document system/bootstrap before retrying. Auth user UID: ${user.uid}. Verification error: ${verificationError.message}`,
      );
    }

    if (currentBootstrap.exists && currentBootstrap.get("uid") === user.uid) {
      stdout.write("First administrator is set up successfully.\n");
      stdout.write(`Sign-in email: ${email}\n`);
      return;
    }

    try {
      await auth.deleteUser(user.uid);
    } catch (cleanupError) {
      throw new Error(
        `Setup failed and the new Auth account could not be removed. Remove Auth user ${user.uid} after checking Firestore. Setup error: ${error.message}. Cleanup error: ${cleanupError.message}`,
      );
    }
    throw error;
  }

  stdout.write("First administrator is set up successfully.\n");
  stdout.write(`Sign-in email: ${email}\n`);
  stdout.write("You can now sign in to the KAMOG app.\n");
}

main().catch((error) => {
  console.error(`Admin setup failed: ${error.message}`);
  process.exitCode = 1;
});
