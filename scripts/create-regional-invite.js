import { createHash, randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const REGIONS = [
  "Greater Accra",
  "Ashanti",
  "Western",
  "Central",
  "Eastern A",
  "Eastern B",
  "Brong Ahafo (BA)",
  "Volta",
  "Outside Ghana",
];

async function main() {
  const projectId =
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID;
  if (!projectId) {
    throw new Error("Set GCLOUD_PROJECT (or GOOGLE_CLOUD_PROJECT) to the Firebase project ID.");
  }

  const terminal = createInterface({ input: stdin, output: stdout });
  try {
    stdout.write("Choose the region for the Regional administrator invite:\n");
    REGIONS.forEach((region, index) => stdout.write(`  ${index + 1}. ${region}\n`));
    const choice = Number((await terminal.question("Region number: ")).trim());
    if (!Number.isInteger(choice) || choice < 1 || choice > REGIONS.length) {
      throw new Error("Choose a valid region number.");
    }
    const region = REGIONS[choice - 1];

    const app = initializeApp({
      credential: applicationDefault(),
      projectId,
    });
    const db = getFirestore(app);
    const workspaceMatches = await db.collection("workspaces")
      .where("region", "==", region)
      .get();
    if (workspaceMatches.size > 1) {
      throw new Error("More than one workspace exists for this region. Resolve the duplicates before issuing an invite.");
    }

    let workspace = workspaceMatches.docs[0];
    if (!workspace) {
      const workspaceRef = db.collection("workspaces").doc();
      const workspaceName = `${region} Region Workspace`;
      await workspaceRef.create({
        id: workspaceRef.id,
        name: workspaceName,
        region,
        accessLevel: "regional",
        createdBy: "project-owner-invite-script",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      workspace = await workspaceRef.get();
    }

    const inviteCode = randomBytes(24).toString("hex");
    const inviteHash = createHash("sha256").update(inviteCode).digest("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await db.doc(`regional_invites/${inviteHash}`).create({
      region,
      workspaceId: workspace.id,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt,
      createdBy: "project-owner-invite-script",
    });

    stdout.write("\nRegional invite created successfully.\n");
    stdout.write(`Project: ${projectId}\n`);
    stdout.write(`Region: ${region}\n`);
    stdout.write(`Expires: ${expiresAt.toISOString()}\n`);
    stdout.write(`One-time invite code (share securely; it will not be shown again):\n${inviteCode}\n`);
  } finally {
    terminal.close();
  }
}

main().catch((error) => {
  console.error(`Regional invite creation failed: ${error.message}`);
  process.exitCode = 1;
});
