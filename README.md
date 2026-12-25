# BranchPastor Church Management

BranchPastor is a Firebase-backed church management app for membership, attendance, finance, visitor follow-up, and church operations. Its navigation includes Dashboard, Membership, Attendance, Finance, Visitors, SMS portal, Reports, Settings, and Manage users (Super Administrator only).

The Dashboard provides live totals for members, visitor records, income, and expenses; six-month financial and attendance charts; upcoming birthdays; absentee monitoring; and quick actions for **Add Member**, **Record Finance**, **New Service**, and **Send SMS**. Absentee monitoring uses explicit attendance marks, counts consecutive unexcused absences, and groups risk at 14, 30, and 90 days. Authorized member managers can export CSV or print/save the report as PDF. New Service opens the attendance form. Send SMS opens the SMS portal; sending remains unavailable until an SMS provider is configured.

## Run locally

1. Install Node.js 20 or newer.
2. From the project folder, install dependencies with `npm.cmd install` in Windows PowerShell.
3. Copy `.env.example` to `.env.local` and add the Firebase web app configuration.
4. In Firebase Console, enable **Authentication → Email/Password** and create a **Cloud Firestore** database.
5. Publish the rules in `firestore.rules` to the project's Firestore database.
6. Set up trusted Firebase Admin credentials for the project. The credential needs permission to create Firebase Authentication users and write Firestore documents. Prefer Google Application Default Credentials when available. If you use a service-account key, keep it outside the repository; never put it in `.env.local`, commit it, or share it. In PowerShell, set the credential path and project ID, then run the one-time setup:

   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secure\firebase-admin.json"
   $env:GCLOUD_PROJECT = "data-system-obuasi"
   npm.cmd run admin:bootstrap
   ```

   The command securely prompts for the administrator's name, email, and password (password input is hidden). It creates the Firebase Authentication account and `users/{uid}` profile, then writes a one-time `system/bootstrap` marker. The command refuses to run again if an administrator or setup marker already exists. Do not add public admin registration or assign administrator roles from the client.
7. Install the callable function dependencies with `npm.cmd install --prefix functions`.
8. Log in to Firebase CLI and deploy the account-management function:

   ```powershell
   npx.cmd firebase-tools login
   npx.cmd firebase-tools deploy --only functions,firestore:rules --project data-system-obuasi
   ```

   Deployment requires Firebase CLI access and a Firebase project plan that supports Cloud Functions.
9. Run `npm.cmd run dev` in Windows PowerShell. On other platforms, use `npm run dev`.

The Firebase web configuration is included in `.env.local` for this workspace and excluded from Git. Firebase web API keys identify the project; Firestore security rules and Firebase Authentication must be configured correctly to protect records.

## Roles in this stage

The bootstrap command creates the first `users/{uid}` profile with role `super_admin`. Once the callable `createTeamUser` function has been deployed, Super Administrators can use **Manage users** in the app to create accounts with any of the supported roles and send password setup links. The function checks the caller's Firestore role server-side; account creation is not available to other users. Firestore rules restrict finance records to Super Administrators and Church Administrators; other church records are limited to authorized member-facing roles. User-role documents can only be changed by `super_admin`.

## Church groups and management

Member groups are assigned from date of birth: ages 4–16 are **Sabbath school**, ages 17–29 are **Yoka**, and age 30 or older is **Main Stream**. Members under age 4 may be left unassigned or assigned manually. Sabbath school members must be assigned to Safo class, Rhoda class, or Samuel class. Existing group records are preserved; older Sabbath class labels are displayed as Sabbath school classes.

The registration form also collects position, educational level, marital status, employment, occupation, church status, membership standing, and baptism status. The Program field appears only when an educational level other than `None` is selected. The Membership page shows live totals and breakdowns for church group, marital status, employment, and department, plus longest-serving and recently added members with recorded attendance. Member registration collects student, worker, and apprentice tags (members may select more than one). Selecting a member’s name opens a profile with personal, church, family, emergency-contact, and attendance information. Membership and baptism status can be updated from the profile. Family and emergency contacts are stored separately and readable only by authorized membership officers. The searchable register can be filtered by church group, children aged 1–17, youth aged 18–30, and men or women; authorized staff can export the filtered register to CSV or print/save it as PDF.

The **Attendance** page records dated services selected from Sunday, Tuesday, Wednesday, Thursday, and Saturday services, with each member marked present, absent, or excused. Visitor registration uses the same service list.

The **Finance** page records welfare contributions, membership dues, dues payments, other income, and expenses in GHS. Membership dues count as income; older welfare-support transactions remain recorded as expenses. Only Super Administrators and Church Administrators can read or record financial transactions. Entries are append-only in the app.

The **Visitors** page records visit date, service, community, and follow-up notes. A phone number can only be saved when the visitor has agreed to be contacted.

The **Reports** page shows member attendance percentages. Dashboard charts summarize monthly finances and member attendance for the last six months. Income and expense cards show all recorded transactions; birthday reminders show every member whose birthday falls within the next 30 days. Attendance and visitor records are viewable to authorized member readers and writable by administrators, Membership Coordinators, and Data Entry Officers. Firestore rules enforce these role restrictions; deploy the rules before using the modules.

The SMS portal does not send messages until an SMS provider and recipient-consent workflow are configured. Settings are not configurable yet.

For production, also configure Firebase Authentication password policy, MFA for administrators, authorized domains, App Check, backup/export, and a documented privacy and retention process. Review Ghana's applicable data-protection requirements before entering personal information.

## Current scope

SMS sending, downloadable reports, system settings, photo uploads, audit history, bulk imports, and backup/restore are follow-on stages. Legacy school and academic records are preserved but are not used by the current church-management workflows.
