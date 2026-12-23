# API Tracker

Every API (oRPC procedure) of the HRMS backend: who can call it, what it accepts, what it returns and what it does.

**Rules** (also in CLAUDE.md):
- **Before adding an API, search this file.** If an API already does the job (or can with a small optional input),
  extend it instead of creating a new one.
- **Every change to an API updates this file in the same change**: added, removed, renamed, input/output changed,
  access changed, behaviour changed.
- `npm run check:api-tracker` fails if an API exists in code but not here (or the other way round), or if the
  total below is wrong. It is part of the checks before finishing any change.

**How to call an API**
- Frontend: `orpc.<path>` with TanStack Query, e.g. `useQuery(orpc.employees.getByCode.queryOptions({ input: { employeeCode: 'RML001' } }))`.
- HTTP: `POST /api/rpc/<path with / instead of .>` with body `{"json": <input>}`.
- Errors always have a code and message; validation errors (400) list every bad field in `data.issues`.

**Access:** employees log in with their employee code + password (`accounts.login`); the browser then carries an
httpOnly session cookie. Every API needs a logged-in employee except `health.check`, `accounts.login`, the
candidate's offer page `candidates.offerResponse.*` (public - the secret link token from the offer e-mail is the key,
and accepting / declining also needs a one-time code e-mailed to the candidate) and the candidate's joining-form page
`candidates.portal.*`: `signIn` is public (the link + a one-time code) and starts a **candidate session** (its own
httpOnly cookie `hrms_candidate`, not an employee login); the other portal APIs need that session ("Candidate
session" below) and only ever touch that candidate (approved 2026-11-13).

Many APIs also need access to an **area** at a **level**: **View** (`READ`, see only) or **Edit** (`WRITE`, see and
change - includes View). Written below as e.g. "Onboarding: Edit".
- The areas are fixed in code (`AccessArea` in `backend/prisma/schema/access.prisma`): `ONBOARDING`, `ORGANIZATION`,
  `LETTER_TEMPLATES` (the wording of letters), `ACCESS` (roles & access), `CHANGE_HISTORY` (the change history - View
  only, 2026-11-16), `JOINING_TASKS` "Joining tasks" (2026-11-16 - View sees the joining tasks given to you, Edit marks
  them done; only people with Edit can be given a task), `ATTENDANCE` "Attendance" (2026-11-16 - View sees everyone's
  attendance, Edit sets it up, corrects days and gives HR's approval of shift changes), `LEAVE` "Leave" (2026-11-22 - View sees everyone's
  leave applications, balances and the leave types; Edit adjusts balances and changes the leave types), `PAYROLL` "Payroll"
  (2026-11-26 - pay runs of companies covered in full), `PAYROLL_PAYMENTS` "Payroll payments" (2026-11-28 - paying the
  approved runs, apart from Payroll), `STATUTORY_DEPOSITS` "Statutory deposits" (2026-11-28 - what the approved runs must
  deposit to PF, ESIC, professional tax and LWF), `HOD_APPOINTMENTS` "HOD appointments"
  (2026-11-18, changed 2026-11-19 - View sees the HODs, the places they head and the gap list; Edit appoints and ends HODs,
  only for places inside the caller's data access; a place = a department at a plant), and the **employee areas** (split 2026-11-16): `EMPLOYEES` "Employee · Directory & job" (the
  directory, job, record - the way into anyone else's profile), `EMPLOYEE_PERSONAL_DETAILS` "Employee · Personal"
  (personal, addresses & emergency contacts, education & work, family & nominees), `EMPLOYEE_IDS_BANK` "Employee IDs,
  bank & PF / ESIC", `EMPLOYEE_DOCUMENTS` "Employee · Documents & letters", `SALARY` "Employee · Salary", `MEDICAL` "Employee medical
  information" (also the joining form's health data). Every employee area of someone else's record needs
  `EMPLOYEES` View as well; one's own record needs none.
  Each API checks one with `accessProcedure(area, level)`.
- **Roles are data**, made on the "Roles & access" page (`accounts.roles.*`): each role has a level per area. An
  employee can have several roles; only the selected role contributes permissions and data access. The browser sends
  its per-tab choice in `x-hrms-role` (assigned role ID). Without the header the lowest assigned role ID is selected.
  An unknown or revoked ID gives no role permissions, without silently selecting another role. No role = self-service only.
  Selection is validated against current assignments on every request; it never grants a new role. Switching reloads
  Home and clears cached records. Own records, reporting-manager/HOD relationships and manager/HOD/person approval steps
  remain identity-based. Role/access/fallback approval pools require the corresponding active role.
- The built-in **Super Admin** role has Edit on every area, including areas added later, and cannot be changed or
  deleted. Roles are read on every request, so a change applies at once.

Errors for access: `401 UNAUTHORIZED` "Please log in" (no / expired session), `403 FORBIDDEN` "You do not have
access to this" (not enough access).

**Temporary passwords:** a login given or reset by an admin (or by `npm run set-password`) has a temporary password.
Until it is changed with `accounts.changePassword`, every API except `accounts.me`, `accounts.logout` and
`accounts.changePassword` answers `403 FORBIDDEN` "Change your temporary password first" with
`data.passwordChangeRequired: true`.

**Who did it:** every table records who created and last changed each row (and who did each step such as sending
an offer). Responses show it as a **person**: `{ employeeCode: string | null, name: string }` - the logged-in
employee who did it, or `{ employeeCode: null, name: 'System' }` for scripts, migrations and rows from before this
was recorded; `null` when the step has not happened.

**Password APIs are limited (2026-11-16):** `accounts.login`, `requestPasswordReset`, `resetPasswordWithCode`,
`changePassword` and `confirmPassword` allow 5 tries a minute per account and action, and 300 tries in 15 minutes per IP
address - more answer `429 TOO_MANY_REQUESTS` "Too many tries - wait ... and try again". The lockout after wrong
passwords, the session length and the password rules are the security rules (`accounts.security.*`).

**Identity numbers and mobiles (2026-11-16, old HRMS rules):** an Aadhaar number must pass its check digit (Verhoeff)
and not start with 0 or 1; a PAN must be a person's (4th letter `P`, e.g. ABCPE1234F); a mobile is a 10-digit Indian
number starting 6-9 (with or without +91 / 0) or an international one with + and the country code. These apply to every
API that takes them (candidates, joining form, employees).

**Change history (2026-11-16):** every create / change / delete any API makes is recorded automatically, in the same
transaction (`audit_logs`, see `changeHistory.list`): who, when, which API, the IP and browser, and only the fields
that changed (old -> new; passwords, codes, tokens and encrypted numbers as "(secret)"). Sign-ins, failed sign-ins and
sign-outs are recorded too. The entries are hash-chained, so a row altered in the database is found by
`changeHistory.verify`. This applies to every API below without being repeated in each entry.


**Retained former-employee access (2026-12-02):** status EXITED or a recorded leaving date before today's IST day forces
`isFormerEmployee=true`, no active/available roles, no business grants/HOD capability/Master Control, even before the
worker runs. Authentication and personal-email password recovery remain possible for an enabled login; a manually
disabled account remains blocked. Business `authedProcedure` rejects retained sessions. Only `separations.mine/get/clearance`,
self feedback get/save/decline, `employeeLetters.list/download`, `employees.documents.list/download`, released own
`payroll.payslips.mine/downloadMine` and session me/logout/password operations are whitelisted. Mixed document APIs
still require exact own identity or their normal scoped permissions. The worker revokes existing sessions at closure.

## Summary


**Excel review reports (2026-11-24):** Data exports use the shared report writer. Actual column headings remain on row 1; code/text and date formats remain usable for Excel/import workflows. Reports add a separate **Review notes** sheet with preparer, UTC export time, coverage, filter context, per-sheet row counts, reviewer/date/outcome and remarks. Data sheets use A4 landscape printing, repeated row headings, repeated identifier columns A:B for wide reports, page numbers and reviewer/date footers. Very wide sheets print across pages at 85% rather than shrinking all columns to unreadable text. Narrow sheets fit one page wide. Printouts are manual review aids: exporting or marking the sheet does not approve requests or change HRMS records. Import templates remain unchanged. All report endpoints return an `.xlsx` File.

**Total APIs: 663**

| # | API | Access | What it does |
|---|---|---|---|
| 1 | `health.check` | Public | Is the API up and can it reach the database |
| 2 | `accounts.login` | Public | Log in with employee code + password |
| 3 | `accounts.logout` | Logged in | Log out (end this session) |
| 4 | `accounts.me` | Logged in | Who is logged in, their roles and access per area |
| 5 | `accounts.changePassword` | Logged in | Change your own password (also ends a temporary password) |
| 6 | `accounts.confirmPassword` | Logged in | Re-enter one's password before changing roles (valid 10 minutes) |
| 7 | `accounts.requestPasswordReset` | Public | Forgot password: a one-time code to the employee's personal e-mail |
| 8 | `accounts.resetPasswordWithCode` | Public | Forgot password: set a new password with the e-mailed code |
| 9 | `accounts.create` | Roles & access: Edit | Give an employee a login (temporary password, shown once) |
| 10 | `accounts.resetPassword` | Roles & access: Edit | New temporary password for someone's login |
| 613 | `accounts.bulkResetPasswords` | Roles & access: Edit | Reset up to 25 logins at once to a known temporary password, confirmed with an e-mailed code |
| 11 | `accounts.unlock` | Roles & access: Edit | Lift a lockout after too many wrong passwords |
| 12 | `accounts.disable` | Roles & access: Edit | Turn someone's login off (e.g. a suspension) - logged out everywhere |
| 13 | `accounts.enable` | Roles & access: Edit | Turn a login back on |
| 14 | `accounts.sessions.list` | Roles & access: View | Everyone signed in now: since when, last active, IP, browser |
| 15 | `accounts.sessions.mine` | Logged in | Where I am signed in |
| 16 | `accounts.sessions.end` | Own session; others: Roles & access: Edit | Log one session out |
| 17 | `accounts.sessions.endAll` | Roles & access: Edit | Log someone out everywhere (oneself: every other device) |
| 18 | `accounts.list` | Roles & access: View | Employees with a login and their roles |
| 19 | `accounts.setRoles` | Roles & access: Edit | Give an employee exactly these roles |
| 20 | `accounts.roles.list` | Roles & access: View | The areas and every role with its access |
| 21 | `accounts.roles.export` | Roles & access: View | Roles x access and who has which role, as an Excel file |
| 22 | `accounts.roles.create` | Roles & access: Edit | Make a role (View / Edit per area) |
| 23 | `accounts.roles.update` | Roles & access: Edit | Rename a role, change its access, mark it as the fallback approver |
| 24 | `accounts.roles.delete` | Roles & access: Edit | Delete a role nobody has and no approval chain uses |
| 633 | `accounts.ats.status` | Logged in | Whether ATS sign-in is on, and the start address when one's own ATS link is valid |
| 634 | `accounts.ats.inspect` | Roles & access: Edit for every company | Someone's ATS link, or the ATS account their code and work e-mail match |
| 635 | `accounts.ats.change` | Roles & access: Edit for every company (+ password re-entered) | Link or unlink someone's login and their ATS account |
| 636 | `accounts.ats.authorize` | Logged in | Approve one's own ATS sign-in: a one-time code back to the ATS |
| 637 | `accounts.ats.token` | ATS sign-in secret | The ATS exchanges the one-time code for a signed 60-second assertion |
| 638 | `accounts.ats.introspect` | ATS sign-in secret | The ATS asks whether a linked HRMS session is still live |
| 639 | `accounts.ats.logout` | ATS sign-in secret | The ATS ends the linked HRMS session |
| 640 | `currency.rate` | Logged in | Live exchange rate for display (salary screens show INR beside a contract currency) |
| 641 | `travelBudgets.options` | Logged in | The caller’s saved domestic and international entitlement levels, allowed travel months, regions and domestic policy cities |
| 642 | `travelBudgets.estimate` | Employee self-service | Calculate visible cost totals and the maximum advance without saving |
| 643 | `travelBudgets.getLevels` | Travel budgets: View | Look up the saved entitlement levels of an employee by code |
| 644 | `travelBudgets.mine` | Employee self-service | List the caller’s budgets, including drafts and withdrawn budgets |
| 645 | `travelBudgets.list` | Travel budgets: View | List budgets in the register, newest first, 50 per page |
| 646 | `travelBudgets.get` | Logged in | Open a budget, its costs, status, file metadata and approval reference |
| 647 | `travelBudgets.forApproval` | Logged in | Open the budget linked to a shared approval request |
| 648 | `travelBudgets.download` | Logged in | Download the budget’s stored supporting document with its detected MIME type |
| 649 | `travelBudgets.save` | Employee self-service | Save an owned draft or returned budget, or submit or resubmit it through the shared approval engine |
| 650 | `travelBudgets.discard` | Employee self-service | Delete a draft opened at the current revision |
| 651 | `travelBudgets.withdraw` | Employee self-service | Withdraw an owned budget and retain its approval history |
| 652 | `travelBudgets.setLevels` | Travel budgets: Edit | Record verified EMS entitlements for an employee |
| 653 | `travelBudgets.amendApproved` | Named Travel Admin with active Travel budgets Edit | Amend an approved budget and preserve its decision trail |
| 654 | `travelBudgets.reviewCosts` | Current approval step owner | Save or revert a draft, or commit adjusted amounts with an approval decision |
| 655 | `travelBudgets.saveBatch` | Employee self-service | Atomically save or submit several trips in the same month and travel type |
| 656 | `travelBudgets.approvalQueue` | Signed-in approval participants | See the current EMS budget approval tab and submission date range |
| 657 | `travelBudgets.exportApprovals` | Signed-in approval participants | Export the selected approvals in the EMS workbook layout |
| 658 | `travelBudgets.seaRollup` | Configured Southeast Asia Reviewer | Show monthly INR SEATD contributions for eligible budgets |
| 659 | `travelBudgets.reviseApproved` | Scoped named Travel Admin | Send back or reject a previously approved budget |
| 25 | `employees.list` | Employees: View | The employee directory: search, filters, pages |
| 26 | `employees.export` | Employees: View | The directory (same filters) as an Excel file |
| 27 | `employees.search` | Employees: View | People pickers: employees who have not left, by code or name, across the group |
| 28 | `employees.directory` | Any logged-in employee | The company directory: everyone working now, every company, basic fields only |
| 29 | `employees.orgChart` | Any logged-in employee | Group-wide primary reporting forest across companies, with optional employee focus |
| 30 | `employees.create` | Employees: Edit | Add an employee directly, without onboarding (code from the company's series) |
| 31 | `employees.update` | Employees: Edit | Edit (correct) an employee's core details: job, placement, managers, contact |
| 32 | `employees.getByCode` | Own record; others: Employee · Directory & job: View (each part its own area) | One employee's profile (IDs / bank as last 4 digits) |
| 33 | `employees.updateStatutoryNumbers` | Employee · IDs, bank & statutory: Edit | Record the UAN, PF member number and ESIC IP number given after joining |
| 34 | `employees.updateOnboardingChecklist` | Employees: Edit | The office checklist after joining: payroll updated, ID card / access, induction date |
| 35 | `employees.salaryHistory` | Own record; others: Salary · Details View, or Employee · Salary: View | An employee's salaries from each day, why and who approved |
| 36 | `employees.documents.list` | Own record; others: Employee · Documents & letters: View | An employee's documents |
| 37 | `employees.documents.download` | Own record; others: Employee · Documents & letters: View | Download an employee's document |
| 38 | `employees.documents.upload` | Own: Employee self-service; others: scoped Documents Edit | Submit an own document for HR review, or HR adds one |
| 39 | `employees.documents.review` | Employee · Documents & letters: Edit | Mark an employee's document verified, or rejected with a reason |
| 40 | `employees.documents.delete` | Employee · Documents & letters: Edit | Delete a wrong document (kept, can be restored) |
| 41 | `employees.documents.restore` | Employee · Documents & letters: Edit | Bring back a deleted document |
| 42 | `employees.layoffs.list` | Own record; others: Employees: View | An employee's lay offs |
| 43 | `employees.layoffs.create` | Employees: Edit | Record a lay off (from a day until back at work) |
| 44 | `employees.layoffs.update` | Employees: Edit | Change a lay off (e.g. give the day back at work) |
| 45 | `employees.layoffs.delete` | Employees: Edit | Remove a lay off entered by mistake |
| 46 | `employees.jobHistory.list` | Own record; others: Employees: View | An employee's job timeline |
| 47 | `employees.jobHistory.asOf` | Own record; others: Employees: View | An employee's job details on a day |
| 48 | `employees.imports.template` | Employees: Edit | The Excel template for importing existing employees |
| 49 | `employees.imports.upload` | Employees: Edit | Check a filled-in import file row by row; save it (all rows or none) |
| 50 | `employees.form.get` | Employee · Directory & job: View (each section its area) | The employee's records in the joining form's sections, to edit (numbers as last 4 digits) |
| 51 | `employees.form.save` | Each section: its area's Edit | HR saves sections of the employee's records after joining |
| 52 | `employees.hods.list` | HOD appointments: View | The HODs with the places (plant + department) each heads now or will head |
| 53 | `employees.hods.places` | HOD appointments: View | Every place (company + plant + department) with who heads it now and next - the place picker |
| 54 | `employees.hods.appoint` | HOD appointments: Edit | Appoint someone to places now, from a later or an earlier moment (replacing their HODs then); end some of theirs at once |
| 55 | `employees.hods.end` | HOD appointments: Edit | End someone's appointments on some places (now or after a last day); cancel an upcoming one; take back a planned end |
| 56 | `employees.hods.history` | HOD appointments: View | Who headed a place when - or the places someone headed |
| 57 | `employees.hods.gaps` | HOD appointments: View | The gap list: places without an HOD, HODs stopping with nobody after, leavers heading places |
| 58 | `employees.hods.myDepartment` | Logged in | An HOD's own department: the employees of the places they head |
| 59 | `organization.companies.list` | Logged in | List companies |
| 60 | `organization.companies.create` | Organization: Edit | Add a company |
| 61 | `organization.companies.update` | Organization: Edit | Change or retire a company |
| 62 | `organization.workLocations.list` | Logged in | List work locations |
| 63 | `organization.workLocations.create` | Organization: Edit | Add a work location (any company can use it) |
| 64 | `organization.workLocations.update` | Organization: Edit | Change or retire a work location |
| 65 | `organization.regions.list` | Logged in | List regions (East, West...) |
| 66 | `organization.regions.create` | Organization: Edit | Add a region |
| 67 | `organization.regions.update` | Organization: Edit | Rename or retire a region |
| 68 | `organization.plants.list` | Logged in | List plants (optionally of one company) |
| 69 | `organization.plants.create` | Organization: Edit | Add a plant (SAP plant code) to a company |
| 70 | `organization.plants.update` | Organization: Edit | Change or retire a plant |
| 71 | `organization.plants.setDepartments` | Organization: Edit | Set the departments that run at a plant |
| 72 | `organization.costCenters.list` | Logged in | List cost centres (optionally of one company) |
| 73 | `organization.costCenters.create` | Organization: Edit | Add a SAP cost centre to a company |
| 74 | `organization.costCenters.update` | Organization: Edit | Change or retire a cost centre |
| 75 | `organization.departments.list` | Logged in | List departments (optionally those of one plant) |
| 76 | `organization.departments.create` | Organization: Edit | Add a department |
| 77 | `organization.departments.update` | Organization: Edit | Rename or retire a department |
| 78 | `organization.designations.list` | Logged in | List designations |
| 79 | `organization.designations.create` | Organization: Edit | Add a designation |
| 80 | `organization.designations.update` | Organization: Edit | Rename or retire a designation |
| 81 | `organization.grades.list` | Logged in | List grades |
| 82 | `organization.grades.create` | Organization: Edit | Add a grade |
| 83 | `organization.grades.update` | Organization: Edit | Rename or retire a grade |
| 84 | `organization.positions.list` | Logged in | List positions |
| 85 | `organization.positions.create` | Organization: Edit, or Onboarding: Edit | Add a position |
| 86 | `organization.positions.update` | Organization: Edit | Rename or retire a position |
| 87 | `organization.salaryComponents.list` | Logged in | List salary components (lines of an offer's salary breakup) |
| 88 | `organization.salaryComponents.create` | Salary · Setup: Edit (all companies) | Add a salary component |
| 89 | `organization.salaryComponents.update` | Salary · Setup: Edit (all companies) | Change or retire a salary component |
| 90 | `organization.salaryStructures.list` | Logged in (retired ones: Salary · Setup: View) | List salary structures (how an offer's breakup is worked out from its CTC) |
| 91 | `organization.salaryStructures.create` | Salary · Setup: Edit (all companies) | Add a salary structure with its lines |
| 92 | `organization.salaryStructures.update` | Salary · Setup: Edit (all companies) | Change, re-line or retire a salary structure |
| 93 | `organization.salaryStructures.calculate` | Logged in | The breakup of an annual CTC by the structure an offer matches (or a draft) |
| 94 | `candidates.list` | Onboarding: View | List candidates (offers), optionally by status / company |
| 95 | `candidates.get` | Onboarding: View | Get one candidate by id |
| 96 | `candidates.create` | Onboarding: Edit | Make a new offer (as a draft) |
| 631 | `candidates.ats.masters` | Scoped ATS bridge: Onboarding Edit | Read live placements and hiring choices |
| 632 | `candidates.ats.vacancy` | Scoped ATS bridge: Onboarding Edit | Register a sanctioned ATS vacancy |
| 629 | `candidates.ats.draft` | Scoped ATS bridge: Onboarding Edit | Import a selected application as a draft |
| 630 | `candidates.ats.progress` | Scoped ATS bridge: Onboarding View | Project hiring and joining progress |
| 97 | `candidates.update` | Onboarding: Edit | Change a candidate's details or offer terms |
| 98 | `candidates.send` | Onboarding: Edit | Write the Letter of Intent or the offer letter from the picked template, number it, e-mail it with the candidate's link |
| 99 | `candidates.accept` | Onboarding: Edit | Record that the candidate accepted the newest letter (LOI or offer) on paper (signed copy uploaded) |
| 100 | `candidates.close` | Onboarding: Edit | End the process: declined, expired, withdrawn, backed out or no-show |
| 101 | `candidates.offerLetters.templates` | Onboarding: View | The offer letter or Letter of Intent templates to pick from when sending (+ the suggested one) |
| 102 | `candidates.offerLetters.preview` | Onboarding: View | The offer letter PDF as it would be sent now with a template |
| 103 | `candidates.offerLetters.list` | Onboarding: View | Every letter sent for an offer, with the candidate's online answer |
| 104 | `candidates.offerLetters.download` | Onboarding: View | One sent letter: with the candidate's signature once accepted online, or exactly as sent |
| 105 | `candidates.offerLetters.newLink` | Onboarding: Edit | A new link for the candidate (the old one stops), e-mailed again with optional CC - after acceptance the joining-form link |
| 584 | `candidates.offerLetters.skipOffer` | Onboarding: Edit | Skip the optional formal offer after the accepted LOI and e-mail the joining-form link |
| 106 | `candidates.offerResponse.view` | Public (secret link) | What the candidate's offer page shows |
| 107 | `candidates.offerResponse.download` | Public (secret link) | The candidate downloads their letter |
| 108 | `candidates.offerResponse.sendCode` | Public (secret link) | E-mail the candidate a one-time code |
| 109 | `candidates.offerResponse.accept` | Public (secret link) | The candidate accepts online (code, typed name, their signature) |
| 110 | `candidates.offerResponse.decline` | Public (secret link) | The candidate declines online (code, optional reason) |
| 111 | `candidates.portal.signIn` | Public (secret link + code) | The candidate opens their joining form: starts a candidate session |
| 112 | `candidates.portal.me` | Candidate session | The candidate's joining-form page (numbers masked) |
| 113 | `candidates.portal.save` | Candidate session | The candidate saves sections of their joining form |
| 114 | `candidates.portal.uploadDocument` | Candidate session | The candidate uploads a document (photo, KYC copies, bank proof, certificates) |
| 115 | `candidates.portal.removeDocument` | Candidate session | The candidate removes their own upload before HR checks it |
| 116 | `candidates.portal.document` | Candidate session | The candidate views one of their documents |
| 117 | `candidates.portal.submit` | Candidate session | The candidate submits and signs the joining form online (code + typed name) |
| 118 | `candidates.portal.signOut` | Candidate session | Ends the candidate session |
| 119 | `candidates.joiningForm.get` | Onboarding: View | The candidate's joining-form draft (full numbers) and who changed each section |
| 120 | `candidates.joiningForm.save` | Onboarding: Edit | Save sections of the joining-form draft |
| 121 | `candidates.joiningForm.sendBack` | Onboarding: Edit | Send the submitted form back to the candidate for changes (reason e-mailed) |
| 122 | `candidates.printedForms.print` | Onboarding: View | HR's paper forms of the pack (joining form, Form F, ESIC Form 1, EPF Form 11, medical pages) filled in from the joining form, as one PDF to print and sign |
| 123 | `candidates.documents.list` | Onboarding: View | A candidate's uploaded documents with verification status |
| 124 | `candidates.documents.upload` | Onboarding: Edit | Upload a document (PDF / JPG / PNG, 5 MB) |
| 125 | `candidates.documents.download` | Onboarding: View | Download a document file |
| 126 | `candidates.documents.review` | Onboarding: Edit | Mark a document verified, or rejected with a reason |
| 127 | `candidates.documents.delete` | Onboarding: Edit | Delete a wrong or rejected upload (kept, can be restored) |
| 128 | `candidates.documents.restore` | Onboarding: Edit | Bring back a deleted document |
| 129 | `candidates.documents.requirements` | Onboarding: View | The documents each joining type always needs, and those an offer may ask for (offer form checklist) |
| 130 | `candidates.recordMedical` | Onboarding: Edit | Record the doctor's pre-employment medical report (before joining) |
| 131 | `candidates.confirmJoining` | Onboarding: Edit | Record that the candidate confirmed they are joining |
| 132 | `candidates.joining.checklist` | Onboarding: View | What must be done before joining, item by item |
| 133 | `candidates.joining.complete` | Onboarding: Edit | Joining day: create the employee from the candidate (+ joining tasks, appointment letter) |
| 134 | `candidates.backgroundChecks.list` | Onboarding: View | A candidate's background checks |
| 135 | `candidates.backgroundChecks.create` | Onboarding: Edit | Start a background check (needs the signed consent) |
| 136 | `candidates.backgroundChecks.update` | Onboarding: Edit | Record progress or the result of a check |
| 137 | `candidates.backgroundChecks.delete` | Onboarding: Edit | Remove a check started by mistake |
| 138 | `letterTemplates.list` | Letter templates: View | The letter templates (every kind) |
| 139 | `letterTemplates.kinds` | Letter templates: View | The kinds of letter with the fields and blocks of each (for a new template) |
| 140 | `letterTemplates.get` | Letter templates: View | One template with its text and placeholders |
| 141 | `letterTemplates.create` | Letter templates: Edit | Add a letter template |
| 142 | `letterTemplates.update` | Letter templates: Edit | Change the wording / joining type, or retire a template |
| 143 | `letterTemplates.preview` | Letter templates: View | PDF of (unsaved) wording with example values |
| 144 | `letterTemplates.uploadImage` | Letter templates: Edit | Upload a new letterhead image for a template (the old one is kept) |
| 145 | `letterTemplates.setImage` | Letter templates: Edit | Use a letterhead image uploaded before on a template |
| 146 | `letterTemplates.images` | Letter templates: View | The uploaded letterhead images of one part, to pick from |
| 147 | `letterTemplates.image` | Letter templates: View | One uploaded letterhead image (by id) |
| 148 | `changeHistory.list` | Change history: View (one employee: Employees: View) | Who changed what and when, sign-ins - newest first, filtered |
| 149 | `changeHistory.verify` | Change history: View | Check that no history entry was changed or removed (hash chain) |
| 150 | `employeeLetters.list` | Own record; others: Employee · Documents & letters: View | The letters issued to an employee (appointment, confirmation...) |
| 151 | `employeeLetters.download` | Own record; others: Employee · Documents & letters: View | One issued letter's PDF |
| 152 | `employeeLetters.templates` | Employee · Directory & job: View + Employee · Documents & letters: Edit | The templates of a kind of letter to pick from (+ the suggested one) |
| 153 | `employeeLetters.preview` | Employee · Directory & job: View + Employee · Documents & letters: Edit | The letter as it would be issued now (PDF) |
| 154 | `employeeLetters.issue` | Employee · Directory & job: View + Employee · Documents & letters: Edit | Issue a letter: numbered, kept, e-mailed to the employee |
| 155 | `joiningTasks.types.list` | Joining task types: View (active ones: Onboarding: Edit) | The task list every new employee gets |
| 156 | `joiningTasks.types.create` | Joining task types: Edit | Add a task to the list (team, due days, default person) |
| 157 | `joiningTasks.types.update` | Joining task types: Edit | Change or retire a task on the list |
| 158 | `joiningTasks.assignees` | Onboarding or Joining task types: View | The people a joining task can be given to (Joining tasks: Edit) |
| 159 | `joiningTasks.list` | Joining tasks: View (mine) / Onboarding: View (all) | My tasks / all tasks - open or done, by team, search |
| 160 | `joiningTasks.forEmployee` | Own record; others: Employee · Directory & job: View | One employee's joining tasks |
| 161 | `joiningTasks.createForEmployee` | Onboarding: Edit | Make the joining tasks for an employee added directly (once) |
| 162 | `joiningTasks.complete` | The person it is given to (Joining tasks: Edit) or Onboarding: Edit; a unit from stock also needs the asset stock's authority | Mark a task done - with the unit handed over or the work e-mail when the task records one |
| 163 | `joiningTasks.reopen` | The person it is given to (Joining tasks: Edit) or Onboarding: Edit | Undo "done" or "not needed" |
| 164 | `joiningTasks.assign` | Onboarding: Edit | Give an open task to someone else |
| 165 | `accounts.security.get` | Roles & access: View | The security rules (lockout, sign-in length, password rules) |
| 166 | `accounts.security.update` | Roles & access: Edit (+ password re-entered) | Change the security rules |
| 167 | `candidates.export` | Onboarding: View | The "Offers & candidates" report (Excel) |
| 168 | `changeHistory.export` | Change history: View (one employee: Employees: View) | The change history as an Excel file |
| 169 | `employees.imports.history` | Employees: Edit | The files imported and the ones with errors |
| 170 | `employees.imports.errorReport` | Employees: Edit | A file's rows to fix, as an Excel file |
| 171 | `attendance.overview` | any logged-in employee | what the attendance page and the home page's "Today" card show first |
| 172 | `attendance.days.myMonth` | any logged-in employee (their own) | the employee's month calendar |
| 173 | `attendance.days.employeeMonth` | own | one employee's month |
| 174 | `attendance.days.board` | TEAM / DEPARTMENT: any logged-in employee (their reporting tree / the employees whose HOD they are); ALL: Attendance: View | who is in / late / not in yet / absent / off on a day |
| 175 | `attendance.days.muster` | as `board` | the monthly muster: everyone in the scope x every day |
| 176 | `attendance.days.exportMuster` | as `board` | the muster as Excel |
| 177 | `attendance.days.punches` | as `employeeMonth` | the day's details |
| 178 | `attendance.days.correct` | Attendance: Edit | HR sets the day's status with a reason |
| 179 | `attendance.days.removeCorrection` | Attendance: Edit | takes HR's correction away; the day goes back to what the punches give |
| 180 | `attendance.shifts.list` | any logged-in employee (retired ones: Attendance setup: View) | the shifts |
| 181 | `attendance.shifts.create` | Attendance setup: Edit | adds a shift |
| 182 | `attendance.shifts.update` | Attendance setup: Edit | changes or retires a shift; new times apply from a date (dated) |
| 183 | `attendance.shifts.assign` | Attendance setup: Edit | the schedule pattern and attendance policy of employees from a date |
| 184 | `attendance.shifts.assignments` | own, or Attendance setup: View | one employee's schedules |
| 185 | `attendance.shifts.schedules` | Attendance setup: View | who follows which schedule pattern, policy and holiday list today |
| 186 | `attendance.shifts.patterns.list` | any logged-in employee (retired: Attendance setup: View) | the schedule patterns |
| 187 | `attendance.shifts.patterns.create` | Attendance setup: Edit | adds a schedule pattern |
| 188 | `attendance.shifts.patterns.update` | Attendance setup: Edit | changes, retires or stars (makes the default) a schedule pattern |
| 189 | `attendance.policies.list` | any logged-in employee (retired ones: Attendance setup: View) | the attendance policies |
| 190 | `attendance.policies.create` | Attendance setup: Edit (all companies) | adds an attendance policy |
| 191 | `attendance.policies.update` | Attendance setup: Edit (all companies) | changes the rules from a date, renames, makes default or retires a policy |
| 561 | `attendance.regularizationPolicies.list` | Attendance setup: View | the regularization policies - when a day may be regularized or asked on duty |
| 562 | `attendance.regularizationPolicies.create` | Attendance setup: Edit (all companies) | adds a regularization policy |
| 563 | `attendance.regularizationPolicies.update` | Attendance setup: Edit (all companies) | changes the window, renames or retires a regularization policy |
| 192 | `attendance.locks.months` | Payroll month lock: View (all companies) | a year's attendance months - locked or not, and from when one may be locked |
| 193 | `attendance.locks.checklist` | Payroll month lock: View (all companies) | what is still open in a month before locking (+ the lock review's whole-group counts) |
| 194 | `attendance.locks.lock` | Payroll month lock: Edit (all companies) | locks an attendance month (the whole group) once its regularization windows have closed |
| 195 | `attendance.locks.unlock` | Payroll month lock: Edit (all companies) | opens a locked month again, with a reason |
| 196 | `attendance.locks.setCycleStart` | Attendance setup: Edit (all companies) | the day an attendance month starts |
| 197 | `attendance.holidays.list` | Attendance setup: View | a year's holidays of every list, each with its category and lists (one list's, when asked) |
| 198 | `attendance.holidays.create` | Attendance setup: Edit (every list it goes in) | adds a holiday to holiday lists; a month already worked out is worked out again |
| 199 | `attendance.holidays.update` | Attendance setup: Edit (every list it is / goes in) | changes a holiday or the lists that have it |
| 200 | `attendance.holidays.delete` | Attendance setup: Edit (every list it is in) | removes a holiday |
| 478 | `attendance.punches.preview` | Attendance setup: Edit, per-row scope | Read-only raw punch review |
| 479 | `attendance.punches.exportReview` | Same as preview | Complete masked row-by-row review Excel |
| 480 | `attendance.punches.recalculate` | Attendance setup: Edit, every employee in source | Retry open-day calculation without importing again |
| 589 | `attendance.recalculations.list` | Attendance setup: View | days being worked out again in the background - waiting, running, failed or just done |
| 590 | `attendance.recalculations.retry` | Attendance setup: Edit (the one who made the change, or the whole group) | tries a failed background recalculation again from where it stopped |
| 588 | `attendance.punches.mobile` | Employee self-service | Punch In or Out inside the assigned site |
| 201 | `attendance.punches.upload` | Attendance setup: Edit | Import a reviewed export from the biometric machines |
| 202 | `attendance.punches.uploads` | Attendance setup: View | the earlier uploads |
| 203 | `attendance.punches.unmatched` | Attendance setup: View | the codes on the machines that matched no employee |
| 204 | `attendance.punches.link` | Attendance setup: Edit | gives every unmatched punch of a code to an employee; their days are worked out again |
| 205 | `attendance.punches.addManual` | Attendance setup: Edit | testing only: punches typed by hand for one employee on one day |
| 206 | `attendance.rosters.grid` | Attendance setup: View | the roster: who works which shift on which day |
| 207 | `attendance.rosters.save` | Attendance setup: Edit | sets days of the draft |
| 208 | `attendance.rosters.clear` | as `save` | takes draft days out |
| 209 | `attendance.rosters.publish` | as `save` | publishes the draft days of these employees in the range - attendance follows them; days already come are work |
| 210 | `attendance.shiftChanges.create` | any logged-in employee (their own), Employee self-service only | asks to change one day - goes for approval (approval service) |
| 211 | `attendance.shiftChanges.cancel` | the employee (their own request), Employee self-service only | takes back a request still waiting |
| 212 | `attendance.shiftChanges.mine` | any logged-in employee | the employee's requests and where they stand |
| 591 | `attendance.shiftChanges.setEnabled` | Attendance setup: Edit for all companies | turns employees' shift-change requests on or off for the whole group |
| 213 | `attendance.regularizations.create` | any logged-in employee (their own), Employee self-service only | asks for time to count on a day - a regularization or on duty, by time - goes for approval |
| 592 | `attendance.regularizations.preview` | any logged-in employee | one's own day before asking: the punches, and what a time asked would make of it (a dry run) |
| 214 | `attendance.regularizations.cancel` | the employee (their own request), Employee self-service only | withdraws a request still waiting |
| 215 | `attendance.regularizations.mine` | any logged-in employee | the employee's regularization / on-duty requests and where they stand |
| 564 | `attendance.regularizations.windows` | any logged-in employee | when each of one's own days may be regularized or asked on duty |
| 216 | `approvals.listToDecide` | Logged in, same in both portals | What waits for my decision, of every kind |
| 217 | `approvals.countToDecide` | Logged in, same in both portals | How many requests wait for my decision (the menu) |
| 218 | `approvals.listMine` | Logged in, same in both portals | The requests I raised |
| 219 | `approvals.listDecided` | Logged in, same in both portals | The requests I approved or rejected, and where they stand now |
| 220 | `approvals.get` | The request's people (or as the feature allows) | One request with its steps |
| 221 | `approvals.decide` | The step's approver (a named step in self-service, a role step with that role active) | Approve, or reject with a reason |
| 582 | `approvals.listAllPending` | Active Super Admin or verified Master Control | Group-wide queue of pending & held requests for approval override |
| 583 | `approvals.override` | Active Super Admin (others' requests) or verified Master Control (including own) | Override a missed/held step or full approval chain with a mandatory reason |
| 222 | `approvals.cancel` | The requester (or as the feature allows), in either portal | Take back a request still waiting |
| 223 | `approvals.listHeld` | Approval chains: Edit | Requests nobody can decide - routing to repair |
| 224 | `approvals.retryRouting` | Approval chains: Edit | Send a held request through its chain again |
| 225 | `approvals.chains.list` | Approval chains: View | The approval chains of every kind |
| 226 | `approvals.chains.save` | Approval chains: Edit | Set the steps of a chain (shared, or a company's own) |
| 227 | `approvals.chains.remove` | Approval chains: Edit | Remove a company's own chain |
| 228 | `jobChanges.create` | Request job changes: Edit / Request salary changes: Edit (+ Employee · Salary: View) | Ask for a job / salary change from a day on - goes for approval |
| 229 | `jobChanges.get` | Employees: View, the employee themselves, or the approval's people | One job change |
| 230 | `jobChanges.list` | Employees: View; own (about me / asked by me): any logged-in employee | Job changes, filtered |
| 231 | `jobChanges.export` | Employees: View | Job changes as Excel |
| 232 | `jobChanges.cancel` | The requester, or Employees: Edit | Cancel a change not in force yet |
| 567 | `jobChanges.bulkRevisions.read` | Request salary changes: Edit + Salary: View + Employees: View | The columns of an uploaded increment workbook, with what each probably is |
| 568 | `jobChanges.bulkRevisions.check` | Request salary changes: Edit + Salary: View + Employees: View (per row) | Dry-run validate every row; with `save`, submit all valid rows as per-employee `SALARY_REVISION` approvals |
| 569 | `jobChanges.bulkRevisions.report` | Request salary changes: Edit + Salary: View + Employees: View (per row) | Every row of the increment sheet with status and notes, as Excel (no amounts) |
| 233 | `leave.overview` | Logged in | whether the viewer has a team / department to see, and what they may do |
| 234 | `leave.types.list` | Logged in (retired ones: Leave: View) | the leave types and their rules |
| 235 | `leave.types.create` | Leave: Edit (all companies) | adds a leave type |
| 236 | `leave.types.update` | Leave: Edit (all companies) | changes / retires a leave type |
| 237 | `leave.balances.get` | own; team / department; Leave: View | one employee's balances in a year and every row behind them |
| 238 | `leave.balances.register` | team / department; Leave: View for everyone | everyone's balance of each leave type |
| 239 | `leave.balances.export` | as `register` | the register as Excel |
| 240 | `leave.balances.adjust` | Leave: Edit | HR adds or takes away days with a reason |
| 241 | `leave.balances.runCredits` | Leave: Edit (all companies) | credits the months due and lapses the years ended now |
| 242 | `leave.balances.importTemplate` | Leave: Edit | the opening balances Excel template |
| 243 | `leave.balances.importBalances` | Leave: Edit | checks / saves an Excel of opening balances (all rows or none) |
| 244 | `leave.applications.preview` | Logged in (their own), Employee self-service only | what a leave would take, before applying |
| 245 | `leave.applications.apply` | Logged in (their own), Employee self-service only | applies for leave - goes for approval |
| 246 | `leave.applications.cancel` | the employee (their own), Employee self-service only | withdraws a leave still waiting, or asks to cancel an approved one |
| 247 | `leave.applications.mine` | Logged in | the employee's leave and where it stands |
| 248 | `leave.applications.list` | team / department; Leave: View for everyone | who is on leave over a span |
| 249 | `leave.applications.forApproval` | the approval request's people | the leave behind an approval request, with the balance |
| 250 | `leave.applications.recounts` | Leave: View | approved leave the calendar now counts otherwise |
| 251 | `leave.applications.recount` | Leave: Edit | puts one approved leave right by today's calendar |
| 252 | `leave.compOff.claim` | Logged in (their own), Employee self-service only | claims comp-off for work on a weekly off / holiday - goes for approval |
| 253 | `leave.compOff.cancel` | the employee (their own), Employee self-service only | withdraws a claim still waiting |
| 254 | `leave.compOff.mine` | Logged in | the employee's comp-off claims |
| 255 | `organization.export` | Organization: View (salary components: Salary · Setup: View) | Excel review report |
| 256 | `approvals.export` | Logged in; held mode additionally Approval chains: Edit | Excel review report |
| 257 | `approvals.chains.export` | Approval chains: View | Excel review report |
| 258 | `attendance.days.exportMonth` | Logged in; another employee as employeeMonth | Excel review report |
| 259 | `attendance.days.exportBoard` | Logged in; as board | Excel review report |
| 260 | `attendance.exportSetup` | Attendance setup: View | Excel review report |
| 261 | `attendance.rosters.export` | Attendance setup: View | Excel review report |
| 262 | `employees.exportDirectory` | Logged in; everyone needs Employees: View | Excel review report |
| 263 | `employees.hods.export` | Logged in; heads additionally HOD appointments: View | Excel review report |
| 264 | `joiningTasks.export` | Logged in; MINE Joining tasks: View, ALL Onboarding: View | Excel review report |
| 265 | `joiningTasks.types.export` | As joiningTasks.types.list | Excel review report |
| 266 | `leave.applications.export` | Logged in; as applications.list | Excel review report |
| 267 | `leave.applications.exportMine` | Logged in | Excel review report |
| 268 | `leave.applications.exportRecounts` | Leave: View | Excel review report |
| 269 | `leave.types.export` | Logged in | Excel review report |
| 270 | `approvals.report` | Logged in; team/HOD relationship or scoped area access | Combined leave and attendance request report with messages and history |
| 271 | `attendance.reports.list` | Logged in; team/HOD relationship or Attendance View | Paged attendance detail/exceptions with scoped summaries and filters |
| 272 | `attendance.reports.export` | Same as reports.list | All filtered attendance days, summary and Excel review notes |
| 273 | `attendance.reports.exportPunches` | Same as days.punches | Raw punches owned by one employee work date, with stored provenance |
| 274 | `attendance.holidayLists.list` | any logged-in employee (retired ones: Attendance setup: View) | the named holiday lists and the plants they are the default of |
| 275 | `attendance.holidayLists.create` | Attendance setup: Edit (the list's company / all companies) | adds a holiday list |
| 276 | `attendance.holidayLists.update` | Attendance setup: Edit (the list's company / all companies) | renames, moves to another company or retires a list |
| 277 | `attendance.holidayLists.setPlantDefault` | Attendance setup: Edit (the whole plant) | a plant's default holiday list |
| 278 | `attendance.holidayCategories.list` | any logged-in employee (retired ones: Attendance setup: View) | HR's holiday categories and their colours |
| 279 | `attendance.holidayCategories.create` | Attendance setup: Edit (all companies) | adds a holiday category |
| 280 | `attendance.holidayCategories.update` | Attendance setup: Edit (all companies) | renames, recolours or retires a category |
| 281 | `attendance.holidayLists.assign` | Attendance setup: Edit (covering each person) | employees follow a holiday list from a date - one or many |
| 282 | `attendance.holidayLists.fillMissing` | Attendance setup: Edit | gives everyone without a holiday list their plant's default |
| 283 | `attendance.holidays.copyYear` | Attendance setup: Edit (the lists copied into) | copies last year's holidays into a year, the same lists |
| 284 | `leave.balances.giveMany` | Leave: Edit (covering each person) | gives days of a leave type to many - chosen, or everyone matching |
| 285 | `attendance.holidays.mine` | Logged in (their own) | one's own holidays of a year - those of the list followed on each date |
| 286 | `attendance.holidayLists.ofEmployee` | own, or Employees: View | one employee's holiday list today (the profile's Job tab) |
| 287 | `employees.movements.list` | Employee directory & job: View | Scoped recorded joining/leaving events, full summaries and pagination |
| 288 | `employees.movements.export` | Employee directory & job: View | All matching joining/leaving events as Excel, with review notes |
| 289 | `dailyMovementReports.settings.get` | Active Super Admin only | Daily movement email configuration and eligible HR Head roles |
| 290 | `dailyMovementReports.settings.save` | Active Super Admin only | Save the schedule and HR Head role; delivery stays disabled |
| 291 | `payroll.setup` | Payroll: View | Eligible whole-company India payroll choices and current attendance window |
| 292 | `payroll.list` | Payroll: View | Scoped company/month draft runs and matching pagination totals |
| 293 | `payroll.get` | Payroll: View covering whole company | Run header, pay and attendance periods, people / inputs counts, last refresh |
| 294 | `payroll.create` | Payroll: Edit covering whole company | Create a regular monthly or off-cycle (`BONUS`, `SUPPLEMENTARY`) draft and copy its people and salaries |
| 295 | `payroll.people.list` | Payroll: View covering whole company | The run's people: days (in the run, paid, unpaid, to check), pay worked out or held, manual holds, stretches, flags; salary and earned figures only with Salary: View |
| 296 | `payroll.people.get` | Payroll: View covering whole company | One person's copied stretches, placement, each day as taken from attendance, manual hold, whether their pay is worked out and (with Salary: View) salary and earned lines |
| 297 | `payroll.people.refresh` | Payroll: Edit covering whole company | Rebuild a draft's people and salary copy from the employee records |
| 298 | `payroll.inputs.list` | Payroll: View covering whole company | The run's monthly inputs, searchable and paged |
| 299 | `payroll.inputs.create` | Payroll: Edit covering whole company | Type one input (incentive, canteen...) for a person of a draft run |
| 300 | `payroll.inputs.update` | Payroll: Edit covering whole company | Change an input of a draft run |
| 301 | `payroll.inputs.delete` | Payroll: Edit covering whole company | Remove an input of a draft run |
| 302 | `payroll.calculation.compute` | Payroll: Edit covering whole company | "Work out pay": a draft run's days from the locked attendance, each person's earnings, deductions and employer contributions |
| 303 | `attendance.exemptions.create` | Attendance setup: Edit covering each employee | Mark employees "attendance not tracked" from a day (they count present without punches) |
| 304 | `attendance.exemptions.update` | Attendance setup: Edit covering the employee | End a "not tracked" marker on a day (or let it run on), correct its reason |
| 305 | `attendance.exemptions.delete` | Attendance setup: Edit covering the employee | Remove a "not tracked" marker set by mistake |
| 306 | `payroll.statutory.list` | Payroll: View | The statutory rates, professional-tax and income-tax slabs, the claim heads of income tax, labour welfare fund (one group-wide list) |
| 307 | `payroll.statutory.saveRate` | Payroll: Edit for every company | Add or change one dated rate or limit |
| 308 | `payroll.statutory.deleteRate` | Payroll: Edit for every company | Remove a dated rate |
| 309 | `payroll.statutory.savePtSlabs` | Payroll: Edit for every company | Save the professional-tax slabs of a State from a date |
| 310 | `payroll.statutory.deletePtSlabs` | Payroll: Edit for every company | Remove a State's slabs from a date |
| 311 | `payroll.statutory.saveLwf` | Payroll: Edit for every company | Add or change a State's labour welfare fund from a date |
| 312 | `payroll.statutory.deleteLwf` | Payroll: Edit for every company | Remove a labour welfare fund row |
| 313 | `payroll.statutory.saveTaxSlabs` | Payroll: Edit for every company | Save the income-tax slabs of a regime, tax year and starting age |
| 314 | `payroll.statutory.deleteTaxSlabs` | Payroll: Edit for every company | Remove the slabs of a regime, tax year and starting age |
| 315 | `payroll.taxOpenings.list` | Payroll: View covering the employee's company | Opening tax figures of a tax year (earned and deducted outside this system) |
| 316 | `payroll.taxOpenings.save` | Payroll: Edit covering the employee's company | Add or change an employee's opening tax figures |
| 317 | `payroll.taxOpenings.delete` | Payroll: Edit covering the employee's company | Remove opening tax figures |
| 318 | `payroll.statutory.saveSettings` | Payroll: Edit for every company | Save the payroll settings (TDS counting, big-change %, EPS warning months) |
| 319 | `payroll.send` | Payroll: Edit covering whole company | Work out a draft run once more and send it for approval |
| 320 | `payroll.checks.list` | Payroll: View covering whole company | A run's warnings and their acknowledgements |
| 321 | `payroll.checks.acknowledge` | Payroll: Edit covering whole company | Acknowledge warnings with a comment before sending |
| 322 | `payroll.register.export` | Payroll + Salary: View covering whole company | A run's salary register as Excel (marked DRAFT until final) |
| 323 | `payroll.payslips.preview` | Payroll + Salary: View covering whole company | A person's payslip from a final run with a payslip template (PDF, not stored) |
| 324 | `payroll.payslips.release` | Payroll: Edit covering whole company | Release a final run's payslips with a payslip template |
| 325 | `payroll.payslips.download` | Payroll + Salary: View covering whole company | A person's payslip as it was made (PDF) |
| 326 | `payroll.payslips.mine` | Own record | One's own payslips, every released month |
| 327 | `payroll.payslips.downloadMine` | Own record | One of one's own payslips (PDF) |
| 328 | `payroll.payments.owed` | Payroll payments: View covering whole company | Approved unpaid wages and pending final-wage deadlines |
| 329 | `payroll.payments.batches` | Payroll payments: View covering whole company | The payment batches, newest first |
| 330 | `payroll.payments.batch` | Payroll payments: View covering whole company | One payment batch with its payments |
| 331 | `payroll.payments.createBatch` | Payroll payments: Edit covering whole company | Make a batch (bank / cheque / cash) of people of one company's approved runs |
| 332 | `payroll.payments.removePayment` | Payroll payments: Edit covering whole company | Take a payment out of a batch not sent yet |
| 333 | `payroll.payments.sendBatch` | Payroll payments: Edit covering whole company | Mark a batch sent (uploaded / handed over) |
| 334 | `payroll.payments.markPaid` | Payroll payments: Edit covering whole company | Mark payments paid with the day and the bank's reference (a cheque with its number) |
| 335 | `payroll.payments.markReturned` | Payroll payments: Edit covering whole company | Mark a payment returned (or taken back) with the bank's reason |
| 336 | `payroll.payments.cancelBatch` | Payroll payments: Edit covering whole company | Give up a batch not sent yet |
| 337 | `payroll.payments.paymentList` | Payroll payments: Edit covering whole company | The plain payment list of a bank batch as Excel (full account numbers) |
| 338 | `payroll.payments.hold` | Payroll payments: Edit covering whole company | Hold a person's pay of an approved run, with a reason |
| 339 | `payroll.payments.releaseHold` | Payroll payments: Edit covering whole company | Release a held pay |
| 340 | `payroll.statutory.saveDueDate` | Payroll: Edit for every company | Add or change when a statutory deposit is due |
| 341 | `payroll.statutory.deleteDueDate` | Payroll: Edit for every company | Remove a due date |
| 342 | `payroll.deposits.list` | Statutory deposits: View covering whole company | Each company's month and scheme of the approved runs - due, deposited, due date, where it stands |
| 343 | `payroll.deposits.month` | Statutory deposits: View covering whole company | One company's pay month: each scheme's figures, returns / challans, who is left out |
| 344 | `payroll.deposits.people` | Statutory deposits: View covering whole company | The people of a month's PF or ESIC - number, left out, amounts with Salary View |
| 345 | `payroll.deposits.figures` | Statutory deposits + Salary: View covering whole company | Each person's PF / ESIC / PT / LWF of a month as Excel (not the upload file) |
| 346 | `payroll.deposits.record` | Statutory deposits: Edit covering whole company | Record a return / challan (filed, maybe paid) |
| 347 | `payroll.deposits.update` | Statutory deposits: Edit covering whole company | Correct a recorded return / challan |
| 348 | `payroll.deposits.markPaid` | Statutory deposits: Edit covering whole company | Mark a filed return / challan paid |
| 349 | `payroll.deposits.remove` | Statutory deposits: Edit covering whole company | Remove a return / challan recorded by mistake |
| 350 | `payroll.deposits.leaveOut` | Statutory deposits: Edit covering whole company | Mark people left out of a PF / ESIC return, with why |
| 351 | `payroll.deposits.takeIn` | Statutory deposits: Edit covering whole company | People left out taken in by a later deposit (or not after all) |
| 352 | `payroll.deposits.removeGaps` | Statutory deposits: Edit covering whole company | Remove left-out marks made by mistake |
| 353 | `payroll.deposits.mine` | Own record | Whether one's own PF / ESIC / PT / LWF deductions were deposited, each released month |
| 354 | `masterControl.overview` | Pinned developer account only | Private operational health, execution rhythm, mail retry counts and runtime diagnostics |
| 355 | `masterControl.runs` | Pinned developer account only | Filtered, paged job history with fixed failure guidance |
| 356 | `employees.organisationBoard` | Logged in | Headcount by company or department, classified by employment, workforce, joining, sales, tenure, grade, designation, gender and age band |
| 357 | `masterControl.organisation` | Pinned developer account only | The same headcount within active-role/HOD access — counts only |
| 358 | `employees.exportOrganisationBoard` | Logged in | The organisation board as Excel - the same counts the caller sees |
| 359 | `masterControl.exportOrganisation` | Pinned developer account only | The active-role-scoped headcount as Excel |
| 360 | `payroll.arrears.list` | Payroll: View covering whole company (amounts + Salary View) | A run's arrears of earlier approved months and what it lists instead |
| 361 | `payroll.settlements.leavers` | Payroll: Edit covering whole company | The leavers a final settlement can be made for |
| 362 | `payroll.settlements.create` | Payroll: Edit covering whole company | Make a leaver's final settlement (a run of its own) |
| 363 | `payroll.settlements.get` | Payroll: View covering whole company (amounts + Salary View) | A settlement's leaver, facts, leaving items, notice and clearance |
| 364 | `payroll.settlements.update` | Payroll: Edit covering whole company | Record the notice days short and the clearance |
| 365 | `payroll.settlements.remove` | Payroll: Edit covering whole company | Remove a draft settlement (the regular draft takes the leaver back) |
| 366 | `employees.probation.list` | Employees: View | Working employees grouped by probation due/overdue/confirmed status within scope |
| 367 | `employees.probation.export` | Employees: View | The probation and confirmation report as an Excel file |
| 368 | `employees.documents.queue` | Employees: View + Documents & letters: View (sensitive files masked without their area; review requires Documents Edit and colleague reviewer) | Consolidated pending employee and HR document submissions across visible employees, oldest first |
| 369 | `payroll.variance.get` | Payroll: View covering whole company (amounts + Salary View) | Month-over-month payroll variance comparing a worked-out regular run against a finalised earlier regular run |
| 370 | `payroll.variance.export` | Payroll: View + Salary View covering whole company | Month-over-month payroll variance workbook and summary as Excel |

| 371 | `separations.setup` | Exit management: View | Whole-company policy choices and clearance-role names |
| 372 | `separations.policy` | Exit management: View over whole company | One company clearance policy |
| 373 | `separations.savePolicy` | Exit management: Edit over whole company | Save clearance responsibilities with revision check |
| 374 | `separations.mine` | Employee self-service | Own notice terms and resignation history |
| 375 | `separations.submit` | Employee self-service | Submit own resignation through shared approval |
| 376 | `separations.withdraw` | Employee self-service | Withdraw own pending resignation |
| 377 | `separations.get` | Authenticated, relationship/scope check | Case for employee, scoped HR or approval participant |
| 378 | `separations.list` | Exit management: View | Scoped paginated exit case register |
| 379 | `separations.resolveNotice` | Exit management: Edit | Resolve another employee’s missing notice terms |
| 380 | `separations.export` | Exit management: View | Matching scoped exit case Excel register |
| 381 | `approvals.delegations.options` | Logged in (own ESS or Approval chains View covering whole company) | Active companies where delegation can be configured |
| 382 | `approvals.delegations.list` | Logged in (own ESS or Approval chains View covering whole company) | Paged approval delegations given, received or administered |
| 383 | `approvals.delegations.save` | Logged in (own ESS or Approval chains Edit covering whole company) | Schedule or create a date-window approval delegation |
| 384 | `approvals.delegations.export` | Logged in (own ESS or Approval chains View covering whole company) | Scoped approval delegation register as Excel |
| 385 | `approvals.delegations.revoke` | Logged in (own ESS or Approval chains Edit covering whole company) | Revoke an active or scheduled approval delegation |
| 386 | `employees.profileRequests.mine` | Employee self-service (`selfServiceProcedure`) | Own draft form context and family / nominee change request history |
| 387 | `employees.profileRequests.submit` | Employee self-service (`selfServiceProcedure`) | Submit family details or nominees & Form F change request through approval |
| 388 | `employees.profileRequests.withdraw` | Employee self-service (`selfServiceProcedure`) | Withdraw own pending family or nominee change request |
| 389 | `employees.profileRequests.get` | Logged in (own, scoped Employees View + Personal details View, or approval participant) | Masked before/proposed diff for one change request |
| 390 | `employees.profileRequests.list` | Employees: View + Personal details: View | Scoped paginated queue/history of family & nominee change requests |
| 391 | `attendance.shiftChanges.forApproval` | Request employee, Attendance View covering employee, or approval participant | Shift-change / swap request details for an approval drawer or correction |
| 392 | `attendance.regularizations.forApproval` | Request employee, Attendance View covering employee, or approval participant | Regularization / on-duty request details for an approval drawer or correction |
| 393 | `leave.compOff.forApproval` | Request employee, Leave View covering employee, or approval participant | Comp-off claim details for an approval drawer or correction |
| 394 | `organization.companies.logo` | Logged in | Company workspace logo |
| 395 | `organization.companies.uploadLogo` | Organization: Edit | Replace company workspace logo |
| 396 | `organization.companies.removeLogo` | Organization: Edit | Remove company workspace logo |
| 397 | `approvals.sendBack` | See scoped entry | sendBack |
| 398 | `approvals.resubmit` | Original requester of a `SENT_BACK` request (`canCorrect` & live feature access) | Correct and resubmit a returned request, restarting the current approval chain |
| 399 | `probationReviews.list` | See scoped entry | list |
| 400 | `probationReviews.export` | See scoped entry | export |
| 401 | `probationReviews.start` | See scoped entry | start |
| 402 | `probationReviews.get` | See scoped entry | get |
| 403 | `probationReviews.evaluate` | See scoped entry | evaluate |
| 404 | `probationReviews.propose` | See scoped entry | propose |
| 405 | `probationReviews.retry` | See scoped entry | retry |
| 406 | `overtime.setup` | See scoped entry | setup |
| 407 | `overtime.policy` | See scoped entry | policy |
| 408 | `overtime.savePolicy` | See scoped entry | savePolicy |
| 409 | `overtime.preview` | See scoped entry | preview |
| 410 | `overtime.submit` | See scoped entry | submit |
| 411 | `overtime.get` | See scoped entry | get |
| 412 | `overtime.list` | See scoped entry | list |
| 413 | `overtime.export` | See scoped entry | export |
| 414 | `leave.benefits.setup` | See scoped entry | setup |
| 415 | `leave.benefits.policies` | See scoped entry | policies |
| 416 | `leave.benefits.savePolicy` | See scoped entry | savePolicy |
| 417 | `leave.benefits.options` | See scoped entry | options |
| 418 | `leave.benefits.submit` | See scoped entry | submit |
| 419 | `leave.benefits.get` | See scoped entry | get |
| 420 | `leave.benefits.list` | See scoped entry | list |
| 421 | `leave.benefits.export` | See scoped entry | export |
| 422 | `leave.benefits.transferOptions` | See scoped entry | transferOptions |
| 423 | `assets.setup` | Assets View | Supplies authorised pickers |
| 424 | `assets.list` | Assets View | Searches tags, serial, brand/model and current holder; optionally the categories of some codes |
| 425 | `assets.get` | Assets View | Returns complete navigable history |
| 426 | `assets.save` | Assets Edit | Creates one physical unit |
| 427 | `assets.saveCategory` | Assets Edit | Returnable category requires a recovery stage |
| 428 | `assets.assignees` | Assets Edit | Finds active/on-notice staff |
| 429 | `assets.issue` | Assets Edit | Only inspected-good, serviceable, unassigned units can issue |
| 430 | `assets.recordReturn` | Assets Edit | GOOD physical receipt closes custody; DAMAGED closes custody and opens repair |
| 431 | `assets.logMaintenance` | Assets Edit | Records repair/loss and removes unit from availability |
| 432 | `assets.resolveMaintenance` | Assets Edit | Requires physical custody closed and loss recovered |
| 433 | `assets.recover` | Assets Edit | Explicit physical recovery after Finance closed missing custody |
| 434 | `assets.own` | Employee self-service | Employee can see actual recorded returns and current responsibility, but cannot self-declare equipment returned |
| 435 | `assets.acknowledge` | Employee self-service | Records acknowledgement once; closed custody cannot be acknowledged |
| 436 | `assets.image` | Assets View | Authorises the unit before reading its product photo |
| 437 | `assets.uploadImage` | Assets Edit | Validates actual bytes, stores under readable asset tag, then reauthorises under asset lock |
| 438 | `assets.removeImage` | Assets Edit | Clears the selected image/source under lock; old stored file is retained |
| 439 | `assets.imageSuggestions` | Assets Edit | Queries official Wikimedia Commons API; only public-domain/CC0 PNG/JPEG results are offered |
| 440 | `assets.selectImage` | Assets Edit | Rechecks Commons metadata/licence, permits only Commons/upload hosts, rejects redirects/oversized downloads, validates file bytes and stores locally with source |
| 441 | `assets.export` | Assets View | Same view/search/scope as list, up to 20,000 units |
| 442 | `separations.subjects` | Terminations Edit | Finds candidates for an HR-initiated termination, without granting profile access |
| 443 | `separations.terminate` | Terminations Edit and Exit management Edit | Requires explicitly entered terminationApprovalRequired policy |
| 444 | `separations.clearance` | Authenticated, including retained own access | Own/HR can follow recovery facts; stage owners see their stage, Finance its referrals |
| 445 | `separations.referAsset` | Exit clearance Edit | Only actual outstanding returnable custody for this employee can be referred by its IT/Admin stage owner |
| 446 | `separations.resolveFinance` | Exit clearance Edit | RECOVERED requires physical receipt |
| 447 | `separations.reopenClearance` | Exit management Edit | Restarts signed/current clearance rounds with reason, retaining previous decisions |
| 448 | `separations.applyPolicy` | Exit management Edit | Explicitly replaces only unrouted pending clearance checks with current effective policy |
| 449 | `separations.requestWaiver` | Exit management Edit | Raises separate NOTICE_WAIVER approval |
| 450 | `separations.finalise` | Exit management Edit | After approved LWD, all required signatures and recovery outcomes, records HR administrative closure |
| 451 | `separations.interviews.inbox` | Exit interviews View | Private reviewer workspace |
| 452 | `separations.interviews.questions` | Exit interviews Edit | Company code overrides shared matching code; this is configuration, not employee feedback |
| 453 | `separations.interviews.saveQuestion` | Exit interviews Edit | Choices need distinct options; rating needs ordered bounds |
| 454 | `separations.interviews.get` | Authenticated, including retained own access | Draft answers only to employee |
| 455 | `separations.interviews.save` | Employee self-service, including retained own access | Validates snapshot text/choices/rating, unknown codes and submission-required answers |
| 456 | `separations.interviews.decline` | Employee self-service, including retained own access | Voluntary decline before submission clears draft answers and records actor/time |
| 457 | `separations.interviews.review` | Exit interviews Edit | Submitted/declined questionnaire only |
| 458 | `employees.bulkUpdateMis` | Employees: Edit + Approve job & salary changes: Edit | Bulk update Cost Centre & OUMIS working placement across selected employees (keeps legal billing company) |
| 459 | `payroll.plantReport.get` | Payroll + Salary View (monthly) or Employees + Salary View (active) | Plant-based headcount and total salary breakdown (Working MIS vs Legal Billing + Plant x Billing matrix) |
| 460 | `payroll.plantReport.export` | Payroll + Salary View (monthly) or Employees + Salary View (active) | Downloadable Excel workbook for plant headcount and total salary |
| 565 | `payroll.variablePay.get` | Employees + Salary View (SALARY source) or whole-company Payroll + Salary View (PAYROLL source) | Paginated variable pay & incentives report with KPI tiles |
| 566 | `payroll.variablePay.export` | Same as `payroll.variablePay.get` | Downloadable Excel workbook for variable pay / incentive inputs |
| 570 | `payroll.readiness.get` | Payroll: View (+ Employees / Salary / IDs & bank / Personal per field) | Pre-payroll configuration readiness checklist and scoped missing employee records follow-up |
| 571 | `payroll.readiness.export` | Same as `payroll.readiness.get` | Excel workbook of setup gaps and employee missing-record follow-up (no amounts or secrets) |
| 572 | `payroll.people.hold` | Payroll: Edit covering whole company | Place a manual salary hold (`MANUAL_HOLD`) with a reason on one person of a draft run (never self) |
| 573 | `payroll.people.releaseHold` | Payroll: Edit covering whole company | Release a manual salary hold on one person of a draft run so pay can be worked out again |
| 574 | `employees.layoffs.register` | Employees: View | Scoped HR lay-off & return-to-work register with status summary counts and filter options |
| 575 | `guestHouses.list` | Guest house: View | Scoped guest-house booking deductions and payroll status |
| 576 | `guestHouses.save` | Guest house: Edit | Record or edit a reviewed-amount draft |
| 577 | `guestHouses.setReleased` | Guest house: Edit | Release a charge to regular payroll or withdraw an unreserved charge |
| 578 | `guestHouses.discard` | Guest house: Edit | Remove a draft charge |
| 579 | `guestHouses.readImport` | Guest house: Edit | Inspect a custom guest-house workbook |
| 580 | `guestHouses.checkImport` | Guest house: Edit | Preview a mapped workbook or save checked drafts |
| 581 | `guestHouses.releaseMany` | Guest house: Edit | Release selected drafts to regular payroll together |
| 461 | `loans.types` | Logged in (every type with its settings: Payroll View) | The loan types an employee may ask for, or all of them with HR's settings |
| 462 | `loans.typeSetup` | Payroll: View | The components a loan type can use and whether the caller may change the types |
| 463 | `loans.saveType` | Payroll: Edit for all companies | Add or change a loan type (HR's lending settings) |
| 464 | `loans.preview` | Own (self-service) or Payroll: Edit covering whole company | What a loan of these terms would be, and whether the type's limits allow it |
| 465 | `loans.apply` | Own (self-service) or Payroll: Edit covering whole company | Ask for a loan or advance - goes for approval |
| 466 | `loans.mine` | Own record | One's own loans with the ledger and what is still to come |
| 467 | `loans.list` | Payroll: View covering whole company | The loans of the companies covered in full |
| 468 | `loans.get` | Own, Payroll: View covering whole company, or an approver | One loan with its ledger, pauses and schedule |
| 469 | `loans.setMode` | Payroll: Edit covering whole company (never one's own) | Pay an approved loan with salary or outside payroll |
| 470 | `loans.disburse` | Payroll: Edit covering whole company (never one's own) | Record a loan paid out outside payroll |
| 471 | `loans.cancel` | Payroll: Edit covering whole company (never one's own) | Cancel an approved loan not paid out |
| 472 | `loans.pause` | Payroll: Edit covering whole company (never one's own) | Skip a pay month's instalment |
| 473 | `loans.unpause` | Payroll: Edit covering whole company (never one's own) | Take back a paused month |
| 474 | `loans.prepay` | Payroll: Edit covering whole company (never one's own) | Record money paid back early |
| 475 | `loans.writeOff` | Payroll: Edit covering whole company (never one's own) | Ask to write off what is still owed - goes for approval |
| 476 | `loans.bringOver` | Payroll: Edit covering whole company (never one's own) | Bring over a loan running in SAP / greytHR |
| 477 | `loans.forApproval` | Own, Payroll: View covering whole company, or an approver | The loan of an approval request (the Approvals page) |
| 481 | `canteen.setup` | Canteen View | Companies, department/component pickers, dated policy versions, configuration and original-download capabilities. |
| 482 | `canteen.savePolicy` | Canteen Edit | New immutable policy version. |
| 483 | `canteen.list` | Canteen View | 50 booking rows per page; matching count, first 2,000 release-eligible IDs and total ready count across all matching pages, period cost/discount/charge totals and department summaries. |
| 484 | `canteen.export` | Canteen View | Excel of every matching booking (up to50000). |
| 485 | `canteen.previewImport` | Canteen Edit | Counts, first100 masked issues, period and reviewToken. |
| 486 | `canteen.importFile` | Canteen Edit | Retained import id and added count. |
| 487 | `canteen.exportImportReview` | Canteen Edit | Excel review of every source row. |
| 488 | `canteen.importHistory` | Canteen View | Most recent50 retained upload metadata rows. |
| 489 | `canteen.downloadOriginal` | Canteen View | Retained original XLSX file. |
| 490 | `canteen.correctPrice` | Canteen Edit | Booking id. |
| 491 | `canteen.previewRelease` | Canteen Edit | Count, known actual basis total, employee charge total, first50 items and reviewToken. |
| 492 | `canteen.release` | Canteen Edit | Released count. |
| 493 | `canteen.voidCharge` | Canteen Edit | voided:true. |
| 494 | `candidates.recruitment.view` | Onboarding: View | Read the current approval version and history. |
| 495 | `candidates.recruitment.people` | Onboarding: Edit | Confirm the vacancy manager and search appointed HODs across companies. |
| 496 | `candidates.recruitment.submit` | Onboarding: Edit | Submit terms and route for mandatory sequential review. |
| 564 | `candidates.recruitment.loiPreview` | Anyone who sees the hiring review | The LOI a hiring review was sent with, as a PDF |
| 497 | `candidates.recruitment.inbox` | Logged-in employee | List assigned open hiring requests; with `requestId`, one pending review read-only for a Super Admin / Master Control override. |
| 498 | `candidates.recruitment.decide` | Assigned approval reviewer | Approve, return or reject a request at the current step. |
| 499 | `candidates.recruitment.approveBatch` | Assigned approval reviewer | Approve selected current steps as a single transaction. |
| 614 | `candidates.recruitment.documents` | Anyone who sees the hiring review | The review's documents (payslips, education, other) and whether the viewer may approve them |
| 615 | `candidates.recruitment.documentFile` | Anyone who sees the hiring review | One of the review's documents, as the file |
| 616 | `candidates.recruitment.decideDocument` | The review's HR Head | Approve or reject one of the review's documents |
| 617 | `candidates.documents.photo` | The hiring review's approvers, Master Control | The candidate's photo (image) |
| 618 | `candidates.documents.uploadPhoto` | Onboarding: Edit, the review's approvers, Master Control | Add or change the candidate's photo |
| 619 | `employees.salaries.list` | Salary · Details: View | One page of employees with their current salary - CTC, monthly gross, breakup (the Salaries page) |
| 620 | `employees.salaries.export` | Salary · Details: View | Every matching employee with their current salary, as Excel |
| 621 | `employees.salaries.get` | Logged in: one's own; others: Salary · Details View, or Employee · Salary: View | One employee's salary as the profile's Salary tab shows it (the Salaries page's default view) |
| 622 | `candidates.duplicates` | Onboarding: Edit | Employees already using a new offer's mobile / e-mail |
| 623 | `masterControl.operations` | Pinned developer account only | Worker schedules, action history, recovery and maintenance |
| 624 | `masterControl.incidents` | Pinned developer account only | Paged failed-job incidents with recorded decisions |
| 625 | `masterControl.queue` | Pinned developer account only | Paged mail retry metadata |
| 626 | `masterControl.act` | Pinned developer account only | Confirm and audit an operator action |
| 627 | `masterControl.checkMail` | Pinned developer account only | Verify SMTP connection and configured sign-in |
| 500 | `payroll.statutory.saveClaimHead` | Payroll: Edit for every company | Add or change a claim head of income tax (what an employee may claim) |
| 501 | `payroll.statutory.deleteClaimHead` | Payroll: Edit for every company | Remove a claim head nobody declared under |
| 502 | `payroll.taxDeclarations.mine` | Logged in (their own) | One's tax regime, declaration and tax sheet of a tax year |
| 628 | `payroll.taxDeclarations.calculate` | Logged in (their own) | Tax calculator: the tax at any CTC, structure and claims, both regimes - nothing saved |
| 503 | `payroll.taxDeclarations.chooseRegime` | Logged in (their own), Employee self-service only | Choose one's tax regime inside the period HR opened |
| 504 | `payroll.taxDeclarations.saveMine` | Logged in (their own), Employee self-service only | Save one's declaration: typed claims and rent |
| 505 | `payroll.taxDeclarations.list` | Payroll: View covering whole company | The people of a company in a tax year with their regime and what they declared |
| 506 | `payroll.taxDeclarations.get` | Payroll: View covering whole company (the tax sheet: also Salary: View) | One employee's regime, declaration and tax sheet |
| 507 | `payroll.taxDeclarations.save` | Payroll: Edit covering whole company (never one's own) | Enter or correct an employee's declaration (a paper form) |
| 508 | `payroll.taxDeclarations.setRegime` | Payroll: Edit covering whole company (never one's own) | Set an employee's tax regime, with the reason |
| 509 | `payroll.taxDeclarations.saveYearSetting` | Payroll: Edit for every company | Set the regime choice period and the proof period of a tax year |
| 510 | `payroll.taxDeclarations.uploadProof` | Logged in: one's own in Employee self-service; an employee's with Payroll: Edit covering whole company | Attach a proof file to a line of a declaration |
| 511 | `payroll.taxDeclarations.deleteProof` | As uploadProof | Remove a proof file |
| 512 | `payroll.taxDeclarations.downloadProof` | Logged in: one's own; an employee's with Payroll: View covering whole company | Open a proof file |
| 513 | `payroll.taxDeclarations.review` | Payroll: Edit covering whole company (never one's own) | Accept in full / in part or reject the lines of an employee's declaration |
| 514 | `payroll.deposits.taxQuarter` | Statutory deposits + Salary: View covering whole company | A quarter's income tax (salary or consultants' fees) person by person with PAN, its challans, as Excel (not the official file) |
| 515 | `payroll.taxDeclarations.yearSheet` | Payroll + Salary: View covering whole company | The tax year of a company's approved runs person by person with PAN, as Excel (not an official certificate) |
| 516 | `employees.openingSalaries.read` | Salary: Edit + Employees: View | The columns of an uploaded salary sheet, with what each probably is |
| 517 | `employees.openingSalaries.check` | Salary: Edit + Employees: View, covering each row's person | Check every row of HR's salary sheet; with `save`, load the opening salaries (all loadable rows, or none) |
| 518 | `employees.openingSalaries.report` | Salary: Edit + Employees: View, covering each row's person | Every row of the sheet with what loading it would do, as Excel (no amounts) |
| 519 | `payroll.comparison.read` | Payroll + Salary: View covering whole company | The columns of an uploaded salary register, with what each probably is |
| 520 | `payroll.comparison.compare` | Payroll + Salary: View covering whole company | Compare the old payroll's salary register with what a pay run worked out, person by person and figure by figure |
| 521 | `payroll.comparison.report` | Payroll + Salary: View covering whole company | Every difference of that comparison as Excel |
| 522 | `candidates.approvedPositions.list` | Onboarding: View | Scoped approved vacancies with available/reserved/filled openings |
| 523 | `candidates.approvedPositions.get` | Onboarding: View | One approved vacancy and its approved terms |
| 524 | `candidates.approvedPositions.create` | Onboarding: Edit | Record an already-approved vacancy using HRMS masters |
| 525 | `candidates.approvedPositions.update` | Onboarding: Edit (a vacancy in use: Super Admin / Master Control) | Correct approved terms with a version check |
| 526 | `candidates.approvedPositions.close` | Onboarding: Edit | Close or reopen an approved position |
| 527 | `candidates.approvedPositions.people` | Onboarding: Edit | Manager search and appointed-HOD search across the group, plus the post's HOD and working posts |
| 528 | `candidates.approvedPositions.replacement` | Onboarding: Edit | Resolve a replacement employee ID; salary separately restricted |
| 529 | `payroll.comparison.save` | Payroll: Edit + Salary: View covering whole company | Keep a register comparison: the register file, the counts and every difference (the run's current one is replaced until it is signed off) |
| 530 | `payroll.comparison.saved` | Payroll + Salary: View covering whole company | The run's kept comparison - where it stands, whether it is outdated - with a page of its differences and their reasons |
| 531 | `payroll.comparison.explain` | Payroll: Edit + Salary: View covering whole company | HR's reason on one, several or all filtered differences of the kept comparison |
| 532 | `payroll.comparison.send` | Payroll: Edit + Salary: View covering whole company | Send the kept comparison for sign-off through the approval service |
| 533 | `payroll.comparison.file` | Payroll + Salary: View covering whole company | The register file kept with a comparison |
| 534 | `payroll.taxOpenings.sheetRead` | Payroll: Edit | The columns of an uploaded sheet of opening tax figures, with what each probably is |
| 535 | `payroll.taxOpenings.sheetCheck` | Payroll: Edit covering each row's person's whole company | Check every row of the sheet of opening tax figures; with save: load them, all the rows that can be loaded or none |
| 536 | `payroll.taxOpenings.sheetReport` | Payroll: Edit covering each row's person's whole company | Every row of that sheet with what loading it would do, as Excel (no amounts) |
| 537 | `loans.sheetRead` | Payroll: Edit | The columns of an uploaded sheet of the old system's running loans, with what each probably is |
| 538 | `loans.sheetCheck` | Payroll: Edit covering each row's borrower's whole company | Check every row of the loans sheet; with save: bring the loans over, all the rows that can be loaded or none |
| 539 | `loans.sheetReport` | Payroll: Edit covering each row's borrower's whole company | Every row of that sheet with what loading it would do, as Excel (no amounts) |
| 540 | `loans.takeBack` | Payroll: Edit covering the borrower's whole company | Take back a loan brought over by mistake, while nothing was recovered on it here (cancelled, never deleted) |
| 541 | `payroll.inputs.sheetRead` | Payroll: Edit covering whole company (a draft run) | The columns of an uploaded sheet of the month's inputs, with what each probably is, and the components an input can be typed on |
| 542 | `payroll.inputs.sheetCheck` | Payroll: Edit covering whole company (a draft run) | Check every row of the sheet of the month's inputs; with save: load them, all the rows that can be loaded or none |
| 543 | `payroll.inputs.sheetReport` | Payroll: Edit covering whole company (a draft run) | Every row of that sheet with what loading it would do, as Excel |
| 544 | `payroll.arrears.recover` | Payroll: Edit + Salary: View covering whole company | Recover a month listed as overpaid as instalments - asked for through the approval service |
| 545 | `payroll.inputs.close` | Payroll: Edit covering whole company (a draft run) | Close a run's monthly inputs - nothing typed changes after it; sending needs it |
| 546 | `payroll.inputs.reopen` | Payroll: Edit covering whole company (a draft run) | Reopen a run's monthly inputs, with the reason |
| 547 | `payroll.monthClose.get` | Payroll + Payroll payments + Statutory deposits: View covering whole company | A company's pay month: its runs, its books (payments and deposits), what stops closing it, its closes |
| 548 | `payroll.monthClose.close` | Payroll + Payroll payments + Statutory deposits: Edit covering whole company | Close the month once its books match |
| 549 | `payroll.monthClose.reopen` | Payroll + Payroll payments + Statutory deposits: Edit covering whole company | Reopen a closed month, with the reason |
| 550 | `payroll.statutory.wageCheck` | Logged in | A salary breakup checked against the Labour Codes' wage rule (B1) |
| 551 | `payroll.ctcStatements.list` | Payroll + Salary: View covering whole company | A company's CTC statement templates and whole-company batches (B3) |
| 552 | `payroll.ctcStatements.preview` | Payroll + Salary: View covering whole company | One employee's CTC statement as it would be issued (PDF) |
| 553 | `payroll.ctcStatements.issue` | Payroll: Edit + Salary: View covering whole company | Issue one employee's CTC statement |
| 554 | `payroll.ctcStatements.issueCompany` | Payroll: Edit + Salary: View covering whole company | Ask for every CTC statement of a company (made by a job) |
| 555 | `accounts.bulkLogins.candidates` | Roles & access: Edit | The people without a login the viewer may give one to (A2) |
| 556 | `accounts.bulkLogins.create` | Roles & access: Edit | Give up to 25 employees a login, each e-mailed a temporary password |
| 557 | `accounts.bulkLogins.sheetRead` | Roles & access: Edit | The columns of an Excel list of employee codes |
| 558 | `accounts.bulkLogins.sheetCheck` | Roles & access: Edit | Who of an Excel list can get a login, who is left out and why |
| 559 | `POST /api/v2/attendance/asca/swipes` | Signed Kent request | Receive device-selected In/Out punches |
| 560 | `POST /api/v2/attendance/kent/webhook` | Kent bearer secret and configured account | Convert Kent recognition events to swipe rows |
| 561 | `employees.stagePay` | Own record; others: Salary · Details View, or Employee · Salary: View | An employee's employment stage, its dates and the planned pay of the stages ahead |
| 562 | `employees.saveStagePay` | Employee · Salary: Edit (never one's own) | Change the planned pay of an employee's stages still ahead |
| 563 | `probationReviews.recordPf` | Probation reviews: Edit (never one's own); a UAN also IDs, bank & statutory: Edit | Record the PF details of an approved move into probation |
| 564 | `employees.revealNumber` | Own record; others: scoped Directory + IDs & bank View | Reveal a single ID or bank account number on demand |
| 565 | `candidates.declareMedical` | Onboarding: Edit + Employee · Medical: View | HR declares the candidate fit / fit with restrictions / unfit from the joining form's medical answers |
| 566 | `employees.recordMedicalReport` | Employee · Directory View + Employee · Medical: Edit (never one's own) | Record the doctor's pre-employment medical report after joining |
| 567 | `announcements.mine` | Logged in | The announcements addressed to me: showing today and ended in the last year |
| 568 | `announcements.file` | Its readers; others: Announcements: View over the whole audience | Open a file attached to an announcement |
| 569 | `announcements.list` | Announcements: View | Every announcement whose whole audience the View covers, with its status |
| 570 | `announcements.create` | Announcements: Edit over the whole audience | Post an announcement for a group of employees |
| 571 | `announcements.update` | Announcements: Edit over the old and new audience | Change an announcement's text, days or audience |
| 572 | `announcements.withdraw` | Announcements: Edit over the whole audience | Take an announcement down early (kept for the record) |
| 573 | `announcements.addFile` | Announcements: Edit over the whole audience | Attach a PDF / JPG / PNG to an announcement |
| 574 | `announcements.removeFile` | Announcements: Edit over the whole audience | Take a file off an announcement (its stored copy is kept) |
| 660 | `mailSettings.get` | E-mail settings: View (all companies) | Every kind of e-mail with its switch, and the addresses that never get e-mail |
| 661 | `mailSettings.setSwitches` | E-mail settings: Edit (all companies) | Switch one kind of e-mail, or several, on or off |
| 662 | `mailSettings.blockAddress` | E-mail settings: Edit (all companies) | Add an address that never gets e-mail |
| 663 | `mailSettings.unblockAddress` | E-mail settings: Edit (all companies) | Take an address off that list |
| 605 | `candidates.intakeDrafts.get` | Onboarding: Edit | The caller's saved candidate, vacancy or Complete joining form, or none |
| 606 | `candidates.intakeDrafts.save` | Onboarding: Edit | Save that form on this login, replacing the previous copy |
| 607 | `candidates.intakeDrafts.discard` | Onboarding: Edit | Delete the caller's saved form when it is still the copy they opened |
| 608 | `joiningTasks.markNotNeeded` | The person it is given to (Joining tasks: Edit) or Onboarding: Edit | Close an open joining task as not needed, with a compulsory reason |
| 609 | `joiningTasks.types.assetCategories` | Joining task types: View | The asset categories a task that hands over a unit can name |
| 610 | `attendance.locks.export` | Payroll month lock: View (all companies) | A year's attendance month locks as Excel (moved from Attendance setup's export) |
| 611 | `attendance.locks.review` | Payroll month lock: View (all companies) | The lock review: one page of everyone's attendance month, each day's two sessions, with filters |
| 612 | `attendance.locks.exportReview` | Payroll month lock: View (all companies) | The lock review as Excel - everyone the filters list, two columns a day |

---

## health

### `health.check`
- **HTTP:** `POST /api/rpc/health/check` · **Code:** `backend/src/modules/health/`
- **Access:** Public (stays public - used by monitoring)
- **Scope:** not limited by data access (public).
- **Input:** none
- **Returns:** `{ status: 'ok', checkedAt: Date }`
- **What it does:** runs a trivial query against the database.
- **Errors:** `503 SERVICE_UNAVAILABLE` "Database is unreachable" when the database does not answer.

Finite file responses (2026-11-30): the shared RPC request interceptor discards a completed procedure's response body
when its client connection has already aborted, before the Node adapter constructs its multipart stream. This avoids
a closed-producer crash for cancelled preparing exports. It changes no authorization or file contents for a connected
client, and completed actions retain their ordinary audit behavior.

## employees

### `employees.list`
- **Sales classification update:** Sales reporting (2026-11-30): optional `salesGroups: (SALES | NON_SALES | NONE)[]`, at most three; NONE is unclassified, not Non-sales. Items include nullable `salesClassification`; the sales facet uses NONE for null. Lists and facets retain Employee View scope.
- **Cross-company Cost Centre & OUMIS update (2026-12-02):** optional `costCenterIds`, `misCompanyIds`, `misPlantIds`, `misDepartmentIds`; items include `costCenter { id, code, name, company, plant } | null` and `oumis { id, company, plant, department } | null`; `facets` includes `costCenterId`.
- **HTTP:** `POST /api/rpc/employees/list` · **Code:** `backend/src/modules/employees/`
- **Access:** Employees: View.
- **Scope:** employees inside the caller's Employee · Directory & job View data access (`directoryScopeWhere`: legal placement OR destination `oumisPost` / cross-company `costCenter` when `oumisPostId` is unset) - the list, the filter counts and the tiles; PF / ESIC numbers only where Employee · IDs, bank & statutory View covers the legal placement.
- **Input (optional):**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `search` | string | no | up to 100 chars; every word must match the code or a part of the name |
  | `companyIds`, `plantIds`, `workLocationIds`, `departmentIds`, `costCenterIds`, `designationIds`, `gradeIds` | number[] | no | any of these (several values per filter - 2026-11-16; plants 2026-11-18; grades 2026-11-28; cost centres 2026-12-02) |
  | `misCompanyIds`, `misPlantIds`, `misDepartmentIds` | number[] | no | filter by working MIS placement (`oumisPost`, falling back to `costCenter` company/plant when unset, then legal placement) |
  | `employmentTypes` | EmploymentType[] | no | any of these |
  | `workforceCategories` | (`WHITE_COLLAR` \| `BLUE_COLLAR`)[] | no | any of these |
  | `joiningTypes` | (`REGULAR` \| `CONSULTANT_INTERN` \| `OVERSEAS`)[] | no | any of these (2026-11-28 - the organisation board's counts open these people) |
  | `reportingManagerCode` | string | no | only the employees who report to this employee (2026-11-16) |
  | `status` | `ACTIVE` \| `ON_NOTICE` \| `EXITED` \| `WORKING` | no | `WORKING` = active and on notice, the people the organisation board counts (2026-11-28) |
  | `numbersPending` | boolean | no | `true`: only those with PF / ESIC numbers still to record (2026-11-15) |
  | `joinedFrom` | Date | no | only those who joined on or after this date (2026-11-15) |
  | `sort` | `code` \| `name` \| `joined` \| `designation` \| `department` \| `company` | no | default `code` |
  | `direction` | `asc` \| `desc` | no | default `asc` |
  | `page` | number | no | 1 = first page (default) |
  | `pageSize` | number | no | 1-100, default 25 |

- **Returns:** `{ items: [{ employeeCode, name, status, employmentType, workforceCategory, dateOfJoining, company {id, code, name}, plant {id, plantCode, name}, workLocation {id, name},
  department {id, name}, designation {id, name}, position {name} | null, costCenter {id, code, name, company {id, code, name}, plant {id, plantCode, name} | null} | null, oumis {id, company {id, code, name}, plant {id, plantCode, name}, department {id, code, name}} | null, reportingManager {employeeCode, name} | null,
  functionalManager {employeeCode, name} | null, pendingNumbers }], total, page, pageSize, summary, facets }`,
  in the chosen order. `facets` (2026-11-16): for `companyId`, `plantId`, `workLocationId`, `departmentId`, `costCenterId` (2026-12-02), `designationId`,
  `gradeId`, `employmentType`, `workforceCategory`, `joiningType` (2026-11-28) - `[{ value, count }]` how many employees each value would show with the other
  filters applied (a filter's own ticks do not shrink its counts; `value: null` = not set, e.g. no department). `summary` (the employees inside the caller's data access, whatever the filters - the page's stat tiles, 2026-11-15): `{ active, onNotice,
  exited, joinedThisMonth, numbersPending }` (`numbersPending`: active employees with PF / ESIC numbers to record).
  `pendingNumbers`: the PF / ESIC numbers still to record - `UAN` and `PF member number` where PF applies, `ESIC IP
  number` where ESIC applies (given after joining; see `updateStatutoryNumbers`).
- **What it does:** the employee directory. The PF / ESIC numbers still to record are IDs information (2026-11-16):
  without Employee · IDs, bank & statutory View `pendingNumbers` is empty, `summary.numbersPending` null and the
  `numbersPending` filter is ignored.
- **Errors:** `400` invalid input · `403` (see Access).

### `employees.getByCode`
- **HTTP:** `POST /api/rpc/employees/getByCode` · **Code:** `backend/src/modules/employees/`
- **Access:** any logged-in employee for their **own** code (everything); anyone else's record needs Employee directory
  & job: View, and each part its own area (split 2026-11-16): without **Employee · Personal** View the personal
  columns (parents, gender, date of birth, marital, religion, category, blood group, height / weight, identification
  mark, hobbies, disability) are null and `addresses`, `emergencyContacts`, `qualifications`, `certifications`,
  `previousJobs`, `familyMembers`, `nominees` are empty; without **Employee · IDs, bank & statutory** View
  `identityDocuments`, `bankAccounts` are empty and `statutory` null; the answer then says so with
  `personalDetailsHidden`, `idsBankHidden` (and `documentsHidden` for the documents area). Salary and medical as
  below (their areas, also with Employee · Directory & job for someone else's).
- **Scope:** one's own record; anyone else's: Employee · Directory & job View covering legal placement OR destination `oumisPost` / `costCenter` (else `404` "No employee found"); every sensitive part (personal, IDs & bank, documents, medical, salary) and all writes require access over the employee's **legal placement** (`legalView: true` — read-only destination MIS viewers get `legalView: false` with `personalDetailsHidden`, `idsBankHidden`, `documentsHidden`, `salary: null`, `medicalInfo: null`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | trimmed, upper-cased, 1-30 chars (`" rml001 "` finds `RML001`) |

- **Returns:** the employee - `legalView: boolean` (true for own record or legal-placement Employee View; false for read-only destination MIS view), official (`employeeCode`, `joiningType`, `employmentType`, `workforceCategory`,
  `dateOfJoining`, `contractEndDate`, `probationEndDate`, `noticeMonthsProbation`, `noticeMonthsConfirmed` (from the
  offer; "1M" / "30D" since 2026-12-22, a bare number is months), `confirmationDate`, `dateOfLeaving`, `status`), placement
  (`company {id, code, name}`, `plant {id, plantCode, name}`, `workLocation {id, name, countryCode, address, postalCode, region {name} | null}`
  (the address and region of the location - 2026-11-19), `department`, `designation`, `grade`, `position` (2026-11-19) as
  `{id, name}`, `costCenter {id, code, name, company {id, code, name}, plant {id, plantCode, name} | null}` or null (2026-12-02), `oumis {id, company {id, code, name}, plant {id, plantCode, name}, department {id, code, name}}` or null (2026-12-02), `reportingManager` as `{employeeCode, name}` or null - 2026-11-16,
  `functionalManager` as `{employeeCode, name}` or null (shown only - 2026-11-19), `hod` - their HOD post (`oumisPostId ?? legalPlantDepartmentId`, 2026-12-02): `{ postId, company (code), plant {plantCode, name}, department (name), holder {employeeCode, name, since, until | null} | null (nobody heads it now - HR approves; the employee themselves when they head it; `until` a planned end), next {employeeCode, name, from} | null (appointed from a later moment) }`; every employee has one - department required since 2026-11-19), personal (`salutation` (from the offer), names, `fatherName`, `motherName`, `gender`, `dateOfBirth`, `placeOfBirth`, `maritalStatus`, `spouseName`, `marriageDate`,
  `countryOfOrigin`, `nationality`, `religion`, `category`, `bloodGroup`, `heightCm`, `weightKg`, `identificationMark`,
  `hobbies`, `isPhysicallyDisabled`, `disabilityType`, `disabilityPercent`) and contact (`workEmail`, `personalEmail`, `mobile`, `alternateMobile`);
  `medicalInfo` (the medical information as in `joiningForm.save` + `consentAt`, `consentById`) only for the employee
  themselves or **Medical information: View** - else null, with `medicalInfoHidden: true` when there is some;
  `salary` (the salary in effect today: `effectiveFrom`, `annualCtc`, `performancePayAnnual`, `currency`, `note | null`, `lines[]` of
  `{ monthlyAmount, salaryComponent { id, name, kind } }` in the components' order) only for the employee themselves or
  **Salary: View** - else null, with `salaryHidden: true` when there is one (2026-11-15);
  `joining` also has the office-use checklist `joiningFormalitiesCompletedAt` / `joiningFormalitiesCompletedBy` (HR's
  tick that everything of the joining is done - not `completedAt`, the record being created), `payrollUpdatedAt` /
  `payrollUpdatedBy`, `idCardIssuedAt` / `idCardIssuedBy`,
  `inductionDate`, HR's fitness declaration (`medicalDeclaration`, `medicalDeclarationNote`, `medicalDeclaredAt`,
  `medicalDeclaredBy` - 2026-12-14) and the pre-employment medical report, copied from onboarding or recorded after joining
  (`medicalResult`, `medicalExamDate`, `medicalExaminer`, `medicalRestrictions`) - only with Medical covering the
  employee, else null with `medicalHidden: true` when either is recorded - 2026-11-23);
  plus `addresses[]`, `emergencyContacts[]`, `identityDocuments[]` (`id`, `type`, **`numberLast4`**, `nameOnDocument`,
  `issuingCountry`, `validFrom`, `validUntil`), `bankAccounts[]` (`id`, `bankName`, `branch`, `accountHolderName`,
  **`accountNumberLast4`**, `ifsc`, `accountType`, `isSalaryAccount`), `statutory` (all EPF / ESIC answers, UAN, PF and
  ESIC numbers, or null), `qualifications[]` (`qualification`, `institute`, `yearOfPassing`, `specialization`, `score`),
  `certifications[]` (`name`, `issuedBy`, `certifiedOn`, `specialization`, `score`), `previousJobs[]` (`employerName`,
  `designation`, `fromDate`, `toDate`, `reasonForLeaving`), `familyMembers[]` (`name`, `relationship`, `gender`,
  `dateOfBirth`, **`aadhaarLast4`**, `preExistingDisease`, `livesWithEmployee`, `residenceTown`, `residenceState`),
  `nominees[]` (`scheme`, `name`, `relationship`, `dateOfBirth`, `address`, `sharePercent`, `guardianName`, `guardianAddress`), `createdAt` /
  `createdBy`, `updatedAt` / `updatedBy` (persons), `joining` (`{ completedAt, completedBy, formDate,
  declarationAcceptedAt }`, null for imported employees) and `candidateId` (the offer joined from, or null).
  Identity and bank numbers remain masked in this response, with only the last 4 digits and record ID. An explicit eye action may reveal one number through `employees.revealNumber` (user approval, 2026-12-14).
- **What it does:** the employee profile. A code the employee had before a company transfer finds them too (2026-11-20 - the answer has their code now).
- **Errors:** `400` invalid input · `403 FORBIDDEN` someone else's code without Employees: View · `404 NOT_FOUND`
  "No employee found with code X".

### `employees.revealNumber`
- **HTTP:** `POST /api/rpc/employees/revealNumber` · **Code:** `backend/src/modules/employees/`
- **Access:** own record; others: Employee · Directory & job View and Employee · IDs, bank & statutory View.
- **Scope:** own record or both View permissions over the employee's legal placement; never destination MIS-only access. The selected record must belong to that employee.
- **Input:** `employeeCode` (required, same normalization as getByCode), `kind` (required, IDENTITY or BANK), `id` (required, positive integer from the profile).
- **Returns:** `{ number: string }`, only the requested decrypted number, with Cache-Control: no-store.
- **What it does:** explicitly reveals one number on demand; logs actor, subject and record metadata without the number in server logs. Ordinary profile and joining-form reads stay masked.
- **Errors:** 400 invalid input, 401 not signed in, 403 missing area permission, 404 outside legal access or record not found.

### `employees.export`
- **Sales classification update:** Sales reporting (2026-11-30): same optional `salesGroups` filter as the list; adds readable Sales classification, Grade and Joining type columns. Filter notes use labels and scoped matching placement names, not JSON or database ids.
- **Cross-company Cost Centre & OUMIS update (2026-12-02):** supports `costCenterIds`, `misCompanyIds`, `misPlantIds`, `misDepartmentIds` and exports `Cost centre company` + `OUMIS` columns with readable MIS filter notes.
- **HTTP:** `POST /api/rpc/employees/export` · **Code:** `backend/src/modules/employees/`
- **Access:** Employees: View.
- **Scope:** employees inside the caller's Employee · Directory & job View data access (`directoryScopeWhere`); PF / ESIC numbers only where Employee · IDs, bank & statutory View covers legal placement.
- **Input (optional):** the filters and order of `employees.list` (`search`, `companyIds`, `plantIds`, `workLocationIds`, `departmentIds`, `costCenterIds`,
  `designationIds`, `gradeIds`, `employmentTypes`, `workforceCategories`, `joiningTypes`, `misCompanyIds`, `misPlantIds`, `misDepartmentIds`, `reportingManagerCode`, `status` (incl. `WORKING`), `numbersPending`, `joinedFrom`,
  `sort`, `direction`) - no paging.
- **Returns:** a file `employees-YYYY-MM-DD.xlsx` - one row per matching employee (up to 20 000): code, name, status,
  company, plant, work location, department, designation, position, employment type, workforce, date of joining, reporting manager (code and name),
  functional manager (code and name), cost centre, cost centre company, OUMIS (working plant-department), the PF / ESIC numbers still to record.
- **What it does:** the directory as an Excel file (old HRMS export, 2026-11-16). The "PF / ESIC numbers to record"
  column only with Employee · IDs, bank & statutory View.
- **Errors:** `400` invalid input · `403` (see Access).

- **Review format (2026-11-24):** shared Excel review-report formatting and separate Review notes sheet described above; existing data columns and authorization retained. More than 20,000 matching records returns `400 BAD_REQUEST` with instructions to narrow filters; no silently truncated workbook.

### `employees.search`
- **HTTP:** `POST /api/rpc/employees/search` · **Code:** `backend/src/modules/employees/`
- **Access:** Employees: View.
- **Scope:** not limited by data access - the whole group, so a manager or colleague can be picked anywhere (code, name, designation, company only).
- **Input (optional):** `{ query?: string }` - up to 100 chars; every word must match the code (or a code the employee had before a company transfer - 2026-11-20) or a part of the name.
- **Returns:** up to 20 `[{ employeeCode, name, designation (name or null), company (code) }]`, by employee code.
- **What it does:** the people pickers (reporting manager, colleague, change-history filters - 2026-11-18): employees who
  have not left, across the whole group, so someone can be picked from another plant; only code, name, designation and
  company are returned.
- **Errors:** `400` invalid input · `403` (see Access).

### `employees.directory`
- **HTTP:** `POST /api/rpc/employees/directory` · **Code:** `backend/src/modules/employees/`
- **Access:** any logged-in employee (the user, 2026-11-21 - like greytHR's People directory).
- **Scope:** not limited by data access - the company directory every employee shares: everyone working now (not left) in
  **every company**, basic fields only. Personal contacts, IDs, salary, documents and the full profile are never returned
  (the profile stays `employees.getByCode`, Employee · Directory & job View).
- **Input (optional):** `{ group?: 'TEAM' | 'DEPARTMENT', search?: string (≤100; every word matches the code or a part of the
  name), companyIds?, plantIds?, departmentIds?: number[], page = 1, pageSize = 50 (1-100) }` - `group`: TEAM = who reports
  to the caller, DEPARTMENT = whose HOD the caller is now (worked out from the caller, never from the request); none = everyone.
- **Returns:** `{ items: [{ employeeCode, name, designation, department {id, name} | null, company {id, code, name}, plant {id,
  code, name}, workLocation, workEmail, reportingManager {employeeCode, name} | null, dateOfJoining, birthday {day, month} | null
  (no year), bloodGroup, directReports (how many report to them now) }], total, page, pageSize }` - by name.
- **What it does:** the People page's Directory tab (My team · My department · Everyone, filters: company, plant, department) - the list and the card of the person clicked.
- **Errors:** `400` invalid input.

### `employees.orgChart`
- **HTTP:** `POST /api/rpc/employees/orgChart` · **Code:** `backend/src/modules/employees/`
- **Access:** any logged-in employee (2026-11-21).
- **Scope:** not limited by role data access — the group reporting forest uses only the same basic fields shared by
  `employees.directory`; never salary, personal contacts, IDs or documents. Full-profile access remains separately scoped.
- **Input (optional):** `{ employeeCode? }` — opens that person's path; omitted = whole group (2026-12-04).
- **Returns:** `{ focusCode: string | null, items: [...] }` — all current (non-EXITED) directory cards, each with
  `parentCode: string | null`, `issue: REPORTING_LOOP | MANAGER_UNAVAILABLE | null`, `directReports` and `totalReports`.
  `reportingManager` retains the saved manager; `parentCode` is the safe display connection. No 15-level or 200-report cap.
- **What it does:** People → Org chart shows the group across legal companies, following saved primary reporting
  managers regardless of designation. Company badges appear on every card. The page draws a top-down tree (2026-12-10):
  each manager above their team, joined by lines; team members without a team of their own hang in two columns (blocks
  of ten side by side for a big team). Independent reporting lines sit side by side on desktop and stack on phones.
  An open team starts with five direct reports. Expand every team shows up to 30 per team, and Show more adds batches of 30.
  A focused descendant
  beyond the batch is included automatically. Search opens the complete ancestor path (shown as a path above the chart).
  Company highlighting fades other companies' cards but keeps them and their connections. No functional-manager edges.
  Top-level connected lines are ordered by reporting-line size then name, without inferring CEO/business-head authority.
  Isolated employees without a manager are in No reporting manager (open when no connected lines exist).
  Missing/exited managers are labelled; all members of a detected loop are detached and labelled for display only,
  keeping every current person reachable. Reading the chart never repairs or changes employee relationships.
- **Errors:** `400` invalid input · `404` requested employee unknown or exited.

### `employees.create`
- **Sales classification update:** Sales reporting (2026-11-30): `salesClassification: SALES | NON_SALES` is required. HR must explicitly select; no default. Existing/imported historical records are not reclassified by migration.
- **HTTP:** `POST /api/rpc/employees/create` · **Code:** `backend/src/modules/employees/`
- **Access:** Employees: Edit.
- **Scope:** the new employee's company / plant / department inside the caller's Employee · Directory & job **Edit** data access (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `companyId` | number | yes | an existing company |
  | `plantId` | number | yes | an **active plant of the company** (2026-11-18) |
  | `departmentId` | number | yes | **one of the plant's departments** (`organization.departments.list` with `plantId`) - required since 2026-11-19 |
  | `designationId` | number | no | |
  | `workLocationId`, `gradeId` | number | no | |
  | `positionId` | number | no | a position (2026-11-19) |
  | `costCenterId` | number | no | any active group cost centre (cross-company MIS allowed since 2026-12-02; legal billing stays with `companyId`) |
  | `oumisPlantId`, `oumisDepartmentId` | number | no | paired optional OUMIS working plant + department (active, belonging to the chosen cost centre's company/plant, or `companyId` if no cost centre) |
  | `salutation` | `MR` \| `MS` \| `MRS` \| `DR` | no | |
  | `firstName` | string | yes | 1-100 chars |
  | `middleName`, `lastName` | string | no | 1-100 chars |
  | `gender` | `MALE` \| `FEMALE` \| `TRANSGENDER` | no | |
  | `dateOfBirth` | Date | no | in the past; **at least 18 years before `dateOfJoining`** |
  | `dateOfJoining` | Date | yes | may be in the future (as the old HRMS, 2026-11-16) |
  | `joiningType` | `REGULAR` \| `CONSULTANT_INTERN` \| `OVERSEAS` | no | default `REGULAR` |
  | `employmentType` | `PERMANENT` \| `CONTRACT` \| `TRAINEE` \| `CONSULTANT` \| `APPRENTICE` | no | default `PERMANENT` |
  | `workforceCategory` | `WHITE_COLLAR` \| `BLUE_COLLAR` | no | default `WHITE_COLLAR` |
  | `contractEndDate` | Date | no | after `dateOfJoining`; not for `PERMANENT` |
  | `probationEndDate` | Date | no | after `dateOfJoining` |
  | `mobile` | string | no | 6-20 chars |
  | `personalEmail` | string | no | e-mail, lower-cased |
  | `workEmail` | string | no | e-mail, lower-cased, unique |
  | `reportingManagerCode` | string | no | an employee who has not left |
  | `functionalManagerCode` | string | no | a second manager, shown only (2026-11-19): an employee who has not left |

  Only the company, plant (2026-11-18), department (2026-11-19), first name and date of joining are required (as the old
  HRMS, 2026-11-16) - the rest can be filled in later with `employees.update`.
- **Returns:** `{ employeeCode }` - the code given.
- **What it does:** "Add employee" (old HRMS, 2026-11-16) - someone who joins without onboarding becomes an `ACTIVE`
  employee with these core details (IDs, bank, family... are added later). The code is the next of the company's series
  (`ecodePrefix` + `nextEmployeeNumber` as 6 digits, e.g. `RML035385`; a code already used is skipped); the company row
  is locked until the employee is saved, so two people never get the same code. No login is created (as in the old
  HRMS) - give one with `accounts.create`. The employee's HOD post (BACKLOG 3e, updated 2026-12-02) is `oumisPostId` when OUMIS is set, otherwise the legal plant-department they are placed in. The job timeline gets its first entry (`JOINING`, from the date of joining - `employees.jobHistory.list`).
- **Errors:** `400` invalid input, a date rule, a plant that is not an active plant of the company, a department that does
  not run at the plant, a retired cost centre, mismatched/retired OUMIS plant-department, the company has no code series yet ("set its next
  employee number on the Organization page"), or the reporting / functional manager is unknown / has left · `409 CONFLICT`
  work e-mail already used, or an unknown master id. Â· `400` "<master> X is no longer in use - choose one that is" - a retired company, department, work location, designation, grade or position chosen anew (one the employee already has is kept - 2026-11-23)

### `employees.update`
- **Sales classification update:** Sales reporting (2026-11-30): optional `salesClassification: SALES | NON_SALES` corrects the reporting group under ordinary Employee Edit scope. It cannot be cleared to null; changes are audited. It is not a dated job transfer and cannot alter saved payroll snapshots.
- **HTTP:** `POST /api/rpc/employees/update` · **Code:** `backend/src/modules/employees/`
- **Access:** Employees: Edit.
- **Scope:** Edit covering the employee (job details: also Approve job & salary changes Edit there - D7) (outside the caller's Employee · Directory & job View data access `404`, View only `403`) and, for a move, covering the new plant / department (`403`).
- **Input:** `employeeCode` (required - which employee) plus any field of `create` except `companyId`, and
  `confirmationDate` (Date), `alternateMobile` (string). Only the fields sent change; `null` clears an optional one
  (`salutation`, `middleName`, `lastName`, `workLocationId`, `gradeId`, `positionId`, `costCenterId`, paired `oumisPlantId`/`oumisDepartmentId`, `contractEndDate`,
  `probationEndDate`, `confirmationDate`, `alternateMobile`, `personalEmail`, `workEmail`, `reportingManagerCode`,
  `functionalManagerCode`).
- **Returns:** `{ employeeCode }`
- **What it does:** "Edit details" - the date rules of `create` are checked on the employee as it will be after the
  change (the confirmation date not before joining); the plant and department (`plantId`, `departmentId`, not clearable -
  a move to another plant needs a department running there) must be a plant of the
  employee's company - a newly chosen one active - and the department must run at the plant as it will be (a newly chosen plant or department: not retired there); the reporting manager must not have left, not be the employee
  and not report (directly or further up) to the employee - no loops. The company, code and status do not change here
  (a transfer and joining / leaving are their own processes). A move to another legal or OUMIS plant / department updates
  the employee's HOD post (`oumisPostId ?? legalPlantDepartmentId`, 2026-12-02). A newly chosen cost centre may be any active group cost centre (cross-company allowed, OUMIS must match its company/plant); the
  functional manager must not have left nor be the employee (no loop check - it gives no rights). **Job details
  through approval (D7, 2026-11-20):** changing the plant, department, work location, designation, grade, position, cost
  centre, OUMIS, managers, employment type or workforce here needs **Approve job & salary changes: Edit** covering the employee
  (and where a move goes) - else `403` "ask for a job change instead" (`jobChanges.create`); names, dates and contacts need
  only Employees: Edit. **A correction, not a
  change from a day on (2026-11-19):** the job timeline's entry in force takes the corrected details (no new entry - that
  is `employees.jobHistory.create`), a planned entry that had kept a corrected detail's old value takes the new one, and a
  corrected date of joining moves the first entry (it must stay before the first job change).
- **Errors:** `400` invalid input, a date rule, a plant / department rule, a cost-centre rule, a reporting / functional
  manager rule, or a date of joining on / after the first job change · `404 NOT_FOUND` unknown employee ·
  `409 CONFLICT` work e-mail already used, or an unknown master id. Â· `400` "<master> X is no longer in use - choose one that is" - a retired company, department, work location, designation, grade or position chosen anew (one the employee already has is kept - 2026-11-23)

### `employees.bulkUpdateMis`
- **HTTP:** `POST /api/rpc/employees/bulkUpdateMis` · **Code:** `backend/src/modules/employees/`
- **Access:** Employees: Edit + Approve job & salary changes: Edit (D7).
- **Scope:** every employee in `employeeCodes` inside the caller's legal Employees View/Edit and Approve job & salary changes Edit data access (outside View = `404`, View-only or missing `JOB_CHANGE_APPROVAL` = `403`).
- **Input:** `{ employeeCodes (1-500), costCenterId? (id | null), oumisPlantId? (id | null), oumisDepartmentId? (id | null) }` (paired OUMIS plant + department, at least Cost Centre or OUMIS supplied).
- **Returns:** `{ updated, skippedUnchanged, employeeCodes }`.
- **What it does:** atomically updates Cost Centre and/or OUMIS working placement on selected legal employees inside one transaction while keeping legal company, employee code, PF/statutory, and payroll billing untouched; recalculates `hodPostId` via `hodPostOf` (`oumisPostId ?? legalPlantDepartmentId`) and corrects the current job-timeline entry.
- **Errors:** `400` retired cost centre, mismatched/inactive OUMIS against resultant cost centre or legal company · `403` missing Edit / D7 approval access · `404` unknown or out-of-scope employee.

### `employees.updateStatutoryNumbers`
- **HTTP:** `POST /api/rpc/employees/updateStatutoryNumbers` · **Code:** `backend/src/modules/employees/`
- **Access:** Employee · Directory & job: View + Employee · IDs, bank & statutory: Edit (2026-11-16).
- **Scope:** Employee · IDs, bank & statutory Edit and Employee · Directory & job View covering the employee (`404` outside the data access, `403` without Edit).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | case-insensitive |
  | `uan` | string \| null | no | 12 digits (spaces removed); `null` clears it |
  | `pfNumber` | string \| null | no | the PF member number, 1-30 characters, upper-cased; `null` clears it |
  | `esicIpNumber` | string \| null | no | 10 digits; `null` clears it |
  | `pfOnFullWages` | boolean | no | payroll stage 4: PF above the wage ceiling (joint option) |
  | `epsMember` | boolean | no | payroll stage 4: in the pension scheme (EPS) |

- **Returns:** `{ uan, pfNumber, esicIpNumber, pfOnFullWages, epsMember }` as saved. (The income-tax regime left this
  API on 2026-12-04: it is kept per tax year - `payroll.taxDeclarations.setRegime` / `chooseRegime`.)
- **What it does:** records the numbers given after joining - a first-job joiner gets a UAN and PF member number only
  once the company registers them with EPFO, and an ESIC IP number from ESIC. Only the fields sent change; the
  employee's PF / ESIC row is created if they have none yet. Recorded as changed by this HR person. The two payroll
  facts (2026-11-27) are never part of the joining form's statutory answers, so the candidate's own pages cannot set them.
- **Errors:** `400` invalid input · `403` without Employees: Edit · `404 NOT_FOUND` unknown employee code · `409
  CONFLICT` "This UAN / ESIC IP number already belongs to employee X".

### `employees.recordMedicalReport`
- **HTTP:** `POST /api/rpc/employees/recordMedicalReport` · **Code:** `backend/src/modules/employees/`
- **Access:** Employee · Directory & job: View + **Employee · Medical: Edit**; never one's own report (`403`).
- **Scope:** both areas covering the employee's legal company / plant / department (`404` outside the Directory View
  data access, `403` when visible without Medical Edit).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | case-insensitive |
  | `result` | `FIT` / `FIT_WITH_RESTRICTIONS` / `UNFIT` | yes | |
  | `examDate` | Date | yes | not in the future |
  | `examiner` | string | yes | doctor / clinic, 1-200 chars |
  | `restrictions` | string | for `FIT_WITH_RESTRICTIONS` | 1-500 chars; not stored for other results |

- **Returns:** `{ medicalResult, medicalExamDate, medicalExaminer, medicalRestrictions }` as saved.
- **What it does:** (the user, 2026-12-14) the doctor's pre-employment medical report when it comes after joining - joining
  waits only for HR's fitness declaration. Saved on the employee's joining record; a later report replaces the earlier
  one. An `UNFIT` report is recorded and shown - what follows is HR's decision (nothing else happens by itself).
- **Errors:** `400` invalid input, exam date in the future, no restrictions, or no joining record (the employee did not
  join through onboarding) · `403` one's own, or without Medical Edit · `404 NOT_FOUND` unknown or outside-range employee.

### `employees.updateOnboardingChecklist`
- **HTTP:** `POST /api/rpc/employees/updateOnboardingChecklist` · **Code:** `backend/src/modules/employees/`
- **Access:** Employees: Edit.
- **Scope:** Employee · Directory & job Edit covering the employee (`404` outside the data access).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | case-insensitive |
  | `joiningFormalitiesCompleted` | boolean | no | JF §11 "Joining formalities completed" - everything of the joining done (2026-11-15); `false` clears it |
  | `payrollUpdated` | boolean | no | `false` clears it |
  | `idCardIssued` | boolean | no | ID card / access created; `false` clears it |
  | `inductionDate` | Date \| null | no | `null` clears it |

- **Returns:** `{ joiningFormalitiesCompletedAt, payrollUpdatedAt, idCardIssuedAt, inductionDate }` as saved.
- **What it does:** the joining form's "For HR / Office Use Only" box (JF §11) after joining. Ticking records when and
  by whom (ticking again keeps the first time); only the fields sent change; the joining record is created for an
  employee who has none.
- **Errors:** `400` invalid input · `403` without Employees: Edit · `404 NOT_FOUND` unknown employee code.

### `employees.salaryHistory`
- **HTTP:** `POST /api/rpc/employees/salaryHistory` · **Code:** `backend/src/modules/employees/`
- **Access:** any logged-in employee for their own code; anyone else's: Salary · Details View (2026-12-19 - the Salaries
  page), or Employee · Directory & job View + Employee · Salary View.
- **Scope:** one's own record; anyone else's: Salary · Details covering their legal placement (`hasLevelAt`), else both
  areas covering the employee (outside Employees View `404`, without the salary access `403`) - `getEmployeeForSalary`.
- **Input:** `{ employeeCode: string }`
- **Returns:** `[{ id, effectiveFrom, annualCtc, performancePayAnnual, currency, reason, jobChangeRequestId, approvedAt, approvedById,
  approvedBy {employeeCode, name} | null, note | null, inForce, upcoming, changePercent, lines[] {monthlyAmount, salaryComponent {id, name, kind}} }]`,
  latest first. `reason`: `JOINING` | `INCREMENT` | `PROMOTION` | `CONFIRMATION` | `CORRECTION` | `OTHER`. `changePercent`: the
  fixed CTC against the salary before it (one decimal; null for the first). `inForce`: the one that applies today;
  `upcoming`: approved, from a later day.
- **What it does:** the salary history (the user, 2026-11-20): the offer's salary from the joining, then every approved
  revision (`jobChanges.create` with a salary) from its day; a correction changes the figures of its day's row.
- **Errors:** `400` invalid input · `403` without the salary access · `404 NOT_FOUND` unknown employee or outside the data access.
- **2026-12-12:** `reason` also `PROBATION_START` (a trainee's pay on moving into probation - the training review).

### `employees.stagePay`
- **HTTP:** `POST /api/rpc/employees/stagePay` · **Code:** `backend/src/modules/employees/`
- **Access:** any logged-in employee for their own code; anyone else's: Salary · Details View (2026-12-19 - the Salaries
  page), or Employee · Directory & job View + Employee · Salary View.
- **Scope:** as `employees.salaryHistory` (one's own; Salary · Details covering their legal placement; or Directory +
  Salary View - `getEmployeeForSalary`). `canChange` still needs Employee · Salary Edit.
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ stage: TRAINEE | PROBATION | CONFIRMED, trainingEndDate | null, probationStartDate | null, probationEndDate | null,
  confirmationDate | null, stagesAhead: (PROBATION | CONFIRMED)[], stages: [{ stage, annualCtc, performancePayAnnual | null, currency,
  updatedAt, updatedBy {employeeCode, name} | null, lines[] {monthlyAmount, salaryComponent {id, name, kind}} }], canChange }`.
- **What it does:** employment stages (approved by the user 2026-12-12): the stage read from the dates (a planned training end
  and no probation start = Trainee; no confirmation date = Probation; else Confirmed) and the planned pay of the stages still
  ahead - copied from the offer on the joining day, it only pre-fills the training / probation review. `canChange`: Salary Edit
  covering them, not one's own, and a stage still ahead.
- **Errors:** `400` invalid input · `403` without the salary access · `404 NOT_FOUND` unknown employee or outside the data access.

### `employees.saveStagePay`
- **HTTP:** `POST /api/rpc/employees/saveStagePay` · **Code:** `backend/src/modules/employees/`
- **Access:** Employee · Directory & job View + Employee · Salary Edit (checked in the service); never one's own record.
- **Scope:** the employee inside the caller's Employees View (`404` outside); Salary Edit covering them (`403`); one's own `403`.
- **Input:** `{ employeeCode, stages: [{ stage: PROBATION | CONFIRMED, annualCtc (int > 0), performancePayAnnual (int > 0 | null),
  lines [{ salaryComponentId, monthlyAmount }] (0-50, each component once) }] (0-2, each stage once) }` - the whole list ([] removes it).
- **Returns:** as `employees.stagePay`.
- **What it does:** HR changes the planned pay of the stages still ahead (a trainee: probation and confirmed; on probation:
  confirmed). Each stage's fixed CTC is at least the one before (the salary in force for the first - the user, 2026-12-12); a
  breakup adds up to the CTC / 12 (`checkBreakup`); in the salary's currency. It never pays anything by itself.
- **Errors:** `400` a stage not ahead, a CTC less than the stage before, a breakup rule · `403` no Salary Edit, or one's own ·
  `404` unknown employee or outside the data access · `409` the employee has left.

### `employees.documents.list`
- **HTTP:** `POST /api/rpc/employees/documents/list` · **Code:** `backend/src/modules/employees/documents/`
- **Access:** any logged-in employee for their **own** documents; anyone else's need Employee · Directory & job +
  Employee · Documents & letters View (2026-11-16).
- **Scope:** one's own record; anyone else's: Employee · Documents & letters View and Employee · Directory & job View covering the employee (else `404`); a sensitive type also needs its area covering.
- **Input:** `{ employeeCode: string }`
- **Returns:** `[{ id, type, fileName, mimeType, sizeBytes, verificationStatus, rejectionReason, reviewedAt, reviewedBy,
  isDeleted, deletedAt, deletedBy, deleteReason, createdAt, uploadedBy, locked }]`, in type order (`...By` are persons).
  **Sensitive documents (2026-11-16):** copies of IDs and bank proof (Aadhaar, PAN, passport, driving licence, visa, bank
  proof) and the EPF Form 11 / ESIC Form 1 also need **Employee · IDs, bank & statutory** View; the medical form and the
  medical fitness certificate also need **Employee · Medical** View; the signed forms pack both. Without it a
  document is `locked: true` with `fileName: null` - listed, but `download` / `review` / `delete` / `restore` /
  `upload` of that type answer `403`. One's own documents: never locked.
- **What it does:** the employee's documents - moved from the candidate on the joining day with their review, and
  the ones HR added since (`documents.upload`); deleted ones come along as history (`isDeleted: true`).
- **Errors:** `400` invalid input · `403` someone else's without Employees: View · `404 NOT_FOUND` unknown employee.

### `employees.documents.download`
- **HTTP:** `POST /api/rpc/employees/documents/download` · **Code:** `backend/src/modules/employees/documents/`
- **Access:** as `employees.documents.list`.
- **Scope:** one's own record; anyone else's: Employee · Documents & letters View and Employee · Directory & job View covering the employee (else `404`); a sensitive type also needs its area covering (ID / bank copies, EPF / ESIC forms and - since 2026-11-23 -
  the signed joining form: IDs, bank & statutory; medical documents: Medical; the signed forms pack: both; since 2026-11-23
  the signed offer letter: Salary).
- **Input:** `{ id: number }`
- **Returns:** the file (`File`, with its original name and type).
- **What it does:** downloads one employee document.
- **Errors:** `403 FORBIDDEN` a sensitive type without its area ("This document also needs the ... access") · `404
  NOT_FOUND` unknown document, or someone else's outside the data access. Â· `404` "No document found with id N" - also when its employee is outside the viewer's View (never names the employee - 2026-11-23)

### `employees.documents.upload`
- **HTTP:** `POST /api/rpc/employees/documents/upload` · **Code:** `backend/src/modules/employees/documents/`
- **Access:** authenticated employee for their own submission (approved 2026-11-25) - in Employee self-service only (no
  active role; `403` while a role is active, 2026-11-25); anyone else's record requires
  Employee · Directory & job View + Employee · Documents & letters Edit, plus sensitive-type View as before.
- **Scope:** own record is matched to the authenticated employee ID, never trusted from the employeeCode input;
  other records keep the scoped HR checks (`404` outside View, `403` when visible without required Edit/sensitive access).
- **Input:** `{ employeeCode: string, type: DocumentType, file: File (PDF / JPG / PNG, 1 byte to 5 MB; a `PHOTO` JPG / PNG only - 2026-12-14) }`.
- **Returns:** the new document with uploader attribution and `PENDING`; review fields are not accepted from the caller.
- **What it does:** content-checks the file and stores it under `employees/<code>/<type>/<date>_<random>.<ext>`.
  Employee submissions wait for HR review; they cannot satisfy consent/evidence requirements until verified.
  Existing HR-uploaded evidence keeps its non-rejected/not-deleted rule. The profile keeps a verified copy current
  until another copy is verified; pending/rejected copies and earlier versions remain visible as history.
- **Errors:** `400` invalid file/type/size, or a PDF as a `PHOTO` · `401` no valid employee session · `403` missing other-record permissions ·
  `404` unknown or outside-range employee. File storage is cleaned up if its row cannot be saved.

### `employees.documents.review`
- **HTTP:** `POST /api/rpc/employees/documents/review` · **Code:** `backend/src/modules/employees/documents/`
- **Access:** Employee · Directory & job: View + Employee · Documents & letters: Edit (2026-11-16).
- **Scope:** Employee · Documents & letters Edit covering the document's employee.
- **Input:** `{ id: number, status: 'VERIFIED' | 'REJECTED', rejectionReason?: string (required when REJECTED, up to 500) }`
- **Returns:** the document.
- **What it does:** marks the document verified, or rejected with what is wrong (who and when are recorded).
  An employee cannot review a file they submitted to their own record, even if they also hold HR permissions.
- **Errors:** `403` self-review or missing scoped management/sensitive access · `400` rejected without a reason · `404 NOT_FOUND` · `409 CONFLICT` the document is deleted. Â· `404` "No document found with id N" - also when its employee is outside the viewer's View (never names the employee - 2026-11-23)

### `employees.documents.delete`
- **HTTP:** `POST /api/rpc/employees/documents/delete` · **Code:** `backend/src/modules/employees/documents/`
- **Access:** Employee · Directory & job: View + Employee · Documents & letters: Edit (2026-11-16).
- **Scope:** Employee · Documents & letters Edit covering the document's employee.
- **Input:** `{ id: number, reason: string (1-500) }`
- **Returns:** the document (`isDeleted: true`).
- **What it does:** deletes a wrong document - never erased: kept with who, when and why, and can be restored. A verified
  document must be rejected first.
- **Errors:** `404 NOT_FOUND` · `409 CONFLICT` already deleted, or verified. Â· `404` "No document found with id N" - also when its employee is outside the viewer's View (never names the employee - 2026-11-23)

### `employees.documents.restore`
- **HTTP:** `POST /api/rpc/employees/documents/restore` · **Code:** `backend/src/modules/employees/documents/`
- **Access:** Employee · Directory & job: View + Employee · Documents & letters: Edit (2026-11-16).
- **Scope:** Employee · Documents & letters Edit covering the document's employee.
- **Input:** `{ id: number }`
- **Returns:** the document.
- **What it does:** brings back a deleted document (its review as it was).
- **Errors:** `404 NOT_FOUND` · `409 CONFLICT` not deleted. Â· `404` "No document found with id N" - also when its employee is outside the viewer's View (never names the employee - 2026-11-23)

### `employees.documents.queue`
- **HTTP:** `POST /api/rpc/employees/documents/queue` · **Code:** `backend/src/modules/employees/documents/`
- **Access:** Employee · Directory & job: View + Employee · Documents & letters: View (2026-11-30).
- **Scope:** pending (`verificationStatus = PENDING`, `isDeleted = false`) documents of employees covered by the caller's Employee · Directory & job View AND Employee · Documents & letters View (`EMPLOYEES` `READ` in database scope, intersected per row with `EMPLOYEE_DOCUMENTS` `READ`). Sensitive document types missing their extra area (`EMPLOYEE_STATUTORY` or `EMPLOYEE_MEDICAL`) stay in the queue with `locked: true`, `fileName: null`, `mimeType: null`, `canReview: false` and `reviewHint`. Reviewing (`canReview`) also requires Employee · Documents & letters Edit covering that employee and is blocked for one's own submission.
- **Input:** `{ search?: string (trimmed 0-100), type?: DocumentType, origin?: 'ALL' | 'EMPLOYEE' | 'HR' (default 'ALL'), salesGroup?: 'SALES' | 'NON_SALES' | 'NONE', companyIds?: int[], plantIds?: int[], departmentIds?: int[], page?: int 1-100000 (default 1), pageSize?: int 1-100 (default 25) }`; strict.
- **Returns:** `{ items: [{ id, type, fileName | null, mimeType | null, sizeBytes, createdAt, uploadedBy { employeeCode, name } | null, selfSubmitted, locked, canReview, reviewHint | null, employee: { employeeCode, name, salesClassification, company, plant, department | null } }], total, page, pageSize, summary: { totalPending, employeeSubmitted, hrUploaded, sensitiveLocked, readyToReview }, options: { companies, plants, departments } }`, oldest pending first (`createdAt asc, id asc`).
- **What it does:** powers HR's consolidated **People → Documents** queue (`/manage/employees?view=documents`) across these same `EmployeeDocument` rows; viewing and reviewing reuse `employees.documents.download` and `employees.documents.review`. Refuses queries matching over 5,000 pending documents.
- **Errors:** `401 UNAUTHORIZED` · `403 FORBIDDEN` without both Directory View and Documents View · `400 BAD_REQUEST` invalid filter or over 5,000 matching rows.

### `employees.layoffs.list`
- **HTTP:** `POST /api/rpc/employees/layoffs/list` · **Code:** `backend/src/modules/employees/layoffs/`
- **Access:** any logged-in employee for their own code; anyone else's: Employee · Directory & job: View.
- **Scope:** one's own record; anyone else's: Employee · Directory & job View covering the employee (else `404` "No employee found").
- **Input:** `{ employeeCode: string }`
- **Returns:** `[{ id, startDate, rejoinDate | null, reason, createdAt, updatedAt, addedBy {employeeCode, name} | null, changedBy | null }]`,
  latest first.
- **What it does:** the employee's lay offs (the user, 2026-11-19) - each from its first day until the day they are back
  at work (`rejoinDate` empty = still laid off). The employee's status does not change with a lay off.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown employee or outside the data access.

### `employees.layoffs.register`
- **HTTP:** `POST /api/rpc/employees/layoffs/register` · **Code:** `backend/src/modules/employees/layoffs/`
- **Access:** Employees: View.
- **Scope:** lay-off records of employees inside the caller's Employee · Directory & job View data access (`scopeWhere` on legal `employee`; company and plant filter options include only covered entities with lay-off records; `canChange` reflects `Employees: Edit` covering each row's placement).
- **Input:** `{ search?: string (0-100 chars matching employee code, name or reason), status?: 'ALL' | 'SCHEDULED' | 'ACTIVE' | 'RETURNED' (default 'ALL'), companyId?: int, plantId?: int, page?: int 1-100000 (default 1), pageSize?: int 1-100 (default 50) }`; strict.
- **Returns:** `{ items: [{ id, startDate, rejoinDate | null, status: SCHEDULED | ACTIVE | RETURNED, reason, createdAt, updatedAt, addedBy {employeeCode, name} | null, changedBy | null, canChange: boolean, employee: { employeeCode, name, status, dateOfJoining, company {id, code, name}, plant {id, plantCode, name}, department {id, name} | null } }], total, asOf (India calendar date), page, pageSize, summary: { all, scheduled, active, returned }, options: { companies: [{id, code, name}], plants: [{id, plantCode, name, companyId}] } }`, latest `startDate` first.
- **What it does:** powers HR's dedicated **Lay offs & return to work** screen (`/manage/layoffs`), listing temporary lay offs with pre-status summary counts and scoped placement filters. A lay off is scheduled before its start date, active from its start until the return date, and returned from the return date onward, on the India calendar; creating, marking returned/updating and deleting reuse `employees.layoffs.create` / `update` / `delete`.
- **Errors:** `400` invalid input · `401 UNAUTHORIZED` · `403 FORBIDDEN` without Employees: View.

### `employees.layoffs.create`
- **HTTP:** `POST /api/rpc/employees/layoffs/create` · **Code:** `backend/src/modules/employees/layoffs/`
- **Access:** Employees: Edit.
- **Scope:** Edit covering the employee (outside the caller's Employee · Directory & job View data access `404`, View only `403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | |
  | `startDate` | Date | yes | the first day laid off - not before the date of joining |
  | `rejoinDate` | Date | no | the day back at work - after `startDate`; empty = still laid off |
  | `reason` | string | yes | 1-500 chars |

- **Returns:** the lay off (as in `list`).
- **What it does:** records a lay off. Lay offs of an employee never overlap (one may start the day the last one ended)
  and only one may be still open.
- **Since 2026-11-23 (the review):** checked and saved in one transaction, one change of an employee's lay offs at a time (a lock per employee); refused for an employee who has left.
- **Errors:** `400` invalid input or a date rule · `403` View only · `404 NOT_FOUND` unknown employee or outside the data
  access · `409 CONFLICT` overlaps another lay off, or another one is still open. Â· `400` "<code> has left - a lay off cannot be recorded"

### `employees.layoffs.update`
- **HTTP:** `POST /api/rpc/employees/layoffs/update` · **Code:** `backend/src/modules/employees/layoffs/`
- **Access:** Employees: Edit.
- **Scope:** Edit covering the lay off's employee (outside the caller's View data access `404`, View only `403`).
- **Input:** `{ id: number, startDate?: Date, rejoinDate?: Date | null, reason?: string }` - only the fields sent change;
  `rejoinDate: null` opens it again.
- **Returns:** the lay off (as in `list`).
- **What it does:** changes a lay off - typically gives the day back at work. The rules of `create` are checked on the lay
  off as it will be.
- **Since 2026-11-23 (the review):** checked and saved in one transaction, one change of an employee's lay offs at a time; a lay off of an employee who has left may be corrected but not left open.
- **Errors:** `400` invalid input or a date rule · `403` View only · `404 NOT_FOUND` unknown lay off or outside the data
  access · `409 CONFLICT` overlap / another open one. Â· `404` "No lay off found with id N" - also when its employee is outside the viewer's View (never names the employee - 2026-11-23) Â· `400` "<code> has left - a lay off of theirs needs its day back at work"

### `employees.layoffs.delete`
- **HTTP:** `POST /api/rpc/employees/layoffs/delete` · **Code:** `backend/src/modules/employees/layoffs/`
- **Access:** Employees: Edit.
- **Scope:** Edit covering the lay off's employee (outside the caller's View data access `404`, View only `403`).
- **Input:** `{ id: number }`
- **Returns:** `{ id }`
- **What it does:** removes a lay off entered by mistake (the change history keeps what it was).
- **Errors:** `400` invalid input · `403` View only · `404 NOT_FOUND` unknown lay off or outside the data access. Â· `404` "No lay off found with id N" - also when its employee is outside the viewer's View (never names the employee - 2026-11-23)

### `employees.jobHistory.list`
- **HTTP:** `POST /api/rpc/employees/jobHistory/list` · **Code:** `backend/src/modules/employees/job-history/`
- **Access:** any logged-in employee for their own code; anyone else's: Employee · Directory & job: View.
- **Scope:** one's own record; anyone else's: Employee · Directory & job View covering the employee (else `404` "No employee found").
- **Input:** `{ employeeCode: string }` (a code the employee had before a company transfer finds them too)
- **Returns:** `[{ id, effectiveFrom, kind, note | null, jobChangeRequestId | null, company {code, name}, employeeCode, enteredAt,
  enteredBy {employeeCode, name} | null, details, changed }]`, latest first. `kind`: `JOINING` | `PROMOTION` | `TRANSFER` |
  `COMPANY_TRANSFER` | `REDESIGNATION` | `MANAGER_CHANGE` | `OTHER`. `company` / `employeeCode`: in force from that day (a
  company transfer changes both). `details`: the whole picture from that day, as shown - `plantId` ("code · name"),
  `departmentId`, `workLocationId`, `designationId`, `gradeId`, `positionId`, `costCenterId` ("code · name"), `oumisPostId` ("company · plantCode · department", 2026-12-02),
  `reportingManagerId` / `functionalManagerId` ("name (code)"), `employmentType`, `workforceCategory` (codes) - each a string
  or null. `changed`: which of those differ from the entry before (empty for the first). `jobChangeRequestId`: the approved
  job change that wrote it (`jobChanges.get`).
- **What it does:** the job timeline (the user, 2026-11-19) - the employee's job details from each day on: the joining, then
  each job change once approved and applied (2026-11-20 - a change not in force yet is a job-change request, not an entry).
  The salary is not part of it (`employees.salaryHistory`).
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown employee or outside the data access.

### `employees.jobHistory.asOf`
- **HTTP:** `POST /api/rpc/employees/jobHistory/asOf` · **Code:** `backend/src/modules/employees/job-history/`
- **Access:** any logged-in employee for their own code; anyone else's: Employee · Directory & job: View.
- **Scope:** one's own record; anyone else's: Employee · Directory & job View covering the employee (else `404`).
- **Input:** `{ employeeCode: string, date: Date }`
- **Returns:** `{ date, entryFrom, kind, company {code, name}, employeeCode, details }` (as in `list`) - or null before the
  employee joined.
- **What it does:** the job details in force on a day (2026-11-20, as the old HRMS's "as of a date") - the latest timeline
  entry from that day or before.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown employee or outside the data access.

### `employees.imports.template`
- **Sales classification update:** Sales reporting (2026-11-30): adds Sales classification dropdown (Sales / Non-sales), required for new rows. Empty cells on existing rows keep the saved value.
- **IDs, PF/ESIC & bank update (2026-11-30):** adds 11 optional columns (`Aadhaar number`, `PAN`, `UAN`, `PF member number`, `ESIC IP number`, `Bank name`, `Bank branch`, `IFSC`, `Account holder name`, `Salary account number`, `Account type` dropdown `Savings | Current`), marked as text cells where numbers/codes can carry leading zeros, with merge & access notes on **How to fill**.
- **OUMIS & cross-company Cost Centre update (2026-12-02):** adds optional `OUMIS plant code` and `OUMIS department` text columns and notes `COMPANY:CODE` cost-centre syntax on **How to fill**.
- **HTTP:** `POST /api/rpc/employees/imports/template` · **Code:** `backend/src/modules/employees/imports/`
- **Access:** Employees: Edit.
- **Scope:** not limited by data access (the template lists the active masters).
- **Input:** none.
- **Returns:** a file `employee-import-template.xlsx`: sheet "Employees" with one column per field of
  `employees.create` plus `Employee code` and optional ID, PF/ESIC & salary bank columns (dropdowns of the active companies, plant codes, work locations, departments, designations,
  grades, positions, cost-centre codes (2026-11-19) and the fixed values; date columns as dd-mm-yyyy; a note on every header), and a sheet "How to fill".
- **What it does:** the template for importing existing employees (old HRMS bulk import, 2026-11-16).
- **Since 2026-11-23 (the review):** the code, plant, cost centre, mobile and manager-code columns are text cells (leading zeros are kept).
- **Errors:** `403` (see Access).

### `employees.imports.upload`
- **Sales classification update:** Sales reporting (2026-11-30): accepts Sales classification by label/key; a new employee requires Sales or Non-sales, an existing row can omit it to retain the saved value. Existing scoped validation and all-or-none save apply.
- **IDs, PF/ESIC & bank update (2026-11-30):** supports optional Aadhaar, PAN, UAN, PF member number, ESIC IP number and salary bank columns within the same all-or-none transaction. Requires per-row `Employee · IDs, bank & statutory` Edit when any ID/PF/ESIC/bank cell is filled; empty cells preserve existing records. Aadhaar, PAN and salary account numbers are encrypted (`core/crypto`), checked for duplicates across file + DB via blind-index fingerprints / unique columns, support masked last-4 preservation (`XXXX-XXXX-1234`, `******234F`, `XXXX1234` matching the employee's saved last 4 digits), keep previous salary bank accounts as history when replaced, and never echo raw ID or bank numbers in `errors[]` or error reports.
- **HTTP:** `POST /api/rpc/employees/imports/upload` · **Code:** `backend/src/modules/employees/imports/`
- **Access:** Employees: Edit (and per-row `Employee · IDs, bank & statutory` Edit when ID, PF/ESIC or bank columns are filled).
- **Scope:** every row: the employee and where the row places them inside the caller's Employee · Directory & job **Edit** data access - a code of an employee outside it "cannot be used" (without saying whose it is); any row containing non-empty ID, statutory or bank columns also requires Employee · IDs, bank & statutory **Edit** covering the employee's current and target placement.
- **Input:** `{ file: File (.xlsx, up to 5 MB), save?: boolean }`
- **Returns:** `{ saved, total, withErrors, toAdd, toUpdate, sensitiveRows, importId, rows: [{ rowNumber, employeeCode, name, action, hasSensitive, errors[] }] }` -
  `employeeCode` is the code in the file (null = the next of the series), after saving the code given; `action` `ADD` /
  `UPDATE`; `hasSensitive` indicates IDs/PF/ESIC/bank columns present on the row; `importId` the history entry (a saved file, or a file with errors - `employees.imports.errorReport`).
- **Job details (D7, 2026-11-20):** a row changing an existing employee's job details (plant, department, work location,
  designation, grade, position, cost centre, OUMIS, managers, employment type, workforce) needs Approve job & salary changes: Edit
  for them - else the row is in error ("change through approval"). A code the employee had before a company transfer names
  them (never a new employee).
- **What it does:** reads the first sheet (headers as in the template; up to 2000 rows). **A row whose employee code is
  already used updates that employee (2026-11-16)**: only the cells filled in, with the rules of `employees.update` (an
  empty cell keeps what is saved; the company cannot change - a transfer is a later module). Every other row adds an
  employee, checked with the rules of `employees.create`: masters matched by name (a company by code or name; the **Plant
  code** column - required for a new employee, 2026-11-18 - by plant code or name among the row's company's active
  plants; the **Department** column - required for a new employee, 2026-11-19 - must run at the plant and not be retired there, when the row chooses either anew), fixed values by their label or
  code, dates as date cells or text like 25-03-2024; plus across the file and the database - an employee code or work
  code on two rows, a work e-mail used by another employee or on two rows, a reporting manager who is not an employee nor another row, has left, is the
  employee, or makes a loop with other rows; the **Cost centre** column resolves any active group cost centre (`COMPANY:CODE` or unambiguous bare code across companies, 2026-12-02) alongside optional **OUMIS plant code** / **OUMIS department** validated against the cost centre's company/plant, and a **Functional manager code** that is not an employee nor another row, has left, or is the employee
  (2026-11-19). With `save: true` and no row in error, all rows are saved in one
  transaction (all or none): new `ACTIVE` employees keeping the code given (an empty one takes the next of the company's
  series) and the updates, then the reporting and functional managers (a manager may be a later row; a loop is refused - checked again against the saved data once every row is in, so a loop through a manager's saved manager, or a manager row who has left, refuses the whole file, 2026-11-23).
  A new employee's job timeline starts with its joining entry; an update is a correction of the entry in force (as
  `employees.update`). No logins are
  created (as in the old HRMS). Each employee's HOD post follows `oumisPostId ?? legalPlantDepartmentId` (2026-12-02). Every saved file and every file with errors is kept in the history
  (`employees.imports.history`).
- **Since 2026-11-23 (the review):** masters match by name or code after trim, case and spaces only (punctuation counts) - an unknown one is reported, several matches ask for the code; a retired master / plant / cost centre chosen anew is refused ("is retired - choose one in use"), one the employee has is kept; padded codes keep their zeros (a 000-formatted 7 reads "007"); a former employee code is read as the employee's code now, and two rows naming one employee by a former and the current code are both refused; rich-text and hyperlink cells read as their text.
- **Errors:** `400` not an Excel file, a required column missing, no rows or more than 2000 · `403` (see Access).


### `employees.imports.history`
- **HTTP:** `POST /api/rpc/employees/imports/history` · **Code:** `backend/src/modules/employees/imports/`
- **Access:** Employees: Edit.
- **Scope:** not limited by data access yet (the files imported by anyone with Employees: Edit).
- **Input:** none
- **Returns:** `[{ id, fileName, status (DONE | FAILED), rowCount, createdCount, updatedCount, createdAt, by (person) }]`,
  the latest 50, newest first.
- **What it does:** the files imported and the ones checked with errors (2026-11-16, inspired by the old HRMS's job
  history).
- **Errors:** `403`.

### `employees.imports.errorReport`
- **HTTP:** `POST /api/rpc/employees/imports/errorReport` · **Code:** `backend/src/modules/employees/imports/`
- **Access:** Employees: Edit.
- **Scope:** not limited by data access yet (the rows of a file that had errors).
- **Input:** `{ id: number }` (a history entry)
- **Returns:** a file `<file name> - rows to fix.xlsx` - one row per wrong row: row number, employee code, name, and
  every problem (messages never repeat ID or bank numbers).
- **Errors:** `400` · `403` · `404 NOT_FOUND`.

### `employees.openingSalaries.read`
- **HTTP:** `POST /api/rpc/employees/openingSalaries/read` · **Code:** `backend/src/modules/employees/opening-salaries/`
- **Access:** Salary: Edit and Employees: View (`accessAllProcedure`).
- **Scope:** not limited by data access: it reads master choices and the uploaded file - its sheets, column headings and how many
  rows have a value in each. Nobody is looked up.
- **Input:** `{ file: .xlsx up to 5 MB, sheet?: a visible sheet's name (default: the first) }`; strict.
- **Returns:** `{ countries: active overseas work country codes, currencies: supported codes, sheets: string[], sheet, headingRow, rows, columns: [{ index (0 = first column), heading, filled,
  numeric, suggested: { use, salaryComponentId? } | null }], components: [{ id, name, kind }], maxRows }`.
- **Does:** the cut-over's opening salaries (decided by the user 2026-12-08). Reads HR's own salary sheet as it is, by
  column position (the heading row is the first row with at least 3 filled cells). `suggested`: the employee number by
  its heading, the employee name by its heading, a salary component only when the heading is exactly its name
  ("- Monthly" endings apart), "not used" for a column of text or an empty one; a column of numbers is otherwise left for HR to say. `components`: the active
  earnings and employer contributions a salary breakup can have.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST not an Excel workbook, no such sheet, no heading row.

### `employees.openingSalaries.check`
- **HTTP:** `POST /api/rpc/employees/openingSalaries/check` · **Code:** `backend/src/modules/employees/opening-salaries/`
- **Access:** Salary: Edit and Employees: View (`accessAllProcedure`).
- **Scope:** row by row: the row's person must be inside the uploader's Salary Edit AND Employees View (`seesPart` at
  their placement); a number of someone outside reads exactly like a number nobody has ("No employee with this number
  (or outside your Salary access)") and nothing of them is returned. Nobody loads their own salary. Every employee's
  code is read to match the sheet's numbers (a documented `// data access:` read).
- **Input:** `{ file, sheet?, posting?: { country, currency }, effectiveFrom: a day, columns: [{ index, use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' |
  'COMPONENT' | 'MONTHLY_TOTAL' | 'ANNUAL_FIXED_CTC' | 'ANNUAL_VARIABLE' | 'IGNORE', salaryComponentId?: only with
  COMPONENT }] (1-500), save?: boolean }`; strict.
- **Returns:** `{ sheet, rows, fileProblems: string[], counts: { ready, replaces, same, skipped, problems },
  matchedByNumber, currency, monthlyTotal, items: up to 2,000 rows that are not simply loaded [{ rowNumber, typed, employee:
  { employeeCode, name } | null, outcome: 'REPLACES' | 'SAME' | 'SKIPPED' | 'PROBLEM', notes }], itemsLeftOut, wageRule:
  { notEntered, above: up to 2,000 [{ rowNumber, employee }], aboveCount } | null, saved: number | null }` - `wageRule`
  (B1, 2026-12-10): of the salaries to load, how many have no WAGES_MIN_SHARE in force on their day, and those whose pay
  outside wages is above what the wage rule allows - a warning, they load all the same (payroll's check, registered into
  the employees module; null when it is not loaded).
- **Does:** checks every row; with `save: true` also saves, in one transaction: all the rows that can be loaded - or
  nothing while the columns or any row are still to correct. The columns: exactly one employee number, at least one
  salary component (each once; never a deduction, a component entered monthly or a retired one), and the sheet's OWN
  total - its monthly total of the breakup or its annual fixed CTC - which every row is compared with; every column
  with values needs a use, or "not used". A number is matched as written, by a code retired by a company transfer, or
  by the same letters and number with the leading zeros apart when exactly one employee has it (`matchedByNumber`) -
  and such a match loads only when the name in the sheet agrees with the name on record (the same words, a middle name
  or initials left out, or the first and last words): the sheet's name column must then be marked, and a row whose
  name differs is to correct - HR writes the full employee code. A salary never lands on someone on the number alone.
  Left out and listed: no number, not found / outside access, the uploader's own row, someone who has left, a
  work country outside the sheet selection, someone who already has a salary from an offer or an approved change (never overwritten),
  an opening salary a pay run sent or approved has copied. To correct: an amount that is not a number, is below zero
  or has more than 2 decimals (never rounded here), a breakup failing the rule of every salary, a difference from the
  sheet's own total, the same employee twice, a number found with the zeros apart under another name. Saved as the
  person's salary from `effectiveFrom` - or their day of
  joining when later - with annual fixed CTC = 12 x the monthly breakup, in the sheet currency, reason `OTHER` with no job change
  request and no approval (how an opening salary is told apart until it has a reason of its own). A second upload
  replaces what an earlier one loaded (unless a sent or approved pay run has it) and leaves the same figures alone.
  The file is not kept; each salary saved is in the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST unreadable file, no rows, more than 5,000 rows.

- Overseas sheets match assigned work country across employers. Choose a single contract currency. The load itself does
  not convert, replace across currencies or run the India wage check abroad. Without posting, India payroll in INR
  excludes overseas sites. Salary screens may show a live INR equivalent beside the saved amount (`currency.rate`).

### `employees.openingSalaries.report`
- The final two columns show the selected sheet country and currency.
- **HTTP:** `POST /api/rpc/employees/openingSalaries/report` · **Code:** `backend/src/modules/employees/opening-salaries/`
- **Access:** Salary: Edit and Employees: View (`accessAllProcedure`).
- **Scope:** as `employees.openingSalaries.check`: a row about someone outside the uploader's access shows only the
  number as typed, with the same words as a number nobody has.
- **Input:** as `employees.openingSalaries.check` without `save`.
- **Returns:** an Excel file `opening-salaries-check.xlsx`: every row of the sheet - row, the number as typed, the
  employee's code and name (inside the uploader's access only), how the number was found (as written, or with the
  zeros apart), what happens, why. No amounts.
- **Does:** the full list behind the check (which returns at most 2,000 rows), to correct the sheet from.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST unreadable file, or the columns are still to say.
### `employees.salaries.list`
- **HTTP:** `POST /api/rpc/employees/salaries/list` · **Code:** `backend/src/modules/employees/salaries/`
- **Access:** Salary · Details: View (the user, 2026-12-19). Employee · Salary is neither needed nor enough.
- **Scope:** `scopeOf(viewer, 'SALARIES', 'READ')` on each employee's LEGAL company / plant / department (`scopeWhere`,
  never the working / OUMIS placement - a salary follows the legal employer); outside it nobody is listed. The counts use
  the same scope. The salaries are read only for the people so listed (`listSalariesOf`, `// data access:`).
- **Input:** optional `{ search?: text ≤ 100 (code or name), companyIds?, plantIds?, departmentIds?: id[] (legal placement),
  status?: 'WORKING' (default - active and on notice) | 'EXITED' | 'ALL', salary?: 'WITH' | 'WITHOUT' (a salary saved or
  not) | 'MISMATCH' (the salary shown has a monthly breakup that does not add up to the annual CTC / 12, to the paisa), ctcFrom?, ctcTo?: whole number 0-2,000,000,000 (the annual fixed CTC of the salary shown, in the person's own
  currency; either = only people with a salary; from above to `400`), structureId?: id | 'NONE' (the structure recorded on
  the salary shown, or none recorded - 2026-12-19), page?: ≥ 1, pageSize?: 1-100 (default 50) }`; strict.
  With a CTC range, MISMATCH or a structure the matching ids are read first and the salary shown is worked out for each (it is not one database
  condition), then the page.
- **Returns:** `{ items: [{ employeeCode, name, status, placement: { companyId, plantId, departmentId }, company: { code,
  name }, plant: { plantCode, name }, department, designation, salary: { effectiveFrom, upcoming, reason, currency,
  structure { id, name } | null (recorded with the salary), annualCtc, performancePayAnnual, monthlyGross, monthlyCtc, breakupDifference (monthly breakup less annual CTC / 12; 0
  when it adds up), lines: [{ salaryComponentId, monthlyAmount }] } | null }],
  components: [{ id, name, kind }] (those the page's salaries use, in the breakup's order), total, withSalary, page,
  pageSize }`.
- **Does:** each employee by code with the salary in force today (the newest that started by today) - or, when the first
  salary starts later, that one with `upcoming: true`; `null` when none is saved. Monthly gross = the earning lines,
  monthly CTC = every line. Amounts are each in the row's currency, never added across rows.
- **Errors:** UNAUTHORIZED, FORBIDDEN (no Salary · Details View), BAD_REQUEST invalid input or CTC from above CTC to.

### `employees.salaries.get`
- **HTTP:** `POST /api/rpc/employees/salaries/get` · **Code:** `backend/src/modules/employees/salaries/`
- **Access:** any logged-in employee for their own salary (the default); anyone else's: Salary · Details View, or
  Employee · Directory & job View + Employee · Salary View (as the profile's Salary tab) - the Salaries page's "One
  employee" view (the user, 2026-12-19).
- **Scope:** one's own; else Salary · Details covering the employee's LEGAL placement (`hasLevelAt`), else the profile's
  rule (outside Employees View `404`, without the salary access `403`) - `getEmployeeForSalary`, shared with
  `employees.salaryHistory` and `employees.stagePay`.
- **Input:** optional `{ employeeCode?: string }` (also a former code); none = one's own.
- **Returns:** `{ employeeCode, name, status, self, company { code, name }, plant { plantCode, name }, department | null,
  designation | null, dateOfJoining, kind { joiningType, employmentType, workforceCategory }, salary: { effectiveFrom,
  annualCtc, performancePayAnnual, currency, note, salaryStructure { id, name } | null, lines[] { monthlyAmount,
  salaryComponent { id, name, kind } } } | null }` - the salary in force today, as on the profile.
- **Does:** reads one employee and their salary in force; the screen adds the history and planned stage pay from
  `employees.salaryHistory` / `employees.stagePay`.
- **Errors:** UNAUTHORIZED, NOT_FOUND (unknown, or outside every rule above), FORBIDDEN (in the directory without the
  salary access).

### `employees.salaries.export`
- **HTTP:** `POST /api/rpc/employees/salaries/export` · **Code:** `backend/src/modules/employees/salaries/`
- **Access:** Salary · Details: View.
- **Scope:** as `employees.salaries.list` (Salary · Details scope on the legal placement); the ids first, then the rows and
  salaries some at a time (`readInBatches`).
- **Input:** the list's filters without paging, plus `selection?: text ≤ 300` (the filters as the screen shows them, for
  the cover sheet); strict.
- **Returns:** Excel file `salaries-<date>.xlsx`: one row per employee - code, name, status, company, plant, department,
  designation, salary from, reason, salary structure, currency, annual fixed CTC, performance pay, monthly gross, monthly CTC, breakup less
  CTC / 12 (empty when it adds up) and one
  column per salary component (monthly) - plus Review notes. No totals (several currencies).
- **Does:** the list's rows, every page.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST invalid input.

### `employees.form.get`
- **HTTP:** `POST /api/rpc/employees/form/get` · **Code:** `backend/src/modules/employees/form/`
- **Access:** Employee · Directory & job: View; the answer has only the sections whose area the caller may view
  (2026-11-16): personal, addresses, emergency contacts, education, certifications, previous jobs, family, nominees,
  Form F - Employee · Personal; IDs, bank account, PF / ESIC - Employee · IDs, bank & statutory; medical -
  Employee · Medical.
- **Scope:** one's own record, or Employee · Directory & job View covering the employee (else `404`); each section only with its area covering the employee.
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ joiningType, form }` - the employee's records in the joining form's sections: `personal` (with the
  name, mobile, second mobile), `addresses`, `emergencyContacts`, `identityDocuments` (**`numberLast4`** only),
  `bankAccount` (the salary account, **`accountNumberLast4`** only), `statutory` (the EPF Form 11 / ESIC Form 1 answers,
  without the PF member number), `gratuity` (the Form F declarations), `qualifications`, `certifications`,
  `previousJobs`, `familyMembers` (**`aadhaarLast4`** only), `nominees`, `medical` (only with Medical information:
  View). Empty values are left out.
- **What it does:** what HR's edit forms open with (phase 5, 2026-11-16).
- **Errors:** `403` (see Access) · `404 NOT_FOUND` unknown employee.

### `employees.form.save`
- **HTTP:** `POST /api/rpc/employees/form/save` · **Code:** `backend/src/modules/employees/form/`
- **Access:** Employee · Directory & job: View, and each section sent needs Edit on its area (as in `form.get`; checked
  in the service, 2026-11-16).
- **Scope:** each section sent: its area's Edit covering the employee (`404` outside the data access).
- **Input:** `{ employeeCode: string }` plus any of the sections of `form.get`, each with the **same rules as the joining
  form** (`candidates.joiningForm.save` - the same schemas). A saved number may be left out to keep it: an identity
  document's `number` (kept by type), the bank account's `accountNumber`, a family member's `aadhaar` (kept by name +
  `aadhaarLast4`).
- **Returns:** the form as `form.get`, after saving.
- **What it does:** HR changes canonical profile sections after joining. Employees' document submissions are separate;
  family/nominee requests are selected follow-on work (2026-11-25, BACKLOG item 32). Each section sent replaces that whole section (an answer left out is
  cleared; the name and mobile are kept when not sent), all in one transaction. A new identity number is stored
  encrypted with its last 4 digits and fingerprint and may not belong to another employee; a changed date of birth must
  still make the employee 18 on the date of joining. A list section that did not change is not rewritten, so the change
  history shows only real changes. The medical consent (given at joining) stays; for someone without medical
  information yet it is recorded as given to HR now.
- **Errors:** `400` invalid input, a rule of a section, a number to enter again ("Enter the ... number"), or the age
  rule · `403` medical without Medical information: Edit · `404 NOT_FOUND` unknown employee · `409 CONFLICT` an identity
  number of another employee.

### `employees.hods.list`
- **HTTP:** `POST /api/rpc/employees/hods/list` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** HOD appointments: View.
- **Scope:** only the places inside the caller's HOD appointments View data access (an HOD is listed when one of their places is); `employees` counts non-exited employees whose directory/MIS placement (`directoryScopeWhere`) matches that access, including cross-company OUMIS workers headed by the post.
- **Input:** none
- **Returns:** `[{ employeeCode, name, hasLeft, leavingOn | null, currentPlant {id, plantCode, name, company {id, code}}, places: [{ id, isActive, label, company {id, code, name}, plant {id, plantCode, name}, department {id, code, name}, appointmentId, status, startsAt, endsAt | null, employees, canChange }] }]` -
  by name; `places` the ones they head now (`status` `CURRENT`, `endsAt` a planned end or null) or will head (`UPCOMING`,
  from `startsAt`), "RML · 1101 RML HQ · Maintenance"; `employees` how many employees who have not left have the place as
  their HOD post; `canChange` the caller's Edit covers it; `leavingOn` their leaving day when known (not for one who left -
  `hasLeft`). Moments are India time.
- **What it does:** the Organization page's Department heads tab (BACKLOG 3e, changed with the user 2026-11-19): the HODs -
  about 15-20 people - and where each serves. An HOD post is a plant-department (one company + one of its plants + one
  department running there): it exists as soon as the department is ticked at the plant.
- **Errors:** `403` (see Access).

### `employees.hods.places`
- **HTTP:** `POST /api/rpc/employees/hods/places` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** HOD appointments: View.
- **Scope:** only the places inside the caller's HOD appointments View data access; `employees` counts non-exited employees whose directory/MIS placement (`directoryScopeWhere`) matches that access, including cross-company OUMIS workers headed by the post.
- **Input:** none
- **Returns:** `[{ id, isActive, label, company {id, code, name}, plant {id, plantCode, name}, department {id, code, name}, hod {employeeCode, name, since, until | null} | null, next {employeeCode, name, from} | null, employees, canChange }]` -
  by company, plant and department; active places, and retired ones someone still heads, will head or has. `hod` who
  heads it now (`until` a planned end), `next` the first upcoming appointment.
- **What it does:** the place picker (Add HOD, Change places) and "By place" - every place with who heads it now and next.
- **Errors:** `403` (see Access).

### `employees.hods.appoint`
- **HTTP:** `POST /api/rpc/employees/hods/appoint` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** HOD appointments: Edit.
- **Scope:** every place in `postIds` / `endPostIds` inside the caller's HOD appointments View data access (else `404`) and Edit data access (`403`); the HOD may be anyone in the group (a picker).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | the HOD - an employee who has not left (when places are added), still working there at the start (before the end of their leaving day) |
  | `from` | `{ day: Date, minute?: 0-1439 }` | no | when they start, India time: the start of `day`, or `minute` after its midnight; omitted = now. Earlier (backdating) back to after the start of the appointment going on (or from the end of the last one); later = an upcoming appointment |
  | `postIds` | number[] | yes | the places (plant-department ids) they head from `from`; may be empty when `endPostIds` is given |
  | `endPostIds` | number[] | no | places they stop heading at that same moment (one not started yet is cancelled); none of `postIds` |

- **Returns:** `{ appointed, unchanged, ended, cancelled, replaced: [{ post, employeeCode, name }] }` - `unchanged` places they head then already; `replaced` the HODs whose appointment ends at that moment.
- **What it does:** in one transaction, for each place: whoever heads it at that moment (someone else) stops at that very
  moment and the employee heads it from then - their own upcoming appointment of the place starts earlier instead. An
  appointment runs from a moment until a moment (the end not included), India time for every plant (the user,
  2026-11-19), so "who was the HOD at 15:00 on 15-05" can always be answered and nothing has to run when
  a planned change comes. A place with someone else appointed later must have that cancelled first. The `endPostIds`
  appointments end at that moment. One person may head any number of places, in any companies. The places' employees have
  the new HOD from that moment (they store the place, not the person). Two changes of the same place at the same moment
  (`appoint` / `end`) run one after the other, and the second is checked against what the first did; the database also
  refuses two appointments of a place that overlap in time. Anyone may head the place their own manager works in (the
  2026-11-20 rule against it was dropped by the user, 2026-11-22). When several places are given and one cannot change,
  nothing changes and the message ends "Untick <place> to go on with the other places".
- **Errors:** `400` invalid input, a start too early, someone else appointed later ("cancel that first"), an unknown employee, one who left or leaves before the start, a place in both lists, a place in `endPostIds` they do not head · `403` · `404 NOT_FOUND` a place · `409 CONFLICT` an overlap the database refused. Â· `400` "<post> is retired - it gets no new HOD" (a retired plant-department, plant or department - 2026-11-23)

### `employees.hods.end`
- **HTTP:** `POST /api/rpc/employees/hods/end` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** HOD appointments: Edit.
- **Scope:** as `appoint`.
- **Input:** `{ employeeCode, postIds: number[], lastDay?: { day: Date, minute?: 0-1439 } | null }` - the places (1 or more)
  whose appointment of theirs (going on, or upcoming) ends; `lastDay` their last day as HOD (India time):
  they stop at its end (the midnight after it), or at `minute` of it; omitted = now; `null` = no end (takes back a
  planned end, e.g. a resignation withdrawn).
- **Returns:** `{ ended, cancelled, unchanged }`
- **What it does:** ends the appointments - the places have no HOD from that moment (the gap list) until someone is
  appointed. The end may be past (it was already so), now, or later (planned: they stay HOD until then; the gap list warns
  when nobody comes after). An upcoming appointment ended before it starts is cancelled (removed - it never took effect;
  the change history keeps it). An end cannot be before the start, nor after the next HOD of the place starts. In one
  transaction, waiting for anyone changing the same places at that moment (as `appoint`).
- **Errors:** `400` an end before the start or after the next HOD starts, `null` while someone takes over later, a place they do not head and are not appointed to · `403` · `404 NOT_FOUND` a place.

### `employees.hods.history`
- **HTTP:** `POST /api/rpc/employees/hods/history` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** HOD appointments: View.
- **Scope:** only places inside the caller's HOD appointments View data access (a place outside it: `404`).
- **Input:** `{ postId }` (one place) or `{ employeeCode }` (the places one person headed).
- **Returns:** `[{ id, post, employeeCode, name, startsAt, endsAt | null, status, appointedBy (person) }]` - the latest first, upcoming ones too; `status` `UPCOMING` / `CURRENT` / `PAST`; `post` as in `places` (without `hod`, `next`, `employees`, `canChange`).
- **What it does:** who headed a place from when until when (the Department heads tab's place history - former HODs too,
  2026-11-20), or where someone served as HOD.
- **Errors:** `403` · `404 NOT_FOUND` the place (an unknown employee code gives an empty list).

### `employees.hods.gaps`
- **HTTP:** `POST /api/rpc/employees/hods/gaps` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** HOD appointments: View.
- **Scope:** only places and employees inside the caller's HOD appointments View data access.
- **Input:** none
- **Returns:** `{ vacant: [place + employees + canChange + next {employeeCode, name, from} | null], ending: [place + hod {employeeCode, name} + endsAt + employees + canChange], leavers: [{ employeeCode, name, hasLeft, dateOfLeaving | null, posts: [place + status + startsAt + endsAt + canChange] }] }`.
- **What it does:** the gap list (BACKLOG 3e, 2026-11-19): `vacant` places with employees but no HOD now (their approvals
  go to HR) - with who is appointed next, if anyone; `ending` places with employees whose HOD stops at a planned moment
  with nobody appointed from then (soonest first); `leavers` HODs (now or upcoming) who have left, or whose leaving day
  comes before their appointment ends (resignation cases now exist, but HOD closure is not integrated yet - HR still ends the appointment).
- **Errors:** `403` (see Access).

### `employees.hods.myDepartment`
- **HTTP:** `POST /api/rpc/employees/hods/myDepartment` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** any logged-in employee (an HOD needs no role for it).
- **Scope:** not limited by data access - the HOD relationship: the employees whose HOD post is a place the caller heads now, never the caller (CLAUDE.md section 8, rule 7).
- **Input:** none
- **Returns:** `{ posts: [place + since + until | null + employees], employees: [{ employeeCode, name, status, postId, employmentType, dateOfJoining, workEmail, legalCompany, company (working code), plant {plantCode, name}, workLocation, department (working name), costCenter {code, name, company} | null, designation, reportingManager {employeeCode, name} | null }] }` -
  employees who have not left, by code; empty lists when the caller heads no place now (an upcoming appointment gives
  nothing until it starts - 2026-11-19).
- **What it does:** "My department" (H2): the HOD's read-only view of their employees' directory & job details (their
  attendance: `attendance.days.board` / `muster` with scope `DEPARTMENT`). Approvals come with the leave module.
- **Errors:** `401`.

### `employees.organisationBoard`
- **Sales classification update:** Sales reporting (2026-11-30): optional `salesGroup: SALES | NON_SALES | NONE` filters headcount, classifications and month movement counts inside the same scope. Counts include `salesClassification: { SALES, NON_SALES, NONE }`; every person belongs to exactly one. NONE means not classified.
- **Demographic bands update (2026-11-30):** Working-headcount counts now include `tenure` (`LT_1Y`, `Y1_3`, `Y3_5`, `Y5_10`, `Y10_PLUS` from `dateOfJoining`) for all workforce viewers and `ageBand` (`UNDER_25`, `A25_34`, `A35_44`, `A45_54`, `A55_PLUS`, `NONE` from `dateOfBirth`) gated behind `EMPLOYEE_PERSONAL_DETAILS` + `EMPLOYEES` View identically to `gender`.
- **MIS vs LEGAL basis update (2026-12-02):** optional `basis?: 'MIS' | 'LEGAL'` (default `'MIS'`). In `'MIS'` mode, Employees Directory viewers group and count by working MIS placement (`oumisPost`, else `costCenter` company/plant when unset, else legal placement; cross-company cost centre without OUMIS renders a synthetic `NO-OUMIS` department slice under its cost centre company). In `'LEGAL'` mode, or for Payroll-scoped viewers, counts follow legal billing placement (`companyId`, `plantId`, `departmentId`). `scope: 'DEPARTMENT'` uses current HOD appointments (`hodPostId`, which follows OUMIS when set).
- **HTTP:** `POST /api/rpc/employees/organisationBoard` · **Code:** `backend/src/modules/employees/organisation/`
- **Access:** any logged-in employee. What comes back follows the active role: Employee · Directory & job View, Payroll View (whole companies only), a Super Admin, or the places the caller heads now. A role with none of these gets an empty board.
- **Scope:** company cards when `directoryScopeWhere` / `scopeOf` Employee directory & job View, or `wholeCompanyScopeOf` Payroll View, covers at least one whole company (a Super Admin: every company). Opening a company (`companyId`) returns that company's departments inside the same access; a company outside it is not found. With no whole company, department cards for the places those rows cover. An HOD with no such rows gets the places they head now, excluding themselves (the HOD relationship, section 8 rule 7). `level: NONE` reveals no company. Gender and age band count only where the active role's Employee · Personal details View + Employee View cover every person's **legal placement** (`seesPersonal` by `row.companyId, row.plantId, row.departmentId`); otherwise any slice containing a cross-company MIS or uncovered person returns `gender: null` and `ageBand: null` - never a partial count - and with no Personal details View anywhere neither breakdown appears at all (`dateOfBirth` is not queried); the HOD relationship alone gives neither. `scope: DEPARTMENT` restricts both counts and export to current HOD posts and excludes the caller even when a broad
  role is active; a requested company without a held post is NOT_FOUND. `view: DEPARTMENTS` lists all permitted
  departmental slices without widening any grant. Counts only — no names, employee codes, birth dates or salary.
- **Input:** strict object `{ history?: boolean, companyId?: positive integer, scope?: 'ROLE' | 'DEPARTMENT', basis?: 'MIS' | 'LEGAL', view?: 'AUTO' | 'DEPARTMENTS', salesGroup?: 'SALES' | 'NON_SALES' | 'NONE' }`.
  With `history: true` the response also includes `history: { month: Date, joined: number, left: number }[]`
  for the last six calendar months, oldest first, through today in India. Uses current placement and the same access
  and filters as the board. Monthly totals and slices remain current-month only. History defaults off and is
  unavailable on export and Master Control.
  Omitted scope = ROLE, omitted view = AUTO. `companyId` drills into an authorized company; `scope: DEPARTMENT`
  uses only current HOD appointments and excludes the caller, regardless of active role. `view: DEPARTMENTS` with
  no company lists every authorized departmental slice, including partial companies alongside whole ones.
  The HOD-only scope takes precedence over view. Unknown fields are refused.
- **Returns:** `{ level: 'COMPANY' | 'DEPARTMENT' | 'NONE', company: { id, code, name } | null, slices: [{ companyId, plantId, departmentId, code, name, place, headcount, active, onNotice, joined, left, employmentType, workforceCategory, joiningType, salesClassification, tenure, gender, ageBand, grade, designation }], totals, period: { from, to }, breakdowns: [{ key: 'gender' | 'ageBand' | 'tenure' | 'grade' | 'designation', label, values: [{ key, label }] }] }` of the same counts. Headcount and classifications count people working now only (active and on notice); `joined` / `left` count joining / leaving dates from the first of this month to today (India), whatever the status now, by current placement - the Joiners & leavers report's rule. A department row with no one working but a joiner or leaver this month is still listed. Every employment / workforce / joining / tenure / sales key is present, including zeros. `gender`: `{ MALE, FEMALE, TRANSGENDER, NONE }` or `null`; `ageBand`: `{ UNDER_25, A25_34, A35_44, A45_54, A55_PLUS, NONE }` or `null` (not shown, see Scope); `grade` / `designation`: counts by id, `NONE` = not recorded. `breakdowns` lists the extra groups with their labels: gender & age band (only when permitted), tenure bands, grades by seniority and designations biggest first, only those someone holds, then "Not recorded". The page can group a company's department rows by plant (added up in the browser, no extra call).
  For a single company, optional `departmentTotals` groups scoped slices by reviewed department name, preserving
  masking and keeping unassigned rows separate. Each total has the same counts and companyId, a reporting name,
  blank code, null plantId and departmentId, plant count in place and distinct source `departmentIds` (including
  null for unassigned). Open the original slices for plant details and people links.
- **What it does:** the organisation board (2026-11-28, demographics updated 2026-11-30). Payroll Admin and HR Head, and a Super Admin, see a company and open its departments. An HOD sees departments. A plant or department row never becomes a company total. Payroll partial rows are not stitched into a company.
- **QA correction (2026-12-04):** unrestricted Employee directory View alone counts all covered employees and month
  movements in both bases; no Payroll grant is required. The export and Master Control workforce reader share this
  coverage. Scoped directory, whole-company Payroll, HOD-only and sensitive-breakdown rules remain as stated above.
- **Errors:** `401`; `404` when `companyId` is outside the caller's access or does not exist; `400` for a bad id.

### `employees.exportOrganisationBoard`
- **Sales classification update:** Sales reporting (2026-11-30): same salesGroup as the board, three Sales classification columns, readable filter coverage and group-specific filename. Totals are recomputed over the filtered people.
- **HTTP:** `POST /api/rpc/employees/exportOrganisationBoard` · **Code:** `backend/src/modules/employees/organisation/`
- **Access:** as `employees.organisationBoard` (any logged-in employee; what it holds follows the active role and the places headed).
- **Scope:** exactly the board `employees.organisationBoard` returns this caller for the same input - built from it, so the same data access, the same `404` for a company outside it. `scope: DEPARTMENT` restricts both counts and export to current HOD posts and excludes the caller even when a broad
  role is active; a requested company without a held post is NOT_FOUND. `view: DEPARTMENTS` lists all permitted
  departmental slices without widening any grant. Counts only — no names, employee codes or salary.
- **Input:** the same strict `companyId`, `scope`, `basis`, `view` and `salesGroup` object as `employees.organisationBoard`.
- **Returns:** a file `organisation.xlsx` (companies) or `organisation-<company code>.xlsx` (one company's departments): one row per company / department (code, name, plant for departments), working now, active, on notice, joined and left this month (the period in the heading), then one column per employment type, workforce, joining type and sales classification value, then one per value of each of the board's `breakdowns` including tenure and permitted gender / age bands ("not shown" on a row the role does not cover for personal details), and a Total row. A single-company workbook also includes a Department totals sheet alongside the original plant assignments.
- **What it does:** the organisation board as Excel (2026-11-28), for review and printing.
- **Errors:** `401`; `403` when the role covers no company or department and the caller heads none; `404` / `400` as `employees.organisationBoard`.

## accounts

Login, roles and access. Employees are the users; there is no separate user list. A login is created (or its
password reset) on the "Roles & access" page (`accounts.create`, `accounts.resetPassword`) or with
`npm run set-password -- <employeeCode> [--role "<role name>"]` - the first super admin is made that way:
`--role "Super Admin"`. Either way the password is temporary and must be changed at the next sign-in.

`access` below is the level per area, e.g. `{ ONBOARDING: 'WRITE', EMPLOYEES: 'READ' }` - an area left out means no
access.

### `accounts.login`
- **HTTP:** `POST /api/rpc/accounts/login` · **Code:** `backend/src/modules/accounts/`
- **Access:** public.
- **Scope:** not limited by data access (public).
- **Input:** `{ login: string, password: string }` - `login` is the employee code (any case - a code had before a company transfer still works, 2026-11-20) or the work e-mail
  (2026-11-16).
- **Returns:** the same as `accounts.me`, and sets the `hrms_session` cookie (httpOnly, SameSite=Strict, path `/api`,
  7 days from sign-in - as the old HRMS, 2026-11-16; not extended by use).
- **What it does:** checks the password (scrypt hash), starts a session (only the token's SHA-256 hash is stored; with
  the IP and browser, for the Sessions lists), sets the login's `lastLoginAt` and removes this account's expired
  sessions. Enabled `ACTIVE` / `ON_NOTICE` logins have business access through LWD. `EXITED` or elapsed-LWD logins retain only whitelisted own access, without business roles.
  **Lockout:** 5 wrong passwords in a row lock the login for 15 minutes (an admin can unlock it earlier with
  `accounts.unlock`); a correct password resets the count. Each wrong password is counted in the database, so wrong
  passwords sent at the same moment each count; the 5 tries a minute apply per login too, whatever name it is reached by
  (code, work e-mail, a former code) - 2026-11-23. With a temporary password `mustChangePassword` is true.
  The change history records the sign-in - or the failed attempt as System, with what was typed and the reason (no
  such code / e-mail, no login, not active, wrong password, locked, turned off) - 2026-11-16. `accounts.logout`
  records the sign-out.
- **Errors:** `400` invalid input · `401 UNAUTHORIZED` "Invalid employee code / e-mail or password" - the same message
  for an unknown code, a wrong password, no login or an unavailable identity, so codes cannot be discovered by guessing ·
  `401 UNAUTHORIZED` "Too many wrong passwords - this login is locked. Try again in N minutes..." while locked ·
  `401 UNAUTHORIZED` "This login is turned off - ask HR" (only after the right password).

### `accounts.logout`
- **HTTP:** `POST /api/rpc/accounts/logout` · **Code:** `backend/src/modules/accounts/`
- **Access:** any logged-in employee (also with a temporary password).
- **Scope:** not limited by data access - the caller's own login.
- **Input:** none
- **Returns:** `{ loggedOut: true }` and clears the cookie.
- **What it does:** deletes this session (other devices stay logged in).
- **Errors:** `401 UNAUTHORIZED` not logged in.

### `accounts.me`
- **HTTP:** `POST /api/rpc/accounts/me` · **Code:** `backend/src/modules/accounts/`
- **Access:** any logged-in employee (also with a temporary password).
- **Scope:** not limited by data access - the caller's own login; returns the caller's own data access (`dataAccess`).
- **Input:** none
- **Returns:** `{ employeeCode, name, roles: string[] (role names), isSuperAdmin, access, dataAccess, hodPosts, mustChangePassword,
  passwordConfirmedUntil, passwordRule, availableRoles, activeRoleId, canMasterControl, isFormerEmployee }` - `dataAccess` (2026-11-18): per area of `access`, `{ READ, WRITE }` - whose
  records it covers to view / change: `'ALL'` or slices `{ companyId, plantId, departmentId }` (null = every ...), so forms
  offer only what may be chosen; `passwordConfirmedUntil`: until when the password counts as re-entered
  (`accounts.confirmPassword`), else null; `passwordRule` `{ minLength, history }` what a new password needs (the
  security rules - `accounts.security.*`, 2026-11-16);
  `roles` lists all assigned role names; `availableRoles: { id, name }[]` lists the choices and
  `activeRoleId: number | null` identifies the selection - `null` = Employee self-service (no `x-hrms-role` header: no role at all, 2026-11-25). `access`, `dataAccess` and `isSuperAdmin` come only from
  the selected role (the selected super admin gets Edit on every area);
  `mustChangePassword` = signed in with a temporary password (the frontend sends them to "Change password");
  `hodPosts` (2026-11-18) how many places (plant + department) the caller heads now as HOD (0: no "My department" page).
- **What it does:** tells the frontend who is logged in and which pages, menus and buttons to show. The frontend
  decides business capabilities from `access`, never from role names. `canMasterControl` (2026-11-28) is a separate
  technical capability: true only for the enabled account pinned by `MASTER_CONTROL_ACCOUNT_ID`, whose employee has
  work email `core_developers@rashmigroup.com`, is ACTIVE/ON_NOTICE and has changed its temporary password. This flag
  grants no HR permissions. Every Master Control API revalidates the identity; other Super Admins do not inherit it.
- **Errors:** `401 UNAUTHORIZED` not logged in, session expired, or the employee can no longer log in.

### `accounts.changePassword`
- **HTTP:** `POST /api/rpc/accounts/changePassword` · **Code:** `backend/src/modules/accounts/`
- **Access:** any logged-in employee, for their own login (also with a temporary password).
- **Scope:** not limited by data access - the caller's own login.
- **Input:** `{ currentPassword: string, newPassword: string }`
- **Returns:** `{ changed: true }`
- **What it does:** sets the employee's own password; it is no longer temporary. Rules for the new one (old HRMS,
  2026-11-16): at least **10** characters, a letter and a digit, not containing the employee code, and **not one of the
  last 5 passwords** (the one in use + the 4 before, kept as hashes in `password_history`). Other devices are logged
  out; this session stays. Passwords set before keep working - the rules apply when a password is chosen.
- **Errors:** `400` "Your current password is not correct" (deliberately not 401) or a rule above.

### `accounts.requestPasswordReset`
- **HTTP:** `POST /api/rpc/accounts/requestPasswordReset` · **Code:** `backend/src/modules/accounts/`
- **Access:** public - the sign-in page's "Forgot password?" (not logged in; approved 2026-11-15).
- **Scope:** not limited by data access (public).
- **Input:** `{ employeeCode: string }` (trimmed, upper-cased)
- **Returns:** `{ message, passwordRule }` (`passwordRule` `{ minLength, history }` for the next step's page -
  2026-11-16) - always the same sentence, whatever the code is, so employee codes and e-mail addresses
  cannot be discovered by asking.
- **What it does:** when the employee can log in (`ACTIVE` / `ON_NOTICE`), has a login and a personal e-mail, e-mails a
  6-digit code valid 10 minutes (only its SHA-256 is kept on the login; a new one at most once a minute and 5 a day per
  login - the Indian calendar day, 2026-11-23 - otherwise nothing is sent; several asks at the same moment send one code). The e-mail goes out in the background; a failure is only logged on the server.
- **Since 2026-11-23 (the review):** a turned-off login gets no code (the same answer).
- **Errors:** `400` invalid input.

### `accounts.resetPasswordWithCode`
- **HTTP:** `POST /api/rpc/accounts/resetPasswordWithCode` · **Code:** `backend/src/modules/accounts/`
- **Access:** public - the second step of "Forgot password" (approved 2026-11-15).
- **Scope:** not limited by data access (public).
- **Input:** `{ employeeCode: string, code: string (6 digits), newPassword: string }`
- **Returns:** `{ changed: true }`
- **What it does:** checks the code (a wrong one counts - each try is counted in the database before the check, so
  guesses at the same moment each count, 2026-11-23; after 5 wrong tries the code stops working - ask for a new one), then sets the new password with the `changePassword` rules (10+ characters, a letter and a digit, not the
  employee code, not one of the last 5). The password is no longer temporary, the login is unlocked and logged out everywhere, and the code
  is cleared. Changed "by" System - the employee is not logged in.
- **Since 2026-11-23 (the review):** a turned-off login is refused, with the same answer as a wrong code.
- **Errors:** `400` "The code is wrong or has expired. Ask for a new code." for every refusal of the code - wrong, expired,
  not asked for, used up after 5 wrong tries, an unknown employee code or a turned-off login (the same answer whether the
  login exists - 2026-11-23, the review: "N tries left" told real codes apart) - or a password rule.

### `accounts.create`
- **HTTP:** `POST /api/rpc/accounts/create` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found".
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ employeeCode, name, temporaryPassword }` - the password is shown **once**; only its hash is stored.
- **What it does:** gives an `ACTIVE` / `ON_NOTICE` employee a login with a temporary password (12 characters, no
  look-alike letters) and no roles.
- **Errors:** `404 NOT_FOUND` unknown employee · `409 CONFLICT` the employee cannot log in (status) or already has
  a login.

### `accounts.bulkLogins.candidates`
- **HTTP:** `POST /api/rpc/accounts/bulkLogins/candidates` · **Code:** `backend/src/modules/accounts/bulk-logins/`
- **Access:** Roles & access: Edit.
- **Scope:** only employees inside the caller's Roles & access **Edit** data access (`scopeOf` + `scopeWhere` in the
  employees repository) - a company / plant / department asked for outside it gives an empty list.
- **Input:** `{ companyId?, plantId?, departmentId?: positive int, search?: code or name (max 100), page (default 1),
  pageSize (1-200, default 50), withCodes?: boolean }`; strict.
- **Returns:** `{ items: [{ employeeCode, name, company (code), plant, department | null, sendTo: 'WORK' | 'PERSONAL' |
  null }], total, withoutAddress, page, pageSize, codes?, codesLeftOut? }` - `sendTo`: where the temporary password
  would go (never the address itself); `codes` (with `withCodes`): the codes of everyone matching who can be e-mailed,
  at most 5,000.
- **Does:** A2 (the user, 2026-12-10): the people active or on notice (not past their leaving date) with no login, by
  employee code.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `accounts.bulkLogins.create`
- **HTTP:** `POST /api/rpc/accounts/bulkLogins/create` · **Code:** `backend/src/modules/accounts/bulk-logins/`
- **Access:** Roles & access: Edit.
- **Scope:** per person, the single login's own rule (one copy, `accountsService.loginRefusal`): inside the caller's
  Roles & access **Edit** data access - someone outside it reads exactly as a code nobody has (`NOBODY`, never named).
- **Input:** `{ employeeCodes: string[] (1-25 - a password takes about 0.2 s to hash; the page sends its people in
  groups) }`; strict.
- **Returns:** `{ items: [{ employeeCode, name | null, outcome: 'CREATED' | 'NOBODY' | 'HAS_LOGIN' | 'CANNOT_LOG_IN' |
  'NO_ADDRESS', sentTo: 'WORK' | 'PERSONAL' | null }], created }`, in the order asked (a code twice counts once).
- **Does:** every code is checked again here, whatever a list or sheet check said. Each person who can: a login with a
  temporary password (changed at the first sign-in) and **no role**, and - in the same transaction - its e-mail
  (employee code, password, where to sign in) in the mail queue (`enqueueMail`), to the work e-mail, else the personal
  one (decided by the user). Queued is not delivered: the mail worker sends about 50 a minute (5,000 take about 100
  minutes), trying each up to 5 times. Someone with no
  address gets no login (`NO_ADDRESS` - HR uses `accounts.create`, which shows the password once). The passwords are
  never returned. Someone given a login at the same moment by another call: `HAS_LOGIN`.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `accounts.bulkLogins.sheetRead`
- **HTTP:** `POST /api/rpc/accounts/bulkLogins/sheetRead` · **Code:** `backend/src/modules/accounts/bulk-logins/`
- **Access:** Roles & access: Edit.
- **Scope:** not limited by data access: it reads the uploaded file only - nobody is looked up.
- **Input:** `{ file: .xlsx up to 5 MB, sheet?: string }`; strict.
- **Returns:** `{ sheets, sheet, headingRow, rows, columns: [{ index, heading, filled, numeric, suggested:
  'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' | null }], maxRows: 5000 }`.
- **Does:** the sheet's columns with the ones that are probably the employee code and the name. The file is not kept.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST an unreadable file.

### `accounts.bulkLogins.sheetCheck`
- **HTTP:** `POST /api/rpc/accounts/bulkLogins/sheetCheck` · **Code:** `backend/src/modules/accounts/bulk-logins/`
- **Access:** Roles & access: Edit.
- **Scope:** row by row, `accounts.bulkLogins.create`'s rule: a code of someone outside the caller's Roles & access
  **Edit** data access reads exactly as a code nobody has and is never named (left out before matching -
  `whomRowsMean`'s `sees`).
- **Input:** `{ file, sheet?, codeColumn: column index, nameColumn?: column index (another column) }`; strict.
- **Returns:** `{ sheet, rows, fileProblems, counts: { ready, skipped, problems }, matchedByNumber, items: up to 2,000
  rows that will not get a login [{ rowNumber, typed, employee | null, outcome: 'SKIPPED' | 'PROBLEM', note }],
  itemsLeftOut, readyCodes: string[] }` - `readyCodes`: the codes as on record, for `accounts.bulkLogins.create`.
- **Does:** whom each row means by the shared rule (a code as written, else with its leading zeros apart when exactly
  one employee fits and the name agrees - the name column is then needed). Left out: no code, nobody, the same employee
  again, already has a login, has left, no e-mail address; to correct: several fit, or the name differs - a row to
  correct does not hold the others back (a login is per person). Nothing is saved; the file is not kept.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST an unreadable file, no rows, more than 5,000 rows.

### `accounts.ats.status`
- **HTTP:** `POST /api/rpc/accounts/ats/status` · **Code:** `backend/src/modules/accounts/` (`ats-signin.service.ts`)
- **Access:** logged in (`authedProcedure`).
- **Scope:** not limited by data access - one's own login's ATS link only.
- **Input:** none.
- **Returns:** `{ enabled: boolean, start: string | null }` - `enabled` false when ATS sign-in is not configured
  (`ATS_SSO_ORIGIN` unset); `start` the ATS sign-in start address (`<ATS_SSO_ORIGIN>/api/hrms/sso/start`) only when one's
  own login has an ATS link and the login's identity (employee code + work e-mail) still matches what was linked.
- **Does:** reads one's own link; nothing is saved.
- **Errors:** `UNAUTHORIZED`.

### `accounts.ats.inspect`
- **HTTP:** `POST /api/rpc/accounts/ats/inspect` · **Code:** `backend/src/modules/accounts/` (`ats-signin.service.ts`)
- **Access:** Roles & access: Edit, over every company (`assertGroupWide`).
- **Scope:** group-wide only (`assertGroupWide(user, 'ACCESS', ...)`); never one's own login (refused as not found).
- **Input:** `{ employeeCode }` (the employee code schema).
- **Returns:** `{ linkId, subject, name, email }` - an existing link (`linkId`, the ATS `subject`, `name` / `email`
  null - shown even while the ATS is offline, so a stale link can be revoked); else `linkId` null and the ATS account
  matching BOTH the employee code and the work e-mail (`subject`, `name`, `email`, asked of the ATS server).
- **Does:** reads; nothing is saved. The ATS is asked only when there is no link (5 s timeout).
- **Errors:** `UNAUTHORIZED`; `FORBIDDEN` (the same message for every refusal: "Check your ATS account link with the access administrator and restart sign-in") - also for an unknown code or one's own; `NOT_FOUND` ATS sign-in not
  configured; `CONFLICT` the login is not usable (disabled, locked, temporary password, reset pending, not active / on
  notice, left, no work e-mail) or no single active ATS account matches the code and work e-mail; `SERVICE_UNAVAILABLE`
  the ATS cannot be reached.

### `accounts.ats.change`
- **HTTP:** `POST /api/rpc/accounts/ats/change` · **Code:** `backend/src/modules/accounts/` (`ats-signin.service.ts`)
- **Access:** Roles & access: Edit, over every company, with the password re-entered in the last minutes
  (`assertPasswordConfirmed`, as `accounts.confirmPassword`).
- **Scope:** group-wide only (`assertGroupWide`); never one's own login.
- **Input:** `{ employeeCode, action: 'link' | 'unlink', subject: ATS account id (digits, no leading zero, up to 15),
  expectedLinkId: number | null }`; strict.
- **Returns:** `{ linked: boolean }`.
- **Does:** `link` - asks the ATS again that the subject is the account matching the code and work e-mail, then saves
  the link with a fingerprint of that identity (a later change of the code or work e-mail makes the link unusable until
  linked again); `unlink` - removes the link with that subject. Inside one audited transaction that re-reads the login
  and refuses when `expectedLinkId` is no longer the current link (changed meanwhile).
- **Errors:** `UNAUTHORIZED`; `FORBIDDEN` (the same message for every refusal: "Check your ATS account link with the access administrator and restart sign-in"); `FORBIDDEN` password not re-entered recently; `NOT_FOUND` / `CONFLICT` /
  `SERVICE_UNAVAILABLE` as `accounts.ats.inspect`.

### `accounts.ats.authorize`
- **HTTP:** `POST /api/rpc/accounts/ats/authorize` · **Code:** `backend/src/modules/accounts/` (`ats-signin.service.ts`)
- **Access:** logged in (`authedProcedure`) - the employee signing in to the ATS with their HRMS login.
- **Scope:** not limited by data access - one's own login and session only.
- **Input:** `{ clientId, redirectUri, state, challenge }`; strict. `clientId` / `redirectUri` must be the configured
  ATS client (`ATS_SSO_CLIENT_ID`, `<ATS_SSO_ORIGIN>/api/hrms/sso/callback`); `state` and `challenge` 43 URL-safe
  characters (PKCE).
- **Returns:** `{ redirect }` - the callback address with a one-time `code` and the `state`.
- **Does:** checks one's own link (identity unchanged, and the ATS still confirms its subject), then saves a code for
  this session (only its hash, with the challenge), valid 2 minutes and usable once.
- **Errors:** `UNAUTHORIZED`; `FORBIDDEN` (the same message for every refusal: "Check your ATS account link with the access administrator and restart sign-in"); `NOT_FOUND` / `CONFLICT` / `SERVICE_UNAVAILABLE` as
  `accounts.ats.inspect`.

### `accounts.ats.token`
- **HTTP:** `POST /api/rpc/accounts/ats/token` · **Code:** `backend/src/modules/accounts/` (`ats-signin.service.ts`)
- **Access:** the ATS server only - `atsSignInProcedure`: `Authorization: Bearer <ATS_SSO_SECRET>` (compared in
  constant time; a hiring bridge token or an employee cookie is refused); responses `Cache-Control: no-store`.
- **Scope:** not limited by data access - the one sign-in the code was issued for.
- **Input:** `{ clientId, redirectUri, code, verifier }`; strict - the configured client, the one-time code and the
  PKCE verifier.
- **Returns:** `{ assertion }` - an HS256 JWT signed with the shared secret, 60 seconds: subject = the ATS account id,
  issuer `APP_URL`, audience the client id; claims `hrmsSession`, `linkId`, `linkNonce`, `sessionExpiresAt`,
  `employeeCode`, `email`.
- **Does:** in one audited transaction finds the code (by hash), refuses it if used, expired, its session ended, the
  link changed or the verifier does not match the challenge, then marks it used (once only).
- **Errors:** `UNAUTHORIZED` wrong or missing secret; `FORBIDDEN` (the same message for every refusal: "Check your ATS account link with the access administrator and restart sign-in"); `NOT_FOUND` ATS sign-in not configured.

### `accounts.ats.introspect`
- **HTTP:** `POST /api/rpc/accounts/ats/introspect` · **Code:** `backend/src/modules/accounts/` (`ats-signin.service.ts`)
- **Access:** the ATS server only (`atsSignInProcedure`, as `accounts.ats.token`).
- **Scope:** not limited by data access - the one linked session named.
- **Input:** `{ linkId, linkNonce: uuid, sid: uuid }`; strict - from the assertion.
- **Returns:** `{ active: false, subject: null }`, or `{ active: true, subject, employeeCode, email }` while the HRMS
  session is live, the link unchanged and the login still usable.
- **Does:** reads; nothing is saved.
- **Errors:** `UNAUTHORIZED` wrong or missing secret.

### `accounts.ats.logout`
- **HTTP:** `POST /api/rpc/accounts/ats/logout` · **Code:** `backend/src/modules/accounts/` (`ats-signin.service.ts`)
- **Access:** the ATS server only (`atsSignInProcedure`, as `accounts.ats.token`).
- **Scope:** not limited by data access - the one linked session named.
- **Input:** `{ linkId, linkNonce: uuid, sid: uuid }`; strict.
- **Returns:** `{ success: true }`.
- **Does:** ends the HRMS session behind the ATS sign-in (signing out of the ATS signs out of the HRMS), in an audited
  transaction.
- **Errors:** `UNAUTHORIZED` wrong or missing secret; `FORBIDDEN` (the same message for every refusal: "Check your ATS account link with the access administrator and restart sign-in") - an unknown, unused or no longer live session.

### `accounts.resetPassword`
- **HTTP:** `POST /api/rpc/accounts/resetPassword` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found".
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ employeeCode, name, temporaryPassword }` (shown once).
- **What it does:** a new temporary password (the old one is kept in the password history); the login is unlocked
  and logged out everywhere; roles stay. Not for
  one's own login (use `changePassword`); only a super admin can reset a super admin, and anyone else only logins
  whose roles are within their own access.
- **Errors:** `403 FORBIDDEN` own login / super admin / beyond own access · `404 NOT_FOUND` unknown employee or no login.

### `accounts.bulkResetPasswords`
- **HTTP:** `POST /api/rpc/accounts/bulkResetPasswords` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** every employee must be inside the caller's Roles & access **Edit** data access - one outside it `404` and nothing is saved.
- **Input:** `{ employeeCodes: string[] }` - 1-25 employee codes (duplicates counted once, case ignored).
- **Returns:** `{ resetCount }` - never the passwords.
- **What it does:** (2026-12-18) each login gets the temporary password `<EMPLOYEE CODE>_<year>` and must confirm a one-time
  code e-mailed to the employee's personal e-mail before choosing a new password (`requiresResetOtp`); the old password is
  kept in the history and every session ends. The same checks as `resetPassword` for each person; all of them or none
  (one transaction).
- **Errors:** `403 FORBIDDEN` own login / super admin / beyond own access · `404 NOT_FOUND` unknown employee or no login ·
  `409 CONFLICT` a login turned off, not an active employee or no personal e-mail, or a login changed meanwhile.

### `accounts.unlock`
- **HTTP:** `POST /api/rpc/accounts/unlock` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found".
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ employeeCode, unlocked: true }`
- **What it does:** lifts a lockout before its 15 minutes are over (same "who may manage which login" rule as reset).
- **Errors:** `403 FORBIDDEN` super admin / beyond own access · `404 NOT_FOUND` unknown employee or no login.

### `accounts.confirmPassword`
- **HTTP:** `POST /api/rpc/accounts/confirmPassword` · **Code:** `backend/src/modules/accounts/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - the caller's own login.
- **Input:** `{ password: string }` - their own password.
- **Returns:** `{ confirmedUntil }` - 10 minutes from now.
- **What it does:** re-entering one's password before changing roles (old HRMS "step-up", decided 2026-11-16: only
  `accounts.setRoles`, `accounts.roles.create` / `update` / `delete` need it). Marks this session confirmed until then.
  Wrong passwords count like wrong sign-ins: the 5th locks the login for 15 minutes and logs it out everywhere.
- **Errors:** `400` "Your password is not correct. N tries left..." · `401` locked.

### `accounts.disable`
- **HTTP:** `POST /api/rpc/accounts/disable` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found".
- **Input:** `{ employeeCode: string, reason: string (1-300 chars) }`
- **Returns:** `{ employeeCode, disabled: true }`
- **What it does:** turns the login off (old HRMS, 2026-11-16 - e.g. during a suspension): the employee cannot sign in
  although still employed (the employee record does not change), and is logged out everywhere at once. Records when,
  by whom and why (`accounts.list` `disabled`). Same "who may manage which login" rule as `resetPassword`; not one's
  own login.
- **Errors:** `403 FORBIDDEN` own login / super admin / beyond own access · `404 NOT_FOUND` unknown employee or no login.

### `accounts.enable`
- **HTTP:** `POST /api/rpc/accounts/enable` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found".
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ employeeCode, disabled: false }`
- **What it does:** turns a login back on (clears when / by whom / why). Same management rule as `disable`.
- **Errors:** `403 FORBIDDEN` super admin / beyond own access · `404 NOT_FOUND` unknown employee or no login.

### `accounts.sessions.list`
- **HTTP:** `POST /api/rpc/accounts/sessions/list` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: View.
- **Scope:** only the sessions of employees inside the caller's Roles & access View data access (a condition in the
  query - the rows, `total` and every page alike).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `page` | number | no | 1 or more (default 1) |
  | `pageSize` | number | no | 1-200 (default 50) |

- **Returns:** `{ items: [{ id, employee (person), startedAt, lastSeenAt, expiresAt, ip, browser (e.g. "Chrome on Windows"),
  current }], total, page, pageSize }` - a page of the sessions not expired yet, most recently used first; `current` = the
  caller's own session; `total` = how many there are in all (the Signed in tab's count).
- **What it does:** where everyone is signed in (old HRMS, 2026-11-16). `lastSeenAt` is updated at most once a minute.
  Paged on the server since 2026-12-16 (1,400+ sessions at once froze the page).
- **Errors:** `400` invalid input · `403` (see Access).

### `accounts.sessions.mine`
- **HTTP:** `POST /api/rpc/accounts/sessions/mine` · **Code:** `backend/src/modules/accounts/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - the caller's own login.
- **Input:** none.
- **Returns:** the caller's own sessions, as in `sessions.list` without `employee`.
- **What it does:** "Where you are signed in" on the Change password page (2026-11-16).
- **Errors:** `401` not logged in.

### `accounts.sessions.end`
- **HTTP:** `POST /api/rpc/accounts/sessions/end` · **Code:** `backend/src/modules/accounts/`
- **Access:** any logged-in employee for their **own** other sessions; anyone else's needs Roles & access: Edit (and
  the "who may manage which login" rule) - checked in the service.
- **Scope:** one's own session: not limited by data access; someone else's: the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found".
- **Input:** `{ sessionId: number }`
- **Returns:** `{ ended: 1 }`
- **What it does:** logs that session out; the change history records a sign-out with who did it.
- **Errors:** `400` the caller's current session ("use Log out") · `403` someone else's without access · `404` the
  session has already ended.

### `accounts.sessions.endAll`
- **HTTP:** `POST /api/rpc/accounts/sessions/endAll` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** one's own login: not limited by data access; someone else's: the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found".
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ ended: number }`
- **What it does:** logs that employee out on every device - for one's own code: every device except this one. Same
  management rule as `resetPassword`; recorded as a sign-out in the change history.
- **Errors:** `403 FORBIDDEN` super admin / beyond own access · `404 NOT_FOUND` unknown employee or no login.

### `accounts.list`
- **HTTP:** `POST /api/rpc/accounts/list` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: View.
- **Scope:** only employees inside the caller's Roles & access View data access - a condition in the query (legal
  placement, `scopeWhere`), so the rows, `total` and `counts` cover the same people.
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `search` | string | no | up to 100 characters; each word must be in the employee code or a part of the name (any case) |
  | `status` | `LOCKED` / `TEMPORARY` / `DISABLED` | no | locked now / on a temporary password / turned off |
  | `page` | number | no | 1 or more (default 1) |
  | `pageSize` | number | no | 1-200 (default 50) |

- **Returns:** `{ items: [{ employeeCode, name, status, companyId, canLogIn, mustChangePassword, lockedUntil, lastLoginAt,
  disabled, signedIn, roles: [{ id, name, isSuperAdmin, dataAccess: [{ companyId, plantId, departmentId, level, company,
  plant, department }] }] }], total, page, pageSize, counts: { all, locked, temporary, disabled } }` - a page sorted by
  employee code; `total` = how many match the search and status; `counts` = the logins inside the caller's data access in
  all and by state, whatever is searched (the tab's count and the role home's "Login access" tile, which asks for
  `pageSize: 1`). `companyId`: the employee's own company (suggested for a role newly given); each role's `dataAccess`
  rows say whose records it covers (ids null = every company / plant / department; `company` = its code, `plant` =
  "code · name", `department` = its name, null = all; a Super Admin role covers everything whatever is listed);
  `lockedUntil` only while locked (else null); `disabled`: `{ at, by (person), reason }` while the login is turned off,
  else null (2026-11-16); `signedIn`: the login has a session not expired yet ("Log out everywhere"). Never returns
  password hashes.
- **What it does:** lists the employees who have a login and are inside the caller's Roles & access View data access,
  with their roles and each role's data access (the "People" tab). Paged, searched and filtered on the server since
  2026-12-16 (3,600+ logins at once froze the page); `accounts.roles.export` still has everyone, read 1,000 at a time.
- **Errors:** `400` invalid input · `401` / `403` (see Access).

### `accounts.setRoles`
- **HTTP:** `POST /api/rpc/accounts/setRoles` · **Code:** `backend/src/modules/accounts/`
- **Access:** Roles & access: Edit.
- **Scope:** the employee must be inside the caller's Roles & access **Edit** data access - outside it `404` "No employee found"; roles - with their data access - can only be given, changed or taken away within the caller's own access and data access (`403`). The rows given must also be inside the caller's own Roles & access Edit data access, whatever the role's areas (2026-11-20: a role's rows decide whose approval requests its holders may decide - e.g. the fallback approver role, which has no areas) (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | trimmed, upper-cased; the employee must have a login |
  | `roles` | `{ roleId, dataAccess }[]` | yes | the complete list the employee should have (up to 50); `[]` takes every role away |
  | `roles[].dataAccess` | `{ companyId, plantId, departmentId, level }[]` | yes | whose records the role covers (up to 100 rows): ids or `null` = every company / plant / department; a plant only with its own company; `level` `READ` / `WRITE`; `[]` = nobody's records |

- **Returns:** `{ employeeCode, name, status, canLogIn, roles }` - the roles as in `accounts.list`.
- **What it does:** gives the employee exactly these roles, each with its data access (2026-11-18). Applies at once (no
  new login needed). For an area, the level for a record is the lower of the role's level and the best row covering it;
  across the roles the best wins.
  - Nobody can change their **own** roles (no giving yourself more, no locking yourself out).
  - The employee must be inside the caller's Roles & access Edit data access (else `404`).
  - Only a super admin can give or take away the **Super Admin** role (it covers everything; its rows are not kept).
    With the rule above, there is always at least one super admin.
  - Anyone else can only give, change or take away a role - with its data access - within their own access **and data
    access** (a role kept with the same rows is not checked).
  - The same slice twice keeps the higher level.
- **Re-entered password (2026-11-16):** needs the caller's password confirmed in this session in the last 10 minutes
  (`accounts.confirmPassword`) - else `403 FORBIDDEN` "Enter your password to confirm this change" with
  `data.passwordConfirmationRequired: true`.
- **Since 2026-11-23 (the review):** giving roles and changing those roles at the same moment wait for each other (a lock per role) and each is checked again against what the other saved.
- **Errors:** `400` invalid input, or a plant that is not one of its row's company's · `403 FORBIDDEN` password not
  re-entered / own roles / Super Admin role / "You can only give access you have yourself..." · `404 NOT_FOUND` unknown
  employee or one outside your data access, employee without a login, or unknown role id · `409 CONFLICT` an unknown
  company / department id.

### `accounts.roles.list`
- **Exit foundation (2026-11-30):** catalogue/input accepts EXIT_MANAGEMENT (active policy/case administration) and EXIT_CLEARANCE (decisions pending). No automatic staff grants; technical Master grants no business access.
- **Probation foundation (2026-11-30):** permission catalogue/input also supports `PROBATION_REVIEWS`; its label states the workflow is pending. No grants are assigned automatically and no review workflow API is introduced in this stage.
- **HTTP:** `POST /api/rpc/accounts/roles/list` · **Code:** `backend/src/modules/accounts/roles/`
- **Access:** Roles & access: View.
- **Scope:** not limited by data access (roles are shared by every company).
- **Input:** none
- **Returns:** `{ areas: [{ area, label, read, write }], roles: [{ id, name, description, isSuperAdmin, access,
  isApprovalFallback, chainStepCount, employeeCount, updatedAt, updatedBy (person) }] }` - `read` / `write` explain what View / Edit
  allow in that area; `isApprovalFallback`: the fallback approver of approval requests (2026-11-20); `chainStepCount`: approval-chain
  steps naming the role;
  Super Admin first, then by name.
- **What it does:** everything the "Roles & access" page needs.
- **Errors:** `401` / `403` (see Access).


### `accounts.security.get`
- **HTTP:** `POST /api/rpc/accounts/security/get` · **Code:** `backend/src/modules/accounts/security/`
- **Access:** Roles & access: View.
- **Scope:** not limited by data access (the same rules for every company).
- **Input:** none
- **Returns:** `{ rules, defaults, isDefault, updatedAt, updatedBy }` - `rules` / `defaults`: `{ maxFailedLogins,
  lockMinutes, sessionHours, minPasswordLength, passwordHistory, resetCodeMinutes, confirmPasswordMinutes }`; `isDefault`:
  nobody saved them yet (the defaults apply: 5, 15, 168, 10, 5, 10, 10).
- **What it does:** the security rules (2026-11-16, inspired by the old HRMS's Settings page) - the Roles & access page's
  "Security rules" tab.
- **Errors:** `403`.

### `accounts.security.update`
- **HTTP:** `POST /api/rpc/accounts/security/update` · **Code:** `backend/src/modules/accounts/security/`
- **Access:** Roles & access: Edit, and the password re-entered (`accounts.confirmPassword`).
- **Scope:** shared by every company - needs Roles & access Edit for **all companies** (`403` "... is shared by every company").
- **Input:** every rule: `maxFailedLogins` 3-20, `lockMinutes` 1-1440, `sessionHours` 1-720, `minPasswordLength` 8-64,
  `passwordHistory` 1-24, `resetCodeMinutes` 5-60, `confirmPasswordMinutes` 1-60.
- **Returns:** as `get`.
- **What it does:** saves the rules. They apply from the next sign-in / password change (a session keeps the end time it
  was given; a lock keeps its end).
- **Errors:** `400` invalid input · `403` without the access, or `data.passwordConfirmationRequired` when the password
  was not re-entered recently.
### `accounts.roles.export`
- **HTTP:** `POST /api/rpc/accounts/roles/export` · **Code:** `backend/src/modules/accounts/roles/` (written by `accounts.service`)
- **Access:** Roles & access: View.
- **Scope:** the people sheet lists only employees inside the caller's Roles & access View data access.
- **Input:** none.
- **Returns:** a file `roles-and-access-YYYY-MM-DD.xlsx` - sheet "Roles" (each role, its description, how many people
  have it, View / Edit / - per area) and sheet "People" (everyone with a login: code, name, status, login state, roles,
  last login).
- **What it does:** the roles x access table as Excel (old HRMS, 2026-11-16).
- **Errors:** `403` (see Access).

- **Review format (2026-11-24):** shared Excel review-report formatting and separate Review notes sheet described above; existing data columns and authorization retained.

### `accounts.roles.create`
- **Exit foundation (2026-11-30):** catalogue/input accepts EXIT_MANAGEMENT (active policy/case administration) and EXIT_CLEARANCE (decisions pending). No automatic staff grants; technical Master grants no business access.
- **Probation foundation (2026-11-30):** permission catalogue/input also supports `PROBATION_REVIEWS`; its label states the workflow is pending. No grants are assigned automatically and no review workflow API is introduced in this stage.
- **HTTP:** `POST /api/rpc/accounts/roles/create` · **Code:** `backend/src/modules/accounts/roles/`
- **Access:** Roles & access: Edit.
- **Scope:** shared by every company - needs Roles & access Edit for **all companies** (`403` "... is shared by every company").
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `name` | string | yes | trimmed, 2-60 chars, unique ignoring upper / lower case |
  | `description` | string | no | up to 300 chars |
  | `access` | object | yes | `{ <area>: 'READ' \| 'WRITE' }` - only known areas; leave an area out for no access |

- **Returns:** the new role (as in `roles.list`).
- **What it does:** makes a role. Someone who is not a super admin can only give levels they have themselves.
- **Re-entered password (2026-11-16):** needs the caller's password confirmed in this session in the last 10 minutes
  (`accounts.confirmPassword`) - else `403 FORBIDDEN` "Enter your password to confirm this change" with
  `data.passwordConfirmationRequired: true`.
- **Errors:** `400` invalid input · `403 FORBIDDEN` "You can only give access you have yourself..." ·
  `409 CONFLICT` "A role named X already exists".

### `accounts.roles.update`
- **Exit foundation (2026-11-30):** catalogue/input accepts EXIT_MANAGEMENT (active policy/case administration) and EXIT_CLEARANCE (decisions pending). No automatic staff grants; technical Master grants no business access.
- **Probation foundation (2026-11-30):** permission catalogue/input also supports `PROBATION_REVIEWS`; its label states the workflow is pending. No grants are assigned automatically and no review workflow API is introduced in this stage.
- **HTTP:** `POST /api/rpc/accounts/roles/update` · **Code:** `backend/src/modules/accounts/roles/`
- **Access:** Roles & access: Edit.
- **Scope:** shared by every company - needs Roles & access Edit for **all companies** (`403` "... is shared by every company").
- **Input:** `id` (required) plus any of `name`, `description` (`null` clears it), `access` (replaces the whole
  list) - same rules as `create` - and `isApprovalFallback` (boolean, 2026-11-20: `true` makes the role the fallback approver -
  the mark moves from any other role; `false` takes it away). Only the fields sent are changed.
- **Returns:** the updated role.
- **What it does:** renames a role or changes its access - at once for everyone who has it. Someone who is not a
  super admin can only change roles within their own access (before and after the change). Since 2026-11-23 the change
  is also checked over the people who have the role: every area whose level changes (added, raised, lowered, taken
  away) must be within the caller's access over **each holder's data-access rows** - the same rule as giving them the
  role (`403` "People who have this role have data access beyond yours for: ..."); and nobody but a super admin
  changes a role they have themselves (`403` "You cannot change a role you have yourself").
- **Re-entered password (2026-11-16):** needs the caller's password confirmed in this session in the last 10 minutes
  (`accounts.confirmPassword`) - else `403 FORBIDDEN` "Enter your password to confirm this change" with
  `data.passwordConfirmationRequired: true`.
- **Since 2026-11-23 (the review):** changing a role and giving it at the same moment wait for each other (a lock per role); the change is checked again inside, against the holders saved.
- **Errors:** `400` invalid input · `403 FORBIDDEN` the Super Admin role, beyond own access (also over the holders'
  data access), or a role the caller has · `404 NOT_FOUND` unknown id · `409 CONFLICT` name already used.

### `accounts.roles.delete`
- **HTTP:** `POST /api/rpc/accounts/roles/delete` · **Code:** `backend/src/modules/accounts/roles/`
- **Access:** Roles & access: Edit.
- **Scope:** shared by every company - needs Roles & access Edit for **all companies** (`403` "... is shared by every company").
- **Input:** `{ id: number }`
- **Returns:** `{ id, deleted: true }`
- **What it does:** deletes a role that nobody has, no approval-chain step names (2026-11-20) and no joining task type
  has as its team (2026-11-20).
- **Re-entered password (2026-11-16):** needs the caller's password confirmed in this session in the last 10 minutes
  (`accounts.confirmPassword`) - else `403 FORBIDDEN` "Enter your password to confirm this change" with
  `data.passwordConfirmationRequired: true`.
- **Errors:** `403 FORBIDDEN` the Super Admin role, or beyond own access · `404 NOT_FOUND` unknown id ·
  `409 CONFLICT` "N employee(s) have this role - take it away from them first", the role is a step of an approval chain,
  or it is the team of a joining task.

## candidates

People who were made an offer, from the offer up to the joining day. A candidate is **not** an employee: the
employee row is created on the joining day (`candidates.joining.complete`), and the candidate becomes `JOINED`. After acceptance the
**candidate** fills the joining form and uploads their documents on their own page (`candidates.portal.*` - the same
link as the offer, with a one-time code) and signs it online; HR sees and can correct the same form
(`candidates.joiningForm.*`, stored encrypted), verifies the documents (`candidates.documents.*`), runs the background
checks (`candidates.backgroundChecks.*`), declares the candidate's fitness from the joining form's medical answers and
records the doctor's medical report (2026-12-14), and the joining confirmation.

```
DRAFT -> OFFERED -> ACCEPTED -> JOINED (joining day: the employee is created and linked)
DRAFT -> OFFERED (Letter of Intent) -> LOI_ACCEPTED -> OFFERED (full offer) -> ACCEPTED -> JOINED   (with an LOI, 2026-11-16)
DRAFT -> OFFERED (Letter of Intent) -> LOI_ACCEPTED -> ACCEPTED (formal offer skipped) -> JOINED   (2026-12-13, candidates.offerLetters.skipOffer)
  ends: DECLINED (refused the offer / LOI)   EXPIRED (no answer by offerValidUntil)
        WITHDRAWN (company cancelled)        BACKED_OUT (accepted the LOI or the offer, then won't join)   NO_SHOW (did not turn up)
```

**Mandatory hiring approval and Letter of Intent (2026-12-04):** HR submits a candidate draft; Reporting Manager → HOD → HR Head → CEO must review it. One person can record the first two checks in one decision, never HR Head or CEO. Following CEO sign-off, HR issues the LOI. Candidate online acceptance of the LOI unlocks the formal offer, which is optional since 2026-12-13: HR sends it, or skips it and sends the joining form (`candidates.offerLetters.skipOffer`). The online LOI acceptance, the online acceptance of the offer when one was sent, and the signed joining form are mandatory to join. Material changes invalidate approval; before the first formal offer they also require a revised LOI if the original was already accepted. Existing legacy letters can still be answered.

**The offer letter:** `candidates.send` writes the letter from the template HR picks (`letterTemplates.*` - its wording
and letterhead; `candidates.offerLetters.templates` lists them), gives the offer its number (`RML/OFFER/2026/0001` - company e-code prefix / year / running
number) the first time, stores the PDF (`candidates.offerLetters.*`) and e-mails it with the candidate's secret link.
The candidate answers on their page (`candidates.offerResponse.*`, public) with a one-time code - or on paper, which HR
records with `candidates.accept` after uploading the signed copy. Changing the terms after sending moves the offer back
to `DRAFT`; sending again makes a new revision of the letter with the same number. Without SMTP settings e-mails are
saved to `<STORAGE_DIR>/outbox/` instead of being sent.

**Candidate shape** (returned by every candidates API): `id`; person (`salutation` `MR`/`MS`/`MRS`/`DR`,
`firstName`, `middleName`, `lastName`, `mobile`, `personalEmail`, `address`); offer terms (`company {id, code, name}`,
`workLocation {id, name, countryCode}`, `department`, `designation`, `grade` as `{id, name}`, `joiningType`,
`employmentType`, `workforceCategory`, `annualCtc` (fixed), `performancePayAnnual`, `ctcCurrency`,
`proposedJoiningDate`, `contractEndDate`, `offerValidUntil`, `probationMonths`, `noticeMonthsProbation`,
`noticeMonthsConfirmed` ("1M" / "30D" since 2026-12-22, a bare number is months), `offerNumber` (null until first sent), `loiNumber` / `loiAcceptedAt` (the Letter of Intent,
null without one)); progress (`status`,
`offerSentAt`, `acceptedAt`, `closedAt`, `closeReason`, `joiningConfirmedAt`, `joiningFormSubmittedAt` (the candidate
signed the joining form online), `joiningFormReturnedAt` (HR sent it back), `createdAt`, `updatedAt`), and the
employee created from it (`employeeId`, `employee { employeeCode }`, null until JOINED). Once JOINED nothing on the
candidate changes; its joining form and documents now belong to the employee (`joiningForm.get` returns `{}`,
`documents.list` returns `[]`), while background checks stay open. Single-candidate responses (everything except `list`) also contain HR's fitness declaration
(`medicalDeclaration`, `medicalDeclarationNote`, `medicalDeclaredAt`, `medicalDeclaredBy` - 2026-12-14) and the medical
result (`medicalResult`, `medicalExamDate`, `medicalExaminer`, `medicalRestrictions`) - health data is kept out of lists - the salary breakup
`salaryLines: [{ monthlyAmount, salaryComponent {id, name, kind} }]` in component order, the online signature of
the joining form (`joiningFormSignedName`, `joiningFormDeclaration` - the exact text agreed to, `joiningFormSignIp`,
`joiningFormSignUserAgent`) and HR's `joiningFormReturnReason`, and who did each
step, as persons: `createdBy`, `updatedBy`, `offerSentBy`, `acceptedBy`, `loiAcceptedBy`, `closedBy`, `joiningConfirmedBy`,
`joiningFormSubmittedBy`, `joiningFormReturnedBy` (an online acceptance / decline / signature shows
`{ employeeCode: null, name: 'Candidate (online)' }`; cleared
together with their time, e.g. when a changed offer goes back to draft). Calendar dates are
`Date`s at UTC midnight.

### `candidates.list`
- **HTTP:** `POST /api/rpc/candidates/list` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: View.
- **Scope:** only candidates inside the caller's Onboarding View data access. Naming who recorded the candidate or the linked vacancy is the actor id already stored on that authorized row, not a separate workforce list.
- **Input (optional):** `{ status?: CandidateStatus, companyId?: number }`
- **Returns:** `[candidate]`, newest first. Each row includes `photo: { verificationStatus } | null` (2026-12-19: the newest JPG / PNG `PHOTO` document not deleted or rejected; null once joined), `seesPhoto: boolean` (the viewer may open it through `candidates.documents.photo` - an approver of the candidate's latest hiring review or Master Control) and `hiringApproval: { status, heldReason, stage } | null` from its latest review; `stage` is zero-based (Reporting Manager → HOD → HR Head → CEO), null when no step remains. No reviewer identities, decision notes or compensation are added by this summary. Each row also includes `createdBy: { employeeCode, name } | null` (who recorded the candidate details) and, on `approvedPosition`, `createdAt` and `createdBy` in the same shape (who recorded that vacancy). A historical candidate has `approvedPosition` null. The recorder is the employee id already stored on the authorized row, named with `lookupPeople` (System for a script). Raw actor ids are not returned.
- **What it does:** lists candidates, optionally only one status (e.g. `ACCEPTED` = joining soon) or one company.
- **Errors:** `400` invalid input.


### `candidates.export`
- **Report presentation (2026-11-30):** filter notes now use readable statuses, dates, scope and selected placement names/codes instead of serialized request JSON. Existing access, row scope, columns and limits are retained.
- **HTTP:** `POST /api/rpc/candidates/export` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: View.
- **Scope:** only candidates inside the caller's Onboarding View data access. Naming who recorded the candidate or the linked vacancy is the actor id already stored on that authorized row, not a separate workforce list.
- **Input (optional):** `{ status?, companyId?, statuses?, ids? }` (`status`/`companyId` as `list`). `ids` is at most 10,000 positive candidate IDs, intersected with the authorized rows and other filters; an empty list exports no candidates.
- **Returns:** a file `offers-and-candidates-YYYY-MM-DD.xlsx` - one row per candidate: number, name, who recorded the candidate details, who recorded the vacancy, mobile, company,
  designation, department, joining type, status, Letter of Intent number and its status (Accepted / Yet to accept / Not
  accepted / Replaced by the offer), offer number, sent, accepted, valid until, joining date, fixed CTC and currency,
  joined as, close reason. Also includes the latest internal approval status and current approval step.
- **What it does:** the "Offers & candidates" report (2026-11-16, inspired by the old HRMS's R21).
- **Errors:** `400` · `403`.
- **Review format (2026-11-24):** shared Excel review-report formatting and separate Review notes sheet described above; existing data columns and authorization retained.

- **Lifecycle groups (2026-11-24):** optional `statuses` array, up to 20 valid CandidateStatus values, narrows the authorized rows after existing status/company filters. Omitted = every status; empty = none. Onboarding sends the current lifecycle group and the IDs matching its approval filter/search, so the report matches its displayed table.

### `candidates.get`
- **HTTP:** `POST /api/rpc/candidates/get` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found"); a possible duplicate outside the caller's Employee · Directory & job View data access shows as code + name only (`status` null - A5). Naming who recorded the candidate or the linked vacancy is the actor id already stored on that authorized row, not a separate workforce list.
- **Input:** `{ id: number }`
- **Returns:** the candidate, with `photo: { verificationStatus } | null` and `seesPhoto` (2026-12-19, as in `list`), `createdBy` (who recorded the candidate details) and `possibleDuplicates: [{ employeeCode, name, status, matchedOn: ('mobile' | 'e-mail')[] }]`. `approvedPosition`, when linked, also includes `createdAt` and `createdBy` (who recorded the vacancy). The recorder is the actor id already stored on that authorized row.
  - employees with the same mobile (its last 10 digits) or e-mail (personal or work) as the candidate, at most 5 (a
  rehire, or an offer made twice - 2026-11-16, inspired by the old HRMS); empty once joined.
- **What it does:** looks up one candidate. The duplicates are only shown to HR - they never stop anything.
- **Errors:** `400` invalid input · `404 NOT_FOUND` "No candidate found with id X".

### `candidates.duplicates`
- **HTTP:** `POST /api/rpc/candidates/duplicates` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** searches every employee of the group by mobile / e-mail, as `candidates.get` does for a saved candidate (a duplicate anywhere matters); one outside the caller's Employee · Directory & job View data access shows as code + name only (`status` null - A5).
- **Input:** `{ mobile?: string (a mobile number), personalEmail?: string (an e-mail) }` - at least one.
- **Returns:** `[{ employeeCode, name, status, matchedOn: ('mobile' | 'e-mail')[] }]`, at most 5 - the same list as `candidates.get`'s `possibleDuplicates`.
- **What it does:** the new-candidate form checks the typed mobile and e-mail before the candidate is saved (2026-12-19), so HR sees a rehire or an offer made twice at once. Shown only - it never stops anything.
- **Errors:** `400` invalid input or neither given.

## Approved positions (2026-12-08)

On screen these are "Approved vacancies" (renamed 2026-12-11, page `/manage/approved-vacancies`); the API, code and table names keep "approved position", and the error messages say "approved vacancy".
- **2026-12-12:** also returns `trainingMonths`, `noticeMonthsTraining` and `stagePays` [{ stage, annualCtc, performancePayAnnual, lines[] {monthlyAmount, salaryComponent {id, name, kind}} }] (employment stages).

### `candidates.approvedPositions.list`
- **HTTP:** `POST /api/rpc/candidates/approvedPositions/list` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View at each vacancy's legal company/plant/department, applied inside the repository; counts use the same scoped records. Naming who recorded the vacancy is the actor id already stored on that authorized row, not a separate workforce list.
- **Input:** Optional `{includeClosed?: boolean}` (default false).
- **Returns:** Approved positions with identity/reference/date, legal and working master IDs/names, manager/HOD basic identity, separate grade, annual fixed CTC range/currency, openings, closedAt, createdAt/updatedAt, `createdBy: { employeeCode, name } | null` (who recorded the vacancy; System for a script), filled/reserved/available and editable flags. Candidate IDs and details are not returned. The raw `createdById` is not returned.
- **What it does:** Lists manually recorded approved vacancies. LOI-issued open candidates reserve headcount; joined candidates fill it; closed outcomes release it. Draft pipeline candidates do not reserve an opening.
- **Errors:** 401/403 for login/access; 400 invalid input.

### `candidates.approvedPositions.get`
- **HTTP:** `POST /api/rpc/candidates/approvedPositions/get` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View at the approved position's legal placement; outside View returns 404. Naming who recorded the vacancy is the actor id already stored on that authorized row, not a separate workforce list.
- **Input:** `{id: positive integer}`.
- **Returns:** The same single-position projection as list.
- **What it does:** Opens approved terms for candidate creation or recruiter review.
- **Errors:** 401/403 access; 404 missing/outside scope.

### `candidates.approvedPositions.create`
- **HTTP:** `POST /api/rpc/candidates/approvedPositions/create` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit at the legal company/plant/department. Group masters are choices, never a grant to employee profiles or salary.
- **Input:** `title` trimmed 1–100 chars; `approvalReference` trimmed 1–150; `approvedOn` Date, not future; required positive IDs `companyId`, `plantId`, `departmentId`, `managerId`, `hodId`; optional nullable positive IDs `costCenterId`, `oumisPostId`, `workLocationId`, `positionId`, `gradeId`; `annualCtcMin`/`annualCtcMax` positive whole amounts up to 2,000,000,000, maximum at least minimum; `currency` three letters, uppercase, default INR; `openings` integer 1–1000, default 1. Optional `draftRevision` (uuid): the caller's current VACANCY intake draft, cleared in the same save.
- **Returns:** Saved single-position projection.
- **What it does:** Records an already-approved vacancy; no requisition/ATS approval flow. Validates active HRMS masters, legal placement, cost centre/OUMIS matching, an active reporting manager with a login anywhere in the group (the user, 2026-12-17 - replaces "at the legal site") and an HOD approver who currently holds an HOD appointment with a login in any company (the user, 2026-12-17 - replaces "must be the working post's HOD"). No designation list (removed 2026-12-11 - the candidate's designation is chosen on the offer); pay limits are explicit annual fixed CTC and exclude performance pay. Actor fields are set from the logged-in employee and writes audited.
- **Errors:** 400 invalid placement/master/reviewer/date/pay bounds; 403 outside Edit; 409 stale master references, or `draftRevision` is not the current VACANCY draft (the vacancy is not saved and the draft stays).

### `candidates.approvedPositions.update`
- **HTTP:** `POST /api/rpc/candidates/approvedPositions/update` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding View/Edit at existing legal placement, plus Edit at new placement; same master rules as create.
- **Input:** Full position fields (not `draftRevision`) plus required `id` and `expectedUpdatedAt: Date`.
- **Returns:** Updated single-position projection.
- **What it does:** Corrects approval terms. A vacancy a candidate uses is changed only by an active Super Admin or verified Master Control (the user, 2026-12-18 - replaces "used terms are immutable"); its reporting manager and HOD stay (`409`). Each of its candidates' hiring reviews (waiting or approved) records the change (`RecruitmentChange`, "Approved vacancy changed: ..." - the CTC range only "raised" / "lowered") and keeps its place; the approvers of a waiting review who already approved are e-mailed. A candidate that no longer fits is flagged on `candidates.recruitment.view` (`vacancyMismatch`), never blocked by the edit. Serialized optimistic version check prevents lost updates.
- **Errors:** 404 missing/outside View; 403 no Edit; 409 stale version, a used vacancy edited by someone else, or its manager / HOD changed; 400 create validation rules.

### `candidates.approvedPositions.close`
- **HTTP:** `POST /api/rpc/candidates/approvedPositions/close` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit at existing legal placement; outside View 404, View-only 403.
- **Input:** `{id: positive integer, closed: boolean, expectedUpdatedAt: Date}`.
- **Returns:** Updated single-position projection.
- **What it does:** Closes/reopens without deleting history. Issued-letter candidates must complete or withdraw before closure; closing stops new candidates and review submissions. Contact/date-only candidate edits remain possible. Closure timestamp and actor are written/cleared together.
- **Errors:** 404 missing/outside View; 403 no Edit; 409 stale version or reserved openings.

### `candidates.approvedPositions.people`
- **HTTP:** `POST /api/rpc/candidates/approvedPositions/people` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** Onboarding: Edit.
- **Scope:** Edit must cover the selected legal company/plant/department. The manager search returns name and code of any active employee with a login in the group (the user, 2026-12-17). The HOD search returns name and code of any employee with a current HOD appointment and a login, in any company (the user, 2026-12-17). A search needs at least two letters or digits in total. The search treats punctuation literally and puts the exact employee code first (case-insensitive) before limiting results to 40. `hod` is the one currently appointed to the selected legal or compatible working post, used as the form default. No profile or salary access.
- **Input:** Required positive `companyId`, `plantId`, `departmentId`; optional positive `costCenterId`, `oumisPostId`; `search` and `hodSearch` trimmed max 100 (`search` default empty, `hodSearch` optional).
- **Returns:** `people` and `hods` (each up to 40 `{id, employeeCode, name}`), nullable current `hod`, and active group-master `workingPosts` matching cost-centre company/plant (or legal company).
- **What it does:** Finds eligible manager and HOD approver choices and resolves the post's current HOD as the default; does not infer authority from role/title. Invalid working post is refused.
- **Errors:** 404 outside legal Edit; 400 incompatible working post or invalid master/input; 401/403 access.

### `candidates.approvedPositions.replacement`
- **HTTP:** `POST /api/rpc/candidates/approvedPositions/replacement` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** Onboarding: Edit.
- **Scope:** Edit on vacancy and replacement employee legal placement, same legal company. Salary figures additionally require Salary View over the employee's placement. Missing/outside-scope employees return the same 404.
- **Input:** `{positionId: positive integer, employeeCode: trimmed string 1–30}` (exact code, case insensitive).
- **Returns:** Minimal employee identity/company/department/designation/grade/status/leaving date/placement and salaryAsOf date, plus nullable salary effective on past leaving date or today: asOf/effectiveFrom, annual fixed CTC, performance pay, currency and monthly component name/amount. No contacts, bank or identity documents.
- **What it does:** Validates the replacement ID without candidate profile access. Missing salary stays null. This preview never grants the case-specific approver exception; that projection comes only from the authorized current review.
- **Errors:** 404 vacancy/employee missing or outside scope/company; 403 vacancy View-only; 400 invalid input.

## Intake drafts

Private encrypted progress. Each login can save one new-candidate draft, one new-vacancy draft and one Complete joining draft per accepted candidate. Saving these forms does not create a candidate, vacancy or employee or send a letter. Successful submission clears the resumed draft in the same transaction.

### `candidates.intakeDrafts.get`
- **HTTP:** `POST /api/rpc/candidates/intakeDrafts/get` · **Code:** `backend/src/modules/candidates/intake-drafts/`
- **Access:** Onboarding: Edit.
- **Scope:** the caller's own draft. Candidate and vacancy intake check the vacancy's legal placement or the legal placement fields already entered against the caller's active Onboarding Edit scope. A joining draft checks the accepted candidate's current placement, with `404` outside View and `403` for View only.
- **Input:** `{ kind: 'CANDIDATE' | 'VACANCY' }` or `{ kind: 'JOINING', candidateId: positive integer }`.
- **Returns:** `null` when no draft is saved for the key, otherwise `{ revision: uuid, updatedAt: Date, details }`. The stored ciphertext is never returned.
- **What it does:** loads the form, including the last section and any saved salary entries.
- **Errors:** `400` invalid input · `403` outside Edit · `404` candidate outside View or candidate/vacancy unavailable · `409` candidate is no longer accepted.

### `candidates.intakeDrafts.save`
- **HTTP:** `POST /api/rpc/candidates/intakeDrafts/save` · **Code:** `backend/src/modules/candidates/intake-drafts/`
- **Access:** Onboarding: Edit.
- **Scope:** the caller's own draft. Both the draft already stored and the draft being saved must pass the placement rule for get.
- **Input:** the key from get plus `expected: uuid | null` and `details`. Use the last read revision or `null` when no draft exists. Details contain `values: Record<string, string>` whose keys are at most 80 characters and values at most 4,000, `section` in lowercase letters up to 20 characters, and optional `pay` with component amounts as text for any of `FIRST`, `PROBATION` or `CONFIRMED`. The whole details JSON is at most 32,000 characters.
- **Returns:** `{ revision: uuid, updatedAt: Date }` for the saved version.
- **What it does:** saves partial progress. A stale revision is refused and nothing is written.
- **Errors:** as get, plus `409` for a stale revision.

### `candidates.intakeDrafts.discard`
- **HTTP:** `POST /api/rpc/candidates/intakeDrafts/discard` · **Code:** `backend/src/modules/candidates/intake-drafts/`
- **Access:** Onboarding: Edit.
- **Scope:** the caller's own draft, with the same placement rule as get.
- **Input:** the key from get plus the `expected: uuid` revision being discarded.
- **Returns:** `{ discarded: true }`.
- **What it does:** deletes the specified revision. A mismatch deletes nothing.
- **Errors:** as get, plus `409` for a stale or missing revision.

### `candidates.ats.masters`
- **HTTP:** `POST /api/rpc/candidates/ats/masters` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** ATS bearer credential and pinned active ordinary account with Onboarding Edit.
- **Scope:** Legal placements of the active requester and active direct reports within Onboarding Edit scope. Returns current working-post HOD work email to the ATS server for routing. Active group hiring catalogs contain no personnel.
- **Input:** Optional requesterEmail supplied by the ATS server. Omit for catalogs only.
- **Returns:** Active locations, positions, grades, designations, placement choices, issue and observation time.
- **Errors:** Invalid credentials or role. Ambiguous identity, unavailable post or HOD returns empty placements.

### `candidates.ats.vacancy`
- **HTTP:** `POST /api/rpc/candidates/ats/vacancy` · **Code:** `backend/src/modules/candidates/approved-positions/`
- **Access:** ATS bearer credential and pinned active ordinary account with Onboarding Edit.
- **Scope:** Onboarding Edit at the sanctioned legal placement and any matched vacancy. Historical reference checks only detect collisions.
- **Input:** Approved position fields with an ATS-prefixed UUID in approvalReference and an Indian calendar date (YYYY-MM-DD) in approvedOn.
- **Returns:** approvalReference and approvedPositionId. Exact retry returns the same ID without editing HRMS terms.
- **Errors:** Invalid credentials, scope, inactive choices, ambiguous, closed, renamed or conflicting vacancy.

### `candidates.ats.draft`
- **HTTP:** `POST /api/rpc/candidates/ats/draft` · **Code:** `backend/src/modules/candidates/`
- **Access:** ATS bridge bearer secret plus the configured active HRMS integration account and its single Onboarding Edit role.
- **Scope:** Onboarding Edit at the candidate's legal company, plant and department and the linked approved vacancy. Existing receipts are readable for replay only within that Edit scope.
- **Input:** `selectionId` UUID, `approvalReference` string up to 150 characters, and `terms` using the same candidate identity, placement, fixed pay, employment and replacement fields as `candidates.create`. Dates in the packet are YYYY-MM-DD. Optional fields are middle and last name, e-mail, grade, currency, replacement code, contract end date and training months. Position, work location, approved vacancy and proposed joining date are required.
- **Returns:** ATS selection UUID, HRMS candidate ID and registered approved position ID.
- **What it does:** Creates an ordinary HRMS candidate DRAFT with an atomic selection receipt. An identical retry returns the same candidate, and no hiring review, letter, signature or joining action starts from this API.
- **Errors:** Disabled integration, invalid credential or scoped role, invalid candidate terms, vacancy-reference mismatch or conflicting receipt reuse.

### `candidates.ats.progress`
- **HTTP:** `POST /api/rpc/candidates/ats/progress` · **Code:** `backend/src/modules/candidates/`
- **Access:** ATS bridge bearer secret plus the configured active HRMS integration account and its single Onboarding View role.
- **Scope:** Only the exact ATS-created candidate in that role's legal placement and its scoped approved vacancy. No arbitrary candidate ID lookup.
- **Input:** `selectionId` UUID.
- **Returns:** Selection, candidate and approved position IDs, current hiring or joining stage, linked employee ID for Joined, observation time, and HRMS opening, reservation, filled and closure facts. No salary, documents, access links or personal contact fields.
- **What it does:** Projects current workflow state without modifying a candidate or a vacancy.
- **Errors:** Disabled integration, invalid credential or scoped role, or no matching receipt within scope.

### `candidates.create`
- **HTTP:** `POST /api/rpc/candidates/create` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** the offer's company / plant / department inside the caller's Onboarding **Edit** data access (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `draftRevision` | uuid | no | the caller's current CANDIDATE intake draft; cleared in the same save. A mismatch refuses the offer and leaves the draft |
  | `approvedPositionId` | positive integer | yes | open approved vacancy within Onboarding Edit; legal placement, specified grade/location and annual fixed CTC/currency must match |
  | `hiringReason` | `NEW_POSITION` / `REPLACEMENT` | yes | replacement requires `replacementEmployeeCode` |
  | `replacementEmployeeCode` | string | for replacement | exact HRMS employee ID, trimmed 1–30, same legal company and within Onboarding Edit; forbidden for new position |
  | `firstName` | string | yes | 1-100 chars, trimmed |
  | `middleName`, `lastName` | string | no | 1-100 chars, trimmed |
  | `mobile` | string | yes | 6-20 chars |
  | `personalEmail` | string | no | valid email; trimmed and lower-cased |
  | `companyId` | number | yes | an existing company |
  | `plantId` | number | yes | an **active plant of the company** (2026-11-18); copied to the employee on the joining day |
  | `workLocationId` | number | **yes** (2026-12-18) | an **active work location** (group-wide - any company can use any work location); equal to the approved vacancy's when it names one |
  | `positionId` | number | **yes** (2026-12-18) | an **active position** from the Position master (`organization.positions.*`); equal to the approved vacancy's when it names one. Printed on the LOI / offer (`position` field) and copied to the employee on joining |
  | `departmentId` | number | yes | active department matching the approved position |
  | `gradeId` | number | no | existing grade |
  | `designationId` | number | yes | an existing designation |
  | `joiningType` | `REGULAR` / `CONSULTANT_INTERN` / `OVERSEAS` | yes | |
  | `employmentType` | `PERMANENT` / `CONTRACT` / `TRAINEE` (also interns) / `CONSULTANT` / `APPRENTICE` | yes | must fit the joining type: `REGULAR` - permanent, contract; `CONSULTANT_INTERN` - consultant, trainee, apprentice; `OVERSEAS` - permanent, contract, consultant, trainee |
  | `workforceCategory` | `WHITE_COLLAR` / `BLUE_COLLAR` | yes | |
  | `annualCtc` | number | yes | the FIXED CTC: whole currency units per year, > 0 |
  | `performancePayAnnual` | number | no | performance pay per year, on top of the fixed CTC (Total CTC on the letter) |
  | `ctcCurrency` | string | no | 3-letter code, default `INR` |
  | `proposedJoiningDate` | Date | yes | |
  | `contractEndDate` | Date | contract / trainee / apprentice: yes; permanent: must be empty | after `proposedJoiningDate` |
  | `offerValidUntil` | Date | no (needed to send) | on or before `proposedJoiningDate` |
  | `salutation` | `MR` / `MS` / `MRS` / `DR` | no (the letter needs it) | |
  | `address` | string | no (the letter needs it) | 1-300 chars - printed under the name |
  | `probationMonths` | number | no (the letter needs it) | 0-24 |
  | `noticeMonthsProbation`, `noticeMonthsConfirmed` | string \| number | no (the letter needs them) | notice during probation / after confirmation, in months or days (2026-12-22): `"1M"` / `"30D"` (case and spaces ignored), a number alone is months; at most 24M or 730D. Saved and returned as `"1M"` / `"30D"`; the letter prints "one month" / "30 days" |
  | `salaryLines` | `[{ salaryComponentId, monthlyAmount }]` | no (the letter needs it) | active salary components (earnings / employer contributions - never a `DEDUCTION`), each once; per month, up to 2 decimals (paise - 2026-11-24); **the monthly total must equal `annualCtc` / 12 to the paisa** (5,84,000 -> 48,666.67) |
  | `salaryStructureId` | number \| null | no | the salary structure the form worked the breakup out by - recorded only when `salaryLines` are exactly what it gives for the CTC, else null (a record only, never an offer term: no letter, review or approval change - 2026-12-19) |
  | `extraRequiredDocuments` | DocumentType[] | no | documents this offer needs on top of the pack's compulsory ones (2026-11-20) - only types from `documents.requirements` `requestable`; duplicates dropped. The candidate uploads them before signing and HR verifies them before joining (`joining.checklist`). Not printed on the letter |
  | `joiningFormOnAcceptance` | boolean | no | default `false` (2026-11-20): `true` = the joining form opens when the candidate accepts and its link is e-mailed with the acceptance; `false` = HR opens it later with `offerLetters.newLink` ("Send link"). Not printed on the letter |

  "The letter needs it" = the seeded offer letter prints it, so sending fails without it (the template decides).
- **Returns:** the new candidate, status `DRAFT`. Candidates now also carry `joiningFormOnAcceptance`, `joiningFormOpenedAt`
  and (in the detail) `joiningFormOpenedBy` (`{ employeeCode, name }`, or "Candidate (online)" when the online acceptance
  opened it).
- **What it does:** records a new offer as a draft, with its salary breakup.
- **Errors:** `400` invalid input, a date / location rule above, a plant / department rule above, an employment type that
  does not fit the joining type, a missing (or, for permanent, an unwanted) contract end date, or a breakup that does not
  add up to the CTC · `409 CONFLICT` unknown company or master id, or `draftRevision` is not the current CANDIDATE intake draft (the offer is not saved and the draft stays).
- **Employment stages (approved by the user 2026-12-12):** input also `trainingMonths` (int 1-36 - a `TRAINEE` offer only, and
  required for one; it replaces the contract end date, which a trainee offer no longer has), `noticeMonthsTraining` ("1M" / "30D"
  as the other notices - 2026-12-22; a trainee offer only) and `stagePays` ([{ stage: PROBATION | CONFIRMED, annualCtc, performancePayAnnual?, salaryLines? }], each
  stage once; PROBATION only on a trainee offer; the whole list replaces). The offer's own salary is the first stage's (training
  for a trainee, else probation); each stage's fixed CTC is at least the one before (`400`). The approved vacancy's CTC range is
  checked against the pay the offer finally reaches (the confirmed pay, else the last stage given). Stage pay is an offer term:
  it moves a sent offer back to Draft and changes the hiring review's terms.

### `candidates.update`
- **HTTP:** `POST /api/rpc/candidates/update` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`); a move (company / plant / department) also needs Edit where it goes (`403`).
- **Input:** `id` and the original `expectedUpdatedAt` (date, required) plus any field of `create` (same rules). Only the fields sent are changed; `null`
  clears an optional one (`salutation`, `middleName`, `lastName`, `personalEmail`, `address`,
  `departmentId`, `gradeId`, `contractEndDate`, `offerValidUntil`, `performancePayAnnual`, `probationMonths`,
  `noticeMonths...`). `salaryLines` replaces the whole breakup (`[]` removes it); `salaryStructureId` (2026-12-19) is checked
  again whenever the lines, the CTC or it change - kept only while the lines are exactly what it gives (left out: the
  recorded one is checked); it is never an offer term. The breakup must still add up to the
  (new) CTC.
- **Returns:** the updated candidate, approved position link and nullable hiring reason/replacement identity.
- **A change keeps the hiring review in its place (the user, 2026-12-18 - replaces "a change supersedes the review"):** a change by someone in the chain after the steps above them approved opens those steps again (from the one above them); anyone else's change leaves the review at its step. A new round of the request starts (its steps copied, earlier approvals kept in the history), the change is recorded (`RecruitmentChange`) and those who already approved are e-mailed what changed - a salary only "higher" / "lower". After the CEO's approval only Master Control changes the offer (`403`), except the "Dates, probation and notice" section - `proposedJoiningDate`, `offerValidUntil`, `contractEndDate`, `trainingMonths`, `noticeMonthsTraining`, `probationMonths`, `noticeMonthsProbation`, `noticeMonthsConfirmed` (the user, 2026-12-22; it was the joining date alone) - filling a missing department and the documents asked for; the approval stays, the change is recorded on the review and nobody is e-mailed. An accepted offer still changes only the joining date and the documents asked for. **An edit may not break the review's LOI (the user, 2026-12-22):** while the review is pending or approved with an LOI template and no formal offer was sent or accepted, an edit after which that LOI can no longer be written ("The letter needs: ...") is refused with `400` "This change cannot be saved - the hiring review's Letter of Intent could not be made with it. ..." and nothing is saved; an LOI that already failed before the edit does not stop it, and a review without an LOI template (sent before 2026-12-13) is not checked. A review sent back or one whose vacancy or legal placement changes during review requires route confirmation and resubmission. The write rechecks the CEO lock inside the audited transaction. A stale edit returns `409`. Master Control may revise an open accepted offer. A material change to issued terms requires fresh candidate acceptance of the revised letter before joining.
- **Work location and position (2026-12-18):** `workLocationId` and `positionId` take a number, never `null` - once given
  they are only changed; a candidate from before may still have none. A changed vacancy term (these two included) checks
  that both are given and match the vacancy (`400`).
- **Approved position rules (2026-12-08):** changed vacancy terms are revalidated against the linked approval; issued letters cannot switch to another vacancy. Contact/date-only edits preserve existing history without re-resolving the replacement employee. Historical unlinked rows remain nullable until explicitly linked for a new review. New position clears replacement identity; replacements require an exact scoped HRMS code.
- **What it does** (depends on the status):
  - `DRAFT`: anything can change.
  - `OFFERED`: person details (salutation, names, mobile, email, address), `joiningFormOnAcceptance` and
    `extraRequiredDocuments` (not on the letter) change freely; sending **any other offer term**
    (a different breakup counts) moves it back to `DRAFT` (`offerSentAt` cleared) - the revised offer must be sent
    again as a new revision of the letter; the candidate's old link then shows "replaced". This is how a negotiation
    is recorded.
  - `ACCEPTED`: only the person details, `extraRequiredDocuments` (until joining, 2026-11-20) and `proposedJoiningDate` (not in the past) can change - and a missing
    `departmentId` can be filled in (joining needs one, 2026-11-19; one already set stays). A new joining
    date clears `joiningConfirmedAt`.
  - closed: nothing can change.
  - Until accepted, the joining / employment type pair and the contract end date follow the `create` rules (checked on
    the resulting offer).
  - A permanent offer has no contract end date: one left on it from before that rule is dropped when the offer is
    saved (any status that can change - 2026-11-15), and is never compared with the joining date.
  - Company, plant and department are checked as they will be (2026-11-18): a new company needs a plant of its own, a
    new plant keeps the department only if it runs there.
- **Errors:** `400` invalid input, a date / location rule, a plant / department rule, or the type / end-date rules · `404 NOT_FOUND` unknown id · `409 CONFLICT` the
  candidate is closed or JOINED, a term of an accepted offer was sent, or an unknown company / master id. Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)
- **Employment stages (approved by the user 2026-12-12):** input also `trainingMonths` (int 1-36 - a `TRAINEE` offer only, and
  required for one; it replaces the contract end date, which a trainee offer no longer has), `noticeMonthsTraining` ("1M" / "30D"
  as the other notices - 2026-12-22; a trainee offer only) and `stagePays` ([{ stage: PROBATION | CONFIRMED, annualCtc, performancePayAnnual?, salaryLines? }], each
  stage once; PROBATION only on a trainee offer; the whole list replaces). The offer's own salary is the first stage's (training
  for a trainee, else probation); each stage's fixed CTC is at least the one before (`400`). The approved vacancy's CTC range is
  checked against the pay the offer finally reaches (the confirmed pay, else the last stage given). Stage pay is an offer term:
  it moves a sent offer back to Draft and changes the hiring review's terms.
  An offer no longer a trainee's drops its training months, training notice and probation pay when saved.

### `candidates.recruitment.view`
- **HTTP:** `POST /api/rpc/candidates/recruitment/view` · **Code:** `backend/src/modules/candidates/recruitment-approvals/recruitment-approvals.router.ts`
- **Access:** Onboarding: View.
- **Scope:** Candidate placement within Onboarding View.
- **Input:** `{id: positive integer}`
- **Returns:** Shared approval state, requestId, revision history, candidateStatus/offerNumber, heldReason, ready/changed/canSubmit flags, candidateUpdatedAt and online LOI confirmation; no letter secrets. `route` (2026-12-12): `{source: COMPANY | SHARED | NONE, isActive, usable, roles: [two final role names], approvers: [{employeeCode, name} | null for each role step - the person the chain names, null = any holder], companyName}` - the Hiring / LOI chain a new review would follow (the candidate's company's own, else the shared one); the current row adds `roles` and `approvers` as copied onto the sent review. `proposed` (2026-12-12): `{manager, hod}` as `{id, name, code} | null` - the approved vacancy's reporting manager while still eligible and the saved vacancy HOD while still eligible, before any candidate-specific selection (names and codes only, the same people `candidates.recruitment.people` suggests). Decision `stages` and the inbox `stageLabel` name the real role for steps 3-4. (2026-12-13) The current row also has `signed` (one boolean per step - a role step can be signed ahead with the Reporting Manager's / HOD's approval) and `signedWith` (per role step: `'Reporting Manager' | 'HOD' | 'Reporting Manager + HOD' | null` - whose approval signs it, or will while the review is pending); a decision's `stages` include the role step it signed.
- **What it does:** Read the current approval version and history; current row includes replacementComparison only when normal Salary View covers both candidate and replaced employee placements. The reviewer-specific exception belongs to inbox, not this recruiter projection.
- **2026-12-18:** `row.approvers` names the HR Head and CEO chosen when the review was sent; `row.skips` - per step the reason it was skipped (one approval a person, at the highest step: "Skipped: X is also the HOD - ...") or `null`; `row.changes` - `[{at, by: {employeeCode, name}, summary, atStepNo, reopenedFromStepNo}]`, the changes made while the review ran (or after approval), never an amount; `documentsMissing` - what keeps a review from being sent ("Attach a hiring review document - the candidate's last 3 months' payslips, an education document with its qualification written, or another document saying what it is") or `null`; `vacancyMismatch` - the fields where the offer no longer fits its approved vacancy (after a vacancy edit), `[]` when it fits. `row.steps` are the current round's (a change starts a round). `signedWith` only describes reviews sent before 2026-12-18.
- **Errors:** 401, 403 or 404 for access or missing candidate.
- **2026-12-13:** `row.loi` {templateId, name, ready} | null - the LOI the review was sent with (null: sent before).

### `candidates.recruitment.people`
- **HTTP:** `POST /api/rpc/candidates/recruitment/people` · **Code:** `backend/src/modules/candidates/recruitment-approvals/recruitment-approvals.router.ts`
- **Access:** Onboarding: Edit.
- **Scope:** Candidate placement within Onboarding Edit. The manager is the vacancy's named person while they still have an active login, any company or plant (the user, 2026-12-17). The vacancy HOD is the default while eligible. HR may choose a current HOD of any active post across companies with an active login. A role alone never qualifies.
- **Input:** `{id: positive integer, kind: manager | hod | hrHead | ceo, q?: string (max 80)}` - `hrHead` / `ceo` (2026-12-18): who may decide that role step for this candidate (its role, Edit data access covering the candidate, the chain's named holder if any); `suggested` is the only one when there is exactly one, else `null` and HR chooses.
- **Returns:** Eligible names/codes and the approved manager or appointed HOD suggestion; linked candidates offer only their fixed approved manager. The sender may be listed and chosen (2026-12-11 - a hiring manager may hire under themselves).
- **What it does:** An empty search suggests the eligible vacancy reviewer. HOD searches require two letters or digits and match literal name or code terms across companies. An exact code ranks first within 40 results. Only the fixed vacancy manager is available for the manager step.
- **Errors:** 400 invalid input; 403/404 out of access.

### `candidates.recruitment.submit`
- **HTTP:** `POST /api/rpc/candidates/recruitment/submit` · **Code:** `backend/src/modules/candidates/recruitment-approvals/recruitment-approvals.router.ts`
- **Access:** Onboarding: Edit.
- **Scope:** Candidate placement within Onboarding Edit. Requires the named eligible employees and separate scoped HR Head and CEO role holders (since 2026-12-13 anyone in the chain counts, the sender too; the Reporting Manager / HOD sign a role step with their own approval).
- **Input:** `{id, managerId, hodId, hrHeadId?, ceoId?, expected: approval id or null, expectedCandidate: ISO datetime}` with positive integer IDs. `hrHeadId` / `ceoId` (2026-12-18): the HR Head and CEO of this review - needed when the role has several eligible holders (`409` "Choose the ..."), taken by themselves when there is one; two different people.
- **Returns:** New review id and revision; existing approvals retained in history.
- **What it does:** Revalidate approved-position linkage, approved terms and fixed manager; the candidate's work location and position are compulsory and must match the vacancy's where it names them (`400`, 2026-12-18). Save the selected HOD on this review only. Check their current group-wide appointment and active login at submission and decision. For replacement, freeze old salary as of past leaving date/today and proposed salary, separate performance pay and monthly lines in the encrypted submission; matching-currency fixed difference and percent (only positive old CTC) are calculated. Return preserves the captured evidence; resubmit captures a new revision. Save encrypted terms in the shared ApprovalSubmission, link review metadata to a candidate-subject ApprovalRequest, and route via configured Hiring / LOI chain. Mandatory checks never skip, delegate, auto-decide or use fallback. Changes supersede the prior shared request; history remains retained.
- **Errors:** 400 the LOI template is not an active one of the company, or the LOI cannot be written (2026-12-22, below) · 409 incomplete route, stale version, absent email, duplicate review, an HR Head / CEO to choose or the same person on both, or the review's documents missing.
- **2026-12-18 (the user):** the review needs its documents - the last 3 months' payslips, an education document with its qualification written, or another document (`OTHER_DOCUMENT`) saying what it is: at least one (the "other document" alone since 2026-12-19, the user) (`candidates.documents.upload`). **One approval a person, at the highest step:** a person on several steps (the manager who is the HOD, an HR Head / CEO who is the manager or HOD) approves once, at their highest step; the lower steps are raised `SKIPPED`, each with why. The HR Head and CEO are named on the review (`RecruitmentApproval.hrHeadId / ceoId`) and only they decide those steps, with their role active. Replaces the 2026-12-13 "one approval signs a role step ahead" (`alsoSigns`).
- **The LOI of the review (the user, 2026-12-13):** input also `loiTemplateId` - an active Letter of Intent template of the
  candidate's company or a shared one (`400` otherwise). Kept in the round's encrypted submission snapshot; once approved
  it is the only LOI that can be sent.
- **The LOI must be writable (the user, 2026-12-22 - replaces "one without its stamp / signature may be chosen"):** before
  the review is saved the LOI is written once as a test, as it would be sent now; a field the template prints but the
  offer lacks, or a template without its header (or company logo) and stamp + signature, refuses the review with `400`
  "The Letter of Intent cannot be made - The letter needs: ..." / "... This template is not ready ...". Nothing is kept.
  The web form and the mobile app show the sender that LOI (`candidates.offerLetters.preview`) before the final "Yes, submit
  for approval".
- **Anyone in the chain may send (the user, 2026-12-13):** the HR Head / CEO steps need someone who may decide them (the
  person a role step is named to, when the chain names one) and two different people - the sender, the Reporting Manager
  and the HOD no longer stay out: the sender decides their step like anyone, and a Reporting Manager / HOD who also holds
  the role signs that step with their own approval (`decide`). The `409` when a step has nobody lists each holder and why:
  not the person the step is named to, or without Edit data access covering the placement.

### `candidates.recruitment.inbox`
- **HTTP:** `POST /api/rpc/candidates/recruitment/inbox` · **Code:** `backend/src/modules/candidates/recruitment-approvals/recruitment-approvals.router.ts`
- **Access:** Logged-in employee.
- **Scope:** Current named Reporting Manager/HOD (decided in Employee self-service only - nothing is listed while a role is active; `approvals.listToDecide` lists it there with the switch, 2026-12-09) or the active HR Head/CEO role with Write scope for the placement; every such reviewer receives the candidate's proposed pay for their current step, Salary access or not (the user, 2026-12-13). For REPLACEMENT only, assigned HOD/HR Head/CEO reviewers receive the frozen case comparison and proposed pay for their current step; a manager requires Salary View at both legal placements unless also the assigned HOD. This grants no broader employee salary/profile permission; Onboarding View over the placement gates `canViewCandidate`.
- **Input:** Optional `{ requestId?: positive integer }` (2026-12-19 - the override view, below); without it, the queue.
- **Returns:** Current authorized review queue, including `expectedStepId` for a decision and `canEditCandidate` for a scoped editor: per request the candidate, company, site, department, designation, grade, proposed start, employment type, terms (position - the candidate's, else the vacancy's on an older candidate - since 2026-12-18, work location, offer valid until, contract end, probation and notice months), `pay` (annual CTC, performance pay, currency, monthly breakup - for every reviewer since 2026-12-13, never `null`), `canViewCandidate` (show an "Open candidate" link) and prior decisions (who and which step, never reasons).
- **What it does:** List assigned open hiring requests, including approved position title/reference, hiring reason and nullable `replacementComparison` with captured/asOf/effective dates, old identity, old/new annual fixed CTC/performance/monthly lines and nullable same-currency difference/percentage. Unassigned users never receive comparison evidence.
- **Errors:** 401/403 for login/access.
- **2026-12-12:** `pay` also has `stages` [{ stage, annual, performance, lines }] and `terms` also `trainingMonths`, `noticeTraining` (employment stages); the replacement salary comparison is against the pay the offer finally reaches (the confirmed pay when given).
- **2026-12-13:** each row also `loi` {templateId, name, ready} | null - the LOI the review was sent with.
- **2026-12-18:** `stageLabel` names the lower steps skipped for this approver - "HOD (also Reporting Manager)", "CEO (also Reporting Manager)". A named HR Head / CEO is listed only once the review reaches them.
- **2026-12-19 - the override view:** optional input `{ requestId?: positive integer }`. With it: that one PENDING hiring
  review, in the same row shape (`expectedStepId` = its open step, or the step a held review is stuck at), read-only, for
  an active Super Admin or verified Master Control about to override it (the user: they see what they approve, "all
  details and in a proper screen") - its terms, proposed pay, LOI and documents and the replacement salary comparison,
  whatever their data access or Salary access, like every reviewer of the review; plus `record` { decisions (each with
  actor, steps, action, reason, override), changes (made while it ran), heldReason, vacancyMismatch, submittedAt }.
  Anyone else, or a review not pending, `404 NOT_FOUND`. Scope: the override authority of `approvals.listAllPending` -
  not limited by data access.

### `candidates.recruitment.decide`
- **HTTP:** `POST /api/rpc/candidates/recruitment/decide` · **Code:** `backend/src/modules/candidates/recruitment-approvals/recruitment-approvals.router.ts`
- **Access:** Assigned approval reviewer.
- **Scope:** Matches current named manager/HOD or scoped active role - the sender too (named steps 2026-12-11, role steps 2026-12-13); HR Head and CEO two different people.
- **Input:** `{id: positive integer, stage: 0..3, expectedStepId: positive integer, action: APPROVE | RETURN | REJECT, reason?: string (max 1000)}`. Reason required for return/reject.
- **Returns:** New approval status.
- **What it does:** Approve, return or reject a request at the current step. A review sent from 2026-12-18 skips a person's lower steps when raised (see `submit`); the HR Head / CEO step is decided only by the person named on it. **The documents (2026-12-18):** the HR Head step - and so the CEO's - is approved only once the HR Head approved every document of the review (`decideDocument`; engine hook `beforeApprove`, also on `approveBatch` and `approvals.decide`). Reviews sent before 2026-12-18 keep the 2026-12-13 rule, where a Reporting Manager / HOD signed a role step with their own approval.
- **Errors:** 403 wrong reviewer; 409 stale review, missing reason, or documents not yet approved by the HR Head.

### `candidates.recruitment.approveBatch`
- **HTTP:** `POST /api/rpc/candidates/recruitment/approveBatch` · **Code:** `backend/src/modules/candidates/recruitment-approvals/recruitment-approvals.router.ts`
- **Access:** Assigned approval reviewer.
- **Scope:** Same per-item identity and placement as decide; any mismatch rolls back all items.
- **Input:** `{items: [{id: positive integer, stage: 0..3, expectedStepId: positive integer}]}`, 1–25 distinct ids.
- **Returns:** `{count}`; never sends letters.
- **What it does:** Approve selected current steps as a single transaction.
- **Errors:** 403 wrong reviewer; 409 stale or duplicate request.


### `candidates.recruitment.documents`
- **HTTP:** `POST /api/rpc/candidates/recruitment/documents` · **Code:** `backend/src/modules/candidates/recruitment-approvals/`
- **Access:** any logged-in employee who sees the hiring review (`approvalsService.canSeeRequest` - a named approver once the review reaches their step) - checked in the service.
- **History:** An approved review retains the document metadata decided in that round. Files moved to the employee record have `available: false`. Later onboarding attachments are excluded from the frozen list.
- **Scope:** the review's own people and the candidate's Onboarding View scope; anyone else `404`. Only the review's document types (payslips, education, other) - never an ID, bank or medical document.
- **Input:** `{ requestId: number }`
- **Returns:** `{ documents: [{id, type, label, fileName, mimeType, sizeBytes, verificationStatus, rejectionReason, reviewedAt, reviewedBy, uploadedBy, createdAt}], canDecide, hrHeadNamed, photo: { candidateId, name, status, verificationStatus | null, seesPhoto } }` - `photo` (2026-12-19): the candidate's photo state, so its approvers see and change it on the Approvals page; - `canDecide`: the viewer is the review's HR Head, with its role active, and the review has reached their step.
- **What it does:** the user, 2026-12-18 - every approver sees the documents of the review they decide.
- **Errors:** `400` invalid input · `404 NOT_FOUND` no such review or outside it.

### `candidates.recruitment.documentFile`
- **HTTP:** `POST /api/rpc/candidates/recruitment/documentFile` · **Code:** `backend/src/modules/candidates/recruitment-approvals/`
- **Access:** as `candidates.recruitment.documents`.
- **Scope:** as `candidates.recruitment.documents`; the document must be one of the review's (else `404`).
- **Input:** `{ requestId: number, documentId: number }`
- **Returns:** the file (`File` with its original name and type).
- **What it does:** opens one of the review's documents.
- **Errors:** `400` invalid input · `404 NOT_FOUND`.

### `candidates.recruitment.decideDocument`
- **HTTP:** `POST /api/rpc/candidates/recruitment/decideDocument` · **Code:** `backend/src/modules/candidates/recruitment-approvals/`
- **Access:** the review's HR Head (`RecruitmentApproval.hrHeadId`), with the HR Head step's role active, once the review has reached that step and while it waits.
- **Scope:** the review's own documents only; anyone else `403` (or `404` when they cannot see the review).
- **Input:** `{ requestId: number, documentId: number, approve: boolean, reason?: string (1-500, required to reject) }`
- **Returns:** the document with its new status, `reviewedAt` and `reviewedBy`.
- **What it does:** the user, 2026-12-18 - the HR Head approves every document before their step and the CEO's. Recorded as the document's verification (it also counts for joining). A rejection e-mails HR who sent the review to replace it; the review waits at its step.
- **Errors:** `400` invalid input or no reason to reject · `403 FORBIDDEN` not the review's HR Head, role not active, or not their step yet · `404 NOT_FOUND`.

### `candidates.recruitment.loiPreview`
- **HTTP:** `POST /api/rpc/candidates/recruitment/loiPreview` · **Code:** `backend/src/modules/candidates/recruitment-approvals/`
- **Access:** any logged-in employee who sees the hiring review (`approvalsService.canSeeRequest`: the requester, the
  reviewers of its steps, those who may decide its open step, or Onboarding View covering the candidate) - checked in the service.
- **Scope:** the review's own people and the candidate's Onboarding View scope; anyone else `404`.
- **Input:** `{ requestId: number }` - the review's approval request.
- **Returns:** a PDF file - the LOI as it would be sent now, from the template the review was sent with (the number reads
  "(given when sent)" until it is given).
- **What it does:** the user, 2026-12-13 - every reviewer opens the LOI they are approving, Annexure-I (the pay) included
  (the user's decision: all reviewers, not only those who see salaries).
- **Errors:** `400` invalid input or the letter needs a missing field · `404 NOT_FOUND` no such review, outside it, or a
  review sent before LOIs were part of it.

### `candidates.send`
- **HTTP:** `POST /api/rpc/candidates/send` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`). The CC
  colleagues are not limited by data access: any employee may be copied - HR chooses whom to tell (section 8, item 9).
- **Input:** `{ id: number, templateId: number, cc?: string[] }` - the candidate and the letter template HR picked (an active offer
  letter or Letter of Intent template with its full letterhead; `candidates.offerLetters.templates` lists them). The
  template's kind decides what is sent. `cc` (the user, 2026-12-22): employee codes of colleagues to copy on the
  candidate's e-mail, at most 5 - each still employed (active or on notice) with an e-mail address on record (work, else
  personal); an unknown code is `404`, someone who cannot be copied `400` by code, before anything is written. They get
  the same e-mail (the letter and its link). Once the e-mail is delivered - on this try or on the mail worker's later
  one - they are kept on the letter (`OfferLetterCc`, the user 2026-12-23) and copied on the e-mail telling HR of the candidate's online answer (`offerResponse.accept` /
  `decline`). The web form remembers the last list per signed-in employee in the browser (localStorage).
- **Returns:** `{ candidate, link, emailedTo, emailError, cc }` - `cc` `[{ employeeCode, name }]`: who was copied (empty
  when the e-mail did not go out); the candidate (status `OFFERED`, `offerSentAt`,
  `offerNumber` - or `loiNumber` for a Letter of Intent), the candidate's link `APP_URL/offer/<token>` (**shown once** - only its SHA-256 is stored), the
  address it was e-mailed to (`null` without a personal e-mail, or when it was not sent) and a mail error message if
  sending failed or the server has no mail server set up (`SMTP_HOST` - the e-mail is then only saved in the outbox
  folder and not recorded as e-mailed). The offer is still sent - share the link or use `offerLetters.newLink`. An
  e-mail the mail server refused is tried again by the mail worker; once it is delivered the letter is recorded as
  e-mailed and its CC kept then (2026-12-23 - before, it stayed "not e-mailed").
- **Approved position rules (2026-12-08):** Serialized letter issuance rechecks available approved headcount and reserves one opening at LOI. A current candidate’s own reservation is excluded when reissuing/formalizing. Closed positions and full headcount fail with 409.
- **What it does:** requires the current version to have mandatory CEO sign-off (and candidate online LOI acceptance for the formal offer), then writes the letter from the picked template; records the
  template and its kind on the letter; gives the offer (or the Letter of Intent) its number on the first send of that
  kind; stores the PDF as revision 0, 1, 2... (`candidates.offerLetters.list` - the LOI and the offer share the revision
  numbers; the e-mail and file names count each kind on its own)
  with its SHA-256; e-mails the PDF and the link to the candidate. All in one transaction (nothing is numbered or
  stored if the letter cannot be written).
- **Errors:** `400` `offerValidUntil` not set or in the past, `proposedJoiningDate` in the past, the template is retired
  / not an offer letter or Letter of Intent / has no complete letterhead, or "The letter needs: ..." (missing offer
  fields) · `404 NOT_FOUND` candidate or template · `409 CONFLICT` a Letter of Intent not from a `DRAFT`, or after the
  LOI was accepted or a full offer was sent; an offer not from `DRAFT` / `LOI_ACCEPTED`. Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)
- **2026-12-13:** a Letter of Intent whose hiring review was approved with an LOI template goes out from that template
  only - another is `409` "This LOI was approved with another template" (send the review again to use another).
- **2026-12-18:** a Letter of Intent needs the candidate's work location and position - `409` without either (set them
  and send the hiring review again). A candidate whose LOI went out before is not held by it: the formal offer and
  joining are not checked for them.

### `candidates.accept`
- **HTTP:** `POST /api/rpc/candidates/accept` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:** `{ id: number }`
- **Returns:** the candidate, status `ACCEPTED`, `acceptedAt` / `acceptedBy` set - or, when the newest letter is a
  Letter of Intent, `LOI_ACCEPTED` with `loiAcceptedAt` / `loiAcceptedBy` (then send the full offer, or skip it -
  `candidates.offerLetters.skipOffer`, 2026-12-13).
- **What it does:** for historical offers outside the hiring approval workflow only, records paper acceptance of the newest letter. Upload the signed letter first
  (`candidates.documents.upload` with type `SIGNED_OFFER_LETTER`, uploaded after that letter was sent - a signed LOI does
  not accept the full offer). Accepting the offer starts pre-joining; with `joiningFormOnAcceptance` it also opens the
  joining form (by this HR person - no e-mail: send its link with `offerLetters.newLink`), 2026-11-20. (Online acceptance:
  `candidates.offerResponse.accept`.)
- **Errors:** `400` no signed offer letter uploaded (or only a rejected one) · `404 NOT_FOUND` · `409 CONFLICT` not
  `OFFERED`, or the offer expired (past `offerValidUntil`). Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)

### `candidates.close`
- **HTTP:** `POST /api/rpc/candidates/close` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `id` | number | yes | |
  | `outcome` | `DECLINED` / `EXPIRED` / `WITHDRAWN` / `BACKED_OUT` / `NO_SHOW` | yes | see below |
  | `reason` | string | only for `WITHDRAWN` | 1-500 chars |

  | Outcome | Meaning | Allowed when |
  |---|---|---|
  | `DECLINED` | candidate refused the offer | `OFFERED` |
  | `EXPIRED` | no answer in time | `OFFERED` and `offerValidUntil` has passed |
  | `WITHDRAWN` | company cancelled (e.g. failed BGV, unfit, fake document, position closed) | `DRAFT`, `OFFERED`, `LOI_ACCEPTED`, `ACCEPTED` |
  | `BACKED_OUT` | accepted (the LOI or the offer), then said they won't join | `LOI_ACCEPTED`, `ACCEPTED` |
  | `NO_SHOW` | did not turn up | `ACCEPTED` and the joining date has come |

- **Returns:** the candidate with the new status, `closedAt` and `closeReason`.
- **What it does:** ends the process without joining. The record is kept as history.
- **Errors:** `400` invalid input or no reason for `WITHDRAWN` · `404 NOT_FOUND` · `409 CONFLICT` outcome not
  allowed from the current status, offer not expired yet, or joining date not reached. Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)

### `candidates.offerLetters.templates`
- **HTTP:** `POST /api/rpc/candidates/offerLetters/templates` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found").
- **Input:** `{ id: number, kind?: 'OFFER_LETTER' | 'LETTER_OF_INTENT' | 'APPOINTMENT_LETTER' }` (the candidate; default the
  offer letter). `APPOINTMENT_LETTER` (the user, 2026-12-14): the appointment letters HR picks from in Complete joining;
  `suggestedId` is then a guess from the offer, by the template's name - a trainee's offer -> a trainee / intern / DET /
  ITI / GET letter, an offer whose confirmed pay is above its own -> a "Percentage" one, else a "Full" (or plain) one;
  ready ones of the joining type first; else the usual suggestion.
- **Returns:** `{ templates: [{ id, name, joiningType, ready }], suggestedId, canSendLoi }` - the active templates of that kind by name
  (`ready` = it has a header - its own or the candidate's company logo - and a stamp + signature, so it can be sent; the
  footer is optional since 2026-12-14) and the one to pre-select: a ready one suggested for the
  offer's joining type, else a ready one for any joining type, else the first ready one (`null` if none is ready).
  `canSendLoi`: a Letter of Intent can be sent now (a draft with no accepted LOI and no full offer sent).
- **What it does:** what HR picks from when sending the offer or the Letter of Intent (the send dialog).
- **Errors:** `400` invalid input · `404 NOT_FOUND`.
- **2026-12-13:** also `approvedTemplateId` - for a Letter of Intent, the template its approved hiring review was sent
  with (the only one it may be sent from) | null.

### `candidates.offerLetters.preview`
- **HTTP:** `POST /api/rpc/candidates/offerLetters/preview` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found").
- **Input:** `{ id: number, templateId: number }` (the candidate and a template, as `send`)
- **Returns:** a PDF file.
- **What it does:** writes the letter (offer or Letter of Intent - the template's kind) as `send` would now with that
  template (the number shows "(given when sent)" until the first send). Nothing is stored.
- **Errors:** as `send` (without the status rules) · `404 NOT_FOUND`.

### `candidates.offerLetters.list`
- **HTTP:** `POST /api/rpc/candidates/offerLetters/list` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found").
- **Input:** `{ id: number }` (the candidate)
- **Returns:** `[{ id, revision, kind (`OFFER_LETTER` / `LETTER_OF_INTENT`), template { id, name }, isCurrent, sha256, sentAt, sentBy, emailedAt, emailedBy, response, respondedAt,
  responseName, responseIp, responseUserAgent, declineReason, signed, signedSha256 }]`, newest first. `signed` (2026-12-23): the candidate signed it
  online - `download` gives that copy, `signedSha256` is its fingerprint (`sha256` stays the letter's as sent). `response` is `ACCEPTED` /
  `DECLINED` / null (only online answers - paper ones are on the candidate); `isCurrent` = the newest letter, the only
  one the candidate can still answer.
- **What it does:** the history of the letters sent for the offer, with the proof of an online answer (the name the
  candidate typed, time, IP, browser) next to the SHA-256 of the exact PDF.
- **Errors:** `400` invalid input · `404 NOT_FOUND`.

### `candidates.offerLetters.download`
- **HTTP:** `POST /api/rpc/candidates/offerLetters/download` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found").
- **Input:** `{ id: number, original?: boolean }` (the letter, from `list`)
- **Returns:** the PDF - the copy with the candidate's signature when they accepted it online (2026-12-23); else, or with
  `original: true`, exactly as sent.
- **Errors:** `400` invalid input · `404 NOT_FOUND`.

### `candidates.offerLetters.newLink`
- **HTTP:** `POST /api/rpc/candidates/offerLetters/newLink` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`). The CC
  colleagues are not limited by data access, as on `candidates.send` (section 8, item 9).
- **Input:** `{ id: number, cc?: string[] }` - the candidate; `cc` (the user, 2026-12-22): colleagues copied on the
  letter's e-mail, with the same rules as `candidates.send`'s `cc` (at most 5, still employed with an e-mail address;
  unknown code `404`, cannot be copied `400`, before anything changes). Only while the letter is open - with the
  candidate `ACCEPTED` (the joining-form link) a `cc` is refused `400`. Once the e-mail is delivered (a later try too - an
  e-mail of an older link delivered after a newer one changes nothing), the colleagues copied
  replace the letter's kept list (`OfferLetterCc`, the user 2026-12-23 - who is copied on the candidate's answer); no
  `cc` leaves the list as it was.
- **Returns:** `{ link, emailedTo, emailError, cc? }` (as `candidates.send`; `cc` for a letter's link, empty when the
  e-mail did not go out).
- **What it does:** gives the newest letter a new secret link - the old link stops working at once - resets its
  one-time codes and e-mails the same letter (no new revision) and the link again, with the colleagues copied. For a
  lost / forwarded e-mail or a candidate who used up their codes. The web page asks first, both links (what will happen; CC for a letter -
  2026-12-22). After acceptance (`ACCEPTED`) it is the **joining-form link** `APP_URL/joining-form/<token>`: the
  e-mail asks the candidate to fill in their joining form (no letter attached) - and it **opens the joining form** when
  it was not open yet (`joiningFormOpenedAt` / `...ById` = the HR person; an offer with `joiningFormOnAcceptance` false
  waits for this, 2026-11-20). A joining-form link also signs the candidate out of every open joining-form session (the
  old link's - 2026-11-23). Only the newest letter's link opens the joining form: an accepted Letter of Intent's link
  shows the letter only (2026-11-23).
- **Errors:** `404 NOT_FOUND` · `409 CONFLICT` the offer is not `OFFERED` / `ACCEPTED`, or has expired.

### `candidates.offerLetters.skipOffer`
- **HTTP:** `POST /api/rpc/candidates/offerLetters/skipOffer` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (`getCandidateFor(..., 'WRITE')` - outside the View data access `404`,
  View only `403`).
- **Input:** `{ id: number }` (the candidate)
- **Returns:** `{ link, emailedTo, emailError }` - the joining-form link, as `candidates.offerLetters.newLink` after acceptance.
- **What it does:** the formal offer is optional (the user, 2026-12-13). For a candidate whose Letter of Intent was accepted
  online (`LOI_ACCEPTED`) and who was never sent an offer (no offer number), HR skips the offer: with the same checks as
  sending it (the approved hiring terms still current, the LOI accepted online, a personal e-mail), the candidate becomes
  `ACCEPTED` (`acceptedAt` / `acceptedBy` = the HR person - the accepted LOI is what they agreed to; the terms lock as for an
  accepted offer), then the joining-form link is e-mailed from the LOI's link (`sendPortalLink`: it opens the joining form
  and ends any open portal session). "Skipped" is read from the record - accepted with an LOI number and no offer number;
  joining then needs the online LOI acceptance and the signed joining form, no offer.
- **Errors:** `404 NOT_FOUND` · `409 CONFLICT` not `LOI_ACCEPTED`, an offer was already sent, the hiring terms are not
  approved as they stand, the LOI not accepted online, or no personal e-mail.

### `candidates.offerResponse.view`
- **HTTP:** `POST /api/rpc/candidates/offerResponse/view` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** **public** - the secret link token is the key.
- **Scope:** not limited by data access - the candidate's own secret link.
- **Input:** `{ token: string }` (43 characters, from the link `APP_URL/offer/<token>` or the joining-form link
  `APP_URL/joining-form/<token>` - the same token)
- **Returns:** `{ state, kind, offerNumber, revision, sentAt, name, fullName, company, designation, joiningDate, validUntil,
  codeEmail, respondedAt, signed, joiningFormOpen, joiningFormNext }`. `kind`: `OFFER_LETTER` or `LETTER_OF_INTENT` (2026-11-16); `offerNumber`
  is the number on this letter (the LOI's own for a Letter of Intent) and `revision` counts the letters of its kind.
  `state`: `OPEN` (can be answered), `ACCEPTED` (answered online, or
  accepted on paper - then `respondedAt` is null; a Letter of Intent accepted on paper too) / `DECLINED` (answered online), `EXPIRED`
  (past `offerValidUntil`), `REPLACED` (a newer letter was sent, or the offer went back to draft), `CLOSED` (withdrawn
  etc.). `codeEmail` is the masked address the code goes to (`pr*****@gmail.com`), null when the offer has no
  e-mail (then it can only be answered on paper). `fullName` is what the candidate must type to accept.
  `signed`: `download` gives the letter with their signature.
  `joiningFormOpen`: accepted, not joined yet, and the joining form opened for the candidate (at acceptance or by HR's
  link) - the joining-form page then opens the form (`candidates.portal.*`). `joiningFormNext` (2026-11-20), after an
  accepted offer: `EMAILED` (the form is open - its link was e-mailed) or `FROM_HR` (HR will send the link); otherwise
  null. The offer page shows no joining-form button - only this message.
- **What it does:** what the candidate's offer page shows; the joining-form page uses it too (to tell an unanswered
  offer or a closed form from an open one).
- **Since 2026-11-23 (the review):** state `CLOSED` also when the letter was accepted but the offer was closed afterwards (withdrawn, backed out, no-show...); a joined candidate still sees ACCEPTED.
- **Errors:** `400` malformed token · `404 NOT_FOUND` "This link is not valid" (unknown or replaced by `newLink`).

### `candidates.offerResponse.download`
- **HTTP:** `POST /api/rpc/candidates/offerResponse/download` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** **public** (secret link).
- **Scope:** not limited by data access - the candidate's own secret link.
- **Input:** `{ token: string }`
- **Returns:** the PDF of the letter the link belongs to - with their signature once they accepted it online (2026-12-23) (works in every state, so the candidate keeps a copy).
- **Errors:** `400` · `404 NOT_FOUND`.

### `candidates.offerResponse.sendCode`
- **HTTP:** `POST /api/rpc/candidates/offerResponse/sendCode` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** **public** (secret link).
- **Scope:** not limited by data access - the candidate's own secret link.
- **Input:** `{ token: string }`
- **Returns:** `{ sentTo, validMinutes }` (masked address, 10).
- **What it does:** e-mails a 6-digit one-time code to the candidate's personal e-mail. A new code replaces the old
  one; at most one a minute and 5 in a row - the count starts again after 30 minutes without a code (2026-11-20; "try
  again in N minutes"), when a code is used, or with HR's new link. Only the code's SHA-256 is stored. While the
  offer is `OPEN` the code answers it; after acceptance (candidate still `ACCEPTED`) it signs the candidate in to their
  joining form (`portal.signIn`) and signs the submitted form (`portal.submit`) - a used code resets the count of 5, so
  the candidate can come back on later days.
  Answers at once: the e-mail is sent in the background, so a mail failure is only logged on the server (the
  candidate asks for a new code after a minute) - it never makes this call fail.
- **Errors:** `400` · `404 NOT_FOUND` · `409 CONFLICT` not `OPEN` and the joining form not open (declined, expired,
  replaced, closed, joined), no e-mail on the offer, asked again within a minute, or 5 codes in a row within 30 minutes.

### `candidates.offerResponse.accept`
- **HTTP:** `POST /api/rpc/candidates/offerResponse/accept` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** **public** (secret link + one-time code).
- **Scope:** not limited by data access - the candidate's own secret link.
- **Input:** `{ token: string, code: string (6 digits), name: string (1-300), signature: File }` - `signature` (2026-12-23) is a
  PNG of at most 1 MB and 1200 x 600 pixels, transparent around the ink; the page makes it from a photo or a drawing.
- **Returns:** the page view (as `view`), `state: ACCEPTED`.
- **The signature (the user, 2026-12-23):** compulsory. It is placed, with the time, in the "Candidate's signature" box beside
  the company's stamp on a **copy** of the letter (a letter sent before the box existed gets a signed page at the end);
  the letter as sent never changes. The signature, the signed copy and its SHA-256 are kept on the letter. A picture that
  cannot be read is refused (`400`) before the code is checked, so it uses no try.
- **What it does:** the candidate's electronic acceptance: the right code (10 minutes; after 5 wrong tries it stops
  working - every try is counted in the database before the check, so guesses at the same moment each count, 2026-11-23;
  the same for `decline` and `portal.signIn`) and their full name typed as on the letter (case and spaces ignored). In one transaction the letter records
  the answer and its proof (typed name, time, IP, browser) - the used code is cleared and the count of codes sent starts
  again (2026-11-20), so the codes asked for while answering do not use up the joining form's - and the candidate becomes `ACCEPTED` by System (a Letter of
  Intent: `LOI_ACCEPTED` - the e-mail then says only that we proceed with the next steps, never that an offer letter follows
  (the user, 2026-12-13), with no joining-form link). Then the
  candidate is e-mailed their record of the acceptance: the signed PDF attached, with the offer number / revision,
  time, typed name, IP, the address the code went to and the SHA-256 of the signed PDF and of the letter as sent - a copy outside our system, so a later
  change to the stored letter would show - and the next step: with `joiningFormOnAcceptance` the joining form opens now
  and the e-mail carries its link (`APP_URL/joining-form/<token>`, the same token); without it, the e-mail says HR will
  send the link (2026-11-20). The e-mail is
  started in the background (the answer does not wait for it); a failure is only logged on the server.
  HR is told too (the user, 2026-12-23, e-mail kind `CANDIDATE_ANSWERED`): the HR person who added the candidate, the one
  who sent this letter and the HR Head of the newest hiring review, with the colleagues HR copied on the letter's e-mail
  in Cc - one e-mail, each person once (HR copied too is only in the Cc; never the candidate's own address), still
  employed, work e-mail (else personal) - with the position, company, joining date, time, next step and a link to the
  candidate; never the pay. Also in the background. An acceptance on paper (`candidates.accept`) tells nobody: HR records it.
- **Errors:** `400` invalid input, code expired / not requested / wrong ("N tries left"), or the name does not match
  · `404 NOT_FOUND` · `409 CONFLICT` not `OPEN`. Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)

### `candidates.offerResponse.decline`
- **HTTP:** `POST /api/rpc/candidates/offerResponse/decline` · **Code:** `backend/src/modules/candidates/offer-letters/`
- **Access:** **public** (secret link + one-time code).
- **Scope:** not limited by data access - the candidate's own secret link.
- **Input:** `{ token: string, code: string (6 digits), reason?: string (1-500) }`
- **Returns:** the page view, `state: DECLINED`.
- **What it does:** the candidate declines online; the letter keeps the proof and the reason, and the candidate becomes
  `DECLINED` by System with `closeReason` "Declined online: <reason>". The same HR people and copied colleagues as for
  `accept` are e-mailed, with the reason (2026-12-23).
- **Errors:** as `accept` (without the name check). Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)

### `candidates.portal.signIn`
- **HTTP:** `POST /api/rpc/candidates/portal/signIn` · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** **public** - the secret link + a one-time code (`offerResponse.sendCode`).
- **Scope:** not limited by data access - the candidate's own secret link.
- **Input:** `{ token: string, code: string (6 digits) }`
- **Returns:** the portal view (as `me`).
- **What it does:** after acceptance (online or on paper) and before joining - once the joining form was opened for
  them (`joiningFormOpenedAt`: at acceptance, or by HR's link, 2026-11-20) - opens the candidate's joining form: checks
  the code (10 minutes, 5 wrong tries), clears it, and starts a **candidate session** - a random token in the httpOnly
  cookie `hrms_candidate` (SameSite=Strict, path `/api`, no expiry date), only its SHA-256 stored
  (`candidate_sessions`). The session ends after an hour without use, at `signOut`, or when the candidate is no longer
  `ACCEPTED` (joined, withdrawn, backed out).
- **Since 2026-11-23 (the review):** for a letter not OPEN (closed, replaced...) the message is "Your joining form is closed. Please contact HR."; "opens once you have accepted the offer" only while the offer is open.
- **Errors:** `400` invalid input, code expired / wrong · `404 NOT_FOUND` unknown link · `409 CONFLICT` "The joining
  form opens once you have accepted the offer" / the form is closed.

### `candidates.portal.me`
- **HTTP:** `POST /api/rpc/candidates/portal/me` · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** candidate session.
- **Scope:** not limited by data access - the candidate's own session (never an id from the request).
- **Input:** none.
- **Returns:** `{ candidate { name, fromOffer, signName, company, designation, workLocation, joiningDate, joiningType },
  loadedAt, form, changes, checks, submission, declaration, documents, documentTypes }`:
  - `candidate.fromOffer`: `{ firstName, middleName, lastName, mobile, personalEmail }` as HR typed them on the offer
    (the form starts with the name and mobile; the e-mail is shown only - the codes go to it, so only HR changes it);
    `signName`: the full name to type when signing - the form's name when it has one, else the offer's;
  - `form`: the joining form (sections as `joiningForm.save`) with saved numbers **only as their last 4 digits** -
    `identityDocuments[].numberLast4`, `bankAccount.accountNumberLast4`, `familyMembers[].aadhaarLast4` (no `number`,
    `accountNumber`, `aadhaar`);
  - `changes`: per section `{ at, byHr }` (HR people are not named); `loadedAt`: send it back with `save`;
  - `checks`: the required parts of the form `[{ key, label, ok, detail }]` (as the joining checklist);
  - `submission`: `{ submittedAt, signedName, returnedAt, returnReason }`; `declaration`: the text the candidate signs;
  - `documents`: their documents, deleted ones left out - `[{ id, type, fileName, mimeType, sizeBytes,
    verificationStatus, rejectionReason, createdAt, uploadedByYou }]`;
  - `documentTypes`: the types the candidate uploads `[{ type, label, required }]` - `PHOTO`, `AADHAAR_COPY`,
    `PAN_COPY`, `PASSPORT_COPY`, `BANK_PROOF`, `CLASS_X_MARKSHEET`, `CLASS_XII_MARKSHEET`, `GRADUATION_CERTIFICATE`,
    `POST_GRADUATION_CERTIFICATE`, `EDUCATION_CERTIFICATE` (other), `EXPERIENCE_LETTER`, `DRIVING_LICENCE_COPY`
    (`required` = needed before submitting: the joining-form pack's, plus the offer's `extraRequiredDocuments`).
- **What it does:** the candidate's joining-form page.
- **Errors:** `401 UNAUTHORIZED` "Your session has ended. Please open the link from your e-mail again."

### `candidates.portal.save`
- **HTTP:** `POST /api/rpc/candidates/portal/save` · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** candidate session.
- **Scope:** not limited by data access - the candidate's own session (never an id from the request).
- **Input:** any sections of `joiningForm.save` (without `candidateId`) + `loadedAt?: Date`. A saved number may be left
  out to **keep** it: an identity document without `number` keeps the saved one of that type, `bankAccount` without
  `accountNumber` keeps the saved one, a family member without `aadhaar` but with `aadhaarLast4` keeps the Aadhaar of the
  saved member with that name and last 4 digits. A new item without its number is refused.
- **Returns:** the portal view (as `me`).
- **What it does:** saves the sections into the same draft HR sees (`joiningForm.save` rules), recorded as
  "Candidate (online)". Not after the candidate has submitted (until HR sends it back).
- **Errors:** `400` invalid input (the field messages) or "Enter the ... number" · `401` · `409 CONFLICT` already
  submitted, "HR changed this part of the form after you opened it" (a sent section HR changed after `loadedAt`), or
  "This Aadhaar number is already registered with us..." (the candidate is not told whose it is).

### `candidates.portal.uploadDocument`
- **HTTP:** `POST /api/rpc/candidates/portal/uploadDocument` (multipart) · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** candidate session.
- **Scope:** not limited by data access - the candidate's own session (never an id from the request).
- **Input:** `{ type: PHOTO / AADHAAR_COPY / PAN_COPY / PASSPORT_COPY / BANK_PROOF / EDUCATION_CERTIFICATE /
  EXPERIENCE_LETTER / DRIVING_LICENCE_COPY, file: File (1 byte - 5 MB) }` - the statutory forms, the signed joining
  form, the medical form and the BGV consent are signed on paper and uploaded by HR.
- **Returns:** the portal view.
- **What it does:** as `candidates.documents.upload` (PDF / JPG / PNG checked from the content, `PENDING` until HR
  verifies it), uploaded by "Candidate (online)". Also after submitting (e.g. a document HR rejected).
- **Since 2026-11-23 (the review):** at most 10 of the candidate's own files per document type and 60 in all (removed files count - they are kept; HR's uploads do not count).
- **Errors:** `400` invalid input / not PDF, JPG or PNG / a PDF as the `PHOTO` (JPG or PNG only, 2026-12-14) · `401` · `409 CONFLICT` the candidate is not `ACCEPTED`. Â· `400` over 10 files of a type / 60 in all

### `candidates.portal.removeDocument`
- **HTTP:** `POST /api/rpc/candidates/portal/removeDocument` · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** candidate session.
- **Scope:** not limited by data access - the candidate's own session (never an id from the request).
- **Input:** `{ id: number }`
- **Returns:** the portal view.
- **What it does:** the candidate removes their own upload while HR has not checked it (a wrong file). Kept like any
  deleted document (HR sees it under "Deleted", reason "Removed by the candidate").
- **Errors:** `400` · `401` · `403 FORBIDDEN` uploaded by HR · `404 NOT_FOUND` not their document · `409 CONFLICT`
  already verified / rejected.

### `candidates.portal.document`
- **HTTP:** `POST /api/rpc/candidates/portal/document` · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** candidate session.
- **Scope:** not limited by data access - the candidate's own session (never an id from the request).
- **Input:** `{ id: number }`
- **Returns:** the file (its uploaded name and type).
- **Errors:** `400` · `401` · `404 NOT_FOUND` not their document (or deleted).

### `candidates.portal.submit`
- **HTTP:** `POST /api/rpc/candidates/portal/submit` · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** candidate session + a fresh one-time code (`offerResponse.sendCode`).
- **Scope:** not limited by data access - the candidate's own session (never an id from the request).
- **Input:** `{ code: string (6 digits), name: string (1-300), agreed: true }`
- **Returns:** the portal view, `submission.submittedAt` set.
- **What it does:** the candidate submits the joining form and **signs it online** (JF §10 declaration): every required
  part filled (the form part of the joining checklist) and the required documents uploaded, their full name typed as
  in the form - the corrected name when the form has one, else the offer's (`signName`; case / spaces ignored). Stores the time, typed name, the declaration text word for word, IP and
  browser on the candidate (by "Candidate (online)"); the form is then locked for them. E-mails the HR person who sent
  the offer (their work e-mail, in the background). The printed form is still signed on paper on the joining day
  (HR wants both - decided 2026-11-13); on joining the signature becomes the employee's declaration.
- **Since 2026-11-23 (the review):** the form is checked first (every required part filled, the name as on the form); the one-time code is checked after that and is used only once the form is saved - a refused submit keeps the code and counts no try.
- **Errors:** `400` invalid input, code wrong / expired, "Please complete these first: ..." or the name does not match
  · `401` · `409 CONFLICT` already submitted / not `ACCEPTED`.

### `candidates.portal.signOut`
- **HTTP:** `POST /api/rpc/candidates/portal/signOut` · **Code:** `backend/src/modules/candidates/portal/`
- **Access:** candidate session.
- **Scope:** not limited by data access - the candidate's own session (never an id from the request).
- **Input:** none.
- **Returns:** `{ signedOut: true }`
- **What it does:** deletes the session and clears the cookie.
- **Errors:** `401`.

### `candidates.joiningForm.get`
- **HTTP:** `POST /api/rpc/candidates/joiningForm/get` · **Code:** `backend/src/modules/candidates/joining-form/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found"); the medical part only with "Employee · Medical" covering the candidate too.
- **Input:** `{ candidateId: number }`
- **Returns:** `{ loadedAt, form, changes }` - `form`: the draft, any of `personal`, `addresses`, `emergencyContacts`,
  `identityDocuments`, `bankAccount`, `statutory`, `qualifications`, `certifications`, `previousJobs`, `familyMembers`,
  `nominees`, `gratuity`, `medical` (see `save`); `{}` if nothing was saved yet. `medical` (and its change) only with **Medical
  information: View**. Identity, bank and family Aadhaar numbers are returned **in full**. `changes`: per section `{ at, by }` (a person; the candidate = "Candidate (online)"). `loadedAt`: send it back
  with `save`.
- **What it does:** decrypts and returns the joining-form data collected so far (by the candidate and / or HR). Works
  in every status (history).
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown candidate.

### `candidates.joiningForm.save`
- **HTTP:** `POST /api/rpc/candidates/joiningForm/save` · **Code:** `backend/src/modules/candidates/joining-form/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`); the medical part only with "Employee · Medical" covering the candidate too.
- **Input:** `candidateId` (required) plus any of these sections. **Each section sent replaces that whole section;
  sections not sent are kept** (an empty list clears a list section). The rules are the employees module's own
  schemas (`employeesSchemas`), so the draft always fits the employee tables. Dates of things already done cannot be
  in the future (2026-11-15): date of marriage, an ID's date of issue, previous PF exit and first EPF enrolment, Form F's
  notice date, a certification's date, a previous job's from / to.

  | Section | Fields | Rules |
  |---|---|---|
  | `personal` | `firstName`, `middleName`, `lastName` (the name as on the candidate's documents), `mobile` (the candidate's own, 6-20 characters) - both correct what was typed on the offer, which stays as sent; without them the offer's are used, `alternateMobile` (a second number, 6-20 characters), `fatherName`, `motherName`, `gender`, `dateOfBirth`, `placeOfBirth` (town / city, up to 100 characters), `maritalStatus`, `spouseName`, `marriageDate`, `countryOfOrigin`, `nationality`, `religion`, `category` (GENERAL / EWS / OBC / SC / ST), `bloodGroup`, `heightCm`, `weightKg`, `identificationMark`, `hobbies` (up to 200 characters), `isPhysicallyDisabled`, `disabilityType`, `disabilityPercent` - all optional | names 1-100 characters; as the employee columns; `dateOfBirth` in the past; `spouseName` only when `MARRIED` / `SEPARATED` / `WIDOWED`, `marriageDate` only when `MARRIED` / `SEPARATED` (a single or divorced person has no spouse for PF, ESIC, gratuity) - the same rule when the employee is created at joining; height 50-250 cm, weight 20-300 kg, disability 0-100 % |
  | `addresses` | list of `{ type: PERMANENT/PRESENT/CONTACT/EMERGENCY/SPOUSE/OTHER, houseNo, cityOrVillage, locality?, district?, state?, countryCode? (default IN), postalCode?, postOffice?, policeStation?, subDivision? }` | at most one of each type (`PERMANENT` and `PRESENT` both needed to join - the page's "same as permanent" saves a copy as `PRESENT`), up to 3 `OTHER`, 8 in all; Indian PIN = 6 digits |
  | `emergencyContacts` | list of `{ name, relationship, mobile, alternateMobile?, address? }` | max 5 |
  | `identityDocuments` | list of `{ type: AADHAAR/PAN/FOREIGN_TAX_ID/PRAN/PASSPORT/DRIVING_LICENCE, number, nameOnDocument?, issuingCountry?, validFrom?, validUntil? }` | max one per type (up to 6); spaces / hyphens removed, upper-cased; Aadhaar 12 digits, PRAN 12 digits, PAN `ABCDE1234F`, others 4-30 / 6-20 letters or digits; `validUntil` after `validFrom` |
  | `bankAccount` | `{ bankName, accountHolderName, accountNumber, accountType: SAVINGS/CURRENT, branch?, ifsc? }` | account number 6-34 letters / digits; IFSC `ABCD0123456` |
  | `statutory` | the EPF Form 11 and ESIC Form 1 answers (`pfApplicable`, `uan`, `epfRelative`, `aadhaarMobile` (item 6b, the mobile registered with Aadhaar - 6-20 characters), previous membership, `esicApplicable`, `esicIpNumber`, branch / dispensary, previous employer and its phone / e-mail `previousEmployerContact`) | UAN 12 digits, ESIC IP 10 digits; `wasEpsMember` only with `wasEpfMember` (EPS is part of EPF); `epfRelative` left out keeps what is saved (father's the first time - 2026-12-09); `pfNumber` is ignored (the employer allots it after joining) |
  | `qualifications` | list of `{ qualification, institute, yearOfPassing, specialization?, score? }` (JF §6) | max 15; year 1950-2100; score as written ("78%", "8.2 CGPA") |
  | `certifications` | list of `{ name, issuedBy, certifiedOn?, specialization?, score? }` (JF §7) | max 15 |
  | `previousJobs` | list of `{ employerName, designation, fromDate, toDate, reasonForLeaving? }` (JF §8) | max 15; `toDate` on or after `fromDate` |
  | `familyMembers` | list of `{ name, relationship: SPOUSE/SON/DAUGHTER/FATHER/MOTHER/BROTHER/SISTER/FATHER_IN_LAW/MOTHER_IN_LAW/OTHER, gender?, dateOfBirth?, aadhaar?, preExistingDisease?, livesWithEmployee?, residenceTown?, residenceState? }` (JF family details, ESIC Form 1) | max 15; Aadhaar 12 digits; `dateOfBirth` in the past; town / state only when not living with the employee |
  | `noFamilyMembers` | boolean - "I have no family members to list" (draft only; not stored on the employee) | `400` when ticked while family members are listed; saving family members unticks it |
  | `nominees` | list of `{ scheme: GENERAL/GRATUITY/ESIC, name, relationship, dateOfBirth?, address?, sharePercent?, guardianName?, guardianAddress? }` (JF §4, Gratuity Form F, ESIC Form 1) | max 10; `dateOfBirth` in the past; one `GENERAL` and one `ESIC` nominee at most; every `GRATUITY` nominee has a share (adding up to 100), a date of birth and a full address (Form F); a nominee **under 18** needs `guardianName` + `guardianAddress`, and only such a nominee may have them (2026-11-20 - printed under Form F's nominee table) |
  | `gratuity` | the Gratuity Form F declarations: `gratuityParentsNotDependent`, `gratuityHusbandsParentsNotDependent` (yes / no), `gratuityHusbandExcludedOn` (date) | Regular only (refused for the others); saved with the PF / ESIC answers on the joining day, with `gratuityNoFamily` **worked out** (not asked - 2026-11-15): no family unless married / separated, a son / daughter / spouse in `familyMembers`, parents dependent, or (married woman) husband's parents dependent |
  | `medical` | the joining form's "Employee Medical Information" pages: `conditions` (list of ASTHMA/DIABETES/HEART_DISEASE/HIGH_BLOOD_PRESSURE/EPILEPSY/MENTAL_HEALTH), `otherConditions`, `takesMedication` + `medications`, `hasPhysicalLimitations` + `physicalLimitations`, `hadSurgery` + `surgeries`, `hasAllergies` + `allergies`, family history `familyHeartDisease` / `familyDiabetes` / `familyHighBloodPressure` / `familyCancer` / `familyStroke` / `familyMentalHealth` / `familyGeneticDisorders` / `familyOther` (who in the family), `hasHereditaryCondition` + `hereditaryCondition`, `needsHealthLeave` + `healthLeave`, `smokes`, `drinksAlcohol`, `exercisesRegularly` + `exerciseFrequency`, `needsEmergencyCare` + `emergencyCare`, `sports` (list of TENNIS/PADDLE_BALL/BADMINTON/FOOTBALL/BASKETBALL/OTHER), `otherSports`, `sportsFrequency`, **`consent: true`** | Regular and Consultant & Intern only (refused for Overseas); for HR only with **Medical information: Edit** (403); details up to 500 / family 200 characters; **every yes / no question answered and its details given when "Yes"** (the user, 2026-12-14 - `400` naming each; the condition ticks, the family history and sports stay optional) |
  | `loadedAt` | Date, optional - from `get` | a sent section someone else changed after it is refused (409) |

- **Returns:** the whole draft after saving (same shape as `get`).
- **What it does:** merges the sections into the draft and stores it **encrypted**, recording who changed each section
  and when. Only while the candidate is `ACCEPTED`; HR can also correct a form the candidate has submitted. Each
  identity number is checked against existing employees first. Only a `REGULAR` joining has `statutory` (PF / ESIC)
  and `GRATUITY` / `ESIC` nominees - the other joining types give only a `GENERAL` nominee.
- **Errors:** `400` invalid input (every bad field listed), or PF / ESIC answers or a gratuity / ESIC nominee for a
  non-regular joining · `404 NOT_FOUND` unknown candidate · `409 CONFLICT` the
  candidate is not `ACCEPTED`, a sent section was changed by someone else after `loadedAt`, or "This PAN already
  belongs to employee X (STATUS)" (nothing is saved).

### `candidates.joiningForm.sendBack`
- **HTTP:** `POST /api/rpc/candidates/joiningForm/sendBack` · **Code:** `backend/src/modules/candidates/joining-form/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:** `{ candidateId: number, reason: string (1-1000, required) }`
- **Returns:** `{ candidate, link, emailedTo, emailError }` (as `offerLetters.newLink`).
- **What it does:** sends the form the candidate submitted back for changes: the online signature is cleared (it no
  longer matches the form), the reason and who / when are kept (`joiningFormReturned...`), and the candidate is e-mailed
  the reason with a **new link** (the old one stops working; HR sees whether the e-mail went out). The candidate can
  change the form and must sign it again.
- **Errors:** `400` invalid input · `404 NOT_FOUND` · `409 CONFLICT` not `ACCEPTED`, or not submitted.

### `candidates.printedForms.print`
- **HTTP:** `POST /api/rpc/candidates/printedForms/print` · **Code:** `backend/src/modules/candidates/printed-forms/`
- **Access:** Onboarding: View (as `joiningForm.get` - the print shows the full numbers). The medical pages only with
  **Medical information: View**; without it they are left out.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found"); the medical part only with "Employee · Medical" covering the candidate too.
- **Input:** `{ candidateId: number }`
- **Returns:** a PDF file (`joining-forms-<name>.pdf`, `application/pdf`).
- **What it does:** writes the joining form onto **HR's own paper forms** (`docs/hr-forms/joining-form-regular.pdf`;
  the three packs are the same pages - decided 2026-11-15) so they are printed filled in and signed by hand on the
  joining day, then uploaded as the signed documents of the checklist. Pages by joining type: Regular - joining form
  (4 pages), Gratuity Form F (2), ESIC Form 1 (only when ESIC applies), EPF Form 11, medical information (2);
  Consultant & Intern - joining form + medical information; Overseas - joining form. Values are typed in the boxes,
  choices circled (Yes / No, gender, marital status...), tick boxes ticked, and Form F's statements that do not apply
  struck through ("I have no family" worked out as in the checklist). The employer's name, address and ESIC code come
  from the company; dates of appointment are the proposed joining date; "place" is the work location. Rows that do not
  fit a form's table go on a continuation sheet at the end. Left for the paper: signatures and their dates, Form F's
  witnesses and employer certificate, ESIC's counter-signature, Form 11's employer part, the office-use boxes. Text
  is printed in Western characters only (others become "?"). **The photo (2026-12-14):** the candidate's newest
  uploaded photo (JPG / PNG, not rejected or deleted) is fitted into page 1's photo box; with none (or an image the PDF
  cannot take) the box stays empty for a paper photo.
- **Errors:** `400` invalid input, or the joining form not complete yet (any required part of the joining checklist's
  form items missing - the message lists them; 2026-11-15) · `404 NOT_FOUND` unknown candidate · `409 CONFLICT` not
  `ACCEPTED` (the draft is only there between acceptance and joining).

### `candidates.documents.list`
- **HTTP:** `POST /api/rpc/candidates/documents/list` · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found").
- **Input:** `{ candidateId: number }`
- **Returns:** `[{ id, type, fileName, mimeType, sizeBytes, verificationStatus, rejectionReason, reviewedAt, reviewedBy,
  isDeleted, deletedAt, deletedBy, deleteReason, createdAt, uploadedBy }]` (`uploadedBy` / `reviewedBy` / `deletedBy`
  are persons; `isDeleted` is set together with `deletedAt`), in type order, then upload time. `type` is one of `PHOTO`, `SIGNED_JOINING_FORM`, `SIGNED_FORMS_PACK` (the whole printed pack signed, one scan), `MEDICAL_FORM` (the signed medical pages), `MEDICAL_FITNESS_CERTIFICATE` (the doctor's certificate - optional), `EPF_FORM_11`,
  `ESIC_FORM_1`, `GRATUITY_FORM_F`, `AADHAAR_COPY`, `PAN_COPY`, `PASSPORT_COPY`, `BANK_PROOF`, `BGV_CONSENT_FORM`,
  `SIGNED_OFFER_LETTER`, `CLASS_X_MARKSHEET`, `CLASS_XII_MARKSHEET`, `GRADUATION_CERTIFICATE`, `POST_GRADUATION_CERTIFICATE`,
  `EDUCATION_CERTIFICATE` (other education certificate), `EXPERIENCE_LETTER`, `DRIVING_LICENCE_COPY`, `VISA_COPY`,
  `WORK_PERMIT_COPY`, `TRADE_LICENCE_COPY`, `POLICE_VERIFICATION`. Uploads by the candidate
  on their page show `uploadedBy` "Candidate (online)".
- **What it does:** lists the candidate's documents, deleted ones included (the page shows them under "Deleted").
  Works in every status.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown candidate.

### `candidates.documents.upload`
- **HTTP:** `POST /api/rpc/candidates/documents/upload` (multipart) · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `candidateId` | number | yes | candidate must be `ACCEPTED` (a `SIGNED_OFFER_LETTER` also while `OFFERED`; the hiring review's documents - `PREVIOUS_PAYSLIP`, the education types, `OTHER_DOCUMENT` - from `DRAFT` on, 2026-12-18; the `PHOTO` from `DRAFT` on, 2026-12-19 - also for `review` / `delete` / `restore`) |
  | `type` | document type (see `list`) | yes | several files of one type are allowed (e.g. Aadhaar front + back) |
  | `file` | File | yes | 1 byte - 5 MB; must really be a PDF, JPG or PNG (checked from the content, not the name) - a `PHOTO` JPG or PNG only (2026-12-14) |
  | `label` | string | for `OTHER_DOCUMENT` | 1-150 chars (2026-12-18): what the file is - the qualification of an education document, what an other document is |

- **Returns:** the new document (shape of `list`), `verificationStatus: PENDING`.
- **What it does:** stores the file in file storage (`STORAGE_DIR`, random name) and records it. A `PHOTO`'s `fileName` (the name it downloads with) is the candidate's name and joining date, e.g. `Neha-Das_2027-01-05.jpg` (2026-12-19), not the uploaded name.
- **Errors:** `400` invalid input, empty / too big file, not a PDF / JPG / PNG, or a PDF as the `PHOTO` · `404 NOT_FOUND` unknown candidate ·
  `409 CONFLICT` candidate not `ACCEPTED` (review / delete follow the same status rule) · requests over 6 MB are refused before being read (`413`, or the
  connection is closed) - the frontend should check the 5 MB limit before uploading.

### `candidates.documents.download`
- **HTTP:** `POST /api/rpc/candidates/documents/download` · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found"); a
  sensitive type also needs its area covering the candidate, as on the employee (2026-11-23): ID / bank copies, EPF Form 11,
  ESIC Form 1 and the signed joining form - Employee · IDs, bank & statutory; medical documents - Employee · Medical; the
  signed forms pack - both; the signed offer letter - Employee · Salary. The `PHOTO` (2026-12-19) only for the approvers of
  the candidate's hiring review and Master Control (`403` for anyone else).
- **Input:** `{ id: number }` (document id)
- **Returns:** the file (`File` with the original name and type).
- **What it does:** reads the file from storage. Works in every status.
- **Errors:** `400` invalid input · `403 FORBIDDEN` "This document also needs the ... access" · `404 NOT_FOUND` unknown
  document.

### `candidates.documents.review`
- **HTTP:** `POST /api/rpc/candidates/documents/review` · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:** `{ id: number, status: 'VERIFIED' | 'REJECTED', rejectionReason?: string }` - the reason (1-500 chars)
  is required for `REJECTED`.
- **Returns:** the document with the new status, `rejectionReason` (cleared when verified), `reviewedAt` and
  `reviewedBy` (the person reviewing).
- **What it does:** records HR's check of the document against the original. Can be changed again before joining. A file frozen in an approved hiring review keeps its decision. While a hiring review waits, its documents (payslips, education, other) are approved by the review's HR Head (`candidates.recruitment.decideDocument`) - here `409` (2026-12-18).
  When a document **the candidate uploaded** becomes `REJECTED` and their joining-form page is open, the candidate is
  e-mailed (personal e-mail, in the background - a failure is only logged) the document and the reason, and asked to
  upload it again with the link they already have (no new link - it would stop the old one). HR's own uploads, a
  second rejection of the same document, and a document the candidate has already replaced (a newer copy of the same
  type that is not rejected) send nothing.
- **Errors:** `400` invalid input or no reason for `REJECTED` · `404 NOT_FOUND` · `409 CONFLICT` candidate not `ACCEPTED`
  (the signed offer letter: not `OFFERED` / `ACCEPTED`), or the document is deleted (restore it first).

### `candidates.documents.delete`
- **HTTP:** `POST /api/rpc/candidates/documents/delete` · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:** `{ id: number, reason: string }` - the reason is required (1-500 chars, e.g. "wrong file").
- **Returns:** the document (as in `list`) with `isDeleted: true`, `deletedAt`, `deletedBy` (the person) and
  `deleteReason`.
- **What it does:** deletes a wrong or rejected upload **without erasing it** (decided 2026-11-13): the record and the
  file are kept, it is hidden from the document checks (joining checklist, BGV consent, paper acceptance) and shown
  under "Deleted" with who, when and why. `restore` brings it back. A verified document cannot be deleted (reject it
  first).
- **Errors:** `400` invalid input or no reason · `404 NOT_FOUND` · `409 CONFLICT` document verified or already
  deleted, or candidate not `ACCEPTED` (the signed offer letter: not `OFFERED` / `ACCEPTED`).

### `candidates.documents.restore`
- **HTTP:** `POST /api/rpc/candidates/documents/restore` · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:** `{ id: number }`
- **Returns:** the document (as in `list`) with `isDeleted: false` and the delete details cleared.
- **What it does:** brings back a document deleted by mistake; it counts in the checks again, with its review as it
  was. Same status rules as `delete`.
- **Errors:** `400` invalid input · `404 NOT_FOUND` · `409 CONFLICT` the document is not deleted, or candidate not
  `ACCEPTED` (the signed offer letter: not `OFFERED` / `ACCEPTED`).

### `candidates.documents.photo`
- **HTTP:** `POST /api/rpc/candidates/documents/photo` · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** any logged-in employee; the service lets in only the approvers of the candidate's latest hiring review (the
  reporting manager, HOD, HR Head and CEO it names, and whoever is to decide or decided a step of its current round) and
  the verified Master Control account (the user, 2026-12-19). HR's Onboarding access alone does not open it.
- **Scope:** not limited by Onboarding data access - the review's own people and Master Control, whatever their roles; anyone else `404`.
- **Input:** `{ candidateId: number }`
- **Returns:** the photo (`File`, JPG / PNG): the newest not deleted or rejected.
- **What it does:** reads the candidate's photo from storage for the avatar and the Candidate card.
- **Errors:** `400` invalid input · `404 NOT_FOUND` "No photo found" (none, or not allowed to see it).

### `candidates.documents.uploadPhoto`
- **HTTP:** `POST /api/rpc/candidates/documents/uploadPhoto` (multipart) · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** any logged-in employee; the service lets in HR with Onboarding Edit covering the candidate (who add or change
  it without seeing it), the approvers of the candidate's hiring review and Master Control (as `photo`).
- **Scope:** Onboarding Edit covering the candidate's company / plant / department, or the review's own people / Master
  Control; anyone else `404` (never reveals the candidate).
- **Input:** `{ candidateId: number, file: File (1 byte - 5 MB, JPG or PNG - checked from the content) }`
- **Returns:** `{ verificationStatus }` (`PENDING`) - never the file id.
- **What it does:** stores it as a new `PHOTO` document (as `documents.upload`, named `<Name>_<joining date>.<ext>`); the newest
  becomes the photo. Candidate `DRAFT` to `ACCEPTED` only.
- **Errors:** `400` empty / too big / not JPG or PNG · `404 NOT_FOUND` · `409 CONFLICT` joined or closed.

### `candidates.documents.requirements`
- **HTTP:** `POST /api/rpc/candidates/documents/requirements` · **Code:** `backend/src/modules/candidates/documents/`
- **Access:** Onboarding: View.
- **Scope:** not limited by data access - a fixed list of document rules, no person's data.
- **Input:** none.
- **Returns:** `{ compulsory: { REGULAR, CONSULTANT_INTERN, OVERSEAS }: DocumentType[], requestable: [{ type, label }] }` -
  `compulsory`: what each joining-form pack always needs (`ESIC_FORM_1` only when ESIC applies); `requestable`: what an
  offer may ask for on top (`candidates.create` / `update` `extraRequiredDocuments`): `PASSPORT_COPY`,
  `CLASS_X_MARKSHEET`, `CLASS_XII_MARKSHEET`, `GRADUATION_CERTIFICATE`, `POST_GRADUATION_CERTIFICATE`,
  `EDUCATION_CERTIFICATE` (other), `EXPERIENCE_LETTER`, `DRIVING_LICENCE_COPY`, `POLICE_VERIFICATION`.
- **What it does:** the offer form's "Documents needed" checklist (2026-11-20): the compulsory ones ticked and locked,
  the others to tick.
- **Errors:** none beyond access.

### `candidates.declareMedical`
- **HTTP:** `POST /api/rpc/candidates/declareMedical` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit, and **Employee · Medical: View** covering the candidate (checked in the service - the
  declaration is made from health answers; `403` without it).
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`), plus Medical
  View covering the candidate's company / plant / department.
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `id` | number | yes | candidate must be `ACCEPTED`; not the Overseas pack |
  | `declaration` | `FIT` / `FIT_WITH_RESTRICTIONS` / `UNFIT` | yes | |
  | `note` | string | for `FIT_WITH_RESTRICTIONS` and `UNFIT` | 1-500 chars: the restrictions, or why unfit; optional for `FIT` |

- **Returns:** the candidate, with `medicalDeclaration`, `medicalDeclarationNote`, `medicalDeclaredAt`, `medicalDeclaredBy`.
- **What it does:** (the user, 2026-12-14) HR reads the joining form's medical answers and declares the candidate fit,
  fit with restrictions or unfit; declaring again replaces it (who and when recorded). Joining
  (`candidates.joining.complete`) needs `FIT` or `FIT_WITH_RESTRICTIONS`; `UNFIT` blocks it but does not withdraw the
  offer - HR decides. The doctor's report (`candidates.recordMedical`) may come later. Copied to the employee's joining
  record on the joining day.
- **Errors:** `400` invalid input, Overseas pack, or no note for fit with restrictions / unfit · `403` without Medical
  View covering the candidate · `404 NOT_FOUND` · `409 CONFLICT` candidate not `ACCEPTED`, or the status changed since it
  was read.

### `candidates.recordMedical`
- **HTTP:** `POST /api/rpc/candidates/recordMedical` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `id` | number | yes | candidate must be `ACCEPTED` |
  | `result` | `FIT` / `FIT_WITH_RESTRICTIONS` / `UNFIT` | yes | |
  | `examDate` | Date | yes | not in the future |
  | `examiner` | string | yes | doctor / clinic, 1-200 chars |
  | `restrictions` | string | for `FIT_WITH_RESTRICTIONS` | 1-500 chars, e.g. "no work at height"; not stored for other results |

- **Returns:** the candidate (with the medical fields).
- **What it does:** records the doctor's pre-employment medical report; a re-examination replaces it. The filled medical
  form is uploaded separately as a `MEDICAL_FORM` document. `UNFIT` does not withdraw the offer - HR decides. Since
  2026-12-14 (the user) joining waits for HR's fitness declaration (`candidates.declareMedical`), not for this report: the
  report may come later - after joining it is recorded on the employee (`employees.recordMedicalReport`) - but an `UNFIT`
  report blocks joining (Regular and Consultant & Intern; not Overseas).
- **Errors:** `400` invalid input, exam date in the future, or no restrictions · `404 NOT_FOUND` · `409 CONFLICT`
  candidate not `ACCEPTED`. Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)

### `candidates.confirmJoining`
- **HTTP:** `POST /api/rpc/candidates/confirmJoining` · **Code:** `backend/src/modules/candidates/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:** `{ id: number }`
- **Returns:** the candidate, `joiningConfirmedAt` set.
- **What it does:** records that HR called the candidate before the joining date and they confirmed. Moving the
  joining date (`candidates.update`) clears it, so the new date must be confirmed again.
- **Errors:** `404 NOT_FOUND` · `409 CONFLICT` candidate not `ACCEPTED`, or the joining date is today or past. Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)

### `candidates.joining.checklist`
- **HTTP:** `POST /api/rpc/candidates/joining/checklist` · **Code:** `backend/src/modules/candidates/joining/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found").
- **Input:** `{ candidateId: number }`
- **Returns:** `{ ready: boolean, items: [{ key, label, ok, detail, who, required }], timezone, localToday (YYYY-MM-DD), siteName (nullable), radiusMeters (active fence or null), nextEmployeeCode }` - `required`:
  joining waits for it (as the old HRMS, 2026-11-16: everything except the verified documents and - since 2026-12-14 -
  the doctor's medical report, which are shown as reminders); `ready` = every required item done. `nextEmployeeCode`: the
  code the employee will get (the next of the company's series), null when the series is not set; `detail` says what is missing (for HR's
  items, what to do); `who` is `CANDIDATE` (joining form, their own document copies) or `HR` (the fitness declaration, the medical
  report and the forms signed on paper on the joining day - 2026-11-15).
- **What it does:** what must be done before joining (decided 2026-11-12):
  - offer `ACCEPTED`;
  - a department chosen (HR, 2026-11-19 - every employee has one; the offer may be made without one);
  - joining form: gender and date of birth; permanent and present address (every joining type - 2026-11-14); an emergency contact;
    at least one qualification (every joining type - key `education`, 2026-11-15; certifications and previous jobs are optional);
    at least one family member (key `family`) and the nominees (key `nominees`): a joining-form (`GENERAL`) nominee for every
    joining type, plus for Regular a `GRATUITY` nominee and - when ESIC applies - an `ESIC` nominee (2026-11-15);
    the family check also passes with `noFamilyMembers` ticked, unless the personal details say married;
    Regular gratuity nominees must be in the family details as a Gratuity-Act family member (husband / wife, child,
    dependent parent, a married woman's husband's dependent parent, or "Other") whenever the worked-out "no family" is
    false - `detail` says per nominee why, and which answer to change;
    Regular: the Gratuity Form F declarations (key `gratuity`) - "parents not dependent" answered, and for a married woman
    "husband's parents not dependent" (2026-11-15);
    Aadhaar + PAN (Regular, Consultant & Intern) or passport (Overseas); salary bank account; PF / ESIC answers
    (Regular - when Form 11 is to show the spouse's name, a spouse's name in the personal details; the previous PF exit
    and first EPF enrolment dates not in the future, the enrolment not after the exit, and "member before 1 Sep 2014"
    agreeing with the enrolment date - 2026-11-15); when the candidate has an e-mail address: **submitted and signed online by the candidate**
    (`portal.submit`, key `signed` - 2026-11-13; without an e-mail only the paper signature);
  - joining form: the medical information (Regular and Consultant & Intern - key `medicalInfo`, 2026-11-15), with every
    yes / no question answered and its details when "Yes" (2026-12-14 - `detail` says how many are still to answer; a
    draft saved before may lack them);
  - HR's fitness declaration Fit / Fit with restrictions (key `medical`, `who` HR, not for Overseas) - **required** (the
    user, 2026-12-14 - replaces "the medical result, shown, not required" of 2026-11-16): none or a declared Unfit blocks,
    and so does a doctor's report saying Unfit;
  - the doctor's medical report (key `medicalReport`, `who` HR, not for Overseas) - **shown, not required**: "Awaiting the
    medical report" until recorded, before joining here or after joining on the employee;
  - documents uploaded **and verified** - **shown, not required** (2026-11-16) (deleted ones do not count): all packs Photo + Signed joining form; Regular + EPF Form 11, ESIC Form 1
    (only if ESIC applies), Gratuity Form F, Aadhaar copy, PAN copy, Bank proof, Medical form; Consultant & Intern +
    Aadhaar copy, PAN copy, Bank proof, Medical form; Overseas + Passport copy; plus the offer's own
    `extraRequiredDocuments` (2026-11-20). A verified `SIGNED_FORMS_PACK` (one scan
    of the whole signed print, 2026-11-15) counts for every paper form - signed joining form, EPF Form 11, ESIC Form 1,
    Gratuity Form F, Medical form (`detail` "In the signed forms pack"); each may still be uploaded on its own.
  - the company's employee code series is set (key `employeeCodeSeries`, `who` HR - 2026-11-16);
  - Background checks are **not** required.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown candidate.

### `candidates.joining.complete`
- **Sales classification update:** Sales reporting (2026-11-30): required `salesClassification: SALES | NON_SALES`, chosen by HR at Complete joining and copied to the employee; no inference from department or designation.
- **HTTP:** `POST /api/rpc/candidates/joining/complete` · **Code:** `backend/src/modules/candidates/joining/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `candidateId` | number | yes | |
  | `draftRevision` | uuid | no | required when the caller has a saved Complete joining draft for this candidate. The current revision is cleared in the employee creation transaction. A missing or stale revision returns `409`. |
  | `reportingManagerCode` | string | no | who the new employee reports to - an employee who has not left (2026-11-16) |
  | `holidayListId` | number | no | the holiday list followed from `dateOfJoining` (2026-11-24 - the plant's default offered on the page): in use, of the candidate's company or of every company; left out = no list, no holidays until HR gives one |
  | `dateOfJoining` | Date | yes | not in the future at the assigned work location (IST if absent), also used for the signed form day. Before the contract end date |
  | `workEmail` | string | no | e-mail, lower-cased, unique |
  | `probationEndDate` | Date | no | after `dateOfJoining` |
  | `taskAssignees` | `{ taskTypeId, assigneeCode }[]` | no | who does each joining task (2026-11-16); each a holder of the task's team role whose data access covers the new employee (2026-11-20); a task left out goes to its default person (if they qualify) |
  | `skipTaskTypeIds` | number[] | no | the joining tasks HR unticked - not needed for this employee (2026-11-20); each must be one of the joining type's active task types; all of them may be left out |
  | `noJoiningTasks` | boolean | no | HR confirms the employee gets no joining tasks (2026-11-20) - required when no task type applies to the joining type, refused when one does |
  | `appointmentTemplateId` | number \| null | no | the appointment letter HR picked (the user, 2026-12-14): an active, ready `APPOINTMENT_LETTER` template of the candidate's company or a shared one (`400` otherwise; listed with a guess by `candidates.offerLetters.templates`); `null` = HR issues it later from the profile; left out = the suggested one |

- **Medical (2026-12-14):** HR's fitness declaration (`candidates.declareMedical`) is copied to the employee's joining
  record with the doctor's report when there is one; a report still awaited is recorded later with
  `employees.recordMedicalReport`.
- **Returns:** `attendancePending` flags a failed post-commit attendance refresh while preserving the employee receipt and login handoff. `{ employeeCode, candidate, login, appointmentLetter, joiningTasks }` (candidate shape, now `JOINED`;
  `login` below; `appointmentLetter` `{ issued: true, letterNumber, emailedTo }` or `{ issued: false, reason }`;
  `joiningTasks` how many were made).
- **Approved position rules (2026-12-08):** Joining rechecks approved position capacity under the same transaction guard, copies approved manager/position/cost-centre/OUMIS into the employee, preserves legal employer, and converts its reservation to filled. A supplied manager code must match the approved position. Historical unlinked hires retain their factual existing flow.
- **What it does:** the joining day, in one transaction: creates the employee (status `ACTIVE`, the code the next of the
  company's series - no longer typed by HR, 2026-11-16 - the reporting manager, and the HOD post: their plant + department, 2026-11-19; the holiday list chosen, from the date of joining - 2026-11-24) from the offer terms
  and the joining-form draft (a permanent employee gets no contract end date) - the name and mobile as in the form (else the offer's), the alternate mobile, addresses, emergency contacts, identity documents and bank account (numbers
  encrypted, with last 4 digits and fingerprint), PF / ESIC answers, education, certifications, previous jobs, family
  members (Aadhaar encrypted + last 4) and nominees, and the joining record (`completedBy` = this HR person; the
  candidate's online signature becomes the declaration `declarationAcceptedAt` with the form date); moves the candidate's documents to the employee (review kept, deleted ones too; each file is copied to
  `employees/<code>/<type>/` and the candidate's copy removed once saved); marks the candidate `JOINED`, links it
  to the employee and deletes the encrypted draft (the data now lives in the employee records); the candidate's
  background checks get the employee (`employeeId`, 2026-11-15 - they may still be running); the employee also gets
  the offer's `salutation` and notice periods, and the joining record HR's fitness declaration and the pre-employment medical result (2026-12-14); the offer's
  salary (annual fixed CTC, performance pay, currency) and monthly breakup become the employee's first salary,
  effective from the date of joining (`employee_salaries` / `employee_salary_lines`, 2026-11-15).
- **Login (2026-11-15):** in the same transaction the employee gets a login with a temporary password (changed at
  the first sign-in); after it is saved, the employee code, the temporary password and the sign-in address are
  e-mailed to the personal e-mail. The result also has `login: { emailedTo, temporaryPassword }` - `emailedTo` the
  masked address it went to; when there is no personal e-mail, the e-mail failed, or there is no mail server (only
  saved in the outbox folder - 2026-11-23, before it was wrongly reported as e-mailed), `emailedTo` is null and
  `temporaryPassword` is given (shown to HR once, to hand over).
- **Joining tasks (2026-11-16, rules 2026-11-20):** checked before anything is saved: every active task type for the
  joining type (`joiningTasks.types.*`) that HR did not leave out (`skipTaskTypeIds`) must go to a holder of its team role
  whose data access covers the new employee - the person HR picked (`taskAssignees`), else the type's default person; no
  task may be left without a person. A task that hands over a unit from stock (2026-12-17) goes only to a holder whose
  same role gives Assets Edit covering the new employee. Leaving out every task is allowed. When no task type applies at all, HR must send
  `noJoiningTasks: true`. In the same transaction the tasks are made, due from the date of
  joining.
- **Appointment letter (2026-11-16; HR picks it since 2026-12-14):** after the joining is saved, the appointment letter is
  issued from the template HR picked (`appointmentTemplateId`; left out - the suggested ready one) and e-mailed
  (`employeeLetters.issue`); it never stops the joining - "issue later" (`null`), no ready template or an error gives
  `appointmentLetter.reason`, and HR issues it later from the profile.
- **Errors:** `400` the checklist is not complete (lists what is missing), a date rule, the reporting manager is
  unknown / has left, a joining task without a person (or nobody of its role covers the employee), a picked person not
  of the task's role covering the employee, a left-out task that is not one of the joining type's, `noJoiningTasks` missing
  with no task type / sent when there are some, a retired holiday list or another company's (2026-11-24) · `404 NOT_FOUND` (also an
  unknown holiday list) · `409 CONFLICT` candidate not `ACCEPTED`, work e-mail / identity number already used. Â· `409` "This offer was changed a moment ago" - the status changed since it was read (a candidate's answer and HR's change at the same moment - 2026-11-23)
- **Employment stages (2026-12-12):** input also `trainingEndDate?` (a trainee offer only - left out: the offer's training months
  from the date of joining); for a trainee `probationEndDate` left out is the offer's probation months from the day after the
  training end. The employee gets the planned training end, the training notice and the offer's planned stage pay
  (`employees.stagePay`).
- **EPS at joining (the user, 2026-12-13):** with PF applicable on the joining form, EPS membership is worked out by the EPS
  rule (`payrollService.epsMembershipFor`) from the joining form's Form 11 answers and the offer's breakup; HR may change it
  on the PF & ESIC tab. No PF ceiling in force: the default (an EPS member).

### `candidates.backgroundChecks.list`
- **HTTP:** `POST /api/rpc/candidates/backgroundChecks/list` · **Code:** `backend/src/modules/candidates/background-checks/`
- **Access:** Onboarding: View.
- **Scope:** Onboarding View covering the candidate's company / plant / department (else `404` "No candidate found").
- **Input:** `{ candidateId: number }`
- **Returns:** `[{ id, candidateId, employeeId, type, subject, status, vendorName, vendorReference, remarks, completedAt,
  completedBy, createdAt, createdBy, updatedAt, updatedBy }]` (the `...By` fields are persons; `completedBy` = who
  recorded the result; `employeeId` = the employee the check belongs to once the candidate joined - null before),
  in check-type order (IDENTITY, ADDRESS, EDUCATION, EMPLOYMENT, CRIMINAL, REFERENCE), then start time.
- **What it does:** lists the candidate's checks. Works in every status (history).
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown candidate.

### `candidates.backgroundChecks.create`
- **HTTP:** `POST /api/rpc/candidates/backgroundChecks/create` · **Code:** `backend/src/modules/candidates/background-checks/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the candidate (outside the View data access `404`, View only `403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `candidateId` | number | yes | candidate must be `ACCEPTED`, with a `BGV_CONSENT_FORM` document that is not rejected |
  | `type` | `IDENTITY` / `ADDRESS` / `EDUCATION` / `EMPLOYMENT` / `CRIMINAL` / `REFERENCE` | yes | several checks of one type are allowed |
  | `subject` | string | no | which item, e.g. "B.Tech, Delhi University", 1-200 chars |
  | `vendorName`, `vendorReference` | string | no | the agency and its case id, 1-100 chars |

- **Returns:** the new check, status `IN_PROGRESS`.
- **What it does:** records that a check was started; after joining it also belongs to the employee (`employeeId`).
- **Errors:** `400` invalid input · `404 NOT_FOUND` · `409 CONFLICT` candidate not `ACCEPTED` / `JOINED`, or no signed
  consent (after joining it is looked for among the employee's documents).

### `candidates.backgroundChecks.update`
- **HTTP:** `POST /api/rpc/candidates/backgroundChecks/update` · **Code:** `backend/src/modules/candidates/background-checks/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the check's candidate - or, for a check started for an employee, the employee (`404` / `403`).
- **Input:** `id` (required) plus any of `status` (`IN_PROGRESS` / `CLEAR` / `DISCREPANCY` / `FAILED`), `subject`,
  `vendorName`, `vendorReference`, `remarks` (1-1000 chars). Only the fields sent change; `null` clears a text.
- **Returns:** the updated check.
- **What it does:** records progress or the result. A result sets `completedAt`; back to `IN_PROGRESS` clears it.
  `DISCREPANCY` and `FAILED` need remarks. A `FAILED` check does not act by itself - HR decides (withdraw the offer,
  or the exit process after joining). Allowed while the candidate is `ACCEPTED` or `JOINED`.
- **Errors:** `400` invalid input or no remarks · `404 NOT_FOUND` · `409 CONFLICT` candidate closed.

### `candidates.backgroundChecks.delete`
- **HTTP:** `POST /api/rpc/candidates/backgroundChecks/delete` · **Code:** `backend/src/modules/candidates/background-checks/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the check's candidate - or, for a check started for an employee, the employee (`404` / `403`).
- **Input:** `{ id: number }`
- **Returns:** `{ id }`
- **What it does:** removes a check started by mistake. Only while `IN_PROGRESS` - a check with a result stays.
- **Errors:** `400` invalid input · `404 NOT_FOUND` · `409 CONFLICT` check has a result, or candidate closed.

## organization

Masters an employee is placed into. Entries are never deleted - they are retired with `isActive: false` (the
database blocks deleting anything an employee still points to). `list` hides retired entries unless
`includeInactive: true`. The fields of the old HRMS masters were carried over on 2026-11-12 (company registrations,
location state / time zone, grade code / rank, plants, cost centres); its org units were deliberately not.
Companies, plants and departments were then imported from VBMS / SAP (`npm run import:vbms`). "Locations" were
renamed **work locations** (only where people are placed; plants are separate) and made one group-wide list - a
site can be used by several companies.

### `organization.companies.list`
- **HTTP:** `POST /api/rpc/organization/companies/list` · **Code:** `backend/src/modules/organization/companies/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean }` (default `false`)
- **Returns:** `[{ id, code, name, ecodePrefix, nextEmployeeNumber, sapCompanyCode, isIndiaPayroll, address, postalCode, countryCode, region,
  pfEstablishmentCode, esicEmployerCode, pan, tan, gstin, ptRegistrationNo, isActive }]`, sorted by name. (The
  letterhead of letters is on the letter templates - `letterTemplates.uploadImage`.) `address`, `region`, `postalCode`
  and the PF / ESIC codes may be null for a company from the VBMS import until HR fills them in (2026-11-19).
- **What it does:** lists companies of the group.
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

- **Branding (2026-12-01):** public rows include `hasLogo` and `updatedAt` for asset caching and concurrent logo edits. Storage keys are never returned.

### `organization.companies.create`
- **HTTP:** `POST /api/rpc/organization/companies/create` · **Code:** `backend/src/modules/organization/companies/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `code` | string | yes | 1-20 chars, upper-cased, unique (e.g. `RML`) |
  | `name` | string | yes | 1-100 chars, unique |
  | `ecodePrefix` | string | yes | 2-10 letters / digits starting with a letter, upper-cased, unique - start of its employee codes |
  | `nextEmployeeNumber` | number | no | 1-99 999 999 - the number the next system-generated employee code gets (`ecodePrefix` + 6 digits, e.g. 35385 -> `RML035385`); until it is set, no employee can join or be added in the company (2026-11-16) |
  | `sapCompanyCode` | string | no | 2-10 letters / digits, unique - SAP company code, e.g. `1100` |
  | `isIndiaPayroll` | boolean | no | default `true`; `false` for overseas entities (no PF / ESIC / PT / TDS) |
  | `address` | string | **yes** | street / building, 1-500 chars - printed as the employer on Form F / ESIC Form 1 (required since 2026-11-15) |
  | `postalCode` | string | for India | PIN / postal code, 3-12 chars; **an Indian address (country `IN`) needs a 6-digit PIN** (abroad there may be none) |
  | `countryCode` | string | no | 2-letter ISO code, default `IN` |
  | `region` | string | **yes** | state / region name, e.g. `West Bengal`, 1-100 chars |
  | `pfEstablishmentCode` | string | for India payroll | like `WBCAL0012345` (+ optional 3-digit extension); **required when `isIndiaPayroll`** (printed on EPF Form 11) |
  | `esicEmployerCode` | string | for India payroll | 17 digits; **required when `isIndiaPayroll`** (printed on ESIC Form 1) |
  | `pan` | string | no | company PAN, like `AABCR1234K` |
  | `tan` | string | no | like `CALR12345A` |
  | `gstin` | string | no | 15 characters like `19AABCR1234K1Z5`; characters 3-12 must be the PAN |
  | `ptRegistrationNo` | string | no | 4-30 letters, digits, `/` or `-` |

  Registration numbers have spaces removed and are upper-cased before the format check (old HRMS rules).
- **Returns:** the new company (same shape as `list`).
- **What it does:** adds a company (active).
- **Errors:** `400` invalid input, GSTIN not matching the PAN, an Indian address without a 6-digit PIN, or an India
  payroll company without its PF establishment / ESIC employer code · `409 CONFLICT` code, name, e-code prefix or SAP
  company code already exists.

### `organization.companies.update`
- **HTTP:** `POST /api/rpc/organization/companies/update` · **Code:** `backend/src/modules/organization/companies/`
- **Access:** Organization: Edit.
- **Scope:** belongs to one company - needs Organization Edit for that **whole company** (`403`).
- **Input:** `id` (required) plus any field of `create` (same rules) and `isActive` (boolean). Only the fields sent
  are changed; the GSTIN / PAN check uses the stored value of the one not sent, and the PIN / PF / ESIC rules of
  `create` are checked on the company as it will be after the change (e.g. turning `isIndiaPayroll` on needs both codes).
- **Returns:** the updated company.
- **What it does:** changes company details, or retires / re-activates it with `isActive`. The company as it will be
  must have its employer details - address, state / region and the PIN / PF / ESIC rules of `create` - so a company
  from the VBMS import (which may lack them, 2026-11-19) is completed the first time it is saved.
- **Errors:** `400` invalid input, GSTIN not matching the PAN, a missing address / state, or the PIN / PF / ESIC rules of `create` · `404
  NOT_FOUND` unknown id · `409 CONFLICT` code, name or e-code prefix already used.


### `organization.companies.logo`
- **HTTP:** `POST /api/rpc/organization/companies/logo` · **Code:** `backend/src/modules/organization/companies/`
- **Access:** any logged-in employee; an inactive company needs Organization View.
- **Scope:** not limited by data access: company identity is shared picker metadata, never people or salary access.
- **Input:** `id` positive company id.
- **Returns:** PNG/JPEG file; no storage path.
- **What it does:** serves the currently assigned company logo.
- **Errors:** `404` unknown company/no logo; `403` inactive-company access.

### `organization.companies.uploadLogo`
- **HTTP:** `POST /api/rpc/organization/companies/uploadLogo` · **Code:** `backend/src/modules/organization/companies/`
- **Access:** Organization Edit.
- **Scope:** Organization Edit covering the entire company, via `assertWholeSlice`; technical Master has no bypass.
- **Input:** `id`, `expectedUpdatedAt` (company revision from list); `file` PNG/JPEG, nonempty and at most 512 KB, detected from bytes and validated with the document-image checks (16 million pixels; PNG inflated scanlines at most 64 MiB).
- **Returns:** updated public company metadata, including `hasLogo`, `updatedAt`; never its storage key.
- **What it does:** stores and selects a new workspace logo using an optimistic revision check. Earlier assets are retained for recovery; default document headers use company identity; custom template headers override it.
- **Errors:** `400` invalid input/image; `403` outside whole-company Edit; `404` unknown company; `409` stale revision.

### `organization.companies.removeLogo`
- **HTTP:** `POST /api/rpc/organization/companies/removeLogo` · **Code:** `backend/src/modules/organization/companies/`
- **Access:** Organization Edit.
- **Scope:** Organization Edit covering the entire company, via `assertWholeSlice`; technical Master has no bypass.
- **Input:** `id`, `expectedUpdatedAt` (company revision from list).
- **Returns:** updated public company metadata, including `hasLogo`, `updatedAt`; never its storage key.
- **What it does:** clears the current workspace logo using an optimistic revision check. Earlier assets are retained for recovery; default document headers use company identity; custom template headers override it.
- **Errors:** `400` invalid input/image; `403` outside whole-company Edit; `404` unknown company; `409` stale revision.

### `organization.workLocations.list`
- **HTTP:** `POST /api/rpc/organization/workLocations/list` · **Code:** `backend/src/modules/organization/work-locations/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean }`
- **Returns:** `[{ id, name, countryCode, stateCode, timezone, latitude, longitude, radiusMeters (nullable, coordinates returned only with includeInactive), address, postalCode, region {id, name} | null, isActive }]`, sorted by name.
- **What it does:** lists work locations - where employees / candidates are placed. One group-wide list: a site can be
  used by several companies (the employee / offer has its own company). Not linked to plants.
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.workLocations.create`
- **HTTP:** `POST /api/rpc/organization/workLocations/create` · **Code:** `backend/src/modules/organization/work-locations/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `name` | string | yes | 1-100 chars, unique across the group |
  | `countryCode` | string | no | 2-letter ISO code, default `IN`; non-IN = overseas posting |
  | `stateCode` | string | for `IN` | 2-letter Indian state code, upper-cased (e.g. `WB`) - Professional Tax slab, LWF |
  | `fence` | object | no | numeric latitude −90…90, longitude −180…180, positive integer radiusMeters up to 2147483647, all required together |
  | `timezone` | string | no | IANA time zone, default `Asia/Kolkata` (e.g. `Asia/Bahrain`) |
  | `address` | string | no | 1-500 chars - street / building (2026-11-19) |
  | `postalCode` | string | no | 3-12 chars; **6 digits for an Indian location** |
  | `regionId` | number | no | an **active region** (`organization.regions.list`) |

- **Returns:** the new location (same shape as `list`).
- **What it does:** adds a work location (usable by every company). An overseas one never keeps a state code.
- **Errors:** `400` invalid input, an Indian location without a state code or with a PIN code that is not 6 digits, or a
  retired / unknown region · `409 CONFLICT` the name already exists.

### `organization.workLocations.update`
- **HTTP:** `POST /api/rpc/organization/workLocations/update` · **Code:** `backend/src/modules/organization/work-locations/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `id` (required) plus any of `name`, `countryCode`, `stateCode`, `timezone`, `address`, `postalCode`,
  `regionId`, `isActive`, `fence` (complete object as on create). `null` clears `address`, `postalCode`, `regionId` or the entire fence.
- **Returns:** the updated location.
- **What it does:** renames, changes country / state / time zone / address / region, or retires / re-activates a work
  location. Moving it abroad clears its state code. A location made before state codes existed may stay without one
  until its country or state is changed. A PIN code is checked against the country as it will be; a newly chosen region
  must be in use.
- **Errors:** `400` invalid input, an Indian location left without a state code, a PIN code that is not 6 digits, or a
  retired / unknown region · `404 NOT_FOUND` unknown id ·
  `409 CONFLICT` name already used.

### `organization.regions.list`
- **HTTP:** `POST /api/rpc/organization/regions/list` · **Code:** `backend/src/modules/organization/regions/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean }`
- **Returns:** `[{ id, name, isActive }]`, sorted by name.
- **What it does:** lists regions - the parts of the country work locations are grouped under, e.g. East, West (one group-wide list - 2026-11-19).
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.regions.create`
- **HTTP:** `POST /api/rpc/organization/regions/create` · **Code:** `backend/src/modules/organization/regions/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ name: string }` - required, 1-100 chars, unique.
- **Returns:** `{ id, name, isActive }`
- **What it does:** adds a region.
- **Errors:** `400` invalid input · `403` (see Scope) · `409 CONFLICT` name already exists.

### `organization.regions.update`
- **HTTP:** `POST /api/rpc/organization/regions/update` · **Code:** `backend/src/modules/organization/regions/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ id: number, name?: string, isActive?: boolean }`
- **Returns:** `{ id, name, isActive }`
- **What it does:** renames, or retires / re-activates a region. A retired one stays where it is used but is not chosen anew.
- **Errors:** `400` invalid input · `403` (see Scope) · `404 NOT_FOUND` unknown id · `409 CONFLICT` name already used.

### `organization.plants.list`
- **HTTP:** `POST /api/rpc/organization/plants/list` · **Code:** `backend/src/modules/organization/plants/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ companyId?: number, includeInactive?: boolean }`
- **Returns:** `[{ id, plantCode, name, address, postalCode, countryCode, region, isActive, company: { id, code, name },
  _count: { departments } }]`, sorted by company name, then plant code. `_count.departments`: how many departments run at it
  (retired links not counted).
- **What it does:** lists plants (SAP plants - salary costs are posted to the GL by plant). Company -> plant -> department
  (2026-11-18): every employee and candidate is placed at a plant of their company. Not linked to work locations.
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.plants.create`
- **HTTP:** `POST /api/rpc/organization/plants/create` · **Code:** `backend/src/modules/organization/plants/`
- **Access:** Organization: Edit.
- **Scope:** belongs to one company - needs Organization Edit for that **whole company** (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `companyId` | number | yes | an existing company |
  | `plantCode` | string | yes | 2-20 letters, digits, `_` or `-`, upper-cased, unique within the company |
  | `name` | string | yes | 1-100 chars |
  | `address` | string | no | up to 500 chars |
  | `postalCode` | string | no | PIN / postal code, 3-12 chars |
  | `countryCode` | string | no | 2-letter ISO code, default `IN` |
  | `region` | string | no | state / region name as in SAP, e.g. `West Bengal`, `Dubai` |

- **Returns:** the new plant (same shape as `list`).
- **What it does:** adds a plant to a company.
- **Errors:** `400` invalid input · `409 CONFLICT` unknown company, or the plant code already exists in that company.

### `organization.plants.update`
- **HTTP:** `POST /api/rpc/organization/plants/update` · **Code:** `backend/src/modules/organization/plants/`
- **Access:** Organization: Edit.
- **Scope:** belongs to one company - needs Organization Edit for that **whole company** (`403`).
- **Input:** `id` (required) plus any of `plantCode`, `name`, `address`, `postalCode`, `region` (`null` clears these three),
  `countryCode`, `isActive`. The company of a plant cannot be changed.
- **Returns:** the updated plant.
- **What it does:** changes or retires / re-activates a plant. A retired plant can no longer be chosen for an offer or an
  employee; the people already placed there keep it.
- **Errors:** `400` invalid input · `404 NOT_FOUND` · `409 CONFLICT` plant code already used in that company.

### `organization.plants.setDepartments`
- **HTTP:** `POST /api/rpc/organization/plants/setDepartments` · **Code:** `backend/src/modules/organization/plants/`
- **Access:** Organization: Edit.
- **Scope:** belongs to one plant - needs Organization Edit for that **whole plant** (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `id` | number | yes | the plant |
  | `departmentIds` | number[] | yes | the whole list of departments that run at the plant (up to 500); may be empty |

- **What it does:** sets which departments run at the plant (VBMS PlantDepartment, imported from VBMS 2026-11-18), in one
  transaction: adds the new ones and brings back retired ones that are ticked again; a department left out is **deleted**
  when nobody was ever placed in it there, and **retired** when employees or candidates (current or past) have it, or it
  has HOD history (it is that department's HOD post at the plant - 2026-11-19) or job-timeline entries (2026-11-19) - they keep it, nobody new can be placed in
  it (2026-11-18). An employee's or candidate's newly chosen department must be one
  of their plant's active ones (`organization.departments.list` with `plantId` gives the list).
- **Returns:** `{ added, removed }` - `added` counts new and brought-back links, `removed` deleted and retired ones.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown plant · `409 CONFLICT` an unknown department id.

### `organization.costCenters.list`
- **HTTP:** `POST /api/rpc/organization/costCenters/list` · **Code:** `backend/src/modules/organization/cost-centers/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ companyId?: number, includeInactive?: boolean }`
- **Returns:** `[{ id, code, name, isActive, company: { id, code, name }, plant: { id, plantCode, name } | null }]`, sorted
  by company name, then code.
- **What it does:** lists SAP cost centres (where an employee's salary cost is booked).
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.costCenters.create`
- **HTTP:** `POST /api/rpc/organization/costCenters/create` · **Code:** `backend/src/modules/organization/cost-centers/`
- **Access:** Organization: Edit.
- **Scope:** belongs to one company - needs Organization Edit for that **whole company** (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `companyId` | number | yes | an existing company |
  | `code` | string | yes | up to 20 letters, digits, `_` or `-`, upper-cased, unique within the company (e.g. `1701`) |
  | `name` | string | yes | 1-100 chars |
  | `plantId` | number | no | the plant it rolls up into - a plant of the same company |

- **Returns:** the new cost centre (same shape as `list`).
- **What it does:** adds a cost centre to a company.
- **Errors:** `400` invalid input, or a plant of another company · `404 NOT_FOUND` unknown plant · `409 CONFLICT`
  unknown company, or the code already exists in that company.

### `organization.costCenters.update`
- **HTTP:** `POST /api/rpc/organization/costCenters/update` · **Code:** `backend/src/modules/organization/cost-centers/`
- **Access:** Organization: Edit.
- **Scope:** belongs to one company - needs Organization Edit for that **whole company** (`403`).
- **Input:** `id` (required) plus any of `code`, `name`, `plantId` (`null` removes it), `isActive`. The company of a cost
  centre cannot be changed.
- **Returns:** the updated cost centre.
- **What it does:** changes or retires / re-activates a cost centre.
- **Errors:** `400` invalid input or a plant of another company · `404 NOT_FOUND` · `409 CONFLICT` code already used.

### `organization.departments.list`
- **HTTP:** `POST /api/rpc/organization/departments/list` · **Code:** `backend/src/modules/organization/departments/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean, plantId?: number }`
- **Returns:** `[{ id, code, name, isActive }]`, sorted by name.
- **What it does:** lists departments (one group-wide list). With `plantId`: only the departments that run at that plant
  and are not retired there (the list an employee / candidate at that plant can be placed in).
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.departments.create`
- **HTTP:** `POST /api/rpc/organization/departments/create` · **Code:** `backend/src/modules/organization/departments/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ code: string, name: string }` - both required and unique; `code` 1-50 chars as in SAP / VBMS (e.g.
  `ELEC.MAINT`), `name` 1-100 chars.
- **Returns:** `{ id, code, name, isActive }`
- **What it does:** adds a department.
  Name uniqueness includes retired departments and ignores case, spaces and hyphens.
- **Errors:** `400` invalid input · `409 CONFLICT` code or name already exists.

### `organization.departments.update`
- **HTTP:** `POST /api/rpc/organization/departments/update` · **Code:** `backend/src/modules/organization/departments/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ id: number, code?: string, name?: string, isActive?: boolean }`
- **Returns:** `{ id, code, name, isActive }`
- **What it does:** changes code / name, or retires / re-activates a department.
  Name uniqueness includes retired departments and ignores case, spaces and hyphens.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown id · `409 CONFLICT` code or name already used.

### `organization.designations.list`
- **HTTP:** `POST /api/rpc/organization/designations/list` · **Code:** `backend/src/modules/organization/designations/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean }`
- **Returns:** `[{ id, name, isActive }]`, sorted by name.
- **What it does:** lists designations (one group-wide list).
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.designations.create`
- **HTTP:** `POST /api/rpc/organization/designations/create` · **Code:** `backend/src/modules/organization/designations/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ name: string }` - required, 1-100 chars, unique.
- **Returns:** `{ id, name, isActive }`
- **What it does:** adds a designation.
- **Errors:** `400` invalid input · `409 CONFLICT` name already exists.

### `organization.designations.update`
- **HTTP:** `POST /api/rpc/organization/designations/update` · **Code:** `backend/src/modules/organization/designations/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ id: number, name?: string, isActive?: boolean }`
- **Returns:** `{ id, name, isActive }`
- **What it does:** renames, or retires / re-activates a designation.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown id · `409 CONFLICT` name already used.

### `organization.grades.list`
- **HTTP:** `POST /api/rpc/organization/grades/list` · **Code:** `backend/src/modules/organization/grades/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean }`
- **Returns:** `[{ id, code, name, rank, isActive }]`, sorted by rank (most senior first), then name.
- **What it does:** lists grades / levels (one group-wide list).
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.grades.create`
- **HTTP:** `POST /api/rpc/organization/grades/create` · **Code:** `backend/src/modules/organization/grades/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ code: string, name: string, rank: number }` - all required; `code` up to 20 letters, digits, `_` or `-`,
  upper-cased, unique (e.g. `M1`); `name` 1-100 chars, unique; `rank` whole number 0-999 (seniority order, lower =
  more senior - as the old HRMS, 2026-11-16).
- **Returns:** `{ id, code, name, rank, isActive }`
- **What it does:** adds a grade.
- **Errors:** `400` invalid input · `409 CONFLICT` code or name already exists.

### `organization.grades.update`
- **HTTP:** `POST /api/rpc/organization/grades/update` · **Code:** `backend/src/modules/organization/grades/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ id: number, code?: string, name?: string, rank?: number, isActive?: boolean }` (rules as `create`)
- **Returns:** `{ id, code, name, rank, isActive }`
- **What it does:** changes, or retires / re-activates a grade.
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown id · `409 CONFLICT` code or name already used.

### `organization.positions.list`
- **HTTP:** `POST /api/rpc/organization/positions/list` · **Code:** `backend/src/modules/organization/positions/`
- **Access:** any logged-in employee; `includeInactive: true` needs Organization: View.
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean }`
- **Returns:** `[{ id, name, isActive }]`, sorted by name.
- **What it does:** lists positions - the post an employee fills, e.g. "Plant Maintenance Engineer", separate from the designation (one group-wide list - 2026-11-19).
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Organization: View.

### `organization.positions.create`
- **HTTP:** `POST /api/rpc/organization/positions/create` · **Code:** `backend/src/modules/organization/positions/`
- **Access:** Organization: Edit, **or Onboarding: Edit** (the user, 2026-12-18 - HR adds a missing position from the
  candidate form's Position field; checked in the service).
- **Scope:** shared by every company - Organization Edit for **all companies**, or Onboarding Edit at any placement
  (`403`); the list is one master, not people's records.
- **Input:** `{ name: string }` - required, 1-100 chars, unique.
- **Returns:** `{ id, name, isActive }`
- **What it does:** adds a position. A name differing from an existing one only in case or spacing is refused (the check
  and the write serialized together).
- **Errors:** `400` invalid input · `403` (see Scope) · `409 CONFLICT` name already exists ("Position already exists as
  ..."; a retired one: ask Organization to re-activate it).

### `organization.positions.update`
- **HTTP:** `POST /api/rpc/organization/positions/update` · **Code:** `backend/src/modules/organization/positions/`
- **Access:** Organization: Edit.
- **Scope:** shared by every company - needs Organization Edit for **all companies** (`403`).
- **Input:** `{ id: number, name?: string, isActive?: boolean }`
- **Returns:** `{ id, name, isActive }`
- **What it does:** renames, or retires / re-activates a position. A retired one stays where it is used but is not chosen anew. A new name differing from another position's only in case or spacing is refused (2026-12-18).
- **Errors:** `400` invalid input · `403` (see Scope) · `404 NOT_FOUND` unknown id · `409 CONFLICT` name already used.

### `organization.salaryComponents.list`
- **HTTP:** `POST /api/rpc/organization/salaryComponents/list` · **Code:** `backend/src/modules/organization/salary-components/`
- **Access:** any logged-in employee; `includeInactive: true` needs Salary · Setup: View (Organization: View until 2026-12-19, when the list moved to the Salaries page).
- **Scope:** not limited by data access (one list for every company).
- **Input (optional):** `{ includeInactive?: boolean }`
- **Returns:** `[{ id, name, code, kind, enteredMonthly, cutForUnpaidDays, pfWage, esiWage, taxable, statutoryRole, settlementRole, loanRole, taxRole, wageClassification, displayOrder, isActive }]` in breakup order
  (`displayOrder`, then name). `code`: short upper-case code or null (payroll stage 2); `enteredMonthly`: typed each
  month in payroll, never a breakup line (payroll stage 2); `cutForUnpaidDays`: an earning of the breakup is cut for a
  pay run's unpaid days (true) or paid in full for every day in the company (payroll stage 3); `pfWage` / `esiWage` /
  `taxable`: an earning counts for PF wages / ESI wages / income tax, `statutoryRole`: the statutory amount a deduction or
  employer contribution carries in a pay run, one component per role (payroll stage 4); `settlementRole`: GRATUITY |
  LEAVE_ENCASHMENT | NOTICE_PAY | NOTICE_RECOVERY | null - the leaving item typed on a final settlement, one component per
  item (payroll stage 7, 2026-11-29); `taxRole`: HOUSE_RENT_ALLOWANCE | HOUSE_RENT_SALARY | null - an earning's part in
  the house-rent rule of income tax: the allowance whose exempt part is worked out, or the "salary" the rent is measured
  against (payroll stage 7, the tax year, 2026-12-04). `wageClassification`: WAGE | ADD_BACK | EXCLUDED | null for
  the payment-of-wages deduction cap. Null is unclassified. `kind`:
  `EARNING` (adds up to the Monthly Gross), `EMPLOYER_CONTRIBUTION` (PF / ESI / gratuity paid on top - part of the
  CTC, not of the gross) or `DEDUCTION` (taken out of the monthly pay by payroll - never a line of a salary breakup;
  2026-11-24).
- **What it does:** the lines an offer's salary breakup is made of (seeded with the 12 lines of the RML offer letter
  Annexure-I), and the payslip's deductions (seeded 2026-11-24: Employee PF, Professional Tax, Canteen Recovery). One
  group-wide list; payroll will reuse it. The offer / salary forms offer only earnings and employer contributions.
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Salary · Setup: View.

### `organization.salaryComponents.create`
- **HTTP:** `POST /api/rpc/organization/salaryComponents/create` · **Code:** `backend/src/modules/organization/salary-components/`
- **Access:** Salary · Setup: Edit (Organization: Edit until 2026-12-19).
- **Scope:** shared by every company - needs Salary · Setup Edit for **all companies** (`403`).
- **Input:** `{ name: string (1-100, unique), kind: 'EARNING' | 'EMPLOYER_CONTRIBUTION' | 'DEDUCTION', displayOrder: number
  (0-999), code?: string | null (capital letters, digits and _, starting with a letter, at most 30; unique),
  enteredMonthly?: boolean (default false), cutForUnpaidDays?: boolean (default true; only used for earnings of the
  breakup), pfWage?: boolean (default false), esiWage?: boolean (default true), taxable?: boolean (default true),
  statutoryRole?: 'PF_EMPLOYEE' | 'ESIC_EMPLOYEE' | 'PROFESSIONAL_TAX' | 'LWF_EMPLOYEE' | 'INCOME_TAX' | 'PF_EMPLOYER' | 'EPS'
  | 'EDLI' | 'ESIC_EMPLOYER' | 'LWF_EMPLOYER' | null (unique), settlementRole?: 'GRATUITY' | 'LEAVE_ENCASHMENT' | 'NOTICE_PAY' |
  'NOTICE_RECOVERY' | null (unique; payroll stage 7), loanRole?: 'DISBURSAL' | 'RECOVERY' | 'INTEREST' | null (payroll
  stage 7), taxRole?: 'HOUSE_RENT_ALLOWANCE' | 'HOUSE_RENT_SALARY' | null (earnings only, never the loan pay-out; payroll
  stage 7, the tax year), wageClassification?: 'WAGE' | 'ADD_BACK' | 'EXCLUDED' | null (earnings only, gratuity and
  loan payouts can only be excluded) }`
- **Returns:** the new component.
- **Errors:** `400` invalid input, `enteredMonthly` on an employer contribution, a statutory role that does not fit
  (employee roles are deductions, employer roles employer contributions; income tax is entered monthly, the others never
  are), or a settlement item that does not fit (entered monthly; the notice recovery a deduction, the others earnings; never
  with a statutory role - also a database check) · `409 CONFLICT` name, code, statutory role or settlement item already
  used.

### `organization.salaryComponents.update`
- **HTTP:** `POST /api/rpc/organization/salaryComponents/update` · **Code:** `backend/src/modules/organization/salary-components/`
- **Access:** Salary · Setup: Edit (Organization: Edit until 2026-12-19).
- **Scope:** shared by every company - needs Salary · Setup Edit for **all companies** (`403`).
- **Input:** `{ id: number, name?, kind?, displayOrder?, isActive?: boolean, code?: string | null, enteredMonthly?:
  boolean, cutForUnpaidDays?: boolean, pfWage?, esiWage?, taxable?, statutoryRole?, settlementRole?, loanRole?, taxRole?, wageClassification? }` (rules as `create`; a change counts
  in a draft pay run the next time its pay is worked out)
- **Returns:** the component.
- **What it does:** changes, or retires / re-activates a component. A retired one stays on the offers that use it but
  cannot be added to an offer. A component cannot change between `DEDUCTION` and the other two kinds (2026-11-24) - the
  earnings and employer contributions sit on salary breakups, a deduction never does. For the same reason
  `enteredMonthly` can be switched only on a deduction; an earning keeps what it was added with (payroll stage 2).
- **Errors:** `400` invalid input, `kind` changed to / from `DEDUCTION`, or `enteredMonthly` changed on an earning / set
  on an employer contribution · `404 NOT_FOUND` unknown id · `409 CONFLICT` name or code already used.

### `organization.salaryStructures.list`
- **HTTP:** `POST /api/rpc/organization/salaryStructures/list` · **Code:** `backend/src/modules/organization/salary-structures/`
- **Access:** any logged-in employee (the offer form lets HR pick a structure - 2026-11-24); `includeInactive: true` needs
  Salary · Setup: View.
- **Scope:** not limited by data access (one list for every company - no one's records).
- **Input (optional):** `{ includeInactive?: boolean }`
- **Returns:** `[{ id, name, joiningType, employmentType, workforceCategory (each null = any), basicComponentId, isActive,
  lines [{ salaryComponentId, method, value (number | null), minimumBase, onlyIfGrossAtMost, salaryComponent {id, name,
  kind, isActive} }] }]` by name; lines in breakup order. `method`: `PERCENT_OF_CTC` / `PERCENT_OF_GROSS` /
  `PERCENT_OF_BASIC` (value = %) · `FIXED` (value = monthly amount) · `BALANCE` (what is left; no value).
- **What it does:** how an offer's salary breakup is worked out from its CTC, one structure per type of employee (the
  user, 2026-11-24 - HR's "CTC Structure" sheet). Seeded: "Regular - White collar" and "Regular - Blue collar" (Regular
  offers: Permanent / Contract) - Basic 50% of gross, HRA 50% and bonus 8.33% of Basic (minimum base 7,000), education
  200 + medical 1,250 (white collar only), employer PF 12% and gratuity 4.81% of Basic, employer ESI 3.25% of the gross
  while the gross is at most 21,000, special allowance the balance; "Trainee" (Consultant & Intern trainees) - the whole
  CTC as stipend.
- **Errors:** `400` invalid input · `403 FORBIDDEN` `includeInactive` without Salary · Setup: View.

### `organization.salaryStructures.create`
- **HTTP:** `POST /api/rpc/organization/salaryStructures/create` · **Code:** `backend/src/modules/organization/salary-structures/`
- **Access:** Salary · Setup: Edit (Organization: Edit until 2026-12-19).
- **Scope:** shared by every company - needs Salary · Setup Edit for **all companies** (`403`).
- **Input:**
  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `name` | string | yes | 1-100, unique |
  | `joiningType` / `employmentType` / `workforceCategory` | enum \| null | no | which offers it is for; empty = any. Two **active** structures never have the same three (`409`) |
  | `basicComponentId` | number \| null | when a line is `PERCENT_OF_BASIC` | one of its lines, not the balance nor itself a "% of Basic" |
  | `lines` | `[{ salaryComponentId, method, value?, minimumBase?, onlyIfGrossAtMost? }]` | yes (1-50) | each component once, active, not a `DEDUCTION`; exactly one `BALANCE`, an earning, with no value / condition; every other line a value (up to 2 decimals; a % at most 100); `minimumBase` only on a percentage |
- **Returns:** the structure (as in `list`).
- **Errors:** `400` the rules above · `403` not for all companies · `409 CONFLICT` name used, or another active structure
  for the same offers.

### `organization.salaryStructures.update`
- **HTTP:** `POST /api/rpc/organization/salaryStructures/update` · **Code:** `backend/src/modules/organization/salary-structures/`
- **Access:** Salary · Setup: Edit (Organization: Edit until 2026-12-19).
- **Scope:** shared by every company - needs Salary · Setup Edit for **all companies** (`403`).
- **Input:** `{ id: number, name?, joiningType?, employmentType?, workforceCategory?, basicComponentId?, lines?, isActive?:
  boolean }` (rules as `create`; `lines` given = the whole new list).
- **What it does:** changes a structure - e.g. HRA from 50% to 40% of Basic. Offers already made keep their amounts; new
  offers use the new rules. Retiring one (`isActive: false`) lets offers of its kind be typed by hand again.
- **Returns:** the structure.
- **Errors:** `400` the rules of `create` · `403` · `404 NOT_FOUND` unknown id · `409 CONFLICT` as `create`.

### `organization.salaryStructures.calculate`
- **HTTP:** `POST /api/rpc/organization/salaryStructures/calculate` · **Code:** `backend/src/modules/organization/salary-structures/`
- **Access:** any logged-in employee (the offer and salary forms).
- **Scope:** not limited by data access - a calculation; it returns no one's records.
- **Input:** `{ annualCtc: int (1 - 240 crore), joiningType, employmentType, workforceCategory }` (the offer's - the
  closest structure is used), or `{ annualCtc, structureId }` (the structure HR chose on the offer in place of the match -
  2026-11-24; an active one), or `{ annualCtc, draft: { basicComponentId?, lines } }` (a structure being edited - its live
  example).
- **Returns:** `{ structure: { id, name } | null, monthlyCtc, balanceComponentId (the BALANCE line's component, or null),
  lines: [{ salaryComponentId, monthlyAmount }] }` -
  `monthlyCtc` = annualCtc / 12 to the paisa; the lines add up to it exactly. No structure for the offer: `structure:
  null, lines: []` (HR types the breakup).
- **What it does:** picks the active structure closest to the offer (a given employment type counts most, then the joining
  type, then the category), works out the Monthly Gross from the CTC less the employer contributions, drops a line whose
  "only if the gross is at most" fails (ESIC above 21,000) and works it out again, rounds every line to the paisa - never to
  the rupee (the user, 2026-11-24: stored paise can be shown rounded later, rounded amounts cannot be undone) - the "% of
  Basic" ones from the Basic so rounded, and gives the balance line what is left.
- **Errors:** `400` invalid input, a draft breaking the rules of `create`, or a CTC too low for the structure (its other
  lines come to more than the monthly CTC) · `404 NOT_FOUND` `structureId` unknown or retired.

---

## letterTemplates

The wording of the letters the system writes, by `kind` (2026-11-16): to candidates - `LETTER_OF_INTENT`,
`OFFER_LETTER` (`candidates.send`); to employees - `APPOINTMENT_LETTER` (issued automatically on the joining day),
`CONFIRMATION_LETTER`, `EXPERIENCE_LETTER`, `RELIEVING_LETTER`, `SALARY_CERTIFICATE` (`employeeLetters.issue`), `CTC_STATEMENT`
(B3, 2026-12-10 - `payroll.ctcStatements.*`: the salary in force and the tax year's paid figures, blocks `ctc_table` and
`paid_table`, numbered RML/CTC/<year>/0001). Each kind has its own fields
and blocks (`letterTemplates.kinds`). HR edits it on the "Letter templates" pages (`/letter-templates/<id>`) in a page-like editor (TipTap). A
template is a complete letter: wording **and letterhead** (header, footer, stamp + signature images -
`letterTemplates.uploadImage`; the footer is optional since 2026-12-14), e.g. "RML offer letter". HR picks the template when sending an offer
(`candidates.send`); its `joiningType` only pre-selects it, and any number of templates can be active. Seeded with the
wording of the RML appointment letter (Oct 2025). Letters already sent never change (stored as PDFs).

**The letter document** (`body`): the editor's rich-text JSON (TipTap shape `{ type, attrs?, content?, text?, marks? }`).
Allowed nodes: `doc`, `paragraph` (`attrs.textAlign` left / center / right / justify), `text` (marks `bold`, `italic`,
`underline`, and `textStyle` with `attrs.fontFamily` one of the WordCraft open fonts `Carlito`, `Caladea`, `Arimo`, `Tinos`,
`Cousine`, `Inter`, `"Source Sans 3"`, `"Source Serif 4"`, `"JetBrains Mono"` (quoted as stored) and `attrs.fontSize`
1 - 400 pt with at most one decimal, e.g. `10.7pt` - without them the default Roboto 10 pt; only Roboto prints ₹), `hardBreak`, `orderedList` / `bulletList` / `listItem` (a list inside an item = sub-points 4.1, 4.2),
`splitLine` (two paragraphs on one line, left and right - e.g. Ref ... Date), `pageBreak`, `field` (`attrs.name`: a
value for the selected kind, list in `placeholders`) and `letterBlock` (`attrs.name`: `ctc_table` the Annexure-I salary breakup,
`signature` the company's stamp + signature - list in `blocks`; employment stages, 2026-12-12: the offer letter and the
Letter of Intent also `stage_pay_table` - each stage's pay - and `confirmed_ctc_table` - the confirmed pay's breakup - and the
fields `training_months`, `notice_training`, `training_/probation_/confirmed_monthly_ctc` and `..._annual_ctc` and
`probation_pay_percent` (probation pay / confirmed pay, worked out) and `probation_withheld_percent` (100 less it - Reach
Dredging's LOI, 2026-12-13); the LOI also the probation, notice, monthly CTC,
performance pay and `ctc_table`, as HR's own LOIs print them; both also `position` (2026-12-14) - the approved vacancy's
position (Organization › Positions), next to the designation chosen on the offer: a template printing it stops with "The
letter needs: Position" when the vacancy has none). Anything else is refused (`400`). A field marked
`optional` with no value takes its line out, except when a payslip line contains multiple fields.
There the missing optional value prints as a dash so the other fields remain visible.
Pay and leave tables repeat headings across pages and keep individual rows together.
An unknown font or size is refused (`400`); any other empty field stops the letter with "The letter
needs: ...". Templates saved before the editor existed held text with `{{placeholders}}`; they are converted when read
and stored as a document when saved again. A table (the salary table) is kept on one page - if it does not fit below
the text it starts on the next page. Layout: `backend/src/core/pdf/letter-pdf.ts`.

### `letterTemplates.list`
- **HTTP:** `POST /api/rpc/letterTemplates/list` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: View.
- **Scope:** shared templates are visible with Letter templates View; company-bound templates need that area covering the whole owner company. Outside-company details return `404`.
- **Input:** none
- **What it does:** returns `companyId` and `company { id, code, name }` (null for shared) alongside the fields below; filters company-owned templates by active-role access.
- **Returns:** `[{ id, kind, joiningType, name, images { header, footer, signature }, imageIds { header, footer,
  signature }, ready, isActive, updatedAt, updatedBy, placeholders: [{ name, label, optional? }], blocks: [{ name,
  label, example }] }]` (without the letter), by kind and name. `images` says which letterhead images the template has
  (booleans), `imageIds` which ones (`null` = none; show one with `letterTemplates.image`); `missing` (2026-12-14):
  `('HEADER' | 'SIGNATURE')[]`, what keeps it from being ready - the page's badge names it ("Stamp + signature missing"); `ready` = a stamp + signature plus a custom header or the owner company logo (offers
  can be sent with it; the footer is optional - the user, 2026-12-14, replacing "footer and signature") - always true for a `PAYSLIP` template, which needs no letterhead (payroll stage 6, 2026-11-27). This flag describes letterhead readiness; payslip preview/release separately require an Earnings and deductions block and Net pay field.
  `example` is, for a table block (`ctc_table`; a payslip's `employee_details`, `pay_table`, `leave_table`), the example table the preview PDF prints -
  `{ kind: 'table', widths: (points | '*')[], rows: [[{ text, bold?, align?, colSpan?, shaded? }]] }` - so the editor
  can show it on the page; `null` for other blocks.
- **Errors:** `403 FORBIDDEN`.

### `letterTemplates.kinds`
- **HTTP:** `POST /api/rpc/letterTemplates/kinds` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: View.
- **Scope:** not limited by data access.
- **Input:** none
- **Returns:** `[{ kind, placeholders: [{ name, label, optional? }], blocks: [{ name, label, example }] }]` - every kind
  of letter with the fields and blocks its templates may use (as in `list`). `PAYSLIP` (payroll stage 6, 2026-11-27):
  the pay month and period (also `pay_from`, `pay_to`), company and address, the employee's details, days, bank account and PAN in full, UAN, PF
  and ESIC numbers, totals, net pay in figures and words; blocks `employee_details`, `pay_table`, `leave_table` - no
  signature block. The payslip catalog also includes `monthly_earnings` (sum of monthly amounts shown in the
  earnings table) and `loan_deductions` (total of loan-linked deduction lines, already included in total deductions).
- **2026-12-22 (the user - HR's consultant agreement typed "Contract Duration: Eleven (11) months"):** offers, LOIs and
  employee letters have `contract_duration` - joining date to contract end date, both days included, in whole calendar
  months then the days left, written as HR does: "Eleven (11) months", "Twelve (12) months and Fifteen (15) days".
  Required on an offer / LOI ("The letter needs: Contract duration" without a contract end date), optional on an
  employee letter (its line left out). Nothing stored - worked out from the two dates.
  The same fields are available through list, get, create, update and preview.
- **What it does:** what the editor offers for a new template of a kind (`/letter-templates/new?kind=...`).
- **Errors:** `403 FORBIDDEN`.

### `letterTemplates.get`
- **HTTP:** `POST /api/rpc/letterTemplates/get` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: View.
- **Scope:** shared templates are visible with Letter templates View; company-bound templates need that area covering the whole owner company. Outside-company details return `404`.
- **Input:** `{ id: number }`
- **What it does:** returns `companyId` and `company { id, code, name }` (null for shared) alongside the fields below; filters company-owned templates by active-role access.
- **Returns:** `{ id, kind, joiningType, name, body (the letter document), images, imageIds, ready, isActive, createdAt,
  createdBy, updatedAt, updatedBy, placeholders, blocks }` (`images` / `imageIds` and `blocks` with their `example`, as
  in `list`)
- **Errors:** `400` invalid input · `404 NOT_FOUND`.

### `letterTemplates.create`
- **HTTP:** `POST /api/rpc/letterTemplates/create` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: Edit.
- **Scope:** shared templates need group-wide Letter templates Edit; company-bound templates need Edit for the whole company. Ownership is immutable after creation to keep concurrent document issuance in the original company.
- **Input:** `{ kind: LetterKind, joiningType?: JoiningType, name: string (1-100, unique), body: letter document
  (not empty), imageIds?: { header?: number, footer?: number, signature?: number } }` - letterhead images picked from
  the ones uploaded before (`letterTemplates.images`); each must be of its part and pass the retained-artwork
  structure/pixel-stream checks before selection.
- **Returns:** the template (shape of `get`), active.
- **Errors:** `400` invalid input (an unknown node / mark, an empty letter), a field / block the letter kind does not
  have ("Unknown fields in the letter: ..."), a picked image of another part, or damaged/unsupported picked artwork · `404 NOT_FOUND` unknown image ·
  `409 CONFLICT` name already used.

- **Company ownership (2026-12-01):** optional nullable `companyId`; null is shared, omitted on update preserves the current owner. Changing ownership after creation returns `409`, even before use, so concurrent document issuance cannot race a reassignment; create a separate template instead.

### `letterTemplates.update`
- **HTTP:** `POST /api/rpc/letterTemplates/update` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: Edit.
- **Scope:** shared templates need group-wide Letter templates Edit; company-bound templates need Edit for the whole company. Ownership is immutable after creation to keep concurrent document issuance in the original company.
- **Input:** `{ id: number, joiningType?: JoiningType | null, name?, body?, isActive?: boolean }` (rules as `create`;
  `joiningType: null` = suggested for none)
- **Returns:** the template.
- **What it does:** changes the wording / name / joining type, or retires / re-activates it. Applies to letters sent
  from now on.
- **Errors:** as `create` · `404 NOT_FOUND`.

- **Company ownership (2026-12-01):** optional nullable `companyId`; null is shared, omitted on update preserves the current owner. Changing ownership after creation returns `409`, even before use, so concurrent document issuance cannot race a reassignment; create a separate template instead.

### `letterTemplates.preview`
- **HTTP:** `POST /api/rpc/letterTemplates/preview` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: View.
- **Scope:** shared templates are visible with Letter templates View; company-bound templates need that area covering the whole owner company. Outside-company details return `404`.
- **Input:** `{ kind: LetterKind, body: letter document, id?: number, imageIds?: { header?, footer?, signature? } }`
- **Returns:** a PDF file.
- **What it does:** the given (possibly unsaved) wording filled with example values, on the letterhead of template
  `id` when given - the template being edited - or, for a template not created yet, on the images picked for it
  (`imageIds`). Missing images are left out; a grey note stands in for the signature. Nothing is stored.
  Preview names are Demo Employee or Demo Candidate. The default payslip header fits the logo within 126 × 68 pt.
  Selected artwork (including retained images and default company logos) is validated before PDF rendering; damaged
  image data returns a recoverable error instead of entering the asynchronous PNG decoder.
- **Errors:** `400` invalid input or an unknown field / block (as `create`) · `404 NOT_FOUND` unknown template or
  image · `400` damaged/unsupported document image (upload valid artwork again).

### `letterTemplates.uploadImage`
- **HTTP:** `POST /api/rpc/letterTemplates/uploadImage` (multipart) · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: Edit.
- **Scope:** shared templates need group-wide Letter templates Edit; company-bound templates need Edit for the whole company. Ownership is immutable after creation to keep concurrent document issuance in the original company.
- **Input:** `{ id: number, part: 'HEADER' | 'FOOTER' | 'SIGNATURE', file: File }` - PNG or JPG (checked from the
  content), up to 2 MB. Image structure is checked before storage; PNG compressed pixel streams and row filters
  are validated. Maximum 16 million pixels; PNG inflated scanlines at most 64 MiB. Interlaced PNGs under five pixels
  wide are unsupported by the renderer; re-export without interlacing.
- **Returns:** the template (shape of `get`).
- **What it does:** stores one image of the template's letterhead, cut from the printed letterhead: `HEADER` (top of
  every page - logo, registered office, CIN), `FOOTER` (bottom of every page - e.g. factory address), `SIGNATURE`
  (the authorised signatory's stamp + signature, printed at the signature block). It becomes the template's image of
  that part; the previous one is **kept** (never erased - decided 2026-11-13) and can be picked again with `setImage`.
  Each upload is a new letterhead image (`letterTemplates.images`), stored as
  `letter-templates/<template id>-<name>/<part>/<date>_<random>.<ext>`. Offers can be sent with the template once all
  three are there.
- **Errors:** `400` invalid input, empty / too big, not PNG / JPG, or damaged/unsupported image data · `404 NOT_FOUND` unknown template.

### `letterTemplates.setImage`
- **HTTP:** `POST /api/rpc/letterTemplates/setImage` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: Edit.
- **Scope:** shared templates need group-wide Letter templates Edit; company-bound templates need Edit for the whole company. Ownership is immutable after creation to keep concurrent document issuance in the original company.
- **Input:** `{ id: number, part: 'HEADER' | 'FOOTER' | 'SIGNATURE', imageId: number }`
- **Returns:** the template (shape of `get`).
- **What it does:** uses a letterhead image uploaded before (for this or another template) as the template's image of
  that part. One image can serve several templates; the image it replaces is kept. Retained artwork is validated
  before selection; damaged images must be uploaded again.
- **Errors:** `400` invalid input, wrong image part, or damaged/unsupported image data · `404 NOT_FOUND` unknown template or image.

- **Revert/remove (2026-12-01):** `imageId` accepts null to clear the selected part without deleting its retained asset. Clearing HEADER restores company default branding. The same owner-company/shared edit gates apply.

### `letterTemplates.images`
- **HTTP:** `POST /api/rpc/letterTemplates/images` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: View.
- **Scope:** not limited by data access.
- **Input:** `{ part: 'HEADER' | 'FOOTER' | 'SIGNATURE' }`
- **Returns:** `[{ id, part, fileName, mimeType, createdAt, uploadedBy, usedBy: [{ id, name }] }]`, newest first -
  `uploadedBy` is a person (`System` for images from before 2026-11-13), `usedBy` the templates using it.
- **What it does:** every image uploaded for that part of a letterhead, for any template - to pick one for a template
  (`setImage`, or `create` with `imageIds`).
- **Errors:** `400` invalid input.

- **Company ownership (2026-12-01):** catalogue assets remain shared; `usedBy` includes only shared templates or company templates the active role may read.

### `letterTemplates.image`
- **HTTP:** `POST /api/rpc/letterTemplates/image` · **Code:** `backend/src/modules/letter-templates/`
- **Access:** Letter templates: View.
- **Scope:** not limited by data access.
- **Input:** `{ imageId: number }` - from a template's `imageIds` or `letterTemplates.images`.
- **Returns:** the image file (its uploaded name and type).
- **Errors:** `400` invalid input · `404 NOT_FOUND` unknown image.

## changeHistory

### `changeHistory.list`
- **Income-tax declaration values (2026-12-04):** TaxClaim / TaxRentClaim / TaxRegimeChoice / TaxProof values additionally require Payroll View covering the employee's whole company (a plant-level row never counts; on the whole history: for all companies) - as the declarations themselves. The landlord's PAN is always "(secret)".
- **Lifecycle audit values (2026-11-30):** SeparationCase/company exit policy/rule values additionally require EXIT_MANAGEMENT; clearance values require EXIT_CLEARANCE. Probation review values require PROBATION_REVIEWS, and proposed salary fields/lines require SALARY. Existing history scope checks still apply.
- **HTTP:** `POST /api/rpc/changeHistory/list` · **Code:** `backend/src/modules/change-history/`
- **Access:** Change history: View (checked in the service) - also for one employee's history (`employeeCode`, the profile's
  History tab): Employees View no longer shows it, nor is it shown to the employee themselves (2026-11-21).
- **Scope:** the whole history: Change history View for **all companies** (`403`); one employee's history (`employeeCode`): Change history View covering the employee (else nothing found); a value of a part with its own area (salary, IDs...) only with that area covering the employee (on the whole history: for all companies).
- **Input (optional):**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `from`, `to` | Date | no | calendar days, both included |
  | `actorCode` | string | no | who made the changes (employee code) |
  | `employeeCode` | string | no | whose records (employee code) - their records and their sign-ins |
  | `candidateId` | number | no | a candidate's records |
  | `model` | string | no | the kind of record, as in `models` of the answer (e.g. `Employee`) |
  | `action` | `CREATE` \| `UPDATE` \| `DELETE` \| `SIGN_IN` \| `SIGN_IN_FAILED` \| `SIGN_OUT` | no | |
  | `page` | number | no | 1 = first page (default) |
  | `pageSize` | number | no | 1-100, default 50 |

- **Returns:** `{ items: [{ id, at, action, by (person - "Candidate (online)" for the candidate's own pages, "System"
  for scripts and failed sign-ins), source (the API, e.g. "employees.update", or "script:<name>"), model, modelLabel
  (e.g. "Employee", "Login"), recordId, employee (person whose record it is, or null), candidateId, changes: [{ field,
  label (in words, e.g. "Date of joining"), before, after }], details (sign-ins: { employeeCode, reason }), ip }],
  total, page, pageSize, models: [{ value, label }] }`, newest first. Ids are shown as names (company, work location,
  department, designation, grade, plant, cost centre, salary component, role, people); dates as ISO text.
  Values that need an access of their own are `"(hidden)"` without it: employees' salaries (Employee · Salary), health
  data (Employee · Medical), a candidate's offered pay (Onboarding), and (2026-11-16) an employee's personal
  columns, addresses, contacts, education, family and nominees (Employee · Personal), IDs, bank and PF / ESIC
  (Employee · IDs, bank & statutory), documents (Employee · Documents & letters).
- **Payroll values (2026-12-09):** Payroll values in Change history and its Excel export require whole-company View in the owning area. Opening tax
  balances require Payroll and Salary, monthly inputs and loan records require Payroll, and payment batches, amounts and
  holds require Payroll payments. Loan approval summaries follow Payroll scope. When the owner company cannot be resolved,
  the applicable permissions must cover the whole group. Restricted values are masked and private details omitted.
- **What it does:** the change history (phase 2, 2026-11-16) - recorded by `core/audit` for every change, never
  changed or deleted.
- **Errors:** `400` invalid input · `403` (see Access). An unknown employee code finds nothing.

### `changeHistory.verify`
- **HTTP:** `POST /api/rpc/changeHistory/verify` · **Code:** `backend/src/modules/change-history/`
- **Access:** Change history: View.
- **Scope:** the whole history - needs Change history View for **all companies** (`403`).
- **Input:** none.
- **Returns:** `{ ok, checked, brokenAt: { id, at } | null }`
- **What it does:** walks the hash chain from the first entry: each entry's fingerprint (SHA-256 of its content and the
  entry before's fingerprint) must match. An entry changed or removed directly in the database breaks the chain there
  (`brokenAt`). (Removing the very last entries leaves no trace in the chain - the database's own backups cover that.)
- **Errors:** `403` (see Access).

---

## employeeLetters

Letters issued to an employee (2026-11-16): `APPOINTMENT_LETTER` (issued on the joining day from the template HR picks in
`candidates.joining.complete`, 2026-12-14), `CONFIRMATION_LETTER`, `EXPERIENCE_LETTER`, `RELIEVING_LETTER`, `SALARY_CERTIFICATE` (on
the employee's request, e.g. for a bank loan - it states the salary in effect with its breakup) (HR for now; later the
experience and relieving letters follow the resignation module's approvals). Written from a template of that kind
(`letterTemplates.*`) with the employee's details (and, for the appointment letter, the current salary breakup),
numbered `<e-code prefix>/<APPT|CONF|EXP|REL|SAL>/<year>/<0001>`, stored as `employees/<code>/<KIND>/<date>_<random>.pdf`
with its SHA-256 - kept exactly as issued - and e-mailed to the work e-mail, else the personal one. Seen on the
profile's Letters tab (and on one's own `/ess/me`).


### `changeHistory.export`
- **Lifecycle audit values (2026-11-30):** SeparationCase/company exit policy/rule values additionally require EXIT_MANAGEMENT; clearance values require EXIT_CLEARANCE. Probation review values require PROBATION_REVIEWS, and proposed salary fields/lines require SALARY. Existing history scope checks still apply.
- **Report presentation (2026-11-30):** filter notes now use readable statuses, dates, scope and selected placement names/codes instead of serialized request JSON. Existing access, row scope, columns and limits are retained.
- **HTTP:** `POST /api/rpc/changeHistory/export` · **Code:** `backend/src/modules/change-history/`
- **Access:** as `changeHistory.list`.
- **Scope:** as `changeHistory.list`.
- **Input (optional):** the filters of `changeHistory.list` (`from`, `to`, `actorCode`, `employeeCode`, `candidateId`,
  `model`, `action`) - no paging.
- **Returns:** a file `change-history-YYYY-MM-DD.xlsx` - the matching entries, newest first (up to 20 000), one row per
  changed field: when (server time), what, who, record, record id, whose, field, before, after, the API that made it.
  Values the caller may not see are "(hidden)", as on the page.
- **What it does:** the change history as an Excel file (2026-11-16, inspired by the old HRMS's download).
- **Errors:** `400` · `403`.
- **Review format (2026-11-24):** shared Excel review-report formatting and separate Review notes sheet described above; existing data columns and authorization retained. More than 20,000 matching records returns `400 BAD_REQUEST` with instructions to narrow filters; no silently truncated workbook.

### `employeeLetters.list`
- **HTTP:** `POST /api/rpc/employeeLetters/list` · **Code:** `backend/src/modules/employee-letters/`
- **Access:** own record: any logged-in employee; someone else's: Employee · Directory & job: View + Employee · Documents & letters:
  View (checked in the service).
- **Scope:** one's own record; anyone else's: Employee · Documents & letters View and Employee · Directory & job View covering the employee (else `404`).
- **Input:** `{ employeeCode: string }`
- **Returns:** `[{ id, kind, letterNumber, letterDate, lastWorkingDay, sha256, issuedAt, issuedBy (person), emailedTo }]`,
  newest first (`emailedTo` null: no address, or the e-mail failed). A CTC statement (B3, 2026-12-10) of someone else is
  listed only with Salary View covering them as well (it shows the salary); one's own always.
- **Errors:** `400` · `403 FORBIDDEN` · `404 NOT_FOUND` unknown employee.

### `employeeLetters.download`
- **HTTP:** `POST /api/rpc/employeeLetters/download` · **Code:** `backend/src/modules/employee-letters/`
- **Access:** as `list` (the letter's employee).
- **Scope:** one's own letter; anyone else's: Employee · Documents & letters View and Employee · Directory & job View covering the employee (else `404`).
- **Input:** `{ id: number }`
- **Returns:** the PDF exactly as issued ("Appointment letter RML-APPT-2026-0001.pdf").
- **Does:** a CTC statement (B3) of someone else also needs Salary View covering them - without it `404`, as in `list`.
- **Errors:** `400` · `403 FORBIDDEN` · `404 NOT_FOUND`.

### `employeeLetters.templates`
- **HTTP:** `POST /api/rpc/employeeLetters/templates` · **Code:** `backend/src/modules/employee-letters/`
- **Access:** Employee · Directory & job: View + Employee · Documents & letters: Edit.
- **Scope:** Employee · Documents & letters Edit covering the employee (`404` outside the data access).
- **Input:** `{ employeeCode: string, kind: 'APPOINTMENT_LETTER' | 'CONFIRMATION_LETTER' | 'EXPERIENCE_LETTER' | 'RELIEVING_LETTER' | 'SALARY_CERTIFICATE' }`
- **Returns:** `{ templates: [{ id, name, joiningType, ready }], suggestedId }` - as `candidates.offerLetters.templates`,
  for the employee's joining type.
- **Errors:** `400` · `403` · `404 NOT_FOUND`.

### `employeeLetters.preview`
- **HTTP:** `POST /api/rpc/employeeLetters/preview` · **Code:** `backend/src/modules/employee-letters/`
- **Access:** Employee · Directory & job: View + Employee · Documents & letters: Edit.
- **Scope:** Employee · Documents & letters Edit covering the employee (`404` outside the data access).
- **Input:** `{ employeeCode: string, kind: (as templates), templateId: number, letterDate?: Date (default today),
  lastWorkingDay?: Date (experience / relieving: required) }`
- **Returns:** a PDF - the letter as `issue` would write it now (number "(given when issued)"). Nothing is stored.
- **Errors:** as `issue`.
- **2026-12-02:** Lifecycle relieving/experience previews require HR-finalised case and its exact approved LWD; historical no-case HR previews remain available.
- **2026-12-14 (HR's appointment and confirmation letters):** an appointment letter also fills `probation_months` (from the
  probation start - the joining, or the day after a trainee's training end - to its planned end), `position`, `email`
  (work, else personal), `permanent_address`, `salary_from`, `currency` (the salary's, e.g. "USD" - amounts print as plain
  numbers, so an overseas letter writes it before them) and the stages' fields and tables (`training_months`,
  `notice_training`, the training / probation / confirmed CTC, `probation_pay_percent`, `probation_withheld_percent`,
  `stage_pay_table`, `confirmed_ctc_table` - from the salary in force and the employee's planned stage pay, as an offer
  does); a confirmation letter fills the salary fields, `salary_from` and `ctc_table` from the salary in force on its
  `letterDate` (the confirmation date when a probation review issues it - HR's "with salary revision"). On an appointment
  letter the notice periods are required (they are clauses of HR's letter): one not recorded stops it with "The letter
  needs: ..." instead of dropping the clause.

### `employeeLetters.issue`
- **HTTP:** `POST /api/rpc/employeeLetters/issue` · **Code:** `backend/src/modules/employee-letters/`
- **Access:** Employee · Directory & job: View + Employee · Documents & letters: Edit.
- **Scope:** Employee · Documents & letters Edit covering the employee (`404` outside the data access).
- **Input:** as `preview`.
- **Returns:** the letter (shape of `list`), with `emailedTo`.
- **What it does:** in one transaction gives the next letter number, writes the PDF, stores it and records the letter;
  then e-mails it with the PDF attached (a mail failure does not undo the letter - `emailedTo` stays null; so does an
  e-mail only saved in the outbox folder when there is no mail server - 2026-11-23).
- **Errors:** `400` the template is not of this kind / retired / has no complete letterhead, "The letter needs: ..."
  (missing details, e.g. the designation), a confirmation letter without the employee's confirmation date, an
  experience / relieving letter without `lastWorkingDay` or with one before the date of joining, an appointment letter or
  salary certificate without a salary on record · `403` · `404 NOT_FOUND` employee or template.
- **2026-12-02:** Lifecycle relieving/experience issuance requires HR-finalised case and its exact approved LWD; no automatic exit letter without a ready matching-company template. Historical no-case HR issuance remains available.


---

## joiningTasks

The tasks other teams do for a new employee (2026-11-16 - the old HRMS's "stakeholder tasks"): e-mail ID, laptop, ID
card... HR keeps the **task list** (`types.*`, Onboarding: Edit): name, team, due days after joining, the joining types
it is for, and a **default person**. On the joining day each active type for the employee's joining type becomes a
**task** given to one person - the one HR picked in the joining dialog, else the default (decided 2026-11-16: an IT
person must not get HR's tasks). Only people with "Joining tasks: Edit" can be given tasks. Each person sees their own
tasks (My tasks) and marks them done; HR (Onboarding) sees every task, gives a task to someone else and can mark any
done. Every morning (worker job `joiningTasks.remindDueTasks`, 09:00) each person is e-mailed their tasks due today or
overdue; tasks given to nobody go to Onboarding: Edit. A task keeps its name, team, kind, due date and person when the list
changes later.

**Tasks with details (the user, 2026-12-17).** A task type's `kind` says what marking its task done records:
`GENERAL` - a tick and an optional note (every task before); `ASSET` - ONE unit of the asset stock, of a category the
type names by code (`assetCategoryCodes`, e.g. LAPTOP / DESKTOP, an access card - a company's own category with the same
code is the same item), is issued to the employee; `WORK_EMAIL` - the address IT made is saved as the employee's work
e-mail. **A unit is handed over with the asset stock's own authority, nothing new:** the caller's active role manages the
unit's category, with Assets Edit over its store and covering the employee (as `assets.issue`) - so an ASSET type's team
must be the role managing its categories, the task is offered only to people whose same role gives Assets Edit covering
the employee, and Onboarding Edit alone ("HR marks any task done") does not complete it. The custody record and "done"
are saved in one transaction. **The work e-mail is saved only through the task, and only while the employee has none** -
its person needs no Employees Edit, gets no other way to change the record, and cannot replace an address (that stays
with Employees Edit). A task the employee does not need after all is closed as **not needed**
with a compulsory reason (`markNotNeeded`). A task is open until it is done or not needed; the morning reminder and
"overdue" count open tasks only.

**Task shape:** `{ id, name, team, description, kind, dueDate, doneAt, notNeededAt, note, createdAt, roleId, overdue,
assignedTo (person or null), doneBy (person or null), notNeededBy (person or null), assetCategories ([{ code, name |
null }] for an ASSET task - what its type takes now; else null), asset ({ assignmentId, assetId, assetTag, serialNumber,
brand, model, category, issuedAt, returnedAt, writtenOffAt } - the unit an ASSET task handed over, read from the asset
stock; else null), workEmail (a WORK_EMAIL task: the employee's work e-mail now; else null), employee { employeeCode,
name, dateOfJoining, status, company (code), department, designation } }`. `note`: the doer's note, or the reason it
was not needed.

### `joiningTasks.types.list`
- **HTTP:** `POST /api/rpc/joiningTasks/types/list` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Joining task types: View (its own area since 2026-11-21) - the whole list; or Onboarding: Edit - the active
  types only, for the joining dialog (checked in the service). Not those who only do tasks with "Joining tasks".
- **Scope:** not limited by data access (one list for every company).
- **Input:** `{ includeInactive?: boolean }` (optional) - the retired ones too; only with Joining task types: View.
- **Returns:** `[{ id, name, role: { id, name }, team, description, kind, assetCategories: [{ code, name | null }], dueDays,
  joiningTypes, isActive, defaultAssignee (person or null) }]` by due days, then name (`joiningTypes` empty = every joining
  type; `team` = the role's name, 2026-11-20 - the manual order was removed). `kind` and `assetCategories` (2026-12-17):
  what marking the task done records, and for `ASSET` the categories the unit may come from - `name` null when no active
  asset category has that code any more.
- **Errors:** `403`.

### `joiningTasks.types.assetCategories`
- **HTTP:** `POST /api/rpc/joiningTasks/types/assetCategories` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Joining task types: View.
- **Scope:** not limited by data access - asset category definitions (codes, names, the roles managing them), no people
  and no units.
- **Input:** none.
- **Returns:** `[{ code, name, managingRoles: [{ id, name }] }]` by name - the active asset categories, one entry per
  code (a company's own category with the same code is the same item; the shared category's name, the managing roles of
  every row with that code).
- **What it does:** what the task list's form offers for a task that hands over a unit from stock (2026-12-17). The page
  keeping the task list needs no Assets access for it.
- **Errors:** `403`.

### `joiningTasks.types.create`
- **HTTP:** `POST /api/rpc/joiningTasks/types/create` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Joining task types: Edit (2026-11-21; was Onboarding: Edit).
- **Scope:** shared by every company - needs Joining task types Edit for **all companies** (`403`).
- **Input:** `{ name: string (1-100, unique), roleId: number, description?: string (≤1000) | null, kind?: 'GENERAL' |
  'ASSET' | 'WORK_EMAIL' (default GENERAL), assetCategoryCodes?: string[] (≤10 codes, each ≤30, upper-cased; default []),
  dueDays: 0-365, joiningTypes?: JoiningType[] (default []), defaultAssigneeCode?: string | null }` - `roleId` the team: a
  role that gives "Joining tasks: Edit" (2026-11-20); the default person a holder of that role. `kind` (2026-12-17): what
  marking the task done records. `ASSET` needs at least one `assetCategoryCodes`, each an active asset category **managed
  by the team's role** (only that role can issue its units), and a default person whose same role gives Assets Edit;
  any other kind takes no codes.
- **Returns:** the type (shape of `list`).
- **Errors:** `400` invalid input, the role does not give "Joining tasks: Edit", the default person does not hold it (or,
  for a unit from stock, cannot issue it), no category for an ASSET task, a code no active asset category has, a category
  the team's role does not manage, or codes on a task of another kind · `409 CONFLICT` name already used.

### `joiningTasks.types.update`
- **HTTP:** `POST /api/rpc/joiningTasks/types/update` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Joining task types: Edit (2026-11-21; was Onboarding: Edit).
- **Scope:** shared by every company - needs Joining task types Edit for **all companies** (`403`).
- **Input:** `{ id, ...the fields of create (each optional), isActive?: boolean }` - only the fields sent change;
  `defaultAssigneeCode: null` removes the default person. A new `roleId` keeps the default person only if they hold the
  new role (else send another one, or `null`). A new `roleId`, `kind` or `assetCategoryCodes` is checked together
  with the rest as in `create` (the team must manage what is handed over); a `kind` other than `ASSET` drops the
  categories.
- **Returns:** the type. Applies to employees joining from then on - a task already made keeps its kind, but an open
  ASSET task takes the categories its type names now.
- **Errors:** as `create`, or a new team the default person is not in · `404 NOT_FOUND`.

### `joiningTasks.assignees`
- **HTTP:** `POST /api/rpc/joiningTasks/assignees` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Onboarding: View, or Joining task types: View (the task type form, 2026-11-21) - checked in the service.
- **Scope:** not limited by data access (the teams and their people for the task forms); with `placement`, only the people
  whose data access on that role covers it - assigning checks the same again.
- **Input:** `{ placement?: { companyId: number, plantId: number, departmentId: number | null } }` (optional) - a new
  employee's place (the joining dialog).
- **Returns:** `[{ id, name, people: [{ id, employeeCode, name, issuesAssets }] }]` - the teams: every role that gives
  "Joining tasks: Edit" (2026-11-20), each with its holders who can log in, by name. `issuesAssets` (2026-12-17): the same
  role also gives the person "IT & workplace assets: Edit" (covering the `placement` when one is sent) - a task that hands
  over a unit from stock goes only to them.
- **Errors:** `400` · `403`.

### `joiningTasks.list`
- **HTTP:** `POST /api/rpc/joiningTasks/list` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** `scope: MINE` - Joining tasks: View; `scope: ALL` - Onboarding: View (checked in the service).
- **Scope:** all tasks: of new employees inside the caller's Onboarding View data access; mine: inside the caller's Joining tasks View data access.
- **Input:** `{ scope?: 'MINE' | 'ALL' (default MINE), status?: 'OPEN' | 'DONE' (default OPEN), team?: string, search?: string (≤100) }`
- **Returns:** `{ items: Task[], teams: [{ team, open }] }` - open tasks oldest due first (up to 1000) or, for `DONE`, the
  latest 200 closed - done or not needed (2026-12-17), the last closed first (a task has `team` - the role's name when it
  was made - and `roleId`, its type's role now, or null); `search` matches the employee code or name; `teams` the teams
  with open tasks (of the same scope).
- **Errors:** `400` · `403`.

### `joiningTasks.forEmployee`
- **HTTP:** `POST /api/rpc/joiningTasks/forEmployee` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** own record; someone else's: Employee · Directory & job: View (checked in the service).
- **Scope:** one's own record, or Employee · Directory & job View covering the employee (else `404`).
- **Input:** `{ employeeCode: string }`
- **Returns:** `Task[]` by due date (the profile's Record tab) - with the unit a task handed over and the work e-mail it
  saved (2026-12-17).
- **Errors:** `400` · `403` · `404 NOT_FOUND`.

### `joiningTasks.createForEmployee`
- **HTTP:** `POST /api/rpc/joiningTasks/createForEmployee` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the employee (else `404`).
- **Input:** `{ employeeCode: string }`
- **Returns:** `{ made }` - how many tasks were made.
- **What it does:** for an employee who did not join through onboarding (added directly): the tasks of their joining
  type, due from their date of joining, each given to the type's default person if they still hold its role covering the
  employee (and, for a unit from stock, can issue to them - 2026-12-17), else nobody yet (HR gives it on Joining tasks -
  not checked as strictly as the joining day). Once only.
- **Errors:** `400` no active task type for the joining type · `404 NOT_FOUND` · `409 CONFLICT` the employee already has
  joining tasks.

### `joiningTasks.complete`
- **HTTP:** `POST /api/rpc/joiningTasks/complete` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** the person the task is given to (with Joining tasks: Edit), or Onboarding: Edit (checked in the service). A
  task that hands over a unit from stock **also** needs the asset stock's authority (below) - Onboarding Edit alone does
  not complete it.
- **Scope:** the person it is given to, with Joining tasks Edit covering the new employee - or Onboarding Edit covering
  them. An `ASSET` task also follows `assets.issue`: the caller's active role is the managing role of the unit's category
  (or active Super Admin), with Assets Edit over the unit's whole store (company / plant) and Assets Edit covering the
  employee. A `WORK_EMAIL` task writes that one employee's work e-mail - the only write to an employee's record allowed
  without Employees Edit, only through this task, and only while the employee has no work e-mail (the user, 2026-12-17).
- **Input:** `{ id: number, note?: string (≤500) | null, assetId?: number, workEmail?: string (e-mail) }` - `note` left out
  keeps the note the task already has (one kept by an undo, 2026-11-21); `null` clears it. By the task's kind
  (2026-12-17): `assetId` - the unit handed over - compulsory for an `ASSET` task; `workEmail` compulsory for a
  `WORK_EMAIL` task; each refused on a task of another kind.
- **Returns:** the task, done (`doneAt`, `doneBy`, `note`, and `asset` / `workEmail`).
- **What it does:** locks the task, reads and checks it again, then in ONE transaction: an `ASSET` task issues the unit to
  the employee exactly as the Assets page does (in stock = in service, good condition, with nobody; its category one of
  the codes the task's type names now) and links the custody record to the task; a `WORK_EMAIL` task saves the address,
  lower-cased, as the employee's work e-mail when they have none (from then on the system's e-mails to them go to it) -
  the address they already have is accepted unchanged, another is refused; then the task is done.
  Nothing is saved when any part is refused, and two calls at once hand over one unit.
- **Errors:** `400` the unit / the address missing or sent for another kind, or a unit of a category the task does not
  take · `403` "This task is given to someone else", or the caller cannot issue that unit (not its managing role active,
  no Assets Edit over its store or covering the employee) · `404 NOT_FOUND` the task, or a unit outside the caller's
  Assets View · `409 CONFLICT` already done or closed as not needed, the unit is not in stock, the employee has left,
  the task list no longer names a category for the task, the work e-mail is another employee's, or the employee already
  has a different work e-mail (the task never replaces one).

### `joiningTasks.reopen`
- **HTTP:** `POST /api/rpc/joiningTasks/reopen` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** as `complete` (without the asset stock's part).
- **Scope:** the person it is given to, with Joining tasks Edit covering the new employee - or Onboarding Edit covering them.
- **Input:** `{ id: number }`
- **Returns:** the task, open again (done time and person cleared; the note is **kept** - e.g. a laptop serial - for when it
  is marked done again, 2026-11-21). The pages ask "Undo …?" first. Since 2026-12-17 it also opens a task closed as not
  needed (its reason is cleared). An `ASSET` task is refused while its unit is still with the employee - it is received
  back on the Assets page first; then the task opens without the unit (the custody stays in the unit's history). A
  `WORK_EMAIL` task opens with the address still on the employee; it is done again only with that same address.
- **Errors:** `400` · `403` · `404 NOT_FOUND` · `409 CONFLICT` not done, or the unit is still with the employee.

### `joiningTasks.markNotNeeded`
- **HTTP:** `POST /api/rpc/joiningTasks/markNotNeeded` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** the person the task is given to (with Joining tasks: Edit), or Onboarding: Edit (checked in the service).
- **Scope:** the person it is given to, with Joining tasks Edit covering the new employee - or Onboarding Edit covering them.
- **Input:** `{ id: number, reason: string (3-500, compulsory) }`
- **Returns:** the task, closed as not needed (`notNeededAt`, `notNeededBy`; `note` = the reason).
- **What it does:** closes an open task of any kind without doing it (the user, 2026-12-17: HR unticks at joining what the
  employee does not need; a task made all the same is closed by whoever acts on it). No unit is issued and no e-mail
  saved. It leaves the to-do list and the morning reminder; `reopen` opens it again.
- **Errors:** `400` no reason · `403` "This task is given to someone else" · `404 NOT_FOUND` · `409 CONFLICT` already
  done or already closed as not needed.

### `joiningTasks.assign`
- **HTTP:** `POST /api/rpc/joiningTasks/assign` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Onboarding: Edit.
- **Scope:** Onboarding Edit covering the new employee (`403`); the person given it must hold the task's team role (its type's role) covering them too (`400`, 2026-11-20) - and, for a task that hands over a unit from stock, that same role must give them Assets Edit covering the employee (`400`, 2026-12-17).
- **Input:** `{ id: number, assigneeCode: string }`
- **Returns:** the task, given to that person.
- **What it does:** gives an open task to someone else (e.g. the person is on leave).
- **Errors:** `400` the person does not hold the task's role covering the employee, or cannot issue the unit to them · `404 NOT_FOUND` · `409 CONFLICT` the task is done or closed as not needed.

---

## attendance

Attendance (2026-11-16, planned with the user - the first module after onboarding, in the order an employee lives it).
Punches come from the Kent webhook, the signed Swipe API or a reviewed Excel / CSV upload by HR (`attendance.punches.upload`).
Each employee has a default shift + weekly offs from a date (`shifts.assign`; none: the default shift,
Sunday off); rotating employees get a roster built by their manager (reporting tree) or HR, published before it counts
(`rosters.*`). **Which shift applies on a day:** a holiday of the holiday list the employee follows that day (2026-11-24 - a
whole day; or one half off, the other worked - present for the policy's half-day hours; a first-half holiday on a half-day
weekday makes it all off) first, then a published roster day, then the default shift. **A day:** the punches go to the day whose shift they are nearest (4h
before the start to 8h after the end - a night shift's morning punch is the night before's); where one working day's shift
ends within an hour of the next one's start (a night shift then a morning one), labelled Outs close the earlier shift and
labelled Ins open the next; only timestamp-only history uses the biggest-gap split; a working day with no punch
= absent, one punch = missed punch (punches within 5 minutes of the first are the same tap - 2026-11-23). User update 2026-12-05: Unknown taps stay in raw history/counts but are ignored in pairing, worked time and labelled hand-over. First In, last Out (the user, 2026-12-15 - replaces a complete alternating In/Out sequence): the first In and the last Out more than 5 minutes after it make the day, whatever taps lie between or around them; no such In and Out, including Unknown-only working days, follows the existing missed-punch rule. Historical null directions never fill a labelled day. Timestamp-only history retains first -> last calculation. A complete pair uses first in -> last out minus the unpaid break: full day = present, half day =
half day, less = absent; late = in after the start, early = out before the end (the late-in / early-out limits, below). **The in / out rule (the user, 2026-12-10)** judges every day - its "grace in / out" are the policy's late-in / early-out limits since 2026-12-15; **The punch windows (the user, 2026-12-15)**: an in earlier than the policy's early-in limit before the start, or an out later than its late-out limit after the end, is ignored - never the day's in / out, named in `note` ("Ignored 07:40 - outside the punch window (in from 08:00, out until 21:00)"); a day left without an in or out is a missed punch; a wide late-in limit is a flexi shift (in 10:45 under a 120-minute limit needs out at 10:45 + the full-day hours, and is late): in later than the session's start + the late-in limit = the first half absent, out earlier than its end - the early-out limit = the second half absent, both = absent (with one half lost so, the other still needs the half-day hours); in and out inside their limits but the full-day hours not stayed = the first half absent when one left at the end or later (09:05 in needs 18:05 out), both halves absent when one left before the end inside the early-out limit ("for now"); a day of one session by its plan (a half-day weekday, a half holiday) goes by that session's own start and end and the half-day hours; with the other half on approved leave / a request the worked half is judged as on a day where that half is lost - the half-day hours and the limit at the day's own end of it, none at the split (leave never leaves someone worse off than no leave). Under it `lateMinutes` / `earlyMinutes` count from the start / end themselves (the limit not taken off) and times are judged by the minute shown. It judges every policy version (the versions saved before 2026-12-10 were given an early-out limit of 0); locked days never change. Worked out when punches arrive
(expanding to active staff in the uploaded plant(s) within the uploader's Edit access), when a default shift / roster /
holiday changes, when employees join / are imported / change joining date or enter Final Settlement (across open unlocked cycles
from `dateOfJoining`), every night at 04:00 IST for yesterday and any missed open days (`attendance.closeYesterday`), and
every 2 hours for intraday open-day refreshes without marking today or pre-04:00 yesterday absent (`attendance.refreshOpenDays`). HR's correction wins (`days.correct`). Changing a published day: the employee asks, the
manager then HR approve (`shiftChanges.*`). Access: one's own always; a manager their whole reporting tree; Attendance:
View everyone's; Attendance: Edit the setup, corrections and HR's approval. Overtime, late penalties and closing the month
come with payroll; leave and on-duty / missed-punch requests with their modules.

### `attendance.overview`
- **HTTP:** `POST /api/rpc/attendance/overview` · **Code:** `backend/src/modules/attendance/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - the caller's own (and the sizes of their reporting tree and of their HOD department).
- **Input:** none
- **Returns:** `{ today, mobileSite (name, radiusMeters and timezone for eligible self-service users, otherwise null), teamSize, directReports, departmentSize, currentMonth {year, month} (the attendance month today is in - 26th to 25th, 2026-11-22), cycleStartDay (the day an attendance month starts, 1-28 - the month placeholder draws its real days), shiftChangeEnabled (whether one may ask for a shift change - the group-wide switch, 2026-12-16), canSeeAll, canEdit }` - `today` the viewer's day (`{ date, employed, status, autoStatus, planned (WORK | WEEKLY_OFF | HOLIDAY), holiday, holidayHalf, rostered, shift {id, code, name}, inAt, outAt ("09:04", the work location's clock), punchCount, workedMinutes, lateMinutes, earlyMinutes, note, correction }` without the correction, plus `corrected` and `shiftHours` (2026-11-27, the home page's day card: `{ start, end ("09:00", the work location's clock), startsAt, endsAt (instants) }` - when the day's working part runs, a night shift ending the next day, a day of one half only to / from its split, as the punches are judged; null on a weekly off or holiday) and `notTracked` (2026-11-27: the person's attendance is not tracked on the day - from the marker itself, before the day is worked out)); `teamSize` the size of their reporting tree; `directReports` (2026-11-27) how many report to them directly - the self-service home shows only those; `departmentSize` (2026-11-18) how many employees they are the HOD of; the "Team attendance" menu item and page show when either is above 0 or `canSeeAll` (2026-11-22); (Shift changes to decide are on the Approvals page since 2026-11-22.)
- **What it does:** Today and cycle use the assigned work-location clock. Supplies what the attendance pages, the menu (whether "Team attendance" shows) and the home page's "Today" card need first.
- **Errors:** `401`.

### `attendance.days.myMonth`
- **HTTP:** `POST /api/rpc/attendance/days/myMonth` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** any logged-in employee (their own).
- **Scope:** not limited by data access - the caller's own.
- **Input:** `{ year, month }`
- **Returns:** `{ employee {employeeCode, name, department, designation, company}, year, month, from, to, locked, days: [`{ date, employed, status, firstHalf, secondHalf, autoStatus, planned (WORK | WEEKLY_OFF | HOLIDAY), holiday, rostered, halfDay, holidayHalf (FIRST | SECOND | null - a half-day holiday's half off, 2026-11-24), policy {id, name, earlyInLimitMinutes, lateInLimitMinutes, earlyOutLimitMinutes, lateOutLimitMinutes} (the punch windows, 2026-12-15), note, shift {id, code, name}, inAt, outAt ("09:04", the work location's clock), punchCount, workedMinutes, lateMinutes, earlyMinutes, correction, covers }`], totals { present, halfDay, absent, missedPunch, leave, onDuty, weeklyOff, holiday, late, workedMinutes } }` - `year` / `month` an **attendance month** from the settings' start day (RML: 26 - "November" = 26 Oct - 25 Nov, 2026-11-22) with its `from` / `to` days and whether it is `locked`; each day has two halves (2026-11-22): `firstHalf` / `secondHalf` each PRESENT | ABSENT | MISSED_PUNCH | WEEKLY_OFF | HOLIDAY | LEAVE | ON_DUTY (2026-11-22), `status` the day overall (both the same = that; present + absent = HALF_DAY; present / absent beside an off half = that; on duty counts as worked; leave + worked = HALF_DAY, leave + absent = ABSENT, leave beside an off half = LEAVE); `covers` (2026-11-22) `[{ half: FIRST | SECOND, status: LEAVE | PRESENT | ON_DUTY | HOLIDAY, code (CL, OD, P), label }]` - the approved leave (leave module; HOLIDAY: an on-application holiday taken - a leave type "only on its holiday dates", 2026-11-24) and missed-punch / on-duty requests BY HALVES (asked before 2026-12-16) on the day's working halves, also for days to come - a regularization / on duty by time (2026-12-16) is not a cover: its approved time is in the day's `inAt` / `outAt`, hours, halves and `note`; `regularized` (2026-12-16) `('FIRST' | 'SECOND')[]` - the halves present by an approved regularization and NOT by the punches (a request by time: the half is present on the day as kept though the machines' punches alone, worked out again without the approved times, do not give it present; a request by halves: the half its cover makes present; never a half HR corrected; on duty is its own status) - the month calendars colour and letter those halves apart (R, not P); empty on the day board and for a single day (a weekly off / holiday is never covered; HR's correction wins over them, they win over the punches); `halfDay` the day works only the first half (a half-day weekday, e.g. Saturday); `policy` the attendance policy the day is judged by; `note` why a policy rule made a half absent (e.g. "3rd late this month - first half absent", "In 2h 30m late - first half absent"); the totals count in halves (a Saturday present + off = 0.5 + 0.5), `halfDay` = days with one half present and one absent; `correction` `{ firstHalf, secondHalf (null = follows the punches), reason, at, by }` or null; a day not worked out yet (a future day, today before the first punch) has `status: null` and shows what is planned.
- **What it does:** the employee's month calendar.
- **Half-day metrics (2026-12-04):** on open days, approved first-half coverage moves the lateness reference to the
  shift's half split; second-half coverage moves the early-departure reference there. Both halves covered report zero;
  a covered half never gets a late / early absence note. Under the in / out rule (2026-12-10) the minutes count from
  the split with no limit taken off, and being late / early at the split costs nothing by itself (the uncovered half
  needs the half-day hours and the limit at the day's own end of it).
  This shared computation feeds month, board, muster, detail/exception reports and their exports, inside each API's
  existing own/team/HOD/Attendance scope. Leave and pay status precedence is preserved. Locked stored days are never
  rewritten automatically; historical corrections require the existing authorised reopening workflow.
- **Errors:** `400`.

### `attendance.days.employeeMonth`
- **HTTP:** `POST /api/rpc/attendance/days/employeeMonth` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** own; someone in the viewer's reporting tree or whose HOD they are ("My department", 2026-11-18); or Attendance: View (checked in the service).
- **Scope:** one's own; someone in the caller's reporting tree or of a place the caller heads as HOD (relationships); anyone else: Attendance View covering the employee (else `404`).
- **Input:** `{ employeeCode, year, month }`
- **Returns:** as `myMonth` + `canCorrect` (the viewer's Attendance Edit covers the employee - the day correction is offered only then; 2026-11-23).
- **What it does:** one employee's month (the manager's team, HR).
- **Errors:** `400` · `403` · `404 NOT_FOUND`.

### `attendance.days.board`
- **HTTP:** `POST /api/rpc/attendance/days/board` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** TEAM: any logged-in employee (their reporting tree - empty without one); DEPARTMENT (2026-11-18): any logged-in employee (the employees whose HOD they are - empty when they are no HOD); ALL: Attendance: View.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); TEAM: the caller's reporting tree; DEPARTMENT: the employees of the places the caller heads as HOD (relationships, not data-access rows); ALL: only employees inside the caller's Attendance View data access. Options and breakdowns use the exact same scope and never expose outside-range org units.
- **Input:** `scope` `DIRECT` (only direct reports), `TEAM` (default - the viewer's reporting tree, every level), `DEPARTMENT` (the employees whose HOD the viewer is) or `ALL` (Attendance: View), `salesGroup?` (`SALES` | `NON_SALES` | `NONE`), `companyIds?`, `plantIds?`, `workLocationIds?`, `departmentIds?`, `search?` (code or name), `state?` (`IN` | `AT_WORK` | `LATE` | `NOT_IN` | `ABSENT` | `MISSED_PUNCH` | `HALF_DAY` | `LEAVE` | `ON_DUTY` | `OFF` | `CORRECTED`), `date`, `page?` (from 1) + `pageSize?` (1-200) - both given: one page of the people matching `state`, sorted by employee code (2026-11-27 - Team attendance pages 50 at a time); without them everyone (the home pages)
- **Returns:** `{ date, isToday, total (everyone matching `state` if given, else org/search filters), items: [{ employeeCode, name, salesClassification, companyId, company, plantId, plant, departmentId, department, designation, shiftWindow, state, ...day (as `myMonth`, with its halves and covers) }], summary { total, in, atWork, late, notIn, absent, missedPunch, halfDay, off, leave, onDuty, corrected }, breakdown { companies, plants, departments }, options { companies, plants, departments } }` - `summary` and `breakdown` always count everyone matching the org/search filters before `state` filtering and paging; `items` is the page - `state` the day's status, or `NOT_IN` today before the first punch (`LEAVE` / `ON_DUTY` when approved leave / on duty covers a day not worked out yet - 2026-11-22).
- **What it does:** who is in / at work / late / not in yet / absent / missed punch / off on a day, with per-company, plant and department attendance counts. A working day with no punch is "not in yet" today and on a day to come, absent only once it has passed (2026-11-23: a day to come showed everyone absent).
- **Errors:** `400` · `403`.

### `attendance.days.muster`
- **HTTP:** `POST /api/rpc/attendance/days/muster` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** as `board`.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); TEAM: the caller's reporting tree; DEPARTMENT: the employees of the places the caller heads as HOD (relationships, not data-access rows); ALL: only employees inside the caller's Attendance View data access.
- **Input:** `scope` `DIRECT` (only direct reports), `TEAM` (default - the viewer's reporting tree, every level), `DEPARTMENT` (the employees whose HOD the viewer is) or `ALL` (Attendance: View), `salesGroup?` (`SALES` | `NON_SALES` | `NONE`), `companyIds?`, `plantIds?`, `workLocationIds?`, `departmentIds?`, `search?` (code or name), `year`, `month`, `page?` + `pageSize?` (1-200) - both given: one page of the people by employee code, only their days worked out (2026-11-27); without them everyone
- **Returns:** `{ year, month, from, to, locked, days: Date[], total (everyone in the scope and filters), options { companies, plants, departments }, rows: [{ employeeCode, name, salesClassification, company, plant, department, cells: [{ code, first, second, late, corrected, unsettled }], totals }] }` - the attendance month (as `myMonth`) - `code` P / A / MP / WO / H / OD / a leave type's code (CL, SL... - 2026-11-22), or the two halves when they differ (2026-11-22): `P/WO` a Saturday half day, `P/A` a half day worked, `CL/P`; a day to come shows its approved leave / on duty; `first` / `second` each half's code; '' = not worked out yet / not employed; `unsettled` = `true` when a past employed working day has no computed result or leave/OD cover (shown as `NS` in Muster); totals in halves (as `myMonth`).
- **What it does:** the monthly muster: everyone in the scope x every day.
- **Errors:** `400` · `403`.

### `attendance.days.exportMuster`
- **HTTP:** `POST /api/rpc/attendance/days/exportMuster` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** as `board`.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); TEAM: the caller's reporting tree; DEPARTMENT: the employees of the places the caller heads as HOD (relationships, not data-access rows); ALL: only employees inside the caller's Attendance View data access.
- **Input:** as `muster` (including `plantIds?`), without `page` / `pageSize` (always everyone).
- **Returns:** a file `muster-YYYY-MM.xlsx` (code, name, current Sales classification, company, department, codes per day - two halves as `P/WO`, `NS` for unsettled past working days -, `*` = late, totals in halves, and a sheet explaining the codes).
- **What it does:** the muster as Excel.
- **Errors:** `400` · `403`.

- **Review format (2026-11-24):** shared Excel review-report formatting and separate Review notes sheet described above; existing data columns and authorization retained.

### `attendance.days.punches`
- **HTTP:** `POST /api/rpc/attendance/days/punches` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** as `employeeMonth`.
- **Scope:** one's own; someone in the caller's reporting tree or of a place the caller heads as HOD (relationships); anyone else: Attendance View covering the employee (else `404`).
- **Input:** `{ employeeCode, date }`
- **Returns:** `[{ id, employeeCode, at, time ("09:04"), timezone, device, direction (IN / OUT / UNKNOWN / null historical), source, uploadId, uploadFile, storedAt }]` (extended 2026-11-24). `employeeCode` is the stored machine code; source is UPLOAD / DEVICE; upload reference/file nullable, storedAt is database creation time, not proof of device receipt. Exact `at` timestamps and work-location time zone accompany the local clock. Only punches owned by this work date are returned, including night-shift exits; no new day is computed or stored.
- **What it does:** the day's details.
- **Shift hand-over (2026-12-03):** labelled Out taps, including near repeats, belong to the ending shift and subsequent In taps to the starting shift. Timestamp-only history retains the largest-gap hand-over rule; Unknown taps keep their nearest-shift raw ownership and do not interfere with explicit Out/In hand-over (2026-12-05); interleaved explicit labels keep their nearest shift, and each day takes its first In and last Out (2026-12-15).
- **Errors:** `400` · `403` · `404`.

### `attendance.days.correct`
- **HTTP:** `POST /api/rpc/attendance/days/correct` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** Attendance: Edit.
- **Scope:** Attendance Edit covering the employee (outside the View data access `404`, View only `403`).
- **Input:** `{ employeeCode, date (today or before), firstHalf?, secondHalf? (PRESENT | ABSENT | MISSED_PUNCH | WEEKLY_OFF | HOLIDAY | ON_DUTY, or null = back to the punches - at least one; never LEAVE: leave is taken only by an approved application, which debits the balance - 2026-11-22), reason (3-500) }`
- **Returns:** `{ corrected: true }`.
- **What it does:** HR sets one half or both with a reason (`attendance_corrections`, in the change history - 2026-11-22, was one status for the day); refused for a day of a locked attendance month (`409`); the day is worked out again - a set half wins over the punches, a half left out keeps its earlier correction or follows the punches (2026-11-23 - correcting one half wiped the other's); a half sent as `null` goes back to the punches (its correction removed; both null = no correction left).
- **Concurrency (2026-12-03):** takes the shared period guard and employee attendance lock, then validates current month state and saves/removes the correction on that transaction. A month lock that wins first returns `409`; it never changes locked correction or saved attendance rows.
- **Errors:** `400` neither half, a future day, not employed that day · `403` · `404` · `409` a locked attendance month.

### `attendance.days.removeCorrection`
- **HTTP:** `POST /api/rpc/attendance/days/removeCorrection` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** Attendance: Edit.
- **Scope:** Attendance Edit covering the employee (outside the View data access `404`, View only `403`).
- **Input:** `{ employeeCode, date }`
- **Returns:** `{ removed: true }`.
- **What it does:** takes HR's correction away; the day goes back to what the punches give.
- **Concurrency (2026-12-03):** takes the shared period guard and employee attendance lock, then validates current month state and saves/removes the correction on that transaction. A month lock that wins first returns `409`; it never changes locked correction or saved attendance rows.
- **Errors:** `403` · `404` no correction.

### `attendance.shifts.list`
- **HTTP:** `POST /api/rpc/attendance/shifts/list` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** any logged-in employee (retired ones: Attendance setup: View).
- **Scope:** not limited by data access (one list for every company).
- **Input:** `{ includeInactive?: boolean }` (optional)
- **Returns:** `[{ id, code, name, startMinute, endMinute, start, end ("09:00"), crossesMidnight, lengthMinutes, breakMinutes, halfSplitMinute, halfSplit ("13:00" or null = the middle), isActive, regularizationPolicy { id, name, isActive } (2026-12-11), from (the date the timing in force today runs from - 2000-01-01 = from the start), versions: [{ effectiveFrom, startMinute, endMinute, start, end, crossesMidnight, lengthMinutes, breakMinutes, halfSplitMinute, halfSplit, current, upcoming, by: { employeeCode, name } | null, at }] }]` by today's start time - the timing only (the punch windows and the day's hours are the attendance policy, 2026-11-22, 2026-12-15).
- **What it does:** the shifts - their timing only; which days people work which shift is the schedule patterns (2026-11-23). The timing is dated (2026-11-23): each version runs from its date until the next; a day follows the version in force on it.
- **Errors:** `403`.

### `attendance.shifts.create`
- **HTTP:** `POST /api/rpc/attendance/shifts/create` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`).
- **Input:** `{ code (1-10 letters/digits, unique), name (unique), start, end ("HH:MM"; end not after start = ends the next day), breakMinutes 0-240 (unpaid - only taken off the hours worked shown), halfSplit? ("HH:MM" where the first half ends, inside the shift; null = the middle - 2026-11-22), regularizationPolicyId (required - a regularization policy in use, 2026-12-11) }`
- **Returns:** the shift (as in `list`).
- **What it does:** adds a shift (used in schedule patterns) - its timing is its first version, from the start. Every shift follows a regularization policy (the user, 2026-12-11 - compulsory in the database): when its days may be regularized or asked on duty.
- **Errors:** `400` same start and end, the break longer than the shift, the first half ending outside the shift, a retired regularization policy · `404` no such regularization policy · `409` code / name used.

### `attendance.shifts.update`
- **HTTP:** `POST /api/rpc/attendance/shifts/update` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`).
- **Input:** `{ id, ...the fields of create (optional), effectiveFrom?: date (required when start / end / breakMinutes / halfSplit change), isActive?, regularizationPolicyId? (another policy in use - from now on, not dated) }`
- **Returns:** the shift (as in `list`).
- **What it does:** changes the code / name or retires a shift, and changes its timing **from a date** (dated shifts - the user, 2026-11-23; the review found an edit reworked days already passed): the version in force that day with the changes becomes the version from that date (one on the same date is replaced; later ones stay). The days before keep their times, also when worked out again later. From a day already passed, the days worked out on this shift since then are worked out again. Worked out after the save: at once for up to 100 people, otherwise saved with the change as a background run (`attendance.recalculations.*` - the user, 2026-12-15; for the whole group it ran past the gateway's wait and showed Bad Gateway). A shift that a pattern in use names - today or in a later version - cannot be retired. A retired shift whose regularization policy was retired meanwhile is brought back only with another policy (2026-12-11).
- **Errors:** as `create` · `400` new times without `effectiveFrom`, re-activating with a retired regularization policy · `404` · `409` retiring a shift a pattern names; a locked attendance month on or after `effectiveFrom`.

### `attendance.shifts.assign`
- **HTTP:** `POST /api/rpc/attendance/shifts/assign` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** Attendance setup: Edit.
- **Scope:** each employee: Attendance setup Edit covering the employee (outside the View data access `404`, View only `403`).
- **Input:** `{ employeeCodes (1-2000), patternId (an active schedule pattern), startWeek? (1-8, default 1: which week of the pattern the start date's week is), policyId? (an active attendance policy; null / left out = the default policy - 2026-11-22), effectiveFrom }`
- **Returns:** `{ assigned }`.
- **What it does:** the schedule of employees from a date (until the next one; one per employee per date - the user, 2026-11-23): the pattern decides every day (a shift, its first half only, or off), repeating; a 7 / 14 / 21-day pattern lines up with Monday-Sunday - the day of the pattern stored is worked out from `startWeek` and the start date's weekday; a pattern that is not whole weeks starts on its first day on the start date (2026-11-23). And the attendance policy. A half day ends where the shift's first half ends; present = stayed at least the policy's half-day hours from the first in. The days already passed from that date are worked out again. Worked out after the save: at once for up to 100 people, otherwise saved with the change as a background run (`attendance.recalculations.*` - the user, 2026-12-15; for the whole group it ran past the gateway's wait and showed Bad Gateway). Without one: the default pattern in force on each day (dated - 2026-11-23; counted from Monday 1 Jan 2024), the default policy.
- **Errors:** `400` unknown code, retired policy, `startWeek` past the pattern's weeks · `404` unknown policy or pattern · `409` a locked attendance month on or after the date (its planned days would change - 2026-11-23).

### `attendance.shifts.assignments`
- **HTTP:** `POST /api/rpc/attendance/shifts/assignments` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** own, or Attendance setup: View.
- **Scope:** one's own, or Attendance setup View covering the employee (else `404`).
- **Input:** `{ employeeCode }`
- **Returns:** `[{ id, employeeId, patternId, pattern {name}, patternDay (which day of the pattern effectiveFrom is), policyId, policy {name} | null (null = the default), effectiveFrom, createdAt, by }]` newest first.
- **What it does:** one employee's schedules (which pattern from when).
- **Errors:** `403` · `404`.

### `attendance.shifts.schedules`
- **HTTP:** `POST /api/rpc/attendance/shifts/schedules` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** Attendance setup: View.
- **Scope:** the employees inside the viewer's Attendance setup View data access (`scopeOf` - employed today).
- **Input:** `{ search? (name or code), companyIds?, plantIds?, departmentIds?, costCenterIds? (each a list of ids - any of them), patternId?, policyId?, holidayListId? (null = those without a list - 2026-11-24), notTracked? (true = only those marked "attendance not tracked" today or from a later day; false = only the others - 2026-11-27) }` (optional)
- **Returns:** `[{ employee {employeeCode, name, company (code), plant (code + name), department, costCenter (code), workLocation}, pattern {id, name} | null, patternIsDefault (never given a schedule), policy {id, name} | null, policyIsDefault (the schedule names none), since (the schedule's start; null = never given one), next {from, pattern} | null (a change already set for later), holidayList { holidayList {id, name} | null (none = no holidays), since, next {from, holidayList} | null } (2026-11-24), notTracked { id, fromDate, toDate | null, reason, current } | null (2026-11-27: the "attendance not tracked" marker in force today, or - `current` false - the next one to start; null = tracked by punches) }]` by employee code - `patternId` / `policyId` keep those following it (the default one included).
- **What it does:** who follows what (the user, 2026-11-23: "which employee got what schedule pattern and what policy") - the Schedules part of Attendance setup.
- **Errors:** `403`.

### `attendance.shifts.patterns.list`
- **HTTP:** `POST /api/rpc/attendance/shifts/patterns/list` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** any logged-in employee (retired: Attendance setup: View).
- **Scope:** not limited by data access (one list for every company).
- **Input:** `{ includeInactive? }` (optional)
- **Returns:** `[{ id, name, days (a shift id per day, 0 = off), halfDays (the days, 1 = the first, worked in their first half only), isDefault (the default today), defaultFrom (the date a later change makes it the default, or null), isActive, from (the date the days in force today run from - 2000-01-01 = from the start), versions: [{ effectiveFrom, days, halfDays, current, upcoming, by: { employeeCode, name } | null, at }] }]` - the default first, then by name. `days` / `halfDays` are the ones in force today; the days are dated (2026-11-23), and so is which pattern is the default.
- **What it does:** the schedule patterns (the user, 2026-11-23): weeks of Monday-Sunday that repeat - one idea for fixed and rotating staff alike; the default one is for everyone never given a schedule (a General week - six days, Sunday off - was made from the default shift).
- **Errors:** `401`.

### `attendance.shifts.patterns.create`
- **HTTP:** `POST /api/rpc/attendance/shifts/patterns/create` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`).
- **Input:** `{ name (unique), days: number[] 1-56 (a shift id, or 0 = off - usually 7, 14 or 21), halfDays?: number[] (the days, 1 = the first, worked in their first half only - each a day with a shift) }`
- **Returns:** the pattern (as in `list`).
- **What it does:** adds a pattern (its days are its first version, from the start), e.g. Mon A, Tue B, Wed C, Thu GEN, Fri GEN, Sat GEN ½, Sun off. A half day counts half worked and half off (leave on it 0.5).
- **Errors:** `400` an unknown / retired shift, no working day, a half day without a shift · `409` name used.

### `attendance.shifts.patterns.update`
- **HTTP:** `POST /api/rpc/attendance/shifts/patterns/update` · **Code:** `backend/src/modules/attendance/shifts/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`).
- **Input:** `{ id, name?, days?, halfDays?, effectiveFrom?: date (required when days / halfDays change), isDefault?: true, isActive? }`
- **Returns:** the pattern (as in `list`).
- **What it does:** changes the name or retires a pattern, and changes its days **from a date** (dated patterns - the user, 2026-11-23): the version in force that day with the changes becomes the version from that date (one on the same date is replaced; later ones stay). The days before keep what they had, also when worked out again later; the cycle keeps counting from each schedule's start. From a day already passed, the days of everyone given the pattern (for the default one: everyone) are worked out again from then. `isDefault: true` makes it the default **from today** (the star - dated, 2026-11-23: the days before today keep the default they had; today's days of everyone are worked out again). Worked out after the save: at once for up to 100 people, otherwise saved with the change as a background run (`attendance.recalculations.*` - the user, 2026-12-15; for the whole group it ran past the gateway's wait and showed Bad Gateway). There is always exactly one default - no schedule is built into the code - so the default (today's, or one set for a later date) cannot be retired, only moved.
- **Errors:** as `create` · `400` new days without `effectiveFrom`, starring a retired pattern · `404` · `409` retiring the default; a locked attendance month on or after `effectiveFrom`.

### `attendance.policies.list`
- **HTTP:** `POST /api/rpc/attendance/policies/list` · **Code:** `backend/src/modules/attendance/policies/`
- **Access:** any logged-in employee (retired ones: Attendance setup: View).
- **Scope:** not limited by data access (one list for every company).
- **Input:** `{ includeInactive?: boolean }` (optional)
- **Returns:** `[{ id, name, isDefault, isActive, earlyInLimitMinutes (null = no limit), lateInLimitMinutes (was the grace in), earlyOutLimitMinutes (was the grace out, 0 = none), lateOutLimitMinutes (null = no limit), fullDayMinutes (null = the whole shift), halfDayMinutes, latesPerHalfDayCut (the rules in force today), from (the date they run from; 2000-01-01 = from the start), versions [{ effectiveFrom, ...the rules, current, upcoming, by {employeeCode, name} | null, at }] (oldest first) }]` - the default first, then by name.
- **What it does:** the attendance policies (the user, 2026-11-22): the rules a day is judged by, apart from the shift's timing - dated (2026-11-23): each version runs from its date until the next. "Standard" (late-in limit 10, the whole shift, half day 4h) is seeded as the default; since 2026-12-10 every version has an early-out limit, 0 unless HR sets another (the in / out rule - `days.month` describes it). The "very late in / very early out" settings were removed that day. The punch windows (2026-12-15): the grace in / out were renamed the late-in / early-out limits (values kept) and the early-in / late-out limits added, empty on every existing version (no limit).
- **Errors:** `403`.

### `attendance.policies.create`
- **HTTP:** `POST /api/rpc/attendance/policies/create` · **Code:** `backend/src/modules/attendance/policies/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`).
- **Input:** `{ name (unique), earlyInLimitMinutes? 0-720 | null (an in earlier than this before the shift's start is ignored - the whole shift's, also on a half day; left out / null = no limit), lateInLimitMinutes 0-720 (was the grace in: in later than this after the session's start = that half absent; a wide one is a flexi shift), earlyOutLimitMinutes 0-720 (was the grace out: out earlier than this before the session's end = that half absent; required, 0 = none), lateOutLimitMinutes? 0-720 | null (an out later than this after the shift's end is ignored - the whole shift's, also on a half day; left out / null = no limit; not less than lateInLimitMinutes), fullDayMinutes (minutes from the first in to the last out, break inside; null = the whole shift), halfDayMinutes (also a pattern's half day), latesPerHalfDayCut (1-31: every Nth late day of an attendance month loses its first half - on a day with the first half a holiday, its second half, the half worked (2026-11-25); null = off; a late day is one in after the start but inside the late-in limit - flexi too - later already loses the half, 2026-12-10: so 1 = every arrival after the start loses the half, the late-in limit then only decides the wording), isDefault? }`
- **Returns:** the policy (as in `list`).
- **What it does:** adds a policy - its rules are its first version, from the start; `isDefault` makes it the one for employees with none set (the others lose the flag). A day judged by a rule keeps the reason in its `note`.
- **Errors:** `400` half day longer than the full day, a late-out limit shorter than the late-in limit · `403` · `409` name used.

### `attendance.policies.update`
- **HTTP:** `POST /api/rpc/attendance/policies/update` · **Code:** `backend/src/modules/attendance/policies/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`). A change from a day already passed works out again the days of everyone the policy covers (its schedules; the default policy: everyone) - a step of the change, nothing returned about them.
- **Input:** `{ id, name?, earlyInLimitMinutes? (null = no limit), lateInLimitMinutes?, earlyOutLimitMinutes?, lateOutLimitMinutes? (null = no limit), fullDayMinutes?, halfDayMinutes?, latesPerHalfDayCut?, effectiveFrom? (date - required with any rule), isDefault?: true, isActive? }`
- **Returns:** the policy (as in `list`).
- **What it does:** dated policy changes (the user, 2026-11-23): the rules in force on `effectiveFrom` with the changes become the version from that date (one on the same date is replaced; later versions stay). A day is judged by the version in force on it, so the days before keep their rules even when worked out again later. From a day already passed, those days up to today are worked out again. Worked out after the save: at once for up to 100 people, otherwise saved with the change as a background run (`attendance.recalculations.*` - the user, 2026-12-15; for the whole group it ran past the gateway's wait and showed Bad Gateway). Also renames, makes default or retires a policy.
- **Errors:** as `create` · `400` rules without `effectiveFrom` · `404` · `409` retiring the default policy, `effectiveFrom` in a locked attendance month.

### `attendance.regularizationPolicies.list`
- **HTTP:** `POST /api/rpc/attendance/regularizationPolicies/list` · **Code:** `backend/src/modules/attendance/regularization-policies/`
- **Access:** Attendance setup: View.
- **Scope:** not limited by data access (one list for every company).
- **Input:** `{ includeInactive?: boolean }` (optional)
- **Returns:** `[{ id, name, opensAfterMinutes, closeRule (AFTER_OPENING | FIXED_TIME), openForMinutes (AFTER_OPENING; else null), closeDaysAfter, closeAtMinute, closeAt ("04:00") (FIXED_TIME; else null), isActive, shifts [{ id, code, name, isActive }], summary ("Opens at the shift's end · closes at 04:00 two days later"), by {employeeCode, name} | null, at }]` by name.
- **What it does:** the regularization policies (the user, 2026-12-11 - replaces "at most 30 days back"): when a day may be regularized (missed punch) or asked on duty - one window for both, from that day's own shift end. "Standard" (opens at the shift's end, closes at 04:00 two days after the day it opens - the company's rule) was made by the migration and given to every shift then.
- **Errors:** `403`.

### `attendance.regularizationPolicies.create`
- **HTTP:** `POST /api/rpc/attendance/regularizationPolicies/create` · **Code:** `backend/src/modules/attendance/regularization-policies/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`).
- **Input:** `{ name (unique), opensAfterMinutes 0-10080 (after the day's shift ends; 0 = at its end), closeRule: AFTER_OPENING | FIXED_TIME, openForMinutes 60-44640 | null (AFTER_OPENING only: how long it stays open), closeDaysAfter 1-31 | null and closeAt "HH:MM" | null (FIXED_TIME only: the day it closes, counted from the day the window opens, and the time) }` - each close rule with its own fields only.
- **Returns:** the policy (as in `list`).
- **What it does:** adds a policy; it applies once a shift follows it. A day's window opens `opensAfterMinutes` after its planned shift ends (a night shift the next morning, a half-day weekday at its first half's end) on the employee's work-location clock, and closes `openForMinutes` after it opens, or at `closeAt` on the day `closeDaysAfter` days after the day it opens (shift 09:00-18:00 on 3 Dec, at once, +2 days 04:00: 3 Dec 18:00 to 5 Dec 04:00).
- **Errors:** `400` the close rule's fields missing or mixed · `403` · `409` name used.

### `attendance.regularizationPolicies.update`
- **HTTP:** `POST /api/rpc/attendance/regularizationPolicies/update` · **Code:** `backend/src/modules/attendance/regularization-policies/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - needs Attendance setup Edit for **all companies** (`403`).
- **Input:** `{ id, name?, opensAfterMinutes?, closeRule?, openForMinutes?, closeDaysAfter?, closeAt?, isActive? }`
- **Returns:** the policy (as in `list`).
- **What it does:** renames, changes the window or retires a policy. Not dated: a change applies to requests asked from then on (a request already asked is not touched). Switching the close rule drops the other rule's fields; the new rule's must be there.
- **Errors:** `400` the close rule's fields missing · `403` · `404` · `409` retiring a policy an active shift follows (every shift needs one in use), name used.

### `attendance.locks.months`
- **HTTP:** `POST /api/rpc/attendance/locks/months` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Payroll month lock: View for **all companies** (checked in the service) - the user, 2026-12-17: the lock moved from Attendance setup (Edit) into Payroll with an area of its own.
- **Scope:** the whole group - the lock is one for every company (`403` without Payroll month lock for all companies).
- **Input:** `{ year }`
- **Returns:** `{ cycleStartDay, months: [{ year, month, name ("November 2026"), from, to, ended, lockableFrom (a moment, or null), locked {at, by} | null, reopened [{ lockedAt, lockedBy, unlockedAt, unlockedBy, reason }] }] }` - the 12 attendance months of the year. `lockableFrom` (2026-12-17): for a month that is over and not locked, when the last regularization window of its days closes, while that is still to come (else null).
- **What it does:** the Attendance month lock section of the Payroll page (the user, 2026-11-22 - for payroll; on Payroll since 2026-12-17): each attendance month (RML: 26th to 25th) - locked, open, over but waiting for its last days' regularization windows, or not over yet. The windows are worked out by `regularizationsService.windowsCloseAt` (each person's planned shift on the month's last days by its shift's policy, on their work location's clock, as regularization itself) and only while one could still be open - a month long past reads nothing; the answer is kept 5 minutes per month for these screens (about 3 s for the whole group), `lock` works it out afresh.
- **Errors:** `400` · `403`.

### `attendance.locks.checklist`
- **HTTP:** `POST /api/rpc/attendance/locks/checklist` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Payroll month lock: View for **all companies** (checked in the service; was Attendance setup Edit until 2026-12-17).
- **Scope:** the whole group (`403` otherwise) - counts of every company's month; the summary's people are read with `scopeOf(viewer, 'PAYROLL_MONTH_LOCK', 'READ')` (the whole group, since the area is needed for all companies).
- **Input:** `{ year, month, withSummary? (boolean - the lock review page's readiness card, 2026-12-18; the role home's card and the lock dialog leave it out) }`
- **Returns:** `{ year, month, name, from, to, locked, lockableFrom (as in `months` - when the month may be locked, null when it may now or is not over), missedPunches (days with a missed-punch half), regularizationsWaiting (regularization / on-duty requests over the month waiting for a decision - 2026-12-18: once locked they cannot be approved until it is opened again), leaveWaiting (leave applications over the month waiting for approval - the user, 2026-12-18; the leave module gives the count, as attendance never imports leave), pendingShiftChanges (requests for its days waiting for approval), unmatchedPunches (punches of codes linked to nobody), recalculations (background recalculations waiting, running or failed over its days - 2026-12-15), summary }` - `summary` null unless asked: `{ people (the whole group's people employed at some point in the month) }` - the sessions by status moved to `review` (they follow its filters, 2026-12-18).
- **What it does:** what is still open before locking - a warning, it does not block; except `recalculations` and `lockableFrom`, which block `lock`. With `withSummary`, the whole group's people for the lock review page's readiness card (the user, 2026-12-18), whatever the page's filters.
- **Errors:** `400` · `403`.

### `attendance.locks.lock`
- **HTTP:** `POST /api/rpc/attendance/locks/lock` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Payroll month lock: Edit for **all companies** (checked in the service; was Attendance setup Edit until 2026-12-17 - on that day every role with Attendance setup Edit got it by migration 20261217160100 - not on the server, built with `db push`: there it is given on Roles & access after the deploy).
- **Scope:** the whole group (`403` otherwise).
- **Input:** `{ year, month }`
- **Returns:** the checklist, `locked: true`.
- **What it does:** (the user, 2026-12-17) refuses until every day of the month has had its whole regularization window - worked out before the exclusive transaction, after "not over yet"; then works the month's days out once more for everyone employed in it, then locks it (`attendance_month_locks`): its days are not worked out again, and punches (left out of an upload), HR's corrections, roster days and shift changes (asked or approved) for its days are refused until it is opened again. Two locks of the same month at the
  same moment make one (checked and saved while the month is held - 2026-11-23).
- **Concurrency (2026-12-03):** an exclusive attendance-period transaction guard covers the final workforce calculation and lock creation in one transaction. Failure rolls both back. In-flight calculations finish before the lock; later batches read lock state under the shared guard and cannot replace locked day rows, even when raw evidence/employment dates change. No unlock is implicit.
- **Errors:** `400` the month is not over yet; its last days can still be regularized ("can be locked from Sun, 27 Dec 2026 04:00 (India time)") · `403` · `409` already locked; days of it still waiting to be worked out again in the background, or that failed (checked under the exclusive guard - 2026-12-15).

### `attendance.locks.unlock`
- **HTTP:** `POST /api/rpc/attendance/locks/unlock` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Payroll month lock: Edit for **all companies** (checked in the service; was Attendance setup Edit until 2026-12-17).
- **Scope:** the whole group (`403` otherwise).
- **Input:** `{ year, month, reason (3-500) }`
- **Returns:** the checklist, `locked: false`.
- **What it does:** opens a locked month again - who, when and why are kept on the lock; it can be locked again later.
- **Concurrency (2026-12-03):** unlock validation and recording use the same exclusive period guard as locking/calculation. Only this explicit authorised action permits locked results to be recalculated.
- **Errors:** `400` · `403` · `404` not locked.

### `attendance.locks.setCycleStart`
- **HTTP:** `POST /api/rpc/attendance/locks/setCycleStart` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Attendance setup: Edit for **all companies** (checked in the service).
- **Scope:** shared by every company (`403` otherwise).
- **Input:** `{ cycleStartDay (1-28; 1 = the calendar month) }`
- **Returns:** `{ cycleStartDay }`.
- **What it does:** the day an attendance month starts (`attendance_settings`, seeded 26 for RML - "November" = 26 Oct - 25 Nov); the muster, the month views, the late count and the lock follow it. Payroll runs created afterwards pay the new cycle (2026-11-27); a run already created keeps the dates it captured. It does not yet check that the last and the next pay run meet without a gap or an overlap (BACKLOG item 31).
- **Concurrency (2026-12-03):** the open-lock check and setting update run atomically under the exclusive period guard, so a concurrent month lock cannot be bypassed.
- **Where (2026-12-17):** stays on Attendance setup (its "Attendance month" tab, the value read from `attendance.overview`) when the lock moved to Payroll.
- **Errors:** `400` · `403` · `409` a month is locked (its days would move).

### `attendance.locks.export`
- **HTTP:** `POST /api/rpc/attendance/locks/export` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Payroll month lock: View for **all companies** (checked in the service).
- **Scope:** the whole group - the lock is one for every company (`403` otherwise); no one's records, only the months and who locked / opened them.
- **Input:** `{ year }`
- **Returns:** Excel file `attendance-locks-<year>.xlsx` - sheet "Month locks": month, from, to, status (locked / over - not locked / not over yet), locked by, locked at, can be locked from, reopened (when, who, why); and the shared review notes.
- **What it does:** (2026-12-17) the lock section's Excel, moved from `attendance.exportSetup` (its `locks` section) when the lock moved to Payroll - the same rows as `months`.
- **Errors:** `400` · `403`.

### `attendance.locks.review`
- **HTTP:** `POST /api/rpc/attendance/locks/review` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Payroll month lock: View for **all companies** (checked in the service) - the user, 2026-12-18: the lock covers every company, so its review shows everyone; no Attendance View needed.
- **Scope:** the whole group - people are read with `scopeOf(viewer, 'PAYROLL_MONTH_LOCK', 'READ')`, which covers every company once the service's all-companies check passed (`403` otherwise). Attendance only: no salary, no personal details.
- **Input:** `{ year, month, search? (code or name, ≤100), companyIds?, plantIds?, departmentIds? (the legal placement), costCenterIds?, misCompanyIds?, misPlantIds?, misDepartmentIds? (the OUMIS / working placement - the OUMIS post, else the cost centre's, else the legal placement, the directory's rule, one copy), workLocationIds?, designationIds?, gradeIds? (id lists, ≤100-200 each), employmentTypes? (PERMANENT, CONTRACT, TRAINEE, CONSULTANT, APPRENTICE), workforceCategories? (WHITE_COLLAR / BLUE_COLLAR), salesGroup? (SALES / NON_SALES / NONE), onlyWith? (MISSED_PUNCH / ABSENT / LATE / LEAVE / ON_DUTY / CORRECTED - people with that mark on a day of the month), page (default 1), pageSize (1-200, default 50) }`
- **Returns:** `{ year, month, name, from, to, locked, days [date], total (everyone the filters list), options { companies, plants, departments } (of everyone in the month, whatever is chosen), rows [{ employeeCode, name, salesClassification, company, plant, department, cells [{ code, first, second (each session's code: P, A, MP, WO, H, OD, a leave type's code), late, corrected, unsettled }], totals { present, halfDay, absent, missedPunch, leave, onDuty, weeklyOff, holiday, late, workedMinutes ... } }], sessions { halves { PRESENT, ABSENT, MISSED_PUNCH, LEAVE, ON_DUTY, WEEKLY_OFF, HOLIDAY }, peopleWith { MISSED_PUNCH, ABSENT, LATE, LEAVE, ON_DUTY, CORRECTED } } }` - the muster's rows (`daysService.musterOfPeople`, one copy); `sessions` (the page's "month by status" card, 2026-12-18 - it follows the filters): the sessions worked out so far of everyone the filters list (all pages), by status (the page shows them in days - half the sessions - or in sessions), and `peopleWith` how many of the people the other filters list have that mark on a day (what `onlyWith` that mark would list - unchanged by `onlyWith` itself).
- **What it does:** the lock review page (`/manage/payroll/lock/<yyyy-mm>`, the user, 2026-12-18): everyone employed at some point in the attendance month, one row a person, each day's two sessions, so the month is checked before it is locked. Filters narrow before paging; "only people with" matches the month's marked people in memory (no list of ids in a query). Only the page's people are worked out.
- **Errors:** `400` · `403`.

### `attendance.locks.exportReview`
- **HTTP:** `POST /api/rpc/attendance/locks/exportReview` · **Code:** `backend/src/modules/attendance/locks/`
- **Access:** Payroll month lock: View for **all companies** (checked in the service).
- **Scope:** as `review` - the whole group.
- **Input:** as `review` without `page` / `pageSize`.
- **Returns:** Excel file `attendance-review-<yyyy>-<mm>.xlsx` - a sheet named by the month: code, name, company, plant, department, current sales classification, two columns a day ("26 I", "26 II" - each session's code; `*` on the first session of a late day; NS a past working day not settled), the totals and hours worked; a "Codes" sheet (the muster's); the review notes with the filters.
- **What it does:** everyone the filters list (not one page), worked out a thousand people at a time - a whole group's ids never go into one query.
- **Errors:** `400` · `403`.

### `attendance.holidays.list`
- **HTTP:** `POST /api/rpc/attendance/holidays/list` · **Code:** `backend/src/modules/attendance/holidays/`
- **Access:** Attendance setup: View (2026-11-24 - was any logged-in employee; employees see their own: `mine`).
- **Scope:** not limited by data access - every list's holidays (dates and names, no one's records), for the setup page.
- **Input:** `{ year, holidayListId? (only that list's) }`
- **Returns:** `[{ id, date, name, portion (FULL_DAY | FIRST_HALF | SECOND_HALF - the part of the day off), mode (AUTOMATIC | ON_APPLICATION), allowHalfDay, leaveType {id, code, name} | null, category {id, name, tone}, lists [{id, name, companyId}] }]` by date.
- **What it does:** a year's holidays (2026-11-24 - each in the holiday lists that have it). Who gets which comes from the list each employee follows (`attendance.holidayLists.*`).
- **Errors:** `400`.

### `attendance.holidays.mine`
- **HTTP:** `POST /api/rpc/attendance/holidays/mine` · **Code:** `backend/src/modules/attendance/holidays/`
- **Access:** Logged in.
- **Scope:** not limited by data access - the caller's own holidays only.
- **Input:** `{ year }`
- **Returns:** `{ holidayList {id, name} | null (followed today), next {from, holidayList} | null (a change set for later), holidays [{ id, date, name, portion, mode, allowHalfDay, leaveType {id, code, name} | null, category {id, name, tone}, list {id, name} }] }` by date.
- **What it does:** "My holidays" (the user, 2026-11-24 - the Holidays page, /holidays, a tab beside My leave for every employee since 2026-11-25): the holidays of the list the caller follows on each date of the year (a list changed in the year: each part its own); automatic ones are days off, an on-application one is theirs to apply for (`leave.applications.apply` with its leave type). No list: none. Their applications and balances come from `leave.applications.mine` / `leave.balances.get`.
- **Errors:** `400`.

### `attendance.holidays.create`
- **HTTP:** `POST /api/rpc/attendance/holidays/create` · **Code:** `backend/src/modules/attendance/holidays/`
- **Access:** Attendance setup: Edit.
- **Scope:** every list it goes in: a company's list - Attendance setup Edit for that **whole company**; a list of every company - for **all companies** (`403`).
- **Input:** `{ date, name, categoryId (a category in use), portion? (default FULL_DAY), holidayListIds (1-200, lists in use), mode? (AUTOMATIC default | ON_APPLICATION - 2026-11-24), leaveTypeId? (ON_APPLICATION: required - a leave type in use, "only on its holiday dates"; AUTOMATIC: none), allowHalfDay? (ON_APPLICATION: half of it may be taken) }` - an on-application holiday is a whole day (`portion` FULL_DAY).
- **Returns:** the holiday, as `list`.
- **What it does:** adds a holiday to the lists (one holiday, shared by them - 2026-11-24): everyone following one of them that day is off - the whole day, or that half (the other half worked); an ON_APPLICATION one is a working day unless they apply for it (leave of its type, approved - the day then a holiday for them). A day already passed works that attendance month out again for those whose days of it are already worked out (never a month before attendance started - 2026-11-24). Leave counts by the same days.
- **Errors:** `400` a retired list or category · `403` · `404` no such list / category · `409` one of the lists already has a holiday that day, or the date is in a locked attendance month (2026-11-23).

### `attendance.holidays.update`
- **HTTP:** `POST /api/rpc/attendance/holidays/update` · **Code:** `backend/src/modules/attendance/holidays/`
- **Access:** Attendance setup: Edit.
- **Scope:** as `create`, for every list it is in and every list it goes in (`403`).
- **Input:** `{ id, ...the fields of create (optional) - holidayListIds: the lists that have it from now on }`
- **Returns:** the holiday, as `list`.
- **What it does:** changes a holiday; moved, put in other lists, another part of the day or how it is given: both dates must be in open months and are worked out again (as `create`); a new name or category alone may be fixed in a locked month (2026-11-23). An on-application holiday changed (2026-11-24): the leave taking it, waiting or approved, that no longer fits (another date, off the person's list) is cancelled - an approved one's days given back, the employee e-mailed. One whose day has passed and that someone took is never moved, put in other lists or given otherwise (the user, 2026-11-25) - a new name or category is fine.
- **Errors:** as `create` · `404` · `409` an on-application holiday already passed and taken (2026-11-25).

### `attendance.holidays.delete`
- **HTTP:** `POST /api/rpc/attendance/holidays/delete` · **Code:** `backend/src/modules/attendance/holidays/`
- **Access:** Attendance setup: Edit.
- **Scope:** every list it is in (as `create`, `403`).
- **Input:** `{ id }`
- **Returns:** `{ deleted: true }`.
- **What it does:** removes a holiday from every list (its month worked out again, as `create`) - not in a locked attendance month (2026-11-23). An on-application one: the leave taking it is cancelled and its days given back (the employee e-mailed - 2026-11-24) - never one already passed and taken (the user, 2026-11-25).
- **Errors:** `403` · `404` · `409` a locked month, or an on-application holiday already passed and taken.

### `attendance.holidays.copyYear`
- **HTTP:** `POST /api/rpc/attendance/holidays/copyYear` · **Code:** `backend/src/modules/attendance/holidays/`
- **Access:** Attendance setup: Edit.
- **Scope:** only the lists the viewer may change (as `create`) - a holiday's other lists are left out; nothing outside the data access is copied into.
- **Input:** `{ year }` - copies `year - 1` into `year`.
- **Returns:** `{ copied, skipped }`.
- **What it does:** "copy from last year" (the user, 2026-11-24): each holiday of the year before, on the same day and month (29 Feb -> 28 Feb), with its name, category, part of the day and how it is given, into the same lists; a list that already has a holiday that day keeps it; days in a locked month are left out. HR then moves the festivals whose dates differ.
- **Errors:** `400` · `403`.

### `attendance.holidayLists.list`
- **HTTP:** `POST /api/rpc/attendance/holidayLists/list` · **Code:** `backend/src/modules/attendance/holiday-lists/`
- **Access:** any logged-in employee; `includeInactive` needs Attendance setup: View.
- **Scope:** not limited by data access - list names and the plants they are the default of, no one's records.
- **Input:** `{ includeInactive? }` (optional)
- **Returns:** `[{ id, name, companyId, isActive, company {id, code, name} | null, defaultPlants [{id, plantCode, name, companyId}] }]` by name.
- **What it does:** the named holiday lists (2026-11-24 - "Corporate", "RML6 Plant"); each employee follows one from a date (`assign`, the joining day, `fillMissing`; who follows which: `attendance.shifts.schedules`). `company` null = a list every company may use.
- **Errors:** `403` retired ones without Attendance setup: View.

### `attendance.holidayLists.create`
- **HTTP:** `POST /api/rpc/attendance/holidayLists/create` · **Code:** `backend/src/modules/attendance/holiday-lists/`
- **Access:** Attendance setup: Edit.
- **Scope:** a company's list: Attendance setup Edit for that **whole company** (`assertWholeSlice`); a list for every company: for **all companies** (`assertGroupWide`) - `403`.
- **Input:** `{ name (unique), companyId? (empty = every company) }`
- **Returns:** the list, as `list`.
- **What it does:** adds a holiday list.
- **Errors:** `400` · `403` · `404` no such company · `409` the name is taken.

### `attendance.holidayLists.update`
- **HTTP:** `POST /api/rpc/attendance/holidayLists/update` · **Code:** `backend/src/modules/attendance/holiday-lists/`
- **Access:** Attendance setup: Edit.
- **Scope:** as `create`, for the company it belongs to and, when moved, the one it goes to (`403`).
- **Input:** `{ id, name?, companyId? (null = every company), isActive? }`
- **Returns:** the list, as `list`.
- **What it does:** renames, gives the list to another company (or to every company) or retires it.
- **Errors:** `400` · `403` · `404` · `409` the name is taken; moved to a company while it is the default of another company's plant or followed (today or from a later date) by employees of another company; retired while it is a plant's default or still followed by employees (2026-11-24).

### `attendance.holidayLists.setPlantDefault`
- **HTTP:** `POST /api/rpc/attendance/holidayLists/setPlantDefault` · **Code:** `backend/src/modules/attendance/holiday-lists/`
- **Access:** Attendance setup: Edit.
- **Scope:** a plant's setting - Attendance setup Edit for that **whole plant** (`assertWholeSlice`, `403`).
- **Input:** `{ plantId, holidayListId (null = no default) }`
- **Returns:** `{ plantId, holidayList {id, name} | null }`.
- **What it does:** the list offered on the joining day for the plant, and given by `fillMissing` to the plant's employees without a list (2026-11-24) - HR may give a person another (`assign`); moving plant keeps the list. A list in use, of the plant's company or of every company. Not dated: it decides only what is given next.
- **Errors:** `400` a retired list or another company's · `403` · `404` no such plant / list.

### `attendance.holidayLists.assign`
- **HTTP:** `POST /api/rpc/attendance/holidayLists/assign` · **Code:** `backend/src/modules/attendance/holiday-lists/`
- **Access:** Attendance setup: Edit.
- **Scope:** each employee: Attendance setup Edit covering the employee (outside the View data access `404`, View only `403`).
- **Input:** `{ employeeCodes (1-2000), holidayListId, effectiveFrom }`
- **Returns:** `{ assigned, unchanged }` - `unchanged`: already following that list from that day, with no later change.
- **What it does:** the employees follow the list from the date until their next row (one per employee per date, a row the same day replaced) - HR's change of one person or many (ticked on Attendance setup > Schedules, or added in the drawer); the days before keep the list they had. A list in use, of each employee's company or of every company. From a day already passed, the holidays' dates since then are worked out again for them (2026-11-24) - only months of theirs already worked out. Their leave taking on-application holidays still to come that are not on the new list is cancelled (an approved one's days given back, the employee e-mailed); one already passed stays (2026-11-25).
- **Errors:** `400` an unknown code, a retired list, another company's list · `403` · `404` no such list · `409` a locked attendance month on or after the date.

### `attendance.holidayLists.ofEmployee`
- **HTTP:** `POST /api/rpc/attendance/holidayLists/ofEmployee` · **Code:** `backend/src/modules/attendance/holiday-lists/`
- **Access:** Logged in.
- **Scope:** one's own record, or Employees View covering the employee (`getEmployeeFor` - outside it `404`).
- **Input:** `{ employeeCode }`
- **Returns:** `{ holidayList {id, name} | null (none: no holidays), since, next {from, holidayList} | null }`.
- **What it does:** the holiday list the employee follows today - its name on the profile's Job tab (the user, 2026-11-25). Given / changed on Attendance setup > Schedules (`assign`).
- **Errors:** `404`.

### `attendance.holidayLists.fillMissing`
- **HTTP:** `POST /api/rpc/attendance/holidayLists/fillMissing` · **Code:** `backend/src/modules/attendance/holiday-lists/`
- **Access:** Attendance setup: Edit.
- **Scope:** the employees inside the viewer's Attendance setup **Edit** data access (`scopeOf`), employed today or joining later.
- **Input:** `{ dryRun? }` - true: only count.
- **Returns:** `{ withoutList, toGive, given, noDefault [{plant, employees}] }` - `noDefault`: plants without a default where people still wait, most first.
- **What it does:** everyone without any holiday list gets their plant's default (in use, of their company or every company) from their joining day - or the day after the last locked attendance month after it. For go-live and for employees added directly or imported (the joining day sets the list itself). The holidays' dates already passed are worked out again for them - only months of theirs already worked out (never days before attendance started).
- **Errors:** `403`.

### `attendance.holidayCategories.list`
- **HTTP:** `POST /api/rpc/attendance/holidayCategories/list` · **Code:** `backend/src/modules/attendance/holiday-categories/`
- **Access:** any logged-in employee; `includeInactive` needs Attendance setup: View.
- **Scope:** not limited by data access - one list shared by every company.
- **Input:** `{ includeInactive? }` (optional)
- **Returns:** `[{ id, name, tone (NEUTRAL | INFO | GOLD | POSITIVE | WARNING | NEGATIVE), isActive }]` by name.
- **What it does:** HR's holiday categories (2026-11-24 - National, Festival, Election...) and the colour each shows in (the app's pill tones).
- **Errors:** `403` retired ones without Attendance setup: View.

### `attendance.holidayCategories.create`
- **HTTP:** `POST /api/rpc/attendance/holidayCategories/create` · **Code:** `backend/src/modules/attendance/holiday-categories/`
- **Access:** Attendance setup: Edit.
- **Scope:** shared by every company - Attendance setup Edit for all companies (`assertGroupWide`, `403`).
- **Input:** `{ name (unique), tone }`
- **Returns:** the category.
- **What it does:** adds a holiday category.
- **Errors:** `400` · `403` · `409` the name is taken.

### `attendance.holidayCategories.update`
- **HTTP:** `POST /api/rpc/attendance/holidayCategories/update` · **Code:** `backend/src/modules/attendance/holiday-categories/`
- **Access:** Attendance setup: Edit.
- **Scope:** as `create`.
- **Input:** `{ id, name?, tone?, isActive? }`
- **Returns:** the category.
- **What it does:** renames, recolours or retires a category (a retired one is offered no more).
- **Errors:** `400` · `403` · `404` · `409` the name is taken.

### `POST /api/v2/attendance/asca/swipes`
- **HTTP:** `POST /api/v2/attendance/asca/swipes` (also accepted at `/v2/attendance/asca/swipes` on the backend) · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Dedicated HRMS API ID and RSA signature over the exact decoded `swipes` string, using the existing greytHR-compatible SHA1withRSA signature format with a separate HRMS key pair. Disabled until both settings are configured.
- **Scope:** Group-wide system ingestion limited to employee codes explicitly named in the signed batch and resolved by HRMS, including code history. Returns counts and error line numbers only. Door names confer no access or placement.
- **Input:** URL-encoded form (max 256 KiB), with exactly one string each for `id`, `swipes` and base64 `sign`. Up to 500 non-empty CRLF/LF-delimited rows of `ISO timestamp with offset,employee code,door name,direction`. Selected punches span at most 62 days. Direction `1` is In, `0` is Out, an empty or omitted fourth field is ignored. Other direction values are invalid.
- **Returns:** HTTP 200 `{added,duplicates,ignored}`. A fully ignored batch is a successful no-op.
- **What it does:** Saves selected punches as Device events, deduplicated by resolved employee or source code, exact instant and door (2026-12-15: another door's swipe of the same instant is saved as well). The same door at the same instant with another direction, or another owner, is conflicting evidence and never replaces existing evidence. New raw punches and recalculation of affected employees' adjacent open work dates commit together. Locked attendance results stay frozen even if raw evidence arrives late.
- **Errors:** 400 malformed form/row, 401 invalid credentials/signature, 404 disabled, 409 conflicting evidence, 413 oversized body, 415 unsupported media type, 422 unknown employee code, 500 processing failure. No partial batch is committed.

### `POST /api/v2/attendance/kent/webhook`
- **HTTP:** `POST /api/v2/attendance/kent/webhook` (also accepted at `/v2/attendance/kent/webhook` on the backend) · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** `Authorization: Bearer <secret>` over HTTPS. A valid secret can be verified before configuring the Kent field profile. Processing starts only when the profile is configured.
- **Scope:** Group-wide system ingestion from the configured Kent account only, limited to explicitly supplied employee codes resolved by HRMS. Source account, company and device values grant no employee placement authority. Returns counts and error row numbers only.
- **Input:** JSON array (256 KiB, 1–500 records) with `accountId` (string or integer), `empId` (string), `deviceName` (string), `time` (ISO timestamp with offset, or Unix seconds/milliseconds as configured) and the configured direction field with an exact string/integer value. Additional Kent fields are discarded. Blank or null direction is ignored. An explicitly configured sentinel is also ignored. Omitted direction is rejected unless IT has enabled it as the confirmed no-selection representation.
- **Returns:** HTTP 200 `{added,duplicates,ignored}`.
- **What it does:** Maps device selections to `1` or `0` and feeds standard swipe rows into the existing transactional ingestion. Retries are deduplicated across both transports. Locked attendance stays frozen.
- **Errors:** 400 malformed payload, timestamp or direction, 401 invalid secret, 403 wrong Kent account, 404 disabled, 409 conflicting evidence, 413 oversized body, 415 unsupported media type, 422 unknown employee code, 500 processing failure, 503 awaiting a confirmed field profile. Failed batches commit no rows.

### `attendance.punches.preview`
- **HTTP:** `POST /api/rpc/attendance/punches/preview` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: Edit.
- **Scope:** Per-row Attendance setup Edit at the employee's legal placement. Outside-scope and unknown identities are indistinguishable and masked for scoped importers; group-wide operators can identify unmatched source codes. File Company text never grants scope.
- **Input:** `{file: File (.xlsx / CSV / text), reviewToken?: 64-hex, page?:1..1000, search?:string≤100, onlyReview?:boolean}`; 1–10 MB, at most 100,000 rows (raised from 50,000 by the user, 2026-12-14) and 62 days per file. Token is ignored for preview; page/search/onlyReview filter only the derived daily view.
- **Returns:** counts `rowCount,ready,duplicates,skipped,conflicts,unknownDirections,unmatchedCodes,employees,deviceCount`; `from,to` (readable authorised candidate date strings or null), `directionColumn`, `reviewToken`, first 100 review notes including ready Unknown labels (`issues` with `issueCount`), first 20 ready rows (`sample`); `daily:{items,total,all,needsReview,page,pages}` (50 day summaries per page). Daily rows contain scoped employee name/code, work date, zone/shift, observed first labelled In/last labelled Out, next-day marker, worked minutes or null, complete/review state and reason, locked marker, punch count and first 100 evidence punches. Rows show source row, scoped employee code, local timestamp+zone, device, location, source label, direction, result and explanation.
- **What it does:** Read-only review; no upload or punch is saved. Recognition Logs headers Employee ID / Date / Time / Device Name / Attendance Type work directly; its Location and Source columns (2026-12-14) are read as labels (Location ≤200, Source ≤100 characters). S.No, Employee Name, Department and Company are not read - names and placement come from the employee record. Blank direction becomes UNKNOWN; unrecognised values/numeric vendor codes are rejected. Strict date/time validation, quoted multiline CSV, unique headers. One punch is code + instant + device (the user, 2026-12-15 - was code + instant): two devices' reads at one time (the file's Time - a Kent Excel gives the minute) are both saved; exact code+instant+device+direction duplicates are skipped; the same device at one code+instant with another direction or owner blocks every conflicting source row, except a blank (Unknown) row beside an In/Out of the same device and time, which is skipped and the In/Out kept (the user, 2026-12-15; a saved blank is never overwritten). Historical null-direction evidence is never overwritten. Unknown employee codes are blocked until corrected (no guessed time zone); old employee codes still resolve through employee-code history. Locked-period/future/invalid rows are blocked. Near-time taps remain evidence. Daily grouping reuses the attendance engine’s shift windows/night ownership and boundary calculation, combining eligible new rows with stored evidence without writes. Unclear, conflicting and out-of-window evidence is visible for review; worked hours are null until clear. Existing corrections/leave/pay are not simulated. Preview token binds the daily evidence as well as import row decisions.
- **Punch windows (user, 2026-12-15):** a day's punches outside its attendance policy's early-in / late-out limits are listed but never its In / Out; a day left without both is REVIEW with "Punches outside the policy punch window are ignored".
- **Shift hand-over (2026-12-03):** labelled Out taps, including near repeats, belong to the ending shift and subsequent In taps to the starting shift. Timestamp-only history retains the largest-gap hand-over rule; Unknown taps keep their nearest-shift raw ownership and do not interfere with explicit Out/In hand-over (2026-12-05); interleaved explicit labels keep their nearest shift, and each day takes its first In and last Out (2026-12-15).
- **Unknown policy (user, 2026-12-05):** Raw Unknown taps remain visible and counted, but are ignored in explicit In/Out pairing, worked time and labelled hand-over. The first In and the last Out after it make the day (the user, 2026-12-15 - replaces a valid alternating sequence); no In, or no Out after it, follows the existing missed-punch rule. Locked saved attendance is never rewritten.
- **Errors:** BAD_REQUEST unreadable/oversized/empty/ambiguous-header file; FORBIDDEN area; UNAUTHORIZED.

### `attendance.punches.exportReview`
- **HTTP:** `POST /api/rpc/attendance/punches/exportReview` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: Edit.
- **Scope:** Exactly preview's live per-row scope, with outside-scope identity/device/time values masked. No broader access through export.
- **Input:** Same file input as preview.
- **Returns:** Excel with Daily In and Out summaries plus every source row and current explanation (including blocked/duplicates). Employee names on daily summaries come from scoped employee records, not the file; source Company text is never trusted. The report covers the complete file, independent of the on-screen daily search/page/filter.
- **What it does:** Revalidates the source and downloads a complete diagnostic without saving punches.
- **Unknown policy (user, 2026-12-05):** Raw Unknown taps remain visible and counted, but are ignored in explicit In/Out pairing, worked time and labelled hand-over. The first In and the last Out after it make the day (the user, 2026-12-15 - replaces a valid alternating sequence); no In, or no Out after it, follows the existing missed-punch rule. Locked saved attendance is never rewritten.
- **Errors:** Same as preview.

### `attendance.punches.upload`
- **HTTP:** `POST /api/rpc/attendance/punches/upload` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: Edit.
- **Scope:** Same live per-row legal-placement Edit rules as preview; row scope is rechecked inside the commit transaction. Unknown codes are not imported. No grants arise from file Company/device values.
- **Input:** `{file,reviewToken}` from preview; limits as preview. A missing token is rejected.
- **Returns:** preview summary plus `{uploadId,added,recalculated,queued,errors: first 50 blocked-row explanations}` - `queued`: the recalculation was saved as a background run (2026-12-15).
- **What it does:** Checks the whole review again first (the preview's fingerprint, day view included) and refuses a changed preview; then, under the import lock, checks each row's decision again (duplicates/conflicts/scope/locks) and refuses any change since - the slow day review stays outside the lock (2026-12-15: a 76,000-row file ran past the 2-minute transaction). Serializes concurrent imports. Stores only new eligible raw punches, retaining IN / OUT / UNKNOWN, source device and, when the file has them, its Location and Source text (`Punch.location`, `Punch.sourceLabel` - labels only, never placement or access). Upload history is audited; raw punches retain existing non-history policy. No old punch is updated. Recalculates adjacent open work dates (including overnight shifts) of the file's people and their plants: for more than 100 people the recalculation is saved in the import's transaction as a background run (`attendance.recalculations.*`, 2026-12-15 - `queued:true`, `recalculated:false`; progress and any failure show on Attendance setup, retried there). If an immediate recalculation fails after durable import, returns `recalculated:false` rather than falsely suggesting raw rows were rolled back; the UI offers an explicit retry without importing again; Earlier uploads also provides the retry control. Locked attendance results remain unchanged.
- **Unknown policy (user, 2026-12-05):** Raw Unknown taps remain visible and counted, but are ignored in explicit In/Out pairing, worked time and labelled hand-over. The first In and the last Out after it make the day (the user, 2026-12-15 - replaces a valid alternating sequence); no In, or no Out after it, follows the existing missed-punch rule. Locked saved attendance is never rewritten.
- **Errors:** BAD_REQUEST missing preview/no new eligible punches/file validation; CONFLICT stale preview; FORBIDDEN area; UNAUTHORIZED.

### `attendance.punches.recalculate`
- **HTTP:** `POST /api/rpc/attendance/punches/recalculate` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: Edit.
- **Scope:** Own source upload or group-wide Attendance setup Edit, plus current Edit covering every matched employee in it. Refuses partial scope before any recalculation; no outside-scope punches returned.
- **Input:** `{uploadId: positive int}`.
- **Returns:** `{recalculated, queued}` - `recalculated:true` after an immediate open-date recalculation succeeded; for more than 100 people `queued:true`: saved as a background run (`attendance.recalculations.*`, 2026-12-15).
- **What it does:** Explicit retry after durable import/calculation failure; also available from Earlier uploads. Reuses stored punches, employee timezones and adjacent work-date windows. Never imports a second copy or changes locked attendance. Failure remains visible and retryable.
- **Unknown policy (user, 2026-12-05):** Raw Unknown taps remain visible and counted, but are ignored in explicit In/Out pairing, worked time and labelled hand-over. The first In and the last Out after it make the day (the user, 2026-12-15 - replaces a valid alternating sequence); no In, or no Out after it, follows the existing missed-punch rule. Locked saved attendance is never rewritten.
- **Errors:** NOT_FOUND inaccessible source; FORBIDDEN incomplete current scope; UNAUTHORIZED; BAD_REQUEST invalid id; calculation failure propagates through the shared handler.

### `attendance.recalculations.list`
- **HTTP:** `POST /api/rpc/attendance/recalculations/list` · **Code:** `backend/src/modules/attendance/recalculations/`
- **Access:** Attendance setup: View.
- **Scope:** one's own runs (the changes one saved), or every run with Attendance setup View over the whole group (as the punch upload history). Not people's records: what was changed, the dates and how many people - never who they are.
- **Input:** none.
- **Returns:** `[{ id, reason, from, to, status (WAITING | RUNNING | DONE | FAILED), everyone, totalPeople (null until known), donePeople, attempts, error, startedAt, finishedAt, createdAt, by: { employeeCode, name } | null, canRetry }]` - the open ones and those finished in the last 30 minutes, oldest first.
- **What it does:** the background recalculations (approved by the user, 2026-12-15): a change of a shift's times, a schedule pattern, a policy, schedules / rosters / a punch file for more than 100 people saves a run (`AttendanceRecalculation`) with the change; the worker (`attendance.runRecalculations`, every minute, at most 4 minutes a run) works it out 500 people at a time in id order, keeping its place; a failure is tried again by itself up to 3 times, then stays FAILED. Waiting changes not yet started are merged into one run. Attendance setup shows them at the top, the failed ones in red with the reason and a Retry; a month with one open over its days cannot be locked.
- **Errors:** `401` · `403` no Attendance setup View.

### `attendance.recalculations.retry`
- **HTTP:** `POST /api/rpc/attendance/recalculations/retry` · **Code:** `backend/src/modules/attendance/recalculations/`
- **Access:** Attendance setup: Edit.
- **Scope:** the one who made the change, or Attendance setup Edit over the whole group (a run covers whoever the change reached - it re-runs a recalculation already allowed, never a new one); someone else's run without whole-group View reads as not found.
- **Input:** `{ id: positive int }`
- **Returns:** `{ retried: true }`.
- **What it does:** a FAILED run waits again (tries counted afresh, the reason cleared) and the worker goes on from the last person done.
- **Errors:** `404` unknown or not one's own · `403` whole-group View only · `409` not failed (waiting, running or done).

### `attendance.punches.uploads`
- **HTTP:** `POST /api/rpc/attendance/punches/uploads` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: View.
- **Scope:** Group-wide Attendance setup View sees ingestion history; other operators see only source files they supplied (createdById), never other operators' filenames/counts.
- **Input:** none.
- **Returns:** latest 30 `{id,fileName,rowCount,addedCount,duplicateCount,unmatchedCount,createdAt,by}`.
- **What it does:** Earlier uploads; new rejected unmatched source codes are not retained as unplaced punches. Old unmatched counts remain historical facts.
- **Errors:** UNAUTHORIZED, FORBIDDEN.

### `attendance.punches.unmatched`
- **HTTP:** `POST /api/rpc/attendance/punches/unmatched` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: View.
- **Scope:** Old unplaced machine codes require group-wide Attendance setup View; scoped operators receive an empty list because unplaced codes have no trusted company.
- **Input:** none.
- **Returns:** `[{code,punches,first,last}]`.
- **What it does:** Legacy retained unmatched-code queue; new imports require a known employee first.
- **Errors:** UNAUTHORIZED, FORBIDDEN area.

### `attendance.punches.mobile`
- **HTTP:** `POST /api/rpc/attendance/punches/mobile` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Employee self-service only.
- **Scope:** the logged-in employee only, active or on notice and employed on the work-location day. No employee or site supplied by the client.
- **Input:** all required. `direction` IN or OUT, numeric `latitude` −90…90 and `longitude` −180…180, positive number `accuracyMeters`, Date `capturedAt` within 60 seconds past to 5 seconds ahead.
- **Returns:** `{ direction, time }` with local HH:mm.
- **What it does:** checks the reported accuracy circle against the active assigned fence. Records server time, MOBILE source, site ID, distance and accuracy only, recalculating open attendance in the same transaction.
- **Errors:** 400 invalid, stale or uncertain reading, closed attendance period per attendance lock rules, 401 signed out, 403 role portal, unavailable site or outside radius, 409 repeated direction within a minute or conflicting punch.

### `attendance.punches.addManual`
- **HTTP:** `POST /api/rpc/attendance/punches/addManual` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: Edit - **testing only** (2026-11-22): refused when the server runs in production (`NODE_ENV=production`); the screen shows it only in the dev build.
- **Scope:** the employee: Attendance setup Edit covering them (outside the View data access `404`, View only `403`).
- **Input:** `{ employeeCode, date, times: ["09:02", "18:10"] (1-10, HH:MM on the employee's work-location clock) }`
- **Returns:** `{ added, duplicates }`.
- **What it does:** adds punches typed by hand for one employee on one day - stored like uploaded punches (the same punch kept once), with the device "Manual entry (testing)" - and works the day (and the day before, for a night shift) out again.
- **Errors:** `400` a time in the future · `403` production, View only · `404` unknown employee or outside the data access · `409` a locked month.

### `attendance.punches.link`
- **HTTP:** `POST /api/rpc/attendance/punches/link` · **Code:** `backend/src/modules/attendance/punches/`
- **Access:** Attendance setup: Edit.
- **Scope:** Group-wide Attendance setup Edit is required because unmatched codes have no trusted placement. Target employee must also pass Edit. Linking serializes with new file imports.
- **Input:** `{ code, employeeCode }`
- **Returns:** `{ linked }`.
- **What it does:** gives every unmatched punch of a code to an employee; their days are worked out again.
- **Errors:** `403` · `404` unknown employee / no such unmatched code.

### `attendance.rosters.grid`
- **HTTP:** `POST /api/rpc/attendance/rosters/grid` · **Code:** `backend/src/modules/attendance/rosters/`
- **Access:** Attendance setup: View (part of the attendance setup since 2026-11-22 - until then a manager's team, an HOD's department or Attendance: View).
- **Scope:** only employees inside the caller's Attendance setup View data access.
- **Input:** `companyIds?`, `search?` (code or name), `from`, `to` (at most 6 weeks), `onlyChanges?` (2026-11-22: only the people with a roster day in the range)
- **Returns:** `{ days, shifts, canEdit (Attendance setup Edit), rows: [{ employeeCode, name, department, designation, cells: [{ date, entry {shiftId (null = off), published} | null, planned {kind, shiftId, holiday, halfDay}, warnings[] }] }] }` - `planned` the default without the roster (the default shift and weekly offs, or the rotation's day - 2026-11-22); `planned.halfDay` a half day of the default shift (a roster day is always whole; a half day counts its half in the week's hours); `warnings` on roster days: less than 11h rest after the day before, more than 48h in the week (warnings only - publishing is allowed).
- **What it does:** the roster - one-off changes from the default (2026-11-22): who works which shift on which day (a draft or published day, else the default). The 48-hour warning counts every day of the week (Monday-Sunday), also those not on screen (2026-11-23). The Roster screen asks `onlyChanges` and lists only the changed days.
- **Errors:** `400` range · `403`.

### `attendance.rosters.save`
- **HTTP:** `POST /api/rpc/attendance/rosters/save` · **Code:** `backend/src/modules/attendance/rosters/`
- **Access:** Attendance setup: Edit (2026-11-22 - managers no longer roster; their people ask with a shift-change request).
- **Scope:** each employee: Attendance setup Edit covering them (outside the View data access `404`, View only `403`) - managers no longer roster (2026-11-22).
- **Input:** `{ cells: [{ employeeCode, date, shiftId (null = off) }] (1-5000) }`
- **Returns:** `{ saved, removed }` - `removed` how many days were taken off because they were set back to the default.
- **What it does:** sets days of the draft - any day; a published day stays published and is worked out again (all the save's passed published days together, once - Worked out after the save: at once for up to 100 people, otherwise saved with the change as a background run (`attendance.recalculations.*` - the user, 2026-12-15; for the whole group it ran past the gateway's wait and showed Bad Gateway).) A day set to what the default gives (shift and weekly offs, or the rotation's day) is not kept: its row is taken out, draft or published (2026-11-22 - the roster holds only real changes); a holiday or a half day by default is always kept.
- **Errors:** `400` retired shift, a locked month · `403` View only · `404` outside the data access.

### `attendance.rosters.clear`
- **HTTP:** `POST /api/rpc/attendance/rosters/clear` · **Code:** `backend/src/modules/attendance/rosters/`
- **Access:** as `save`.
- **Scope:** each employee: Attendance setup Edit covering them (outside the View data access `404`, View only `403`) - managers no longer roster (2026-11-22).
- **Input:** `{ cells: [{ employeeCode, date }] }`
- **Returns:** `{ cleared }`.
- **What it does:** takes draft days out (back to the default shift); published days stay.
- **Errors:** `403` · `404`.

### `attendance.rosters.publish`
- **HTTP:** `POST /api/rpc/attendance/rosters/publish` · **Code:** `backend/src/modules/attendance/rosters/`
- **Access:** as `save`.
- **Scope:** each employee: Attendance setup Edit covering them (outside the View data access `404`, View only `403`) - managers no longer roster (2026-11-22).
- **Input:** `{ employeeCodes (1-2000), from, to }`
- **Returns:** `{ published }`.
- **What it does:** publishes the draft days of these employees in the range - attendance follows them; days already come are worked out again. Worked out after the save: at once for up to 100 people, otherwise saved with the change as a background run (`attendance.recalculations.*` - the user, 2026-12-15; for the whole group it ran past the gateway's wait and showed Bad Gateway).
- **Errors:** `400` · `403` · `404`.

### `attendance.shiftChanges.create`
- **HTTP:** `POST /api/rpc/attendance/shiftChanges/create` · **Code:** `backend/src/modules/attendance/shift-changes/`
- **Access:** any logged-in employee (their own). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own.
- **Input:** `{ date (today onwards), kind: CHANGE | SWAP, requestedShiftId? (CHANGE: a shift id or null = off), swapWithCode? (SWAP), reason (3-500) }`
- **Returns:** the request `{ id, employee, date, kind, requestedShift, swapWith, reason, status (PENDING | APPROVED | REJECTED | CANCELLED), approvalRequestId, approval {status, held, closedAt, closedById, step {stepNo, of, who, approver, byFallback, late} | null} | null, createdAt }`.
- **What it does:** asks to change one day and raises its approval request (the approval service, kind `SHIFT_CHANGE` - 2026-11-22;
  its chain on the Approval rules page, seeded: reporting manager -> Attendance: Edit, 72 h each); the approvers decide on
  the Approvals page. Approved: the roster day - both days in a swap - is set and published at once, days already come are
  worked out again, the colleague of a swap is e-mailed. Not on a holiday; one open request per day; a swap needs the
  colleague working that day on another shift. Refused while shift change is turned off (the group-wide switch,
  `setEnabled` - 2026-12-16); so is resubmitting a request sent back.
- **Errors:** `400` past day, not employed, holiday, same shift, swapping with oneself · `403` shift change requests are turned off · `404` colleague · `409` already asked that day, or the shift-change chain is switched off.

### `attendance.shiftChanges.cancel`
- **HTTP:** `POST /api/rpc/attendance/shiftChanges/cancel` · **Code:** `backend/src/modules/attendance/shift-changes/`
- **Access:** the employee (their own request). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own.
- **Input:** `{ id }`
- **Returns:** the request, `CANCELLED`.
- **What it does:** takes back a request still waiting - its approval request is cancelled too.
- **Errors:** `404` · `409` already decided.

### `attendance.shiftChanges.mine`
- **HTTP:** `POST /api/rpc/attendance/shiftChanges/mine` · **Code:** `backend/src/modules/attendance/shift-changes/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - the caller's own.
- **Input:** none
- **Returns:** the viewer's requests (latest 50), as `create`.
- **What it does:** the employee's requests and where they stand (who has its approval now).
- **Errors:** `401`.

### `attendance.shiftChanges.setEnabled`
- **HTTP:** `POST /api/rpc/attendance/shiftChanges/setEnabled` · **Code:** `backend/src/modules/attendance/shift-changes/`
- **Access:** Attendance setup: Edit.
- **Scope:** `assertGroupWide` - one setting shared by every company, so Attendance setup Edit for all companies; else `403`.
- **Input:** `{ enabled: boolean }`
- **Returns:** `{ shiftChangeEnabled }`.
- **What it does:** turns employees' shift-change requests on or off for the whole group (the user, 2026-12-16; off until
  HR turns it on). Saved on the attendance settings row. While off, self-service hides asking for a shift change and
  `create` (and resubmitting a sent-back request) is refused; requests already sent can still be approved, rejected or
  withdrawn. `attendance.overview` returns it as `shiftChangeEnabled`.
- **Errors:** `403` not Edit for all companies.

### `attendance.shiftChanges.forApproval`
- **HTTP:** `POST /api/rpc/attendance/shiftChanges/forApproval` · **Code:** `backend/src/modules/attendance/shift-changes/`
- **Access:** logged in; requester, Attendance: View covering the employee, or approval request participant.
- **Scope:** Own request (`employeeId`), active-role `ATTENDANCE` `READ` scope covering the employee, or `approvalsService.canSeeRequest(viewer, approvalRequestId)`; else `404`.
- **Input:** `{ approvalRequestId }`
- **Returns:** the shift-change request, as `create`.
- **What it does:** loads full shift-change / swap details behind an approval request for reviewing or correcting a returned request.
- **Errors:** `404`.

### `attendance.regularizations.create`
- **HTTP:** `POST /api/rpc/attendance/regularizations/create` · **Code:** `backend/src/modules/attendance/regularizations/`
- **Access:** any logged-in employee (their own). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own.
- **Input:** `{ kind: MISSED_PUNCH (a regularization) | ON_DUTY, date (the work day, a calendar date), fromTime, toTime ("HH:MM", 24 hours, the employee's work-location clock), reason (5-500), cc? (employee codes, at most 5 - the colleagues to copy on the first approver's e-mail, 2026-12-17) }` - **by time since 2026-12-16** (the user; was `fromDate`, `toDate`, `portion`).
- **Returns:** the request `{ id, employee {employeeCode, name}, kind, fromDate, toDate (both the work day), portion (null - a request by time), fromAt, toAt (the instants), fromTime, toTime ("09:00", the work-location clock), reason, status (PENDING | APPROVED | REJECTED | CANCELLED), approvalRequestId, approval {status, held, closedAt, closedById, step {...} | null} | null, cc [{employeeCode, name}] (the colleagues copied on its first e-mail), createdAt }`. A request asked before 2026-12-16 (by halves) has its `portion` (FULL_DAY | FIRST_HALF | SECOND_HALF), possibly several days, and `fromAt` / `toAt` / `fromTime` / `toTime` null.
- **What it does:** (2026-11-22, the old HRMS's "attendance regularisation" and "official duty"; by time - the user,
  2026-12-16) asks for time to count on ONE work day - a late in, an early out or a missing punch regularized, or time on
  official duty - and raises its approval request (kind `REGULARIZATION` or `ON_DUTY`; seeded: the reporting manager, 48 h,
  then escalated to their manager). Either kind may be asked whatever the day's punches are. **Approved, the time joins the
  day's punches:** the day's in is the earlier of the real first In and `fromAt`, its out the later of the real last Out
  and `toAt` (the time joins as taps, so no real punch is dropped: an Out punched with no In still closes a day whose in
  was regularized), and the day is judged by the attendance policy exactly as a punched day - late from that in, the hours
  stayed from it (in 09:20, out 18:20 with 09:00-09:20 approved = in 09:00, present; with out 17:00 the second half is
  still absent). The day then shows those in / out and hours worked and a note ("Regularized 09:00-09:20 (punched
  09:20-18:20)"); the punches never change and no punch row is written; HR's correction still wins; every approved time
  of a day joins. ON_DUTY: a half judged present that the on-duty time covers at least half of shows ON_DUTY. Never
  overtime (overtime counts the machines' punches alone). On a weekly off / holiday the day stays what it is and the time
  shows as its in / out and hours (a comp-off claim can use them). Rules: the day is inside its **regularization window**
  now (the user, 2026-12-11: from some time after that day's own shift ends until the policy of its shift closes it -
  `attendance.regularizationPolicies.*`; once closed, only HR's correction changes the day; a request sent back keeps its
  day after the window closed, another day needs its own); the two times are read on the work-location clock as instants
  of that work day (a night shift's morning time is the next calendar day) and must lie where a real punch of the day
  could - inside the policy's punch window, and where a limit is empty up to 4 hours before the shift's start and 8 hours
  after its end - end after they start, and not be later than now; no day of a locked attendance month; employed on the
  day; **one request of a day waits at a time** (another once it is decided); **never on the same half as leave** (the
  user, 2026-12-16): the time may not fall inside a working half that has leave - or a request by halves - approved or
  waiting (what lies before the first half's end, the shift's own split, is the first half's, after it the second's);
  another half of the day is free, in any order (the morning on duty, the afternoon on leave). A time that gains nothing may still be asked (the user) - `preview` says
  beforehand what the day would become. **CC (the user, 2026-12-17 - as greytHR's "Add CC"):** up to 5 colleagues - still
  employed, with an e-mail address on record (work, else personal), never oneself - are kept with the approval request
  (`ApprovalRequestCc`) and copied (a real Cc) on the e-mail that goes to its first approver when it is sent: that e-mail
  only - never a later step, a resubmission or the result; a request held or approved at once sends no such e-mail, so
  no copy. They get nothing in the app; whoever sees the request sees them named as CC. A correction never changes them.
- **Concurrency (2026-12-03):** validates employment, the plan, the current month lock and the day's waiting request inside the creation transaction, after taking the period guard and the same employee reservation guard as leave. Two concurrent requests for one day accept only one. Resubmission uses the same guard, excludes only its own existing request, and checks the revised day. Final approval rechecks the month lock transactionally and refuses a month locked meanwhile.
- **Errors:** `400` a day whose window has not opened ("from <time>, after its shift ends") or has closed ("contact HR"), a time outside the day's ("cannot count for"), ending before it starts, later than now, not employed, a copy that cannot be sent (oneself, more than 5, no e-mail address or no longer employed) · `404` an unknown employee code to copy · `409` a request of that day already waiting, the time inside a half that has leave / a request by halves ("start the time at 13:00 or later" / "end the time by 13:00"), a locked month, the chain switched off.

### `attendance.regularizations.preview`
- **HTTP:** `POST /api/rpc/attendance/regularizations/preview` · **Code:** `backend/src/modules/attendance/regularizations/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - the caller's own day.
- **Input:** `{ date, kind?, fromTime?, toTime? }` - `kind` and both times together, or none of them.
- **Returns:** `{ date, approvers { MISSED_PUNCH, ON_DUTY } (2026-12-17: who each kind would go to, in order - `[{ who ("Reporting manager", a role's name...), approver {employeeCode, name} | null (the person of a manager / functional manager / HOD step now - through their delegation - or the one holder a role step is named to), delegatedFrom {employeeCode, name} | null }]`; a named step with nobody to decide it is left out, as raising skips it; with none left, the fallback approver; `null`: that kind is switched off - a forecast, the request is routed for real when raised), window {opensAt, closesAt}, earliest, latest ("05:00" - where a time asked may lie, the work-location clock), suggested {fromTime, toTime}, planned (WORK | WEEKLY_OFF | HOLIDAY), holiday, shift {name, start, end}, punched {inAt, outAt, punchCount} (the machines' own first In and last Out - an Out also when no In came before it; never another request's approved time), now, result, alsoChanges }` - `now` the day as it is, `result` the day with the time counted (null without a time): each `{ status, firstHalf, secondHalf, inAt, outAt, workedMinutes, lateMinutes, earlyMinutes, note } | null` (null: not worked out yet); `alsoChanges` `[{ date, from {firstHalf, secondHalf}, to {firstHalf, secondHalf}, note }]` - the OTHER days of the attendance month whose halves the time would change (a day regularized to "late but present" joins the month's late count, which can move the "every Nth late" cut onto another day).
- **What it does:** (the user, 2026-12-16) what the request form shows before sending: who will approve (2026-12-17, as greytHR's "Reviewer"), the day's shift, what the machines have, the time first offered - what the day lacks: the shift's start to the real In when one came late, the real Out to the shift's end when one left early or has no Out, the whole shift otherwise - and, with a time, what the day would become were it approved. `now` and `result` are a **dry run of the real day calculation** over the day's attendance month (the late count, leave, HR's corrections and the approved times included) - nothing is saved. The form shows `alsoChanges` as a warning and sends only once this has answered. Does not check the regularization window (it is returned) or a waiting request - `create` does.
- **Errors:** `400` not employed, a time outside the day's, ending before it starts, later than now · `409` a locked month.

### `attendance.regularizations.cancel`
- **HTTP:** `POST /api/rpc/attendance/regularizations/cancel` · **Code:** `backend/src/modules/attendance/regularizations/`
- **Access:** the employee (their own request). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own (another's request: `404`).
- **Input:** `{ id }`
- **Returns:** the request, as `create`.
- **What it does:** withdraws a request still waiting - its approval request is cancelled too (better than the old HRMS, which had no withdraw). The day may then be asked again.
- **Errors:** `404` · `409` already decided.

### `attendance.regularizations.mine`
- **HTTP:** `POST /api/rpc/attendance/regularizations/mine` · **Code:** `backend/src/modules/attendance/regularizations/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - the caller's own.
- **Input:** none
- **Returns:** the viewer's requests (latest 50), as `create` - those by time and those by halves asked before 2026-12-16.
- **What it does:** the employee's regularization / on-duty requests and where they stand.
- **Errors:** `401`.

### `attendance.regularizations.windows`
- **HTTP:** `POST /api/rpc/attendance/regularizations/windows` · **Code:** `backend/src/modules/attendance/regularizations/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - the caller's own days.
- **Input:** `{ from, to }` (calendar dates, `to` >= `from`, at most 62 days)
- **Returns:** `[{ date, opensAt, closesAt, working }]` - each day of the caller's in the range (a day not employed is left out); `working` false on a weekly off or holiday (2026-12-16: work on them can be asked too - their window opens from the end of the shift the day would have).
- **What it does:** when each of one's own days may be regularized or asked on duty (2026-12-11) - from the day's planned shift and its shift's regularization policy, as `create` checks. My attendance offers "Regularize / on duty" on a day only while it is open and says when it opens or closed; Home lists a missed punch only while it is open.
- **Errors:** `400` the range · `401`.

### `attendance.regularizations.forApproval`
- **HTTP:** `POST /api/rpc/attendance/regularizations/forApproval` · **Code:** `backend/src/modules/attendance/regularizations/`
- **Access:** logged in; requester, Attendance: View covering the employee, or approval request participant.
- **Scope:** Own request (`employeeId`), active-role `ATTENDANCE` `READ` scope covering the employee, or `approvalsService.canSeeRequest(viewer, approvalRequestId)`; else `404`. The `effect` (that employee's punches and day) is shown to the same people - those who may see or decide the request.
- **Input:** `{ approvalRequestId }`
- **Returns:** the regularization / on-duty request, as `create`, plus `effect`: while a request by time waits, `{ planned, holiday, shift, punched, now, result, alsoChanges }` as `preview` - the real punches of its day, the day as it is, what approving the request would make of it and which other days of the month it would change; null once decided and on a request by halves.
- **What it does:** loads full regularization or on-duty request details behind an approval request for reviewing or correcting a returned request - the approver decides with the real punches and the outcome in view (2026-12-16).
- **Errors:** `404`.

## approvals

One approval service every feature uses (the user, 2026-11-20 - `backend/src/modules/approvals/`): a feature raises a
request about an employee - or (payroll stage 5, approved 2026-11-27) about a whole company: a pay run; it follows the **chain** of its kind(s) one step at a time (a promotion with a hike follows the
job and the salary chain, merged - each approver asked once); the final decision goes back to the feature in the same
transaction. A step is the reporting manager, the functional manager, the HOD, anyone holding a role, or anyone with an
access at Edit - the last three only within their data access (and, for a move, covering where it goes too). A manager /
HOD step with nobody to decide it is **skipped** with the reason; a role / access step nobody holds goes to the **fallback
approver** (the role marked so - seeded "Admin" - covering the employee). The chains and the held requests are their own access area, **Approval chains** (2026-11-20); a request whose every step was skipped gets a
fallback step. If even the fallback approver has nobody, the request is **held** - never approved by itself - until its
routing is repaired and it is sent through again (a **company request** - a pay run - has role / access steps only, decided by
holders with one data-access row covering the whole company, and **no fallback approver**: with nobody to decide a step
it is held; its approvers are paid in the run they approve - the one exception to "nobody decides about themselves") (the daily job `approvals.daily` retries held ones, gives steps to a new
manager / HOD, and cancels requests of employees who left; a role / access / fallback step whose approvers are all gone - left, lost the login, the role or the data access - goes to the fallback approver, or the request is held, 2026-11-23; reminders follow each step's SLA). Nobody decides a request about
themselves or one they raised.

**SLA** (2026-11-20, the old HRMS's SLA plus "wait"): each chain step has SLA hours and an action on breach - `WAIT`
(the default: nothing moves and only its approver decides, even late; the SLA only sets the reminder - they are e-mailed
each time the SLA hours pass, and the first reminder marks the step late; **without SLA hours: wait with no reminder**,
never late), `ESCALATE` (the step ends as `ESCALATED` and a new step is added right after it: the role named on
the step, else the late approver's own reporting manager - an `ESCALATION` step, which escalates again up the line when
late - else the fallback approver), `AUTO_APPROVE`, `AUTO_REJECT`, or `EXPIRE` (the request ends as `EXPIRED`; the feature
records it as cancelled with the reason) - these need SLA hours. A fallback step the service adds itself waits with a
72-hour reminder. The due time is set when a step opens (again when the daily job gives it to a new manager). The hourly
job `approvals.timeLimits` sends the reminders and takes every other action once; a decision made a moment before wins.

**Switched off** (2026-11-20, as the old HRMS): a chain can be made inactive - new requests of its kind are then refused
(`409`) for the company of a company's own chain, or for every company without its own for the shared chain. Requests
already raised go on.

### `approvals.listToDecide`
- **HTTP:** `POST /api/rpc/approvals/listToDecide` · **Code:** `backend/src/modules/approvals/`
- **Access:** any logged-in employee. Shown the same in both portals (the user, 2026-12-09 - replaces the per-portal split of 2026-11-25): the steps named to the viewer (manager, HOD, escalation, delegated to them - decided in Employee self-service only), and the role / access / fallback steps of any role they hold (decided with that role active only), each role judged on its own (never combined).
- **Scope:** The same in both portals (2026-12-09): steps named to the viewer (as reporting / functional manager or HOD, or - a late step escalated - as the late approver's reporting manager: the relationship, CLAUDE.md section 8 rule 7) and role / access / fallback steps whose holders' data access covers the employee (and a move's new place) - never one about the viewer or raised by them.
- **Input:** none.
- **Returns:** `[{ id, feature, label (its kinds in words - "Salary revision", "Job / position change + Salary revision"), status, summary, employee {employeeCode, name} | null, company {code, name} | null (exactly one: a pay run is about its company - stage 5), requestedBy, raisedAt, closedAt, held, step
  {stepNo, of, who, approver, byFallback, note, openedAt, dueAt, late}, link, switchToSelfService, switchTo [{ id, name }] }]`, the
  oldest-waiting first. Where to switch to for deciding it (2026-12-09): `switchToSelfService` - a named step listed with a
  role active; `switchTo` - the roles the viewer holds with which they may decide a role step; neither when it is decided
  here as they are now. `status` also
  `EXPIRED` (not decided in time, its chain said so). A company request's step is the active role's when one of its
  data-access rows covers the whole company.
- **What it does:** the Approvals page's "Waiting for me".
- **Errors:** `401`.

- **Hiring / LOI (2026-12-04):** Includes candidate-subject shared requests under current named ESS/configured active-role authority and placement checks. Generic rows expose nullable `candidate: {id,name}` alongside employee/company subjects, never salary. The count includes hiring; shared history and exports retain its decisions.

### `approvals.countToDecide`
- **HTTP:** `POST /api/rpc/approvals/countToDecide` · **Code:** `backend/src/modules/approvals/`
- **Access:** any logged-in employee. The same in both portals, as `listToDecide` (2026-12-09).
- **Scope:** as `listToDecide`.
- **Input:** none.
- **Returns:** a number - the rows of `listToDecide`, those needing a role switch included.
- **What it does:** how many requests wait for the viewer's decision (the count next to Approvals in the menu).
- **Errors:** `401`.

- **Hiring / LOI (2026-12-04):** Count includes authorized candidate hiring requests through the same shared engine; named steps are decided in ESS and role steps require the configured active role - each listed in the other portal with the switch (2026-12-09).

### `approvals.listMine`
- **HTTP:** `POST /api/rpc/approvals/listMine` · **Code:** `backend/src/modules/approvals/`
- **Access:** any logged-in employee. The same in both portals (the user, 2026-12-09 - was per portal since 2026-11-25): every request the viewer raised, about themselves and about others.
- **Scope:** every request the viewer raised (about themselves, another employee, a candidate, a whole company - pay runs they sent included), in both portals. the viewer's own requests (they raised them).
- **Input:** none.
- **Returns:** the latest 100, as in `listToDecide` (without `switchTo`).
- **What it does:** the Approvals page's "My requests".
- **Errors:** `401`.

- **Hiring / LOI (2026-12-04):** Includes candidate-subject shared requests under current named ESS/configured active-role authority and placement checks. Generic rows expose nullable `candidate: {id,name}` alongside employee/company subjects, never salary. The count includes hiring; shared history and exports retain its decisions.

### `approvals.listDecided`
- **HTTP:** `POST /api/rpc/approvals/listDecided` · **Code:** `backend/src/modules/approvals/`
- **Access:** any logged-in employee. The same in both portals (the user, 2026-12-09 - was per portal since 2026-11-25): every decision of the viewer, on named and role steps.
- **Scope:** Every decision of the viewer, in both portals (2026-12-09). the viewer's own decisions - requests in which they approved or rejected a step (they could see each when deciding); not limited by data access otherwise.
- **Input:** none.
- **Returns:** the latest 200 (by when raised), as in `listToDecide`, each with `decision: { status (APPROVED | REJECTED), decidedAt, comment, isOverride, overrideScope }` - the viewer's own (the last, if they decided several steps); the latest decision first.
- **What it does:** the Approvals page's "Decided by me" (the user, 2026-11-22): what the viewer approved or rejected and where each request stands now.
- **Errors:** `401`.

- **Hiring / LOI (2026-12-04):** Includes candidate-subject shared requests under current named ESS/configured active-role authority and placement checks. Generic rows expose nullable `candidate: {id,name}` alongside employee/company subjects, never salary. The count includes hiring; shared history and exports retain its decisions.

### `approvals.get`
- **HTTP:** `POST /api/rpc/approvals/get` · **Code:** `backend/src/modules/approvals/`
- **Access:** any logged-in employee who may see it (checked in the service).
- **Scope:** the requester, someone who decided a step or is named to one once it has opened (never before - the user, 2026-12-18), someone who may decide the open step, someone who may repair it while held (Approval chains Edit covering the employee - a company request: the whole company), active Super Admin or verified Master Control while `PENDING` (2026-12-12), or as the feature allows (job changes: Employees View covering the employee; pay runs: Payroll View covering the whole company) - else `404`. Also (2026-12-09) whoever decides the open step in the other portal - their named step opened with a role active, or a role step they may decide with another of their roles - read here only (never through `canSeeRequest`, which the features' own reads use), with no confidential part until opened where it is decided.
- **Input:** `{ id: number }`
- **Returns:** `{ id, feature, label (as in listToDecide), kinds [{kind, label}], status, summary, employee | null, company | null, requestedBy, cc [{employeeCode, name}] (2026-12-17: the colleagues its raiser had copied on its first e-mail - `ApprovalRequestCc`; named to everyone who may see the request, they themselves get no access by it), raisedAt, closedAt, closedBy,
  cancelReason, held {at, reason} | null, steps [{ stepNo, who, approverType, status, byFallback, note, seesConfidential, approver,
  openedAt, decidedAt, decidedBy, comment, slaHours, onBreach, escalateRoleName, dueAt, breachedAt, autoDecided, isOverride, overrideScope, overriddenFor, late }],
  canDecide, canOverride, overrideBlockedOwn, isOwn, expectedStepId (open step id or null), decideInSelfService, decideWith [{ id, name }], canSendBack, canResubmit, resubmitInSelfService, canCancel, canRetry, seesConfidential, link }`.
  `decideInSelfService` (2026-12-09): one's named step opened with a role active - decided after switching to Employee
  self-service; `decideWith`: the roles to switch to for deciding the open role step (empty when `canDecide` or not theirs);
  `resubmitInSelfService`: one's own sent-back request opened with a role active - corrected after switching to Employee
  self-service (`canResubmit` is false there). A step's `status`: `WAITING` (not reached) | `OPEN` | `APPROVED` |
  `REJECTED` | `SKIPPED` | `CANCELLED` | `ESCALATED` (not decided in time, passed to the step after it); `approverType` also
  `FALLBACK` and `ESCALATION` (the late approver's manager). `autoDecided`: approved / rejected by its time limit, not a person.
  `link`: a pay run's page while the request is the run's current one (an older one: the runs list).
- **What it does:** one request with its whole trail.
- **Errors:** `400` invalid input · `404 NOT_FOUND`.
- **2026-12-02:** Exit-clearance has its own feature/kind; separation/waiver/clearance decision capabilities require the owning feature’s live role/scope and readiness checks. Send-back/resubmit remains supported for resignation, not termination/waiver/clearance.

- **Hiring / LOI (2026-12-04):** Includes candidate-subject shared requests under current named ESS/configured active-role authority and placement checks. Generic rows expose nullable `candidate: {id,name}` alongside employee/company subjects, never salary. The count includes hiring; shared history and exports retain its decisions.

- **Hiring subject navigation (2026-12-08):** `candidate` includes `canView`, evaluated with existing Onboarding View over the candidate placement. Request participation alone never enables the candidate-record link. Hiring decisions open the dedicated terms/sign-off workspace.

### `approvals.decide`
- **HTTP:** `POST /api/rpc/approvals/decide` · **Code:** `backend/src/modules/approvals/`
- **Access:** the open step's approver (checked in the service). A named step by its person in Employee self-service only (`403` with `data.selfServiceOnly` and "Switch to Employee self-service to decide this step" while a role is active); a role / access / fallback step only with that role active - otherwise `403`, with `data.switchTo [{id, name}]` and "Switch to <role> to decide this step" when another of the viewer's roles decides it (2026-12-09).
- **Scope:** A named step in Employee self-service only, a role / access / fallback step with that role active only (2026-11-25, the refusals say where since 2026-12-09). a named step (manager / HOD, or an escalation to the late approver's manager): the person it is named to; a role / access / fallback step: someone holding it whose data access covers the employee (and a move's new place); never the employee themselves nor the requester (`403`); not visible to the viewer `404`.
- **Input:** `{ id: number, approve: boolean, comment?: string (1-500 - required to reject), expectedStepId?: positive integer }`
- **Returns:** the request (as `get`).
- **What it does:** approves or rejects the step that waits. Approved: the next step someone can decide opens (vacant
  manager / HOD steps skipped); after the last, the request is approved and the feature acts on it (a job change applies
  at once if its day has come). Rejected: the request ends, the feature records it. The decision saves only if the step is
  still open; e-mails follow (the next approvers, the requester).
- **Since 2026-11-23 (the review):** approving a leave cancel of a year whose year end has passed is refused (`409`); an approved comp-off uses the expiry rule of `leave.compOff.claim`.
- **Errors:** `400` no reason to reject · `403` not this step's approver · `404` · `409 CONFLICT` already decided, held, or
  decided by someone a moment before.

### `approvals.listAllPending`
- **HTTP:** `POST /api/rpc/approvals/listAllPending` · **Code:** `backend/src/modules/approvals/`
- **Access:** Active `Super Admin` role (`isSuperAdmin`) or verified `Master Control` (`canUseMasterControl`, including Employee self-service) (added 2026-12-12).
- **Scope:** Group-wide pending and held approval requests across every company and workflow, gated to active Super Admin or verified Master Control (`403 FORBIDDEN` otherwise); rows indicate `isOwn` and `canOverride` (`isMaster || !isOwn`).
- **Input:** Optional `{ feature? (ApprovalFeature), filter ('ALL' | 'LATE' | 'HELD', default 'ALL'), search? (1-100 chars: request #ID, candidate #ID with the word “candidate”, summary, employee/candidate/company), page (default 1), pageSize (1-100, default 50) }`.
- **Returns:** `{ items: [...row, isOwn, canOverride, expectedStepId (open step id or null), late], total, page, pageSize, counts: { all, late, held, byFeature } }`.
- **What it does:** Lists all pending and held requests across all companies and features, newest first, in the dedicated Master Override tab. Submitter does not limit this queue.
- **Errors:** `400 BAD_REQUEST` · `401` · `403 FORBIDDEN`.

### `approvals.override`
- **HTTP:** `POST /api/rpc/approvals/override` · **Code:** `backend/src/modules/approvals/`
- **Access:** Active `Super Admin` role or verified `Master Control` (added 2026-12-12).
- **Scope:** Covers every workflow and company for active `Super Admin` and verified `Master Control`; active `Super Admin` is refused (`403 FORBIDDEN`) on own requests (`employeeId === viewer.employeeId` or `requestedById === viewer.employeeId`) — only verified `Master Control` may override own requests.
- **Input:** `{ id: number, approve: boolean, scope: 'STEP' | 'FULL_REQUEST' (default 'STEP'), reason: string (3-500 chars), expectedStepId?: positive integer or null (no open step) }`.
- **Returns:** the updated request (as `approvals.get`).
- **What it does:** Overrides a pending or held approval request when an approver missed or routing held it. `STEP` decides the open step (or releases a held request and decides its stuck step) and advances the chain; `FULL_REQUEST` approves or rejects the remaining chain at once. Marks overridden steps with `isOverride`, `overrideScope`, and `overriddenForId`, records the mandatory reason in `comment`, and still enforces each owning feature's `onApproved`/`onRejected` data-integrity preconditions.
- **2026-12-19 (the user):** a feature may act on the steps an override approves, inside the same transaction
  (`onOverrideApproved`). Hiring: approving the HR Head step (`STEP` at step 3, or `FULL_REQUEST` while step 3 is still
  pending) approves every review document not approved yet - rejected ones included - under the overrider's name, so the
  real CEO can then approve their step (their check accepts documents approved by the HR Head or by whoever overrode the
  HR Head step). Reviews sent before 2026-12-18 (no named HR Head) are unchanged.
- **Errors:** `400` missing/short reason · `401` · `403 FORBIDDEN` not Super Admin/Master Control, or Super Admin overriding own/raised request · `404` · `409 CONFLICT` sent back, already decided, stale `expectedStepId`, or feature precondition failure.

### `approvals.cancel`
- **HTTP:** `POST /api/rpc/approvals/cancel` · **Code:** `backend/src/modules/approvals/`
- **Access:** the requester, or as the feature allows (job changes: Employees Edit covering the employee; pay runs: Payroll Edit covering the whole company - the run is a draft again). Withdrawing one's own request works in both portals (the user, 2026-12-09 - was Employee self-service only since 2026-11-25).
- **Scope:** as above; not visible to the viewer `404`.
- **Input:** `{ id: number, reason?: string (1-500) }`
- **Returns:** the request.
- **What it does:** takes back a request still waiting - its steps end and the feature records it as cancelled. The
  request is closed only if it is still waiting at that moment (2026-11-23: a cancel landing just after the last
  approval used to write "cancelled" over it while the change was applied).
- **Errors:** `400` · `403` · `404` · `409` already decided (also "decided a moment ago" when an approval closed it
  while the cancel ran).

### `approvals.listHeld`
- **HTTP:** `POST /api/rpc/approvals/listHeld` · **Code:** `backend/src/modules/approvals/`
- **Access:** Approval chains: Edit.
- **Scope:** held requests of employees inside the viewer's Approval chains Edit data access (a company request: a row covering the whole company).
- **Input:** none.
- **Returns:** as `listToDecide` (with `held.reason`).
- **What it does:** the requests nobody can decide - the routing to repair (give the role, appoint the HOD, change the chain).
- **Errors:** `403`.

### `approvals.retryRouting`
- **HTTP:** `POST /api/rpc/approvals/retryRouting` · **Code:** `backend/src/modules/approvals/`
- **Access:** Approval chains: Edit.
- **Scope:** Approval chains Edit covering the employee (`403`; not visible `404`).
- **Input:** `{ id: number }`
- **Returns:** the request.
- **What it does:** sends a held request through its chain again after its routing was repaired - the step it stopped at is
  worked out afresh. It never approves anything by itself.
- **Since 2026-11-23 (the review):** a request held and released (or closed) a moment before is left alone - `409` "This request is not held".
- **Errors:** `403` · `404` · `409` not held.

### `approvals.chains.list`
- **Probation foundation (2026-11-30):** includes `PROBATION_REVIEW` in the kind catalogue, marked pending implementation; its confidential part is proposed salary. No live feature handler in this stage.
- **HTTP:** `POST /api/rpc/approvals/chains/list` · **Code:** `backend/src/modules/approvals/chains/`
- **Access:** Approval chains: View.
- **Scope:** not limited by data access (settings shared by every company). The role / access holders listed are a picker of
  names (code + name) across every company - a step can be named to any holder whose access covers the chain's whole reach.
- **Input:** none.
- **Returns:** `{ kinds: [{ kind, label, confidential (what the confidential part is, or null), chains [{ companyId | null, company {code, name} | null, isActive,
  steps [{ approverType, roleId, roleName, accessArea, approverId, approver {employeeCode, name} | null, seesConfidential, slaHours, onBreach, escalateRoleId, escalateRoleName }], updatedAt, updatedBy }] }],
  roles: [{ id, name, isApprovalFallback, holders }], areas: [{ area, label, holders }] }` - every kind (`JOB_CHANGE` "Job / position change", `SALARY_REVISION` "Salary revision", `SHIFT_CHANGE` "Shift change" - 2026-11-22), and what a step can
  name (whoever sets chains need not have Roles & access). `holders`: `[{ employeeId, employeeCode, name, everyCompany, companyIds }]` - who holds the
  role (its own data-access rows) / the access (at Edit, over all their roles) and can sign in, and how far whole: every company (`everyCompany`, may be
  picked on the shared chain) or each whole company (`companyIds`, may be picked on that company's own chain).
- **What it does:** the "Approval chains" page (its own access area since 2026-11-20, apart from Roles & access).
- **Errors:** `403`.

### `approvals.chains.save`
- **Travel:** The three Travel Budget kinds require the EMS step order. Reach Dredging requires the independent Auditor first. Active rules must pin each specialist role to an eligible holder. An inactive rule can retain unassigned role steps. No delegation, reminder time or automatic SLA decisions.
- **Probation foundation (2026-11-30):** includes `PROBATION_REVIEW` in the kind catalogue, marked pending implementation; its confidential part is proposed salary. No live feature handler in this stage.
- **HTTP:** `POST /api/rpc/approvals/chains/save` · **Code:** `backend/src/modules/approvals/chains/`
- **Access:** Approval chains: Edit.
- **Scope:** the shared chain (companyId null) is shared by every company - needs Approval chains Edit for **all companies**; a company's own chain needs Approval chains Edit for that **whole company** (`403`).
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `kind` | `JOB_CHANGE` \| `SALARY_REVISION` \| `SHIFT_CHANGE` \| `LEAVE` \| ... \| `PAY_RUN` | yes | `PAY_RUN` (stage 5) and `REGISTER_COMPARISON` (a register comparison's sign-off, the cut-over 2026-12-09 - the same rule): ROLE steps only, each role (and a role it escalates to) with Payroll View and Salary View; no `AUTO_APPROVE`; `ESCALATE` needs `escalateRoleId` |
  | `companyId` | number \| null | yes | null = the shared chain; else a company |
  | `isActive` | boolean | no | default true; false = new requests of the kind are refused (those raised go on) |
  | `steps` | array (1-10) | yes | in order: `{ approverType: REPORTING_MANAGER \| FUNCTIONAL_MANAGER \| HOD \| ROLE \| ACCESS, roleId? (ROLE), accessArea? (ACCESS), seesConfidential (default false), slaHours? (1-2160; null only with WAIT = wait with no reminder), onBreach (WAIT \| ESCALATE \| AUTO_APPROVE \| EXPIRE \| AUTO_REJECT, default WAIT - WAIT reminds every SLA hours), escalateRoleId? (ESCALATE only; empty = the late approver's manager / the fallback approver), approverId? (ROLE / ACCESS only: one holder who alone decides it - must hold the role / access, and sign in, for every company on the shared chain or the whole company on its own; empty = anyone holding it) }` - no two steps decided by the same people |

- **Returns:** `{ kind, companyId, isActive, saved: true }`
- **What it does:** creates the chain or replaces its steps, and switches it on / off. Requests already raised keep the steps they were given.
  A step named to one holder opens only for them; if they cannot decide a request (left, no login, the role or data access changed, or it is
  about them / raised by them) the fallback approver decides it, with a note why.
- **Errors:** `400` a ROLE step without an existing role, an ACCESS step without an area, a named holder who does not hold
  the role / access over the chain's whole reach, an action other than WAIT without SLA hours, a role to escalate to that does not exist (or the step's own role), two steps alike, a pay-run chain breaking its rules (above) · `403` · `404` unknown company.

### `approvals.chains.remove`
- **HTTP:** `POST /api/rpc/approvals/chains/remove` · **Code:** `backend/src/modules/approvals/chains/`
- **Access:** Approval chains: Edit.
- **Scope:** Approval chains Edit for the whole company (`403`).
- **Input:** `{ kind, companyId: number }`
- **Returns:** `{ kind, companyId, removed: true }`
- **What it does:** removes a company's own chain - its requests then follow the shared chain.
- **Errors:** `403` · `404` the company has no chain of its own for that kind.

## jobChanges

Job changes through approval (the user, 2026-11-20 - `backend/src/modules/job-changes/`): a promotion, transfer, company
transfer, redesignation, change of manager... and / or a salary revision (alone, or with the job change), asked by HR with a
reason from a day on. It goes through the approval chain(s) (`approvals`), then applies on its day - at once if the day has
come, else by the daily job `jobChanges.applyDue`, which checks everything again first (one it cannot apply stays approved
with the reason, `applyError`, and is tried again each night). Applying changes the employee, writes the job-timeline entry
(`employees.jobHistory.list`) and / or the salary row (`employees.salaryHistory`), and e-mails the employee (never the
salary figures). One open change per employee at a time (waiting for approval, or approved and waiting for its day).

### `jobChanges.create`
- **HTTP:** `POST /api/rpc/jobChanges/create` · **Code:** `backend/src/modules/job-changes/`
- **Access:** the job part: Request job changes: Edit; the salary part: Request salary changes: Edit and Employee · Salary: View
  (to start from the salary in force) - their own areas since 2026-11-21 (Employees Edit and Employee · Salary Edit no longer
  raise changes); checked in the service. A promotion with a hike needs both.
- **Scope:** the employee inside the caller's Employees View data access (`404` outside), never the caller themselves (`403`, 2026-11-21); the job part: Request job changes Edit covering the employee (`403`) - for a move (plant / department / company) also covering where they go (`403`); the salary part: Request salary changes Edit and Employee · Salary View covering the employee (`403`). Its approvers must cover both places too.
- **Input:**

  | Field | Type | Required | Rules |
  |---|---|---|---|
  | `employeeCode` | string | yes | an employee who has not left |
  | `effectiveFrom` | Date | yes | job details: after the latest timeline entry; a salary: after the latest salary and not before joining - a correction: exactly the day of a salary already saved |
  | `kind` | `PROMOTION` \| `TRANSFER` \| `COMPANY_TRANSFER` \| `REDESIGNATION` \| `MANAGER_CHANGE` \| `SALARY_REVISION` \| `SALARY_CORRECTION` \| `OTHER` | yes | `SALARY_*` change the salary only; a change of company is a `COMPANY_TRANSFER` |
  | `reason` | string | yes | 1-500 chars |
  | `companyId` | number | for `COMPANY_TRANSFER` | another active company with a code series; then `plantId` and `departmentId` are required |
  | `plantId`, `departmentId` | number | no | a plant of the (new) company - a newly chosen one active; the department runs there |
  | `workLocationId`, `designationId`, `gradeId`, `positionId` | number \| null | no | `null` clears |
  | `costCenterId` | number \| null | no | any active group cost centre (cross-company MIS allowed since 2026-12-02); if omitted on a `COMPANY_TRANSFER`, the old company's cost centre is cleared automatically |
  | `oumisPlantId`, `oumisDepartmentId` | number \| null | no | paired optional OUMIS working plant + department (`null, null` clears); active and matching the resulting cost centre's company/plant (or the legal company if no cost centre) |
  | `reportingManagerCode` | string \| null | no | an employee who has not left, not the employee, no loop |
  | `functionalManagerCode` | string \| null | no | an employee who has not left, not the employee |
  | `employmentType`, `workforceCategory` | enum | no | |
  | `salary` | object | for `SALARY_*` | `{ annualCtc (int > 0), performancePayAnnual? (int \| null), currency? (3 letters, default the current salary's), salaryStructureId? (the structure the form used - recorded only when the lines are exactly what it gives, else null; carried to the salary on approval - 2026-12-19), lines [{ salaryComponentId, monthlyAmount (up to 2 decimals) }] (1-50, each component once, active, not a `DEDUCTION`, total = annualCtc / 12 to the paisa) }` |

- **Returns:** the change, as `get`.
- **What it does:** raises the request for approval - the job chain when job details change, the salary chain when the salary
  does (both merged for a promotion with a hike). Nothing changes until it is approved and its day comes. Applying a company
  transfer gives the next code of the new company's series (the old code still signs them in, finds them and matches their
  old punches - `employee_former_codes`) and moves their document and letter files to the new code's folder; made
  `PERMANENT`, the contract end date is cleared.
- **Since 2026-11-23 (the review):** the retired-master check runs again on the apply day (a master retired meanwhile fails the apply, as a plant / cost centre already did).
- **Errors:** `400` invalid input, a day rule, nothing changes, a plant / department / cost-centre / manager / salary rule ·
  `403` (see Scope), or a change of one's own job / salary · `404` unknown employee or outside the data access · `409 CONFLICT` the employee already has an open change,
  or the approval chain of its kind (job change / salary revision) is switched off for the employee's company. Â· `400` "<master> X is no longer in use - choose one that is" - a retired company, department, work location, designation, grade or position chosen anew (one the employee already has is kept - 2026-11-23)
- **Arrears (`ARREARS`, the user 2026-12-12):** `kind` also `ARREARS` - moves a saved salary's start earlier; no job details
  or figures. Access: the salary part's areas. Input also `arrearsSalaryFrom` (Date, for `ARREARS`): the first day of a salary
  already saved; `effectiveFrom` is its new, earlier first day - after the start of the salary before it, not before joining.
  Raised through the salary revision chain; once approved the salary's start moves to `effectiveFrom` (checked again) and the
  next pay run pays the difference as arrears, however old the months. Errors also `400` "Pick the salary…", "There is no salary
  from …", "…pick a day before …", "The salary before it starts on …", "Arrears only move a salary's start…".

### `jobChanges.get`
- **HTTP:** `POST /api/rpc/jobChanges/get` · **Code:** `backend/src/modules/job-changes/`
- **Access:** any logged-in employee who may see it (checked in the service).
- **Scope:** Employees View covering the employee, or the people of its approval (`approvals.get`); the employee themselves whatever its status (2026-11-21 - their "Overview") - else `404`. The salary figures: an approver only while their step set to see them is open (not after deciding - 2026-11-21), or Employee · Salary View covering the employee (the employee themselves always) (else `salary` null, `salaryHidden` true).
- **Input:** `{ id }` or `{ approvalRequestId }` (exactly one)
- **Returns:** `{ id, employee {employeeCode, name}, effectiveFrom, kind, kindLabel, reason, status, statusLabel, changes [{ field, label,
  from, to }] (a company transfer: the company first), salary {annualCtc, performancePayAnnual, currency, lines, replaced {...} | null,
  changePercent} | null, salaryHidden, applyError, appliedAt, appliedBy, cancelledAt, cancelledBy, cancelReason, raisedAt, requestedBy,
  approvalRequestId, approval {status, held, closedAt, closedById, step {stepNo, of, who, approver, byFallback, late} | null} | null,
  canCancel }`. `status`: `PENDING` (waiting for approval) | `APPROVED` (waits for its day, or not applied) | `APPLIED` (in force) |
  `REJECTED` | `CANCELLED`. `from`: in force just before it applied (while not applied: now).
- **What it does:** one job change - the Approvals page, the Pay & career page (all three sections) and the employee's Job tab show it.
- **Errors:** `400` · `404`.
- **2026-12-12:** also returns `arrearsSalaryFrom` (Date | null - for `ARREARS`, the moved salary's first day before the move).

### `jobChanges.list`
- **HTTP:** `POST /api/rpc/jobChanges/list` · **Code:** `backend/src/modules/job-changes/`
- **Access:** without `mine`: Employees: View (`403`, checked in the service); with `mine`: any logged-in employee.
- **Scope:** without `mine`: only changes of employees inside the caller's Employees View data access. `mine: 'ABOUT_ME'`: only
  the changes of the caller themselves; `mine: 'ASKED_BY_ME'`: only the changes the caller asked for - relationships, not rows
  (the caller's own id, never one from the request), so not limited by data access.
- **Input (optional):** `{ mine?: 'ABOUT_ME' | 'ASKED_BY_ME' (not with employeeCode), employeeCode?, statuses?: status[], kinds?: kind[],
  companyIds?: number[], from?: Date, to?: Date (the day it applies from, between), page = 1, pageSize = 50 (1-200) }`
- **Returns:** `{ items: [{ id, employee, effectiveFrom, kind, kindLabel, reason, status, statusLabel, changed (labels), hasSalary,
  applyError, raisedAt, requestedBy, approval }], total, page, pageSize }` - the latest asked first. No salary figures.
- **What it does:** the Pay & career page (2026-11-21, was "Job changes"): "Change register" (without `mine`), "Raise a change"
  (`ASKED_BY_ME`, grouped pending / approved + in force / rejected / cancelled) and "Overview" (`ABOUT_ME`, the ones not in
  force); and the changes not in force yet on an employee's Job tab.
- **Errors:** `400` (also `mine` with `employeeCode`) · `403` · `404` an `employeeCode` outside the data access.

### `jobChanges.export`
- **Report presentation (2026-11-30):** filter notes now use readable statuses, dates, scope and selected placement names/codes instead of serialized request JSON. Existing access, row scope, columns and limits are retained.
- **HTTP:** `POST /api/rpc/jobChanges/export` · **Code:** `backend/src/modules/job-changes/`
- **Access:** Employees: View.
- **Scope:** as `list`.
- **Input (optional):** the filters of `list`, no paging.
- **Returns:** a file `job-changes-YYYY-MM-DD.xlsx` (up to 20 000 rows): code, name, kind, from, what changes, reason, status,
  waiting for, not applied because, asked by / on. No salary figures.
- **What it does:** the list as Excel.
- **Errors:** `400` · `403`.

- **Review format (2026-11-24):** shared Excel review-report formatting and separate Review notes sheet described above; existing data columns and authorization retained. More than 20,000 matching records returns `400 BAD_REQUEST` with instructions to narrow filters; no silently truncated workbook.

### `jobChanges.cancel`
- **HTTP:** `POST /api/rpc/jobChanges/cancel` · **Code:** `backend/src/modules/job-changes/`
- **Access:** waiting for approval: the requester, or Employees: Edit covering the employee; approved and not in force: Employees: Edit covering the employee.
- **Scope:** as Access; outside the caller's view `404`.
- **Input:** `{ id: number, reason?: string (1-500) }`
- **Returns:** the change, as `get`.
- **What it does:** cancels a change not in force yet - one waiting for approval cancels its approval too. The employee's
  slot for a new change is free again. An approved change is cancelled only if it is still approved at that moment, and
  applying one only if it is still approved (2026-11-23 - a cancel and the apply landing together no longer leave a
  cancelled change in force).
- **Errors:** `403` · `404` · `409` in force, rejected or cancelled already (also "applied a moment ago").

### `jobChanges.bulkRevisions.read`
- **HTTP:** `POST /api/rpc/jobChanges/bulkRevisions/read` · **Code:** `backend/src/modules/job-changes/bulk-revisions/`
- **Access:** Request salary changes: Edit, Employee · Salary: View, and Employees: View (`accessAllProcedure`).
- **Scope:** reads only the uploaded workbook's sheets, headings, fill counts, and active non-deduction fixed salary components; looks up no employee rows.
- **Input:** `{ file: .xlsx up to 5 MB (max 2,000 rows), sheet?: string }`; strict.
- **Returns:** `{ sheets: string[], sheet, headingRow, rows, maxRows, columns: [{ index, heading, filled, numeric, suggested: { use, salaryComponentId? } | null }], components: [{ id, name }] }`.
- **Does:** step 1 of Bulk annual increments (Pay & career › Raise a change): parses HR's Excel sheet by column position and suggests employee code/name, effective date, reason, annual variable pay, and component columns.
- **Errors:** `UNAUTHORIZED`, `FORBIDDEN`, `BAD_REQUEST` (unreadable `.xlsx`, missing sheet, > 2,000 rows).

### `jobChanges.bulkRevisions.check`
- **HTTP:** `POST /api/rpc/jobChanges/bulkRevisions/check` · **Code:** `backend/src/modules/job-changes/bulk-revisions/`
- **Access:** Request salary changes: Edit, Employee · Salary: View, and Employees: View (`accessAllProcedure`).
- **Scope:** verified row by row against `seesPart(..., 'SALARY', 'READ')` AND `hasLevelAt(..., 'SALARY_CHANGE_REQUEST', ..., 'WRITE')`; someone outside scope reads identically to an unknown code (`"No employee with this number (or outside your salary-revision access)"`) with zero leakage. Batch reads (`employeesService.listCodesForSheets`, `listSalariesForBulkRevision`, `jobChangesRepository.listOpenByEmployees`) carry `// data access:` annotations and operate strictly on matched candidate IDs.
- **Input:** `{ file, sheet?, effectiveFrom?: Date (calendar midnight UTC fallback), reason?: string (fallback), columns: [{ index, use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' | 'EFFECTIVE_FROM' | 'REASON' | 'ANNUAL_VARIABLE' | 'COMPONENT' | 'MONTHLY_TOTAL' | 'ANNUAL_FIXED_CTC' | 'IGNORE', salaryComponentId? }], save?: boolean }`; strict.
- **Returns:** `{ fileProblems: string[], rows, counts: { ready, same, skipped, problems }, matchedByNumber, monthlyTotal, currentMonthlyTotal, comparableCurrentCount, wageRule: { aboveCount, above, notEntered } | null, items: up to 250 prioritized rows [{ rowNumber, typed, employee: { employeeCode, name } | null, effectiveFrom, outcome: 'READY' | 'SAME' | 'SKIPPED' | 'PROBLEM', notes: string[] }], itemsLeftOut, saved?: number }`.
- **Does:** validates sheet setup, leading-zero code/name matching, duplicates, self/exited/non-India/non-INR/open-change skipping, effective date > joining & latest salary, breakup & total matching, identical-row (`SAME`) skipping, and wage-rule warning (`checkWagesOf`). With `save: true` and 0 `problems` (> 0 `READY` rows), runs a single transaction re-checking concurrency conflicts and creates one `ApprovalRequest` (`JOB_CHANGE`, `SALARY_REVISION`) + `JobChangeRequest` (`SALARY_REVISION`) + `JobChangeSalary` per ready row, then notifies/auto-applies post-commit (`approvalsService.finishAndNotify`).
- **Errors:** `UNAUTHORIZED`, `FORBIDDEN`, `BAD_REQUEST` (invalid file/columns or problems when saving), `CONFLICT` (concurrent open change or newer salary added before commit).

### `jobChanges.bulkRevisions.report`
- **HTTP:** `POST /api/rpc/jobChanges/bulkRevisions/report` · **Code:** `backend/src/modules/job-changes/bulk-revisions/`
- **Access:** Request salary changes: Edit, Employee · Salary: View, and Employees: View (`accessAllProcedure`).
- **Scope:** as `jobChanges.bulkRevisions.check` (outside-scope employees remain masked as unknown).
- **Input:** same as `jobChanges.bulkRevisions.check` without `save`.
- **Returns:** Excel file `bulk-salary-revisions-check.xlsx` listing every row (`Row`, `Typed number`, `Employee code`, `Employee`, `Effective from`, `Status`, `Notes`) plus `Review notes`, with no salary figures.
- **Errors:** `UNAUTHORIZED`, `FORBIDDEN`, `BAD_REQUEST`.

## leave

Leave (2026-11-22 - built after the old HRMS's rules: lv.leave_types, lv.ledger, lv.applications). Balances are a ledger
(credits / debits as rows, the balance their sum); applications are approved through the approval service (kinds `LEAVE`
and `LEAVE_CANCEL`); approved leave shows on the attendance days (`LEAVE` halves - see `attendance.days.myMonth`). The
leave year is the calendar year.

### `leave.overview`
- **HTTP:** `POST /api/rpc/leave/overview` · **Code:** `backend/src/modules/leave/`
- **Access:** Logged in.
- **Scope:** not limited by data access - counts of the caller's own reporting tree / HOD department, and the caller's own access.
- **Input:** none
- **Returns:** `{ teamSize, departmentSize, canSeeAll (Leave: View), canEdit (Leave: Edit) }`
- **What it does:** what the leave pages show first (which views exist).
- **Errors:** `401`.

### `leave.types.list`
- **HTTP:** `POST /api/rpc/leave/types/list` · **Code:** `backend/src/modules/leave/types/`
- **Access:** Logged in; retired types only with Leave: View.
- **Scope:** not limited by data access - a list shared by every company.
- **Input:** `{ includeInactive? }` (optional)
- **Returns:** `[{ id, code, name, isPaid, creditPerMonth, creditAfterMonths, maxCarryForward, maxPerRequest, allowHalfDay, countsOffDays, noticeDays, todayOrPastOnly, maxDaysBack (when it may be applied for - 2026-11-24), genders, employmentTypes, isCompOff, holidaysOnly, isActive, creditsFrom (the first month credited under the credit rules in force - 2026-11-23), createdAt }]`
- **What it does:** the leave types and their rules (seeded with the old HRMS's: CL, SL, EL, CO, ML, LWP).
- **Errors:** `401`.

### `leave.types.create`
- **HTTP:** `POST /api/rpc/leave/types/create` · **Code:** `backend/src/modules/leave/types/`
- **Access:** Leave: Edit.
- **Scope:** shared by every company - Leave Edit for all companies (`assertGroupWide`).
- **Input:** `{ code (1-10 capitals / digits), name, isPaid, creditPerMonth (0-31, 2 decimals), creditAfterMonths (0-120), maxCarryForward (null = all carries; 0 = all lapses), maxPerRequest (null = no limit; 0.5 steps), allowHalfDay, countsOffDays, noticeDays? (0-365: at least that many calendar days before the first leave day - EL 7, CL 3; null / 0 / left out = none - 2026-11-24), todayOrPastOnly? (only for today or days passed - sick leave; not with notice), maxDaysBack? (0-365: the first day at most that many days ago; null / left out = any day of an open attendance month), genders: Gender[] (empty = all), employmentTypes: EmploymentType[] (empty = all), isCompOff? (comp-off claims are credited to it - one paid type; 2026-11-22), holidaysOnly? (taken only on its holiday dates - the on-application holidays naming it; paid, not the comp-off one; its carry forward is always 0 - 2026-11-24), isActive? }`
- **Returns:** the type, as `list`.
- **What it does:** adds a leave type. Its monthly credits start on the 1st of the month after it is added (`creditsFrom`).
- **Errors:** `400` (an unpaid type with a credit, an unpaid comp-off type) · `403` · `409` the code / name exists, another type already receives comp-off.

### `leave.types.update`
- **HTTP:** `POST /api/rpc/leave/types/update` · **Code:** `backend/src/modules/leave/types/`
- **Access:** Leave: Edit.
- **Scope:** shared by every company - Leave Edit for all companies (`assertGroupWide`).
- **Input:** as `create` + `id` + `creditsFrom?: date` (any day of the month the changed credit rules credit from - required when `creditPerMonth`, `creditAfterMonths`, `genders`, `employmentTypes` change or a retired type is put back in use).
- **Returns:** the type.
- **What it does:** changes a type's rules or retires it (`isActive: false` - never deleted). Paid / unpaid cannot change once the type has balance rows or applications (old HRMS - add a new type). A change of who is credited what credits from the month HR picks (the user, 2026-11-23 - as Keka and Zoho People work from an effective date; before, every month back to when the type was added was credited at once to whoever it now covered): months before it are never credited by the job; an earlier month back-dates on purpose (not before the month after the type was added).
- **Errors:** `400` (also: credit rules changed without `creditsFrom`, a month before the type's first) · `403` · `404` · `409` paid / unpaid of a used type, the code / name exists.

### `leave.balances.get`
- **HTTP:** `POST /api/rpc/leave/balances/get` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** Logged in - one's own; someone in the caller's reporting tree or HOD department; anyone else with Leave: View.
- **Scope:** one's own; the reporting tree / HOD department (relationships); anyone else: Leave View covering the employee (else `404`).
- **Input:** `{ employeeCode? (empty = one's own), year? (empty = this year) }` (optional)
- **Returns:** `{ employee {employeeCode, name}, year, balances: [{ leaveType {id, code, name, isPaid, allowHalfDay}, balance (null: unpaid), pending, available (balance - pending; null: unpaid), credited (with comp-off earned), adjusted, taken, lapsed (with comp-off expired) (in the year) }], entries: [{ id, leaveType {code, name}, kind (CREDIT | TAKEN | RETURNED | LAPSE | ADJUSTMENT | COMP_OFF | EXPIRED), what, days (+/-), date, leave {fromDate, toDate} | null, note, expiresOn (a comp-off credit), by {employeeCode, name} | null (System), at }], canAdjust }` - the types shown: the active ones that apply to the employee (gender, employment type) and any other with days.
- **What it does:** an employee's balances and the rows behind them (the year's).
- **Errors:** `404`.

### `leave.balances.register`
- **HTTP:** `POST /api/rpc/leave/balances/register` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** TEAM / DEPARTMENT: Logged in; ALL: Leave: View.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); TEAM: the caller's reporting tree; DEPARTMENT: the employees of the places the caller heads as HOD (relationships); ALL: only employees inside the caller's Leave View data access.
- **Input:** `{ scope: DIRECT | TEAM (default) | DEPARTMENT | ALL, salesGroup?: 'SALES'|'NON_SALES'|'NONE', companyIds?, departmentIds?, search?, year? }`
- **Returns:** `{ year, types: [{id, code, name, isPaid}], rows: [{ employeeCode, name, salesClassification, company, department, balances: { [typeId]: { balance, pending, taken } }, canAdjust }] }`
- **What it does:** the leave register: everyone in the scope with their balance of each active type (employed in the year).
- **Errors:** `400` · `403`.

### `leave.balances.export`
- **Report presentation (2026-11-30):** filter notes now use readable statuses, dates, scope and selected placement names/codes instead of serialized request JSON. Existing access, row scope, columns and limits are retained.
- **HTTP:** `POST /api/rpc/leave/balances/export` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** as `register`.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); as `register`.
- **Input:** as `register` (including optional `salesGroup`).
- **Returns:** a file `leave-balances-YYYY.xlsx` (code, name, current Sales classification, company, department, and per type: the balance and the days taken in the year).
- **What it does:** the register as Excel.
- **Errors:** `400` · `403`.

- **Review format (2026-11-24):** shared Excel review-report formatting and separate Review notes sheet described above; existing data columns and authorization retained.

### `leave.balances.adjust`
- **HTTP:** `POST /api/rpc/leave/balances/adjust` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** Leave: Edit.
- **Scope:** Leave Edit covering the employee (outside the View data access `404`, View only `403`).
- **Input:** `{ employeeCode, leaveTypeId, days (-365..365, not 0, + adds / - takes away), note (5-500) }`
- **Returns:** `{ balance }` - the balance after it.
- **What it does:** an ADJUSTMENT row dated today with HR's reason - opening balances at go-live, days given (maternity, comp-off), a mistake put right. Never below zero (old HRMS); not for leave without pay.
- **Errors:** `400` below zero, unpaid type · `403` · `404`.


### `leave.balances.giveMany`
- **HTTP:** `POST /api/rpc/leave/balances/giveMany` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** Leave: Edit.
- **Scope:** Leave **Edit** data access (`scopeOf`): codes outside it are "not found" (`400`, never revealing who exists); without codes, only the employees inside it.
- **Input:** `{ leaveTypeId (a paid type in use), days (> 0, up to 365, 2 decimals), note (5-500), employeeCodes? (1-5000 - these people), companyIds?, plantIds?, departmentIds?, holidayListIds? (without codes: everyone matching - each list: any of them; the holiday list followed today), dryRun? (only count) }`
- **Returns:** `{ people, toGive, notForThem, given }` - `notForThem`: left out, the type is not for them (gender / employment type).
- **What it does:** (the user, 2026-11-24 - e.g. one day of election leave to everyone on the West Bengal holiday list, the year's restricted holidays) an ADJUSTMENT of `days` with the note, dated today, for each employee employed today or joining later. A separate API from `adjust` (one person, + or -, the balance back) because it chooses many by a filter and counts first. People joining later get nothing - HR gives it again.
- **Errors:** `400` an unknown / outside code, unpaid or retired type · `403`.
### `leave.balances.runCredits`
- **HTTP:** `POST /api/rpc/leave/balances/runCredits` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** Leave: Edit.
- **Scope:** every company's employees - Leave Edit for all companies (`assertGroupWide`).
- **Input:** none
- **Returns:** `{ credited, lapsed, expired }` - rows added.
- **What it does:** what the nightly job `leave.creditDue` does, now: every type's monthly credit for each 1st due from its `creditsFrom` month (2026-11-23 - was every month since the type was added; to everyone employed that day, whose service is long enough - `creditAfterMonths` - and whom the type applies to; no part credit for a joiner's month - old HRMS) and, for each year ended, the balance above the type's `maxCarryForward` lapses (on 31 Dec) - leave of the new year already approved in the old one (applied in December for January) is paid from the old year's days first, so only what is left above the carry-forward lapses (the user, 2026-11-23: the balance never goes below zero at the lapse); and comp-off not used within 90 days of the day worked expires (the user, 2026-11-23 - as Workday and Odoo: each leave uses only the days there on its date and not expired by then, the closest to expiry first, HR's days - which never expire - last; a leave cancelled gives its days back; what is left of a comp-off past its expiry lapses. Before, a leave was counted against comp-off earned after it, so a later comp-off could never lapse). Not for a retired type (2026-11-23 - its days can no longer be applied for; its year end still lapses). The credits run before the year end, so a December credit caught up late lapses with the rest (2026-11-23). Each month / year / expiry once per employee and type - running it again adds nothing.
- **Since 2026-11-23 (the review):** the comp-off expiry is written at most once a day per employee (`period` "exp:<day>" - a second run the same day adds nothing; more due waits for the next day), noted "Not used before it expired"; the first monthly credit is the 1st on or after the date of joining + `creditAfterMonths` (a joiner of the 31st counts to the month's last day - was a month late).
- **Errors:** `403`.

### `leave.balances.importTemplate`
- **HTTP:** `POST /api/rpc/leave/balances/importTemplate` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** Leave: Edit.
- **Scope:** not limited by data access - an empty template (and the list of the leave type codes, shared by every company).
- **Input:** none
- **Returns:** a file `leave-opening-balances.xlsx` - columns Employee code, Leave type, Balance, Note; a second sheet lists the active paid leave types.
- **What it does:** the file HR fills in for `importBalances`.
- **Errors:** `403`.

### `leave.balances.importBalances`
- **HTTP:** `POST /api/rpc/leave/balances/importBalances` · **Code:** `backend/src/modules/leave/balances/`
- **Access:** Leave: Edit.
- **Scope:** every row's employee: Leave Edit covering them (outside the View data access the row says "No employee found", View only "no access") - each row checked.
- **Input:** `{ file (.xlsx, up to 5 MB, up to 20000 rows), save (default false = only check) }`
- **Returns:** `{ rows: [{ rowNumber, employeeCode, name, leaveType, current, balance, change, note, problem }], problems, changes, saved }`.
- **What it does:** (2026-11-22, the old HRMS's "leave-balances" importer, set-the-balance mode) sets opening balances at go-live: each row's balance as of today - the difference from the current balance is added as an ADJUSTMENT row with the row's note (empty: "Opening balance (Excel import)"). Checks: the employee, an active paid leave type, a balance of 0-999, one row per employee and type. With `save`, all rows or none: nothing is saved while a row is wrong; a row already at its balance changes nothing (the same file twice adds nothing).
- **Errors:** `400` not an Excel file, a column missing, no rows / too many, rows wrong with `save` · `403`.

### `leave.applications.preview`
- **HTTP:** `POST /api/rpc/leave/applications/preview` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Logged in (their own). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own; `teamOff` covers the caller's teammates (the same reporting manager - a relationship, not data-access rows), names and days only.
- **Input:** `{ leaveTypeId, fromDate, toDate (>= fromDate), fromSecondHalf? (the first day from its second half), toFirstHalf? (the last day to its first half) }`
- **Returns:** `{ teamOff: [{ employee {employeeCode, name}, fromDate, toDate, fromSecondHalf, toFirstHalf, waiting }], days, available (null: unpaid), after (null: unpaid), problems: string[] }` - what `apply` would refuse, in words; `teamOff` (2026-11-22, the old HRMS's team coverage warning - never a block) the caller's teammates (the same reporting manager) with leave approved or waiting on those days - name and days only, no type or reason.
- **What it does:** counts the days and checks every rule of `apply` without applying; says who of the team is away then.
- **Errors:** `400` · `404` the type.

### `leave.applications.apply`
- **HTTP:** `POST /api/rpc/leave/applications/apply` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Logged in (their own). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own.
- **Input:** as `preview` + `reason` (3-500).
- **Returns:** the application `{ id, employee {employeeCode, name}, leaveType {id, code, name, isPaid}, fromDate, toDate, fromSecondHalf, toFirstHalf, days, reason, status (PENDING | APPROVED | REJECTED | CANCELLED), approvalRequestId, approval {status, held, closedAt, closedById, step} | null, cancelRequest {approvalRequestId, status, held, closedAt, closedById, step} | null, cancelReason, createdAt }`.
- **What it does:** counts the days by the attendance plan (each working half 0.5; a half-day weekday's second half is off; weekly offs / holidays count only for a type with `countsOffDays`; a leave must start and end on a working day - never on a weekly off or a holiday, the user 2026-11-23) and raises its approval request (kind `LEAVE`; seeded: the reporting manager, 48 h, then escalated to their manager). Refused: a retired type or one that does not apply to the employee; half days on a whole-day type; when the type's timing says no (2026-11-24, in calendar days from today in India): less notice than `noticeDays` before the first day, a day after today for a `todayOrPastOnly` type, a first day more than `maxDaysBack` days ago; for a `holidaysOnly` type, a day that is not an on-application holiday of that type in the employee's holiday list that day (the refusal lists their coming dates), or half of one that is taken as a whole day; not employed every day; a locked attendance month; any half already on leave or with a regularization / on-duty request (approved or waiting); more than `maxPerRequest`; for a paid type more than the balance less what waits. When approved: the days are counted again (changed: refused - apply again), the balance must still cover them, a TAKEN row is added and the attendance days show the leave (days already come are worked out again).
- **Double submit (2026-11-23):** applications of one employee are saved one at a time and checked again then - a double
  click makes one leave (the second: `409` overlap).
- **Errors:** `400` the rules above · `404` · `409` overlap - also a half that a regularization / on duty by time, waiting or approved, falls inside (2026-12-16: "the first half already has on duty 09:00-13:30, waiting for approval"; the other half of that day is free; a half an APPROVED time left absent or a missed punch may take leave - the time did not carry it) - not enough balance, a locked month, the chain switched off.

### `leave.applications.cancel`
- **HTTP:** `POST /api/rpc/leave/applications/cancel` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** the employee (their own). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own (another's: `404`).
- **Input:** `{ id, reason? (needed for an approved leave) }`
- **Returns:** the application, as `apply`.
- **What it does:** a leave still waiting is withdrawn at once (its approval cancelled). An approved leave is asked to be cancelled through approval (kind `LEAVE_CANCEL`, old HRMS) - when approved the days come back (a RETURNED row), the leave is CANCELLED and the attendance days are worked out again; rejected, the leave stays approved.
- **Since 2026-11-23 (the review):** two requests sent at once make one approval (the second: `409` already asked to cancel); an approved leave of a year whose year end has passed, of a type with a carry-forward limit, cannot be cancelled - also refused when the cancel is approved - HR puts it right with a balance adjustment.
- **Errors:** `400` no reason · `404` · `409` a cancel request already waiting, rejected / cancelled already, a locked month. Â· `409` the leave's year end has passed

### `leave.applications.mine`
- **HTTP:** `POST /api/rpc/leave/applications/mine` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Logged in.
- **Scope:** not limited by data access - the caller's own.
- **Input:** none
- **Returns:** the viewer's applications (latest 100), as `apply`.
- **What it does:** the employee's leave and where each stands.
- **Errors:** `401`.

### `leave.applications.list`
- **HTTP:** `POST /api/rpc/leave/applications/list` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** TEAM / DEPARTMENT: Logged in; ALL: Leave: View.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); TEAM: the caller's reporting tree; DEPARTMENT: the employees of the places the caller heads as HOD (relationships); ALL: only employees inside the caller's Leave View data access.
- **Input:** `{ scope: DIRECT | TEAM (default) | DEPARTMENT | ALL, salesGroup?: 'SALES'|'NON_SALES'|'NONE', companyIds?, departmentIds?, search?, from, to, statuses? (default PENDING + APPROVED) }`
- **Returns:** the applications overlapping from..to (up to 2000), as `apply` (each `employee` includes readable current `salesClassification`).
- **What it does:** who is on leave (or has asked) over a span.
- **Errors:** `400` · `403`.

### `leave.applications.recounts`
- **HTTP:** `POST /api/rpc/leave/applications/recounts` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Leave: View.
- **Scope:** the employees in the viewer's Leave View data access (`scopeOf(viewer, 'LEAVE', 'READ')`).
- **Input:** `{ from: date, to: date }` (required; `to` not before `from`, at most a year)
- **Returns:** `[{ ...the application (as `apply`), now (the days by today's calendar), difference (now - days: negative = days to give back), holidays: string[] (the holidays on it now, "Diwali (Sun, 08 Nov 2026)") }]`
- **What it does:** (the user, 2026-11-23) approved leave overlapping the span whose days the calendar now counts otherwise - a holiday added or removed, a weekly off changed. A leave keeps the days it was approved with - never changed on its own (as in Keka, Zoho People and SAP); HR puts each right with `recount`. Counted without the "starts and ends on a working day" rule (it is approved already).
- **Since 2026-11-23 (the review):** a leave of a year whose year end has passed (a type with a carry-forward limit) is not listed - its days were settled by the lapse.
- **Errors:** `400` · `403`.

### `leave.applications.recount`
- **HTTP:** `POST /api/rpc/leave/applications/recount` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Leave: Edit.
- **Scope:** Leave Edit covering the employee (`hasLevelAt`) - outside the View range `404`, View only `403`.
- **Input:** `{ id }`
- **Returns:** the application (as `apply`, with its new `days`) + `{ difference }`.
- **What it does:** counts one approved leave again by today's calendar: days it no longer takes come back to the balance (a RETURNED row), days it now takes more are taken (a TAKEN row - only if the balance has them); each row's note says why (the holidays on it). The leave's days become the new count; the employee is e-mailed (work e-mail). One at a time per employee (a double click puts it right once).
- **Errors:** `403` · `404` · `409` not approved, a cancel request waiting, already counted so, not enough balance for days more, a locked attendance month. Â· `409` the leave's year end has passed (a type with a carry-forward limit)

### `leave.applications.forApproval`
- **HTTP:** `POST /api/rpc/leave/applications/forApproval` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** the people who may see the approval request (its approvers, the employee, Leave: View covering them).
- **Scope:** as `approvals.get` (`approvalsService.canSeeRequest`); else `404`. `teamOff`: the employee's teammates (the same reporting manager - a relationship), names and days only.
- **Input:** `{ approvalRequestId }`
- **Returns:** the application (as `apply`) + `{ isCancelRequest, balance { balance, pending, available } | null, teamOff (as `preview`) }`.
- **What it does:** the leave behind a request on the Approvals page, with the employee's balance of its type now and the employee's teammates (the same reporting manager) away on those days.
- **Errors:** `404`.

### `leave.compOff.claim`
- **HTTP:** `POST /api/rpc/leave/compOff/claim` · **Code:** `backend/src/modules/leave/comp-off/`
- **Access:** Logged in (their own). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own.
- **Input:** `{ workDate, reason (3-500) }`
- **Returns:** the claim `{ id, employee {employeeCode, name}, workDate, days (0.5 | 1), reason, status (PENDING | APPROVED | REJECTED | CANCELLED), expiresOn (approved), approvalRequestId, approval {status, held, closedAt, closedById, step} | null, createdAt }`.
- **What it does:** (the user, 2026-11-22) the employee worked on a weekly off or a holiday and claims comp-off (one claim per day: two sent at the same moment make one - 2026-11-23): the day's punches decide - at least 8 h worked = 1 day, at least 4 h = half a day (the old HRMS's thresholds); raises its approval request (kind `COMP_OFF`; seeded: the reporting manager, 48 h, then their manager). Approved, the hours are counted again and the days credited to the comp-off leave type (`isCompOff` - the seeded CO) as a COMP_OFF row expiring 90 days after the day worked; then it is applied for like any leave. Refused: a working day, a day not over or more than 30 days ago, under 4 h, a second claim for the day, no comp-off type / one that does not apply to the employee.
- **Since 2026-11-23 (the review):** approved, the COMP_OFF row expires 90 days after the day worked, or 30 days after the approval if that is later (a claim approved late is never lapsed at once).
- **Errors:** `400` the rules above · `409` already claimed, no comp-off type, the chain switched off.

### `leave.compOff.cancel`
- **HTTP:** `POST /api/rpc/leave/compOff/cancel` · **Code:** `backend/src/modules/leave/comp-off/`
- **Access:** the employee (their own). **Employee self-service only** (2026-11-25, `selfServiceProcedure`): no active role - `403` while a role is active ("Switch to Employee self-service"), even for a Super Admin.
- **Scope:** not limited by data access - the caller's own (another's: `404`).
- **Input:** `{ id }`
- **Returns:** the claim, as `claim`.
- **What it does:** withdraws a claim still waiting (its approval request is cancelled too).
- **Errors:** `404` · `409` already decided.

### `leave.compOff.mine`
- **HTTP:** `POST /api/rpc/leave/compOff/mine` · **Code:** `backend/src/modules/leave/comp-off/`
- **Access:** Logged in.
- **Scope:** not limited by data access - the caller's own.
- **Input:** none
- **Returns:** the viewer's claims (latest 50), as `claim`.
- **What it does:** the employee's comp-off claims and where they stand.
- **Errors:** `401`.

### `leave.compOff.forApproval`
- **HTTP:** `POST /api/rpc/leave/compOff/forApproval` · **Code:** `backend/src/modules/leave/comp-off/`
- **Access:** Logged in; requester, Leave: View covering the employee, or approval request participant.
- **Scope:** Own claim (`employeeId`), active-role `LEAVE` `READ` scope covering the employee, or `approvalsService.canSeeRequest(viewer, approvalRequestId)`; else `404`.
- **Input:** `{ approvalRequestId }`
- **Returns:** the comp-off claim, as `claim`.
- **What it does:** loads full comp-off claim details behind an approval request for reviewing or correcting a returned claim.
- **Errors:** `404`.

### `organization.export`
- **HTTP:** `POST /api/rpc/organization/export` · **Code:** `backend/src/modules/organization/`
- **Access:** Organization: View; the `salaryComponents` section needs Salary · Setup: View instead (2026-12-19 - the salary
  components moved to the Salaries page). Checked in the service by the section asked for.
- **Scope:** Not limited by data access: shared organization reference lists, using the same authorized `list*For` readers as Organization. Client IDs only narrow the result; they cannot authorize a record.
- **Input:** `{ section, ids, selection? }`: section is companies/plants/costCenters/workLocations/departments/designations/regions/positions/grades/salaryComponents; `ids`: up to 20,000 positive IDs, in display order; `selection`: optional text up to 300 characters.
- **Returns:** Excel File with report data and Review notes. One worksheet of explicit master fields and status, plus Review notes. Unknown IDs are ignored; duplicates removed. Current client search, status, attention filter and sorting are represented by the selected IDs.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `approvals.export`
- **HTTP:** `POST /api/rpc/approvals/export` · **Code:** `backend/src/modules/approvals/`
- **Access:** Logged in; held mode additionally Approval chains: Edit; override mode active Super Admin or verified Master Control. The waiting / decided / mine lists are as
  `listToDecide` / `listDecided` / `listMine` - the same in both portals (2026-12-09).
- **Scope:** Same readers as the corresponding inbox tab: named relationships, selected-role approver pools, own requests, held requests within Approval chains Edit data access, or group-wide pending requests in `override` mode for active Super Admin or verified Master Control.
- **Input:** `{ mode, feature? }`: mode waiting/decided/mine/held/override; feature optional string up to 50 characters.
- **Returns:** Excel File with report data and Review notes. Request identifiers, employee, kind, summary, status, raised-by/time, open step, due date, hold and close details, plus your decision status/time/comment where present. Mine is latest 100; decided latest 200, then narrowed by feature, matching the page. Other modes export their complete authorized list.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

- **Team report mode (2026-11-24):** `mode: 'team'` accepts the filters of `approvals.report` without page/pageSize. Uses that report's identity/area scopes and exports all matches in a repeatable-read snapshot, max 20,000. Above the cap returns `400 BAD_REQUEST`, never a partial file. Workbook: Team requests (full messages, dates/portion/days where stored, overall status/current step, remarks, provenance and withdrawal/hold reasons), Approval history (one row per recorded step outcome/comment with person/time/automatic flag), Review notes. Job/salary requests excluded. No approval or record changes. Existing waiting/decided/mine/held modes are unchanged.

- **Hiring / LOI (2026-12-04):** Includes candidate-subject shared requests under current named ESS/configured active-role authority and placement checks. Generic rows expose nullable `candidate: {id,name}` alongside employee/company subjects, never salary. The count includes hiring; shared history and exports retain its decisions.

### `approvals.chains.export`
- **HTTP:** `POST /api/rpc/approvals/chains/export` · **Code:** `backend/src/modules/approvals/chains/`
- **Access:** Approval chains: View.
- **Scope:** Not limited by data access: shared and company routing definitions, matching `approvals.chains.list`. Does not export approval-request content.
- **Input:** None.
- **Returns:** Excel File with report data and Review notes. One row per configured approval step: request kind, company/shared, active state, step, approver type, role/area/named person, confidentiality, SLA/breach action and modification provenance. Empty and unconfigured chains have explicit rows with blank step values.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `attendance.days.exportMonth`
- **HTTP:** `POST /api/rpc/attendance/days/exportMonth` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** Logged in; another employee as employeeMonth.
- **Scope:** Own identity or the same reporting-tree, HOD department or Attendance View data access check as `attendance.days.employeeMonth`. Out-of-range employee is not found.
- **Input:** `{ year, month, employeeCode? }`: year/month use month input rules; employeeCode optional valid employee code, omitted means caller.
- **Returns:** Excel File with report data and Review notes. Attendance-day worksheet for the actual configured cycle: date/status, halves, shift/holiday, local in/out clock times, worked/late/early minutes, correction reason. Review notes identify employee, exact cycle and lock state.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `attendance.days.exportBoard`
- **HTTP:** `POST /api/rpc/attendance/days/exportBoard` · **Code:** `backend/src/modules/attendance/days/`
- **Access:** Logged in; as board.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); Identical to `attendance.days.board`: TEAM reporting relationship, DEPARTMENT HOD relationship, or ALL Attendance View data access.
- **Input:** Same as `attendance.days.board` without `page` / `pageSize` (always everyone): date, scope DIRECT/TEAM/DEPARTMENT/ALL (default TEAM), optional salesGroup (`SALES` | `NON_SALES` | `NONE`), state, search, companyIds, plantIds, workLocationIds, departmentIds.
- **Returns:** Excel File with report data and Review notes. One row per authorized employee matching filters on the selected date, with code/name/current Sales classification/company/plant/department, state, shift, in/out, worked/late minutes and correction reason.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `attendance.exportSetup`
- **HTTP:** `POST /api/rpc/attendance/exportSetup` · **Code:** `backend/src/modules/attendance/`
- **Access:** Attendance setup: View.
- **Scope:** Shared shifts/patterns/policies/holidays and ingestion metadata match their existing readers and are not restricted by employee data access. Schedules use Attendance setup View data access. (The month locks left this export for `attendance.locks.export` on 2026-12-17.)
- **Input:** `{ section, year?, schedules?, holidayListId? }`: shifts/patterns/policies/holidays/punches/schedules. Year integer 2020-2100, required for holidays. Schedules optional same filters as `attendance.shifts.schedules` (search, company/plant/department/cost-center ID arrays, patternId, policyId, holidayListId, notTracked); the schedules sheet also has each employee's "attendance not tracked" marker (from, until, reason - 2026-11-27). `holidayListId` (holidays, 2026-11-25): only that list's holidays - the page's list filter; named in the file's details.
- **Returns:** Excel File with report data and Review notes. Selected setup section: current effective definitions including retired records and labelled upcoming timings, cycle/default changes and policy rules; selected-year holidays; scoped current employee schedules; or latest 30 uploads plus unmatched codes in separate sheets. Does not export raw matched biometric punches.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `attendance.rosters.export`
- **HTTP:** `POST /api/rpc/attendance/rosters/export` · **Code:** `backend/src/modules/attendance/rosters/`
- **Access:** Attendance setup: View.
- **Scope:** Same as roster grid: Attendance setup View data access on employees, narrowed by company and search filters.
- **Input:** Same as `attendance.rosters.grid`: required from/to dates (at most six weeks, validated by reader), optional companyIds, search (100 characters), onlyChanges boolean.
- **Returns:** Excel File with report data and Review notes. Employee rows and a column per selected date. Draft/published overrides labelled explicitly; other cells show the planned shift/off/holiday. Exports stored data, not unsaved edits.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `employees.exportDirectory`
- **Report presentation (2026-11-30):** filter notes now use readable statuses, dates, scope and selected placement names/codes instead of serialized request JSON. Existing access, row scope, columns and limits are retained.
- **HTTP:** `POST /api/rpc/employees/exportDirectory` · **Code:** `backend/src/modules/employees/`
- **Access:** Logged in; exporting everyone (no `group`) needs Employees: View.
- **Scope:** An export holds only what the viewer's access covers (the user, 2026-11-24 - the directory page itself stays open to all): TEAM uses the reporting relationship; DEPARTMENT the actual HOD relationship (`hodPostId`, which follows OUMIS when set); everyone (no `group`) the employees the viewer's **Employees View data access** covers (`directoryScopeWhere`: legal placement OR destination `oumisPost` / cross-company `costCenter` when `oumisPostId` is unset). Only basic work fields, never HR-only personal/identity/bank/salary fields.
- **Input:** Same optional input as `employees.directory`: group TEAM/DEPARTMENT (omitted everyone), search up to 100 characters, companyIds up to 100, plantIds up to 200, departmentIds up to 100; no pagination fields.
- **Returns:** Excel File with report data and Review notes. All matching currently working colleagues inside that scope, maximum 20,000; code, name, designation, company, plant, department, location, work email, manager and joined date. Above limit returns BAD_REQUEST asking for narrower filters, never a partial workbook.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `employees.hods.export`
- **HTTP:** `POST /api/rpc/employees/hods/export` · **Code:** `backend/src/modules/employees/hods/`
- **Access:** Logged in; heads additionally HOD appointments: View.
- **Scope:** Department view uses actual current HOD relationship via `myDepartment`, independent of active role. Heads view uses `listPlaces` with HOD appointments View data access.
- **Input:** `{ view, postId?, search?, onlyGaps? }`: view department/heads; optional positive post ID for department; search trimmed up to 200 characters; onlyGaps for heads.
- **Returns:** Excel File with report data and Review notes. Department employee work fields, filtered by post and search; or head-coverage rows (company/plant/department, head count, current/next HOD and dates), optionally unheaded populated departments only.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `joiningTasks.export`
- **HTTP:** `POST /api/rpc/joiningTasks/export` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** Logged in; MINE Joining tasks: View, ALL Onboarding: View.
- **Scope:** Uses `joiningTasks.list` unchanged: assigned-to-caller tasks and Joining tasks View data access for MINE, Onboarding View data access for ALL.
- **Input:** `{ scope, status, team?, search?, ids? }`: same list input, scope default MINE, status default OPEN; ids optionally up to 1,000 positive task IDs narrowing quick-filtered visible rows.
- **Returns:** Excel File with report data and Review notes. Employee, company/department, task/team, due, assignee, status (Open / Overdue / Done / Not needed) and completion provenance; since 2026-12-17 also what the task records, the unit handed over, the work e-mail, who closed it as not needed and when, and the note / reason. Same list window: up to 1,000 open or latest 200 closed tasks. Review notes state coverage explicitly. Client IDs only narrow the authorized reader result.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `joiningTasks.types.export`
- **HTTP:** `POST /api/rpc/joiningTasks/types/export` · **Code:** `backend/src/modules/joining-tasks/`
- **Access:** As joiningTasks.types.list.
- **Scope:** Not limited by data access: shared task-type definitions. Existing reader requires Joining task types View for inactive types, or Onboarding Edit for active joining-form choices.
- **Input:** Optional `{ includeInactive?: boolean }`.
- **Returns:** Excel File with report data and Review notes. Task, description, team, what it records and the asset categories it hands over from (2026-12-17), due days, joining types, default assignee and active/retired status, using the same authorized task-type reader.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `leave.applications.export`
- **HTTP:** `POST /api/rpc/leave/applications/export` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Logged in; as applications.list.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); Same as applications.list: TEAM reporting tree, DEPARTMENT HOD department, or ALL Leave View data access.
- **Input:** Same as `leave.applications.list`: required from/to dates, scope default TEAM, optional salesGroup (`SALES` | `NON_SALES` | `NONE`), companyIds/departmentIds (up to 100), search up to 100, statuses up to four PENDING/APPROVED/REJECTED/CANCELLED (default pending and approved).
- **Returns:** Excel File with report data and Review notes. All authorized overlapping applications matching the selected filters: employee, current Sales classification (`Sales classification (current)`), type, dates, half-day boundaries, days, status, reason, request time and cancellation reason. Does not approve or cancel leave.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `leave.applications.exportMine`
- **HTTP:** `POST /api/rpc/leave/applications/exportMine` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Logged in.
- **Scope:** Own identity only: balances/ledger from `balances.get` without another employee code, and applications from `listMine`. No role permission required.
- **Input:** None.
- **Returns:** Excel File with report data and Review notes. Current-year balances and complete current-year ledger, plus latest 100 own applications matching My leave. Blank balances are unmetered leave types. Review notes state year and application window.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `leave.applications.exportRecounts`
- **HTTP:** `POST /api/rpc/leave/applications/exportRecounts` · **Code:** `backend/src/modules/leave/applications/`
- **Access:** Leave: View.
- **Scope:** Same as recounts: Leave View data access on employees. Reuses the authorized recount reader, with no updates.
- **Input:** Same as recounts: `{ from: Date, to: Date }`.
- **Returns:** Excel File with report data and Review notes. Approved leave currently counted differently: employee/type, dates, approved days, days now and difference. Does not apply corrections, change balances or send messages.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `leave.types.export`
- **HTTP:** `POST /api/rpc/leave/types/export` · **Code:** `backend/src/modules/leave/types/`
- **Access:** Logged in.
- **Scope:** Not limited by data access: shared leave-type rules, same as list. Retired types only when requested and the active role has Leave View.
- **Input:** Optional `{ includeInactive?: boolean }`.
- **Returns:** Excel File with report data and Review notes. Code/name, paid, credit and carry/request limits, half/off-day rules, eligible genders/employment types, comp-off designation and status.
- **What it does:** generates a review/print workbook through the existing authorized service readers and shared report writer; exporting has no write or approval side effects.
- **Errors:** `400 BAD_REQUEST` invalid input/range or documented export size limit; `401` no session; `403` insufficient access; `404` for an inaccessible employee where the underlying reader uses not-found semantics. Same additional reader errors as the corresponding list.

### `approvals.report`
- **HTTP:** `POST /api/rpc/approvals/report` · **Code:** `backend/src/modules/approvals/reports/`
- **Access:** logged-in employee. TEAM/DEPARTMENT are relationship views. ALL needs Leave or Attendance View; each feature still uses its own area/data scope.
- **Scope:** TEAM uses the current reporting tree's explicit employee IDs with SYSTEM_SCOPE; DEPARTMENT the current HOD department employee IDs with SYSTEM_SCOPE, excluding oneself. A manager / HOD so sees every step, approver and remark of their people's leave and attendance requests, even on chains they are not on - wider than `approvals.get`; approved by the user 2026-11-24. ALL: LEAVE and COMP_OFF use Leave View data access; REGULARIZATION and SHIFT_CHANGE use Attendance View data access. Each branch applies scopeWhere inside its own employee predicate, then all date/search/kind/status filters are ANDed. Having one area's access never grants the other. Current relationships/placement apply to historical requests. No job or salary/confidential request data.
- **Input:** `{ scope?: 'TEAM'|'DEPARTMENT'|'ALL', from: Date, to: Date, dateBy?: 'WORK_DATES'|'RAISED', kind?, status?, search?, page?, pageSize? }`. Scope defaults TEAM; dateBy defaults WORK_DATES. Inclusive UTC calendar dates, ordered and at most 366 days apart. WORK_DATES matches overlapping leave/regularisation spans, comp-off work date or shift-change date; RAISED matches the India calendar day the request was raised on (00:00-24:00 India time - fixed 2026-11-27: it compared with UTC days, so a request raised before 05:30 showed under the day before). Kind: LEAVE, LEAVE_CANCEL, REGULARIZATION (missed punch), ON_DUTY, COMP_OFF or SHIFT_CHANGE. Status: PENDING (waiting, excludes held), HELD (pending plus heldAt), APPROVED, REJECTED, CANCELLED (withdrawn) or EXPIRED. Omitted kind/status = every supported type/status. Search trimmed max 100 characters: every word matches employee code or name. Page positive integer default 1; pageSize 1–100 default 25.
- **Returns:** `{ total, items, page, pageSize }`. Items: id, employeeCode/name, company/department, kind label, request summary, from/to/portion/days where available (`portion` of a regularization / on duty by time - 2026-12-16 - is its time, "09:00-09:20"; the Excel column is "Portion / time"), complete source reason, sourceAvailable, raisedAt/raisedBy, status label (Held separate), currentStep (only while not held), heldReason, closedAt, withdrawalReason and decisions `{step,status,at,by,comment,automatic}[]`. Actor names use the existing lookup service. No encrypted/private employee fields. Newest raised first, ID descending as tie-breaker. Count and page use a repeatable-read snapshot; an oversized page number is clamped to the last page.
- **What it does:** one browsable report of current team's or HOD department's leave, leave cancellations, missed-punch regularisations, OD, comp-off and shift changes across waiting and completed outcomes, independent of whether a step currently waits for this viewer. The Approvals Team requests tab starts with this month's work/leave dates, stores filters/page in the URL and exports through `approvals.export` mode team. Table previews expand in place; export always contains full stored text and all matching pages.
- **Source boundaries:** reads the original domain records through explicit approval-request relations, with no duplicated message store. When an older source link no longer exists (e.g. a cancellation superseded by a later cancellation), dates/message cannot be reconstructed: RAISED can show it with sourceAvailable false and the retained summary; WORK_DATES requires a linked source with dates. Missing details are labelled, never invented. Approval remarks are stored step comments, not messages sent outside HRMS.
- **Errors:** `400 BAD_REQUEST` invalid fields/range; `401` no session; `403 FORBIDDEN` ALL without either area. A caller with no current team/HOD relationship gets an empty relationship report. Export cap errors are documented under approvals.export.


### `attendance.reports.list`
- **HTTP:** `POST /api/rpc/attendance/reports/list` · **Code:** `backend/src/modules/attendance/reports/`
- **Access:** any logged-in employee, with the requested scope checked in the service.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); TEAM = current reporting-tree ids; DEPARTMENT = current HOD employees; ALL requires Attendance View and that active role's company/plant/department DataScope. No relationship gives an empty list. Supplied company/plant/department/work-location ids and search only narrow this scope. Identical scope applies to rows, total, all summaries and employee-period totals. Picker options contain only scoped employees' current places within the employment/date range, before report filters; no private employee fields returned. No broad Reports permission.
- **Input:** `{scope?: DIRECT|TEAM|DEPARTMENT|ALL (TEAM), salesGroup?: 'SALES'|'NON_SALES'|'NONE', from: Date, to: Date, mode?: DETAIL|EXCEPTIONS (DETAIL), companyIds?, plantIds?, departmentIds?, workLocationIds?, search?, status?, exception?: ANY|LATE|EARLY|ABSENT|MISSED_PUNCH (ANY), page?: number (1), pageSize?: number (25)}`. Dates required UTC-midnight calendar dates, years 2020–2100, inclusive ordered span at most 366 calendar days; independent of the attendance/payroll cycle. Id arrays positive integers, max 100 each. Search trimmed max 100; every word matches code/first/middle/last name. Status is a DayStatus. Exception applies only in EXCEPTIONS mode: late/early minutes >0, ABSENT/MISSED_PUNCH in either half; ANY matches their union. Other filters combine with AND. Page positive integer; size 1–100.
- **Returns:** `{total,page,pageSize,items,summary,breakdown,options}`. Rows: id, work date, employee code/name, current Sales classification, current company/plant/department, shift code/name, overall/punch-derived/half statuses, first/last punch instants, worked/late/early minutes, stored punch count, calculation note, employee matching-day/late/early totals for the same filtered period. Summary: matching days, distinct employees, worked/late/early minutes, stored punch count, late/early/absent/missed-punch day counts. Breakdown: status counts and company/plant/department day/people/worked/late/early aggregations matching the active filters across every page. Counts include either half, not fractional-day absence totals; categories can overlap. Options: authorized companies/plants/departments. Internal employee ids/contacts are not returned.
- **What it does:** read-only register of stored computed days; does not recompute or infer uncomputed/missing days as absent. Current placement/team membership governs visibility; historical placement is not claimed. Stable order date descending, employee code ascending, id ascending; pages above the end clamp to the last. Count/page/summaries share a repeatable-read transaction. UI `/attendance-reports`: scope, calendar dates, employee search, company/plant/department/status, detail/exception tabs, filter persistence in URL, compact summaries, pagination and existing days.punches drill-down. All-scoped company/group access works through ALL and the existing grants.
- **Errors:** `400 BAD_REQUEST` invalid input/range; `401` no usable session; `403 FORBIDDEN` ALL without Attendance View. Outside-scope filters return no rows, not expanded access.

### `attendance.reports.export`
- **HTTP:** `POST /api/rpc/attendance/reports/export` · **Code:** `backend/src/modules/attendance/reports/`
- **Access:** same as attendance.reports.list.
- **Scope:** DIRECT (2026-11-27, the self-service home): only the people who report to the caller directly (the relationship, like TEAM); same identity/DataScope and filters as list, including every summary and employee-period total; never just the current page.
- **Input:** the list filters without page/pageSize; same defaults and validation.
- **Returns:** XLSX File with Attendance detail or Attendance exceptions, Summary and Review notes sheets. All matching rows, max 20,000; above cap refuses the export, never silently truncates. Codes and exact UTC ISO first/last timestamps are text; minutes/counts are numeric; work dates are date cells. Includes current Sales classification (`Sales classification (current)`), per-half/punch-derived statuses, shift, current placement, employee filtered-period totals and full stored calculation notes.
- **What it does:** uses the same query and repeatable-read summary as the list; filters, current-placement/time/date limitations and preparer recorded in Review notes. Read-only, no corrections/approvals or payroll changes. No OT pay or penalty inferred.
- **Errors:** same as list; `400 BAD_REQUEST` over 20,000 matching attendance days, asking for narrower dates/filters.

### `attendance.reports.exportPunches`
- **HTTP:** `POST /api/rpc/attendance/reports/exportPunches` · **Code:** `backend/src/modules/attendance/reports/`
- **Access:** logged in, same as attendance.days.punches.
- **Scope:** checks the employee first through the existing own/reporting-tree/HOD/Attendance View reader; outside View returns NOT_FOUND. Uses exactly the same shift-owned punches as the screen, including overnight exits and night-to-morning handover rules.
- **Input:** `{employeeCode, date}` as attendance.days.punches.
- **Returns:** XLSX File: Raw punches and Review notes; stored machine code, exact UTC ISO punch timestamp, work-location local clock/time zone, device, source, upload reference/file and exact UTC ISO storedAt. Codes and source filenames are safe string cells, not formulas.
- **What it does:** exports retained punches for one attendance work date; not a lossless original machine payload, rejected/duplicate-input report or unmatched-code report. Does not invent card/direction/GPS/door fields. StoredAt is database storage time. No record changes.
- **Errors:** `400` invalid input or more than 20,000 punches in the work date; `401` no usable session; `404 NOT_FOUND` unknown/outside-scope employee.

## Recorded joiners and leavers (2026-11-25)

The directory APIs return one employee per row, with status/placement filters; this report returns one event per date
and can include two events per employee. No existing API provides that contract. No new schema or exit workflow.

### `employees.movements.list`
- **HTTP:** `POST /api/rpc/employees/movements/list` · **Code:** `backend/src/modules/employees/movements/`
- **Access:** Employee · Directory & job: View, on the active role.
- **Scope:** `scopeOf(viewer, 'EMPLOYEES', 'READ')` applied with `scopeWhere` inside AND, alongside the joining/leaving
  date OR and every filter. Rows/options/totals use the same scope and snapshot. No own/team/HOD scope exemption.
- **Input:** `{ from: Date, to: Date, kind?: 'ALL'|'JOINER'|'LEAVER' (ALL), search?: string (trimmed, max 100),
  salesGroup?: 'SALES'|'NON_SALES'|'NONE', companyIds?: positiveInt[] (max 100), plantIds?: positiveInt[] (max 100),
  departmentIds?: positiveInt[] (max 100), page?: int (1–20000, default 1), pageSize?: int (1–100, default 25) }`.
  Dates must be UTC-midnight calendar dates, year 1900–2100; ordered, inclusive range of at most 366 days.
  Empty place arrays mean all authorized places.
- **Returns:** `{ items, total, page, pageSize, asOf, summary: { joiners, leavers, people, future },
  options: { companies, plants, departments } }`. Each item: employeeCode/name/current status, current company/plant/
  department `{id,name}`, designation or null, kind JOINER/LEAVER, date, future (date after current IST day).
- **What it does:** selects the existing employee joining/leaving dates. One employee may contribute both events;
  distinct people count once. Search matches every whitespace-separated term against code/name fields. Stable ascending
  event date, employee code, then event kind. Summaries/options cover every matching event, not only the page. Options
  come only from authorized matching records; selecting another place returns no matches. Includes imported/directly
  added records and all current employment statuses. No writes/recomputation. A recorded leaving date is not confirmed
  resignation/clearance/settlement. Historical placement, old codes and rehire events absent from the current record
  are not reconstructed. Both viewing and exporting are bounded to 20,000 events; larger sets are refused, never truncated.
- **Errors:** `400` invalid dates/filter/page or report over 20,000 events (narrow filters); `401` invalid session;
  `403` active role lacks EMPLOYEES View. Outside-range places produce an empty report, never reveal hidden metadata.

### `employees.movements.export`
- **HTTP:** `POST /api/rpc/employees/movements/export` · **Code:** `backend/src/modules/employees/movements/`
- **Access:** Employee · Directory & job: View, on the active role.
- **Scope:** identical to employees.movements.list, freshly checked at export time for rows, totals and metadata.
- **Input:** list filters above, without page/pageSize.
- **Returns:** File, `joiners-leavers-YYYY-MM-DD-YYYY-MM-DD.xlsx`, with Joiners and leavers, Summary and Review notes.
- **What it does:** exports all filtered events up to 20,000, not just the page. Explicit columns: recorded date,
  event type, future marker, employee code/name, current Sales classification (`Sales classification (current)`),
  current company/plant/department/designation/status. No salary, IDs, bank, medical, personal contacts or documents.
  Review notes include filters, current placement/recorded-date limitations, prepared-by and export time.
  No email is sent or scheduled.
- **Errors:** same validation/access/cap errors as list. Invalid/outside-range selections do not broaden the report.


## Probation and confirmation report (2026-11-30)

### `employees.probation.list`
- **HTTP:** `POST /api/rpc/employees/probation/list` · **Code:** `backend/src/modules/employees/probation/`
- **Access:** Employee · Directory & job: View, on the active role.
- **Scope:** `scopeOf(viewer, 'EMPLOYEES', 'READ')` applied with `scopeWhere` inside `AND` alongside working-status
  (`ACTIVE` / `ON_NOTICE`), Sales classification, place and search filters. Exited employees are excluded.
- **Input:** `{ state?: 'ATTENTION'|'OVERDUE'|'DUE_SOON'|'IN_PROBATION'|'CONFIRMED'|'UNSET'|'ALL' ('ATTENTION'),
  windowDays?: int (1–365, default 30), search?: string (trimmed, max 100), salesGroup?: 'SALES'|'NON_SALES'|'NONE',
  companyIds?: positiveInt[] (max 100), plantIds?: positiveInt[] (max 100), departmentIds?: positiveInt[] (max 100),
  page?: int (1–20000, default 1), pageSize?: int (1–100, default 25) }`.
- **Returns:** `{ items, total, page, pageSize, asOf, dueUntil, summary: { overdue, dueSoon, inProbation, confirmed, unset, totalWorking }, options: { companies, plants, departments } }`.
  Items carry employee code/name/status, employment/joining type, readable current `salesClassification`, placement, designation, reporting manager `{employeeCode,name} | null`, `dateOfJoining`, `probationEndDate`, `confirmationDate`, `bucket`, `bucketLabel`, and `daysDelta`.
- **What it does:** groups working employees from recorded `probationEndDate` and `confirmationDate` against today (IST):
  confirmed when `confirmationDate` is recorded; else overdue if `probationEndDate < today`, due soon within `windowDays`,
  in probation if later, or `UNSET` if neither date is recorded. Summary counts cover all matching working employees;
  no automatic confirmation or evaluation workflow is implied. Refuses sets over 20,000 working employees.
- **Errors:** `400` invalid filters or over 20,000 matching working employees; `401` invalid session; `403` lacks EMPLOYEES View.

### `employees.probation.export`
- **HTTP:** `POST /api/rpc/employees/probation/export` · **Code:** `backend/src/modules/employees/probation/`
- **Access:** Employee · Directory & job: View, on the active role.
- **Scope:** identical to `employees.probation.list`, freshly checked at export time for rows, summary and options.
- **Input:** list filters above without `page` / `pageSize`.
- **Returns:** File `probation-due-YYYY-MM-DD.xlsx` with `Probation status`, `Summary`, and `Review notes` sheets.
- **What it does:** exports all filtered working employees up to 20,000 with probation status, days vs due date,
  recorded dates, current Sales classification, employment/joining type, placement and reporting manager. No salary, IDs,
  bank or medical fields.
- **Errors:** same as `employees.probation.list`.


### `dailyMovementReports.settings.get`
- **HTTP:** `POST /api/rpc/dailyMovementReports/settings/get` · **Code:** `backend/src/modules/daily-movement-reports/`
- **Access:** authenticated, non-temporary login with `CurrentUser.isSuperAdmin` on the active role; ACCESS Edit alone is insufficient.
- **Scope:** not limited by data access: one group-wide configuration, restricted to active Super Admin (section 8 settings); returns eligible role IDs/names, no role holders or employee records.
- **Input:** none.
- **Returns:** `{ setting: { id, isEnabled, hrHeadRole: { id, name } | null, sendAtMinutes, coverage, sendEmpty, updatedAt: Date | null }, roles: { id, name }[] }`. Eligible roles provide EMPLOYEES READ (WRITE includes READ).
- **Does:** reads singleton id 1. Before first save returns virtual defaults (disabled, no role, 540 minutes/09:00 IST, PREVIOUS_DAY, sendEmpty true, updatedAt null); GET never creates a row or selects a role. A saved role remains visible even if no longer eligible, so it can be corrected.
- **Errors:** UNAUTHORIZED; FORBIDDEN unless the active role is Super Admin.

### `dailyMovementReports.settings.save`
- **HTTP:** `POST /api/rpc/dailyMovementReports/settings/save` · **Code:** `backend/src/modules/daily-movement-reports/`
- **Access:** same active Super Admin requirement as settings.get, checked in service before other work.
- **Scope:** not limited by data access: singleton shared configuration reserved to active Super Admin; selecting a role never grants employee data access.
- **Input:** required `hrHeadRoleId` positive integer (existing role with EMPLOYEES READ), `sendAtMinutes` integer 0–1439 in IST, `coverage` TODAY | PREVIOUS_DAY, `sendEmpty` boolean, `expectedUpdatedAt` Date | null (null only for first creation). Strict object: unknown fields, including isEnabled and audit actors, rejected.
- **Returns:** saved configuration with the same setting fields as settings.get; updatedAt is the next edit's concurrency token.
- **Does:** atomically creates/updates id 1 with the logged-in actor and automatic change history. Conditional write rejects stale edits/duplicate first saves. Delivery stays disabled; no scheduler, recipients, mail or outbox are created in this stage. Role deletion is restricted while referenced.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST for invalid input/ineligible role, CONFLICT for a stale edit; central FK error mapping if a role is concurrently removed.


## Payroll — Stage 1 (2026-11-26)

### Payroll classification snapshot rule (2026-11-28)

`PayrollRunLine` captures `kind`, `statutoryRole` and `stateCode` when computed. Null `kind` identifies an older,
unverified line; null statutoryRole with a captured kind is an ordinary non-statutory line. Never infer old
classifications from current components/locations or backfill finalised runs. Output reads use saved kind/role; the
State is available for statutory grouping. Affected endpoints below retain their existing whole-company scope and
Salary View rules. Since 2026-12-09, payroll also saves taxable and HRA classifications on each worked-out line.
Historical tax reads those saved fields. A null taxable classification on nonzero earnings denotes unknown legacy
history. Component labels, PF-wage flags and registrations are outside these snapshots.

### `payroll.setup`
- **HTTP:** `POST /api/rpc/payroll/setup` · **Code:** `backend/src/modules/payroll/`
- **Access:** Payroll READ on the active role. Salary/Organization/Attendance access alone is insufficient.
- **Scope:** only active India payroll companies where a single active-role data-access row covers every plant and
  department at READ; WRITE also qualifies. Partial rows are never combined. Current attendance period is shared
  configuration, not employee attendance data.
- **Input:** `{ payMonth: Date }`, UTC midnight, first of month, years 2000–2100; strict object.
- **Returns:** `{ companies: [{ id, code, name, canCreate }], attendanceFrom, attendanceTo }`; canCreate requires
  Payroll WRITE for the whole company. No bank, statutory, salary or employee data is exposed.
- **Does:** supplies the company picker and current attendance window for regular monthly India payroll drafts - the
  window is the pay period the new run will have (2026-11-27).
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST for invalid month.

### `payroll.list`
- **HTTP:** `POST /api/rpc/payroll/list` · **Code:** `backend/src/modules/payroll/`
- **Access:** Payroll READ on the active role.
- **Scope:** `wholeCompanyScopeOf(viewer, PAYROLL, READ)` inside the repository's AND conditions; partial plant/department
  grants see no whole-company runs. Items/counts share scope, filters and repeatable-read transaction. Outside-range
  company selection returns zero, never broadens. No own-team or HOD fallback for financial company runs.
- **Input:** required year integer 2000–2100; optional positive companyId; page integer 1–100000 (default 1), pageSize
  integer 1–100 (default 25); strict object.
- **Returns:** `{ items: [{ id, kind, company: { id, code, name }, payMonth, attendanceFrom, attendanceTo, status,
  peopleRefreshedAt, computedAt, people, settlement, createdAt, updatedAt }], total }` - `people`: how many people the run
  holds (stage 2); `computedAt`: when its days were last taken from attendance, null = not yet (stage 3). Stage 7
  (2026-11-29): `kind` REGULAR | SETTLEMENT; `settlement: { employee { employeeCode, name }, leavingDate } | null` - a
  settlement run's leaver (the home's runs card and the desk count the regular runs only).
- **Does:** lists newest month then ID, bounded pagination; existing runs remain readable when a company is retired
  or its India flag later changes. No raw actor IDs, employee population, financial totals or calculations.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST for invalid filters.

### `payroll.get`
- **HTTP:** `POST /api/rpc/payroll/get` · **Code:** `backend/src/modules/payroll/`
- **Access:** Payroll READ on the active role covering the entire run company.
- **Scope:** same whole-company scope applied inside the ID query; outside range/missing run = NOT_FOUND.
- **Input:** `{ id: positive integer }`, strict object.
- **Returns:** list header fields plus `payFrom` / `payTo` (the days the run pays: the attendance cycle of its pay
  month as captured on the run - 26th to 25th with the start day of 26; the user, 2026-11-27. Equal to attendanceFrom /
  attendanceTo today, kept as their own fields because the rule lives in one function, `payPeriodOf`), `inputsClosedAt`,
  `inputsClosedById`, `inputsReopenReason` (the month's inputs closed - 2026-12-09), `people`,
  `peopleWithoutSalary` (people with days that have no salary in force),
  `inputs`, `peopleRefreshedAt`, `canChange` (a draft and Payroll Edit over the whole company), `salaryHidden` (no Salary
  View over the whole company), and createdBy / updatedBy / peopleRefreshedBy / computedBy resolved through lookupPeople
  (code / name; System when actor 0), no raw actor IDs. Attendance dates are the captured historical dates.
  Stage 3 (2026-11-27): `computedAt` (when the days were last taken from attendance; null = not yet),
  `attendanceLocked` (every day of the pay period lies in a locked attendance month now - a shared setting, not anyone's
  attendance), `daysOutdated` (the days were taken, and attendance is now open or was locked again afterwards),
  `peopleWithUnpaidDays` and `peopleToCheck` (people with unclear days, absent throughout, or whose pay is not worked
  out), `peopleHeld` (pay held - see `payroll.people.list`), `peopleToWorkOutAgain` (their inputs changed after the pay
  was worked out) and `earnedGross` (what everyone earned in the period - a salary figure, null when `salaryHidden`) -
  all null until the pay is worked out (stage 3 money, 2026-11-27). `computedAt` is when the pay was last worked out.
  Stage 4 (2026-11-27): `deductions`, `netPay` and `employerContributions` (salary figures, null when `salaryHidden`)
  and `peopleWithoutPf` (worked-out people with no PF - their statutory details do not say "PF applicable").
  Stage 5 (2026-11-27): `status` DRAFT | IN_APPROVAL | FINALISED, `approvalRequestId`, `approval { requestId, status, held,
  sentAt, sentBy, step { stepNo, of, who, late } | null } | null` (its approval request), `finalisedAt`, `finalisedBy`,
  `openWarnings` (not acknowledged - a draft only), `blockers` (what stops sending, in words), `canSend`. `canChange` only
  for a draft; `daysOutdated` only for a draft (a sent or final run keeps what it took).
  Stage 6 (2026-11-27): `payslips { releasedAt, releasedBy, template { id, name } | null, made, total, canRelease,
  templates: [{ id, name }] } | null` - null until the run is FINALISED; `made` of `total` (people with pay worked out)
  payslips made by the job; `canRelease` = not released yet and Payroll Edit over the whole company; `templates` (the
  active payslip templates, to release or preview with) until the payslips are released, for a viewer who may release
  them or sees the salaries (Salary View over the whole company - e.g. an approver checking a payslip first).
  Stage 6 slice 2 (2026-11-28): `payments { paid, inBatch, held, returned, toPay, total } | null` - counts of the people
  with pay worked out, for a FINALISED run and a viewer with Payroll payments View over the whole company (no amounts).
  Stage 7 (2026-11-29): `kind`; `settlement { employee, leavingDate, leavingDateChanged, cleared } | null` (a settlement
  run's leaver; their leaving date changed since it was made; clearance recorded). For a settlement `attendanceLocked` does
  not block (its days are taken before the lock; `daysOutdated` is false) and `blockers` add "Record the clearance first"
  and "The leaving date changed - remove this settlement and make it again".
- **Does:** read-only run header detail for `/manage/payroll/:id`. A computed off-cycle draft with no earning lines and no other pay holds or pending calculations shows the blocker to enter earnings.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.
- **Classification snapshots (2026-11-28):** also returns `classificationsVerified` (no stored line has a missing kind) and `classificationNotice: string | null`. An unverified run stays readable; classified pay totals and payment summary are null, draft warning calculation is skipped and sending is blocked until recalculated. The notice does not certify numerical accuracy.

### `payroll.create`
- **Sales classification update:** Sales reporting (2026-11-30): initial people population captures Sales classification; later employee corrections cannot rewrite that saved group.
- **HTTP:** `POST /api/rpc/payroll/create` · **Code:** `backend/src/modules/payroll/`
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the company.
- **Scope:** checks whole-company visibility before company lookup (outside range/partial-only grants = NOT_FOUND);
  whole-company View with insufficient Edit = FORBIDDEN. Never grants access through Salary/Organization or a team.
- **Input:** required `companyId` positive integer, optional `kind` (`'REGULAR' | 'BONUS' | 'SUPPLEMENTARY'`, default `'REGULAR'`), `payMonth` as setup; `expectedAttendanceFrom`/`expectedAttendanceTo` Date values from the reviewed setup response. Strict object rejects status, actor IDs and stored attendance dates.
- **Returns:** `{ id }`.
- **Does:** transaction validates active India payroll company, rereads current attendance dates via attendance service,
  compares the reviewed window, then creates DRAFT with session actor. Stored dates come from the server. At most one `REGULAR` run per company and month is enforced by database partial unique index (stage 7: settlement runs are made with `payroll.settlements.create`, leaving settled leavers out of the `REGULAR` copy); multiple off-cycle `BONUS` and `SUPPLEMENTARY` runs may exist alongside `REGULAR` in the same month without an attendance lock, paying entered `PayrollInput` items with Income Tax (TDS) and Code on Wages 50% deduction cap checks only (no attendance cut, PF, ESIC, PT, LWF, arrears, loans, canteen, or overtime/leave benefits).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST for input/inactive/non-India company; CONFLICT for a changed
  attendance preview or duplicate company/month (central Prisma mapping).

### `payroll.people.list`
- **HTTP:** `POST /api/rpc/payroll/people/list` · **Code:** `backend/src/modules/payroll/people/`
- **Access:** Payroll READ on the active role.
- **Scope:** the run is found with `wholeCompanyScopeOf(viewer, PAYROLL)` first (outside range / partial rows =
  NOT_FOUND); people rows are reached only through the run. Salary figures (annualCtc, monthlyGross, earnedGross) need Salary View
  over the whole company as well (`levelOver(viewer, SALARY, company)`; the user, 2026-11-26) - otherwise they are null
  and `salaryHidden` is true. No team or HOD fallback.
- **Input:** `{ runId: positive int, search?: string (max 100; code or name), flag?: 'NO_SALARY' | 'CHANGED' |
  'HAS_INPUTS' | 'NOT_IN_PERIOD' | 'UNPAID_DAYS' | 'UNCLEAR_DAYS' | 'ALL_ABSENT' | 'PAY_NOT_WORKED_OUT' | 'MANUAL_HOLD' | 'NO_PF', page (1-100000, default 1), pageSize
  (1-200, default 50) }`; strict.
- **Returns:** `{ items: [{ id (the person in the run), employeeCode (as in this company in the period), name, days,
  paidDays | null, unpaidDays | null, unclearDays | null (in days, a half = 0.5; null until the days are worked out),
  from, to, segments, inputs, annualCtc | null, monthlyGross | null, manualHold: { reason, by, at } | null, payStatus: 'WORKED_OUT' | 'HELD' | 'AGAIN' | null,
  heldFor: ('NOT_IN_PERIOD' | 'NO_SALARY' | 'OTHER_CURRENCY' | 'DAYS_MISSING' | 'NO_WORK_LOCATION' | 'NO_RATE' |
  'NO_COMPONENT' | 'OVER_HALF' | 'TAX_TO_TYPE' | 'MANUAL_HOLD')[], heldNote | null, earnedGross | null, deductions | null, netPay | null,
  flags: { noSalary, changed, hasInputs, notInPeriod, unpaidDays, unclearDays, allAbsent, payNotWorkedOut, manualHold, noPf } }],
  total, counts: { all, noSalary, changed, hasInputs, notInPeriod, unpaidDays, unclearDays, allAbsent, payNotWorkedOut,
  manualHold, noPf }, salaryHidden, daysWorkedOut }`. Sorted by code. `payStatus` null until the pay is worked out (and stays null for off-cycle `BONUS`/`SUPPLEMENTARY` members with 0 inputs and no hold); `AGAIN` = their inputs changed since.
- **Does:** lists who the run pays and, per person, how many days, how many stretches (a mid-period salary or placement
  change makes two), days with no salary, inputs, and people kept only because they have inputs. Stage 3 (2026-11-27):
  the paid, unpaid and unclear days from the run's own day rows (the days are not money - no salary access needed);
  `allAbsent` = absent on every working half and never present, on duty, on leave or with a punch - most likely someone
  who does not punch, listed to be checked. Stage 3 money (2026-11-27): whether each person's pay is worked out, why it
  is held (no days in the period, days without a salary, a salary in another currency, days missing in attendance -
  never guessed) and their earned gross (the sum of their earning lines). Stage 4: the reasons and their detail are stored
  by "Work out pay" (`PayrollRunEmployee.heldFor / heldNote`); deductions and net pay (salary figures); `noPf` - pay
  worked out with no PF. A person held by the deductions keeps `earnedGross` (deductions and net stay null); the run's
  `earnedGross` counts them, its `netPay` does not.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.
- **Classification snapshots:** pay totals and PF membership read saved line kind/role. CONFLICT for unverified stored lines after the run scope check; recalculate a draft.

### `payroll.people.get`
- **HTTP:** `POST /api/rpc/payroll/people/get` · **Code:** `backend/src/modules/payroll/people/`
- **Access:** Payroll READ on the active role.
- **Scope:** run found with whole-company Payroll scope; the person must belong to that run (otherwise NOT_FOUND).
  Salary figures need Salary View over the whole company as for `payroll.people.list`.
- **Input:** `{ runId: positive int, personId: positive int }`; strict.
- **Returns:** `{ id, employeeCode, name, salaryHidden, segments: [{ id, fromDate, toDate, days, employmentType,
  workforceCategory, plant, department, costCenter { id, code, name, company } | null, oumisPost { id, plant, department } | null, hasSalary, salary: { annualCtc, currency, effectiveFrom,
  reason, monthlyGross, lines: [{ component: { id, name, code, kind }, monthlyAmount }] } | null, employeeSalaryId |
  null }], days: [{ date, firstHalf, secondHalf ('PAID' | 'UNPAID' | 'UNCLEAR'), firstStatus, secondStatus (what
  attendance said; null = attendance had no day), firstLeaveCode, secondLeaveCode }] | null, dayTotals: { paidDays,
  unpaidDays, unclearDays, allAbsent } | null, pay: { status: 'WORKED_OUT' | 'HELD' | 'AGAIN', heldFor, heldNote, periodDays,
  lines: [{ component: { id, name, code, kind, enteredMonthly, cutForUnpaidDays, statutoryRole }, amount, base, fromInput, fromCanteen, arrears:
  { forRunId, payMonth, was, now } | null (stage 7 - an arrear line of an earlier month, after the month's own lines) }]
  | null, earnedGross | null, deductions | null, netPay | null, employerContributions | null } | null }` - `days` / `dayTotals` / `pay` null until the pay is worked out; `pay.lines` and `earnedGross` are
  salary figures (null without Salary View over the whole company), the status and reasons are shown to every viewer.
- **Does:** shows the copy the run holds for one person: each stretch of days with its placement and salary, and
  (stage 3, 2026-11-27) each day as the run took it from the locked attendance and what they earned; (stage 4) what is
  deducted and what the company pays on top, each with what it was worked out on (`base`), and the net pay. Current
  deductions backed by released canteen charges are flagged as `fromCanteen`, not as manual inputs.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.
- **Classification snapshots:** `pay.lines[].component.kind / statutoryRole` come from the result line, which also returns `stateCode: string | null`. CONFLICT for an unverified line after run/person scope checks. Salary-copy component metadata remains current.

### `payroll.people.refresh`
- **Sales classification update:** Sales reporting (2026-11-30): copies each included employee’s current nullable Sales classification onto PayrollRunEmployee, including existing members whose code did not change. Draft creation uses the same population path. Old runs remain unclassified until an explicit draft refresh; finalised runs are never backfilled.
- **HTTP:** `POST /api/rpc/payroll/people/refresh` · **Code:** `backend/src/modules/payroll/people/`
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the run's company.
- **Scope:** run found with whole-company Payroll scope (outside = NOT_FOUND); whole-company View only = FORBIDDEN. The
  people are read with `employeesService.listForPayrollRun` by the job timeline's company (a documented
  `// data access:` exception: today's placement does not say who worked for the company in the pay period).
- **Input:** `{ runId: positive int, expectedRefreshedAt: Date | null }` - the refresh time the screen showed; strict.
- **Returns:** `{ people }` - how many people the copy now holds with days in the period.
- **Does:** in one transaction, while the run is DRAFT: rebuilds the copy from the employee records as they are now.
  The pay period is the attendance cycle captured on the run (26th to 25th with the start day of 26; 2026-11-27).
  A person is in when the job timeline places them in the company on at least one day of the pay period between their
  joining and leaving dates (every employment type, consultants included). Their days are cut at every salary change and
  every job-timeline change of plant, department, cost centre, employment type or category; days in another company are
  left out. Stage 7 (2026-11-29): a regular run leaves out the leavers whose final settlement is in its month (any
  left out. Stage 7 (2026-11-29): a regular run leaves out the leavers whose final settlement is in its month (any
  status); an off-cycle `BONUS` / `SUPPLEMENTARY` run includes all period staff; a settlement run holds its leaver alone - their days up to the leaving date, or none when it is in the month
  after (that month's regular run paid the salary). People who no longer belong are removed unless they have inputs (they
  stay, with no days). The days taken
  from attendance and the pay worked out from them (stage 3) belong to the old stretches: they are removed and
  `computedAt` emptied - worked out again with `payroll.calculation.compute`. Records the refresh
  on the run (`peopleRefreshedAt` / `ById` - in the change history); the copy rows themselves are not recorded
  (`core/audit` SKIP_MODELS, decided 2026-11-26).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT if the run is not a draft or was refreshed by
  someone else meanwhile.

### `payroll.people.hold`
- **HTTP:** `POST /api/rpc/payroll/people/hold` · **Code:** `backend/src/modules/payroll/people/`
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the run's company. Never places a hold on the viewer's own pay (`FORBIDDEN`).
- **Scope:** run found with `wholeCompanyScopeOf(viewer, PAYROLL)` first (outside range / partial rows = NOT_FOUND); person must belong to that run.
- **Input:** `{ runId: positive int, personId: positive int, reason: string (3–300 chars) }`; strict.
- **Returns:** `{ held: true }`.
- **Does:** while `DRAFT`, sets `manualHoldReason`, `manualHeldById`, `manualHeldAt`, clears existing calculated `PayrollRunLine`s and `PayrollCheckAck`s for that person, and marks `heldFor: ['MANUAL_HOLD']`, `heldNote: reason`. Prevented from sending until released via `payroll.people.releaseHold`.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT, BAD_REQUEST.

### `payroll.people.releaseHold`
- **HTTP:** `POST /api/rpc/payroll/people/releaseHold` · **Code:** `backend/src/modules/payroll/people/`
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the run's company. Never releases a hold on the viewer's own pay (`FORBIDDEN`).
- **Scope:** run found with `wholeCompanyScopeOf(viewer, PAYROLL)` first (outside range / partial rows = NOT_FOUND); person must belong to that run.
- **Input:** `{ runId: positive int, personId: positive int }`; strict.
- **Returns:** `{ released: true }`.
- **Does:** while `DRAFT`, clears `manualHoldReason` / `manualHeldById` / `manualHeldAt`, clears `heldFor` / `heldNote`, removes calculated lines / acks so `"Work out pay"` recalculates them.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT, BAD_REQUEST.
  someone else since the screen loaded.

### `payroll.inputs.list`
- **HTTP:** `POST /api/rpc/payroll/inputs/list` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** Payroll READ on the active role.
- **Scope:** run found with whole-company Payroll scope; inputs reached only through the run.
- **Input:** `{ runId, personId?, salaryComponentId?, search? (code or name, max 100), page (default 1), pageSize
  (1-200, default 50) }`; strict.
- **Returns:** `{ items: [{ id, amount, note, createdAt, updatedAt, person: { id, employeeCode, name }, salaryComponent:
  { id, name, code, kind }, createdBy, updatedBy }], total }` - newest first; people as `{ employeeCode, name }`.
- **Does:** lists the month's typed inputs. Amounts are not salaries, so no Salary View is needed.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.

### `payroll.inputs.create`
- **HTTP:** `POST /api/rpc/payroll/inputs/create` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the run's company (a plant-level HR person
  sends their figures to someone with the whole company - the user, 2026-11-26).
- **Scope:** run found with whole-company Payroll scope; the person must belong to the run; never for one's own record
  (FORBIDDEN).
- **Input:** `{ runId, personId, salaryComponentId, amount: number (> 0, at most 1 crore, 2 decimals), note: string
  (2-500) }`; strict.
- **Returns:** `{ id, duplicate }` - `duplicate`: the person already had this component with this amount (a warning).
- **Does:** while the run is DRAFT, saves an amount for this month for a component marked "entered monthly" (its kind
  says earning or deduction). Recorded in the change history. The pay worked out for that person, and why they were
  held, are removed (stages 3-4) with their acknowledged warnings (stage 5): they show as "work out again" until
  `payroll.calculation.compute` runs once more. Of
  the statutory components only income tax is typed - it replaces the worked-out TDS (stage 4).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST for invalid input, an inactive component, one not
  entered monthly, or a statutory component other than income tax; CONFLICT if the run is not a draft.

### `payroll.inputs.update`
- **HTTP:** `POST /api/rpc/payroll/inputs/update` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** as `payroll.inputs.create`.
- **Scope:** as `payroll.inputs.create`; the input must belong to the run (otherwise NOT_FOUND).
- **Input:** `{ runId, id, salaryComponentId?, amount?, note? }` (rules as create); strict.
- **Returns:** `{ id, duplicate }`.
- **Does:** changes an input while the run is DRAFT. A new component or amount removes the person's worked-out pay (as
  create); a new note alone does not.
- **Errors:** as `payroll.inputs.create`.

### `payroll.inputs.delete`
- **HTTP:** `POST /api/rpc/payroll/inputs/delete` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** as `payroll.inputs.create`.
- **Scope:** as `payroll.inputs.create`; the input must belong to the run.
- **Input:** `{ runId, id }`; strict.
- **Returns:** `{ id }`.
- **Does:** removes an input while the run is DRAFT; the removal stays in the change history. The person's worked-out
  pay is removed (as create).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT if the run is not a draft.

### `payroll.inputs.sheetRead`
- **HTTP:** `POST /api/rpc/payroll/inputs/sheetRead` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** as `payroll.inputs.create` - Payroll: Edit over the run's whole company, and a draft run.
- **Scope:** the run inside the viewer's whole-company Payroll scope (`draftRunFor`), else NOT_FOUND; View only FORBIDDEN.
  It reads only the uploaded file's headings and counts - nobody is looked up.
- **Input:** `{ runId, file: .xlsx up to 5 MB, sheet? }`; strict.
- **Returns:** `{ run: { id, payMonth, company }, sheets, sheet, headingRow, rows, columns: [{ index, heading, filled,
  numeric, suggested: { use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' | 'COMPONENT' | 'NOTE' | 'IGNORE', salaryComponentId? } |
  null }], components: [{ id, name, kind }] - only those an input can be typed on, maxRows }`.
- **Does:** the user, 2026-12-09: HR's sheet of the month as it is - one row per employee, one column per component. A
  component is suggested only by exactly its name or code.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT the run is not a draft; BAD_REQUEST the file cannot be read.

### `payroll.inputs.sheetCheck`
- **HTTP:** `POST /api/rpc/payroll/inputs/sheetCheck` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** as `payroll.inputs.sheetRead`.
- **Scope:** as `payroll.inputs.sheetRead`; a row is matched only to a person OF THE RUN (the run's copy of the code, or
  the code today) - anyone else reads "Nobody of this pay run has this number"; never the viewer's own row.
- **Input:** `{ runId, file, sheet?, note: 2-500 (kept on each input unless the row has its own), replaceExisting:
  boolean (default false), columns: [{ index, use, salaryComponentId?: only with COMPONENT }] (1-500), save?: boolean }`;
  strict.
- **Returns:** `{ run, sheet, rows, fileProblems, counts: { ready, replaces, same, skipped, problems }, inputs (to add),
  removes (to remove, ticked), alsoHas (people who already have an input of a component the sheet adds to), matchedByNumber,
  totals: [{ salaryComponentId, component, kind, people, total }], items: up to 2,000 rows that are not simply added
  [{ rowNumber, typed, employee | null, outcome, notes }], itemsLeftOut, saved: { people, inputs, removed } | null }`.
- **Does:** each amount by the single entry's rules (one copy, `whyNotTyped`): a component entered each month - never one
  worked out from rates or supplied by loans, canteen or guest house. A blank or 0 cell is nothing; an amount above 1 crore, below zero or
  with more than 2 decimals is to correct; the same person twice is to correct. Decided by the user: not ticked, the
  sheet's amounts are ADDED next to the inputs there (each such person listed with a warning); with `replaceExisting`, for
  each person of the sheet the inputs of the sheet's components are removed and the sheet's put in their place - a blank
  cell then removes what was there. With `save`: all the rows that can be loaded in one transaction, or nothing while the
  columns or any row are to correct; each changed person's worked-out pay and acknowledged warnings are removed (as a
  single change). Every input is in the change history. The file is not kept.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT the run is not a draft; BAD_REQUEST an unreadable file, no
  rows, more than 5,000 rows.

### `payroll.inputs.sheetReport`
- **HTTP:** `POST /api/rpc/payroll/inputs/sheetReport` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** as `payroll.inputs.sheetRead`.
- **Scope:** as `payroll.inputs.sheetCheck`.
- **Input:** as `payroll.inputs.sheetCheck`, without `save`.
- **Returns:** an Excel file `monthly-inputs-check...xlsx`: every row with how many amounts it has, what loading it would
  do and why.
- **Does:** the whole check. No amounts on it.
- **Errors:** as `payroll.inputs.sheetCheck`; BAD_REQUEST also while the columns are still to say.

### `payroll.inputs.close`
- **HTTP:** `POST /api/rpc/payroll/inputs/close` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** Payroll: Edit over the run's whole company, a draft run (`draftRunFor`).
- **Scope:** the run in whole-company Payroll scope (outside = NOT_FOUND); View only FORBIDDEN.
- **Input:** `{ runId }`; strict.
- **Returns:** `{ runId, closed: true }`.
- **Does:** the user, 2026-12-09: once HR has collected the month's inputs they are closed - `payroll.inputs.create /
  update / delete` and a sheet's save are then refused (CONFLICT), and `payroll.send` needs it. The pay can still be
  worked out. Kept on the run (`inputsClosedAt / ById`) and in the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT not a draft, closed already.

### `payroll.inputs.reopen`
- **HTTP:** `POST /api/rpc/payroll/inputs/reopen` · **Code:** `backend/src/modules/payroll/inputs/`
- **Access:** as `payroll.inputs.close`.
- **Scope:** as `payroll.inputs.close`.
- **Input:** `{ runId, reason: 2-500 }`; strict.
- **Returns:** `{ runId, closed: false }`.
- **Does:** reopens the inputs with the reason (`inputsReopenReason` keeps the last one; each reopen is in the change
  history).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT not a draft, not closed.

### `payroll.calculation.compute`
- **HTTP:** `POST /api/rpc/payroll/calculation/compute` · **Code:** `backend/src/modules/payroll/calculation/` (the days:
  `payroll/days/`)
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the run's company.
- **Scope:** run found with whole-company Payroll scope (outside range / partial rows = NOT_FOUND); whole-company View
  only = FORBIDDEN. The people are those of the run; their attendance days are read through
  `attendanceService.listPayrollDays` for exactly those employees (documented `// data access:` reads - the run was
  found with whole-company Payroll scope first). Attendance access is not needed: the days are the run's own copy.
  Salary access is not needed either: the answer holds counts, never an amount. No team or HOD fallback.
- **Input:** `{ runId: positive int, expectedComputedAt: Date | null }` - the time the screen showed the pay was last
  worked out (null = never); strict.
- **Returns:** `{ people, days (day rows written), peopleWithUnpaidDays, peopleWithUnclearDays, peopleHeld, peopleWithArrears,
  arrearNotes }` - counts only (stage 7: how many people get arrears of earlier months, how many notes list what is not paid
  - see the arrears section and `payroll.arrears.list`); the amounts are read with `payroll.people.list / get` under the salary rule. Also read for the deductions
  (stage 4): the statutory settings, the people's payroll facts (`employeesService.listPayrollFacts`), their opening tax
  figures and their earlier runs of the tax year in any company of the group (their own income tax - documented
  `// data access:` reads) - finalised runs only, unless the payroll setting counts drafts too (stage 5); and the regime
  and declaration of the tax year of each person (stage 7, the tax year - `payroll/tax-declarations`, a documented read).
- **Loans and advances (stage 7, 2026-12-02):** a regular run adds each approved loan set to "with salary" as a line on
  the "Loan paid out" component (kept for this run only - never wages: after the deductions, outside every wage base) and
  each running loan's instalment (principal on the type's recovery component with the month's taxable benefit as `base`,
  interest on the "Loan interest" component) unless the month is paused or already recovered. Loan instalments use the
  statutory deduction allowance left after other deductions (interest first). The benefit counts in TDS. A settlement
  uses the allowance for outstanding loan balances before notice recovery. A missing loan component or benchmark rate
  holds the person (NO_RATE). The lines carry `loanId`; the ledger is written when the run is approved.
- **Settlement runs (stage 7, 2026-11-29):** refused (CONFLICT) when the leaver's leaving date changed since the
  settlement was made; the leaver's days are taken as attendance has them now (no lock needed - an unclear day holds the
  pay); a settlement without salary days pays its inputs only (not held); the leaver's placement on the leaving date gives
  the State and employment type then, and that period has no professional tax or LWF for them (no day in it - confirmed
  by the user 2026-11-30, the CA to confirm the law). Inputs on the NOTICE_RECOVERY component are not ordinary deductions: after the rest is
  worked out, the settlement takes the amount it can within the statutory deduction allowance left after all other
  deductions and loan recovery (one line on that component). The rest is owed (`payroll.settlements.get`). Its arrears
  are the leaver's only.
- **Guest-house deductions:** Regular payroll reserves released charges for current members of the billing company up through the pay-period end. Recomputing reuses its reservations. A conflicting older manual input must be removed before calculation. The saved deduction is included in the register and payslip.
- **Tax projection:** A recorded bonus or supplementary payout adds to projected salary in an employed month until regular or settlement earnings are on record. Missing-PAN minimum settings are required only when the projected tax is positive.
- **Does:** "Work out pay" - stage 3 (approved 2026-11-27). In one transaction, while the run is DRAFT and every day of its pay
  period lies in a locked attendance month (a regular run): replaces the run's day rows (`PayrollRunDay`) - one per person and day inside
  their stretches - with each half classed from attendance: PAID (present, on duty, weekly off, holiday, leave of a paid
  type), UNPAID (absent, missed punch, leave of a type without pay) or UNCLEAR (attendance has no day, or a leave half
  with no approved leave found - never guessed), with attendance's status and the leave type's code. Payroll adds no
  rule of its own: an absent Saturday (half working day) is half a day unpaid; an off day between absences stays paid.
  A half the late rule made absent is unpaid like any absence unless regularized or corrected before the lock (the user,
  2026-11-27). Then, from those days, replaces each person's earning lines (`PayrollRunLine`), by the user's rule of
  2026-11-27 (to be checked against a greytHR register in the parallel run): a day is worth the monthly amount / the
  days of the pay period; an earning marked "cut for unpaid days" is paid for the paid halves, any other for every half
  in the company; per component the stretches are added up and rounded once, to the nearest rupee; earning inputs are
  paid as typed. Then (stage 4, approved 2026-11-27) the deductions and employer contributions from the earnings and the
  dated statutory settings (`payroll/deductions/deductions.service.ts`): PF on the earnings marked "PF wages" up to the
  ceiling (full wages with the joint option) for people whose statutory details say "PF applicable" - the employer's
  share split into EPS (members under the age limit) and EPF, EDLI on the capped wages; ESIC when the ESI wages of the
  salary at the start of the ESIC period (1 April / 1 October, or the joining day) were within the ceiling, each share
  rounded up; professional tax by the slab of the work location's State and LWF in its months; TDS by the regime the
  person chose for the tax year (none = new; stage 7, the tax year, 2026-12-04) - the year's tax on the projected taxable
  salary (opening figures, earlier runs, this month, the months left; less the regime's standard deduction, what the
  person declared under the claim heads of the regime - typed amounts and the pay runs' own PF / professional tax a head
  takes in, each head up to its limit - and the exempt part of the house rent allowance month by month; the regime's
  slabs - senior citizens' by age -, its rebate - with marginal relief in the new regime -, cess) less what was deducted,
  over the months left, or a typed income-tax input; typed deductions as typed. No ESIC / professional tax / LWF for consultants (TDS typed), no ESIC for
  apprentices. A person whose pay cannot be worked out (no days in the period, days without a salary, a salary in
  another currency, days missing in attendance; no work location, a rate or slab not in force, no component for a
  statutory amount, a consultant / income above the surcharge limit without a typed TDS, deductions
  above half of statutory wages) is held with the reasons and a note (`PayrollRunEmployee.heldFor / heldNote`), never guessed:
  no lines when the earnings cannot be worked out (the stage 3 reasons), only the earning lines when the deductions
  cannot (the user, 2026-11-27: held people still show what they earned). Records it on the run (`computedAt` / `ById` - in the
  change history); the day and result rows themselves are not recorded (rebuilt each time, `core/audit` SKIP_MODELS).
- **Statutory deduction cap (2026-12-09):** 50% of classified payment-of-wages earnings with arrears and the statutory
  add-back, rounded down to a paisa. Employer PF/pension enter the add-back calculation. Gratuity and loan payouts are
  excluded. Unclassified earnings with deductions due cause a hold.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT if the run is not a draft, the attendance period
  is not locked, or the pay was worked out by someone else in the meantime.

## Payroll — Stage 4, statutory settings and opening tax figures (2026-11-27)

The rates, ceilings and slabs every pay run's deductions are worked out with (approved by the user 2026-11-27: rates are
data - entered from the official notifications, nothing seeded; a figure not in force holds the person, never a zero).
The deductions themselves are worked out by `payroll.calculation.compute` and read with `payroll.people.list / get`.
- **Classification snapshots:** writes kind, statutory role, deduction State, taxable and HRA classifications on every new result line, including arrears and held earnings. Existing approved lines are not backfilled. Missing earlier line kinds cause CONFLICT. Automatic TDS holds an employee with unverified historical taxable pay unless verified opening figures cover the relevant months or a reviewed Income tax input is supplied.

### `payroll.statutory.list`
- **HTTP:** `POST /api/rpc/payroll/statutory/list` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** Payroll: View.
- **Scope:** not limited by data access - one list for every company (rates and slabs, no people's records).
- **Input:** none.
- **Returns:** `{ rates: [{ id, parameter, effectiveFrom, value, reference, updatedAt, updatedBy }], ptSets: [{ stateCode,
  effectiveFrom, reference, updatedAt, slabs: [{ gender, wagesFrom, wagesTo, amount, specialMonth, specialAmount }] }], lwf:
  [{ id, stateCode, effectiveFrom, employeeAmount, employerAmount, months, reference, updatedAt, updatedBy }], taxSets: [{
  regime, taxYearFrom, ageFrom (stage 7: the slabs of people who reach this age in the tax year; 0 = everyone), reference,
  updatedAt, slabs: [{ incomeFrom, incomeTo, ratePercent }] }], dueDates: [{ id, scheme,
  stateCode, effectiveFrom, day, reference, createdAt, updatedAt, updatedBy }] (stage 6 slice 3), claimHeads: [{ id, name,
  kind: 'AMOUNT' | 'HOUSE_RENT' | 'PAYROLL_ONLY', yearlyLimit | null, payrollRole | null, newRegimeToo, reference, help,
  fromTaxYear, toTaxYear | null, proofChecklist, fields: [{ id, label, type, choices, required }] (2026-12-22), createdAt,
  updatedAt, updatedBy }] (stage 7, the tax year - edited on Payroll › Income tax › Claim heads), settings: { tdsCountsDraftRuns,
  bigChangePercent, epsAgeSoonMonths, paymentDueDays (stage 6 slice 2), depositReminderDays (stage 6 slice 3), arrearsMonths
  (stage 7), saved, updatedAt, updatedBy } (stage 5 - the defaults until saved), canChange }` -
  `canChange`: Payroll Edit for every company.
- **Does:** the statutory settings page (`/manage/payroll/statutory`).
- **Errors:** UNAUTHORIZED, FORBIDDEN.

### `payroll.statutory.saveRate`
- **HTTP:** `POST /api/rpc/payroll/statutory/saveRate` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** Payroll: Edit, for every company (`assertGroupWide`).
- **Scope:** not limited by data access - group-wide settings (Edit for all companies, otherwise FORBIDDEN).
- **Input:** `{ id?: positive int (a change), parameter: 'PF_EMPLOYEE_RATE' | 'PF_EMPLOYER_RATE' | 'EPS_RATE' | 'EDLI_RATE' |
  'PF_WAGE_CEILING' | 'EPS_AGE_LIMIT' | 'ESIC_EMPLOYEE_RATE' | 'ESIC_EMPLOYER_RATE' | 'ESIC_WAGE_CEILING' |
  'ESIC_WAGE_CEILING_DISABLED' | 'TAX_STANDARD_DEDUCTION' | 'TAX_REBATE_INCOME_LIMIT' | 'TAX_REBATE_MAX' | 'TAX_CESS_RATE' |
  'TAX_SURCHARGE_FROM' | ... every StatutoryParameter - the old regime's, the house-rent rule's, the cheap-loan benefit's and
  (B1, 2026-12-10) 'WAGES_MIN_SHARE', the least share of wages in percent, effectiveFrom: a day, value: number >= 0 (4
  decimals), reference: string 3-300 }`; strict.
- **Returns:** `{ id }`.
- **Does:** saves one dated value. A rate in percent is at most 100; the EPS age limit is whole years; income-tax values
  start on 1 April. A change inside a pay period is split by days when pay is worked out. Recorded in the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST; NOT_FOUND unknown id; CONFLICT the same rate from the same day.

### `payroll.statutory.deleteRate`
- **HTTP:** `POST /api/rpc/payroll/statutory/deleteRate` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ id: positive int }`; strict.
- **Returns:** `{ id }`.
- **Does:** removes a dated value (kept in the change history); draft runs use what is in force when worked out next.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND.

### `payroll.statutory.savePtSlabs`
- **HTTP:** `POST /api/rpc/payroll/statutory/savePtSlabs` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ stateCode: 2 letters (upper-cased), effectiveFrom: a day, reference: string 3-300, slabs: 1-30 of { gender:
  'MALE' | 'FEMALE' | 'TRANSGENDER' | null, wagesFrom: whole rupees, wagesTo: whole rupees | null, amount: whole rupees,
  specialMonth: 1-12 | null, specialAmount: whole rupees | null (both or neither) }, replaces?: { stateCode, effectiveFrom }
  (the set being edited, when its State or day changes) }`; strict.
- **Returns:** `{ stateCode, effectiveFrom }`.
- **Does:** replaces the State's slabs from that day in one transaction. For each gender (and for everyone) the slabs
  start at 0, follow on without gaps or overlaps and the last has no upper limit. A State without professional tax gets a
  nil slab. Recorded in the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST (input, gaps or overlaps).

### `payroll.statutory.deletePtSlabs`
- **HTTP:** `POST /api/rpc/payroll/statutory/deletePtSlabs` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ stateCode, effectiveFrom }`; strict.
- **Returns:** `{ count }`.
- **Does:** removes the State's slabs from that day.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST; NOT_FOUND no such set.

### `payroll.statutory.saveLwf`
- **HTTP:** `POST /api/rpc/payroll/statutory/saveLwf` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ id?, stateCode: 2 letters, effectiveFrom: a day, employeeAmount: 0-10 lakh (2 decimals), employerAmount:
  likewise, months: up to 12 of 1-12 (empty = every month), reference: string 3-300 }`; strict.
- **Returns:** `{ id }`.
- **Does:** saves a State's labour welfare fund from a day (deducted in the pay months listed). A State without the fund
  gets a nil row. Recorded in the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST; NOT_FOUND unknown id; CONFLICT the same State from the same day.

### `payroll.statutory.deleteLwf`
- **HTTP:** `POST /api/rpc/payroll/statutory/deleteLwf` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ id: positive int }`; strict.
- **Returns:** `{ id }`.
- **Does:** removes a labour welfare fund row.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND.

### `payroll.statutory.saveTaxSlabs`
- **HTTP:** `POST /api/rpc/payroll/statutory/saveTaxSlabs` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ regime: 'NEW' | 'OLD', taxYearFrom: 1 April, ageFrom: whole years 0-120 (0 = everyone), reference: string
  3-300, slabs: 1-20 of { incomeFrom: whole rupees, incomeTo: whole rupees | null, ratePercent: 0-100 (2 decimals) },
  replaces?: { regime, taxYearFrom, ageFrom } }`; strict.
- **Returns:** `{ regime, taxYearFrom, ageFrom }`.
- **Does:** replaces the slabs of a regime for a tax year and a starting age. They start at 0, each where the one before
  ends, the last has no upper limit. Both regimes are worked out (stage 7, the tax year, 2026-12-04): a person gets the
  set with the highest starting age they reach by the end of the tax year (senior citizens' slabs in the old regime).
  Recorded in the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `payroll.statutory.deleteTaxSlabs`
- **HTTP:** `POST /api/rpc/payroll/statutory/deleteTaxSlabs` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ regime, taxYearFrom, ageFrom }`; strict.
- **Returns:** `{ count }`.
- **Does:** removes the slabs of a regime for a tax year and a starting age.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST; NOT_FOUND no such set.

### `payroll.taxOpenings.list`
- **HTTP:** `POST /api/rpc/payroll/taxOpenings/list` · **Code:** `backend/src/modules/payroll/tax-openings/`
- **Access:** Payroll: View.
- **Scope:** people's records - rows whose employee's company is inside the viewer's whole-company Payroll scope
  (`wholeCompanyScopeOf`, as pay runs: a plant-level row never counts), applied in the query. The amounts are salary
  figures: shown only with Salary View covering the employee's company as well (otherwise null, `amountsHidden`, and the
  row cannot be changed).
- **Input:** `{ taxYearFrom: 1 April, companyId?, search? (code or name, max 100), page (default 1), pageSize (1-200,
  default 50) }`; strict.
- **Returns:** `{ items: [{ id, taxYearFrom, throughPayMonth, taxableIncome | null, taxDeducted | null, amountsHidden, note,
  updatedAt, employee: { employeeCode, name }, updatedBy, canChange }], total }` - by employee code.
- **Does:** what employees earned and had deducted as income tax earlier in the tax year outside this system (greytHR
  before the go-live, a previous employer - Form 122); the monthly TDS spreads the rest of the year's tax over the months
  left.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `payroll.taxOpenings.save`
- **HTTP:** `POST /api/rpc/payroll/taxOpenings/save` · **Code:** `backend/src/modules/payroll/tax-openings/`
- **Access:** Payroll: Edit.
- **Scope:** the employee's company must be inside the viewer's whole-company Payroll scope (otherwise NOT_FOUND), at Edit
  (View only: FORBIDDEN); never one's own record (FORBIDDEN).
- **Input:** `{ id? (a change), employeeCode, taxYearFrom: 1 April, throughPayMonth: the first day of a month inside the
  tax year, taxableIncome: whole rupees, taxDeducted: whole rupees, note?: string up to 500 | null }`; strict.
- **Returns:** `{ id }`.
- **Does:** saves one employee's opening figures for a tax year (one row per employee and tax year; a change keeps its
  employee and tax year). Pay runs of later months in this system are added on top. Recorded in the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT figures for that employee and tax year exist.

### `payroll.taxOpenings.delete`
- **HTTP:** `POST /api/rpc/payroll/taxOpenings/delete` · **Code:** `backend/src/modules/payroll/tax-openings/`
- **Access:** as `payroll.taxOpenings.save`.
- **Scope:** as `payroll.taxOpenings.save`.
- **Input:** `{ id: positive int }`; strict.
- **Returns:** `{ id }`.
- **Does:** removes opening figures (kept in the change history).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND.

### `payroll.taxOpenings.sheetRead`
- **HTTP:** `POST /api/rpc/payroll/taxOpenings/sheetRead` · **Code:** `backend/src/modules/payroll/tax-openings/`
- **Access:** Payroll: Edit.
- **Scope:** not limited by data access - it reads only the uploaded file's headings and counts; nobody is looked up.
- **Input:** `{ file: .xlsx up to 5 MB, sheet?: a visible sheet's name (default: the first) }`; strict.
- **Returns:** `{ sheets, sheet, headingRow, rows, columns: [{ index, heading, filled, numeric, suggested: 'EMPLOYEE_CODE' |
  'EMPLOYEE_NAME' | 'TAXABLE_INCOME' | 'TAX_DEDUCTED' | 'IGNORE' | null }], maxRows }`.
- **Does:** the cut-over (the user, 2026-12-09): the old payroll's sheet of the tax year so far, read as it is by
  column position (the heading row is the first with at least 3 filled cells). `suggested` goes by plain headings
  ("Taxable income", "TDS") - for HR to confirm or change; nothing of a layout is in code.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST the file cannot be read.

### `payroll.taxOpenings.sheetCheck`
- **HTTP:** `POST /api/rpc/payroll/taxOpenings/sheetCheck` · **Code:** `backend/src/modules/payroll/tax-openings/`
- **Access:** Payroll: Edit.
- **Scope:** row by row, the single entry's rule (one copy, `mayChange`): the person's company inside the viewer's
  whole-company Payroll scope at Edit, never the viewer's own record. A number of someone outside that scope reads
  exactly as a number nobody has ("No employee with this number (or outside your Payroll access)") and is never named.
  Existing figures are replaced only with Salary View over the person's company as well.
- **Input:** `{ file, sheet?, taxYearFrom: 1 April, throughPayMonth: a month inside that tax year, note?: up to 500,
  replaceExisting: boolean (default false), columns: [{ index, use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' | 'TAXABLE_INCOME'
  | 'TAX_DEDUCTED' | 'IGNORE' }] (1-500), save?: boolean }`; strict.
- **Returns:** `{ sheet, rows, fileProblems: string[], counts: { ready, replaces, same, skipped, problems },
  matchedByNumber, rounded, totals: { taxableIncome, taxDeducted } (of the rows to load), items: up to 2,000 rows that
  are not simply loaded [{ rowNumber, typed, employee: { employeeCode, name } | null, outcome: 'REPLACES' | 'SAME' |
  'SKIPPED' | 'PROBLEM', notes }], itemsLeftOut, saved: number | null }`.
- **Does:** every column with values needs a use; the number, taxable income and tax deducted exactly once. A number is
  matched as written, else with the leading zeros apart when exactly one employee fits and the name agrees (the shared
  rule, `shared/utils/sheets.ts`). Decided by the user (2026-12-09): someone who already has figures for the tax year is
  left alone and listed unless `replaceExisting` is ticked - then shown as REPLACES before anything is saved; an amount
  with paise is rounded to the nearest rupee (the table holds whole rupees) and counted in `rounded`. To correct: the
  same person twice, an unreadable amount, a name that differs, no figures. With `save`: all the rows that can be loaded
  in one transaction, or nothing while the columns or any row are to correct (`saved` null). The file is not kept.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST an unreadable file, no rows, more than 5,000 rows, a month outside
  the tax year.

### `payroll.taxOpenings.sheetReport`
- **HTTP:** `POST /api/rpc/payroll/taxOpenings/sheetReport` · **Code:** `backend/src/modules/payroll/tax-openings/`
- **Access:** Payroll: Edit.
- **Scope:** as `payroll.taxOpenings.sheetCheck` - a row about someone outside the viewer's access shows only the
  number as typed.
- **Input:** as `payroll.taxOpenings.sheetCheck`, without `save`.
- **Returns:** an Excel file `opening-tax-figures-check...xlsx`: every row with what loading it would do and why.
- **Does:** the whole check (the API lists at most 2,000 rows). No amounts on it.
- **Errors:** as `payroll.taxOpenings.sheetCheck`; BAD_REQUEST also while the columns are still to say.

## Payroll stage 7 — the tax year, part 1: regime, declarations, the old regime (2026-12-04)

Approved by the user 2026-12-04 (`TaxClaimHead`, `TaxYearSetting`, `TaxRegimeChoice`, `TaxClaim`, `TaxRentClaim`,
`IncomeTaxSlab.ageFrom`, `SalaryComponent.taxRole`, seven statutory parameters; `EmployeeStatutory.taxRegime` removed).
The regime is kept per tax year: chosen by the employee in the period HR opens (a joiner for some days), then only HR
changes it, with a reason. A declaration - typed lines under the claim heads HR / the CA set up, and the rent paid -
counts in the monthly TDS from the next "Work out pay" (at once, until proofs are due: part 2). The old regime is worked
out, no longer typed. The tax sheet is the pay run's own calculator. Code: `payroll/tax-declarations/`,
`payroll/statutory/` (heads), `payroll/deductions/` (the rule); pages `/ess/pay-career?view=tax`, `/ess/it-declaration`
(the declaration with its details and proofs - 2026-12-22), `/manage/payroll/income-tax` (declarations, and the claim
heads on its Claim heads tab - moved there from Statutory settings on 2026-12-22).

### `payroll.statutory.saveClaimHead`
- **HTTP:** `POST /api/rpc/payroll/statutory/saveClaimHead` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate` (a list shared by every company - `assertGroupWide`).
- **Input:** `{ id? (a change), name: string 2-100, kind: 'AMOUNT' | 'HOUSE_RENT' | 'PAYROLL_ONLY', yearlyLimit: whole rupees
  | null, payrollRole: 'PF_EMPLOYEE' | 'ESIC_EMPLOYEE' | 'PROFESSIONAL_TAX' | 'LWF_EMPLOYEE' | null, newRegimeToo: boolean,
  reference: string 3-300, help: string up to 1000 | null, fromTaxYear: 1 April, toTaxYear: 1 April | null, fields?: up to
  15 of { id? (a saved one), label: string 2-60 (each once), type: 'TEXT' | 'NUMBER' | 'DATE' | 'CHOICE' | 'PAID_ON',
  choices: up to 20 strings 1-60 (2 or more, each once, for CHOICE - none otherwise), required: boolean } (the details
  each line asks for, in the form's order - AMOUNT heads only; left out = none), proofChecklist?: up to 10 strings 3-200,
  each once (what a proof must show - not for PAYROLL_ONLY; left out = none) }`; strict.
- **Returns:** `{ id }`.
- **Does:** what an employee may claim against income tax, as the law gives it (nothing seeded): AMOUNT - lines the
  employee types; HOUSE_RENT - the rent paid, the exempt part worked out (one such head in a tax year); PAYROLL_ONLY -
  only what the pay runs deducted (`payrollRole` compulsory). `payrollRole`: the employee's own deductions of that
  statutory role count under the head by themselves, inside its limit. A head applies from a tax year to another; once
  someone declared under it its kind stays and its tax years go on covering theirs. The details (the user, 2026-12-22):
  saved with the head - the list is the whole set; a detail nobody answered is changed or removed freely, one employees
  answered keeps its kind and is never removed (rename it or make it optional). Recorded in the change history.
  The page: Payroll › Income tax › Claim heads (`/manage/payroll/income-tax?tab=heads`).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST (a kind / pay-run deduction that does not fit; details on a
  head that is not AMOUNT; a checklist on a PAYROLL_ONLY head); CONFLICT (a second house-rent head for a tax year, a change
  under people's declarations, the same name from the same tax year, removing or retyping an answered detail).

### `payroll.statutory.deleteClaimHead`
- **HTTP:** `POST /api/rpc/payroll/statutory/deleteClaimHead` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ id: positive int }`; strict.
- **Returns:** `{ id }`.
- **Does:** removes a head nobody declared under (otherwise it is given a last tax year with `saveClaimHead`).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT employees have declared under it.

### `payroll.taxDeclarations.mine`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/mine` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** any logged-in employee (both portals).
- **Scope:** not limited by data access - one's own record only (the employee of the session, never an id from the request).
- **Input:** `{ taxYearFrom?: 1 April (default: the tax year today is in), sheets?: boolean (false = without the tax sheets -
  the IT declaration page, 2026-12-22; `sheets: null`) }`; strict.
- **Returns:** `{ taxYearFrom, canDeclare (the current tax year or the next), regime: 'NEW' | 'OLD', regimeChoice: { by, at,
  note, byEmployee } | null (null = nothing chosen: the new regime), choice: { open, from, to, asJoiner } (whether the
  regime can be chosen today), heads: [{ id, name, kind, yearlyLimit, payrollRole, newRegimeToo, help, fields: [{ id,
  label, type, choices, required }], proofChecklist }] (the claim heads of the tax year), age: { today, atYearEnd } (one's
  age today and on 31 March of the tax year - null without a birth date; `get` gives only `atYearEnd`), verification: { at,
  by, byEmployee } | null (the last save's confirmation; null = none since it was asked for - 2026-12-22), claims: [{ id,
  headId, description, amount, details: [{ fieldId, value }] }], rents: [{ id, fromMonth, toMonth, monthlyRent,
  inListedCity, landlordName, landlordAddress, landlordPanLast4 }] (never the PAN itself), landlordPanAbove: rupees | null,
  ready: { oldRegime, rent } (whether the old regime can be chosen and rent declared yet - only once the tax year's
  figures are entered on Statutory settings), proof: { from, to, locked, open, due } (part 2: the tax year's proof
  period - the employee's declaration is locked from its first day, proofs are attached inside it, after it only what HR
  accepted counts); each claim and rent row also carries `review: { status: 'PENDING' | 'ACCEPTED' | 'PARTLY' |
  'REJECTED', acceptedAmount, note, at, by }` and `proofs: [{ id, fileName, mimeType, sizeBytes, confirmedChecklist, sameFile:
  { ownLines, otherEmployees } }]` (the same file - by its SHA-256 - also on another of one's lines, or from other
  employees: counted only, never named, and `otherEmployees` only to HR - `get`; 0 on one's own view); sheets: { NEW, OLD: { sheet: TaxSheet | null, problem: string | null } } }`. `TaxSheet`: `{ regime, taxYearFrom, months:
  [{ month, kind: 'OPENING' | 'PAID' | 'THIS' | 'ESTIMATE' | 'NONE', taxable, tds }], opening, income, standardDeduction,
  heads: [{ headId, name, kind, limit, declared, fromPayroll, counted }], claimed, taxableIncome, slabTax, rebate, cess,
  yearTax, deducted, remaining, monthsLeft, monthly }`.
- **Does:** one's own "Income tax" (Pay & career) and the IT declaration page (`/ess/it-declaration`). The sheets are worked out by the pay run's calculator for both regimes:
  the approved runs of the tax year whose payslips are released (never a draft or unreleased run), the first month without
  figures as a full month at today's salary, the months after it the same. The deduction cap applies when the run
  is calculated. If the estimate is unavailable, `problem` gives a generic message. After the proof deadline the sheets
  count only the amounts HR accepted (part 2, 2026-12-07).
- **Historic taxable pay:** earlier actual months use saved taxable and HRA classifications. When a month that
  the calculation needs has no verified tax classification, the estimate is unavailable unless verified opening
  figures cover it.
- **Errors:** UNAUTHORIZED, FORBIDDEN (a former employee), BAD_REQUEST.

### `payroll.taxDeclarations.calculate`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/calculate` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** any logged-in employee (Pay & career › Tax calculator, self-service - the user, 2026-12-21).
- **Scope:** not limited by data access - a calculation on one's own facts (the employee of the session, never an id from
  the request) and the figures typed; it returns no one else's records and saves nothing.
- **Input:** `{ taxYearFrom?: 1 April (default: the tax year today is in; the current one or the next), annualCtc?: int
  (1 - 240 crore), structureId?: an active salary structure, claims?: [{ headId: a claim head of the tax year of kind
  AMOUNT, amount: whole rupees >= 0 }] (one per head, at most 50), rent?: { monthlyRent: whole rupees >= 0, inListedCity:
  boolean } | null }`; strict. A field left out is one's own: the current salary's CTC (in rupees only), the structure it
  was worked out by - else the one one's job matches (`pickStructure`) - and one's declaration as it counts today (the
  claims added up per head; the year's rent / 12, the first row's city). `rent: null` = no rent.
- **Returns:** `{ inputs: { taxYearFrom, annualCtc | null, structureId | null, claims, rent } (what was worked out - the
  form fills itself from it), own: { annualCtc, structureId }, heads: [{ id, name, kind, yearlyLimit, payrollRole,
  newRegimeToo, help }], missing: { oldRegime, rent } (the tax year's figures not entered), breakup: { structure: { id, name },
  monthlyCtc, gross, lines: [{ salaryComponentId, name, kind, monthlyAmount, taxable (an earning counted in taxable pay),
  taxRole, statutoryRole }] } | null, rentCounted (the structure has a house rent allowance and a salary for the rent rule
  - else rent cannot count), regimes: { NEW, OLD: { sheet: TaxSheet (as `mine`) | null, problem: string | null, monthly:
  { gross, deductions: [{ role, amount }], tds, takeHome } | null (April's month), yearly: { gross, deductions, tax,
  takeHome } | null } } | null }` - `breakup` and `regimes` null with no CTC or no structure.
- **What it does:** splits the CTC by the structure (`salaryStructures.calculate`'s rule) and works a whole tax year at that
  salary out by the pay run's own calculator (`workOutDeductions` with `taxForecast` - no half-of-wages check): joined
  before 1 April, nothing paid or typed yet, each month from April to March (PF, ESIC, professional tax and LWF by one's
  own statutory details, the job in force's work location and employment type; the TDS from April's: the year's tax / 12).
  A held person gives `problem` (the surcharge limit and a consultant's typed TDS are named; anything else is "HR has to
  complete the payroll settings first").
- **Errors:** UNAUTHORIZED, NOT_FOUND (no employee record), BAD_REQUEST (another tax year, a head that takes no typed
  amounts, a retired structure, a CTC too low for the structure).

### `payroll.taxDeclarations.chooseRegime`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/chooseRegime` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** any logged-in employee, in Employee self-service only (refused with a role active).
- **Scope:** not limited by data access - one's own record only.
- **Input:** `{ taxYearFrom: 1 April, regime: 'NEW' | 'OLD' }`; strict.
- **Returns:** as `payroll.taxDeclarations.mine`.
- **Does:** records one's regime for the tax year (`TaxRegimeChoice`) - only inside the period HR opened for that tax
  year (`TaxYearSetting`), or, having joined in that tax year, within the joiner's days from the joining day; changed
  again freely inside it. For the current tax year or the next. The old regime is refused until that tax year's
  old-regime figures (standard deduction, rebate, the slabs for everyone) are entered - otherwise the pay run would only
  hold the person (the user, 2026-12-04). It counts from the next "Work out pay".
- **Errors:** UNAUTHORIZED, BAD_REQUEST (another tax year; the old regime's figures not entered yet); FORBIDDEN (a role is
  active; the period is over or not opened).

### `payroll.taxDeclarations.saveMine`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/saveMine` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** any logged-in employee, in Employee self-service only (refused with a role active).
- **Scope:** not limited by data access - one's own record only.
- **Input:** `{ taxYearFrom: 1 April, verified: true (the statement that the declaration is true - every save, the user
  2026-12-22), claims: up to 100 of { id? (a saved line), headId, description: string 2-120, amount: whole rupees > 0,
  details?: up to 15 of { fieldId, value: string up to 200 (a number as typed, a day as YYYY-MM-DD; empty = not answered) },
  one a field }, rents: up to 12 of { id?, fromMonth, toMonth (first days of months), monthlyRent: whole rupees > 0,
  inListedCity: boolean, landlordName: string 2-120, landlordAddress: string 5-500, landlordPan?: PAN | null (left out =
  the saved one stays; null removes it) } }`; strict.
- **Returns:** as `payroll.taxDeclarations.mine`.
- **Does:** saves the whole declaration of the tax year: lines left out are removed, changed ones updated, new ones added
  (only what changed is written - each in the change history). Lines go under heads of kind AMOUNT that apply in the tax
  year; the rent needs the tax year's HOUSE_RENT head, whole months inside the tax year, no month twice, and the landlord's
  PAN when the year's rent is above the `TAX_RENT_PAN_ABOVE` setting (stored encrypted, shown as its last 4). Rent is
  refused until the tax year's three house-rent percentages are entered (it would only hold the pay - the user,
  2026-12-04). Refused (FORBIDDEN) from the first day of the tax year's proof period: the declaration is locked, the
  employee attaches proofs and HR corrects a line (part 2, 2026-12-07). For the current tax year or the next. It counts from the next "Work out pay"; approved months never change.
  The details (2026-12-22): a new or changed line answers its head's details as they are now - a compulsory one, a number,
  a day, one of the choices, a PAID_ON day inside the tax year (a future one too); a saved line left as it is keeps its
  answers. A changed answer sends the line back for review. Every save records the verification (`TaxDeclarationVerification`:
  its time and who made it); declarations saved before it was asked keep counting.
- **Errors:** UNAUTHORIZED, FORBIDDEN (a role is active), BAD_REQUEST (another tax year, a head that cannot be declared,
  a detail missing or wrong, rent months, a missing PAN, the house-rent figures not entered yet, the statement not
  ticked); CONFLICT a line is not of this declaration (changed meanwhile).

### `payroll.taxDeclarations.list`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/list` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** Payroll: View.
- **Scope:** people's records - the company must be inside the viewer's whole-company Payroll scope (`levelOver`: a
  plant-level row never counts; otherwise NOT_FOUND), and the query takes `wholeCompanyScopeOf` (`scopeWhere` in its AND
  list). Declared amounts are shown with Payroll alone (the user, 2026-12-04: the people who review them see them).
- **Input:** `{ companyId, taxYearFrom: 1 April, search? (code or name, max 100), regime?: 'NEW' | 'OLD', declared?: boolean,
  toReview?: boolean (only people with a line not reviewed yet - part 2), page (default 1), pageSize (1-200, default 50) }`;
  strict.
- **Returns:** `{ items: [{ employeeCode, name, regime, regimeChosen, claimLines, claimed, rent (of the year), toReview
  (lines not reviewed yet), changedAt, own }], total, setting: { regimeChoiceFrom, regimeChoiceTo, joinerChoiceDays,
  proofFrom, proofTo, updatedAt, updatedBy } | null (the tax year's periods, one for every company), proof: { from, to,
  locked, open, due }, canChangeSetting (Payroll Edit for every company), canEdit }` - everyone
  on the company's rolls on a day of the tax year, by employee code.
- **Does:** Payroll › Income tax (`/manage/payroll/income-tax`).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.

### `payroll.taxDeclarations.get`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/get` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** Payroll: View.
- **Scope:** the employee's company must be inside the viewer's whole-company Payroll scope (otherwise NOT_FOUND - never
  reveals the employee exists). The tax sheet holds salary figures: returned only with Salary View covering the
  employee's company as well (`sheets: null`, `sheetHidden` otherwise).
- **Input:** `{ employeeCode, taxYearFrom: 1 April }`; strict.
- **Forecast:** HR and employee sheets keep the projected salary for any employed month that has only an off-cycle payout. A zero-tax sheet can be shown without a configured missing-PAN rate.
- **Returns:** as `payroll.taxDeclarations.mine`, plus `{ employee: { employeeCode, name }, sheetHidden, canEdit }` -
  `canEdit`: Payroll Edit over the whole company, not one's own record, and the current tax year, the next one or the
  one just ended (HR may still correct that one - the user, 2026-12-04). The sheets
  count the approved runs (drafts too when the payroll setting says so, as the next run will). The deduction cap
  applies when the run is calculated. `problem` gives the reason.
- **Historic taxable pay:** earlier actual months use saved taxable and HRA classifications. When a month that
  the calculation needs has no verified tax classification, the estimate is unavailable unless verified opening
  figures cover it.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.

### `payroll.taxDeclarations.save`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/save` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** Payroll: Edit.
- **Scope:** the employee's company must be inside the viewer's whole-company Payroll scope (otherwise NOT_FOUND), at Edit
  (View only: FORBIDDEN); never one's own record (FORBIDDEN - that is done in Employee self-service).
- **Input:** `{ employeeCode, ...as payroll.taxDeclarations.saveMine }`; strict (`verified`: HR holds the employee's signed
  paper form - recorded as confirmed by HR).
- **Returns:** as `payroll.taxDeclarations.get`.
- **Does:** HR enters or corrects an employee's declaration (a paper form) - the rules of `saveMine` without the
  proof-period lock (a line whose amount, head, months, rent or city changes is to be reviewed again; a removed line
  takes its proof files with it), and also for the
  tax year just ended (its March pay is worked out in April, a late settlement reads it; approved months never change);
  recorded in the change history as done by the HR person.
- **Errors:** as `payroll.taxDeclarations.saveMine`, and NOT_FOUND.

### `payroll.taxDeclarations.setRegime`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/setRegime` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** Payroll: Edit.
- **Scope:** as `payroll.taxDeclarations.save`.
- **Input:** `{ employeeCode, taxYearFrom: 1 April, regime: 'NEW' | 'OLD', note: string 3-500 }`; strict.
- **Returns:** as `payroll.taxDeclarations.get`.
- **Does:** HR sets or changes an employee's regime for the current tax year, the next one or the one just ended, on any
  day (outside the choice period too), with the reason kept on the choice. The old regime is refused until that tax
  year's old-regime figures are entered (the message names what is missing). It counts from the next "Work out pay".
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST (an older tax year; the old regime's figures not entered).

### `payroll.taxDeclarations.saveYearSetting`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/saveYearSetting` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** Payroll: Edit.
- **Scope:** a setting shared by every company (the user chose one period for all, 2026-12-04) - Payroll Edit for every
  company (`assertGroupWide`).
- **Input:** `{ taxYearFrom: 1 April, regimeChoiceFrom: day, regimeChoiceTo: day (on or after it), joinerChoiceDays: 0-90,
  proofFrom?: day | null, proofTo?: day | null (both or neither; null removes the proof period; left out = it stays) }`;
  strict.
- **Returns:** `{ taxYearFrom, regimeChoiceFrom, regimeChoiceTo, joinerChoiceDays, proofFrom, proofTo }`.
- **Does:** opens or changes the period in which employees choose their regime for a tax year (one row a tax year), and
  the days someone who joins in that tax year gets from the joining day. The period lies between 1 January before the
  tax year and the 31 March that ends it. No row = nobody chooses; everyone without a choice is on the new regime.
  Part 2 (2026-12-07): also the proof period, inside the tax year - from its first day employees' declarations are
  locked and they attach proofs; after its last day only what HR accepted counts in the monthly TDS.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `payroll.taxDeclarations.uploadProof`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/uploadProof` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** any logged-in employee for their own line (Employee self-service only); for an employee's line (`employeeCode`):
  Payroll: Edit.
- **Scope:** one's own line only (the employee of the session), or - with `employeeCode` - the employee's company inside
  the viewer's whole-company Payroll scope (otherwise NOT_FOUND) at Edit, never one's own record there (FORBIDDEN). A
  line of someone else's declaration: NOT_FOUND.
- **Input:** `{ employeeCode?, claimId? | rentClaimId? (exactly one), file: PDF / JPG / PNG up to 5 MB (the type is read
  from the file's content), confirmed?: up to 10 strings (the head's proof checklist items ticked - every one of them) }`;
  strict.
- **Returns:** as `payroll.taxDeclarations.mine` (one's own) or `payroll.taxDeclarations.get` (HR).
- **Does:** attaches a proof to a line (at most 10 a line), stored as
  `employees/<code>/TAX_PROOF-<tax year>/<date>_<random>.<ext>`. One's own: only inside the tax year's proof period; a
  line HR already reviewed goes back to "to review". HR (a paper proof): for the current tax year, the next or the one
  just ended. Since 2026-12-22: the line's head's proof checklist must all be ticked (HR's paper proof too) - kept on the
  proof (`confirmedChecklist`); the file's SHA-256 is worked out from its bytes and kept, to flag the same file elsewhere.
- **Errors:** UNAUTHORIZED, FORBIDDEN (a role is active; outside the proof period), NOT_FOUND, BAD_REQUEST (not a PDF /
  JPG / PNG, too many files, a checklist item not ticked).

### `payroll.taxDeclarations.deleteProof`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/deleteProof` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** as `payroll.taxDeclarations.uploadProof`.
- **Scope:** one's own proof (Employee self-service), or the proof of an employee whose company is inside the viewer's
  whole-company Payroll scope at Edit (otherwise NOT_FOUND / FORBIDDEN).
- **Input:** `{ id: positive int }`; strict.
- **Returns:** `{ id }`.
- **Does:** removes the proof and its stored file. One's own: only inside the proof period and while its line is not
  reviewed.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT HR has reviewed the line.

### `payroll.taxDeclarations.downloadProof`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/downloadProof` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** any logged-in employee (both portals).
- **Scope:** one's own proof, or the proof of an employee whose company is inside the viewer's whole-company Payroll scope
  (View) - anything else NOT_FOUND.
- **Input:** `{ id: positive int }`; strict.
- **Returns:** the file (its uploaded name and type).
- **Errors:** UNAUTHORIZED, NOT_FOUND.

### `payroll.taxDeclarations.review`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/review` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** Payroll: Edit.
- **Scope:** as `payroll.taxDeclarations.save`: the employee's company inside the viewer's whole-company Payroll scope at
  Edit, never one's own record.
- **Input:** `{ employeeCode, taxYearFrom: 1 April, claims: [{ id, status: 'PENDING' | 'ACCEPTED' | 'PARTLY' | 'REJECTED',
  acceptedAmount?: whole rupees (PARTLY only), note?: string 3-500 (compulsory for PARTLY / REJECTED) }], rents: the
  same (acceptedAmount: the rent a month) }` - at least one line; strict.
- **Returns:** as `payroll.taxDeclarations.get`.
- **Does:** HR's decision on each line against its proofs (the user, 2026-12-07: a payroll review list, not the approval
  service): accepted in full, in part (more than 0 and less than declared), rejected, or back to "to review". Recorded
  with who and when on the line (in the change history). After the proof period only the accepted amounts count in the
  monthly TDS and on the tax sheet. For the current tax year, the next or the one just ended.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT a line is not of this declaration.

### `payroll.taxDeclarations.yearSheet`
- **HTTP:** `POST /api/rpc/payroll/taxDeclarations/yearSheet` · **Code:** `backend/src/modules/payroll/tax-declarations/`
- **Access:** Payroll: View, and Salary View over the whole company (checked in the service).
- **Scope:** the company inside the viewer's whole-company Payroll scope, else NOT_FOUND; without Salary View over the
  whole company FORBIDDEN. Salary payments reads this company's completed payments in the tax year, including earlier
  payroll months. The calculation workpapers include people of its approved payroll months (leavers and consultants too).
  Their pay by OTHER companies of the group in the tax year is read as well, because one year's tax
  counts it (a documented `// data access:` read, as in a pay run) - shown as a total apart, never month by month. The
  Quarters sheet (challans) only when the viewer also has Statutory deposits over the whole company.
- **Input:** `{ companyId, taxYearFrom: 1 April }`; strict.
- **Returns:** an Excel file `tax-year-sheet-<company>-<tax year>.xlsx`: sheets Salary payments (actual payment date, payroll month,
  person, full PAN, earnings, taxable pay and TDS), People (code, name, PAN in full, paid
  as, joined, left, pay months, this company's earnings / taxable pay / tax deducted, other group companies' taxable pay
  and tax, the opening figures, notes), Tax worked out (regime, income so far, standard deduction, claims counted,
  taxable income, tax on the slabs, rebate, cess, tax on the income so far, tax deducted so far, balance, notes), Months
  (each person's pay month: paid as, earnings, taxable pay, tax), Claims (each person's claim head: declared, accepted
  by HR, lines not reviewed, from the pay runs, limit, counted, in their regime) and Quarters (line, months, challans,
  deducted, deposited, still to deposit); its salary totals follow payment dates. People and Months are payroll-month
  workpapers and can include approved pay awaiting payment.
- **Does:** stage 7, the tax year part 4 (approved by the user 2026-12-08). People and Months are read from the
  APPROVED runs' own lines (never a draft, whatever the payroll setting says). Tax worked out and Claims are worked out
  again today by the pay run's calculator on those runs alone - with today's settings and what counts of each
  declaration today (after the proof period only what HR accepted), nothing projected for months not approved yet - and
  each such column says so; a consultant's TDS is typed and never worked out. Our own plain layout for preparing and
  checking the yearly statements and certificates - not an official certificate or file (every sheet's own name ends
  "(not official)"); employees get nothing from it.
- **Historic taxable pay:** Salary payments and the payroll-month workpapers use saved tax classifications and the
  saved taxable loan benefit. Figures depending on unsnapshotted legacy earnings stay blank. The recorded TDS
  remains visible. Annual estimates require verified history or opening figures covering missing months.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND (also no approved payroll month or salary payment of the company in that tax year); CONFLICT a line
  of the people's year from before the classification snapshots.

### `payroll.statutory.saveSettings`
- **HTTP:** `POST /api/rpc/payroll/statutory/saveSettings` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate` (one row for the group).
- **Input:** `{ tdsCountsDraftRuns: boolean, bigChangePercent: 1-1000, epsAgeSoonMonths: 0-24, paymentDueDays: 0-60,
  depositReminderDays: 0-30, arrearsMonths: 0-24 (0 = no arrears worked out) }`; strict.
- **Returns:** the settings now in force.
- **Does:** saves the payroll settings (stage 5, approved 2026-11-27 - "nothing should be hardcoded"): whether earlier months'
  TDS counts draft runs too (default: finalised only), the BIG_CHANGE warning's % (default 20), how many months ahead the
  EPS age limit is warned of (default 2), and (stage 6 slice 2, 2026-11-28) how many days after the pay period ends
  regular wages are due (default 7; to verify with counsel), and (stage 6 slice 3) how many days before a
  statutory deposit's due date its daily reminder starts (default 3), and (stage 7) how many months back "Work out pay" looks
  for arrears by itself (default 6). They count from the next "Work out pay" (the reminder from its next run). Recorded in the
  change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `payroll.statutory.wageCheck`
- **HTTP:** `POST /api/rpc/payroll/statutory/wageCheck` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** logged in (`authedProcedure` - both portals): the salary screens of whoever may see them call it - an offer's
  breakup (Onboarding), a job change or a probation confirmation (managers in self-service, HR), the profile's Salary tab.
- **Scope:** not limited by data access: the caller sends the amounts; it returns the dated figure and what the rule makes
  of those amounts - no one's records (the components' wage classification is the group's own list).
- **Input:** `{ on?: a day (none: today, India), lines: [{ salaryComponentId: positive int, monthlyAmount: >= 0, 2
  decimals }] (at most 100) }`; strict.
- **Returns:** `{ on, share: percent | null (WAGES_MIN_SHARE in force that day; null: none entered - nothing is said),
  above: boolean, wages, outside, whole, codeWages (rupees a month; null without a share), unclassified: names of earnings
  with no wage classification (while any, `above` is false) }`.
- **Does:** B1, the Labour Codes' wage rule (approved by the user 2026-12-10): wages are the earnings classified WAGE; the
  ADD_BACK earnings and the employer's PF / pension count towards the whole with them (EXCLUDED, gratuity and a loan paid
  out stay outside both); when the wages are below the share of the whole, the shortfall counts as wages (`codeWages`,
  rounded up to the paisa) - `above`. The one rule (`statutoryService.codeWagesOf`) the half-of-wages deduction limit and
  the pay-run warning ALLOWANCES_ABOVE_LIMIT use. A warning, never a block, until the CA confirms how the rule is read.
- **Errors:** UNAUTHORIZED, BAD_REQUEST.

### `payroll.ctcStatements.list`
- **HTTP:** `POST /api/rpc/payroll/ctcStatements/list` · **Code:** `backend/src/modules/payroll/ctc-statements/`
- **Access:** Payroll: View (route) + Salary: View - each over the whole company (service).
- **Scope:** one company, whole-company Payroll scope (outside it `NOT_FOUND`) and Salary View over the whole company
  (`FORBIDDEN` - the statements show salaries).
- **Input:** `{ companyId: positive int }`; strict.
- **Returns:** `{ templates: [{ id, name, ready }] (active CTC_STATEMENT templates, shared or the company's own), canIssue,
  batches: up to 50, newest first [{ id, taxYearFrom, taxYear ("2025-26"), letterDate, template: { id, name }, askedAt,
  askedBy, finishedAt | null, made, notMade: up to 200 [{ employee, why }] (a finished batch: whom it was for with no
  statement, and why when it can be told without writing it again) }] }`.
- **Does:** B3, the annual CTC statement (approved by the user 2026-12-10).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.

### `payroll.ctcStatements.preview`
- **HTTP:** `POST /api/rpc/payroll/ctcStatements/preview` · **Code:** `backend/src/modules/payroll/ctc-statements/`
- **Access:** as `list`, over the employee's company.
- **Scope:** the employee's company covered in full by Payroll View (else `NOT_FOUND` - the employee is never said to
  exist) and Salary View (`FORBIDDEN`).
- **Input:** `{ employeeCode, templateId, taxYearFrom: 1 April, letterDate?: a day (none: today) }`; strict.
- **Returns:** the PDF ("CTC statement (preview).pdf"), not stored or numbered.
- **Does:** the template filled with the employee's details, the salary in force (`ctc_table`) and what the company's
  approved pay runs of the tax year with their payslips released paid them (`paid_table`: each component's total -
  earnings, then the employer's contributions; deductions and a loan paid out left out - with the months counted).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST no salary on record, a template not of this kind or
  company, a field the letter needs is empty; CONFLICT a month of the year approved before the line classifications.

### `payroll.ctcStatements.issue`
- **HTTP:** `POST /api/rpc/payroll/ctcStatements/issue` · **Code:** `backend/src/modules/payroll/ctc-statements/`
- **Access:** Payroll: Edit + Salary: View, each over the employee's whole company; never one's own.
- **Scope:** as `preview`, with Payroll Edit.
- **Input:** as `preview`.
- **Returns:** `{ letterNumber, emailedTo | null }`.
- **Does:** writes it as `preview` and keeps it as an employee letter (kind CTC_STATEMENT, numbered RML/CTC/<year>/0001,
  stored under `employees/<code>/CTC_STATEMENT/...`, listed in the employee's letters); e-mails the employee a link to
  self-service (My profile › Letters) - never the PDF, which shows the salary.
- **Errors:** as `preview`; FORBIDDEN one's own statement.

### `payroll.ctcStatements.issueCompany`
- **HTTP:** `POST /api/rpc/payroll/ctcStatements/issueCompany` · **Code:** `backend/src/modules/payroll/ctc-statements/`
- **Access:** Payroll: Edit + Salary: View, each over the whole company.
- **Scope:** one company covered in full (outside its Payroll `NOT_FOUND`); everyone the batch is for is of that company.
- **Input:** `{ companyId, templateId, taxYearFrom: 1 April, letterDate?: a day (none: today) }`; strict.
- **Returns:** `{ id, people }` - the batch and how many statements it will make.
- **Does:** records a batch (`CtcStatementBatch`); the job `payroll.makeCtcStatements` (every minute) makes one statement,
  as `issue`, for each person active or on notice in the company with a salary on the letter date who has none of the
  batch yet (unique per batch and person - a job run again never issues twice), by System, then finishes the batch. A
  person who cannot be written is left out and listed by `list` with why. The issuer's own statement is in it (a
  whole-company step covers everyone).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST a template not active / not ready (its letterhead) or
  nobody to issue to; CONFLICT the company's statements for that tax year are still being made.

### `payroll.statutory.saveDueDate`
- **HTTP:** `POST /api/rpc/payroll/statutory/saveDueDate` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate` (one list for the group).
- **Input:** `{ id?: positive int (a change), scheme: 'PF' | 'ESIC' | 'PROFESSIONAL_TAX' | 'LWF' | 'INCOME_TAX' |
  'INCOME_TAX_FEES', stateCode: 2 letters (professional tax and LWF) | null (the others), effectiveFrom: a day, day: 1-31,
  specialMonth?: 1-12 | null, specialDay?: 1-31 | null (a pay month with a due day of its own - both or neither; stage 7,
  the tax year part 3: March's income tax), reference: string 3-300 }`; strict.
- **Returns:** `{ id }`.
- **Does:** stage 6 slice 3 (approved 2026-11-28): when a scheme's deposit of a pay month is due - on `day` of the month after
  the pay month (a day past that month's end = its last day), from `effectiveFrom` (the row in force on the pay month's first
  day counts). Nothing is written in code: a month with no row in force shows "no due date set". Recorded in the change
  history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST (a State given for PF / ESIC or missing for professional tax / LWF),
  CONFLICT the same scheme and State from that day already, NOT_FOUND (a change of a row that is gone).

### `payroll.statutory.deleteDueDate`
- **HTTP:** `POST /api/rpc/payroll/statutory/deleteDueDate` · **Code:** `backend/src/modules/payroll/statutory/`
- **Access:** as `payroll.statutory.saveRate`.
- **Scope:** as `payroll.statutory.saveRate`.
- **Input:** `{ id: positive int }`; strict.
- **Returns:** `{ id }`.
- **Does:** removes a due date (kept in the change history).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND.

## Payroll — Stage 5, approval and finalising (2026-11-27)

A draft run is sent for approval as a request about its whole company (kind `PAY_RUN`, feature `PAYROLL`) through the one
approval service; deciding and withdrawing are `approvals.decide` / `approvals.cancel`. Approved = `FINALISED` (never
changes); rejected, withdrawn or expired = `DRAFT` again.

### `payroll.send`
- **HTTP:** `POST /api/rpc/payroll/send` · **Code:** `backend/src/modules/payroll/`
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the run's company.
- **Scope:** run found with whole-company Payroll scope (outside = NOT_FOUND); whole-company View only = FORBIDDEN. Its
  approvers are worked out by the approval service: holders of the pay-run chain's roles with one data-access row covering
  the whole company - never the sender.
- **Input:** `{ runId: positive int }`; strict.
- **Returns:** the run (as `payroll.get`).
- **Does:** in one transaction, while the run is DRAFT: refuses while its inputs are not closed (`payroll.inputs.close` -
  the user, 2026-12-09); works its pay out once more (as `payroll.calculation.compute`, from
  locked attendance for regular runs); refuses an off-cycle run with no worked-out earnings, and counts only the recipients in its approval summary. It also refuses while anyone is held or to work out again, or any warning is not acknowledged (the
  user, 2026-11-27); raises the approval request (summary "Pay run <month> · <company> · N people" - no amounts) and marks
  the run IN_APPROVAL - only if it is still a draft (a double click sends once). With no pay-run chain for the company it
  is refused (no fallback approver). E-mails go to the first approvers after the transaction. Stage 7 (2026-11-29): a
  settlement is refused until its clearance is recorded and while its leaving date changed; it goes along the same pay-run
  chain (catalogue L16) with the summary "Final settlement · <name> (<code>) · <company> · <month>".
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT not a draft, attendance not locked, people held,
  warnings open, no off-cycle earnings, no pay-run chain, sent a moment ago, a settlement not cleared or its leaving date changed.
- **Guest-house deductions:** Recalculation picks up eligible released charges before sending a regular run. The source lock serializes releases and reservations during calculation and send.
- **Classification snapshots:** recalculation captures the line classifications, including taxable and HRA markers. Unverified kinds remain a CONFLICT; unverified earlier taxable earnings can hold automatic withholding. Final approval refuses pending runs missing a taxable snapshot for nonzero earnings. Withdraw and recalculate before sending again.
- **2026-12-02:** For a settlement with a lifecycle case, rechecks HR finalisation under the subject lock, links the case and copies authoritative clearance/notice into the existing settlement before calculation/approval. This does not mark payment collected or paid; mismatched case/date is refused.

### `payroll.checks.list`
- **HTTP:** `POST /api/rpc/payroll/checks/list` · **Code:** `backend/src/modules/payroll/checks/`
- **Access:** Payroll: View.
- **Scope:** run found with whole-company Payroll scope; the warnings carry no amounts (Payroll alone may read them).
- **Input:** `{ runId: positive int }`; strict.
- **Returns:** `{ items: [{ personId, employeeCode, name, warning: NET_ZERO | NO_BANK_ACCOUNT | BANK_INCOMPLETE | BIG_CHANGE |
  LEAVING | ABSENT_THROUGHOUT | DUPLICATE_INPUT | LARGE_INPUT | NO_PAN | NO_UAN | NO_AADHAAR | NO_ESIC_NUMBER |
  NO_PF_UNDER_CEILING | NO_TAX_OPENING | EPS_AGE_SOON | ALLOWANCES_ABOVE_LIMIT | CANTEEN_PENDING | MOVE_PF_PENDING (2026-12-13: moved into probation by an approved training review on or before the period's end, the move's PF details not recorded - no PF deducted until `probationReviews.recordPf`), own, acknowledgement: { comment, by, at } | null }], total, open,
  frozen, canAcknowledge }` - `own`: the warning is about the viewer's own pay, which a colleague must acknowledge (the
  page does not offer it for picking).
- **Does:** a draft: every warning about its people worked out now from the run and their records (presence of PAN,
  Aadhaar, a salary account's IFSC / holder - never a number; last month's run of the company for BIG_CHANGE; the payroll
  settings' tolerances; ALLOWANCES_ABOVE_LIMIT - B1, 2026-12-10 - when the month's worked-out lines, arrears and employer
  PF with them, have more pay outside wages than the dated WAGES_MIN_SHARE allows, by today's wage classification of the
  components, as the draft was worked out with; no share entered: no warning) with its acknowledgement; once sent
  (`frozen`): the acknowledgements made before it was sent.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.
- **Classification snapshots:** draft checks use saved result kinds/roles; CONFLICT when current or previous-net comparison lines are unverified. Frozen acknowledgement reads remain available.

### `payroll.checks.acknowledge`
- **HTTP:** `POST /api/rpc/payroll/checks/acknowledge` · **Code:** `backend/src/modules/payroll/checks/`
- **Access:** Payroll WRITE on the active role, plus `assertWholeSlice` for the run's company.
- **Scope:** run found with whole-company Payroll scope; each person must belong to the run; never one's own pay
  (FORBIDDEN).
- **Input:** `{ runId, items: 1-5000 of { personId, warning }, comment: string 3-500 }`; strict.
- **Returns:** `{ acknowledged }`.
- **Does:** while the run is DRAFT, acknowledges these warnings with one comment (one acknowledged before takes the new
  comment); each must apply now (otherwise BAD_REQUEST). Recorded in the change history; a person's acknowledgements are
  removed when their inputs change or a refresh drops them.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT not a draft.

## Payroll stage 6 — salary register and payslips (2026-11-27)

Approved by the user 2026-11-27: payslip templates on Letter templates (kind `PAYSLIP`); released on a FINALISED run with a
template; made and stored by the background job `payroll.makePayslips` (every minute) as
`employees/<code>/PAYSLIP-<yyyy-mm>/...`, each employee e-mailed a link to self-service (never the PDF: it shows the full
bank account number and PAN, the user's choice); made payslips never change and move with the employee's files on a
company transfer. The register can be downloaded before the run is final, marked DRAFT.
- **Classification snapshots:** CONFLICT if current warnings or their previous-net comparison depend on unverified lines.

### `payroll.register.export`
- **Sales classification update:** Sales reporting (2026-11-30): optional `salesGroup: SALES | NON_SALES | NONE` (strict schema). Reads the run’s saved group, never today’s employee record; adds Sales classification column and filter note. Both sheets and totals use only the selected people; filename includes the chosen group. All existing Payroll + Salary gates remain. Older null snapshots are Not classified, never automatically Non-sales.
- **HTTP:** `POST /api/rpc/payroll/register/export` · **Code:** `backend/src/modules/payroll/register/`
- **Access:** Payroll: View, plus Salary View covering the whole company (checked in the service).
- **Scope:** run found with whole-company Payroll scope (outside = NOT_FOUND); the amounts need Salary View covering the
  whole company (FORBIDDEN otherwise - a register without its amounts is not given).
- **Input:** `{ runId: positive int, salesGroup?: SALES | NON_SALES | NONE }`; strict.
- **Returns:** an Excel file `salary-register-<company>-<yyyy-mm>[-DRAFT].xlsx`: sheet "Register" (one row per person in
  code order: code, name, department, plant, cost centre, cost centre company, OUMIS, work location, days paid / unpaid, each earning, earned gross,
  each deduction, total deductions, net pay, each employer contribution, employer total, pay status - the arrears of earlier
  months, stage 7, in a "<component> - arrears" column of their own, the months added up), sheet "Totals" (each component:
  kind, people, amount) and the review notes. A run not FINALISED: sheets "DRAFT Register" / "DRAFT Totals",
  the title starts "DRAFT - not final" and the notes give when the pay was worked out.
- **Does:** a held person's earnings are shown, their deductions and net are not (as on the run page).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST the pay is not worked out yet.
- **Classification snapshots:** earning/deduction/employer classifications read saved kinds; CONFLICT for unverified lines, never a register inferred from current component kinds.

### `payroll.payslips.preview`
- **HTTP:** `POST /api/rpc/payroll/payslips/preview` · **Code:** `backend/src/modules/payroll/payslips/`
- **Access:** Payroll: View, plus Salary View covering the whole company (checked in the service).
- **Scope:** run found with whole-company Payroll scope (NOT_FOUND outside); Salary View covering the whole company
  (FORBIDDEN otherwise); the person must be in the run with pay worked out.
- **Input:** `{ runId, personId (their id in the run), templateId }`, positive ints; strict.
- **Employer identity:** company name/logo/address come from the legal payroll-run company; a cost centre or OUMIS in another company never replaces the payslip employer.
- **Returns:** a PDF file `Payslip <Mon yyyy> <code> (preview).pdf` - nothing is stored.
- **Does:** the payslip as it would be made with this active payslip template, from the run's own copy and lines, the
  days, the employee's records (designation on the period's last day, salary account and PAN in full, UAN, PF / ESIC
  numbers) and their paid leave in the pay period (`leaveBalancesService.periodLeaveOf`). Released canteen and guest-house charges are ordinary saved deduction lines using the configured component name and the final employee-payable amount.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST not an active payslip template, not exactly one Earnings and deductions block, or missing Net pay field; CONFLICT the run is not
  final.

### `payroll.plantReport.get`
- **HTTP:** `POST /api/rpc/payroll/plantReport/get` · **Code:** `backend/src/modules/payroll/plant-report/`
- **Access:** `source: 'PAYROLL'` requires Payroll: View + whole-company Salary: View; `source: 'ACTIVE'` requires Employees: View + Salary: View.
- **Scope:** for `PAYROLL`, regular computed runs within `wholeCompanyScopeOf(viewer, 'PAYROLL', 'READ')` where `seesSalaries` covers the company (runs missing `SALARY: READ` are excluded and listed in `excludedSalaryCompanies`, or `FORBIDDEN` if an explicit `runId` / all companies lack salary access); for `ACTIVE`, working employees strictly intersecting `scopeOf(viewer, 'EMPLOYEES', 'READ')` AND `scopeOf(viewer, 'SALARY', 'READ')` on legal placement.
- **Input:** `{ source?: 'PAYROLL' | 'ACTIVE', basis?: 'MIS' | 'LEGAL', payMonth?, runId?, companyId?, salesGroup? }` (strict).
- **Returns:** `{ source, basis, selectedMonth, hasDraftRuns, uncomputedRunsCount, excludedSalaryCompanies, availableMonths, companies, runs, plants: [{ plantId, plantCode, plantName, companyId, companyCode, companyName, headcount, primaryCount, secondaryCount, paidDays, earnedGross, deductions, netPay, employerContributions, totalCost, monthlyGross, annualCtc, currency, mixedCurrency, billingMix }], matrix: [{ workingPlantId, workingPlantCode, workingPlantName, workingCompanyId, workingCompanyCode, legalCompanyId, legalCompanyCode, legalCompanyName, isCrossCompany, headcount, ... }], totals }`.
- **What it does:** aggregates headcount and total salary per plant (grouped by working MIS/OUMIS plant or legal billing plant) along with a Working Plant × Legal Billing Company breakdown.
- **Errors:** `400`, `401`, `403 FORBIDDEN` without required Salary/Payroll/Employees access, `404` unknown/out-of-scope runId, `409 CONFLICT` unverified classifications.

### `payroll.plantReport.export`
- **HTTP:** `POST /api/rpc/payroll/plantReport/export` · **Code:** `backend/src/modules/payroll/plant-report/`
- **Access:** same as `payroll.plantReport.get`.
- **Scope:** identical authorization and row aggregation rules as `payroll.plantReport.get`.
- **Input:** same strict schema as `payroll.plantReport.get`.
- **Returns:** Excel workbook `plant-headcount-salary-<source>-<basis>-<period>[-DRAFT].xlsx` with `By Working Plant (MIS)` / `By Billing Plant (Legal)` summary, `Plant x Billing Matrix`, and `Review notes`.
- **Errors:** same as `payroll.plantReport.get`.

---

### `payroll.variablePay.get`
- **HTTP:** `POST /api/rpc/payroll/variablePay/get` · **Code:** `backend/src/modules/payroll/variable-pay/`
- **Access:** SALARY source: Employees View + Salary View. PAYROLL source: whole-company Payroll View + whole-company Salary View.
- **Scope:** SALARY source — `scopeOf(viewer, 'EMPLOYEES', 'READ')` and `scopeOf(viewer, 'SALARY', 'READ')` both applied as AND conditions on the employee's legal placement; PAYROLL source — both whole-company Payroll View and whole-company Salary View must cover the same run company. Company choices use the same source-specific intersection.
- **Input:**
  - `source`: `'SALARY' | 'PAYROLL'` — default `'SALARY'`
  - `kind`: `'ALL' | 'PERFORMANCE_PAY' | 'BONUS' | 'ALLOWANCES'` — default `'ALL'` (SALARY source only; `PERFORMANCE_PAY` matches both `performancePayAnnual > 0` and monthly `PERF_BONUS`/`INCENTIVE` lines, with code or component-name fallback)
  - `statusFilter`: `'ALL_EVER' | 'ACTIVE_CURRENT'` — default `'ALL_EVER'` (SALARY source only)
  - `companyId`: integer optional — filter to one company
  - `search`: string optional — matches employee code or name (and component/note in PAYROLL mode)
  - `page`: integer ≥ 1 — default 1
  - `pageSize`: integer 1–100 — default 25
- **Returns:** `{ source, total, page, pageSize, companies, kpi (SALARY only), totalAmount (PAYROLL only), items }`. SALARY items: `{ employeeCode, name, status, company, plant, department, designation, salary: { annualCtc, performancePayAnnual, perfBonusMonthly, bonusMonthly, allowancesMonthly, effectiveFrom, currency, reason, variableLines } }`. PAYROLL items: `{ id, employeeCode, employeeName, plant, department, componentCode, componentName, amount, note, payMonth, runId, runStatus, company }`.
- **What it does:** Returns who ever received performance pay, incentives/performance bonus, fixed bonus or other variable allowances. For All (past & current), SALARY shows each employee’s latest matching revision effective by today. For Active / on notice, current salary, the revision in force today must match the selected kind. Future revisions are excluded. PAYROLL source reads entered-monthly EARNING inputs from approved/draft pay runs and totals the matching amount. SALARY KPI tiles include ever-recipients, active with perf pay/incentives, active with fixed bonus, and active totals per currency (`performancePayAnnual`, `perfBonusMonthly`, `bonusMonthly`, `allowancesMonthly`).
- **Errors:** `FORBIDDEN` if the required access area is not held. `UNAUTHORIZED` if not signed in.

### `payroll.variablePay.export`
- **HTTP:** `POST /api/rpc/payroll/variablePay/export` · **Code:** `backend/src/modules/payroll/variable-pay/`
- **Access:** Same as `payroll.variablePay.get`.
- **Scope:** Same as `payroll.variablePay.get`. When exporting `SALARY`, also includes entered-monthly payroll inputs if the caller holds whole-company `PAYROLL: READ` + whole-company `SALARY: READ`.
- **Input:** Same as `payroll.variablePay.get`. Page and page size are ignored. An export includes every matching row if there are at most 10,000.
- **Returns:** Excel file download (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`). SALARY: `"Variable pay summary"` (with placement, Fixed & Total CTC, Perf. pay/bonus, Fixed bonus, and itemized monthly allowance columns), `"Incentives & perf. bonuses"` (all qualifying historical & current revisions — or `"Qualifying revisions"` when filtered to Bonus/Allowances), plus `"Monthly payroll inputs"` when matching entered-monthly pay-run inputs exist in scope. PAYROLL: `"Monthly incentive inputs"` (with pay month, run status, placement, component, amount and note). Both include `"Review notes"`.
- **What it does:** Exports complete matching workbooks with native date columns and full component columns.
- **Errors:** Same as `payroll.variablePay.get`. Also returns `BAD_REQUEST` when more than 10,000 rows match any exported sheet.

### `payroll.readiness.get`
- **HTTP:** `POST /api/rpc/payroll/readiness/get` · **Code:** `backend/src/modules/payroll/readiness/`
- **Access:** Payroll: View (`accessProcedure('PAYROLL', 'READ')`).
- **Scope:** Configuration checklist covers group statutory settings plus active India-payroll companies visible under whole-company `PAYROLL: READ` (`levelOver`). Employee follow-up rows query active/on-notice staff within `scopeOf(viewer, 'EMPLOYEES', 'READ')` intersected with visible companies (`listReadinessFacts`), and evaluate `NO_SALARY`, KYC/bank (`NO_PAN`, `NO_AADHAAR`, `NO_UAN`, `NO_BANK`), and `NO_DOB` strictly when `seesPart` grants `SALARY`, `EMPLOYEE_IDS_BANK`, or `EMPLOYEE_PERSONAL_DETAILS` View on each row (returning `null` gap counts when unpermitted).
- **Input (optional):** `{ payMonth?: Date (1st of month UTC, default current month), companyId?, gap?: 'NO_SALARY' | 'NO_WORK_LOCATION' | 'NO_PAN' | 'NO_AADHAAR' | 'NO_BANK' | 'NO_UAN' | 'NO_DOB', search? (max 100), page (default 1), pageSize (1-200, default 50) }`; strict.
- **Returns:** `{ payMonth, period, taxYearFrom, companies, checklist: [{ key, category, title, standing: 'READY' | 'PARTIAL' | 'MISSING', detail, missingItems, setupPath }], canAuditEmployees, totalChecked, employeesWithGaps, counts, items, total, page, pageSize }`.
- **Does:** Audits statutory rates, PT/LWF coverage per active Indian State, income-tax slabs/claim heads/window, deposit due dates, payroll tolerances, salary component roles, pay-run approval chains, attendance lock/holidays, loan types, and missing active employee prerequisites before running payroll.
- **Errors:** `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND` (unknown/out-of-scope `companyId`).

### `payroll.readiness.export`
- **HTTP:** `POST /api/rpc/payroll/readiness/export` · **Code:** `backend/src/modules/payroll/readiness/`
- **Access:** Same as `payroll.readiness.get`.
- **Scope:** Identical configuration and scoped field-level employee masking as `payroll.readiness.get`.
- **Input:** Same as `payroll.readiness.get` without paging (up to 20,000 follow-up rows).
- **Returns:** Excel workbook `payroll-readiness-YYYY-MM-DD.xlsx` with `Setup checklist`, `Employee follow-up`, and `Review notes` (no salary or ID numbers included).
- **Errors:** `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST` (> 20,000 rows).

## Payroll stage 6 slice 2 — salary payments (2026-11-28)

Approved by the user 2026-11-28: the "Payroll payments" area (apart from preparing the payroll); batches of one company
(bank transfer, cheques, cash) of people of its approved (FINALISED) runs - made up (OPEN), sent, each payment paid with the
day and the bank's reference or returned with its reason, closed once nothing waits; holds; the owed list worked out from
these rows. Each person's net pay as the run worked it out; at most one payment of a person in a batch or paid at a time
(a partial unique index); the salary account copied onto the payment (number encrypted). Nobody acts on their own payment
(adding, taking out, holding, releasing, marking it paid or returned on its own); a batch-wide step (sent, paid, given up)
covers everyone in it. Every API: the batch / run / person is found through its company with whole-company Payroll payments
scope (`wholeCompanyScopeOf`) - outside it NOT_FOUND or an empty list; changes need Edit over that whole company.

### `payroll.payments.owed`
- **HTTP:** `POST /api/rpc/payroll/payments/owed` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: View.
- **Scope:** runs and approved exit records of the companies the viewer covers in full (`wholeCompanyScopeOf`). Another
  company or a plant-level row sees no records. Pending deadlines disclose only the employee, company, exit date,
  deadline and settlement progress.
- **Input:** `{ companyId?, runId?, state?: TO_PAY | NO_ACCOUNT | HELD | IN_BATCH | RETURNED, search? (code / name,
  max 100), page (default 1), pendingPage? (default 1), pageSize (1-200, default 50) }`; strict. The state filter
  applies to the approved payment list.
- **Returns:** `{ items: [{ personId, employeeCode, name, run { id, payMonth, kind }, company { id, code, name },
  amount, state, batchId, returned { reason, at } | null, hold { reason, at, by } | null, account { bankName, last4 } |
  null, leavingDate | null, dueOn | null, daysOverdue | null, own }], total, counts: { <state>: { count, amount } },
  owed { count, amount }, paymentDueDays, companies: [{ id, code, name, canPay }], runs: [{ id, payMonth, kind, company }],
  unverifiedRuns: [{ id, payMonth, kind, company, people }],
  pendingSettlements: { items: [{ employeeCode, name, company, leavingDate, dueOn | null, daysOverdue | null,
  status: NOT_PREPARED | CLEARANCE_PENDING | APPROVAL_PENDING }], total } }`. Run type is REGULAR or SETTLEMENT.
- **Does:** lists approved unpaid positive net pay using saved run classifications. Unpaid members with unknown
  classifications are excluded from totals and selection. The response identifies their scoped runs and affected
  member counts without supplying amounts, and includes those runs in the month picker. Existing payment batches
  remain available. Regular due dates use the pay-period
  end plus the configured days. Final wages, including last salary in an already-approved regular run, use the
  second working day after exit on the employee's attendance calendar even after employment ends. A missing exit date or unavailable calendar yields an
  unknown deadline. Approved exits in India payroll and draft or in-approval settlements appear in the separate
  deadline list until payroll approval. Those rows carry no amounts and do not enter batch selection or owed totals.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `payroll.payments.batches`
- **HTTP:** `POST /api/rpc/payroll/payments/batches` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: View.
- **Scope:** batches of the companies covered in full (else an empty list).
- **Input:** `{ companyId?, status?: OPEN | SENT | CLOSED, page, pageSize }`; strict.
- **Returns:** `{ items: [{ id, method, status, note, sentAt, closedAt, createdAt, createdBy, company, payments (not
  taken out), amount, paid { count, amount }, inBatch { count, amount }, returned { count, amount } }], total, companies }`,
  newest first.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `payroll.payments.batch`
- **HTTP:** `POST /api/rpc/payroll/payments/batch` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: View.
- **Scope:** the batch's company covered in full (else NOT_FOUND).
- **Input:** `{ id }`; strict.
- **Returns:** `{ id, method, status, note, company, createdAt, createdBy, sentAt, sentBy, closedAt, closedBy, canChange,
  totals { payments, amount, paid, paidCount, inBatchCount, returnedCount }, payments: [{ id, personId, employeeCode, name,
  run { id, payMonth }, amount, status, account { bankName, last4, ifsc } | null, chequeNumber, paidOn, bankReference,
  paidAt, paidBy, returnReason, returnedAt, returnedBy, removedAt, removedBy, own }] }` - never the full account number.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND.

### `payroll.payments.createBatch`
- **HTTP:** `POST /api/rpc/payroll/payments/createBatch` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** Edit over the batch's whole company (not seen: NOT_FOUND; View only: FORBIDDEN); every person must be of an
  approved run of that company.
- **Input:** `{ companyId, method: BANK | CHEQUE | CASH, personIds: 1-5000 (ids in their runs), note? (max 500) }`; strict.
- **Returns:** `{ id }` - the new batch (OPEN).
- **Does:** checks everyone first, then saves the batch and one payment each (amount = net pay; a bank transfer copies the
  salary account). Refused for anyone of another company or a run not approved, held, already in a batch or paid, with
  nothing to pay, or (bank) without a salary account - CONFLICT listing who and why.
- **Errors:** UNAUTHORIZED; FORBIDDEN one's own pay or View only; NOT_FOUND; CONFLICT.
- **Classification snapshots:** checks every picked person belongs to the requested company before reading classification state/net. New payment amounts use saved kinds; CONFLICT for unverified lines. Existing payment snapshots remain readable.

### `payroll.payments.removePayment`
- **HTTP:** `POST /api/rpc/payroll/payments/removePayment` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** as `createBatch`, by the payment's batch; never one's own payment.
- **Input:** `{ paymentId }`; strict.
- **Returns:** `{ removed: true }`.
- **Does:** locks the authorized batch before checking its current status. In an OPEN batch the payment becomes
  REMOVED (kept), and the person is available to pay again.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT the batch is sent, or it changed meanwhile.

### `payroll.payments.sendBatch`
- **HTTP:** `POST /api/rpc/payroll/payments/sendBatch` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** as `createBatch`, by the batch.
- **Input:** `{ id }`; strict.
- **Returns:** `{ sent: true }`.
- **Does:** locks the authorized batch before checking OPEN status and that a payment is still waiting.
  Marks it SENT and records who and when. From then on its payments are paid or returned.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST nobody in it; CONFLICT the batch is no longer open.

### `payroll.payments.markPaid`
- **HTTP:** `POST /api/rpc/payroll/payments/markPaid` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** as `createBatch`, by the batch; the payments listed must not include one's own (a batch-wide "every one still
  waiting" covers everyone in it).
- **Input:** `{ batchId, paidOn: date (not in the future), reference? (max 100), paymentIds? (1-5000), chequeNumber? (max
  30) }`; strict - a cheque batch: exactly one payment with its cheque number; otherwise no cheque number.
- **Returns:** `{ paid }` - how many.
- **Does:** a SENT batch: the payments listed (or every one still IN_BATCH) become PAID with the day, the reference and who
  recorded it; the batch closes when nothing in it waits.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT not sent / closed, or a payment no longer waiting.

### `payroll.payments.markReturned`
- **HTTP:** `POST /api/rpc/payroll/payments/markReturned` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** as `createBatch`, by the payment's batch; never one's own payment.
- **Input:** `{ paymentId, reason: 3-300 }`; strict.
- **Returns:** `{ returned: true }`.
- **Does:** a payment waiting in a SENT batch, or PAID (the bank took it back), becomes RETURNED with the bank's reason -
  the person is owed it again and can be put in a later batch; the batch closes when nothing in it waits.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT not sent or paid (take it out instead), or changed meanwhile.

### `payroll.payments.cancelBatch`
- **HTTP:** `POST /api/rpc/payroll/payments/cancelBatch` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** as `createBatch`, by the batch.
- **Input:** `{ id }`; strict.
- **Returns:** `{ cancelled: true }`.
- **Does:** uses the same batch lock as sending and removal. In an OPEN batch every payment in it becomes REMOVED
  and the batch CLOSED in one transaction.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT already sent.

### `payroll.payments.paymentList`
- **HTTP:** `POST /api/rpc/payroll/payments/paymentList` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit (it holds full account numbers).
- **Scope:** as `createBatch`, by the batch.
- **Input:** `{ id }`; strict.
- **Returns:** an Excel file `payment-list-<company>-batch-<id>.xlsx`: employee code, name, bank, account number IN FULL
  (decrypted from the payment's copy), IFSC, amount, narration ("Salary <Mon yyyy>") of the payments still waiting, and the
  review notes - a plain list made by RashmiOne, not the bank's upload format (the user approved it until finance gives one).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST not a bank batch, or nothing waits.

### `payroll.payments.hold`
- **HTTP:** `POST /api/rpc/payroll/payments/hold` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** the person's run company covered in full (else NOT_FOUND), Edit over it (FORBIDDEN); never one's own pay.
- **Input:** `{ personId, reason: 3-300 }`; strict.
- **Returns:** `{ held: true }`.
- **Does:** an approved run's person with no payment in a batch or paid: an open hold (left out of batches), recorded in
  the change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT not approved, in a batch / paid, or already held.

### `payroll.payments.releaseHold`
- **HTTP:** `POST /api/rpc/payroll/payments/releaseHold` · **Code:** `backend/src/modules/payroll/payments/`
- **Access:** Payroll payments: Edit.
- **Scope:** as `hold`.
- **Input:** `{ personId, note? (max 300) }`; strict.
- **Returns:** `{ released: true }`.
- **Does:** closes the open hold (who, when, note); the person is to pay again.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT not held.

## Payroll stage 6 slice 3 — statutory deposits (2026-11-28)

Approved by the user 2026-11-28: the "Statutory deposits" area (apart from preparing and paying the payroll); what each
approved (FINALISED) run must deposit to PF (EPF, EPS, EDLI), ESIC, professional tax and LWF - per company, scheme and pay
month, professional tax and LWF per State - is worked out from the runs' lines each time, never stored, by the statutory
role and State each line SAVED when its pay was worked out (classification snapshots - never today's component or work
location); an approved run with lines from before the snapshots is left out until it is reconciled (the list names it in
`unverifiedMonths`; its month's APIs answer CONFLICT). HR records each return / challan (`StatutoryDeposit`: filed, then
paid) with the contributions it carries (compared with the runs to the paisa) and the other charges on it (admin charges,
interest, damages - the company's cost, typed from the challan); for PF and ESIC the people whose deduction could not go
into the return are marked left out (`StatutoryDepositGap`, with why) until a later deposit takes them in. Due dates are
dated rows (`payroll.statutory.saveDueDate`); a daily job (`payroll.remindDeposits`, 09:00) e-mails the people with
Statutory deposits Edit over the whole company about the months whose challan is not paid in full - not deposited, filed but
not paid or short - from `depositReminderDays` before the due date (never a person's amount; people still left out once the
challans are paid are not e-mailed - the user, 2026-11-28). Every API: the month / deposit / person is found through its
company with whole-company Statutory deposits scope (`wholeCompanyScopeOf`) - outside it NOT_FOUND or an empty list; changes
need Edit over that whole company; company totals with the area alone, each person's amounts only with Salary View over the
whole company as well (the user's choice); nobody marks their own PF or ESIC.
**Income tax (stage 7, the tax year part 3, built 2026-12-07 - the user approved the schemes `INCOME_TAX` /
`INCOME_TAX_FEES`, `StatutoryDeposit.bankCode`, `StatutoryDueDate.specialMonth / specialDay`):** two more lines a month -
the employees' salary TDS and the consultants' TDS on fees (another challan, another quarterly statement), split by the
employment type the run copied for each person. A TDS challan is recorded only once paid - bank code, serial number
(`reference`), deposit day - and the same three never twice; nobody is "left out" of it; employees see their own month
once the payslips are released. Since 2026-12-09 the salary line uses completed `PayrollPayment.paidOn` dates of
approved runs. The salary reporting month determines the due date, new challan allocation, reminders and quarter.
Returned and incomplete payments are excluded. Consultant fees use payroll months pending book-credit information.
Existing salary challans keep their recorded month, including any with no matching payments.

Where a scheme's month stands (`state`): `DEPOSITED` (deposited = due), `PEOPLE_LEFT_OUT` (deposited = due less the people
left out, not taken in yet), `FILED_NOT_PAID` (a return / challan filed and not paid, less than due deposited),
`SHORT` (less than due deposited, nothing filed waiting), `MORE_THAN_DUE` (to check), `NOT_DEPOSITED`.
`daysOverdue`: today past the due date while anything is owed; `daysLate`: the last payment after the due date.

### `payroll.deposits.list`
- **HTTP:** `POST /api/rpc/payroll/deposits/list` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: View.
- **Scope:** the approved runs and deposits of the companies the viewer covers in full (`wholeCompanyScopeOf`); another
  company or a plant-level row: nothing.
- **Input:** `{ companyId?, show: 'OPEN' (default - anything not fully deposited) | 'ALL', page (default 1), pageSize (1-200,
  default 50) }`; strict.
- **Returns:** `{ items: [{ company { id, code, name }, payMonth, scheme, stateCode, payslipsReleased, people, due, deposited,
  filedUnpaid, otherCharges, lastPaidOn, leftOut { count, amount }, takenIn, dueOn, state, expected, difference, daysOverdue,
  daysLate }], total, counts { open, overdue, dueSoon, filedNotPaid, peopleLeftOut, noDueDate }, reminderDays,
  unverifiedMonths: [{ company, payMonth }] (approved before the classification snapshots - not added up), companies: [{
  id, code, name, canRecord }] }` - company totals only. OPEN: the most overdue first, then by due date; ALL: newest month first.
  Stage 7 (2026-11-29): a month's line adds up all its approved runs - the regular run and any final settlements;
  `payslipsReleased` once every one of them has its payslips released. `scheme`: also `INCOME_TAX` (salary TDS) and
  `INCOME_TAX_FEES` (the consultants' TDS) since 2026-12-07. For salary only, `payMonth` is the month of payment.
  Salary challans with no matching completed payment stay visible for reconciliation.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.
- **2026-12-12:** each line's `leftOut` also has `numberReceived` (left out "No UAN" / "No ESIC number" whose number has
  been recorded since - ready to deposit with a later challan) and `counts.numberReceived` (open lines).

### `payroll.deposits.month`
- **HTTP:** `POST /api/rpc/payroll/deposits/month` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: View.
- **Scope:** the company covered in full and its approved run, completed salary payment with TDS, or recorded salary
  challan in the requested reporting month (else NOT_FOUND).
- **Input:** `{ companyId, payMonth: the first day of the month }`; strict. For salary TDS this is the payment month,
  and `runs` still lists the approved payroll runs of the requested payroll month.
- **Returns:** `{ company, payMonth, runs: [{ id, payslipsReleased }], lines: [{ ...as a list item, roles: { <statutory role>:
  { amount, base, people } }, noNumber (PF / ESIC: people with no UAN / ESIC number not marked left out), deposits: [{ id,
  scheme, stateCode, payMonth, reference, bankCode (an income-tax challan's bank code, else null), filedOn, contributions,
  otherCharges, paidOn, paymentReference, paidAt, note, createdAt, updatedAt, takesIn, recordedBy, paidBy }] }], canRecord,
  seesAmounts }` - totals per statutory role (company
  figures); `seesAmounts`: Salary View over the whole company too.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT an approved run of the month from before the classification snapshots.
- **2026-12-12:** each PF / ESIC line's `leftOut` also has `numberReceived` (as `payroll.deposits.list`).

### `payroll.deposits.people`
- **HTTP:** `POST /api/rpc/payroll/deposits/people` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: View.
- **Scope:** whole-company Statutory deposits scope and an approved run of the requested payroll month. Each person's
  amounts also need whole-company Salary View.
- **Input:** `{ companyId, payMonth, scheme: 'PF' | 'ESIC', show: 'ALL' (default) | 'LEFT_OUT' | 'NO_NUMBER', search? (code,
  name or number, max 100), page, pageSize }`; strict.
- **Returns:** `{ items: [{ personId, employeeCode, name, number (UAN / ESIC number) | null, own, gap { id, reason, note, at,
  by, takenIn { depositId, reference, paidOn, at, by } | null } | null, amounts { wages, employee, employer } | null }], total,
  counts { all, leftOut, takenIn, noNumber }, canMark, seesAmounts }`.
- **Does:** everyone of the month's approved runs with an amount of the scheme, by employee code.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT an approved run of the month from before the classification snapshots.
- **2026-12-12:** `show` also `NUMBER_RECEIVED`; each `gap` also `numberReceived` (left out for want of the number, which
  has come since) and `counts.numberReceived`.

### `payroll.deposits.figures`
- **HTTP:** `POST /api/rpc/payroll/deposits/figures` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: View, and Salary View over the whole company (checked in the service).
- **Scope:** whole-company Statutory deposits scope and an approved run of the requested payroll month. Without Salary
  View over the whole company FORBIDDEN.
- **Input:** `{ companyId, payMonth }`; strict.
- **Returns:** an Excel file `statutory-figures-<company>-<yyyy-mm>.xlsx`: sheets PF (code, name, UAN, PF / EPS / EDLI wages,
  employee share, EPS, employer EPF, EDLI, unpaid days, left out), ESIC (code, name, ESIC number, paid days, ESI wages,
  shares, left out), Professional tax (State, gross, tax), LWF (State, shares) - only the schemes with people - and Totals.
- **Does:** our own plain layout for preparing and checking the returns - not the ECR / ESIC upload file (that waits for a
  sample from finance).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT an approved run of the month from before the classification snapshots.

### `payroll.deposits.taxQuarter`
- **HTTP:** `POST /api/rpc/payroll/deposits/taxQuarter` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: View, and Salary View over the whole company (checked in the service).
- **Scope:** whole-company Statutory deposits scope for the requested legal company (else NOT_FOUND) and whole-company
  Salary View (else FORBIDDEN). Salary rows come from that company's approved runs with completed payments in the
  quarter, including runs of earlier payroll months. Consultant rows come from its approved payroll months. PAN is
  read only for rows in the selected company and report after both checks.
- **Input:** `{ companyId, taxYearFrom: 1 April, quarter: 1-4 (April–June, July–September, October–December, January–March),
  scheme: 'INCOME_TAX' | 'INCOME_TAX_FEES' }`; strict.
- **Returns:** Excel `tds-quarter-<company>-<tax year>-Q<n>-<salary|fees>.xlsx` with People (original payroll month,
  salary payment date for salary, code, name, full PAN, earnings, taxable pay, tax deducted, the month's challans),
  Challans, Months and Deductor. Salary totals and challans use payment months.
- **Does:** uses `paidOn` for completed salary payments, excludes unpaid and returned rows, and retains challans in
  their recorded month for reconciliation. Consultants' figures use payroll months. Taxable pay uses saved classifications
  and the saved taxable loan benefit. Unverified legacy taxable amounts are blank; recorded withholding still displays. The workbook is for preparation and checking, with every data sheet marked
  "(not official)".
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND (also an empty salary quarter with no completed payment or challan,
  or no approved payroll month for fees); CONFLICT if the selected data predates saved classifications.

### `payroll.deposits.record`
- **HTTP:** `POST /api/rpc/payroll/deposits/record` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: Edit.
- **Scope:** Edit over the company in full (not seen: NOT_FOUND; View only: FORBIDDEN), with a qualifying completed
  salary payment in the requested payment month for salary TDS, or an approved run of the payroll month for other schemes.
- **Input:** `{ companyId, payMonth, scheme, stateCode: 2 letters (professional tax, LWF) | null (PF, ESIC), reference: 1-100,
  filedOn: a day (not in the future), contributions: >= 0 (2 decimals), otherCharges: >= 0 (default 0) - together above 0,
  paid?: { paidOn (not in the future, not before filedOn), paymentReference: 1-100 }, challan?: { bankCode: 3-12 letters
  / digits, paidOn } (an income-tax challan - compulsory for `INCOME_TAX` / `INCOME_TAX_FEES`, instead of `paid`), note?
  (max 500), takeIn?: 1-1000 ids of people left out (PF / ESIC only) }`; strict.
- **Returns:** `{ id }`.
- **Does:** records a return / challan filed (paid at once when `paid` is given - who and when recorded). The month's run must
  have an amount of the scheme (in that State). For salary TDS, `payMonth` is the month of the completed salary payment
  with TDS. `takeIn`: a supplementary return takes in these people left out of the same
  company's month and scheme in the same step (so the month never shows more deposited than due in between) - each still
  left out, never the viewer. Recorded in the change history. An income-tax challan (2026-12-07) is recorded only once
  paid: `reference` is its serial number, `challan` its bank code and deposit day (the day it was "filed" too) - the same
  three are never recorded twice, on either income-tax line or in another company.
- **Errors:** UNAUTHORIZED, FORBIDDEN (also one's own mark in `takeIn`), NOT_FOUND (also a `takeIn` person not left out of
  this month's return); BAD_REQUEST no such amount in the run, nothing deposited, a day in the future, paid before filed,
  `takeIn` for professional tax / LWF, an income-tax challan without `challan` (or with `paid`), `challan` for another
  scheme; CONFLICT someone in `takeIn` already taken in, or the same challan recorded already.

### `payroll.deposits.update`
- **HTTP:** `POST /api/rpc/payroll/deposits/update` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: Edit.
- **Scope:** as `record`, by the deposit's company.
- **Input:** `{ id, reference, filedOn, contributions, otherCharges, note? (empty clears it), paid?: { paidOn, paymentReference }
  (only for one already paid), challan?: { bankCode, paidOn } (an income-tax challan - compulsory for one, never with
  `paid`) }`; strict.
- **Returns:** `{ id }`.
- **Does:** corrects a typing mistake; the change history keeps the old values.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST (paid details for one not paid - mark it paid instead; days;
  `challan` missing for an income-tax challan or given for another scheme); CONFLICT changed meanwhile, or the same
  income-tax challan recorded already.

### `payroll.deposits.markPaid`
- **HTTP:** `POST /api/rpc/payroll/deposits/markPaid` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: Edit.
- **Scope:** as `update`.
- **Input:** `{ id, paidOn: a day (not in the future, not before it was filed), paymentReference: 1-100 }`; strict.
- **Returns:** `{ id }`.
- **Does:** a filed return / challan paid - the day, the payment's reference, who recorded it when. (An income-tax
  challan is always recorded paid: CONFLICT.)
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT already paid.

### `payroll.deposits.remove`
- **HTTP:** `POST /api/rpc/payroll/deposits/remove` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: Edit.
- **Scope:** as `update`.
- **Input:** `{ id }`; strict.
- **Returns:** `{ removed: true }`.
- **Does:** removes one recorded by mistake (kept in the change history) - not while it took people left out in.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT it took people in.

### `payroll.deposits.leaveOut`
- **HTTP:** `POST /api/rpc/payroll/deposits/leaveOut` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: Edit.
- **Scope:** Edit over the company in full; every person must be of the month's approved run of that company; never one's own.
- **Input:** `{ companyId, payMonth, scheme: 'PF' | 'ESIC', personIds: 1-1000 (ids in their runs), reason: 'NO_UAN' |
  'NO_ESIC_NUMBER' | 'DETAILS_MISMATCH' | 'PREVIOUS_EMPLOYER' | 'OTHER', note? (max 300; 3+ with OTHER) }`; strict.
- **Returns:** `{ marked }`.
- **Does:** checks everyone first: each must have an amount of the scheme that month and no mark of it yet - CONFLICT listing
  who and why; then marks them left out (who, when).
- **Errors:** UNAUTHORIZED; FORBIDDEN one's own or View only; NOT_FOUND; CONFLICT; BAD_REQUEST.

### `payroll.deposits.takeIn`
- **HTTP:** `POST /api/rpc/payroll/deposits/takeIn` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: Edit.
- **Scope:** the marks' company covered in full (else NOT_FOUND), Edit over it; never one's own.
- **Input:** `{ gapIds: 1-1000, depositId: id | null }`; strict - all of one company, pay month and scheme.
- **Returns:** `{ changed }`.
- **Does:** with a deposit (of the same company, month and scheme): the people left out are taken in by it (who, when); with
  null: not taken in after all (left out again).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST (mixed months / schemes, another month's deposit); CONFLICT
  already taken in (or not, for null), or changed meanwhile.

### `payroll.deposits.removeGaps`
- **HTTP:** `POST /api/rpc/payroll/deposits/removeGaps` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** Statutory deposits: Edit.
- **Scope:** as `takeIn`.
- **Input:** `{ gapIds: 1-1000 }`; strict.
- **Returns:** `{ removed }`.
- **Does:** takes away marks made by mistake (kept in the change history) - only while not taken in.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT taken in, or changed meanwhile.

### `payroll.deposits.mine`
- **HTTP:** `POST /api/rpc/payroll/deposits/mine` · **Code:** `backend/src/modules/payroll/deposits/`
- **Access:** any logged-in employee (`authedProcedure`), both portals.
- **Scope:** one's own record - the logged-in employee's approved runs whose payslips are released; only the standing of
  their company's month reaches them, never anyone else's amount.
- **Input:** none.
- **Returns:** `[{ payMonth, company { code, name }, employeeCode, schemes: [{ scheme, stateCode, amount (their own
  deduction), deposited, depositedOn, leftOut (reason) | null, dueOn, periodMonth }] }]`, newest payroll month first.
  For salary, `periodMonth` comes from the employee's own completed payment date. It and `dueOn` are null while waiting
  for a completed payment.
- **Does:** "deposited" only when the month's deposit of the scheme is complete and they are not left out (or a later deposit
  took them in and is paid) - otherwise pending (Pay & career › Statutory deposits). Stage 7 (2026-11-29): the month's
  standing is worked out over every approved run of it (the regular run and any final settlements - a documented
  `// data access:` read of company totals), not only one's own run. Since 2026-12-07 (the user's choice) also one's
  income tax: `INCOME_TAX`, or `INCOME_TAX_FEES` for someone the run had as a consultant.
- **Errors:** UNAUTHORIZED.

## Payroll stage 7 — arrears (2026-11-28)

Approved by the user 2026-11-28 (stage 7 starts with arrears): when an approved month changes later - a salary revision with
an earlier date, attendance or leave corrected after the lock, a joining or leaving date corrected - "Work out pay"
(`payroll.calculation.compute`, and "Send for approval", which works the pay out again) pays the difference in the draft run
as arrear lines (`PayrollRunLine.arrearsOfRunId / arrearsWas / arrearsNow`), marked with their month; the approved month
never changes. Each approved regular or settlement run of the same company within the look-back (`PayrollSetting.arrearsMonths`, default 6) is
worked out twice with today's settings - from its own saved copy and from today's records - so only a changed salary, days
or dates raise arrears, never a settings edit. The arrear earnings other runs (approved or drafts) already have for a month
count as its own, and each side's deductions are worked out on its earnings - so nothing is paid twice and the statutory
amounts follow only the new difference in wages. PF, ESIC (the month's own coverage), professional tax and LWF follow by that
month's rules; income tax is never carried back - this month's TDS counts arrears as one-off income. An overpaid month, a
person no longer in the run, a month open again, a month approved before the line classifications, a person who cannot be
worked out again are listed (`PayrollArrearNote`), never paid or deducted. No time limit (the user, 2026-12-12): a salary
change older than the look-back, made since the last approved run was worked out, has every approved month from its start
worked out again for that person alone and paid; only months paid before the HRMS, or an older month that cannot be worked
out again now, are listed (OLDER). Arrear lines
count in the net pay, the payments, the deposits and the payslip ("Basic - arrears Oct 2026") like the month's own lines.

### `payroll.arrears.list`
- **HTTP:** `POST /api/rpc/payroll/arrears/list` · **Code:** `backend/src/modules/payroll/arrears/`
- **Access:** Payroll: View.
- **Scope:** the run found with whole-company Payroll scope (outside = NOT_FOUND); the amounts only with Salary View over
  the whole company as well (null otherwise) - who and why is shown to every Payroll viewer of the run.
- **Input:** `{ runId: positive int }`; strict.
- **Returns:** `{ people: [{ personId, employeeCode, name, net (earnings less the employee's deductions) | null, months: [{
  forRunId, payMonth, lines: [{ component { id, name }, kind, was | null, now | null, amount | null }] }] }], notes: [{
  employee { employeeCode, name } | null (the whole month), forMonth (for OLDER the older month that could not be worked out
  again now) | null (an OLDER change starting before the company's first approved run - a month paid before the HRMS), reason: OVERPAID | NOT_IN_THIS_RUN | MONTH_OPEN |
  MONTH_UNVERIFIED | NOT_WORKED_OUT | OLDER, forRunId (the earlier month's run) | null, amount | null }], arrearsMonths,
  seesAmounts, canRecover (Payroll Edit and Salary View over the whole company) }`. An OVERPAID amount is what is not
  already being recovered (2026-12-09); a month fully being recovered is not listed.
- **Does:** the run's Arrears tab: what the last "Work out pay" pays for earlier months and what it lists instead.
  Stage 7 (2026-11-29): an earlier settlement run is compared for its own leaver only and a regular month without the
  leavers settled in it; a settlement being worked out pays and lists its leaver's arrears only.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.

### `payroll.arrears.recover`
- **HTTP:** `POST /api/rpc/payroll/arrears/recover` · **Code:** `backend/src/modules/payroll/arrears/` (the loan:
  `modules/loans/`, `startRecovery`)
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the run's company and Salary View over it (the amount is a
  salary figure); for the employee's company too, `loans`' own rule (`mayBringOver`).
- **Scope:** the run in whole-company Payroll scope (outside = NOT_FOUND); the month must be listed as OVERPAID for the
  employee on this run (else NOT_FOUND); never one's own pay.
- **Input:** `{ runId, employeeCode, forRunId (the overpaid month's approved run), loanTypeId (a type without interest
  and without a taxable benefit), amount (at most what is listed; 2 decimals), instalment (whole rupees, at most the
  amount), firstRecoveryMonth (not in the past), reason: 2-500 }`; strict.
- **Returns:** `{ loanId }`.
- **Does:** the user, 2026-12-09: recovers an overpaid month as instalments - a loan (`EmployeeLoan.overpaidRunId`) of
  the no-interest type, nothing paid out, asked for through the approval service (kind OVERPAYMENT_RECOVERY, feature
  LOANS, its own chain on Approval rules - without one the "Admin" fallback, as every employee request). Approved, it runs
  at once (ACTIVE, the reference "Overpaid <month>") and payroll takes its instalments like any loan's (they give way to
  the half-of-wages rule); rejected or withdrawn, the month is listed again. One open recovery per person and month (a
  partial unique index). PF, ESIC and tax of the overpaid month are not corrected (the CA to confirm).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST more than listed, a type with interest or a taxable
  benefit, an instalment above the amount, a past month; CONFLICT a chain switched off, a second open recovery.

## Payroll stage 7 — the final settlement (2026-11-29)

Approved by the user 2026-11-29 (a simple settlement in payroll first; the exit module feeds the notice and clearance
later): a leaver's settlement is a pay run of its own (`PayrollRun.kind` SETTLEMENT, the leaver its only person,
`PayrollSettlement`). It pays the salary of the pay period that has the leaving date, up to that date, with the full
statutory deductions, from the leaver's days before the month is locked; that month's regular run leaves the leaver out.
When that month's regular run was already sent or approved with them, it is in the next pay month without salary days.
The leaving items are typed by HR as the run's inputs on the components with a `settlementRole` (gratuity, leave
encashment, notice pay, notice recovery - HR's rules come later). Notice recovery uses the remaining statutory deduction
allowance. Gratuity stays protected, and the unpaid recovery is shown as owed. Sent only once clearance is recorded; approved along the pay-run chain; then paid
(Salary payments), put on a payslip and deposited like any approved run. The run itself is worked out, refreshed, sent and
read with the run APIs above.

### `payroll.settlements.leavers`
- **HTTP:** `POST /api/rpc/payroll/settlements/leavers` · **Code:** `backend/src/modules/payroll/settlements/`
- **Access:** Payroll: Edit.
- **Scope:** companies the caller covers in full at Edit (India payroll); the people read with whole-company Payroll scope
  (`employeesService.listLeavers` takes the `DataScope`). Leavers of other companies never show.
- **Input:** `{ companyId?: positive int }`; strict.
- **Returns:** `{ items: [{ employeeId, employeeCode, name, company { id, code, name }, dateOfLeaving }] }` - latest leaving
  first, at most 500.
- **Does:** people with a leaving date on or after the start of their company's first regular run (earlier leavers were
  settled outside this system) whose leaving has no settlement yet.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `payroll.settlements.create`
- **HTTP:** `POST /api/rpc/payroll/settlements/create` · **Code:** `backend/src/modules/payroll/settlements/`
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the leaver's company.
- **Scope:** the leaver must be in a company the caller sees with whole-company Payroll scope (outside = NOT_FOUND, before
  anything is revealed); whole-company View only = FORBIDDEN.
- **Input:** `{ employeeId: positive int }`; strict.
- **Returns:** `{ id }` - the settlement run.
- **Does:** in one transaction: needs a leaving date and an active India payroll company; refuses a leaving settled already
  and a second settlement of the person not approved yet; finds the pay month (the one whose pay period has the leaving
  date - the next one when that month's regular run is sent or approved with them); makes the run (DRAFT, that month's pay
  period dates), the settlement and the leaver's copy; that month's regular draft that holds the leaver is refreshed
  without them (its pay is worked out again).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST no leaving date / company not active for India payroll;
  CONFLICT already settled, another settlement open, not in the company on the leaving date.

### `payroll.settlements.get`
- **HTTP:** `POST /api/rpc/payroll/settlements/get` · **Code:** `backend/src/modules/payroll/settlements/`
- **Access:** Payroll: View.
- **Scope:** the run found with whole-company Payroll scope (outside = NOT_FOUND; a regular run = NOT_FOUND); amounts only
  with Salary View over the whole company as well (null otherwise). The leave balances are read through
  `leaveBalancesService.periodLeaveOf` for the leaver alone.
- **Input:** `{ runId: positive int }`; strict.
- **Returns:** `{ runId, employee { employeeCode, name }, leavingDate, leavingDateNow, leavingDateChanged, dateOfJoining,
  service { years, months, days }, notice { period ("1M" / "30D" - was `months`, 2026-12-22), confirmed, daysShort }, pfWagesMonthly | null, leaveBalances [{ code,
  name, days }], salaryDays, personId, clearance { at, by, note } | null, items [{ role, component { id, name, isActive } |
  null, inputs [{ id, amount | null, note }], typed | null, worked | null, owed | null }], seesAmounts, canChange, updatedAt }`
  - `worked`: what the worked-out settlement pays or takes for the item (null until worked out); `owed`: the notice
  recovery above the statutory deduction allowance left after all other deductions.
- **Does:** the run's Settlement tab: the facts HR types the leaving items from (service, the appointment's notice, the
  month's PF wages in the salary on the leaving date, each paid leave type's balance at the end of the leaving date).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST.

### `payroll.settlements.update`
- **HTTP:** `POST /api/rpc/payroll/settlements/update` · **Code:** `backend/src/modules/payroll/settlements/`
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the run's company.
- **Scope:** the run found with whole-company Payroll scope (outside = NOT_FOUND); View only = FORBIDDEN; a draft only.
- **Input:** `{ runId: positive int, noticeDaysShort: int 1-366 | null, clearance: { note: string 1-1000 } | null,
  expectedUpdatedAt: Date }`; strict.
- **Returns:** the settlement (as `payroll.settlements.get`).
- **Does:** records the notice days short and the clearance: recording it keeps who and when (the caller, now); changing
  only its remarks keeps those; null empties all three. The pay does not change; sending waits for the clearance.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT not a draft or changed by someone in the meantime.

### `payroll.settlements.remove`
- **HTTP:** `POST /api/rpc/payroll/settlements/remove` · **Code:** `backend/src/modules/payroll/settlements/`
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the run's company.
- **Scope:** the run found with whole-company Payroll scope (outside = NOT_FOUND); View only = FORBIDDEN; a draft settlement
  only.
- **Input:** `{ runId: positive int }`; strict.
- **Returns:** `{ removed: true, regularRunRefreshed }` - whether that month's regular draft was refreshed.
- **Does:** removes a settlement made by mistake or for a leaving date that changed: its inputs, acknowledgements and the
  settlement (through Prisma - kept in the change history), then the run; that month's regular draft takes the leaver back
  (refreshed - its pay is worked out again).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST a regular run; CONFLICT not a draft (or sent a moment ago).

## Attendance — "attendance not tracked" (2026-11-27)

Who is marked is read with the Schedules list: `attendance.shifts.schedules` (`notTracked` on each row, and its filter).
- **2026-12-02:** Removing a draft settlement releases its lifecycle case link through the lifecycle provider in the same transaction; signed exit history/HR closure remains retained.

### `attendance.exemptions.create`
- **HTTP:** `POST /api/rpc/attendance/exemptions/create` · **Code:** `backend/src/modules/attendance/exemptions/`
- **Access:** Attendance setup: Edit (the user, 2026-11-27: on Schedules, with the other per-person settings).
- **Scope:** every employee named must be inside the caller's Attendance setup data access - each one is checked
  (`assertAttendanceEdit`): outside the View range `404`, View only `403`; nothing is saved for anyone when one fails.
- **Input:** `{ employeeCodes: string[] (1-2000), fromDate: Date, toDate?: Date | null (null / left out = until ended; never before fromDate), reason: string (3-300) }`; strict.
- **Returns:** `{ marked, unchanged }` - `unchanged`: those already not tracked on every one of those days.
- **What it does:** "attendance not tracked" (approved by the user 2026-11-27, for payroll): from `fromDate` each of
  these employees counts PRESENT on the working halves of their days whatever the punches say - no punch is not absent,
  one punch is not a missed punch, nothing is late or early (the late rule never cuts them); the day's note says so.
  Weekly offs, holidays and the off half of a half day stay; approved leave / on duty still shows; HR's correction of a
  day still wins. One person's markers never overlap: someone already marked for only some of the days is refused. The
  days already worked out from `fromDate` (up to today) are worked out again at once; months never worked out stay so.
  Kept in the change history.
- **Errors:** `400` unknown employee code, last day before the first; `403`; `404`; `409` a locked attendance month
  lies in the stretch (open it first), or someone already has a marker over part of it.

### `attendance.exemptions.update`
- **HTTP:** `POST /api/rpc/attendance/exemptions/update` · **Code:** `backend/src/modules/attendance/exemptions/`
- **Access:** Attendance setup: Edit.
- **Scope:** the marker's employee must be inside the caller's Attendance setup data access (outside the View range
  `404`, View only `403`).
- **Input:** `{ id, toDate: Date | null (null = until ended), reason?: string (3-300) }`; strict. The first day does not
  change - a marker that started on the wrong day is removed and set again.
- **Returns:** `{ id }`.
- **What it does:** ends the marker on a day (when the person starts to punch), or lets it run on again, and corrects
  its reason. Only the days between the old and the new last day change; they are worked out again.
- **Errors:** `400` last day before the first; `403`; `404`; `409` a locked attendance month lies in the days that
  change, or making it longer would run into another marker of the same person.

### `attendance.exemptions.delete`
- **HTTP:** `POST /api/rpc/attendance/exemptions/delete` · **Code:** `backend/src/modules/attendance/exemptions/`
- **Access:** Attendance setup: Edit.
- **Scope:** as `attendance.exemptions.update`.
- **Input:** `{ id }`; strict.
- **Returns:** `{ id }`.
- **What it does:** removes a marker set by mistake: all its days are worked out from the punches again (a working day
  without a punch becomes absent). The removal stays in the change history.
- **Errors:** `403`; `404`; `409` a locked attendance month lies in its days.


## Master Control (2026-11-28)

This is an owner-only technical capability, independent of business roles, available at `/ess/master-control` and
`/manage/master-control`. The user identified employee code `RML033903` as its owner. Configure the existing account's
`user_accounts.id` as `MASTER_CONTROL_ACCOUNT_ID`; its current employee work email must be exactly
`core_developers@rashmigroup.com` (case-insensitive). Missing pin, mismatched employee/account identity, disabled login,
exited employee or changed email = no capability. An email edit on another account never transfers the pin. No new
employee or login is provisioned by these APIs. Temporary-password sessions are refused before either handler runs.

### `masterControl.overview`
- **HTTP:** `POST /api/rpc/masterControl/overview` · **Code:** `backend/src/modules/master-controls/`
- **Access:** authenticated pinned developer account with the exact owner work email; no role grants this capability.
- **Scope:** not limited by company/plant/department data access - authorized owner-only technical metadata across the
  installation. No employee/candidate records, recipients, subjects, message bodies or raw error text are returned.
- **Input:** none.
- **Returns:** `checkedAt`, `since` (24-hour start), `databaseMs`; `runtime` (environment, optional deployment-supplied
  release, Node version, uptime seconds, RSS/heap bytes, mail configuration mode); `storage` (permission-probe result,
  filesystem free/total bytes or null); `migrations` (applied/unresolved counts and latest applied time, or null);
  `jobs` (OK/FAILED/RUNNING/total counts and exact hourly bins); `worker` (latest dedicated heartbeat start/finish/status and
  whether its start is within 3 minutes); `mail` (pending/failed counts, oldest pending time and oldest 12 retry records:
  id, status, attempts, createdAt, nextAttemptAt).
- **What it does:** read-only diagnostics with current maintenance deadline. Worker heartbeat is independent of job completion. SMTP configuration is not a
  delivery check; filesystem permission checks are not file-integrity/restore tests; migration records are not a
  comparison with the release's expected migration set. API uptime/memory belong to the serving process only.
  Job counts and hourly bins cover starts in the last 24 hours, with partial edge hours. Missing migration metadata
  is explicit. The UI refreshes every 15 seconds while visible, can pause/refresh, and labels stale cached snapshots
  after refresh failures. Diagnostic copy/download is made locally from this redacted snapshot.
- **Errors:** `401 UNAUTHORIZED` without a valid employee session; `403 FORBIDDEN` temporary password;
  `404 NOT_FOUND` any account failing the exclusive identity gate; dependency failures use normal server errors.

### `masterControl.runs`
- **HTTP:** `POST /api/rpc/masterControl/runs` · **Code:** `backend/src/modules/master-controls/`
- **Access:** same exclusive owner identity gate as `masterControl.overview`.
- **Scope:** not limited by data access - owner-only installation job metadata, with no HR records or raw error text.
- **Input:** strict object; `hours: 24 | 168` (default 24), `status: ALL | RUNNING | OK | FAILED` (default ALL),
  `search: string` (trimmed, max 100; job-name substring, case-insensitive, default empty), `page: integer` (1–10000,
  default 1). Other fields are refused.
- **Returns:** `items`, `total`, `pageSize: 20`; each item has id, job, status, startedAt, finishedAt, durationMs (null
  while unfinished) and `failure` (null or fixed category/next-step text). No raw error field.
- **What it does:** reads retained job runs in the chosen rolling window, newest first (id breaks ties), with matching
  filtered counts. The owner can expand a row for fixed troubleshooting guidance. It never starts/retries jobs,
  decrypts mail, sends messages, changes business records or bypasses approvals.
- **Errors:** same authentication/identity errors as overview; `400 BAD_REQUEST` invalid input.

### `masterControl.organisation`
- **Sales classification update:** Sales reporting (2026-11-30): reused input also accepts salesGroup; same scoped filter, classifications and totals as the ordinary board. Master identity does not widen access.
- **HTTP:** `POST /api/rpc/masterControl/organisation` · **Code:** `backend/src/modules/master-controls/`
- **Access:** same exclusive owner identity gate as `masterControl.overview`.
- **Scope:** revised by the user, 2026-11-30: exactly `employees.organisationBoard` for the caller's active-role
  Employee directory / whole-company Payroll scope and current HOD relationship. Master capability grants no
  installation-wide workforce access. No applicable role/appointment = `level: NONE`. No salary or employee records.
- **Input:** reuses `employees.organisationBoard`'s strict schema: optional `companyId`, `scope`, `basis`, `view` and `salesGroup`.
- **Returns:** exactly the scoped organisation board, including permitted tenure, grade, designation, gender and age-band breakdowns
  (gender and age bands require Directory + Personal details access over every counted person of the row).
- **What it does:** company's department drill-down and classifications within existing workforce permissions. The
  technical workspace remains owner-only; its Organisation tab and manual/automatic refresh use the scoped reader.
- **Errors:** same authentication/identity errors as overview; `404` when company is outside scope or absent;
  `400` invalid input.

### `masterControl.exportOrganisation`
- **Sales classification update:** Sales reporting (2026-11-30): salesGroup filters the matching scoped export, with the same group labels, totals and filename.
- **HTTP:** `POST /api/rpc/masterControl/exportOrganisation` · **Code:** `backend/src/modules/master-controls/`
- **Access:** same exclusive owner identity gate as `masterControl.overview`.
- **Scope:** exactly `employees.exportOrganisationBoard` for the caller's active role/HOD appointments and requested
  company/scope/view, never installation-wide merely because of Master Control.
- **Input:** as `masterControl.organisation`.
- **Returns:** the same scoped Excel file as `employees.exportOrganisationBoard`.
- **What it does:** exports the Master's currently authorized organisation counts and classifications.
- **Errors:** as `masterControl.organisation`; `403 FORBIDDEN` when there is no workforce coverage to export.


Recorded movement reporting update (2026-11-30): joiners/leavers list, totals and Excel now accept optional
Sales / Non-sales / Not classified (`salesGroup`) within existing Employee Directory View scope.
The classification is current, not historical; dashboard movement links preserve it. No Salary or personal-detail
permission is implied. The movement export adds the readable current classification column.

---

## Payroll variance (2026-11-30)

### `payroll.comparison.read`
- **HTTP:** `POST /api/rpc/payroll/comparison/read` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: View, and Salary View over the whole company (checked in the service).
- **Scope:** the pay run inside the viewer's whole-company Payroll scope (`peopleService.runFor`), else NOT_FOUND;
  without Salary View over the whole company FORBIDDEN. It reads only the uploaded file's headings and counts - nobody
  is looked up.
- **Input:** `{ runId, file: .xlsx up to 5 MB, sheet?: a visible sheet's name (default: the first) }`; strict.
- **Returns:** `{ run: { id, payMonth, company, status }, sheets, sheet, headingRow, rows, columns: [{ index, heading,
  filled, numeric, suggested: { use, salaryComponentId? } | null }], components: [{ id, name, kind, isActive }], maxRows }`.
- **Does:** the cut-over's register comparison (the user, 2026-12-08). Reads the old payroll's monthly salary register
  as it is, by column position (the heading row is the first with at least 3 filled cells - title rows above it are
  passed over). `suggested`: the employee number and name by their headings, a salary component only by exactly its
  name, the days / gross / total deductions / net by the plain words registers use, "not used" for text or empty
  columns - for HR to confirm or change. `components`: every salary component, deductions and employer's share too.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST the pay is not worked out yet, or the file cannot be read.

### `payroll.comparison.compare`
- **HTTP:** `POST /api/rpc/payroll/comparison/compare` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: View, and Salary View over the whole company (checked in the service).
- **Scope:** as `payroll.comparison.read`. A register row is matched only to a person OF THE RUN; a number that matches
  nobody of the run reads "not in this pay run" - nobody outside the run (another company's people) is looked up.
- **Input:** `{ runId, file, sheet?, columns: [{ index, use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' | 'PAID_DAYS' |
  'UNPAID_DAYS' | 'COMPONENT' | 'GROSS' | 'TOTAL_DEDUCTIONS' | 'NET_PAY' | 'IGNORE', salaryComponentId?: only with
  COMPONENT }] (1-500), tolerance: rupees 0-1,00,000 (default 0) }`; strict.
- **Returns:** `{ run, sheet, rows, fileProblems: string[], tolerance, people: { inRegister, inRun, compared, same,
  different, notInRun, notInRegister, toCorrect }, matchedByNumber, signRead, measures: [{ key, label, unit: 'MONEY' |
  'DAYS', register, run, difference, people }], runOnly: [{ component, kind, people, total }], items: up to 500 people
  who are not simply the same [{ rowNumber | null, typed, employee: { employeeCode, name } | null, status: 'DIFFERENT' |
  'NOT_IN_RUN' | 'NOT_IN_REGISTER' | 'TO_CORRECT', notes, differences: [{ label, unit, register, run, difference }] }],
  itemsLeftOut }`.
- **Does:** sets every figure the register gives for a person against the run's own lines: each mapped component (the
  arrears of earlier months added in), the gross (the earnings), the total deductions, the net, the paid and unpaid
  days. `difference` = the run less the register; money differs beyond `tolerance` (typed by HR for this comparison -
  0 = to the paisa - never a figure in code), days at all. A figure the run has not worked out - someone whose pay is
  held has no deductions and no net - is a difference of its own (`run` and `difference` null), never a zero. A number
  is matched as written (the run's copy of the code, or the code today), else with the leading zeros apart when exactly
  one person of the run fits and the name agrees - the same rule as the opening salaries (`shared/utils/sheets.ts`); a
  deduction written with a minus sign is read without it (`signRead`). Never silently: rows to correct (no number, the
  same person twice, an unreadable amount, a name that differs), people only in the register, people only in the run,
  and `runOnly` - the components the run paid that the register has no column for. Every column with values needs a
  use; while the columns are incomplete nothing is compared (`fileProblems`). Works on a draft (a practice month is
  never approved - the user, 2026-12-08) and on an approved run alike. Nothing is stored - `payroll.comparison.save`
  keeps it.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST the pay is not worked out yet, an unreadable file, no
  rows, more than 5,000 rows; CONFLICT lines of the run from before the classification snapshots.

### `payroll.comparison.report`
- **HTTP:** `POST /api/rpc/payroll/comparison/report` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: View, and Salary View over the whole company (checked in the service).
- **Scope:** as `payroll.comparison.compare`.
- **Input:** as `payroll.comparison.compare`.
- **Returns:** an Excel file `register-comparison-<company>-<yyyy-mm>[-DRAFT].xlsx`: sheets Differences (a row per person
  and figure that differs), People (everyone of the register and of the run with where they stand), Totals (each figure
  on both sides) and In the run only (components with no column in the register) - each named "DRAFT ..." while the run
  is not approved.
- **Does:** the whole comparison (the API returns at most 500 people).
- **Errors:** as `payroll.comparison.compare`; BAD_REQUEST also while the columns are still to say.

### `payroll.monthClose.get`
- **HTTP:** `POST /api/rpc/payroll/monthClose/get` · **Code:** `backend/src/modules/payroll/month-close/`
- **Access:** Payroll, Payroll payments and Statutory deposits - each at View (`accessAllProcedure`), over the whole
  company (checked in the service).
- **Scope:** one company's pay month: each of the three areas must cover the whole company, else NOT_FOUND (a
  plant-level row never counts). Company totals and the held people (code, name, amount, reason) - as Payroll payments
  shows them.
- **Input:** `{ companyId, payMonth: the first day of the month }`; strict.
- **Returns:** `{ company, payMonth, runs: [{ id, kind, status }], payments: { amounts: { net, paid, inBatch, held, owed },
  count: { people, paid, inBatch, held, owed }, matches, held: [{ employeeCode, name, amount, reason }], mismatches:
  [{ employeeCode, name, net, paid }] } | null, deposits: { unverified, lines: [{ scheme, stateCode, due, deposited,
  filedUnpaid, leftOut, state, difference }] }, blockers: string[], closed, canClose, canReopen, closes: [{ id, closedAt,
  closedBy, note, figures, reopenedAt, reopenedBy, reopenReason }] (newest first) }`.
- **Does:** the user, 2026-12-09: the books of the company's month (its regular run and any settlements): net pay = paid +
  in a batch + held + still owed, to the paisa (paid = what the payments paid; someone paid other than their net is
  listed), and each scheme's deducted / deposited as on Statutory deposits. `blockers` (in words): a run not approved,
  the payments not adding up, someone paid other than their net, anything in a batch or still owed, a run from before
  the classifications, a scheme not deposited (or more than due) - pay held on purpose and people left out of a return
  are allowed, listed.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND.

### `payroll.monthClose.close`
- **HTTP:** `POST /api/rpc/payroll/monthClose/close` · **Code:** `backend/src/modules/payroll/month-close/`
- **Access:** the three areas at Edit over the whole company (the user, 2026-12-09: one person, no approval chain).
- **Scope:** as `payroll.monthClose.get`; View only FORBIDDEN.
- **Input:** `{ companyId, payMonth, note?: up to 500 }`; strict.
- **Returns:** as `payroll.monthClose.get`.
- **Does:** closes the month when nothing blocks it - worked out again inside the transaction - keeping the figures of
  the moment (`PayrollMonthClose.figures`). A record only (the user): held pay can still be released and paid, a late
  deposit recorded. One open close per company and month (a partial unique index).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT closed already, the books do not match (the blockers named).

### `payroll.monthClose.reopen`
- **HTTP:** `POST /api/rpc/payroll/monthClose/reopen` · **Code:** `backend/src/modules/payroll/month-close/`
- **Access:** as `payroll.monthClose.close`.
- **Scope:** as `payroll.monthClose.close`.
- **Input:** `{ companyId, payMonth, reason: 2-500 }`; strict.
- **Returns:** as `payroll.monthClose.get`.
- **Does:** reopens the month with the reason - the close stays as a record (`reopenedAt / ById / reopenReason`); a later
  close adds a new one.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT not closed.

### `payroll.comparison.save`
- **HTTP:** `POST /api/rpc/payroll/comparison/save` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: Edit, over the whole company, and Salary View over the whole company (checked in the service).
- **Scope:** the pay run inside the viewer's whole-company Payroll scope (`peopleService.runFor`), else NOT_FOUND;
  without Salary View over the whole company, or with Payroll View only, FORBIDDEN (`assertWholeSlice`). Rows are
  matched only to people of the run, as in `payroll.comparison.compare`.
- **Input:** as `payroll.comparison.compare`: `{ runId, file, sheet?, columns, tolerance }`; strict.
- **Returns:** as `payroll.comparison.saved` (the first page of the kept comparison).
- **Does:** keeps what the comparison finds (approved by the user 2026-12-09, tables `payroll_comparisons` /
  `payroll_comparison_items`): the register file itself in file storage
  (`payroll-comparisons/<company code>/<yyyy-mm>/REGISTER/...`), what each column was, the tolerance, the working-out
  of the pay it compared, the counts, and every difference - for someone on both sides a row per figure that differs
  with both values, for a person on one side only or a row to correct one row with why. The run's current comparison is
  replaced in place (its replaced register file is deleted) until it is signed off; a signed-off one never changes and
  keeping again makes a new one. A reason already given stays on a difference that is still the same (the same person,
  figure and two values). The people who are the same are counted, never listed.
- **Errors:** as `payroll.comparison.compare`; BAD_REQUEST while the columns are still to say, more than 20,000
  differences, or a final settlement's run; CONFLICT while the run's comparison waits for its sign-off.

### `payroll.comparison.saved`
- **HTTP:** `POST /api/rpc/payroll/comparison/saved` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: View, and Salary View over the whole company (checked in the service).
- **Scope:** as `payroll.comparison.read` - the run in whole-company Payroll scope, else NOT_FOUND; without Salary View
  over the whole company FORBIDDEN. Only that run's comparisons are read.
- **Input:** `{ runId, comparisonId?: an earlier comparison of the same run (default: its current one), status?:
  'DIFFERENT' | 'NOT_IN_RUN' | 'NOT_IN_REGISTER' | 'TO_CORRECT', salaryComponentId?, figure?: 'GROSS' |
  'TOTAL_DEDUCTIONS' | 'NET_PAY' | 'PAID_DAYS' | 'UNPAID_DAYS', withoutReason?, page = 1, pageSize = 50 (1-200) }`; strict.
- **Returns:** `{ run: { id, payMonth, company, status, computedAt }, canChange, comparison: { id, isCurrent, state:
  'SAVED' | 'IN_APPROVAL' | 'SIGNED_OFF', outdated, fileName, sheetName, tolerance, runComputedAt, comparedAt, comparedBy,
  people: { inRegister, inRun, compared, same, different, notInRun, notInRegister, toCorrect }, approvalRequestId,
  lastRequest: the request's status | null, signedOffAt, signedOffBy } | null, counts: { all, withoutReason, figures:
  [{ salaryComponentId, figure, label, rows }] } | null, items: [{ id, rowNumber, typed, employee: { employeeCode, name }
  | null, status, label, unit: 'MONEY' | 'DAYS' | null, register, run, difference, note, reason, reasonAt, reasonBy }],
  total, page, pageSize, others: the run's other kept comparisons (same shape as `comparison`) }`.
- **Does:** `comparison` null = nothing kept for the run. `outdated`: the run's pay was worked out again since it was
  compared (never stored - the run's `computedAt` against the comparison's). `canChange`: Payroll Edit over the whole
  company. The differences come the figures that differ first (a person's together, in the register's order), then
  the people on one side only, then the rows to correct. `difference` = the run less the register.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND (the run, or a `comparisonId` that is not this run's).

### `payroll.comparison.explain`
- **HTTP:** `POST /api/rpc/payroll/comparison/explain` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: Edit, over the whole company, and Salary View over the whole company (checked in the service).
- **Scope:** the comparison's pay run inside the viewer's whole-company Payroll scope, else NOT_FOUND (the same as a
  comparison that is not there); Payroll View only, or no Salary View over the company, FORBIDDEN.
- **Input:** `{ comparisonId, itemIds?: 1-500 differences of it, all?: { status?, salaryComponentId?, figure?,
  withoutReason? } - every difference the filter covers, reason: 3-500 characters | null (takes it away) }`; exactly one
  of `itemIds` / `all`; strict.
- **Returns:** `{ changed }`.
- **Does:** HR's reason on differences of the run's CURRENT comparison, with when and by whom. Refused on an earlier
  comparison, a signed-off one and one waiting for its sign-off.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT an earlier / signed-off / waiting comparison.

### `payroll.comparison.send`
- **HTTP:** `POST /api/rpc/payroll/comparison/send` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: Edit, over the whole company, and Salary View over the whole company (checked in the service).
- **Scope:** as `payroll.comparison.explain`.
- **Input:** `{ comparisonId }`; strict.
- **Returns:** as `payroll.comparison.saved`.
- **Does:** "Send for sign-off" (the user, 2026-12-09: through the one approval service). The run's current comparison -
  not outdated, every difference with its reason - is raised as a request about the WHOLE COMPANY (kind
  `REGISTER_COMPARISON`, feature PAYROLL); its chain on Approval rules has role steps only, each role with Payroll View
  and Salary View, never approved by a time limit (as a pay run's); the sender never approves; no chain = refused.
  While it waits nothing in it changes. The last approval signs it off (`signedOffAt / ById`) - refused when the pay
  was worked out again since it was sent; rejected or withdrawn (`approvals.decide` / `approvals.cancel`) it can be
  explained, compared and sent again. A sign-off blocks nothing else by itself.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT outdated, a difference without a reason, no chain to approve
  it, an earlier / signed-off / waiting comparison.

### `payroll.comparison.file`
- **HTTP:** `POST /api/rpc/payroll/comparison/file` · **Code:** `backend/src/modules/payroll/comparison/`
- **Access:** Payroll: View, and Salary View over the whole company (checked in the service).
- **Scope:** as `payroll.comparison.saved`, by the comparison's run - outside it NOT_FOUND.
- **Input:** `{ comparisonId }` (the run's current comparison or an earlier one); strict.
- **Returns:** the kept register file, under the name it was uploaded with.
- **Does:** the evidence of what was compared; it holds everyone's salary.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND.

### `payroll.variance.get`
- **HTTP:** `POST /api/rpc/payroll/variance/get` · **Code:** `backend/src/modules/payroll/variance/`
- **Access:** Payroll: View (and Salary View over the whole company to reveal amounts).
- **Scope:** the pay run and its comparison baseline belong to the viewer's whole-company Payroll scope (`wholeCompanyScopeOf`, `peopleService.runFor`); outside it NOT_FOUND; employees follow the selected run within the company, filtered optionally by current `salesGroup` (Payroll scope only, never individual salary unless whole-company Salary View is present).
- **Input:** `{ runId, compareRunId?, salesGroup?: 'SALES' | 'NON_SALES' | 'NONE', kind?: 'ALL' | 'CHANGED' | 'INCREASED' | 'DECREASED' | 'ADDED' | 'REMOVED' | 'HELD', search? }`.
- **Returns:** `{ run, salaryHidden, hasBaseline, previousRun, baselineOptions, summary, items, total }` — compares a worked-out regular run against a finalised earlier regular baseline run of the same company (`hasBaseline: false` when none exists; hides money fields and computes deltas on paid/unpaid days when `salaryHidden`).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST (not a regular run or not worked out yet).

### `payroll.variance.export`
- **HTTP:** `POST /api/rpc/payroll/variance/export` · **Code:** `backend/src/modules/payroll/variance/`
- **Access:** Payroll: View + Salary View covering the whole company.
- **Scope:** same whole-company Payroll scope as `payroll.variance.get`, plus whole-company Salary View (`FORBIDDEN` if `salaryHidden`).
- **Input:** same as `payroll.variance.get`.
- **Returns:** two-sheet Excel report (`Variance` and `Summary` + shared `Review notes` sheet) comparing current run vs finalised baseline.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST (no finalised baseline run).

---

## Separations & resignation exit pipeline (2026-11-30)

### `separations.setup`
- **HTTP:** `POST /api/rpc/separations/setup` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management View.
- **Scope:** Visible EXIT_MANAGEMENT companies and whole-company configuration flags; definitions only for role pickers.
- **Input:** none.
- **Returns:** companies, clearance roles, HR roles, reviewer roles, canConfigureGroup.
- **Behaviour:** Settings support shared group defaults and explicit selected-company overrides; roles are configured by capability, never department names
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.policy`
- **HTTP:** `POST /api/rpc/separations/policy` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management View.
- **Scope:** Whole requested owner company, or whole group for companyId=null; NOT_FOUND outside scope.
- **Input:** {companyId:number|null}.
- **Returns:** company|null, own optimistic updatedAt|null, effective rules/settings, inherited flag, canEdit.
- **Behaviour:** Company override wins, otherwise shared defaults. updatedAt refers to own row for safe override creation; inherited policy is never silently edited
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.savePolicy`
- **HTTP:** `POST /api/rpc/separations/savePolicy` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management Edit.
- **Scope:** assertWholeSlice for every selected company; assertGroupWide for shared null owner.
- **Input:** {companyId:number|null,updatedAt:Date|null,rules:[{label:string1..100,stage?:IT|ADMIN|FINANCE|null,roleId,isRequired,isActive}],hrFinaliserRoleId?,terminationApprovalRequired?:boolean|null,interviewEnabled?,interviewReviewerRoleId?,targets?:[{companyId,updatedAt:Date|null}]}.
- **Returns:** effective requested policy.
- **Behaviour:** Atomic optimistic update for all targets. Active checks require mapped stage/Exit clearance Edit role. HR/reviewer roles need their capability. No default termination authority, reminder schedule or staff assignment is assumed
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.mine`
- **HTTP:** `POST /api/rpc/separations/mine` · **Code:** `backend/src/modules/separations/`
- **Access:** Employee self-service, including retained own access.
- **Scope:** Session employee only.
- **Input:** none.
- **Returns:** own employee identity, the applicable notice (`noticeMonths`: "1M" / "30D" since 2026-12-22, a bare number is months), canSubmit and latest 100 case rows.
- **Behaviour:** Retains own history after employment ends; no business roles granted
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.submit`
- **HTTP:** `POST /api/rpc/separations/submit` · **Code:** `backend/src/modules/separations/`
- **Access:** Employee self-service.
- **Scope:** Session employee only, locked with custody subject.
- **Input:** {requestedLwd:calendarDate,reason:string10..2000}.
- **Returns:** new decorated case.
- **Behaviour:** Raises exact Reporting manager → HOD → authorised HR chain, with WAIT-only SLA actions; vacancies hold. Snapshots effective clearance rules. Approval updates ON_NOTICE and LWD, opens ordered clearance and optional frozen questionnaire. Unknown notice or unapproved shortfall prevents approval
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.withdraw`
- **HTTP:** `POST /api/rpc/separations/withdraw` · **Code:** `backend/src/modules/separations/`
- **Access:** Employee self-service (`selfServiceProcedure`).
- **Scope:** own pending resignation case (`record.employeeId === viewer.employeeId`).
- **Input:** `{ id }`.
- **Returns:** updated separation case (`state: 'WITHDRAWN'`).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT (not awaiting approval).

### `separations.get`
- **HTTP:** `POST /api/rpc/separations/get` · **Code:** `backend/src/modules/separations/`
- **Access:** Authenticated, including retained own access.
- **Scope:** Known case: own employee, scoped EXIT_MANAGEMENT View, linked approval participant, or configured clearance role with EXIT_CLEARANCE View covering the subject. No private feedback answers or salary figures.
- **Input:** {id:caseId}|{approvalRequestId} (separation, waiver or clearance link).
- **Returns:** case facts; phase; clearance/feedback metadata; scoped actor capabilities (including whether each approval review, documents, letter issuance and HR finalisation can be opened/performed); HR closure and F&F status (no amounts); run link only with whole-company Payroll View.
- **Behaviour:** Keeps separation state, clearance, HR closure and settlement/payment statuses distinct. No private answers, HR interview notes or bank data
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.list`
- **HTTP:** `POST /api/rpc/separations/list` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management View.
- **Scope:** EXIT_MANAGEMENT View DataScope over current employee placement, plus filters; counts match rows.
- **Input:** {companyId?,state?:SUBMITTED|APPROVED|REJECTED|WITHDRAWN|EXITED,phase?:APPROVAL|CLEARANCE|POST_CLEARANCE|CLOSED,page?:int1..100000 (1)}.
- **Returns:** 25 decorated case rows, total/page.
- **Behaviour:** Phase is derived from existing case/clearance/HR closure facts; no duplicate lifecycle state store. Approval tab means submitted requests; rejected/withdrawn remain in all/history
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.resolveNotice`
- **HTTP:** `POST /api/rpc/separations/resolveNotice` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management: Edit covering another employee.
- **Scope:** another employee inside `hasLevelAt(viewer, 'EXIT_MANAGEMENT', record.employee, 'WRITE')` (never self).
- **Input:** `{ id, noticeMonths: "1M" / "30D" or a number of months (at most 24M or 730D - 2026-12-22), reason: string (10..1000) }`. A notice in days ends that many days after the filing day.
- **Returns:** updated separation case.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT (notice already resolved or case closed).

### `separations.export`
- **HTTP:** `POST /api/rpc/separations/export` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management View.
- **Scope:** Same scope/filters as separations.list; maximum 20,000 cases.
- **Input:** same as separations.list.
- **Returns:** Excel register with Review notes.
- **Behaviour:** Exports recorded separation/notice/clearance facts, no salary, banking or private feedback. Does not issue a clearance or pay settlement
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.


---

## Approval delegations (2026-11-30)

### `approvals.delegations.options`
- **HTTP:** `POST /api/rpc/approvals/delegations/options` · **Code:** `backend/src/modules/approvals/delegations/`
- **Access:** Logged in (`authedProcedure`: self-service or `APPROVAL_CHAINS` View).
- **Scope:** self-service sees companies with `canEdit: true` for own delegation; active-role viewers see active companies filtered by whole-company `APPROVAL_CHAINS` access (`levelOver`).
- **Input:** none.
- **Returns:** `{ selfService, companies: [{ id, code, name, canEdit }] }`.
- **Errors:** UNAUTHORIZED, FORBIDDEN.

### `approvals.delegations.list`
- **HTTP:** `POST /api/rpc/approvals/delegations/list` · **Code:** `backend/src/modules/approvals/delegations/`
- **Access:** Logged in (`authedProcedure`: self-service or `APPROVAL_CHAINS` View covering whole company).
- **Scope:** self-service sees only delegations where `fromEmployeeId` or `toEmployeeId` equals `viewer.employeeId` (`participantId`); role-mode uses `wholeCompanyScopeOf(viewer, 'APPROVAL_CHAINS')`.
- **Input:** `{ companyId?, page? }`.
- **Returns:** `{ total, page, items }` with live window states (`ACTIVE`, `SCHEDULED`, `ENDED`, `REVOKED`) and `canRevoke`.
- **Errors:** UNAUTHORIZED, FORBIDDEN.

### `approvals.delegations.save`
- **HTTP:** `POST /api/rpc/approvals/delegations/save` · **Code:** `backend/src/modules/approvals/delegations/`
- **Access:** Logged in (`authedProcedure`: self-service for own delegation, or `APPROVAL_CHAINS` Edit covering whole company + `READ` over grantor).
- **Scope:** own `viewer.employeeId` in self-service, or `assertWholeSlice(..., 'APPROVAL_CHAINS', { companyId, plantId: null, departmentId: null })` with `hasLevelAt(..., owner, 'READ')`; checked for EVERY company in `companyIds` (all or none); target must be a different active employee with sign-in access in any group company (2026-12-12 - no longer the same company).
- **Input:** `{ companyIds: id[] (1-200, each once), fromEmployeeCode?, toEmployeeCode, fromDate, toDate }` - several companies (or all) at once, 2026-12-12.
- **Returns:** `{ ids, saved: true }` - one delegation per company, saved in one transaction (a conflict or refusal in any company saves none).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST (invalid window or ineligible target), CONFLICT (existing active/scheduled delegation in a chosen company - named in the message - or an inactive company).

### `approvals.delegations.export`
- **HTTP:** `POST /api/rpc/approvals/delegations/export` · **Code:** `backend/src/modules/approvals/delegations/`
- **Access:** Logged in (`authedProcedure`: self-service or `APPROVAL_CHAINS` View covering whole company).
- **Scope:** same visibility scope as `approvals.delegations.list` (max 20,000 rows, no approval authority or salary data).
- **Input:** `{ companyId?, page? }`.
- **Returns:** Excel workbook `approval-delegations.xlsx`.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST (over 20,000 delegations).

### `approvals.delegations.revoke`
- **HTTP:** `POST /api/rpc/approvals/delegations/revoke` · **Code:** `backend/src/modules/approvals/delegations/`
- **Access:** Logged in (`authedProcedure`: own delegation in self-service, or whole-company `APPROVAL_CHAINS` Edit covering grantor).
- **Scope:** same grantor/company ownership rules as `approvals.delegations.save` (no revoking own delegation via admin role without switching to self-service).
- **Input:** `{ id }`.
- **Returns:** `{ revoked: true }`.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT (already ended).

---

## Employee family & nominee change requests (2026-12-01)

### `employees.profileRequests.mine`
- **HTTP:** `POST /api/rpc/employees/profileRequests/mine` · **Code:** `backend/src/modules/employees/profile-requests/`
- **Access:** Employee self-service (`selfServiceProcedure`).
- **Scope:** strictly `viewer.employeeId` from the authenticated session (masked Aadhaar `aadhaarLast4` only; never returns `aadhaarEncrypted`).
- **Input:** none.
- **Returns:** `{ canSubmit, joiningType, draftForm, items }` with live draft context (`personal`, `addresses`, `statutory`, `familyMembers`, `nominees`, `gratuity`) and decorated pending/past requests.
- **Errors:** UNAUTHORIZED, FORBIDDEN (switched into an active role), NOT_FOUND.

### `employees.profileRequests.submit`
- **HTTP:** `POST /api/rpc/employees/profileRequests/submit` · **Code:** `backend/src/modules/employees/profile-requests/`
- **Access:** Employee self-service (`selfServiceProcedure`).
- **Scope:** strictly `viewer.employeeId`; creates `EmployeeProfileChangeRequest` with encrypted `before` + `proposed` snapshots, `beforeHash`, and raises `FAMILY_NOMINEE_CHANGE` approval request without altering canonical tables.
- **Input:** `{ section: 'FAMILY' | 'NOMINEES', reason: string (10..500), familyMembers?, nominees?, gratuity? }`.
- **Returns:** created decorated change request (`id`, `section`, `approvalRequestId`, `approvalStatus`, masked diff).
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST (unchanged snapshot, invalid Aadhaar/nominee shares/guardian/spouse rules, kept Aadhaar name mismatch), CONFLICT (exited employee or existing open request for that section).

### `employees.profileRequests.withdraw`
- **HTTP:** `POST /api/rpc/employees/profileRequests/withdraw` · **Code:** `backend/src/modules/employees/profile-requests/`
- **Access:** Employee self-service (`selfServiceProcedure`).
- **Scope:** own pending request (`row.employeeId === viewer.employeeId`).
- **Input:** `{ id }`.
- **Returns:** updated decorated request (`approvalStatus: 'CANCELLED'`, `closedAt` set; canonical tables untouched).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT (request already closed).

### `employees.profileRequests.get`
- **HTTP:** `POST /api/rpc/employees/profileRequests/get` · **Code:** `backend/src/modules/employees/profile-requests/`
- **Access:** Logged in (`authedProcedure`).
- **Scope:** visible only to the owner (`row.employeeId === viewer.employeeId`), scoped HR holding both `EMPLOYEES: READ` and `EMPLOYEE_PERSONAL_DETAILS: READ`, or an active approval participant via `approvalsService.canSeeRequest` (`diffLocked: true` without both employee/personal read permissions). Never exposes `aadhaarEncrypted` or plaintext Aadhaar.
- **Input:** `{ id } | { approvalRequestId }`.
- **Returns:** decorated request with masked field-by-field before → proposed diff (or locked summary).
- **Errors:** UNAUTHORIZED, NOT_FOUND.

### `employees.profileRequests.list`
- **HTTP:** `POST /api/rpc/employees/profileRequests/list` · **Code:** `backend/src/modules/employees/profile-requests/`
- **Access:** Employees: View + Personal details: View (`accessAllProcedure`).
- **Scope:** intersects `scopeOf(viewer, 'EMPLOYEES')` and `scopeOf(viewer, 'EMPLOYEE_PERSONAL_DETAILS')` via `scopeWhere`.
- **Input:** `{ section?, status?: 'PENDING' | 'ALL', employeeCode?, page?, pageSize? }`.
- **Returns:** `{ items, total, page, pageSize }`.
- **Errors:** UNAUTHORIZED, FORBIDDEN.

### `approvals.sendBack`
- **HTTP:** `POST /api/rpc/approvals/sendBack` · **Code:** `backend/src/modules/approvals/`
- **Access:** Logged in; current approver - a named step in Employee self-service only, a role step with that role active (refused saying where, as `decide` - 2026-12-09).
- **Scope:** Current actionable step only, with current delegation and feature-specific authority rechecked; cannot return own request.
- **Input:** `{ id: positive integer, reason: string (3..500), expectedStepId?: positive integer }`.
- **Returns:** Updated request with SENT_BACK status and immutable submission/round history. Undecided steps stop; canonical leave stays reserved.
- **What it does:** Updated request with SENT_BACK status and immutable submission/round history. Undecided steps stop; canonical leave stays reserved.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `approvals.resubmit`
- **HTTP:** `POST /api/rpc/approvals/resubmit` · **Code:** `backend/src/modules/approvals/`
- **Access:** Logged in; original requester. One's own request (about oneself) is corrected in Employee self-service only (`403` with a role active - kept 2026-12-09, when withdrawing became possible in both portals).
- **Scope:** Only the original requester of a SENT_BACK supported request. Feature correction validates own/scoped edit and placement access again.
- **Input:** { id, correction: feature-specific corrected proposal }.
- **Returns:** Updated request with a fresh full approval round; previous proposals stay encrypted and decisions remain in history.
- **What it does:** Updated request with a fresh full approval round; previous proposals stay encrypted and decisions remain in history.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **2026-12-02:** Resignation resubmission revalidates exact RM → HOD → authorised HR route and WAIT-only exit SLA actions; a waiver-bound date cannot silently change.

### `probationReviews.list`
- **HTTP:** `POST /api/rpc/probationReviews/list` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; manager ESS or Probation reviews View/Edit as appropriate.
- **Scope:** Manager relationship in ESS or PROBATION_REVIEWS scope; original/current manager rechecked for evaluation, HR Edit for proposals/retries; salary separately requires SALARY. Lists/counts/export use the same people scope.
- **Input:** { companyId?, from, to, search? }.
- **Returns:** Scoped due cycles and recorded reviews, manager/proposal/application/letter state; salary values separately gated.
- **What it does:** Scoped due cycles and recorded reviews, manager/proposal/application/letter state; salary values separately gated.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **Employment stages (approved by the user 2026-12-12):** each review has a `stage`: `TRAINING` (a trainee's, due on the
  planned training end - kind `TRAINING_REVIEW`, its own approval chain; `CONFIRM` = move into probation) or `PROBATION` (as
  before, kind `PROBATION_REVIEW`). A trainee is not "probation due" until moved.
  Rows also carry `stage`.
- **2026-12-13:** each review also has `ratings` and `averageRating`, and `salaryKind` (as on `probationReviews.get`).

### `probationReviews.export`
- **HTTP:** `POST /api/rpc/probationReviews/export` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; manager ESS or Probation reviews View/Edit as appropriate.
- **Scope:** Manager relationship in ESS or PROBATION_REVIEWS scope; original/current manager rechecked for evaluation, HR Edit for proposals/retries; salary separately requires SALARY. Lists/counts/export use the same people scope.
- **Input:** same filters as list.
- **Returns:** Matching scoped Excel workbook without unauthorized salary data.
- **What it does:** Matching scoped Excel workbook without unauthorized salary data.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **2026-12-12:** a Review column (Training / Probation).
- **2026-12-13:** a column per rating criterion and the average.

### `probationReviews.start`
- **HTTP:** `POST /api/rpc/probationReviews/start` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; manager ESS or Probation reviews View/Edit as appropriate.
- **Scope:** Manager relationship in ESS or PROBATION_REVIEWS scope; original/current manager rechecked for evaluation, HR Edit for proposals/retries; salary separately requires SALARY. Lists/counts/export use the same people scope.
- **Input:** { employeeCode }.
- **Returns:** Idempotently opened employee/cycle review; only unevaluated manager assignments may be refreshed.
- **What it does:** Idempotently opened employee/cycle review; only unevaluated manager assignments may be refreshed.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **2026-12-12:** opens the cycle the employee is in now - training for a trainee, else probation.

### `probationReviews.get`
- **HTTP:** `POST /api/rpc/probationReviews/get` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; manager ESS or Probation reviews View/Edit as appropriate.
- **Scope:** Manager relationship in ESS or PROBATION_REVIEWS scope; original/current manager rechecked for evaluation, HR Edit for proposals/retries; salary separately requires SALARY. Lists/counts/export use the same people scope.
- **Input:** { id } or { approvalRequestId }.
- **Returns:** Review facts, visible evaluation/proposal/salary, eligible company/shared confirmation templates and available controls.
- **What it does:** Review facts, visible evaluation/proposal/salary, eligible company/shared confirmation templates and available controls.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **Employment stages (approved by the user 2026-12-12):** each review has a `stage`: `TRAINING` (a trainee's, due on the
  planned training end - kind `TRAINING_REVIEW`, its own approval chain; `CONFIRM` = move into probation) or `PROBATION` (as
  before, kind `PROBATION_REVIEW`). A trainee is not "probation due" until moved.
  Also returns `stage`, `salaryFrom`, `probationEndDate` (a training move's planned probation end), `stageStart` (the first day of
  the stage reviewed) and `plannedPay` {annualCtc, performancePayAnnual, currency, lines} | null - the planned pay of the stage it
  moves into, with the salary access only; confirmation letter templates only for a probation review.
- **2026-12-12/13:** also `pfApplicable`, `epsMember`, `uan` (only with IDs, bank & statutory View - else null), `uanGiven`,
  `canEnterUan`, `needsPf` (an approved move into probation whose PF details are not recorded yet), `canRecordPf`; for such a
  move `pfNow` {applicable, hasUan} and `epsByRule` {member, reason} | null (with the salary access only - the reason tells the
  PF wages against the ceiling).
- **2026-12-13:** also `ratings` [{criterion, score}] (in the criteria's order) and `averageRating` (one decimal) | null - seen by
  whoever sees the review. Also `salaryKind` {joiningType, employmentType, workforceCategory} - the kind of employee the new
  salary is for (a training review's move makes them `PERMANENT`), so the proposal can work its breakup out (again) from the
  salary structure (`organization.salaryStructures.calculate`) - "Recalculate from CTC" after a rule change; no salary figure.

### `probationReviews.evaluate`
- **HTTP:** `POST /api/rpc/probationReviews/evaluate` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; manager ESS or Probation reviews View/Edit as appropriate.
- **Scope:** Manager relationship in ESS or PROBATION_REVIEWS scope; original/current manager rechecked for evaluation, HR Edit for proposals/retries; salary separately requires SALARY. Lists/counts/export use the same people scope.
- **Input:** { id, recommendation: CONFIRM | EXTEND | SEPARATE, notes (10..4000) }.
- **Returns:** Saved current manager evaluation, before an approval proposal.
- **What it does:** Saved current manager evaluation, before an approval proposal.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **Ratings (the user, 2026-12-13):** input also `ratings: [{ criterion, score: 1-10 }]` - every criterion once
  (JOB_KNOWLEDGE, QUALITY_OF_WORK, PRODUCTIVITY, LEARNING_ABILITY, INITIATIVE, TEAMWORK, COMMUNICATION, DEPENDABILITY,
  ATTENDANCE_PUNCTUALITY, CONDUCT_SAFETY), else `400`; replaced with each evaluation.

### `probationReviews.propose`
- **HTTP:** `POST /api/rpc/probationReviews/propose` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; manager ESS or Probation reviews View/Edit as appropriate.
- **Scope:** Manager relationship in ESS or PROBATION_REVIEWS scope; original/current manager rechecked for evaluation, HR Edit for proposals/retries; salary separately requires SALARY. Lists/counts/export use the same people scope.
- **Input:** { id, outcome, notes (10..4000), effectiveFrom, extendedUntil?, templateId?, salary?: { annualCtc, performancePayAnnual, currency, lines: [{ salaryComponentId, monthlyAmount }], salaryStructureId? (recorded only when the lines are exactly what it gives; carried to the salary when applied - 2026-12-19) } }.
- **Returns:** Existing approval request for a non-self reviewed proposal; confirmation requires template, extension requires a later end; salary requires Salary Edit.
- **What it does:** Existing approval request for a non-self reviewed proposal; confirmation requires template, extension requires a later end; salary requires Salary Edit.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **Employment stages (approved by the user 2026-12-12):** each review has a `stage`: `TRAINING` (a trainee's, due on the
  planned training end - kind `TRAINING_REVIEW`, its own approval chain; `CONFIRM` = move into probation) or `PROBATION` (as
  before, kind `PROBATION_REVIEW`). A trainee is not "probation due" until moved.
  Input also `probationEndDate?` (a training move only, required - after `effectiveFrom`) and `salaryFrom?` (with a salary: the
  day the new salary starts - not after `effectiveFrom`, not before the stage's first day, after the latest saved salary;
  earlier than `effectiveFrom` = arrears paid by the next pay run). A training move needs no letter template (`400` if given); a
  confirmation still does. The new salary is at least the salary in force (`400`). Applying a training move sets the probation
  start and end, makes the employee Permanent on the job timeline from `effectiveFrom` and saves the salary with reason
  `PROBATION_START`; extending training moves the planned probation end by as much.
- **A training move's PF:** not part of the proposal (the user, 2026-12-13) - recorded after the approval with
  `probationReviews.recordPf`; a new proposal clears any.

### `probationReviews.retry`
- **HTTP:** `POST /api/rpc/probationReviews/retry` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; manager ESS or Probation reviews View/Edit as appropriate.
- **Scope:** Manager relationship in ESS or PROBATION_REVIEWS scope; original/current manager rechecked for evaluation, HR Edit for proposals/retries; salary separately requires SALARY. Lists/counts/export use the same people scope.
- **Input:** { id }.
- **Returns:** Retry of an approved due application or unique confirmation-letter issuance; changed cycle/placement/salary pauses application.
- **What it does:** Retry of an approved due application or unique confirmation-letter issuance; changed cycle/placement/salary pauses application.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.
- **2026-12-12:** also applies an approved training review (no letter).


### `probationReviews.recordPf`
- **HTTP:** `POST /api/rpc/probationReviews/recordPf` · **Code:** `backend/src/modules/probation-reviews/`
- **Access:** Logged in; Probation reviews Edit covering the employee, never one's own; a UAN also Employee · IDs, bank &
  statutory Edit covering them (checked in the service).
- **Scope:** the review found within the PROBATION_REVIEWS scope (or its approval's people) - else `404`; then Edit as above (`403`).
- **Input:** `{ id, pf: { applicable: boolean, uan?: 12 digits, epsMember: boolean | null } }`.
- **Returns:** the review, as `probationReviews.get`.
- **What it does:** the user, 2026-12-13 - HR records the PF details of a move into probation AFTER its approval, for the
  approved employee only (a rejected move asks for none): PF from the move or not; the UAN when known (else recorded later on
  the PF & ESIC tab - PF is deducted meanwhile and deposited once it comes: Statutory deposits' "Number received - ready to
  deposit"); EPS - `null` = by the EPS rule (`payrollService.epsMembershipFor` on the move's salary). Once only; applied at once
  when the move has applied, else with the move (PF on, the EPS decision, the UAN).
- **Errors:** `400` invalid input, or the EPS rule cannot say (no PF wage ceiling in force - choose) · `403` no Edit, one's own,
  or a UAN without IDs, bank & statutory Edit · `404` not found or outside scope · `409` not an approved move into probation,
  already recorded, another employee's UAN or a different UAN already recorded.

### `overtime.setup`
- **HTTP:** `POST /api/rpc/overtime/setup` · **Code:** `backend/src/modules/overtime/`
- **Access:** OVERTIME View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require OVERTIME covering a whole company; registers/export use OVERTIME people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** none.
- **Returns:** Permitted whole-company choices and applicable policy-form master options.
- **What it does:** Permitted whole-company choices and applicable policy-form master options.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `overtime.policy`
- **HTTP:** `POST /api/rpc/overtime/policy` · **Code:** `backend/src/modules/overtime/`
- **Access:** OVERTIME View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require OVERTIME covering a whole company; registers/export use OVERTIME people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { companyId }.
- **Returns:** Current versioned policy or explicit unconfigured state.
- **What it does:** Current versioned policy or explicit unconfigured state.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `overtime.savePolicy`
- **HTTP:** `POST /api/rpc/overtime/savePolicy` · **Code:** `backend/src/modules/overtime/`
- **Access:** OVERTIME View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require OVERTIME covering a whole company; registers/export use OVERTIME people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { companyId, expectedVersion, effectiveFrom, isEnabled, employmentTypes[], workforceCategories[], minimumMinutes, roundingMinutes, maximumMinutes, decisionHours, onBreach: WAIT | EXPIRE | AUTO_REJECT, allowPay, allowCompOff, basisComponentId: number|null, monthlyHours: number|null, multiplier: number|null, earningComponentId: number|null, minutesPerDay: number|null, expiryDays: number|null }.
- **Returns:** New audited dated policy version; no business defaults, stale expectedVersion rejected, effective date not after today or before previous version. Disabling prevents new claims while approved amounts remain owed.
- **What it does:** New audited dated policy version; no business defaults, stale expectedVersion rejected, effective date not after today or before previous version. Disabling prevents new claims while approved amounts remain owed.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `overtime.preview`
- **HTTP:** `POST /api/rpc/overtime/preview` · **Code:** `backend/src/modules/overtime/`
- **Access:** Employee self-service.
- **Scope:** Own authenticated employee only; no employee id accepted.
- **Input:** { workDate }.
- **Returns:** Recorded workday punch/shift eligibility and dated explicit policy; cannot substitute for attendance facts.
- **What it does:** Recorded workday punch/shift eligibility and dated explicit policy; cannot substitute for attendance facts. Time approved on a regularization / on-duty request never counts (the user, 2026-12-16): a day that has any is counted from the machines' punches alone, and needs a real in and out punch.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `overtime.submit`
- **HTTP:** `POST /api/rpc/overtime/submit` · **Code:** `backend/src/modules/overtime/`
- **Access:** Employee self-service.
- **Scope:** Own authenticated employee only; no employee id accepted.
- **Input:** { workDate, minutes, outcome: PAY | COMP_OFF, reason (10..1000) }.
- **Returns:** Raised approval request with frozen policy; encashment reserves days while pending/returned. Final approval alone freezes money/ledger outcome.
- **What it does:** Raised approval request with frozen policy; encashment reserves days while pending/returned. Final approval alone freezes money/ledger outcome.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `overtime.get`
- **HTTP:** `POST /api/rpc/overtime/get` · **Code:** `backend/src/modules/overtime/`
- **Access:** OVERTIME View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require OVERTIME covering a whole company; registers/export use OVERTIME people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { approvalRequestId }.
- **Returns:** Visible request facts, approval link and authorized controls; salary amounts masked without Salary View.
- **What it does:** Visible request facts, approval link and authorized controls; salary amounts masked without Salary View.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `overtime.list`
- **HTTP:** `POST /api/rpc/overtime/list` · **Code:** `backend/src/modules/overtime/`
- **Access:** OVERTIME View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require OVERTIME covering a whole company; registers/export use OVERTIME people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { from, to, companyId? }.
- **Returns:** Scoped requests for the period, with amounts separately permission-gated.
- **What it does:** Scoped requests for the period, with amounts separately permission-gated.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `overtime.export`
- **HTTP:** `POST /api/rpc/overtime/export` · **Code:** `backend/src/modules/overtime/`
- **Access:** OVERTIME View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require OVERTIME covering a whole company; registers/export use OVERTIME people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { from, to, companyId? }.
- **Returns:** Excel with exactly the list scope, date/company filters and amount masking.
- **What it does:** Excel with exactly the list scope, date/company filters and amount masking.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.setup`
- **HTTP:** `POST /api/rpc/leave/benefits/setup` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** LEAVE_ENCASHMENT View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require LEAVE_ENCASHMENT covering a whole company; registers/export use LEAVE_ENCASHMENT people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** none.
- **Returns:** Permitted whole-company choices and applicable policy-form master options.
- **What it does:** Permitted whole-company choices and applicable policy-form master options.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.policies`
- **HTTP:** `POST /api/rpc/leave/benefits/policies` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** LEAVE_ENCASHMENT View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require LEAVE_ENCASHMENT covering a whole company; registers/export use LEAVE_ENCASHMENT people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { companyId }.
- **Returns:** Current versioned leave-type policies for the permitted company.
- **What it does:** Current versioned leave-type policies for the permitted company.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.savePolicy`
- **HTTP:** `POST /api/rpc/leave/benefits/savePolicy` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** LEAVE_ENCASHMENT View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require LEAVE_ENCASHMENT covering a whole company; registers/export use LEAVE_ENCASHMENT people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { companyId, expectedVersion, effectiveFrom, isEnabled, leaveTypeId, maximumDays, retainedDays, yearlyDays, basisComponentId, monthlyDays, earningComponentId }.
- **Returns:** New audited dated policy version; no business defaults, stale expectedVersion rejected, effective date not after today or before previous version. Disabling prevents new claims while approved amounts remain owed.
- **What it does:** New audited dated policy version; no business defaults, stale expectedVersion rejected, effective date not after today or before previous version. Disabling prevents new claims while approved amounts remain owed.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.options`
- **HTTP:** `POST /api/rpc/leave/benefits/options` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** Employee self-service.
- **Scope:** Own authenticated employee only; no employee id accepted.
- **Input:** none.
- **Returns:** Own eligible leave balances and enabled policy options.
- **What it does:** Own eligible leave balances and enabled policy options.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.submit`
- **HTTP:** `POST /api/rpc/leave/benefits/submit` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** Employee self-service.
- **Scope:** Own authenticated employee only; no employee id accepted.
- **Input:** { leaveTypeId, days (positive half-days), effectiveDate (today), reason (10..1000) }.
- **Returns:** Raised approval request with frozen policy; encashment reserves days while pending/returned. Final approval alone freezes money/ledger outcome.
- **What it does:** Raised approval request with frozen policy; encashment reserves days while pending/returned. Final approval alone freezes money/ledger outcome.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.get`
- **HTTP:** `POST /api/rpc/leave/benefits/get` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** LEAVE_ENCASHMENT View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require LEAVE_ENCASHMENT covering a whole company; registers/export use LEAVE_ENCASHMENT people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { approvalRequestId }.
- **Returns:** Visible request facts, approval link and authorized controls; salary amounts masked without Salary View.
- **What it does:** Visible request facts, approval link and authorized controls; salary amounts masked without Salary View.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.list`
- **HTTP:** `POST /api/rpc/leave/benefits/list` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** LEAVE_ENCASHMENT View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require LEAVE_ENCASHMENT covering a whole company; registers/export use LEAVE_ENCASHMENT people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { from, to, companyId? }.
- **Returns:** Scoped requests for the period, with amounts separately permission-gated.
- **What it does:** Scoped requests for the period, with amounts separately permission-gated.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.export`
- **HTTP:** `POST /api/rpc/leave/benefits/export` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** LEAVE_ENCASHMENT View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require LEAVE_ENCASHMENT covering a whole company; registers/export use LEAVE_ENCASHMENT people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { from, to, companyId? }.
- **Returns:** Excel with exactly the list scope, date/company filters and amount masking.
- **What it does:** Excel with exactly the list scope, date/company filters and amount masking.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

### `leave.benefits.transferOptions`
- **HTTP:** `POST /api/rpc/leave/benefits/transferOptions` · **Code:** `backend/src/modules/leave/benefits/`
- **Access:** LEAVE_ENCASHMENT View/Edit for policy saves, or own/approval-participant access for requests.
- **Scope:** Policy settings require LEAVE_ENCASHMENT covering a whole company; registers/export use LEAVE_ENCASHMENT people scope or own ESS identity. One request additionally permits authorized approval participants. Salary values require separate SALARY View; transfer options require scoped job-change/Leave authority.
- **Input:** { employeeCode }.
- **Returns:** Source-company leave balances and explicit full carry allocations to prepare a company transfer; pending/unpaid benefits prevent a move.
- **What it does:** Source-company leave balances and explicit full carry allocations to prepare a company transfer; pending/unpaid benefits prevent a move.
- **Errors:** `400` invalid input or business-rule violation; `403` insufficient change permission; `404` missing or outside scope; `409` stale/closed/changed business state.

Company document ownership (2026-12-01): offers, employee letters, probation and payslip pickers plus final writers accept only the recipient/run company’s templates or shared templates. Existing stored PDFs remain unchanged.

### `payroll.payslips.release`
- **HTTP:** `POST /api/rpc/payroll/payslips/release` · **Code:** `backend/src/modules/payroll/payslips/`
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the run's company.
- **Scope:** run found with whole-company Payroll scope (NOT_FOUND outside); Edit over the whole company (FORBIDDEN).
- **Input:** `{ runId, templateId }`, positive ints; strict.
- **Returns:** `{ released: true }`.
- **Does:** once, on a FINALISED run: records the template and who released them when (`PayrollRun.payslipTemplateId /
  payslipsReleasedAt / ById`). The job then makes, stores and e-mails each payslip within minutes (a template retired
  after the release is still used for that run). Before release, the selected layout must contain exactly one Earnings and deductions block and a Net pay field; stored PDFs and user template bodies are never automatically rewritten.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; BAD_REQUEST not an active payslip template or missing/duplicated required financial content; CONFLICT not final, or
  already released.
- **Classification snapshots:** CONFLICT for any unverified run line; background rendering also refuses such lines. Stored PDFs and their downloads are unchanged.


### `payroll.payslips.download`
- **HTTP:** `POST /api/rpc/payroll/payslips/download` · **Code:** `backend/src/modules/payroll/payslips/`
- **Access:** Payroll: View, plus Salary View covering the whole company (checked in the service).
- **Scope:** run found with whole-company Payroll scope (NOT_FOUND outside); Salary View covering the whole company
  (FORBIDDEN otherwise).
- **Input:** `{ runId, personId }`, positive ints; strict.
- **Returns:** the stored PDF `Payslip <Mon yyyy> <code>.pdf` exactly as it was made.
- **Errors:** UNAUTHORIZED, FORBIDDEN; NOT_FOUND outside the scope, not released, or not made yet.


### `payroll.payslips.downloadMine`
- **HTTP:** `POST /api/rpc/payroll/payslips/downloadMine` · **Code:** `backend/src/modules/payroll/payslips/`
- **Access:** any logged-in employee (`authedProcedure`), in either portal.
- **Scope:** own record - the payslip must be the logged-in employee's, from a released run (anyone else's: NOT_FOUND).
- **Input:** `{ id: positive int }` (the payslip); strict.
- **Returns:** the stored PDF `Payslip <Mon yyyy> <code>.pdf`.
- **Errors:** UNAUTHORIZED; NOT_FOUND.

## Payroll stage 6 slice 2 — salary payments (2026-11-28)

Approved by the user 2026-11-28: the "Payroll payments" area (apart from preparing the payroll); batches of one company
(bank transfer, cheques, cash) of people of its approved (FINALISED) runs - made up (OPEN), sent, each payment paid with the
day and the bank's reference or returned with its reason, closed once nothing waits; holds; the owed list worked out from
these rows. Each person's net pay as the run worked it out; at most one payment of a person in a batch or paid at a time
(a partial unique index); the salary account copied onto the payment (number encrypted). Nobody acts on their own payment
(adding, taking out, holding, releasing, marking it paid or returned on its own); a batch-wide step (sent, paid, given up)
covers everyone in it. Every API: the batch / run / person is found through its company with whole-company Payroll payments
scope (`wholeCompanyScopeOf`) - outside it NOT_FOUND or an empty list; changes need Edit over that whole company.


### `payroll.payslips.mine`
- **HTTP:** `POST /api/rpc/payroll/payslips/mine` · **Code:** `backend/src/modules/payroll/payslips/`
- **Access:** logged-in employee including retained access (`retainedEmployeeProcedure`).
- **Scope:** own record - only `context.user.employeeId`'s, never an id from the request.
- **Input:** optional `{ breakdown: boolean }`. No employee or run selector.
- **Returns:** `[{ personId, id (the payslip - null while it is being made), payMonth, payFrom, payTo, company { code,
  name }, employeeCode (their code in that run), madeAt }]` - every run whose payslips are released and that paid them,
  newest month first. With breakdown requested, a generated slip also returns `breakdown` as rows of
  `{ name, kind, amount }` for saved earnings and nonzero deductions, including arrears labels. Null if not
  requested, still generating or any line lacks a saved classification.
- **Errors:** UNAUTHORIZED.

Document branding update (2026-12-01): `letterTemplates.preview` accepts optional nullable `companyId` for a new
company-owned preview. It needs Letter templates View covering that whole company, and an existing template cannot
preview as a different owner. Company-owned previews use actual company name/address/logo and synthetic person values.
LOI/offer/employee letter and salary-slip renderers use company identity as a default header; custom template headers
override it. `company_address` is available in all letter kinds. Public template company metadata never exposes storage
keys. Company-bound template readiness accepts the owner's logo in place of a custom header; footer/signature are still
required for letters. At issuance a shared template resolves the actual target company. Existing stored PDFs are retained.


## Payroll stage 7 — loans and advances (2026-12-02)

Approved by the user 2026-12-02 (`LoanType`, `EmployeeLoan`, `LoanRecovery`, `LoanPause`, `PayrollRunLine.loanId`,
`SalaryComponent.loanRole`, the statutory parameters `LOAN_BENCHMARK_RATE` / `LOAN_BENEFIT_EXEMPT_LIMIT`, approval kind
LOAN; 2026-12-03: approval kind LOAN_WRITE_OFF and `EmployeeLoan.writeOffRequestId / writeOffReason`). Five kinds as loan types HR sets up (reducing balance, flat interest, no interest, salary advance, travel advance),
each with its interest rate and eligibility settings - no number in code, none seeded. An employee asks in self-service (HR
may ask for an employee); the approval service decides (kind LOAN, feature LOANS; the starting chain, as for a
write-off: reporting manager, then HOD - changeable on Approval rules). Approved, it is paid out with salary (a
pay-run line on the "Loan paid out" component - never wages) or outside payroll (HR records the day and bank reference).
Then "Work out pay" takes each month's instalment (principal on the type's recovery component, interest on the "Loan
interest" component) unless the month is paused. Loan recoveries fit within the statutory deduction allowance after
other deductions. Any unpaid principal stays owed, and a cheap loan's taxable benefit counts in TDS. A final settlement
uses the remaining allowance for loan balances before notice recovery.
The ledger (`LoanRecovery`) is written when the run is approved (`payroll.send`'s last approval), never before; the balance
is always the amount less the ledger. Managing a loan needs Payroll Edit over the employee's whole company; nobody manages
their own; a loan request is seen and withdrawn with Payroll over the borrower's whole company (never a plant-level row).
Code: `backend/src/modules/loans/`.

### `loans.types`
- **HTTP:** `POST /api/rpc/loans/types` · **Code:** `backend/src/modules/loans/`
- **Access:** any logged-in employee; `includeInactive: true` needs Payroll: View.
- **Scope:** not limited by data access (one list for every company - HR's settings, no people's records).
- **Input:** `{ includeInactive?: boolean }`; strict.
- **Returns:** `[{ id, name, method: REDUCING_BALANCE | FLAT | NO_INTEREST | SALARY_ADVANCE | TRAVEL_ADVANCE,
  interestRatePercent, minServiceMonths, maxInstalments, maxOpen, maxInstalmentPercentOfGross, taxableBenefit, isActive,
  recoveryComponent { id, name } }]` by name.
- **Does:** the kinds an employee may ask for (the apply form), or every type with its settings (the Loan types tab).
- **Errors:** UNAUTHORIZED, FORBIDDEN (`includeInactive` without Payroll View), BAD_REQUEST.

### `loans.typeSetup`
- **HTTP:** `POST /api/rpc/loans/typeSetup` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: View.
- **Scope:** not limited by data access (shared settings); `canEdit` only with Payroll Edit over every company.
- **Input:** none.
- **Returns:** `{ recoveryComponents [{ id, name }] (deductions marked "Loan recovery"), hasInterestComponent,
  hasDisbursalComponent, canEdit }`.
- **Errors:** UNAUTHORIZED, FORBIDDEN.

### `loans.saveType`
- **HTTP:** `POST /api/rpc/loans/saveType` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: Edit.
- **Scope:** shared by every company - needs Payroll Edit for **all companies** (`assertGroupWide`, 403).
- **Input:** `{ id?: positive int (change that type), name (2-80, unique), method, interestRatePercent (0-100, 3 decimals; 0
  unless the method charges interest), minServiceMonths (0-600), maxInstalments (1-360), maxOpen (1-20),
  maxInstalmentPercentOfGross (>0-100), recoveryComponentId (a deduction with loanRole RECOVERY), taxableBenefit, isActive }`;
  strict.
- **Returns:** the type.
- **Does:** HR's lending settings. A loan already given keeps the rate it was given with.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST (wrong component, interest on a kind without it, interest with no "Loan
  interest" component), CONFLICT name taken.

### `loans.preview`
- **HTTP:** `POST /api/rpc/loans/preview` · **Code:** `backend/src/modules/loans/`
- **Access:** any logged-in employee for their own (Employee self-service only - `assertSelfService`); with `employeeCode`
  Payroll: Edit.
- **Scope:** one's own record; for another employee they must be in a company the caller covers in full with Payroll
  (outside = NOT_FOUND) at Edit (`assertWholeSlice`).
- **Input:** `{ loanTypeId, amount (>0, 2 decimals), instalments (1-360), employeeCode? }`; strict.
- **Returns:** `{ type { id, name, method, interestRatePercent }, instalment (whole rupees), totalInterest, months,
  lastInstalment, eligible, refusals: string[] }`.
- **Does:** works the terms out from the type and checks its settings against the employee: months of service, how many of
  the type are open (asked, approved or running), the instalment against the monthly gross in force, a leaving date.
- **Errors:** UNAUTHORIZED, FORBIDDEN (own in the role portal), NOT_FOUND, BAD_REQUEST.

### `loans.apply`
- **HTTP:** `POST /api/rpc/loans/apply` · **Code:** `backend/src/modules/loans/`
- **Access / Scope:** as `loans.preview`.
- **Scope:** one's own record in self-service, or an employee of a company covered in full with Payroll Edit (outside =
  NOT_FOUND).
- **Input:** `{ loanTypeId, amount, instalments, firstRecoveryMonth (first day of a month, not in the past), reason (2-500),
  employeeCode? }`; strict.
- **Returns:** the loan (as `loans.get`).
- **Does:** in one transaction: eligibility enforced (refused with the reasons), the rate and instalment taken from the
  type, an approval request raised (kind LOAN - "<type> · ₹amount · N instalments"), the loan REQUESTED and to be paid with
  salary. Approved -> APPROVED; rejected / withdrawn -> REJECTED / CANCELLED.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST (not eligible, a past month), CONFLICT (no approver - held).

### `loans.mine`
- **HTTP:** `POST /api/rpc/loans/mine` · **Code:** `backend/src/modules/loans/`
- **Access:** any logged-in employee, both portals.
- **Scope:** one's own record - the logged-in employee's loans only.
- **Input:** none.
- **Returns:** `[loan]` newest first - each as `loans.get` without `own` / `canManage`.
- **Errors:** UNAUTHORIZED.

### `loans.list`
- **HTTP:** `POST /api/rpc/loans/list` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: View.
- **Scope:** `wholeCompanyScopeOf(viewer, PAYROLL)` applied to the borrower inside the repository's AND (list, total and
  the counts by status); a plant-level row or another company: nothing.
- **Input:** `{ companyId?, status?, search? (code / name, max 100), page (default 1), pageSize (1-200, default 50) }`; strict.
- **Returns:** `{ items: [loan], total, counts { <status>: n }, companies [{ id, code, name, canEdit }] }`.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `loans.get`
- **HTTP:** `POST /api/rpc/loans/get` · **Code:** `backend/src/modules/loans/`
- **Access:** any logged-in employee.
- **Scope:** one's own loan; or the borrower's company covered in full with Payroll View; or a request the caller takes
  part in approving - the loan asked for, or its write-off (`approvalsService.canSeeRequest`; a reporting manager or HOD
  has no Payroll access) - anything else NOT_FOUND.
- **Input:** `{ id: positive int }`; strict.
- **Returns:** `{ id, employee { employeeCode, name }, company, type { id, name, method }, amount, interestRatePercent,
  instalments, instalment, firstRecoveryMonth, status: REQUESTED | APPROVED | ACTIVE | CLOSED | REJECTED | CANCELLED |
  WRITTEN_OFF, reason, disbursalMode: WITH_SALARY | OUTSIDE_PAYROLL, disbursedOn, disbursementReference, disbursedBy,
  disbursedInRun { id, payMonth, approved } | null, sourceReference, writeOff { requestId, reason, status } | null (a
  write-off asked for), repaid, interestPaid, outstanding, approval { requestId,
  status, held, step } | null, askedOn, askedBy, recoveries [{ id, kind: OPENING | INSTALMENT | PREPAYMENT | SETTLEMENT |
  WRITE_OFF, principal, interest, payMonth | null, recoveredOn, reference, note, by, at }], pauses [{ payMonth, reason, by }],
  schedule [{ payMonth, principal, interest, balance }] (what is still to come, at most 120 rows), own, canManage }`.
- **Errors:** UNAUTHORIZED, NOT_FOUND, BAD_REQUEST.

### `loans.forApproval`
- **HTTP:** `POST /api/rpc/loans/forApproval` · **Code:** `backend/src/modules/loans/`
- **Access:** any logged-in employee.
- **Scope:** as `loans.get`: one's own loan, the borrower's company covered in full with Payroll View, or a request the
  caller takes part in approving - anything else NOT_FOUND.
- **Input:** `{ approvalRequestId: positive int }`; strict.
- **Returns:** the loan (as `loans.get`).
- **Does:** what an approver sees of a loan request - or of a request to write a loan off - on the Approvals page.
- **Errors:** UNAUTHORIZED, NOT_FOUND, BAD_REQUEST.

### `loans.setMode`
- **HTTP:** `POST /api/rpc/loans/setMode` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the borrower's company.
- **Scope:** the loan's borrower in a company covered in full (outside = NOT_FOUND; View only = FORBIDDEN); never one's own
  loan (FORBIDDEN).
- **Input:** `{ id, disbursalMode: WITH_SALARY | OUTSIDE_PAYROLL }`; strict.
- **Returns:** the loan.
- **Does:** an APPROVED loan only; a draft pay run that held it for its pay-out lets go of it.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST; CONFLICT not approved / paid out, or a run paying it out is
  waiting for approval.

### `loans.disburse`
- **HTTP:** `POST /api/rpc/loans/disburse` · **Code:** `backend/src/modules/loans/`
- **Access / Scope:** as `loans.setMode`.
- **Scope:** the borrower's company covered in full with Payroll Edit; never one's own loan.
- **Input:** `{ id, disbursedOn: a calendar day (00:00 UTC), not in the future, reference (2-100) }`; strict.
- **Returns:** the loan.
- **Does:** an APPROVED loan set to OUTSIDE_PAYROLL becomes ACTIVE with the day, the bank reference and who recorded it.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT (not approved, or set to "with salary").

### `loans.cancel`
- **HTTP:** `POST /api/rpc/loans/cancel` · **Code:** `backend/src/modules/loans/`
- **Access / Scope:** as `loans.setMode`.
- **Scope:** the borrower's company covered in full with Payroll Edit; never one's own loan.
- **Input:** `{ id }`; strict.
- **Returns:** the loan.
- **Does:** an APPROVED loan not paid out is CANCELLED (one still waiting for approval is withdrawn on Approvals).
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT.

### `loans.pause`
- **HTTP:** `POST /api/rpc/loans/pause` · **Code:** `backend/src/modules/loans/`
- **Access / Scope:** as `loans.setMode`.
- **Scope:** the borrower's company covered in full with Payroll Edit; never one's own loan.
- **Input:** `{ id, payMonth (first day of a month, not past), reason (2-300) }`; strict.
- **Returns:** the loan.
- **Does:** no instalment is taken in that pay month (an approved or running loan); the loan ends a month later.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT (already paused, not approved / running, or a pay
  run waiting for approval holds the loan's instalment - also for `loans.prepay`).

### `loans.unpause`
- **HTTP:** `POST /api/rpc/loans/unpause` · **Code:** `backend/src/modules/loans/`
- **Access / Scope:** as `loans.setMode`.
- **Scope:** the borrower's company covered in full with Payroll Edit; never one's own loan.
- **Input:** `{ id, payMonth }`; strict.
- **Returns:** the loan.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND (also: that month is not paused).

### `loans.prepay`
- **HTTP:** `POST /api/rpc/loans/prepay` · **Code:** `backend/src/modules/loans/`
- **Access / Scope:** as `loans.setMode`.
- **Scope:** the borrower's company covered in full with Payroll Edit; never one's own loan.
- **Input:** `{ id, amount (>0, at most what is owed), recoveredOn: a calendar day (00:00 UTC), not in the future, reference (2-100), note? }`;
  strict.
- **Returns:** the loan.
- **Does:** a PREPAYMENT ledger row (principal); CLOSED when nothing is owed any more. A running loan only.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT.

### `loans.writeOff`
- **HTTP:** `POST /api/rpc/loans/writeOff` · **Code:** `backend/src/modules/loans/`
- **Access / Scope:** as `loans.setMode`.
- **Scope:** the borrower's company covered in full with Payroll Edit; never one's own loan.
- **Input:** `{ id, note (2-500 - why) }`; strict.
- **Returns:** the loan.
- **Does:** asks to give up what is still owed (the user, 2026-12-03: through the approval service): raises a request of
  kind LOAN_WRITE_OFF (its own chain; summary "Write off <type> · ₹owed still owed") and keeps it with the reason on the
  loan, which carries on running. On the last approval what is owed at that moment becomes a WRITE_OFF ledger row (the
  reason as its note) and the loan WRITTEN_OFF - that approval is refused (CONFLICT) while a pay run waiting for approval
  takes the loan's instalment; a loan repaid in full meanwhile is left as it is. Rejected or withdrawn: the request is
  taken off the loan, nothing changes. A running loan only, one write-off request at a time.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, CONFLICT (not running, nothing owed, a write-off waiting already, no
  approver - held).

### `loans.bringOver`
- **HTTP:** `POST /api/rpc/loans/bringOver` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the employee's company.
- **Scope:** the employee in a company covered in full with Payroll (outside = NOT_FOUND); never one's own.
- **Input:** `{ employeeCode, loanTypeId, amount, instalments, instalment (whole rupees), interestRatePercent (0-100),
  alreadyRepaid (>= 0, below the amount), repaidUpTo: a calendar day (00:00 UTC), firstRecoveryMonth, sourceReference (2-100, once per
  employee), reason }`; strict.
- **Returns:** the loan.
- **Does:** a loan already running in SAP / greytHR at the cut-over: ACTIVE at once (no approval, no eligibility check),
  with what was repaid there as its OPENING ledger row.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT (that reference is brought over already - a
  loan taken back with `loans.takeBack` does not count).

### `loans.sheetRead`
- **HTTP:** `POST /api/rpc/loans/sheetRead` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: Edit.
- **Scope:** not limited by data access - it reads only the uploaded file's headings and counts, and the loan types
  (one list for every company); nobody is looked up.
- **Input:** `{ file: .xlsx up to 5 MB, sheet? }`; strict.
- **Returns:** `{ sheets, sheet, headingRow, rows, columns: [{ index, heading, filled, numeric, suggested }], loanTypes:
  [{ id, name, method, interestRatePercent }], maxRows }`.
- **Does:** the cut-over (the user, 2026-12-09): the old system's list of running loans, read as it is by column
  position. Only the employee number, name, loan reference and loan type are suggested from their headings - the
  amounts are for HR to say.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST the file cannot be read.

### `loans.sheetCheck`
- **HTTP:** `POST /api/rpc/loans/sheetCheck` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: Edit.
- **Scope:** row by row, `loans.bringOver`'s rule (one copy, `mayBringOver`): the borrower's company covered in full
  with Payroll Edit, never the viewer's own loan. A number of someone outside that reads exactly as a number nobody has,
  is never named, and the loan's reference is not shown.
- **Input:** `{ file, sheet?, loanTypeId?, repaidUpTo?: a day, firstRecoveryMonth?: a month - each typed once for the
  whole sheet unless the sheet has a column for it; reason: 2-500; columns: [{ index, use: 'EMPLOYEE_CODE' |
  'EMPLOYEE_NAME' | 'REFERENCE' | 'LOAN_TYPE' | 'AMOUNT' | 'INSTALMENTS' | 'INSTALMENT' | 'INTEREST_RATE' |
  'ALREADY_REPAID' | 'REPAID_UP_TO' | 'FIRST_RECOVERY_MONTH' | 'IGNORE' }] (1-500), save?: boolean }`; strict.
- **Returns:** `{ sheet, rows, fileProblems, counts: { ready, same, skipped, problems }, matchedByNumber, rateFromType,
  totals: { amount, alreadyRepaid, owed } (of the loans to bring over), items: up to 2,000 rows that are not simply
  loaded [{ rowNumber, typed, reference, employee | null, outcome: 'SAME' | 'SKIPPED' | 'PROBLEM', notes }],
  itemsLeftOut, saved: number | null }`.
- **Does:** each row makes what `loans.bringOver` makes - a running loan with what was repaid elsewhere as its OPENING
  ledger row - under the same figure rules (one copy, `broughtOverRefusal`). The loan's reference must be a column: it
  tells a loan already brought over (SAME) from a new one, and is never made up. The loan type is matched by its name;
  without a rate column each loan takes its type's own rate (`rateFromType`). A percentage cell reads as the number
  shown (6% = 6); a day is a date cell or text that reads one way (30-Nov-2026, 2026-11-30 - never 05/06/2026); a month
  is a date cell or "Nov 2026". With `save`: all the rows that can be loaded in one transaction, or nothing while the
  columns or any row are to correct. The file is not kept.
- **Errors:** UNAUTHORIZED, FORBIDDEN; BAD_REQUEST an unreadable file, no rows, more than 5,000 rows.

### `loans.sheetReport`
- **HTTP:** `POST /api/rpc/loans/sheetReport` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: Edit.
- **Scope:** as `loans.sheetCheck`.
- **Input:** as `loans.sheetCheck`, without `save`.
- **Returns:** an Excel file `loans-brought-over-check...xlsx`: every row with what loading it would do and why.
- **Does:** the whole check. No amounts on it.
- **Errors:** as `loans.sheetCheck`; BAD_REQUEST also while the columns are still to say.

### `loans.takeBack`
- **HTTP:** `POST /api/rpc/loans/takeBack` · **Code:** `backend/src/modules/loans/`
- **Access:** Payroll: Edit, plus `assertWholeSlice` for the borrower's company.
- **Scope:** the loan's borrower in a company covered in full with Payroll (outside = NOT_FOUND); never one's own loan.
- **Input:** `{ id, reason: 2-300 }`; strict.
- **Returns:** the loan.
- **Does:** takes back a loan brought over by mistake (the user, 2026-12-09): only a loan with a source reference,
  ACTIVE, with no ledger row other than its OPENING one (no instalment, early payment or settlement here), no write-off
  waiting and no pay run waiting for approval that takes its instalment. Nothing is deleted - the loan becomes CANCELLED
  with the reason written at the end of its own reason, its opening row stays, and its reference may be brought over
  again. A draft run that already took its instalment drops it the next time its pay is worked out.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND; CONFLICT not a brought-over loan, not running, something already
  recovered, a write-off or a sent pay run waiting.

## Exit workflow and assets batch (2026-12-02)

Resignation/separation approval, clearance and post-clearance HR closure are distinct. Feedback is available after approval and never gates payroll. Role ownership is shared/group or company-overridden; role assignment scopes can cover all or selected companies. All ids are positive integers unless explicitly nullable.

### `assets.setup`
- **HTTP:** `POST /api/rpc/assets/setup` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets View.
- **Scope:** Visible whole-plant/company stock slices; role/category definitions contain no employee records.
- **Input:** none.
- **Returns:** companies/plants with write/configuration flags, applicable categories with managing role/canManage, role definitions and group-configuration flag.
- **Behaviour:** Supplies authorised pickers. Shared categories can be used across selected/all companies through normal role scopes.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.list`
- **HTTP:** `POST /api/rpc/assets/list` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets View.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {companyId?,plantId?,categoryId?,categoryCodes?:string[] (<=10, upper-cased),search?:string<=100,view:ALL|STOCK|ASSIGNED|LEAVING|REPAIRS|LOST|RETIRED (ALL),page:int>=1 (1)}. categoryCodes (2026-12-17): only units whose category has one of these codes, a company's own category too - what a joining task that hands over a unit offers (view STOCK).
- **Returns:** 25 scoped units, total/page and service-state summary.
- **Behaviour:** Searches tags, serial, brand/model and current holder. Units derive availability from real custody and physical state. Summary shares scope/company/plant/category/search; view narrows rows and export. No invented stock counters.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.get`
- **HTTP:** `POST /api/rpc/assets/get` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets View.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id,historyPage?:int>=1 (1),maintenancePage?:int>=1 (1)}.
- **Returns:** unit, minimal current holder, canEdit, paginated custody/maintenance (25 each), totals/pages, actors as names/codes.
- **Behaviour:** Returns complete navigable history. Storage keys stay private; maintenance cost is asset expenditure, not employee salary.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.save`
- **HTTP:** `POST /api/rpc/assets/save` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id?,expectedUpdatedAt?:Date (required on edit),companyId,plantId,categoryId,assetTag:string1..80,serialNumber:string<=100|null,description:string<=1000|null,brand:string<=100|null,model:string<=150|null,purchasedOn:calendarDate|null,warrantyUntil:calendarDate|null,condition:GOOD|DAMAGED|UNKNOWN}.
- **Returns:** saved public unit.
- **Behaviour:** Creates one physical unit. Validates active plant/category, both old/new store authority, permanent issued tag and stale revisions. Assigned units cannot change store/category. Damaged registration opens repair; unknown condition requires inspection before issue.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.saveCategory`
- **HTTP:** `POST /api/rpc/assets/saveCategory` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Whole owner company via assertWholeSlice; shared companyId=null requires assertGroupWide. Naming an owner never grants its holders data access.
- **Input:** {id?,expectedUpdatedAt?:Date (required on edit),companyId:number|null,code:string1..30,name:string1..100,managingRoleId,returnRequired:boolean,clearanceStage:IT|ADMIN|null,acknowledgementRequired:boolean,isActive:boolean}.
- **Returns:** saved category.
- **Behaviour:** Returnable category requires a recovery stage. Owner role needs Assets Edit. Ownership cannot move; return rules cannot change after any custody exists. Locked optimistic update preserves history.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.assignees`
- **HTTP:** `POST /api/rpc/assets/assignees` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Employee picker intersects ASSETS Edit employee placement; minimal code/name only.
- **Input:** {search:string2..100}.
- **Returns:** up to 30 employee code/name options.
- **Behaviour:** Finds active/on-notice staff. Issue rechecks employment and placement under lock.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.issue`
- **HTTP:** `POST /api/rpc/assets/issue` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope. Employee allocations additionally need ASSETS Edit over the recipient placement.
- **Input:** {id:assetId,employeeCode?:string1..30,thirdPartyName?:string2..150,thirdPartyOrg?:string<=150,note?:string3..2000}; exactly one employee or identified third party.
- **Returns:** refreshed asset detail.
- **Behaviour:** Only inspected-good, serviceable, unassigned units can issue. One open-holder database constraint and locks prevent double issue. Records actual actor; changes reopen an active exit’s signed clearance.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.recordReturn`
- **HTTP:** `POST /api/rpc/assets/recordReturn` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:assignmentId,condition:GOOD|DAMAGED|MISSING,note:string3..2000}.
- **Returns:** refreshed asset detail.
- **Behaviour:** GOOD physical receipt closes custody; DAMAGED closes custody and opens repair. MISSING retains custody and marks LOST, never available. Resolves loss only on physical recovery. Reopens affected exit reviews while preserving prior signatures.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.logMaintenance`
- **HTTP:** `POST /api/rpc/assets/logMaintenance` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:assetId,kind:SCHEDULED|INCIDENT|DAMAGE|LOSS,description:string3..2000,scheduledFor:calendarDate|null}.
- **Returns:** refreshed asset detail.
- **Behaviour:** Records repair/loss and removes unit from availability. A missing unit cannot be presented as physically in repair.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.resolveMaintenance`
- **HTTP:** `POST /api/rpc/assets/resolveMaintenance` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:maintenanceId,resolution:string3..2000,cost:number0..999999999|null,currency:three uppercase letters|null,outcome:IN_SERVICE|RETIRED}; cost/currency supplied together.
- **Returns:** refreshed asset detail.
- **Behaviour:** Requires physical custody closed and loss recovered. Other unresolved repairs keep the unit unavailable. Resolving the final repair records good inspection or retirement.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.recover`
- **HTTP:** `POST /api/rpc/assets/recover` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:assetId,condition:GOOD|DAMAGED,note:string3..2000}.
- **Returns:** refreshed asset detail.
- **Behaviour:** Explicit physical recovery after Finance closed missing custody. Requires LOST with no open holder; resolves loss, records inspection, and retains a repair if damaged. Does not alter the earlier Finance decision.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.own`
- **HTTP:** `POST /api/rpc/assets/own` · **Code:** `backend/src/modules/assets/`
- **Access:** Employee self-service.
- **Scope:** Not limited by role data access: session employee only, no employee input.
- **Input:** none.
- **Returns:** latest 200 own issue/return receipts and receipt capability. Current assignments include serialNumber, condition and warrantyUntil. These fields are null after return or write-off.
- **Behaviour:** Employee can see actual recorded returns and current responsibility, but cannot self-declare equipment returned.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.acknowledge`
- **HTTP:** `POST /api/rpc/assets/acknowledge` · **Code:** `backend/src/modules/assets/`
- **Access:** Employee self-service.
- **Scope:** Own open custody from session employeeId; refused in role portal.
- **Input:** {id:assignmentId}.
- **Returns:** own receipts.
- **Behaviour:** Records acknowledgement once; closed custody cannot be acknowledged.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.image`
- **HTTP:** `POST /api/rpc/assets/image` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets View.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:assetId}.
- **Returns:** stored PNG/JPEG File.
- **Behaviour:** Authorises the unit before reading its product photo. Never exposes a storage key.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.uploadImage`
- **HTTP:** `POST /api/rpc/assets/uploadImage` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:assetId,file:PNG/JPEG<=4MB,sourceUrl?:https URL}.
- **Returns:** refreshed asset detail.
- **Behaviour:** Validates actual bytes, stores under readable asset tag, then reauthorises under asset lock. Keeps prior files for recovery.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.removeImage`
- **HTTP:** `POST /api/rpc/assets/removeImage` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:assetId}.
- **Returns:** refreshed asset detail.
- **Behaviour:** Clears the selected image/source under lock; old stored file is retained.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.imageSuggestions`
- **HTTP:** `POST /api/rpc/assets/imageSuggestions` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Not limited by employee data access: external product catalogue search only, no people records or stock identifiers.
- **Input:** {query:string3..160}.
- **Returns:** eligible title, thumbnail URL, source URL and licence.
- **Behaviour:** Queries official Wikimedia Commons API; only public-domain/CC0 PNG/JPEG results are offered. IT must verify exact model. Network failure gives upload fallback.
- **Errors:** UNAUTHORIZED; FORBIDDEN; BAD_REQUEST; SERVICE_UNAVAILABLE when external lookup fails.

### `assets.selectImage`
- **HTTP:** `POST /api/rpc/assets/selectImage` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets Edit.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** {id:assetId,title:string starting File:,<=300}.
- **Returns:** refreshed asset detail.
- **Behaviour:** Rechecks Commons metadata/licence, permits only Commons/upload hosts, rejects redirects/oversized downloads, validates file bytes and stores locally with source. No arbitrary URL fetch or automatic brand guessing.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `assets.export`
- **HTTP:** `POST /api/rpc/assets/export` · **Code:** `backend/src/modules/assets/`
- **Access:** Assets View.
- **Scope:** Active-role ASSETS at the owning company/whole plant; department-only rows do not grant store access. Writes also require the category managing role (or active Super Admin). Historical custody pages retain their original owning-store scope.
- **Input:** same filters as assets.list.
- **Returns:** Excel register with Review notes.
- **Behaviour:** Same view/search/scope as list, up to 20,000 units. Readable tag/serial/company/plant/category/brand/model/state/holder/code/LWD/issue/warranty columns; no private HR feedback or salary.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.subjects`
- **HTTP:** `POST /api/rpc/separations/subjects` · **Code:** `backend/src/modules/separations/`
- **Access:** Terminations Edit.
- **Scope:** Intersection of EXIT_TERMINATIONS Edit and EXIT_MANAGEMENT Edit over active/on-notice employees.
- **Input:** {search:string2..100}.
- **Returns:** up to 30 minimal code/name choices.
- **Behaviour:** Finds candidates for an HR-initiated termination, without granting profile access.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.terminate`
- **HTTP:** `POST /api/rpc/separations/terminate` · **Code:** `backend/src/modules/separations/`
- **Access:** Terminations Edit and Exit management Edit.
- **Scope:** Non-self employee within both areas’ Edit scopes.
- **Input:** {employeeCode,requestedLwd:calendarDate,reason:string10..2000}.
- **Returns:** new case.
- **Behaviour:** Requires explicitly entered terminationApprovalRequired policy. Authorised HR confirms directly only when configured false; otherwise TERMINATION uses its configured role/area approval chain. On approval sets ON_NOTICE/LWD, snapshots clearance and questionnaire; no money calculation.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.clearance`
- **HTTP:** `POST /api/rpc/separations/clearance` · **Code:** `backend/src/modules/separations/`
- **Access:** Authenticated, including retained own access.
- **Scope:** Known case: own employee, scoped EXIT_MANAGEMENT View, linked approval participant, or configured clearance role with EXIT_CLEARANCE View covering the subject. No private feedback answers or salary figures.
- **Input:** {id:caseId}.
- **Returns:** stage-relevant outstanding equipment, recovery decisions and action flags.
- **Behaviour:** Own/HR can follow recovery facts; stage owners see their stage, Finance its referrals. Monetary assessments/Finance notes are restricted to configured Finance. Feedback answers never appear here.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.referAsset`
- **HTTP:** `POST /api/rpc/separations/referAsset` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit clearance Edit.
- **Scope:** Non-self, active configured stage role plus EXIT_CLEARANCE Edit covering the subject. Subject advisory lock serializes custody and signatures; prior stages must be assessed.
- **Input:** {id:caseId,assignmentId,note:string10..2000,proposedAmount:number0..999999999|null,currency:3-uppercase|null}; amount/currency together.
- **Returns:** refreshed clearance.
- **Behaviour:** Only actual recorded missing or returned-damaged custody for this employee can be referred by its IT/Admin stage owner; equipment still in normal use is not silently labelled lost. Records proposed assessment; does not deduct pay.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.resolveFinance`
- **HTTP:** `POST /api/rpc/separations/resolveFinance` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit clearance Edit.
- **Scope:** Non-self, active configured stage role plus EXIT_CLEARANCE Edit covering the subject. Subject advisory lock serializes custody and signatures; prior stages must be assessed. Configured FINANCE lane only.
- **Input:** {id:caseId,resolutionId,outcome:RECOVERED|RECOVERY_ACCEPTED|WAIVED,amount:number0..999999999|null,currency:3-uppercase|null,note:string10..2000}; accepted recovery requires amount/currency.
- **Returns:** refreshed clearance.
- **Behaviour:** RECOVERED requires physical receipt. Accepted/waived recovery closes financial custody without pretending return; missing unit stays LOST. Does not collect money or create wage deduction. Finance cannot sign until all recovery assessments have outcomes.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.reopenClearance`
- **HTTP:** `POST /api/rpc/separations/reopenClearance` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management Edit.
- **Scope:** Non-self case within EXIT_MANAGEMENT Edit; subject lock and no HR-finalised case.
- **Input:** {id:caseId,note:string10..2000}.
- **Returns:** refreshed case.
- **Behaviour:** Restarts signed/current clearance rounds with reason, retaining previous decisions. Earlier stage readiness continues to gate every signature.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.applyPolicy`
- **HTTP:** `POST /api/rpc/separations/applyPolicy` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management Edit.
- **Scope:** Non-self case within EXIT_MANAGEMENT Edit.
- **Input:** {id:caseId,note:string10..2000}.
- **Returns:** refreshed case.
- **Behaviour:** Explicitly replaces only unrouted pending clearance checks with current effective policy. Refused after any clearance request has routed or HR finalised; preserves audit reason.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.requestWaiver`
- **HTTP:** `POST /api/rpc/separations/requestWaiver` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management Edit.
- **Scope:** Non-self submitted resignation within EXIT_MANAGEMENT Edit, resolved recorded notice.
- **Input:** {id:caseId,days:int1..732,reason:string10..2000}.
- **Returns:** refreshed case.
- **Behaviour:** Raises separate NOTICE_WAIVER approval. Days must exactly match calendar shortfall; encrypted submission binds case/date/days. Approval alone applies waiver. A date with a waiver cannot silently change on resubmission; withdraw/file afresh. No automatic notice deduction.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.finalise`
- **HTTP:** `POST /api/rpc/separations/finalise` · **Code:** `backend/src/modules/separations/`
- **Access:** Exit management Edit.
- **Scope:** Non-self subject covered by EXIT_MANAGEMENT Edit, active configured HR finaliser role (or active Super Admin).
- **Input:** {id:caseId,note:string10..2000}.
- **Returns:** refreshed case.
- **Behaviour:** After approved LWD, all required signatures and recovery outcomes, records HR administrative closure. Independent of feedback or payment. F&F reuses Payroll and cannot be sent for a case until HR finalisation.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.interviews.inbox`
- **HTTP:** `POST /api/rpc/separations/interviews/inbox` · **Code:** `backend/src/modules/separations/interviews/`
- **Access:** Exit interviews View.
- **Scope:** Active frozen reviewer role and EXIT_INTERVIEWS View DataScope; repository filters both.
- **Input:** none.
- **Returns:** latest 200 questionnaire metadata rows with minimal employee identity/company/LWD/status.
- **Behaviour:** Private reviewer workspace. Draft answers are never listed.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.interviews.questions`
- **HTTP:** `POST /api/rpc/separations/interviews/questions` · **Code:** `backend/src/modules/separations/interviews/`
- **Access:** Exit interviews Edit.
- **Scope:** Shared null owner requires group-wide EXIT_INTERVIEWS Edit; company requires whole-company Edit.
- **Input:** {companyId:number|null}.
- **Returns:** shared/company question definitions.
- **Behaviour:** Company code overrides shared matching code; this is configuration, not employee feedback.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.interviews.saveQuestion`
- **HTTP:** `POST /api/rpc/separations/interviews/saveQuestion` · **Code:** `backend/src/modules/separations/interviews/`
- **Access:** Exit interviews Edit.
- **Scope:** Same whole-owner/group setting rule as interviews.questions; no ownership moves.
- **Input:** {id?,companyId:number|null,code:string1..40,prompt:string5..1000,answerKind:TEXT|CHOICE|RATING,options:string[]<=20,minRating:int0..10|null,maxRating:int1..10|null,isRequired:boolean,displayOrder:int0..1000,isActive:boolean}.
- **Returns:** saved question.
- **Behaviour:** Choices need distinct options; rating needs ordered bounds. Approved exits freeze exact questions/reviewer role. Existing answers and questionnaires do not change.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.interviews.get`
- **HTTP:** `POST /api/rpc/separations/interviews/get` · **Code:** `backend/src/modules/separations/interviews/`
- **Access:** Authenticated, including retained own access.
- **Scope:** Session employee for their own questionnaire; otherwise exact frozen reviewer role with EXIT_INTERVIEWS scope over the subject. Generic HR, manager, IT, Admin and Finance access does not reveal answers.
- **Input:** {id:caseId}.
- **Returns:** snapshot questions, permitted answers, status, own/canReview and private HR note for reviewer.
- **Behaviour:** Draft answers only to employee. Submitted answers to scoped designated reviewers. Employee does not see internal HR note. Encrypted storage and generic-history hiding apply.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.interviews.save`
- **HTTP:** `POST /api/rpc/separations/interviews/save` · **Code:** `backend/src/modules/separations/interviews/`
- **Access:** Employee self-service, including retained own access.
- **Scope:** Session employee for their own questionnaire; otherwise exact frozen reviewer role with EXIT_INTERVIEWS scope over the subject. Generic HR, manager, IT, Admin and Finance access does not reveal answers. Only own branch writes.
- **Input:** {id:caseId,answers:Record<questionCode,string<=5000|number>,submit:boolean}.
- **Returns:** refreshed own questionnaire.
- **Behaviour:** Validates snapshot text/choices/rating, unknown codes and submission-required answers. Drafts stay private. Submit freezes answers; feedback never blocks pay or clearance.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.interviews.decline`
- **HTTP:** `POST /api/rpc/separations/interviews/decline` · **Code:** `backend/src/modules/separations/interviews/`
- **Access:** Employee self-service, including retained own access.
- **Scope:** Own questionnaire only; no employee id input.
- **Input:** {id:caseId}.
- **Returns:** refreshed questionnaire.
- **Behaviour:** Voluntary decline before submission clears draft answers and records actor/time. Does not block clearance/payment.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `separations.interviews.review`
- **HTTP:** `POST /api/rpc/separations/interviews/review` · **Code:** `backend/src/modules/separations/interviews/`
- **Access:** Exit interviews Edit.
- **Scope:** Session employee for their own questionnaire; otherwise exact frozen reviewer role with EXIT_INTERVIEWS scope over the subject. Generic HR, manager, IT, Admin and Finance access does not reveal answers. Non-self designated reviewer with Edit only.
- **Input:** {id:caseId,note:string3..5000}.
- **Returns:** refreshed reviewer questionnaire.
- **Behaviour:** Submitted/declined questionnaire only. Records encrypted HR note and named review; no generic audit-value exposure.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST for invalid input; CONFLICT for changed or ineligible records.

### `canteen.setup`
- **HTTP:** `POST /api/rpc/canteen/setup` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen View.
- **Scope:** Active-role Canteen scope limits visible companies/policies; non-person master pickers are shared. Configuration requires active Super Admin or verified Master and whole-company/group Canteen Edit.
- **Input:** none.
- **Returns:** Companies, department/component pickers, dated policy versions, configuration and original-download capabilities.
- **What it does:** Returns configuration metadata without granting employee or salary access.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.savePolicy`
- **HTTP:** `POST /api/rpc/canteen/savePolicy` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Active Super Admin or verified Master, plus whole target company/group Canteen Edit. Department rules require a company.
- **Input:** companyId:number|null, departmentId:number|null, expectedVersion:int>=0, effectiveFrom:Date, isEnabled:boolean, mode:FULL_COST|DISCOUNT_PERCENT|FREE, discountPercent:0..100|null (paise precision), deductionComponentId:number|null, authorisationReference:string5..2000.
- **Returns:** New immutable policy version.
- **What it does:** Optimistic version guard; dated department override > company > shared default. Paused rules hold unreleased usage. Charged rules require an active monthly deduction without statutory/loan/settlement roles. No defaults are seeded.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.list`
- **HTTP:** `POST /api/rpc/canteen/list` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen View.
- **Scope:** Active-role Canteen View at saved legal placement at consumption, intersected with date/company/department/search filters. Status filters rows; explicitly labelled period summaries precede the status filter.
- **Input:** from:Date, to:Date (up to366days), companyId?:number, departmentId?:number, search?:string<=100, status:ALL|REVIEW|READY|RELEASED|IN_PAYROLL|COLLECTED|FREE=ALL, page:int=1.
- **Returns:** 50 booking rows per page; matching count, first 2,000 release-eligible IDs and total ready count across all matching pages, period cost/discount/charge totals and department summaries.
- **What it does:** India-clock dates; full actual cost less policy support. Unknown costs stay blank. Shows own rows but refuses self correction/release/void. Released values remain frozen.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.export`
- **HTTP:** `POST /api/rpc/canteen/export` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen View.
- **Scope:** Identical legal-placement scope and date/company/department/search/status filters as list.
- **Input:** same filters as canteen.list; page ignored.
- **Returns:** Excel of every matching booking (up to50000).
- **What it does:** Readable employee, legal company/department, meal date, portions, original item-price reference, actual basis, support, charge, policy version and review issue. Unknown amounts remain blank.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.previewImport`
- **HTTP:** `POST /api/rpc/canteen/previewImport` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Every row needs active-role Canteen Edit at its recorded legal placement on the consumption date. Unknown/outside-scope identities are masked and excluded.
- **Input:** file:File (XLSX1..10MB,1..50000rows,62day span), keepDuplicates?:[{rowNumber:int,reason:string10..1000}]<=1000.
- **Returns:** Counts, first100 masked issues, period and reviewToken.
- **What it does:** Exact original18-column layout; no database or file writes. Original Actual Total is charge basis; mismatched totals and missing/unknown placement need correction. Missing actual prices can be retained but not charged automatically. Exact file rows skip; matching cross-file evidence needs explicit keep reason.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.importFile`
- **HTTP:** `POST /api/rpc/canteen/importFile` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Same per-row Canteen Edit and masked exclusions as preview; rechecked in the commit transaction.
- **Input:** same file/keepDuplicates plus reviewToken:64hex.
- **Returns:** Retained import id and added count.
- **What it does:** Review required. Archives original encrypted-source evidence through existing storage, serializes duplicate decisions, refuses stale preview, saves only eligible new bookings. No payroll charge is released by importing.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.exportImportReview`
- **HTTP:** `POST /api/rpc/canteen/exportImportReview` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Same per-row edit rules and masked identity as preview.
- **Input:** same input as previewImport.
- **Returns:** Excel review of every source row.
- **What it does:** Preview only, no writes; every excluded/repeated/missing-price row is represented.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.importHistory`
- **HTTP:** `POST /api/rpc/canteen/importHistory` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen View.
- **Scope:** Own uploads only unless group-wide Canteen View; no employee records.
- **Input:** none.
- **Returns:** Most recent50 retained upload metadata rows.
- **What it does:** File name, retained period, counts and upload date; storage keys are never returned.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.downloadOriginal`
- **HTTP:** `POST /api/rpc/canteen/downloadOriginal` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen View.
- **Scope:** Group-wide Canteen View only, because an original may include multiple companies and outside-scope rows.
- **Input:** id:positive import id.
- **Returns:** Retained original XLSX file.
- **What it does:** Reads retained original without exposing storage path.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.correctPrice`
- **HTTP:** `POST /api/rpc/canteen/correctPrice` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Non-self Canteen Edit at saved legal placement.
- **Input:** id:bookingId, actualUnitPrice:number0..10000000 (two decimals), reason:string10..2000, expectedUpdatedAt:Date.
- **Returns:** Booking id.
- **What it does:** Verified per-portion override with optimistic revision and named actor; original prices remain immutable. Void any active charge first.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.previewRelease`
- **HTTP:** `POST /api/rpc/canteen/previewRelease` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Non-self Canteen Edit for every selected booking; outside ids are not found.
- **Input:** ids:positive booking ids1..2000.
- **Returns:** Count, known actual basis total, employee charge total, first50 items and reviewToken.
- **What it does:** Every source must have a valid applicable policy and reviewed price (or explicit Free); no writes.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.release`
- **HTTP:** `POST /api/rpc/canteen/release` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Identical non-self per-booking Edit as previewRelease, rechecked transactionally.
- **Input:** ids1..2000 plus reviewToken:64hex.
- **Returns:** Released count.
- **What it does:** Freezes policy/basis/charge/currency; unique active revision and stale preview guard. Released amounts remain owed if policy changes or is paused. Zero-charge meals stay visible.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.

### `canteen.voidCharge`
- **HTTP:** `POST /api/rpc/canteen/voidCharge` · **Code:** `backend/src/modules/canteen/`
- **Access:** Canteen Edit.
- **Scope:** Non-self Canteen Edit at saved placement; a reserved source additionally needs whole-company Payroll Edit.
- **Input:** id:bookingId, expectedChargeId:positive charge id, reason:string10..2000.
- **Returns:** voided:true.
- **What it does:** Refuses a stale charge id. Preserves prior revision/reason/actor; releases its reservation. A linked run must remain DRAFT, with computed person lines and acknowledgements invalidated atomically. Sent/finalized sources cannot be voided.
- **Errors:** UNAUTHORIZED; FORBIDDEN; NOT_FOUND outside scope; BAD_REQUEST invalid source/input; CONFLICT stale or ineligible evidence.


Document image safety (2026-12-03): all new PDFs produced by the shared letter renderer (template previews,
offers/LOIs, employee letters/probation and payslips) validate header/footer/signature, default-logo and image-block
bytes before rendering. Damaged/unsupported image data raises BAD_REQUEST through the letter-template service;
stored PDF downloads remain unchanged. Scope/access checks and document ownership remain with their existing APIs.


Hiring approval integration (2026-12-04): approvals.listToDecide/countToDecide/listMine/listDecided/get/export now include HIRING candidate requests under the same identity/placement rules as the dedicated hiring queue; responses add nullable `candidate: {id,name}` alongside employee/company subjects. No salary enters these generic rows. approvals.decide and approvals.sendBack accept optional `expectedStepId` to reject a stale decision screen, including callers using the shared APIs directly. Hiring decisions and returns require the open step ID. Hiring send-back retains encrypted terms; correction/resubmission happens through the scoped candidate-page submit API and creates a fresh reviewed revision. Generic resubmit refuses HIRING to avoid bypassing candidate validation. Shared notices and held-route maintenance apply; mandatory hiring signatures never use fallback or automatic decisions.

Closing a candidate through candidates.close (including expiry jobs) atomically cancels its unfinished shared hiring review; completed signatures remain retained. A concurrent candidate answer/decision is serialized with closing and cannot be overwritten.


## Guest house charges

### `guestHouses.list`
- **HTTP:** `POST /api/rpc/guestHouses/list` · **Code:** `backend/src/modules/guest-houses/`
- **Access:** Guest house: View.
- **Scope:** Active-role Guest house View at the employee's stored legal placement at checkout. Search, status and checkout month narrow that scope. No Salary or Payroll permission or salary data.
- **Input:** Optional search (employee code/name or booking reference), status (ALL, DRAFT, RELEASED, IN_PAYROLL; defaults to ALL), checkout month (first calendar day of the month), page (defaults to 1).
- **Returns:** Up to 50 charges, newest checkout first, with the matching count and INR total across all pages. Each row includes employee code and name, legal placement, reference, stay dates, INR amount, release actor and date, version timestamp, linked payroll month/status, and edit capability within scope.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST.

### `guestHouses.save`
- **HTTP:** `POST /api/rpc/guestHouses/save` · **Code:** `backend/src/modules/guest-houses/`
- **Access:** Guest house: Edit.
- **Scope:** Non-self Guest house Edit at the employee's dated legal placement on checkout. If editing, also requires Edit over the stored old placement. Outside View returns NOT_FOUND.
- **Input:** Employee code, unique booking reference per employee, check-in and checkout dates, positive INR employee deduction to the paisa, and optional existing id and expectedUpdatedAt.
- **Returns:** Charge id.
- **What it does:** Records a charge for a completed stay or edits a draft. Administration enters the approved employee-payable amount from the bill. Duplicate references, stale versions and edits after release conflict.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT.

### `guestHouses.setReleased`
- **HTTP:** `POST /api/rpc/guestHouses/setReleased` · **Code:** `backend/src/modules/guest-houses/`
- **Access:** Guest house: Edit.
- **Scope:** Non-self Guest house Edit at the saved legal placement. Outside View returns NOT_FOUND.
- **Input:** id, expectedUpdatedAt, release (boolean).
- **Returns:** Charge id.
- **What it does:** Releases the reviewed amount to regular India payroll using the active monthly deduction component with code GUEST_HOUSE_DEDUCTION. The component is saved with the release. Withdrawal allows correction until a payroll member reserves the charge.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT for stale, reserved, or unconfigured charges.

### `guestHouses.discard`
- **HTTP:** `POST /api/rpc/guestHouses/discard` · **Code:** `backend/src/modules/guest-houses/`
- **Access:** Guest house: Edit.
- **Scope:** Non-self Guest house Edit at the saved legal placement. Outside View returns NOT_FOUND.
- **Input:** id, expectedUpdatedAt.
- **Returns:** Charge id.
- **What it does:** Removes a draft charge and retains its change history.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT for stale, released or reserved charges.

### `guestHouses.readImport`
- **HTTP:** `POST /api/rpc/guestHouses/readImport` · **Code:** `backend/src/modules/guest-houses/`
- **Access:** Guest house: Edit.
- **Scope:** Parses only the supplied workbook and does not read employee records.
- **Input:** XLSX file up to 5 MB, optional worksheet name.
- **Returns:** Visible worksheets, selected worksheet, header row, row count, populated columns with suggested mappings.
- **What it does:** Reads up to 500 booking rows and 500 columns without saving the workbook.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST for unreadable, empty or oversized sheets.

### `guestHouses.checkImport`
- **HTTP:** `POST /api/rpc/guestHouses/checkImport` · **Code:** `backend/src/modules/guest-houses/`
- **Access:** Guest house: Edit.
- **Scope:** Non-self Edit at each employee's legal placement on checkout. Unknown and outside-View employees receive the same row error. Stored duplicate details are used only inside View at the stored placement.
- **Input:** Same file and worksheet, column mapping by position for employee code, booking reference, check-in, checkout and approved employee-payable amount, optional save flag.
- **Returns:** Mapping errors, per-row outcomes, ready count and INR total, and saved count or null.
- **What it does:** Preview writes nothing. An exact repeat is skipped and a conflicting repeat is an error. Save rechecks under the guest-house source lock and saves all ready rows as drafts in one transaction only if every row passes or is an exact repeat.
- **Errors:** UNAUTHORIZED, FORBIDDEN, BAD_REQUEST for invalid files, with validation and placement errors reported by row.

### `guestHouses.releaseMany`
- **HTTP:** `POST /api/rpc/guestHouses/releaseMany` · **Code:** `backend/src/modules/guest-houses/`
- **Access:** Guest house: Edit.
- **Scope:** Non-self Edit at each draft's saved legal placement. Outside View returns NOT_FOUND.
- **Input:** One to 50 distinct charge ids with expectedUpdatedAt.
- **Returns:** Released count.
- **What it does:** Checks all drafts and the configured deduction component before releasing in one transaction under the guest-house source lock.
- **Errors:** UNAUTHORIZED, FORBIDDEN, NOT_FOUND, BAD_REQUEST, CONFLICT for stale, released, reserved or unconfigured charges.

## announcements (2026-12-16)

Announcements, approved by the user on 2026-12-16: a notice posted by someone with Announcements Edit for a group of
employees, shown in Employee self-service (the home tile and `/ess/announcements`) from its first day to its last;
managed on `/manage/announcements`. Who it is for: audience rows of company -> plant -> department ("all" at any level).
An employee is in the audience when their legal placement or their working placement (OUMIS post, else cost centre with
their own department) fits a row, as they are placed today. Plain text only (links made clickable when shown), files
PDF / JPG / PNG, no approval step, no e-mail. Withdrawn = shown to nobody, kept for the record; nothing is deleted.

### `announcements.mine`
- **HTTP:** `POST /api/rpc/announcements/mine` · **Code:** `backend/src/modules/announcements/`
- **Access:** Logged in (both portals).
- **Scope:** Not limited by data access - the reader's own announcements: those whose audience fits the logged-in employee's own legal or working placement (`employeesService.workPlacesOf`), worked out in the service.
- **Input:** none.
- **Returns:** `{ showing, past }` - each `{ id, title, body, showFrom, showUntil, files: { id, fileName, mimeType, sizeBytes }[], postedBy: { employeeCode, name } }`. `showing`: started by today (India), not ended, not withdrawn, the latest first; `past`: ended in the last 365 days, the latest ended first.
- **What it does:** Lists the announcements addressed to the reader; withdrawn and upcoming ones are never returned.
- **Errors:** `401` not logged in.

### `announcements.file`
- **HTTP:** `POST /api/rpc/announcements/file` · **Code:** `backend/src/modules/announcements/`
- **Access:** Logged in.
- **Scope:** A reader opens the files of an announcement `announcements.mine` returns to them; anyone else needs Announcements View covering every audience row in full (`levelOver`). Otherwise not found.
- **Input:** `id` - the file's id.
- **Returns:** the file (`File`, its uploaded name and detected type).
- **What it does:** Reads the stored file.
- **Errors:** `401`; `404` unknown file, or not the viewer's to open.

### `announcements.list`
- **HTTP:** `POST /api/rpc/announcements/list` · **Code:** `backend/src/modules/announcements/`
- **Access:** Announcements: View.
- **Scope:** Only the announcements whose every audience row the active role's Announcements View covers in full (`levelOver`); the rest are left out (settings shaped like data-access rows, section 8 rule 6).
- **Input:** none.
- **Returns:** each `{ id, title, body, showFrom, showUntil, status: UPCOMING | SHOWING | ENDED | WITHDRAWN, audience: { companyId, plantId, departmentId, company: { code, name } | null, plant: { plantCode, name } | null, department: { name } | null }[], files, postedAt, postedBy, withdrawnAt, withdrawnBy, updatedAt, canChange }`, the latest first day first. `canChange`: not withdrawn and Edit over the whole audience.
- **What it does:** The role portal's list of announcements, also ended and withdrawn ones.
- **Errors:** `401`, `403` no Announcements View.

### `announcements.create`
- **HTTP:** `POST /api/rpc/announcements/create` · **Code:** `backend/src/modules/announcements/`
- **Access:** Announcements: Edit.
- **Scope:** Announcements Edit covering every audience row in full (`levelOver` = Edit; the whole group needs Edit for all companies).
- **Input:** `title` (1-150 characters, trimmed), `body` (1-10,000 characters, plain text), `showFrom` (calendar date, today or later in India), `showUntil` (calendar date on or after `showFrom`, or null = until withdrawn), `audience` (1-20 rows of `{ companyId, plantId, departmentId }`, each id or null = all; a plant only with its company - a plant of that company; repeated rows are saved once).
- **Returns:** `{ id, updatedAt }`.
- **What it does:** Saves the announcement with its audience; it shows from `showFrom`. Posted directly - no approval, no e-mail.
- **Errors:** `400` invalid input or a first day in the past (a plant not of its company / unknown ids: the central foreign-key error); `403` the Edit does not cover the whole audience.

### `announcements.update`
- **HTTP:** `POST /api/rpc/announcements/update` · **Code:** `backend/src/modules/announcements/`
- **Access:** Announcements: Edit.
- **Scope:** Announcements Edit covering the current audience and the new one in full; outside the View: not found.
- **Input:** `id`, `expectedUpdatedAt` (the version the form opened), and the fields of `announcements.create`. A changed first or last day cannot be in the past; an unchanged one may.
- **Returns:** `{ id, updatedAt }`.
- **What it does:** Changes the text, days and audience (the audience rows are replaced only when they changed); the change history keeps the old values.
- **Errors:** `400` invalid input or a changed day in the past; `403` Edit does not cover the old or new audience; `404` unknown or outside the View; `409` withdrawn, or changed by someone else meanwhile.

### `announcements.withdraw`
- **HTTP:** `POST /api/rpc/announcements/withdraw` · **Code:** `backend/src/modules/announcements/`
- **Access:** Announcements: Edit.
- **Scope:** Announcements Edit covering the whole audience; outside the View: not found.
- **Input:** `id`, `expectedUpdatedAt`.
- **Returns:** `{ id }`.
- **What it does:** Records who withdrew it and when; from then on it is shown to nobody and cannot be changed. It stays in `announcements.list` as WITHDRAWN.
- **Errors:** `403`; `404`; `409` already withdrawn or changed meanwhile.

### `announcements.addFile`
- **HTTP:** `POST /api/rpc/announcements/addFile` · **Code:** `backend/src/modules/announcements/`
- **Access:** Announcements: Edit.
- **Scope:** Announcements Edit covering the whole audience; outside the View: not found.
- **Input:** `announcementId`, `file` (non-empty, at most 5 MB; PDF, JPG or PNG detected from its content).
- **Returns:** `{ id }` of the file.
- **What it does:** Stores the file as `announcements/<id>-<title>/FILE/<date>_<random>.<ext>` and attaches it; at most 5 files an announcement.
- **Errors:** `400` empty, too big, another type or a sixth file; `403`; `404`; `409` withdrawn.

### `announcements.removeFile`
- **HTTP:** `POST /api/rpc/announcements/removeFile` · **Code:** `backend/src/modules/announcements/`
- **Access:** Announcements: Edit.
- **Scope:** Announcements Edit covering the whole audience of the file's announcement; outside the View: not found.
- **Input:** `id` - the file's id.
- **Returns:** `{ id }`.
- **What it does:** Takes the file off the announcement; the stored copy is kept for recovery (the change history keeps its key).
- **Errors:** `403`; `404` unknown file or outside the View; `409` withdrawn.

### `masterControl.operations`
- **HTTP:** `POST /api/rpc/masterControl/operations` · **Code:** `backend/src/modules/master-controls/`
- **Access:** Pinned developer account, valid employee session and non-temporary password.
- **Scope:** not limited by data access. Installation operations only.
- **Input:** No input.
- **Returns:** Registered schedules and last execution, latest 30 actions, backup and restore evidence, current maintenance deadline, migration-name alignment and integration configuration. Backup fingerprints and server locations are omitted.
- **What it does:** Compares scheduled activity and migration history. No business data reads outside historical action actors.
- **Errors:** 400 invalid input, 401 unauthenticated, 403 unavailable session or missing password confirmation, 404 non-owner, 409 conflicting action state.

### `masterControl.incidents`
- **HTTP:** `POST /api/rpc/masterControl/incidents` · **Code:** `backend/src/modules/master-controls/`
- **Access:** Pinned developer account, valid employee session and non-temporary password.
- **Scope:** not limited by data access. Installation operations only.
- **Input:** Strict object with page (1–10000) and state (OPEN, ACKNOWLEDGED, RESOLVED or ALL).
- **Returns:** Up to 15 rows, matched count, fixed failure advice and whether the job type supports manual retry.
- **What it does:** Joins failed executions to latest recorded incident decision. Raw server errors stay on the server.
- **Errors:** 400 invalid input, 401 unauthenticated, 403 unavailable session or missing password confirmation, 404 non-owner, 409 conflicting action state.

### `masterControl.queue`
- **HTTP:** `POST /api/rpc/masterControl/queue` · **Code:** `backend/src/modules/master-controls/`
- **Access:** Pinned developer account, valid employee session and non-temporary password.
- **Scope:** not limited by data access. Installation operations only.
- **Input:** Strict object with page (1–10000) and status (ALL, FAILED or PENDING).
- **Returns:** Up to 12 rows and matched count. Each row has ID, state, attempt count, next attempt and creation time.
- **What it does:** Reads retry metadata without addresses, bodies, attachments or raw errors.
- **Errors:** 400 invalid input, 401 unauthenticated, 403 unavailable session or missing password confirmation, 404 non-owner, 409 conflicting action state.

### `masterControl.act`
- **HTTP:** `POST /api/rpc/masterControl/act` · **Code:** `backend/src/modules/master-controls/`
- **Access:** Pinned developer account, valid employee session and non-temporary password.
- **Scope:** not limited by data access. Installation operations only.
- **Input:** Strict discriminated action plus reason (8–240 characters). MAINTENANCE takes minutes (15, 30 or 60). RESUME, ACKNOWLEDGE, RESOLVE, RETRY_JOB and DRILL take positive integer id. RETRY_MAIL also takes attempts (1–4). BACKUP takes only reason.
- **Returns:** Action ID and status.
- **What it does:** Requires recent password confirmation. Serializes owner decisions. Queues backup, disposable restore drill or latest eligible session cleanup retry. Brings forward a still-waiting mail retry. Records maintenance start or resume and incident transitions. Returns CONFLICT on invalid state.
- **Errors:** 400 invalid input, 401 unauthenticated, 403 unavailable session or missing password confirmation, 404 non-owner, 409 conflicting action state.

### `masterControl.checkMail`
- **HTTP:** `POST /api/rpc/masterControl/checkMail` · **Code:** `backend/src/modules/master-controls/`
- **Access:** Pinned developer account, valid employee session and non-temporary password.
- **Scope:** not limited by data access. Installation operations only.
- **Input:** No input.
- **Returns:** Fixed status and timestamp.
- **What it does:** Checks SMTP connection without sending a message. Reports local outbox mode when SMTP is unset.
- **Errors:** 400 invalid input, 401 unauthenticated, 403 unavailable session or missing password confirmation, 404 non-owner, 409 conflicting action state.

### `currency.rate`
- **HTTP:** `POST /api/rpc/currency/rate` · **Code:** `backend/src/modules/currency/`
- **Access:** any logged-in employee.
- **Scope:** not limited by data access - a market rate; it returns no one's records.
- **Input:** `{ from: 3-letter currency, to?: 3-letter currency }` (`to` defaults to `INR`).
- **Returns:** `{ from, to, rate, source: LIVE | LAST_LIVE, asOf }`. Same currency: `rate` 1.
- **What it does:** the live rate for display (the user, 2026-12-22 - as the CRM converts). Fetches
  `https://open.er-api.com/v6/latest/<from>`, caches a live answer for 6 hours. If the feed fails, uses the last live
  rate this process saw (`LAST_LIVE`). If there is none, refuses - never a rate of 1. Salary screens show the contract
  amount and this INR equivalent beside it. Saved salaries, letters, opening-salary loads and payroll are unchanged:
  amounts stay in the contract currency, are never added across currencies, and an India run still pays INR only.
- **Errors:** `400` invalid input · `401` · `503 SERVICE_UNAVAILABLE` the rate is not available.


## Travel budgets

### `travelBudgets.options`

- **HTTP:** `/api/rpc/travelBudgets/options`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Logged in
- **Scope:** Own employee record
- **Input:** None
- **Returns / behaviour:** The caller’s saved domestic and international entitlement levels, allowed travel months, regions and domestic policy cities.
- **Errors:** Validation errors for invalid inputs.

### `travelBudgets.estimate`

- **HTTP:** `/api/rpc/travelBudgets/estimate`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Employee self-service
- **Scope:** Only the caller’s entitlement levels
- **Input:** The travel budget object described under save
- **Returns / behaviour:** Calculate visible cost totals and the maximum advance without saving.
- **Errors:** Validation errors for invalid inputs.

### `travelBudgets.getLevels`

- **HTTP:** `/api/rpc/travelBudgets/getLevels`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Travel budgets: View
- **Scope:** Employee’s legal placement covered by the active role’s Travel budgets View
- **Input:** employeeCode: nonempty string, at most 40 characters
- **Returns / behaviour:** Look up the saved entitlement levels of an employee by code.
- **Errors:** NOT_FOUND outside access or if the requested record or file is missing.

### `travelBudgets.mine`

- **HTTP:** `/api/rpc/travelBudgets/mine`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Employee self-service
- **Scope:** Own employee record only
- **Input:** beforeId: optional positive integer cursor
- **Returns / behaviour:** List the caller’s budgets, including drafts and withdrawn budgets.
- **Errors:** Validation errors for invalid inputs.

### `travelBudgets.list`

- **HTTP:** `/api/rpc/travelBudgets/list`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Travel budgets: View
- **Scope:** Employee’s legal placement covered by active-role Travel budgets View
- **Input:** beforeId: optional positive integer cursor
- **Returns / behaviour:** List budgets in the register, newest first, 50 per page.
- **Errors:** Validation errors for invalid inputs.

### `travelBudgets.get`

- **HTTP:** `/api/rpc/travelBudgets/get`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Logged in
- **Scope:** Owner, active-role Travel budgets View at the employee’s legal placement, or authorised visible approval participant
- **Input:** id: positive budget ID
- **Returns / behaviour:** Open a budget, its costs, status, file metadata and approval reference.
- **Errors:** NOT_FOUND outside access or if the requested record or file is missing.

### `travelBudgets.forApproval`

- **HTTP:** `/api/rpc/travelBudgets/forApproval`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Logged in
- **Scope:** Same as travelBudgets.get
- **Input:** approvalRequestId: positive shared approval ID
- **Returns / behaviour:** Open the budget linked to a shared approval request.
- **Errors:** NOT_FOUND outside access or if the requested record or file is missing.

### `travelBudgets.download`

- **HTTP:** `/api/rpc/travelBudgets/download`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Logged in
- **Scope:** Same as travelBudgets.get
- **Input:** id: positive budget ID
- **Returns / behaviour:** Download the budget’s stored supporting document with its detected MIME type.
- **Errors:** NOT_FOUND outside access or if the requested record or file is missing.

### `travelBudgets.save`

- **HTTP:** `/api/rpc/travelBudgets/save`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Employee self-service
- **Scope:** Creates and changes the authenticated employee’s budgets only
- **Input:** intent: draft or submit. record: optional id and ISO revision. budget: travel type, month, date range, origin, destination, city, region/other, purpose, currency, costs. Costs include legs, conveyance, booking party, accommodation, meals, other costs, advance, reasons and remarks. file: optional PDF/JPG/PNG up to 5 MB. removeAttachment: optional boolean.
- **Returns / behaviour:** Save an owned draft or returned budget, or submit or resubmit it through the shared approval engine.
- **Errors:** Validation errors for invalid inputs. CONFLICT for stale revisions or invalid lifecycle state. BAD_REQUEST for policy violations, CONFLICT for overlapping dates, missing entitlement or routing, and SERVICE_UNAVAILABLE when required exchange rates are unavailable.

### `travelBudgets.discard`

- **HTTP:** `/api/rpc/travelBudgets/discard`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Employee self-service
- **Scope:** Owned draft only
- **Input:** id: positive budget ID, revision: ISO timestamp
- **Returns / behaviour:** Delete a draft opened at the current revision.
- **Errors:** NOT_FOUND outside access or if the requested record or file is missing. CONFLICT for stale revisions or invalid lifecycle state.

### `travelBudgets.withdraw`

- **HTTP:** `/api/rpc/travelBudgets/withdraw`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Employee self-service
- **Scope:** Own pending, returned or approved budget only
- **Input:** id: positive budget ID, revision: ISO timestamp
- **Returns / behaviour:** Withdraw an owned budget and retain its approval history.
- **Errors:** NOT_FOUND outside access or if the requested record or file is missing. CONFLICT for stale revisions or invalid lifecycle state.

### `travelBudgets.setLevels`

- **HTTP:** `/api/rpc/travelBudgets/setLevels`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Travel budgets: Edit
- **Scope:** Another employee at a legal placement covered by the active role’s Travel budgets Edit
- **Input:** employeeCode: nonempty string up to 40 characters. domesticLevel: Dom-A through Dom-F or null. internationalLevel: Int-A through Int-C or null.
- **Returns / behaviour:** Record verified EMS entitlements for an employee.
- **Errors:** NOT_FOUND outside access or if the requested record or file is missing. FORBIDDEN for self-changes or insufficient Edit access.

### `travelBudgets.amendApproved`

- **HTTP:** `/api/rpc/travelBudgets/amendApproved`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Travel budgets Edit with the active role pinned as Travel Admin on the approved request.
- **Scope:** Another employee, covered at their legal placement by the active role.
- **Input:** The same payload as `travelBudgets.save`, with an existing record ID and revision, and intent submit.
- **Returns:** The updated approved budget, preserving the original approval rounds.
- **Errors:** FORBIDDEN outside authority. CONFLICT on revision, entitlement or overlapping trips. BAD_REQUEST for invalid policy values.

### `travelBudgets.reviewCosts`

- **HTTP:** `/api/rpc/travelBudgets/reviewCosts`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** The authorised actor of the current, exact shared approval step.
- **Scope:** The budget attached to that approval, in the same self-service or active scoped role context as Approvals.
- **Input:** Budget ID, ISO revision, exact step ID, save, revert, approve or sendBack. A reason is required for sendBack. Supply the revised budget. Travel type, month, currency and regional approval route are fixed during review.
- **Returns:** The current budget. The policy check, edits and approval decision are saved together.
- **Errors:** NOT_FOUND outside visibility, FORBIDDEN without approval authority, CONFLICT on a changed revision or step, BAD_REQUEST on increases above the submitted amounts, changes that require rerouting, invalid policy values or an invalid reason.

### `travelBudgets.saveBatch`

- **HTTP:** `/api/rpc/travelBudgets/saveBatch`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Employee self-service.
- **Scope:** Creates budgets for the authenticated employee only.
- **Input:** Draft or submit intent and two to twenty items, each with the budget object from `travelBudgets.save` and an optional supporting file. The travel month and type must match across the batch.
- **Returns:** The saved budgets and their approval references, where submitted. Validation and overlapping-date checks are atomic for the batch.
- **Errors:** The conditions of `travelBudgets.save`, and BAD_REQUEST for mixed months or travel types.


### `travelBudgets.approvalQueue`

- **HTTP:** `/api/rpc/travelBudgets/approvalQueue`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Logged in.
- **Scope:** Current permitted steps in the active portal, or the caller's recorded decisions. Expired open steps require the assigned actor and appropriate role coverage.
- **Input:** `tab` Pending Action, Approved, Sent Back, Expired, or Rejected. Optional `from` and `through` (ISO calendar dates for submission in IST). `order` Newest or Oldest (default Newest). `page` positive integer (default 1).
- **Returns:** Total and up to 50 rows with their reference, requester, company, workflow state, submitted date, route and estimate.
- **Errors:** BAD_REQUEST for an invalid date range or a register over 20,000 matching candidate rows.

### `travelBudgets.exportApprovals`

- **HTTP:** `/api/rpc/travelBudgets/exportApprovals`
- **Code:** `backend/src/modules/travel-budgets/exports/`
- **Access:** Logged in.
- **Scope:** Same as travelBudgets.approvalQueue. Exports all matching records in the tab with the same sorting.
- **Input:** Same as travelBudgets.approvalQueue. Pagination is ignored.
- **Returns:** EMS Budget Approvals XLSX with the selected worksheet, 57 columns, numeric formats, action colours and attachment filename.
- **Errors:** Same as the queue, or BAD_REQUEST when the selected tab has no matching budgets.

### `travelBudgets.seaRollup`

- **HTTP:** `/api/rpc/travelBudgets/seaRollup`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** The configured Southeast Asia Reviewer with an eligible login and whole-company reviewer grants.
- **Scope:** Only companies where the caller is the configured, eligible regional reviewer. Own submissions are excluded.
- **Input:** None.
- **Returns:** Month, contributor count, SEATD airfare, hotel and visa totals, the combined INR total and the subset approved by Admin.
- **Errors:** FORBIDDEN outside reviewer authority, CONFLICT without saved exchange-rate evidence, BAD_REQUEST for more than 20,000 source budgets.

### `travelBudgets.reviseApproved`

- **HTTP:** `/api/rpc/travelBudgets/reviseApproved`
- **Code:** `backend/src/modules/travel-budgets/`
- **Access:** Named Travel Admin under the active role pinned to the approval, with Travel Budget Edit.
- **Scope:** Another employee at a legal placement covered by the current role's Travel Budget Edit.
- **Input:** Budget ID, ISO revision, sendBack or reject action, and reason of 3–500 characters.
- **Returns:** Returned or rejected budget. The original approval steps and their actors remain in the trail.
- **Errors:** NOT_FOUND outside visibility, FORBIDDEN outside authority, CONFLICT if the budget changed or is no longer approved.

---

## mailSettings (2026-12-22)

E-mail settings, approved by the user on 2026-12-22 (tables `MailSwitch`, `MailBlockedAddress`, column
`MailRetry.mailKey`, area `EMAIL_SETTINGS`): every kind of e-mail the system sends names its kind (`Mail.kind`, the list
in `backend/src/core/mail/types.ts`) and has a switch on `/manage/email-settings`; the approval service's five notices
(to approve, reminder, held, result, sent back) have one per request type, keyed `<notice>:<feature>`
(`APPROVAL_TO_APPROVE:HIRING`). No saved switch = on. Switched off, an e-mail of that kind is not sent, not saved to the
outbox and not kept for another try; one already waiting is dropped by the worker (`mail.retryFailedMails`), and
switching the kind on again sends nothing that was missed (a reminder's checkpoint is still saved). The sign-in e-mails
(`PASSWORD_RESET_CODE`, `CANDIDATE_CODE`, `NEW_LOGIN`) have no switch. An address on the "never e-mail" list is taken out
of every e-mail's `to` and `cc` (an e-mail left with nobody is not sent); only the sign-in e-mails still reach it. Both
are read in `core/mail` at every send, by the API and the worker alike. An API that reports "e-mailed to" (sending a
letter or the joining form to a candidate, an employee letter, a new login) reports "not e-mailed" with the reason
instead. Nothing else changes: the approval, reminder or letter itself still happens in the app.

### `mailSettings.get`
- **HTTP:** `POST /api/rpc/mailSettings/get` · **Code:** `backend/src/modules/mail-settings/`
- **Access:** E-mail settings: View.
- **Scope:** Not limited by data access to people's records - one set of settings for the whole group, so the area must cover every company (View for all companies); a role limited to a company or plant is refused.
- **Input:** none.
- **Returns:** `{ mayChange, groups: string[], types: { type, group, label, about, alwaysOn, perFeature }[], features: { feature, label }[], switches: { key, enabled, changedAt, changedBy: { employeeCode, name } | null }[], blocked: { id, email, note, addedAt, addedBy: { employeeCode, name } | null }[] }`. `types`: every kind from the list in code, in the page's order; `perFeature` kinds are the approval notices - their switch keys are `<type>:<feature>` for each of `features`. `switches`: only the kinds someone has switched (any other kind is on). `mayChange`: the viewer has Edit for all companies.
- **What it does:** Reads the page: the kinds, the saved switches and the "never e-mail" list.
- **Errors:** `401`; `403` without the area for all companies.

### `mailSettings.setSwitches`
- **HTTP:** `POST /api/rpc/mailSettings/setSwitches` · **Code:** `backend/src/modules/mail-settings/`
- **Access:** E-mail settings: Edit.
- **Scope:** Not limited by data access to people's records - shared by every company: Edit for all companies (`assertGroupWide`).
- **Input:** `keys` - string[], 1 to 100, each a switch key: a kind (`PROBATION_REVIEW_DUE`) or, for an approval notice, `<notice>:<feature>` (`APPROVAL_TO_APPROVE:HIRING`); `enabled` - boolean.
- **Returns:** `{ keys, enabled }`.
- **What it does:** Saves the switch of every key, all of them or none (one transaction). It holds from the next e-mail on, in the API and the worker; an e-mail of a kind switched off that is waiting to be tried again is dropped at its next try.
- **Errors:** `400` an unknown key, a notice without its feature, or a sign-in e-mail (always on) - none is switched; `403`.

### `mailSettings.blockAddress`
- **HTTP:** `POST /api/rpc/mailSettings/blockAddress` · **Code:** `backend/src/modules/mail-settings/`
- **Access:** E-mail settings: Edit.
- **Scope:** Not limited by data access to people's records - shared by every company: Edit for all companies (`assertGroupWide`). The address is typed, never looked up from an employee.
- **Input:** `email` - an e-mail address (trimmed, saved lower case); `note` - string up to 200, optional: why.
- **Returns:** `{ id, email }`.
- **What it does:** Puts the address on the "never e-mail" list: from the next e-mail on it is taken out of every `to` and `cc`, in any letter case. The sign-in e-mails still reach it.
- **Errors:** `400` not an e-mail address; `403`; `409` already on the list.

### `mailSettings.unblockAddress`
- **HTTP:** `POST /api/rpc/mailSettings/unblockAddress` · **Code:** `backend/src/modules/mail-settings/`
- **Access:** E-mail settings: Edit.
- **Scope:** Not limited by data access to people's records - shared by every company: Edit for all companies (`assertGroupWide`).
- **Input:** `id` - the list row's id.
- **Returns:** `{ id, email }`.
- **What it does:** Takes the address off the list (the row is deleted; the change history keeps who and when). It gets e-mails again from then on; what was not sent meanwhile is not sent later.
- **Errors:** `403`; `404` not on the list any more.
