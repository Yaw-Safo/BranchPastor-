# KAMOG Church Management

KAMOG is a Firebase-backed church management app for national, regional, and branch church workspaces, membership, attendance, finance, fundraising, visitor follow-up, and church operations. Each region can create its own isolated workspace from the sign-in page. National, Regional, and Branch accounts share the operational navigation—Dashboard, Membership, Fundraising, Attendance, Finance, Visitors, SMS portal, Reports, and Settings—with data scoped to their level. Branch activity is limited to its own branch; Branch Settings are view-only, and Manage users remains Regional/National-only.

The Dashboard provides access-scoped totals for members, visitor records, income, and expenses; six-month financial and attendance charts; upcoming birthdays; absentee monitoring; and quick actions for member registration, finance, attendance, fundraising, and SMS. Absentee monitoring uses explicit attendance marks, counts consecutive unexcused absences, and groups risk at 14, 30, and 90 days. Authorized member managers can export CSV or print/save the report as PDF. Send SMS opens the SMS portal; sending remains unavailable until an SMS provider is configured.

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

   The command securely prompts for the administrator's name, email, and password (password input is hidden). It creates the Firebase Authentication account and national `users/{uid}` profile, then writes a one-time `system/bootstrap` marker. The command refuses to run again if an administrator or setup marker already exists. Regional and Branch sign-ups create pending access requests; they do not receive church-record access until an authorized administrator approves them.
7. Install the callable function dependencies with `npm.cmd install --prefix functions`.
8. Log in to Firebase CLI and deploy the team-account, access-approval, and fundraising-payment functions together with the Firestore rules:

   ```powershell
   npx.cmd firebase-tools login
   npx.cmd firebase-tools deploy --only functions,firestore:rules --project data-system-obuasi
   ```

   Deployment requires Firebase CLI access and a Firebase project plan that supports Cloud Functions.
9. Run `npm.cmd run dev` in Windows PowerShell. On other platforms, use `npm run dev`.

The Firebase web configuration is included in `.env.local` for this workspace and excluded from Git. Firebase web API keys identify the project; Firestore security rules and Firebase Authentication must be configured correctly to protect records.

## Roles in this stage

The bootstrap command creates the first `users/{uid}` profile with national `super_admin` access. Regional sign-up requests require approval from a National Super Administrator. Branch sign-up requests require approval from a Super Administrator in the matching region. Approved Regional requests create the regional workspace; approved Branch requests join that region's workspace. Until approval, applicants can sign in only to see their request status. Super Administrators can review requests and create team accounts under **Manage users**. Regional Super Administrators can create Branch accounts in their region; National Super Administrators can create National or Regional accounts. These operations use callable Cloud Functions, while Firestore rules prevent clients from assigning account profiles directly. Branch records, attendance, visitors, follow-ups, and finance activity are scoped to the user's branch; Branch Settings are view-only, and user management is not available to Branch accounts.

## Church groups and management

Age groups are assigned from date of birth: ages 4–14 are **Sabbath school**, ages 15–35 are **YoKA**, and age 36 or older is **Main Stream**. Members under age 4 may be left unassigned or assigned manually. YoKA members may optionally have one church affiliation: **Sabbath school** (with a Safo, Rhoda, or Samuel class) or **Main Stream**. Main Stream-only baptism and marital-status summaries include age-36+ members and younger members explicitly affiliated with Main Stream. Existing “Yoka” records remain recognized but are displayed with the corrected **YoKA** spelling.

Membership records can also be assigned to one of five dues groups. Super Administrators and Church Administrators can edit each group name and leader under **Settings → Dues groups and leaders**; members’ group assignments display the current configured leader in the register, profile, and reports.

The membership register’s expandable filters can be combined across membership status, age group, age bracket, church affiliation, Sabbath class, dues group and leader, position, program, education level, marital status, employment, occupation, church status, branch, department, community, gender, member tags, and an age range. Missing values can also be filtered, and export/print uses the filtered member list.

The registration form also collects personal location details, position, educational level, marital status, employment, occupation, church status, membership standing, baptism details, special group, and previous-church transfer information. The Program field appears only when an educational level other than `None` is selected. Member profiles show personal and church information, attendance engagement for the previous six months, family and emergency contacts, parent details, and child records. Father and mother living status can be recorded independently, with either status left unrecorded when unknown. Finance-authorized users also see linked member financial history, category totals, total giving and tithes, and recent transactions, filterable by all time, week, month, a specific day, or a custom date range. A transaction appears in a member profile only when that member is selected in the Finance activity form. Finance-authorized users can set monthly amount targets per member for every configured finance category and review the member-linked amount recorded against each target. Active/Inactive membership status is calculated from the rolling previous three months: a member must have present or late marks for at least 40% of recorded attendance marks and at least one positive, linked income transaction. “Left” remains a manual status. Finance-authorized sessions recalculate and save these statuses without exposing transaction details to other roles; deployed Cloud Functions also recalculate after member activity changes and each day as the rolling window advances. Baptism status can be updated from the profile. The Membership overview’s baptism register counts baptized and not-baptized Main Stream members, and separately reports statuses that have not been recorded. Authorized membership officers can print or save a member ID card as a PDF. Family, parent, emergency, and child details are stored separately and readable only by authorized membership officers. The Membership page shows live totals and breakdowns for age group, marital status, employment, and department, plus longest-serving and recently added members with recorded attendance. Member registration collects student, worker, and apprentice tags (members may select more than one). The searchable register can be filtered by age group or church affiliation, children aged 1–14, YoKA ages 15–35, and men or women; authorized staff can export the filtered register to CSV or print/save it as PDF. Authorized membership officers can edit member details from the register; only Super Administrators can permanently delete a member and their private contact details. Historical attendance records are retained after member deletion.

The **Attendance** page records dated services selected from Sunday, Tuesday, Wednesday, Thursday, and Saturday services. The register can be searched and filtered by ministry and special group; bulk actions mark only the visible members, while the saved service record includes every active member. Members can be marked present, late, absent, or excused. Late counts as attendance in rates and absence monitoring. Analytics can be filtered by week, month, year, custom date range, and service. Visitor registration uses the same service list.

The **Finance** page records welfare contributions, membership dues, dues payments, other income, and expenses in GHS, along with payment method and optional member association. Membership dues count as income; older welfare-support transactions remain recorded as expenses. Date-range and category filters summarize income, expenses, net balance, previous-period income change, categories, payment methods, and member-linked activity. Older transactions without a payment method remain visible as “Not specified.” Financial access is scoped by role and access level: National and Regional finance administrators see their permitted scope, while Branch users see only their branch; Branch Super Administrators and Church Administrators can record branch-scoped transactions. Monthly member finance targets remain restricted to National and Regional finance administrators. Entries are append-only in the app.

The **Fundraising** page supports a National → Regional → Branch → member target flow. National sets a target per dues group for a region; that region's Regional administrator independently sets targets per group for each branch; the Branch target is divided among eligible members in the group, with shares rounded up to the nearest pesewa. Branch targets are not capped by the regional targets. The eligible member counts and per-member shares are captured when the branch target is set. Payments are append-only income records in the Finance ledger and are validated transactionally by the `recordFundraisingPayment` Cloud Function against the member's remaining share for that branch target. Branch accounts can view and record their branch members' fundraiser payments but cannot access general financial records. Regional users can view activity across their branches, and National users can view activity across regions.

The **Visitors** page records visit date, service, community, and follow-up notes; tracks visitors through New, In progress, Converted, and Lost statuses; and stores dated follow-up interaction history. Phone/SMS follow-up requires recorded consent. Follow-up history is restricted to church record managers and is append-only.

The **Reports** page provides searchable, date-filtered membership, attendance, finance, visitor, and follow-up reports, with CSV and print/save-PDF exports according to each user’s role. Dashboard charts summarize monthly finances and member attendance for the last six months. Income and expense cards show all recorded transactions; birthday reminders show every member whose birthday falls within the next 30 days. Attendance and visitor records are viewable to authorized member readers and writable by administrators, Membership Coordinators, and Data Entry Officers. Firestore rules enforce these role restrictions; deploy the rules before using the modules.

**Settings** let Super Administrators and Church Administrators configure department suggestions, attendance service choices, and income/expense categories. Changes apply to new records and do not rewrite historical data. SMS sending remains disabled until an SMS provider and recipient-consent workflow are configured.

For production, also configure Firebase Authentication password policy, MFA for administrators, authorized domains, App Check, backup/export, and a documented privacy and retention process. Review Ghana's applicable data-protection requirements before entering personal information.

## Current scope

SMS sending, photo uploads, a general system audit log, bulk imports, and backup/restore are follow-on stages. Legacy school and academic records are preserved but are not used by the current church-management workflows.
