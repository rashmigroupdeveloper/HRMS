# Backlog - things deferred for later

Work we decided **not** to do yet, so nothing is forgotten. Each item says why it waits and what it needs.

**Rules** (also in CLAUDE.md):
- Whenever something is deferred ("later", "when login exists", "ask HR"), add it here in the same change.
- When an item is done, delete it from this file in the same change.

## To build later

- [ ] **Travel budgets in the navbar (2026-12-23).** The Travel budgets menu entries are hidden from the navbar and
  search in both portals. The pages stay at `/ess/travel-budgets`, `/manage/travel-budgets` and the budget-approvals
  routes. **Needs:** put the two menu items back in `AppLayout.tsx` when Travel budgets should appear in the menu
  again.

- [ ] **Tracked duty: the route map and the release (2026-12-29).** Recording is built (`attendance/tracking/`,
  `mobile/Duty.ts`); nobody can see a route yet. **To build:** a read API and page for the route on a Google map -
  Attendance View covering the employee, their reporting managers and the employee - with gaps shown as gaps; the fence
  could then be drawn on the map too. Waits for: a Google Maps key with billing. **Before giving anyone the type:** try it
  on real Android and iPhone builds (screen locked, app closed, no network, phone restarted, battery saver), put the new
  app version on their phones (an older one shows them no punch button), let HR / legal read the changed privacy notice,
  and fill in the stores' location and foreground-service declarations.

- [ ] **Native ESS (2026-12-15).** Wire time-gap drafts to an exact-time contract when available; never send day
  fractions as a substitute. Verify employee sessions, GPS eligibility, leave and salary on real devices with
  authorised test accounts. Add secure PDF/document access, remaining ESS modules and full profile parity (approval
  decisions are in since 2026-12-15). The plan is item 33.

- [ ] **The test database keeps growing (found 2026-12-08).** It is never wiped, every test run adds made-up
  companies and people, and it now holds about 34,000 employees and 15,000 companies. Above 32,767 people five
  "everyone in the group" reads broke (one query carries at most 32,767 values): the attendance people, the group org
  chart, the holiday lists' employee rows and leave's applications of a list of employees - now read some ids at a time
  (`readInBatches` in `#core/db/prisma`) - and the attendance report for a group-wide role, which now says "everyone" as
  a condition. The user chose to fix the reads and
  delete nothing. The attendance jobs' two tests were scoped to their own company on 2026-12-17 (they had passed their
  120 s limit at 22,000 employees - below). Still open: the whole-group tests get slower with every run (the org chart
  and directory tests were at their 30-second limit before they broke) - old test data needs a decision (a script that clears old made-up
  records from the TEST database only would change the "never wiped" rule: the user's call), and any other read of
  everyone will meet the same limit as the pile grows.

The module-by-module inventory from `main`, its intentional exclusions and the method for bringing work into
`hrms-new` are in **item 31** below. Existing numbered items retain the detailed decisions; item 31 links to them.

### Next modules - in the order an employee lives them (decided by the user, 2026-11-16)
After onboarding and the employee's own login / profile (done), the modules follow a regular employee's working life,
one at a time, each planned with the user before it is built (the old HRMS is inspiration only):
1. **Attendance** - marking attendance every day - **done (2026-11-16)**; what is left is item 19
2. **Leave** - applying for leave (leave types, balances, approval by the reporting manager; the holiday calendar is
   attendance's) - **done (2026-11-22, built while the user was away, after the old HRMS's rules)**; what is left is item 29
3. **Regularization / OD** - fixing a missed punch, on-duty outside the office - **done (2026-11-22, with leave)**; what
   is left is item 29
4. **Payroll** - the month-end salary from attendance and leave - **in progress: stages 1 (draft runs) and 2 (people,
   salary copy, inputs) built 2026-11-26; stages 3 (the days and the earnings), 4 (deductions and net pay) and 5
   (approval and finalising) built 2026-11-27; stage 6 slice 1 (salary register, payslips) built 2026-11-27, slice 2
   (salary payments) and slice 3 (statutory deposits) 2026-11-28; stage 7 started with arrears 2026-11-28 and the simple
   final settlement (with run kinds) 2026-11-29, loans and advances 2026-12-02, the tax year part 1 (regime per tax year, declarations, the old regime) 2026-12-04 , part 2 (proofs, HR's review) and part 3 (TDS challans on Statutory deposits) 2026-12-07, part 4 (the quarterly and yearly sheets as plain Excel) 2026-12-08; the cut-over 2026-12-08 to 2026-12-09 (opening salaries, the register comparison and its sign-off, opening tax figures and running loans from a sheet, the monthly inputs sheet, recovery plans, closing a month) - next the payroll compliance pack (item 40, tier B); the bank file, SAP entry and PF /
   ESIC upload files wait for finance's sample files**
5. **Probation / confirmation** - intern -> probation, probation -> confirmed, with or without a salary hike
6. **Promotion and increments** - a promotion with a hike, or a hike alone (salary revisions) - **done through job
   changes and the approval service (2026-11-20)**; what is left is item 24
7. **Resignation / exit** - notice period, clearance, final settlement; then the experience and relieving letters
   (item 5) - the money side is in payroll since 2026-11-29 (a simple final settlement: notice and clearance typed on it);
   scoped policies, ESS resignation submission/withdrawal and shared approval are built (2026-11-30). Remaining:
   notice waivers, clearance decisions, employment/access closure, payroll handoff and letters.

### 0. Old-HRMS features we still lack - the plan (agreed 2026-11-16)
Everything the old HRMS has in the modules built so far, added phase by phase; each phase is proposed (tables and
fields) before it is built. **Phase 1 is done (2026-11-16):** reporting manager, employee codes from a series per
company, "Add employee" / "Edit details", Excel import of existing employees, the directory's Excel export, saved views
and the "Reports to" filter.
- **Phase 2 - change history: done (2026-11-16)** - what is left of it is item 3b.
- **Phase 3 - login and security: done (2026-11-16)** - what is left is in item 3.
- **Phase 4 - access scopes: skipped for now (2026-11-16 - "we will do this later")** - the plan is in item 3a. Its
  "personal details" access area is done: the employee areas were split in four on 2026-11-16 (Employee directory &
  job / personal details / IDs, bank & PF-ESIC / documents, next to Employee · Salary and medical information).
- **Phase 5: built 2026-11-16, decision revised 2026-11-25 & 2026-12-01:** HR still edits canonical profile sections and manages
  documents. Employees submit their own documents for HR review, and (2026-12-01) submit encrypted family/nominee/Form F
  change requests (`employees.profileRequests.*`) through the `FAMILY_NOMINEE_CHANGE` approval workflow. Employees do not
  directly edit canonical family/nominee records. Worker/session cleanup/reminders remain built as before.
- **Phase 6 - onboarding extras: done (2026-11-16); mandatory offer approval added 2026-12-04** (item 2): the
  Letter of Intent before the full offer, joining tasks for other teams (each task given to one person with the
  "Joining tasks" access, My tasks page, morning reminders), and letters to employees (appointment automatically on
  the joining day; confirmation, experience, relieving by HR) - item 5.
- **Phase 7 - skipped for now (2026-11-16 - "leave phase 7, add in the backlog"):** item 15 (offers from an outside
  recruitment system - only if one is used) and item 16 (home pages per role). Both wait here; each is proposed first
  when picked up.

### 2. Hiring approval (shared engine and UI completed 2026-12-04)
- **Approved positions built 2026-12-08:** (shown on screen as "Approved vacancies" since 2026-12-11) HR manually records already-approved vacancies in a dedicated workspace linked from Onboarding, using HRMS masters. Required linkage, separate grade (the designation choices were removed by the user 2026-12-11), annual fixed CTC bounds, headcount reservations and replacement employee ID with frozen old/new comparison are implemented. Selected ATS applications can enter as ordinary drafts (`candidates.ats.draft`); ATS sanctions register automatically using the existing approval reference. No duplicate vacancy approval is introduced.
- HR submits a candidate version for mandatory Reporting Manager, HOD, HR Head and CEO approval. A person on several steps approves once, at the highest; the lower steps are skipped with why (2026-12-18). Review and bulk approval are in **Approvals → Hiring approvals**.
- CEO sign-off unlocks the LOI, online candidate acceptance unlocks the formal offer, and the candidate must accept any formal offer that is issued and sign their joining form. Deployment requires scoped HR Head/CEO role assignments and active letter templates; see [setup](RECRUITMENT_APPROVAL_SETUP.md).
- **Reporting manager (the user, 2026-12-17):** any active employee with a login, in any company or plant. The earlier question (may a manager come from another company or site) is decided.
- **Still open (updated 2026-12-17):** questions for HR: candidates with no e-mail (blue-collar) cannot do online LOI/offer acceptance - is an assisted process needed; should a Reject close the proposal instead of letting HR resubmit it unchanged; does the CEO approve the structured terms only or the exact LOI wording/PDF (the template is chosen after approval).
- Pending from HR: confirm production LOI wording, configure the four-step Hiring / LOI chain and assign production role holders before rollout. No automatic approval or escalation is configured.

- **Review documents, named reviewers, changes keeping their place (built 2026-12-18) - what is left:**
  - The document label (the qualification, what an "Other document" is) is lost at joining: employee documents have no
    label column. Needs the user's approval for `EmployeeDocument.label` before the move can carry it.


### 3. Login and access: what is still missing
- **Done:** employee-code + password login and sessions (2026-11-11); roles as data with View / Edit per area,
  several roles per employee, the "Roles & access" page and the built-in Super Admin; change own password,
  temporary passwords (new login / admin reset), lockout after 5 wrong passwords, giving logins on the page
  (2026-11-12).
- **Done (2026-11-15):** a login for every new joiner on the joining day, e-mailed to the personal e-mail (else HR
  is shown the temporary password once); "Forgot password?" on the sign-in page (a code by e-mail).
- [ ] **Temporary passwords never expire** (noted with the logins in bulk, 2026-12-10 - the user: later). A bulk run
  leaves them in mailboxes until the first sign-in. To propose: a security rule "a temporary password is valid for N
  days" (a new column on the security rules - schema approval), after which the login needs a reset; it would cover
  the single login, the joiner's and an admin reset too.
- **Done (2026-11-16, phase 3):** sign in with the work e-mail too; passwords of 10+ characters, not one of the last 5;
  the password re-entered before changing roles (10 minutes); everyone's sessions on Roles & access and one's own on
  Change password, with "log out"; last login; turning a login off / on; roles x access as Excel.
- **Done (phase 5; status corrected 2026-11-24):** the worker removes expired sessions hourly (item 6). Passwords
  set before 2026-11-16 may be shorter than 10 characters (decided: the rules apply at the next change, nobody is forced).
- **Logins for employees who joined before 2026-11-15, were added with "Add employee" or imported** (as in the old
  HRMS, 2026-11-16: no automatic login): HR gives them one by one on the Roles & access page. **Later:** "give logins"
  to many employees at once (e.g. a whole import), e-mailed in batches.
- **Employee submissions (revised 2026-11-25; family/nominees built 2026-12-01):** own document uploads and self-service
  family/nominee/Form F change requests (`employees.profileRequests.*`) for HR review are built; direct canonical
  editing stays HR-only. This supersedes the 2026-11-16 exclusion for these named submission flows.

### 3a. Data access by company, plant and department (agreed with the user 2026-11-18 - phases 0-5 built)
Compared with the old HRMS (org units, fails open, gaps) and VBMS (company -> plant -> department tree, leaks through
forgotten filters and grant hand-outs) on 2026-11-17. A role says WHAT (areas, View / Edit); data access says WHOSE.
- **Rows per role given to a login** (not per login): company, plant, department - each "all" or one - and View / Edit,
  so one person can be "HR for RML" and "Payroll for the whole group". **Changed 2026-11-23 (the user): one role at a
  time** - the person picks the active role in the account menu, and for an area their level is the lower of that role's
  level and its row level; roles are no longer combined (the old rule took the best over all roles). No rows = nothing
  (own record, own team and own department still work). An employee with no department is covered only by
  "all departments" rows. Super Admin = everything, decided in one place.
- **Records** (employees, candidates and what hangs on them) by their company / plant / department. **Belongs to one
  company** (its holiday lists and their holidays, its details, its plants and their departments): Edit covering what it
  affects. **Shared by all companies** (shifts, default shift, patterns, every-company holiday lists, holiday categories,
  joining task types, master lists, shared letter
  templates, roles, security settings): a role giving that area for All companies at Edit. The whole **Change history**
  page needs All companies; each profile's History tab follows the employee.
- **Enforced:** every read of employees / candidates takes a required data-access filter (scripts / jobs pass an explicit
  "system" one); a record outside your access answers "not found"; a move (plant / department / offer company) needs
  Edit on the old and the new placement; directory counts and tiles count only what you see; people pickers use a
  group-wide code + name search; the offer page's duplicate warning shows employees you cannot see as code + name only;
  every API in the tracker gets a "Scope:" line.
- **Giving access:** Roles & access: Edit with the password re-entered; a role can only be given with rows your own access
  covers for every area of that role; nobody changes their own data access or a Super Admin's.
- **On deploy:** every role already given gets All companies - Edit (nothing changes); new ones start empty.
- **Phases:** 0 plant-department links can be retired + tests (Vitest, a test database); 1 the rows, the rule engine,
  the "Data access" editor per role on a person, `accounts.me`; 2 employees (+ people search, "Scope:" lines, tests);
  3 candidates / onboarding, joining tasks; 4 attendance, change history, the shared-settings rule; 5 HOD (3e).
- **Done (2026-11-18): phases 0-4**, and phase 5 (the HODs - 3e) - every API has its `- **Scope:**` line (`check:api-tracker` requires it); tests in
  `backend/tests/data-access-*.test.ts`. **Still not limited (said so in their Scope lines):** the history of employee
  imports. Punch upload history is now own-source or group-wide View; legacy unplaced codes require group-wide View/Edit (2026-12-03), and new unknown codes are blocked before import.
- **Not clicked through in the browser yet:** the "Data access" rows on Roles & access, the forms offering only what the
  user may choose, the Plant filter on the directory.
- **One role at a time - e-mails still look at every role (2026-11-23):** `accountsService.mailRecipients` /
  `mailRecipientsFor` (reminders, approval and HR notices) pick everyone whom *any* of their roles covers, while the pages
  use only the active role. So someone can be e-mailed about a request they see only after switching to the right role.
  Kept for now (being told is better than missing it). **Later:** say in the e-mail which role to switch to, or decide
  with the user that e-mails follow something else. **Since 2026-11-25 (two portals)** every link in an e-mail
  opens in Employee self-service (a fresh tab has no role): an e-mail to a role holder links to `/manage/...`, which
  shows the "pick a role to open this page" screen with the role picker and comes back to the page.
- **Narrowing goes top-down:** someone can only manage logins whose roles and data access are within their own. After the
  deploy every role covers every company, so the first narrowing of each person must be done by someone with all
  companies (in practice the Super Admin); an HR person narrowed to RML cannot then reset or re-role people still on
  every company.

### 3b. Change history: what is still open
- **Done (2026-11-16, phase 2):** every create / change / delete recorded automatically (`core/audit`, `audit_logs`)
  with old -> new values, who, which API, IP; sign-ins and failed sign-ins; hash chain + "Check integrity"; the
  Change history page and each employee's history on the profile.
- **Who looked at whose data** (the old HRMS had the table but never filled it): reads are not recorded. **Needs:**
  which views count (a profile, a salary, a document download), and a screen for the employee ("who viewed my data").
- **Kept for good** - no clean-up. **Later, if the table grows large:** a retention period (ask HR / legal) and an
  archive that keeps the chain checkable.
- Changes made directly in the database (SQL, outside the app) are not recorded - only the history rows themselves
  are protected by the chain.

### 3d. VBMS sub-departments and department heads
- **Done (2026-11-18):** which departments run at which plant - VBMS's 1,728 links imported (`npm run import:vbms`),
  changed on the Organization page (Plants, "Departments"). **HR to tidy:** VBMS had some departments at every plant
  (PPC, Legal, MIS... even at the Iraq / Morocco offices) - untick the ones that do not really run there.
- **HOD:** built 2026-11-18, redesigned 2026-11-19 - see 3e: the HOD post is the plant-department itself (VBMS's heads on
  10 links were not imported: HR appoints the HODs on the Organization page, Department heads).
- **Later, if needed:** VBMS's 618 sub-departments (e.g. ADMIN > Security, Transport). greytHR's "Department" is often
  this finer level (Casting, Finishing Line) and its DEPTMIS our department (88% of 3,634 employees match by name).
  **Needs:** HR to decide whether employees are placed in a sub-department.
- **Companies without a plant** (e.g. RGRP, Rashmi Group): no offer or employee can be made for them until HR adds a
  plant on the Organization page - plant is required (2026-11-18).

### 3e. HOD posts and appointments (phase 5 of 3a - built 2026-11-18, redesigned with the user 2026-11-19)
- **About 15-20 HODs**, each heading an irregular set of places (the user, 2026-11-19) - so an **HOD post is a
  plant-department**: one company + one of its plants + one department running there (VBMS-style). It exists as soon as
  the department is ticked at the plant (Organization page, Plants) - nothing else to create or keep in step. A
  plant-department with HOD history is retired, never deleted, when unticked. (The first design of 2026-11-18 - posts for
  "every plant" / "every department", HR picking among several fitting posts, the "HOD code" import column, the move
  tool - was replaced before use.)
- **Appointment** = who heads a post **from a moment until a moment** (the end not included; changed with the user
  2026-11-19 - before, from a day to a day, today or earlier only); **one HOD per post at a time** (the database refuses
  overlaps); **a place that has an HOD keeps them** (the user, 2026-12-23 - before, appointing someone ended the HOD then
  at that very moment): Add HOD / Change places name the ticked places that already have an HOD, and Continue appoints
  only to the others - HR ends the HOD there first (End), then appoints; only **Hand over** replaces, at the very moment
  the new one starts. A change takes effect **now**, from a **later day**
  (upcoming - cancelled by ending it before it starts; nothing has to run when it comes) or an **earlier** one (backdating,
  back to the start of the appointment going on - older history never changes). Days and times are **India time
  for every plant** (the user, 2026-11-19 - a plant time zone was tried and removed the same day): a day starts at
  midnight IST, a last day ends at the midnight after it; an optional time for an exact handover. "Who was the HOD
  at 15:00 on 15-05" can always be answered. One person heads any number of places, in any companies.
- **Every employee stores their HOD post** (`employees.hod_post_id`, kept by the user's decision 2026-11-19 - to find the
  HOD directly): their working (OUMIS) post, else the plant-department they are placed in, set whenever they are
  placed (Add employee, Edit details, the joining day, the import) - every employee has a department since 2026-11-19
  (the user), so every employee has one. Because the place is stored, not the person, replacing an HOD moves all their
  employees at once.
- **A chosen HOD per employee (the user, 2026-12-23 - built):** an employee who works for another department's head (an
  IT engineer serving the Production head) is given that PERSON as their HOD (`employees.chosen_hod_id`,
  `employees.hods.assign`, Employees Edit; the profile's "Change HOD" and the ticked employees of the list). It counts
  while that person heads at least one place; else the HOD is the one of the employee's own place. Each HOD sees only
  their own people; a move clears the choice; the HOD named for a hire becomes the joiner's chosen HOD; a choice is kept
  by name when that person later heads the employee's own department (both the user, 2026-12-23). The rules are in
  CLAUDE.md ("A chosen HOD per employee"). It replaces the
  item "an HOD from another place for one employee (`hod_post_id` set by hand)" that waited here. **Left, each waiting
  for a decision or a need:** an open HOD step moves to the new HOD only with the 07:30 daily job (the user declined
  changing that, 2026-12-23); when the Production head is replaced by someone new, the employees who chose the old head
  are not moved to the new one - HR chooses again (told how many on the hand-over; a "move them to the successor" tick
  on Hand over would do it); the mobile app has no "Change HOD"; the list's tick boxes need "Approve job & salary
  changes" as well for someone who holds both areas (as the Cost centre & OUMIS action) - use the profile there; the HOD
  in the directory list and its Excel export (below) would show the chosen one. **Before the release that brings it:**
  count the current HOD appointments on the server (read-only, through the tunnel) - with none, the picker is empty and
  HR appoints the HODs on Organization > Department heads first.
- **An HOD gets** a read-only "My department" (the employees of the places they head, never themselves: directory & job +
  attendance) - no role needed, from the moment the appointment starts (an upcoming one gives nothing yet - my default,
  2026-11-19, the user did not choose; widen it if HR wants the new HOD to see the team before); approvals (after the
  reporting manager) come with leave / regularization.
- **Access area "HOD appointments"** (View / Edit): Edit only for places inside the data access of the role giving it.
- **Built (2026-11-19):** `hod_appointments` on `plant_departments`, `employees.hod_post_id`; the APIs `employees.hods.*`
  (list of HODs with their places, places, appoint - several places at once, ending some at the same time - end,
  history, gaps, "My department"); the profile shows the HOD; the Organization page's "Department heads" tab (the HODs
  and where each serves; Add HOD, Change places, Hand over, End, History, the gap list); the "My department" page and
  Attendance tab; tests in `backend/tests/data-access-hods.test.ts`.
- **With the leave module (approvals):** a place without an HOD sends its approvals to HR; who approves for an HOD who
  heads the place they work in themselves; requests waiting with an HOD who moves (proposed: they follow the place).
- **Leavers (2026-11-19, exit closure since 2026-12-02):** the exit workflow ends a leaver's appointments at the end of
  their last working day and cancels upcoming ones (`hodsService.closeForExit`, the `separations.closeDueAccess` job);
  HR can end one earlier, in advance too. The gap list flags places whose HOD stops with nobody appointed after, HODs
  (now or upcoming) who have left or whose leaving day comes before their appointment ends, and employees whose chosen
  HOD heads nothing any more; nobody can be appointed from after their leaving day.
- **Later (when HR needs it):** an acting HOD, sub-departments, several HODs on one place (considered 2026-12-23 and
  not needed - the chosen HOD covers the company's case); the HOD in the directory list and its Excel export.
- **Done (2026-11-20):** a plant's HOD history per department on the Department heads tab (By place), former
  HODs too; the Department heads tab clicked through in the end-to-end test (`docs/test-runs/2026-11-20-end-to-end.md`).
- **Not clicked through in the browser yet:** "My department".

### 4. Candidate joining-form portal: what is still open
- **Done (2026-11-13):** after accepting, the candidate opens their joining form with the offer link + a one-time
  code, fills every section (incl. education, certifications, previous jobs, family, nominees), uploads their
  documents and signs it online; HR can correct it, send it back with a reason, and is e-mailed when it is signed.
- **Printing the filled forms after joining:** since 2026-11-15 HR prints the pack filled in before joining
  (`candidates.printedForms.print`), but the joining-form draft is cleared on the joining day, so a reprint later (a
  lost copy, a new Form F after marriage) would have to be written from the employee record. Needs: the same layout fed
  from the employee's tables - when HR asks for it.
- **Non-Western characters on the printed forms:** names and addresses are printed with the built-in PDF font, so
  letters outside Western scripts (e.g. Hindi typed in a name) come out as "?". Needs: an embedded Unicode font
  (`@pdf-lib/fontkit` + a font file - a new library, ask first) if HR sees such entries.
- **Ask HR:** the exact wording of the joining form's §10 declaration - the text the candidate signs online is in
  `JOINING_DECLARATION` (`modules/candidates/joining-form/joining-form.service.ts`) and is stored with each signature.
- **Candidates without an e-mail address** cannot sign in (the code goes by e-mail): HR fills the form and it is
  signed on paper. Later: codes by SMS (needs an SMS provider).
- **E-mails not yet sent:** to the candidate when HR rejects a document (they see it on their page); reminders to
  finish the form (needs background jobs - item 6).
- **Medical fitness declaration (built 2026-12-14 - the user: "declare fit / unfit and wait for the medical report",
  "unfit blocks joining", required answers "only the medical section").** Chosen while building, to confirm with the
  user: declaring needs Onboarding Edit + Employee · Medical **View** (not Edit) covering the candidate; a doctor's report
  saying Unfit before joining blocks joining like an Unfit declaration; an Unfit report recorded **after** joining is only
  shown on the profile - **no e-mail to HR** and nothing else happens by itself (the user did not answer this question);
  the condition ticks, family history and sports stay optional (left empty = none); the yes / no questions of the
  employee's own medical record (profile) stay optional. Employees who joined before 2026-12-14 have no declaration and
  are not shown as awaiting a report.

### 5. Letters to employees (and the other offer letter wordings)
- **Done (2026-11-12):** the offer letter - written from an editable template (wording + letterhead) HR picks when sending, numbered,
  e-mailed, accepted online or on paper.
- **Done (2026-11-16, phase 6; HR picks the template at joining since 2026-12-14):** the appointment letter issued on the joining day (mandatory under the
  OSH Code) and e-mailed; confirmation, experience and relieving letters issued by HR from the profile's Letters tab
  (`employeeLetters.*`), each numbered and kept as issued.
- **Ask HR:** the wording of the appointment, confirmation, experience and relieving letters - no templates exist yet;
  until an appointment letter template is ready the joining day says so and HR issues it later from the profile.
- **Later - with the resignation module:** experience and relieving letters issued after the manager's approval of the
  resignation (decided 2026-11-16 - by HR by hand until then), with the last working day taken from the exit.
- **Later - with the confirmation process:** the confirmation letter issued when HR confirms the employee (today HR
  sets the confirmation date with Edit details, then issues the letter).
- **Ask HR:** the wording for Consultant & Intern and Overseas offers - until then the one offer letter (from the RML
  appointment letter of Oct 2025) is used for every joining type. HR can add them on the Letter templates page.

### 5a. Offer letters: what is still open
- **E-mail server:** `backend/.env` now uses the CRM's Outlook mailbox (`ithelpdesk@rashmigroup.com` via
  smtp.outlook.com:587, from `crm_full/CRM/.env`, 2026-11-13). From the development PC the connection is cut at the
  encryption (STARTTLS) step - the server greets, then the connection is reset - so a firewall / antivirus on this
  network blocks outgoing mail. Needs: send from the server (or IT to allow port 587 from this PC), then one test
  e-mail. **Ask HR / IT:** should offers come from an HR mailbox instead of the IT helpdesk one? Without `SMTP_HOST`,
  e-mails are saved in `backend/storage/outbox/` and HR shares the link by hand.
- **Letterheads:** upload the header (or the company logo) and the stamp + signature images on each letter template
  (Letters page; the footer is optional since 2026-12-14) - e.g. one offer letter template per company.
- **A template's company and a hiring review in progress (2026-12-23).** A template counts as "used" - its company fixed -
  by the letters, probation reviews, pay runs and CTC batches that name it. The LOI template a hiring review was SENT
  with is not counted: it is kept only inside the review's encrypted snapshot, so it cannot be looked up by template. If
  such a never-used shared LOI template is given to another company before the LOI goes out, sending that LOI is refused
  ("choose a template belonging to this company") until the template is moved back (it is still unused) or the review is
  sent again with another template. Needs: the candidates module telling letter templates which open reviews name a
  template (a registered check, as `employeesService.registerWageCheck`), or a column for the review's LOI template.
- **Full-page letterhead - remove it for good (the user, 2026-12-23: "not needed now").** It is no longer offered on the
  template page (a header / footer can be placed edge to edge), but a template that has one still prints with it.
  Waits for: a look at the live templates - none may use `background_image_id` any more (re-arrange those first). Then,
  with the user's approval of the schema change: drop `LetterTemplate.backgroundImageId`, the `FULL_PAGE` letterhead
  part, the `background` path in `core/pdf/letter-pdf.ts` and the `background` image id in the letter-template APIs.
- **When deployed:** the IP kept as proof of an online answer is right behind a proxy on the same machine (nginx /
  IIS - `trust proxy` is `loopback`, 2026-11-13). If the proxy / load balancer runs on another machine, add its
  address to `trust proxy` in `app.ts`, otherwise the proxy's IP is recorded.
- **Maybe later:** Aadhaar eSign for the appointment letter if HR / legal want a stronger signature than the online
  acceptance.

### 6. Automatic reminders (background jobs)
- **Done (2026-11-16, phase 5 - `src/worker.ts`, run with `npm run worker -w backend`):** offers past their valid-until
  date become `EXPIRED` (daily 01:00); HR is e-mailed the candidates joining in the next 3 days (from tomorrow - today's can no longer be confirmed, 2026-11-23) whose joining is not confirmed
  (daily 08:30) and the background checks still open after joining (Mondays 09:00) - "HR" = everyone with Onboarding:
  Edit; expired sessions are removed hourly.
- **Still open:** an "Are you still joining?" e-mail to the candidate a few days before; flagging a candidate who did not
  turn up as a possible no-show. **Needs:** the wording of the candidate e-mail (ask HR).
- In production the worker must run as its own process next to the API (like `npm start`: `npm run start:worker`).

### 7. Cloud file storage
- **Now:** uploaded documents are saved on the server's disk (`STORAGE_DIR`, default `backend/storage/`), which
  must be backed up together with the database (decided 2026-11-11).
- **Later:** S3 / Azure Blob. Only `backend/src/core/storage/file-storage.ts` changes.

### 8. Rehiring an ex-employee
- An identity number (Aadhaar, PAN...) can belong to only one employee, so the joining form of a returning
  ex-employee is refused ("This PAN already belongs to employee X (EXITED)").
- **Decide with HR:** re-activate the old employee record (same code) or create a new one and move the identity
  numbers.

### 9. Do not upgrade `pg` to version 9 yet
- Prisma's Postgres adapter (`@prisma/adapter-pg`) runs overlapping queries on one connection, which `pg` 8 only
  warns about ("Calling client.query() when the client is already executing a query") and `pg` 9 will reject.
  Upgrade only once Prisma supports it.

### 10. More background-check types
- **Now:** IDENTITY, ADDRESS, EDUCATION, EMPLOYMENT, CRIMINAL, REFERENCE (decided 2026-11-11).
- **Later, only if required:** DRUG_TEST, CREDIT (one enum value each in `onboarding.prisma`).
- **The agency's report file:** a check keeps only its status, remarks and the agency's case number - the report the
  BGV agency sends has no place (there is a document type for the signed consent, `BGV_CONSENT_FORM`, but none for the
  report). Deferred 2026-11-15. **Needs:** a document type such as `BGV_REPORT` (enum in `employee.prisma`, labels),
  ideally linked to the check it belongs to, and an upload on the Background checks tab.

### 11. Employee fields that belong to later modules
Compared with an employee-profile screen from another HR system (2026-11-14); these were left out on purpose:
- **Salary:** since 2026-11-15 the offer's salary and breakup are copied on the joining day as the employee's first
  salary (`employee_salaries` + `employee_salary_lines`, in `salary.prisma` since 2026-12-19, effective from the date of joining; the
  employees who had already joined were filled in from their offers); the profile's Salary tab shows the salary in
  effect (the employee themselves or the `SALARY` access, 2026-11-15). **Revisions / increments are done** through
  approved job changes (2026-11-20; status corrected 2026-11-24), with a salary row from its effective date.
  Draft pay runs, inputs (2026-11-26), the earnings, deductions, net pay and approval (2026-11-27) are built; payslips and payment remain in item 31.
- **Residential status** (resident / non-resident for income tax): decides how tax is deducted from salary, so it
  belongs to the **payroll** module - HR / payroll sets it, not the candidate. **Needs:** the payroll module, and the
  status values as payroll uses them.
- **Office phone extension:** not known on the joining day; HR / IT gives it later. **Needs:** an employee edit
  screen (today the employee record is only created at joining), and HR to confirm extensions are still used.

### 12. Employee profile page: what is still open
- **Photo:** the photo the candidate uploads (document type `PHOTO`) is kept with the employee's documents but not
  shown as the profile picture yet (decided 2026-11-14: "we will do the profile part later"). **Needs:** a profile
  picture on the employee page (and in the app header), read from the employee's newest verified `PHOTO`.
- **Background checks on the employee:** since 2026-11-15 a check belongs to the employee directly
  (`background_checks.employee_id`, set on the joining day and on checks started after it; `candidate_id` is optional),
  but the checks are shown and started only on the candidate's onboarding page - the employee profile does not show
  them, so a pending or failed check is not seen there, and an employee HR adds without onboarding ("Add employee" or
  the import, since 2026-11-16) has nowhere to start one. Deferred 2026-11-15. **Needs:** a Background checks section on the employee profile
  (list by `employee_id`; start / update a check for the employee, with the consent form among the employee's
  documents) and its access rule (Employees area), plus an API that takes an employee instead of a candidate.

### 13. Employees' own documents and expiry alerts (phase 5)
- **Now:** documents come from onboarding; HR sees them on the profile, the employee on /me (read-only).
- **Later (old HRMS):** some document types need an expiry date, shown as valid / expiring / expired with a "needs
  attention" filter; reminders before expiry (the old HRMS had no reminder job). HR uploads the renewed copy - employees
  upload nothing (decided 2026-11-16, item 3).
- **Needs:** which types expire (passport, visa, driving licence, medical fitness...), a background-jobs worker for the
  reminders (item 6).

### 14. Joining tasks: what is still open
- **Done (2026-11-16, phase 6):** the task list (Joining tasks page, Onboarding: Edit) with a default person per task;
  on the joining day each task is given to the person HR picks (default pre-filled); My tasks / All tasks; a daily
  reminder of due and overdue tasks to each person (unassigned ones to HR).
- **Done (2026-11-20):** a task's team is a role with "Joining tasks: Edit"; at joining each task starts ticked, HR unticks
  the ones the employee does not need, and every ticked task must go to a holder of its role covering the employee (or,
  with no task type at all, HR ticks "No joining tasks"); the Task types tab only for Onboarding.
- **Done (2026-12-17, the user):** tasks with details - a task's kind says what "done" records: nothing more, a unit of
  the asset stock handed over (issued with the Assets page's own authority, saved with the task), or the work e-mail
  (saved on the employee, only through the task); and "Not needed" with a compulsory reason (CLAUDE.md, "Joining tasks
  with details").
- **Ask HR:** the task list itself (who does what, in how many days) - HR adds it on the Joining tasks page, and gives
  the people who do them a role with "Joining tasks: Edit". For a laptop / desktop or card task: the asset categories and
  the units must be on the Assets page first, and the team must be the role that manages those categories - one role with
  both "Joining tasks: Edit" and "IT & workplace assets: Edit" covering the employees it serves.
- **Left for later (2026-12-17):** one unit per task (a laptop with a monitor = two tasks, or the second issued on the
  Assets page); a card that is not kept in stock (a printed ID card) is a plain task with a note - a compulsory "what was
  given" on plain tasks was not asked for; the work e-mail is not checked against a company domain (which domains - ask
  IT); a unit cannot be held for a candidate before the joining day (tasks are made on the joining day); a task type
  points at asset categories by code, so a renamed code shows as "no asset category" on the task list until the type is
  edited. A company's OWN asset category with a different managing role than the shared one: the task list accepts the
  team when it manages any category of that code, so in that company the task's person is refused when handing over (and
  the picker lists units they cannot issue) - HR gives the task to someone of the managing role, or the category gets the
  same role. No asset category exists yet (2026-12-17); decide when IT sets them up per company.
- **Later, if HR wants:** escalation of overdue tasks to the person's manager (the old HRMS had it but it never ran);
  tasks per company / plant (needs the access scopes of item 3a).
- **Employees added with "Add employee" or imported** get no tasks automatically; HR makes them from the profile's
  Record tab ("Make joining tasks") when they are new joiners.

### 15. ATS candidate intake and progress (2026-12-21)
- Selected ATS applications enter HRMS as drafts. HRMS owns hiring review, terms, letters, acceptance and joining.
- Deployment still needs a scoped integration account, matching secrets and a live pilot. See the recruitment integration checklist below.

### 16. Home pages per role (initial delivery 2026-11-24)
- **Built 2026-11-24 after the user selected this work:** one useful Home adapting to active access and actual team/HOD
  relationships: decisions with request drill-down, own attendance/leave/recent requests, scoped People today and report
  links, profile/documents and permitted workspace links. Employee attendance cycle, HR open joining tasks/accepted
  offers and administration-first links give distinct capability-based layouts. Crextio informs the visual hierarchy.
  **Polished 2026-11-25:** consistent wide work column / charcoal role focus, compact rows and empty states,
  grouped personal tools and matching light/dark loading panels. Uses existing APIs, with no schema changes or
  role-name checks.
  **Widgets 2026-11-27 (the user asked to bring main's useful dashboard parts):** self-service "My day" (first in / last
  out / worked, shift line, days of the last 30 to fix), coming holidays, away this week (team / HOD department), decision
  urgency, People today refreshing every 2 minutes; role home: attendance month to close, payroll runs (status only, no
  amounts), joiners & leavers, away this week - each gated by the access of its reader. One API change:
  `attendance.overview` `today.shiftHours`. Punches still arrive by upload, so nothing claims live presence.
  **Redesigned 2026-11-27 (the user: "boring, not professional" - follow crextio-ref):** headline numbers, month strip,
  Today ring, My week bars, light titles with round links, slim empty states. The role home (/manage) got the same header
  and attention-first order the same day (the user chose it).
  **Same day (the user):** attention first (decisions / days to fix rise to the top, calm ones sink as slim rows) and the
  self-service home shows only direct reports - a `DIRECT` scope on the attendance and leave people filters. Then one
  regular tile grid (one tile height, packed four to a row, details completing the last row) with a calm line of checks
  for what needs nothing (the user: "irregular", then "too compact" - settled on 316px tiles). **Revised 2026-12-07
  (shared Crextio refinement requested by the user):** self-service keeps that grid; the role home now uses
  content-height tiles, a compact attendance cycle and operational tasks before the detailed organisation breakdown.
  **Revised 2026-12-12:** Workforce readers see a scoped briefing and decisions first. The compact board below
  omits repeated figure tiles. The six-month trend counts recorded events by current placement.
  Historical staffing and attrition still require snapshots and agreed definitions. Check missing leaving dates
  when reconciling attendance with headcount. Hiring shows candidates and approved openings separately.
  Tasks and deadlines now includes a date-linked attendance calendar, grouped movement dates and role page pins.
  Employment mix follows the selected company and placement. Rank by count or share and expand for the compact board.
  Empty self-service holiday states move to the calm line instead of occupying a full tile. The shared Inter,
  translucent panels and compact headings apply across pages and loading layouts; payroll summaries and its tools
  navigation were compacted in the same pass.
  **Organisation board (2026-11-28, the user):** company cards when the active role's Payroll or Employee directory & job
  access covers a whole company (Super Admin: every company); opening a company shows its departments. An HOD without
  that access sees the departments they head. Counts are people working now, classified by employment type, workforce
  and joining type, as an overview or a full table, exported to Excel; each count opens those people on Employee records
  (with directory access). A company's departments can be grouped by plant; every row shows joiners and leavers this
  month (opening the Joiners & leavers report). Master Control follows the active role's same workforce scope (revised by the user, 2026-11-30), counts only. No
  salary figures. Tenure, grade and designation splits too (tenure added 2026-11-30), and gender and age band only where the role also has
  Employee · Personal details View over everyone in the row (neither opens Employee records; Master Control follows the same classification permissions). Not yet: attrition rates and month-on-month trends (need agreed metric
  definitions, item below). An HOD-only viewer's counts open nothing in the role portal (their people are on My
  department in self-service).
- **Still deferred:** broader HR workload trends, executive trends and device-health panels (they need the Kent
  machines' automatic feed, item 19); a team attendance dot grid over several days (needs a bounded multi-day board read, not the whole
  muster for an Attendance View scope).
  **Needs:** agreed metrics and the owning source modules; payroll/KPI/device values must not be invented.

### 17. Directory: saved views per browser
- **Now (2026-11-16):** saved views of the employee directory are kept in the browser (a view is the page address).
- **Later:** if they must follow the employee to other devices, keep them in the database per login.

### 18. Old-HRMS gaps from the second comparison (2026-11-16)
The second comparison of the old HRMS with the new one (only the modules built so far) found these gaps that were not
in this backlog yet. `[x]` done, `[ ]` to do, `[?]` needs the user's / HR's answer, `[later]` waits for a later module.
Rule (the user, 2026-11-16): the old HRMS is inspiration only - its fields and screens are not copied; each need is
designed the HRMS_NEW way, and a field without a clear purpose waits for an answer.
Matched to the old HRMS in the same round (the user asked): grade rank (lower = more senior), joining no longer waits
for the medical result and the verified documents (shown as reminders - since 2026-12-14 it waits for HR's fitness
declaration instead, the doctor's report still a reminder; item 4), "Add employee" needs only company, first name
and date of joining (future joining dates allowed, the three kinds default to Regular / Permanent / White collar), and a
sign-in lasts 7 days from signing in (now a security rule).

**Login and security**
- [x] Limits on repeated tries at the password APIs: 5 a minute per account and action, 300 in 15 minutes per IP
  (`core/auth/rate-limit.ts` - in memory, one API process).
- [x] Security rules on a screen: Roles & access → "Security rules" (`accounts.security.*`): lockout tries and minutes,
  sign-in length, password length and history, reset-code minutes, re-enter-password minutes; changing them needs the
  password re-entered. The password pages show the rule in force.
- [?] Logins that are not an employee (old: admin / service accounts by e-mail). **Ask:** are they needed? Every "by"
  column holds an employee id today.
- [?] Block changes to history rows in the database itself (old: a database trigger). **Ask:** CLAUDE.md says no
  database triggers - keep detecting changes with the hash chain only, or allow this one protective trigger?

**E-mail and history**
- [x] An e-mail the mail server refused is kept (encrypted) and tried again by the worker - after 1, 5, 15 and 60
  minutes, 5 tries in all (`core/mail/retry.ts`, table `mail_retries`); HR is told it will be tried again.
  Fixed 2026-12-03: queued mail also persists an .eml without SMTP before removing its row; worker results distinguish
  sent from saved-to-outbox. Failed outbox writes follow the existing retry policy.
- [x] Change history as an Excel download (`changeHistory.export`, the "Export" button on the History page).
- [ ] Daily joiner/recorded-leaver email (report + Excel built 2026-11-25): HR Head receives it; Super Admin configures
  additional recipients. Time/coverage and recipient mapping remain to be agreed. Existing leaving dates support a
  recorded-leaver register; full exit workflow details still wait for exit. See item 32.

**Employees and documents**
- [x] Directory: every filter takes several values with live counts in the filter drawer, a workforce (white / blue
  collar) and an employment-type filter, sortable columns, a "Columns" panel - all kept in the page address (so saved
  views keep them); the Excel export follows the filters and the order.
- [x] Excel import also updates employees already in the system (a row with their code; empty cells keep what is
  saved), shows how many rows add / update, keeps a history of imports, and gives the rows to fix as an Excel file.
- [x] The import's ID and bank columns (Aadhaar, PAN, UAN, PF / ESIC numbers, salary bank account) — built 2026-11-30:
  optional columns encrypted and merged with saved records (`XXXX...last4` keeps existing numbers, previous salary bank
  accounts kept as history), per-row "Employee · IDs, bank & statutory" Edit checked, and raw numbers never echoed in error exports.
- [x] Stricter Indian ID checks (`shared/utils/identity.ts`): Aadhaar check digit (Verhoeff), a person's PAN (4th letter
  P), a 10-digit Indian mobile or + and the country code for one abroad.
- [x] Sensitive documents need their own access too: ID copies, bank proof and the EPF / ESIC forms also "Employee IDs,
  bank & PF / ESIC"; medical documents also "Employee · Medical" - without it a document is listed as
  locked (no file name, no opening or changing).
- [?] Ordinary employees seeing colleagues of their own company (old: name, designation, department - contact details
  and IDs removed). **Ask:** wanted? Today an employee sees only their own profile.

**Letters**
- [x] Salary certificate - a letter kind of its own (template, number RML/SAL/..., the salary table), issued by HR from
  the profile's Letters tab on the employee's request.
- [?] Approval before a letter reaches the employee (old: a "letter signature" approval). **Ask:** which letters, and
  who approves?

**Onboarding**
- [x] Duplicate check: the candidate page warns when an employee (working or left) has the same mobile or e-mail - a
  rehire or an offer made twice; it never blocks.
- [x] The medical consent kept word for word with the medical information (`consentText`; the text lives in
  `employees.schema.ts` MEDICAL_CONSENT_TEXT and is shown by the joining form).
- [x] "Offers & candidates" Excel report (`candidates.export`, the "Export" button on Onboarding): status, the
  Letter of Intent's number and status, the offer, dates, CTC, joined as.
- [?] Salary during probation as a % (old: e.g. 80%, printed on the letter and used for the first salary). **Ask HR:**
  is probation pay reduced at all, and how - a % of the whole salary, or certain components? The first salary part waits
  for payroll.
- [?] More nominee schemes (old: PF, EPS, group personal accident, group medical, group term life). **Ask HR:** which
  ones the companies have (EPF Form 2 is statutory; the insurance ones depend on the policies) - see "Questions to settle
  with HR" (the JF §4 nominee).
- [later] A probation review created on the joining day (old) - with the probation / confirmation module.

**Works differently from the old HRMS - to look at later** (added 2026-11-16, "we will see it later"; each is designed
the HRMS_NEW way when picked up, not copied)
- [ ] Lockout that grows: the old HRMS locked for 15, then 30, 60, up to 120 minutes on repeated lockouts; ours is one
  length (a security rule).
- [ ] Free-text search on the History page (ours: dates, who, whose record, kind of record, action - no text box).
- [ ] Probation / Confirmed shown in the directory (worked out from the confirmation date), and whether the default
  list should also show employees on notice (ours: Active / On notice / Left; default Active only).
- [ ] Work locations tied to a company (old: one company per location; ours: one group-wide list - it already has a
  state code, which state-wise rules such as professional tax will use).
- [ ] Salary components with a code and a "part of gross" flag (old: in payroll; ours: name, kind and order) - with
  the payroll module. (The kind `DEDUCTION` was added 2026-11-24 with the payslip's Employee PF, Professional Tax and
  Canteen Recovery. How each component is calculated is done since 2026-11-24 as salary structures (from HR's "CTC
  Structure" sheet - Organization page); which components are cut for LOP waits for payroll - all of them on the old
  payslip. **Ask HR:** the structures for consultants, apprentices and Overseas offers (none seeded - typed by hand until
  HR adds them on the page).)
- [ ] HR adding new kinds of letters themselves (old: any letter code; ours: nine fixed kinds since the CTC statement, 2026-12-10 - a new one needs code).

### 19. Attendance: what is still open (module built 2026-11-16)
- **Done:** shifts (night shifts too), default shifts + weekly offs from a date, rotations (a pattern as the default shift - 2026-11-22), rosters only for rare
  one-off changes (draft -> publish, a day set back to the default is not kept,
  11h-rest / 48h-week warnings), the holiday calendar, reviewed punch upload (Excel / CSV, exact duplicates skipped, conflicts blocked, missing directions retained as Unknown; new unknown employee codes require correction),
  each day worked out (present / half day / absent / missed punch / weekly off / holiday, late and early minutes), HR's
  corrections, shift changes (employee -> manager -> HR), my attendance / my team (whole reporting tree) / everyone, the
  day board, the monthly muster with Excel (`NS` for unsettled past working days), the 04:00 IST nightly close & backfill + 2-hour intraday refresh, the "Today" card on the home page.
- **Punch-flow hardening done (2026-12-03):** atomic final calculation/month lock, shared period guard for every saved-day
  calculation and HR correction, lock-safe retries/employment refreshes, transaction-serialized overlapping
  regularization/resubmission/leave reservations, direction-aware night/morning repeated taps, and an explicit Today
  review state. Locked rows stay frozen until an authorised unlock with a reason. Regression coverage includes both
  lock/calculation orderings, rollback on failure and approval refused after locking.
- **Kent automatic feed (2026-12-15):** the selected feed uses signed greytHR-format swipes through
  `/api/v2/attendance/asca/swipes`. Kent must confirm the source account and plant list, configure the dedicated
  signing credentials, and send a pilot In and Out with a matching HRMS code. Verify unselected taps are skipped
  and compare results with greytHR before cutover.
- **Overtime from punches outside the punch window** (the user, 2026-12-15: "later we will see how to handle it in
  overtime"): a punch before a policy's early-in limit or after its late-out limit is ignored - never the day's in /
  out, so a day left without one is a missed punch and working-day overtime never counts it. Needs the user's rule:
  whether (and how) such time counts for overtime, or shows HR a list to decide.
- **The in / out rule (the user, 2026-12-10) - still to settle** (the grace in / out are the late-in / early-out limits
  since 2026-12-15): (1) in and out both inside their grace, the hours
  short and out before the end (only with a grace out above 0): both halves absent "for now" - the user wants to look
  at it again; so does in and out both outside their grace = the whole day absent. (2) A Saturday / one-session day
  needs the policy's half-day hours (4h), not the session's whole length, so 09:05 in need not be made up there - chosen
  while building, to confirm. (3) With one half on approved leave / on duty the other half is judged as on a day where that half is lost: the
  half-day hours and the grace at the day's own end of it, none at the split (in 14:00 for an afternoon from 13:30 is
  present, as without the leave) - should the grace in apply at the split too? A half-holiday day does have it (the
  afternoon is that day's planned session). Chosen while building, to confirm. (4) "Every Nth late" now counts the
  lates inside the grace in, so N = 1 (Standard had it from 2026-11-25) makes every arrival after the start lose the
  first half: switched off on Standard's version of 26 Nov 2026 in the development database - the user to confirm. **On the live
  database the rule starts on deploy for every policy** (the user, 2026-12-10: grace out compulsory, existing versions
  given 0): before deploying, check each live policy's grace in and "every Nth late" (N set = every late inside the
  grace costs a half), and whether open past months should be worked out again. (5) A "Plant" policy on the live
  database (deleted in the development database at the user's word, 2026-12-10 - the app has no delete for policies, only Retire) is
  to be looked at later.
- **App check-in** (web / mobile, with location) for staff away from the machines - decided "later" (2026-11-16).
- **With payroll:** working-day overtime (pay or comp-off), late-mark penalties (e.g. "3 lates = half day" - ask HR),
  and whether managers sign off their team's month (decided: decide with payroll). **Already built (2026-11-22; status
  corrected 2026-11-24):** month locking and weekly-off/holiday comp-off claims (items 29 and 31).
- **Ask HR:** the real shifts (the seeded General 09:00-18:00 with a 30-minute break makes 51 hours in a 6-day week - more
  than 48), the weekly offs per company / plant (the default is Sunday only), and the holiday list.
- **Later, if needed:** remembering an unmatched machine code for the next uploads (today each upload's unknown code is
  linked again); a shift change re-working the days already worked out (today it applies from now on); e-mailing
  employees when their roster is published; absence follow-up after several absent days in a row (the old HRMS opened a
  case at 4 days); reminders for shift changes waiting too long; heads of department seeing their department (with item
  3a).
- **More recalculations in the background (2026-12-15).** Shifts, patterns, policies, schedules, rosters and punch files
  now recalculate in the background (`attendance/recalculations/`). Still inside the request, for everyone: locking a
  month (`locks.lockMonth` works the whole month out in its own transaction, timeout 2 minutes - it must stay atomic with
  the lock, so it needs a "lock when the run is done" design), and holiday / holiday-list changes (`reworkWorkedOut`).
  For the whole group these can also end in Bad Gateway. Also: the punch file's own save (reading, checking, storing
  76,000 rows) still runs in the request - measure it on the server before a big upload. Waits: the user to choose.
- **The lock's wait for the regularization windows - its cost (built 2026-12-17).** From the end of a month until its
  last window has surely closed (about 6 days with the Standard window), working it out reads everyone employed on the
  month's last week (`regularizationsService.windowsCloseAt` - people, plans 500 at a time, policies): 2.6-3.5 s on the
  local copy of the real data (8,966 employees), 0.1-0.9 s for 101. The screens (months, checklist - the role home reads
  both) keep the answer 5 minutes per month in the API process; `lock` always works it out afresh. If it is still slow on
  the server: work it out per shift and time zone in use instead of per person. Also to settle with HR: everyone in the
  group counts - on that copy one employee in America/Chicago moves December's lock from 27 Dec 04:00 to 15:30 (India
  time); whether staff abroad, or those whose attendance is not tracked, should hold the group's lock. Waits: the user.
- **Skeletons inside the attendance pages (2026-11-22, left when attendance was split into My / Team / Setup pages):**
  the pages show a skeleton until they know what to show, but then the day board, the month muster, the roster grid and
  the setup's lists (shifts, policies, holidays, patterns, unmatched codes) show an empty area while their own data loads
  (section 5). Each needs a skeleton of its real rows - TeamAttendanceSkeleton's BoardSkeleton / RosterSkeleton can be
  reused. Waits: they were not changed in the split (the earlier uploads got theirs).

### 20. Security updates of packages
- `npm audit` (2026-11-16) lists warnings in packages used before exceljs (body-parser, zod, undici, prisma's tooling,
  shadcn's CLI...) and a moderate one in exceljs's `uuid` (exceljs does not use the affected functions).
- **Needs:** one round of `npm audit fix` / updates on its own, with the checks and a test of the app.

### 21. Unsaved input on the joining-form pages (rule added 2026-11-17)

Every drawer and dialog now asks "Discard your changes?" before losing typed input (CLAUDE.md section 5). Two pages
still don't ask before *leaving the page* (a link, the back button, closing the tab) with a section's form open: the
candidate's joining-form page and HR's Joining form tab on a candidate. `JoiningFormSections` already reports open
sections (`onEditingChange`); what's left is a leave-page guard like the letter-template page's (`useBlocker` +
`beforeunload`). Also: the profile's "Edit <tab>" drawer asks whenever a section is open, even if nothing in it was
changed - exact "changed" tracking needs each section form to report its values.

### 22. Old-HRMS import: departments (deferred by the user 2026-11-19)
`npm run import:old-hrms` brings no departments across, and every employee needs one since 2026-11-19 - so it now
imports companies only and skips every employee ("no department"). The user's plan for a fresh start: organization data
from VBMS (`npm run import:vbms`) and a super admin (`npm run create-admin`), no old employees. **Needs, if old
employees are ever imported:** map each old `department_id` to a department running at the employee's plant (by name),
in `scripts/import-old-hrms.ts` where it says so; rows that do not match are skipped and listed.

### 23. "Employment & Job" fields deferred (the user, 2026-11-19)
Compared with an "Employment & Job" screen, these were added now: cost centre, functional manager (shown only), position,
region (on the work location), the work location's address, lay offs, and the job timeline. Deferred:
- **Pay group** (e.g. RML_CONT - who is paid together in one run) - with the payroll module's pay runs.
- **Named holiday lists** per employee (e.g. "Corporate") - **being built (agreed with the user 2026-11-24)**, in steps:
  1. done 2026-11-24 - the lists (one company's or every company's), each plant's default list, HR's holiday categories
     with a colour (Attendance setup > Holidays); 2. done 2026-11-24 - the employee's list from a date (a table of its own,
     not the job timeline - changed without approval): chosen on the joining day next to the reporting manager (the
     plant's default offered - the user, 2026-11-24), given / changed by HR on Attendance setup > Schedules (one person or
     many ticked, with a "holiday list" column and filter), and "fill in" on the plants' card gives everyone without a list
     their plant's default from their joining day (go-live, employees added directly or imported); moving plant keeps the
     list (the user: HR changes it later if wanted); no list = no holidays. A company transfer keeps the list too - HR
     changes it (the user, 2026-11-24), though it may be the old company's; 3. done 2026-11-24 - holidays put in lists, each **automatic** (everyone on the list is off) or **on application** (taken
     from a leave type's balance, approved by the reporting manager, whole or half day as HR sets), with a category and
     an optional half-day off; the day's holiday then comes from the person's list in force, not company / location;
     giving or changing someone's list works out again the holidays' dates since then; a holiday or list change works out
     again only the months already worked out for each person (never fills months before attendance started with absent
     days); "copy from last year" copies a year's holidays into the next, the same lists. Built in step 3: the automatic
     holidays with a category, the part of the day off and the lists; the **on-application** part (a holiday taken from a
     leave type's balance) comes with steps 4-5. **Settled with the user 2026-11-25:** working a half-day
     holiday's off half earns no comp-off (only a whole weekly off / holiday does) and a company admin's "copy from last
     year" copies a shared holiday only into their own lists, as a holiday of its own - both right as they are; done the
     same day: a late arrival after a first-half holiday counts towards the monthly late penalty and, when it is the Nth,
     that day's second half (the half worked) is absent; the roster's rest / week-hours warnings use the half really worked
     (a first-half holiday: the afternoon); the holidays' Excel export follows the list filter;
     4. done 2026-11-24 - leave-type timing rules on Team leave > Leave types: notice in calendar days (EL 7, CL 3),
     "today or past only" (sick), "up to N days back" (empty = until the month locks); checked when applying (the
     employee's own application - nothing else applies leave), shown on the apply form (its dates limited to match).
     **HR to fill in:** the real types' values - none is set on the seeded types; 5. done 2026-11-24 - **on-application holidays**: a holiday given "on application" names
     a leave type "only on its holiday dates" (paid, lapses at the year end) and may allow half days; it stays a working day
     unless someone on its lists applies (leave of that type, approved by the reporting manager - the day then a holiday for
     them); HR gives days of a leave type to everyone / chosen / filtered (company, plant, department, holiday list) on Team
     leave > Balances > Give days, counted first (the election example: 2 dates, 1 day each; people joining later get
     nothing unless HR gives it); a holiday changed or removed, or someone moved to another list, cancels the leave taking
     it that no longer fits (waiting: its approval closed; approved: the days back, the days worked out again) and e-mails
     the employee; an on-application holiday whose day has passed and that someone took can no longer be moved, removed
     or given otherwise (the user, 2026-11-25 - a new name / category still can), and a list change from a past date
     leaves such taken holidays as they were; 6. done 2026-11-24 -
     **My holidays**: the holidays of the employee's own list for this year / next (automatic ones; on-application ones with
     the balance left and Apply - then Waiting / Taken) - on a **Holidays** page of its own for every employee (/holidays,
     a tab beside My leave - the user, 2026-11-25); every list's holidays are Attendance setup View only (the setup page). Also
     agreed: "copy from last year" for a list (step 3); HR changes many people's list at once (step 2); an on-application
     holiday moved or deleted after people took it cancels those leaves and gives the days back (with an e-mail); the
     balance of a holidays-only leave type lapses at year-end (carry forward 0). A holiday on a weekly off is simply lost. "Calendar Name" (e.g.
     PLANT_SO) is dropped - the user does not know what it was. The one holiday entered before (a test) was deleted
     2026-11-24 (the user's word) - step 3 starts with no holidays. The profile's Job tab shows the name of the holiday list
     followed today (the user, 2026-11-25 - the name only; its history: Schedules and the change history).
- **Probation -> confirmation hike %** ("Join Probation Retain") and the **internship completed date** - with the
  probation / confirmation module (next modules, 5).
- **Lay offs and attendance / pay** - a lay off does not change the employee's status nor their attendance days yet;
  decide with attendance / payroll whether laid-off days show as such and whether a "Laid off" status is needed.
- **Job timeline, later:** inserting a change between earlier entries (today a change must follow the latest one); leaving
  / status changes on the timeline. (Approval, company transfers, salary history and the e-mail when a change applies:
  done 2026-11-20 - item 24.)
- **Run once on each database that has employees:** `npm run backfill-job-records -w backend` gives employees added before
  the timeline their first entry (also done by itself the first time HR changes or corrects their job).

### 24. Approvals and job changes: what is still open (built 2026-11-20)
- **Done:** one approval service (modules/approvals): chains per kind - shared or a company's own - with free-form steps
  (reporting manager, functional manager, HOD, a role, an access), skipped vacant steps, the "Admin" fallback approver,
  held requests and "send through again", one decision per step, nobody deciding their own, reminders every 3 days, the
  Approvals page and the Approval chains page (its own access area, "Approval chains"). Job changes through it (modules/job-changes): promotion, transfer,
  company transfer (a new code, the old one still works), redesignation, change of manager, salary revision and correction
  - with a reason, applied on their day, checked again then; the job changes list with Excel; "as of a date"; the salary
  history; "Edit details" / the import change job details only with "Approve job & salary changes" (D7).
- **Later, each with its module:** exit as a kind of the approval service (leave, its cancelling, regularization and on
  duty: done 2026-11-22); offer approval
  (item 2 - needs candidate subjects). Shift-change and swap approvals already use this service (2026-11-22);
  they are not a migration gap.
- **Delegation built (2026-12-01):** dated company cover, per-step opt-in, ESS/scoped administration, immediate revocation, actor/on-behalf trail and matching exports.
- **Later, if needed:** approving from the e-mail itself; expiring held requests (the old
  HRMS does - ours wait until repaired); more than one open job change per employee (decided: one at a time). (Time limits
  per step - wait / escalate / approve / expire / reject - were built 2026-11-20.)
- **Skip the HOD step when a senior is already in it (the user, 2026-11-22 - not built yet):** since 2026-11-22 an HOD
  may head the place their own manager (or someone above them) works in, so an HOD can be junior to the employee or to
  someone else in the request. In a chain with an HOD step, skip that step when someone above the HOD in the reporting
  line already takes part: the employee the request is about, or the person who raised it, or an approver of an earlier
  step (a junior should not approve what their senior did). **Needs:** the check where the approval service opens the
  next step (`approvals.service.ts`, beside the skipped vacant steps), shown on the request as "skipped - a senior is
  already in it", and a test. **Ask the user:** which of the three cases count, and whether a later step by a senior
  also makes the HOD step skip.
- **Time limits, open points:** the limit counts calendar hours, not working hours (no holidays / weekends - wait for the
  attendance calendar).
- **With payroll:** arrears when a salary revision is back-dated (applied today from an earlier day); the pay group.
- **A company transfer, later:** carrying over or encashing the leave balance (with the leave module); moving the PF / ESIC
  registration between establishments; the final settlement of the old company, if HR treats it as a separation.
- **Letters:** promotion / increment / transfer letters (new kinds of employee letters, issued when a change applies).
- **Bulk:** yearly increments for many employees from one Excel file — **built (2026-12-11)** (`jobChanges.bulkRevisions.*`, Pay & career › Raise a change › Bulk increments (Excel), up to 2,000 rows per file raised through each company's `SALARY_REVISION` approval chain; annual bonus true-up and retroactive arrears scheduling remain).
- **Ask HR:** which roles are "HR" and "HR Head" in the chains (the starting chains end with the "Approve job & salary
  changes" access, which the Super Admin has) and for which companies; who gets the "Admin" role (the fallback approver),
  for which companies; whether a transfer should also ask the new department's HOD; whether the date of joining stays the
  same across a company transfer for gratuity.

### 25. Asset extensions remaining after the approved physical-unit batch (2026-12-02)

The scoped tagged-unit register, company/plant stock, managing roles, employee/third-party custody, receipts,
issue/return history, repairs, missing-item recovery, leaver queue, Excel and product imagery are implemented.
The approved seven-model exit/assets batch is recorded in the design and verification notes.

- Bulk Excel inventory import and reconciliation: needs an agreed IT sample and rules for duplicate tags, serials,
  existing holders and opening stock; never copy main-branch live inventory automatically.
- Counted consumables/kits, size variants and locker places: separate stock models and business rules were not part
  of this tagged-unit approval. Agree stock movements, kit fulfilment and locker ownership before schema work.
- Asset requests/approval: need the category's request authority. Existing direct custody is restricted to its
  configured managing role. (Joining-task allocation was built 2026-12-17 with that same authority and one transaction for
  the custody record and the task - item 14.)
- External device/access integrations, inventory reconciliation and warranty reminders need actual IT contracts and
  explicit reminder recipients/timing. No fake connector, depreciation, wage deduction or seeded financial policy.

### 26. A page for lay offs and resignations — built (2026-12-12)
- **Built:** Resignation submission, register, notice snapshot/resolution, approval, ordered clearance and F&F exit handoff are built (`2026-11-30`–`2026-12-02`, `/manage/exits` and `/ess/exits`). Dedicated HR **Lay offs & return to work** screen (`frontend/src/pages/employees/LayoffsPage.tsx`, `/manage/layoffs`, nav menu under `Employees: View`) and scoped register endpoint `employees.layoffs.register` built `2026-12-12`, reusing `employees.layoffs.create` / `update` / `delete` (`Employees: Edit` per employee placement) while keeping Employee Profile › Job tab read-only. The register separates scheduled, active and returned entries by their effective dates on the India calendar.
- **Remaining decision:** Ask HR if lay offs should stay direct HR entry under `Employees: Edit` or move through an approval chain later (today direct entry with overlap/date guards).
### 27. Photos on the People directory and org chart (the user, 2026-11-21)
- **Why it waits:** the directory card and the org chart show initials for now - the user: "for now leave it".
- **Needs:** use the photograph the joining documents already ask for (document type `PHOTO`, `employee_documents`) as
  the employee's picture: a small, safe read of only the photo for every logged-in employee (today documents need
  Employee · Documents & letters), a resized thumbnail, and what to show when there is none or it was rejected.
- **Done so far (2026-11-28):** one's OWN photo on the self-service home's portrait card, read with the existing
  `employees.documents.list` / `download` (own record - no new API; verified copy first, else one's own copy waiting for
  HR; a PDF counts as none). Since 2026-12-12, **Add your photo** opens the file picker on Home and submits a selected
  JPG or PNG through `employees.documents.upload` for HR review. Still waiting: the header's account chip (needs the
  same photo on every page - one shared hook), and everyone else's photo (directory, org chart, approval rows, team lists)
  - that needs the small read above.
- **Also asked and left out:** "Starred" colleagues (a personal favourites list - a small table of who starred whom).### 28. Schedules as rules, not day rows (agreed with the user 2026-11-22 - after "finishing Attendance")
- **Why it waits:** the user: "keep it in backlog first, complete what we find is missing" (half-day sessions, attendance
  policy, weekly-off patterns, month lock, shift changes through the approval service).
- **The idea:** no roster stored day by day, not even for rotating shifts. Each employee follows one **rule from a date**:
  a fixed shift + weekly offs, or a **rotation** (a cycle with its offs inside, e.g. 21 days = A A A A A A Off · B×6 Off ·
  C×6 Off) whose day 1 is the rule's start date; day of the cycle = (date - start) mod length - it never runs out, nothing
  to fill or publish. Groups on the same rotation are split by **different start dates** (group 2 starts a week later).
  Only a day that really differs is stored (**one-day change**, with a reason - e.g. from an approved shift change).
  Order per day: holiday -> one-day change -> the rule.
- **Tables (proposed, agreed in principle):** `RosterPattern` becomes the rotation (as is); `ShiftAssignment` gets an
  optional `patternId` (exactly one of a shift or a rotation; `effectiveFrom` is day 1 of the cycle); `RosterEntry` becomes
  `ScheduleException` (`schedule_exceptions`): + `reason`, + `shiftChangeRequestId`, - `publishedAt` / `publishedById`.
  Existing published roster rows kept as one-day changes ("From the published roster"); drafts dropped.
- **Screens:** the Roster tab becomes "Schedules" - the same grid, calculated; "give rule from <date>" for selected
  people; a cell click changes one day; no drafts / Publish. Setup -> Rotations. The 11h-rest / 48h-week warnings checked
  on saving a rule or a one-day change.

### 29. Leave and regularization / on duty: what is still open (built 2026-11-22)
- **Done:** leave types with the old HRMS's rules (monthly credit, credit after N months, carry-forward limit, most days at
  once, half days, the "sandwich" rule, gender / employment type), balances as a ledger (monthly credits by the nightly job -
  missed months caught up - the year-end lapse on 1 January, HR's adjustments with a reason, never below zero), applying
  with the days counted by the attendance plan and a live preview, approval through the approval service (kinds LEAVE /
  LEAVE_CANCEL; seeded: the reporting manager, 48 h, then their manager), withdrawing / cancelling, the leave on the
  attendance days (LEAVE halves, the type's code on the muster), the leave register with Excel, Team leave (team /
  department / everyone); regularization (missed punch) and on duty through approval (kinds REGULARIZATION / ON_DUTY),
  inside each day's regularization window (the user, 2026-12-11 - was "30 days back, on duty ahead": a regularization
  policy per shift, opening some time after the day's shift ends and closing after some hours or at a time days later;
  the migration gave every shift "Standard", the company's rule - at the shift's end until 04:00 two days later) - **by
  time since 2026-12-16** (the user; was whole days / one half, which became present / on duty whatever the punches said):
  one day and the time asked to count, which joins the day's punches once approved and is judged by the attendance policy
  as a punched day (CLAUDE.md, "Regularization and on duty by time"); the Approvals page shows the leave with the balance.
  Added the same day
  after the user's answers: the **team coverage warning** (teammates away, in the apply dialog and on the Approvals page)
  and the **opening balances Excel import** (template, every row checked, all rows or none). Then (the user's own design,
  2026-11-22): **comp-off claims** - work on a weekly off / holiday is claimed from My attendance, the punches decide (8 h
  = a day, 4 h = half a day), within 30 days, approved by the manager (kind COMP_OFF), credited to the comp-off type (the
  seeded CO) and expiring 90 days after the day worked (the nightly leave job lapses it).
- **Settled with the user (2026-11-23):** a leave of the new year approved in the old one is paid from the old year's
  days before they lapse (only what is left above the carry-forward lapses on 1 January).
- **Regularization / on duty by time (built 2026-12-16).** Its open points were closed the same day (the user: "complete
  the backlog 29"): the month calendars colour and letter a regularized half apart from one present by its punches (the
  shared attendance day colours - CLAUDE.md section 5); leave may be taken on a half an approved time left absent; the
  mobile app's form type-checks (`npm run typecheck` in `mobile/`). Settled as built, the user asked and agreed: the time
  first offered, never the same half as leave, an on-duty first half never a late day. An approved request cannot be
  cancelled (only one still waiting), so no day needs working out again for that. **Still open, small:** (1) the mobile
  form has not been tried on a phone, and the mobile calendar keeps its own colours (not asked); (2) the month MUSTER
  shows a regularized half as P - its codes feed the registers and the Excel, so "R" there needs the user's word;
  (3) a time before the shift's start counts as the first half's, after its end as the second's, for the same-half rule;
  `earliest` / `latest` on a weekly off / holiday use 4 hours before / 8 hours after the shift the day would have - both
  chosen while building. **Not built, not asked for:** a monthly limit on the number of requests; the "short permission"
  below is still separate.
- **Who will approve + CC on regularization / on duty (built 2026-12-17, the user - as greytHR).** Decided by the user:
  CC only on regularization / on duty (the table is the approval service's, so leave, comp-off... can offer it later);
  copied only on the first e-mail when sent; any active employee with an e-mail address, up to 5; the e-mail only, no
  access in the app. **Chosen while building, to confirm:** (1) a request that is held or approved at once when raised
  sends no "to approve" e-mail, so nobody is copied (no separate note goes to them); (2) the copy is not sent again when
  a request sent back is resubmitted, and a correction cannot change who is copied; (3) the e-mail says "Copied for
  information at the request of <employee>: <names>" and carries the request's one-line summary - never the reason;
  (4) the mobile form takes the employee codes typed in, not a people search; (5) greytHR's "Remarks" and attachments
  were not asked for and are not built.
- **Settled with the user (2026-11-22):** the leave year is the calendar year; leave and regularization are approved by the
  reporting manager only (as seeded); the seeded leave types stay until HR gives the real ones (changed on Team leave >
  Leave types, no code needed).
- **Not built yet (the old HRMS had them):** **leave blackout dates** per location (restricted holidays moved to item 23 - built as "on application" holidays, the
  user 2026-11-24); **short permission** (up to 2 hours, in / out
  times). Working-day OT, current-policy encashment, leave correction/resubmission and explicit company-transfer carry are built 2026-12-01; see Workflow batch.
  (The user chose on 2026-11-22 not to build these now.)
- **Not in the old HRMS either, maybe later:** an attachment (e.g. a medical certificate for sick leave over 2 days),
  minimum notice before a leave, HR applying on someone's behalf, e-mails to the team when someone's leave is approved.
- **Later, if needed:** a credit that counts only part of a joiner's first month (old HRMS: none - the first credit is the
  next 1st); a leave approved after its year's lapse ran is not lapsed again (rare - the lapse runs once on 1 January);
  the attendance month lock refusing while leave / requests of the month wait (old HRMS: pending requests older than 7
  days block the lock). Since 2026-12-18 the lock's review page and its dialog show the regularization / on-duty requests
  still waiting (a warning - they cannot be approved once the month is locked), the leave applications still waiting
  (the user, the same day) and the shift changes - warnings only, none of them blocks the lock.
- **Ask HR:** see "Questions to settle with HR" (the real leave types and days; comp-off:
  8 h / 4 h, 30 days to claim and 90 days to use - the old HRMS's numbers, the user chose them for now).

### 30. Bugs found in the code review of 2026-11-23
A read-through of every module built so far. **Fixed the same day:** editing a role now checks the holders' data access (and
nobody edits a role they have); a cancel racing an approval or an apply no longer leaves a cancelled request with its change
applied; punch files with "Date" + "Punch Time", impossible months, CSVs named without .csv; the new-login and letter
e-mails no longer say "e-mailed" when only saved in the outbox; the tests no longer reach the real mail server; a January
leave approved in December is paid from the old year's days at the lapse (the user's rule), so the balance never goes below
zero. **Fixed the same day, the medium list (the user approved the order):** the pre-employment medical needs Medical;
candidate ID / bank / medical documents and the signed joining form / offer letter need the matching access; every code
try, wrong password and reset-code try is counted in the database (parallel guesses each count; a login's tries count
across its code, e-mail and former codes); only the newest letter's link opens the joining form and a new link signs the
candidate out everywhere; a leave starts and ends on a working day (the user's rule); retired types get no credits; the
credits run before the year-end lapse; one leave / one comp-off claim per double click; two recomputes of one employee
wait for each other; one lock per month; two taps within 5 minutes are one punch; a company transfer checks the cost
centre against the new company; the import checks managers again against the saved data; the day board shows a day to
come as "not in yet"; holidays and schedules are refused inside a locked month; a role step whose approvers are all gone
goes to the fallback approver (or is held). **Fixed the same day, the user's "fix it" / "yes do it":** a shift's times and a
pattern's days are dated versions (like the policies) - an edit applies from a date and never reworks the days before it;
forgot-password codes are capped at 5 a day per login, and asks at the same moment send one code. **Fixed the same day, the
user's answers (after comparing Keka, Zoho People, SAP, Workday, Odoo):** a change of a type's credit rules credits from the
month HR picks (creditsFrom - never every month back by surprise); approved leave the calendar now counts otherwise is
listed under Team leave > To recount and HR gives days back / takes days more by hand, the employee e-mailed (never on its
own); a comp-off leave uses only the days there on its date, the closest to expiry first, so a later comp-off still
lapses. **Fixed the same day, the user's "fix the rest":** the default pattern is dated (DefaultPatternChange); "today" and
the job times are India's whatever the server's time zone; and every item of the waiting list below except the
questions - attendance (night-shift punches beside a locked month, one half's correction kept / cleared, the 48-hour
warning over the whole week, a night-then-morning hand-over, a pattern not of whole weeks), leave (comp-off expiry once a
day, joiners of the 29th-31st, one cancel per double click, comp-off approved late keeps 30 days, no cancelling a leave of
a lapsed year), approvals (the daily job writes only what it read), roles (a lock per role), employees / accounts (by-id
records outside the View answer like unknown ids, forgot-password answers the same and refuses turned-off logins, lay
offs, HODs of retired places, retired masters, the import's matching / zeros / former codes / rich text), candidates (the
signing code kept on a refused submit, an upload limit, a closed offer's page, the joining reminder from tomorrow, one
failing offer no longer stops the expiry, a PDF deleted only with its rolled-back row, accept / withdraw at the same
moment) and the test setup using the installed Prisma; and the frontend review's findings (see below). **Waiting:**
- **Ask the user (design questions):** (a) an admin's password reset lets HR sign in as a manager / HOD; (b) a laid-off
  approver still gets approval steps; (c) an AUTO_APPROVE step approves with no person (and on a cancel of a lapsed year's
  leave it fails every hour); (d) the old manager can still decide until the 07:30 hand-over; (e) an employee whose gender
  / employment type changes is credited every month back from the type's creditsFrom (a person's details are not dated).
- **Small, known:** two portal uploads at the same moment can go one file over the limit; the set-password script gives a
  role without the role lock; manager / HOD pickers answer "has left" vs "not found" (managers are picked group-wide by
  design); conflict messages for a duplicate UAN / ESIC IP / identity number / work e-mail name the owner's code; the
  approvals daily job's skip / fallback / give-back / pool / retry / remind branches have no race test (only reassign);
  test files are not type-checked (backend tsconfig covers src only).

### 31. Main-to-new feature inventory and implementation method (2026-11-24)

Requested by the user after comparing `origin/main` **4e87cf2** with `origin/hrms-new` **a3b3e3e**.
The local `hrms-new` checkout was **cd1f732**; the newer remote commit changes onboarding UI, not the inventory below.
These branches have separate histories. This is a business-capability inventory from source, not a list of commits
to cherry-pick or proof that the old implementation works. Recheck both branches before implementing a slice.

**Status key:**
- **DEFERRED:** a missing capability recorded for planning; inclusion here does not approve its schema or business rules.
- **INTENTIONALLY DEFERRED:** the user explicitly postponed it; keep it waiting until selected again.
- **INTENTIONALLY EXCLUDED:** a current decision replaces the old behaviour; do not restore it without changing that decision.
- **DECISION NEEDED:** an old capability or design difference whose need/rule has not been agreed.
- **PRESENT:** already rebuilt; extend it where needed rather than building another version.

#### How to bring a feature from main

1. **Select one coherent slice**, following the existing employee-life roadmap above (payroll is in progress). Announce it,
   finish it and wait for “continue”. Recording this inventory does not start implementation of every module.
2. **Read the owning old code without changing branches:**
   `git show 4e87cf2:backend/src/modules/<module>/<file>` and
   `git ls-tree -r --name-only 4e87cf2 backend/src/modules/<module>`.
   Read its router, service, tests and relevant specifications together. Use current `origin/main` only after checking
   what changed from this snapshot. Old paths below are relative to the repository at that main commit.
3. **Extract the business rule:** inputs, eligibility, states, calculations, approvers, side effects, reports and edge
   cases. Compare with current `API_TRACKER.md`, schemas and services. Label each part already present, still needed,
   intentionally excluded or awaiting a decision. Old tests are examples to verify, not authority over newer decisions.
4. **Agree the design first:** propose only the necessary model/field changes, one model at a time, with a concrete
   HR/form/statutory purpose. Ask for required schema, library or folder-structure approval under `CLAUDE.md`.
   For payroll/statutory work, verify current rules and obtain HR's actual policy; never carry old rates forward blindly.
5. **Reimplement in the new architecture:** Prisma schema/migrations; router -> service -> repository; typed oRPC
   client; existing approval service, audit, encryption, file storage and jobs. Keep one active role, company/plant/
   department data access and scoped recipients. Do not merge/cherry-pick the old feature wholesale, copy Kysely/SQL
   migrations or triggers, restore hard-coded role checks, add compatibility layers or create a second approval engine.
6. **Treat data migration separately:** agree source-to-target mappings, business keys, opening balances and historical
   records to retain. Use an explicit import with validation, dry run and reconciliation; no production writes or
   copying real HR data into tests/docs as part of a code port. Deployment and cutover need their own concrete plan.
7. **Verify the complete slice:** happy path, outside-scope access, state transitions, amounts, retries/concurrency
   where relevant, reports and exports. For UI, review desktop 1440 px and phone 390 px before/after, plus loaded/loading
   layouts. Run all section 6 checks; update the API tracker and every affected rule/doc. Delete completed backlog
   tasks and their duplicate references together; preserve intentional exclusions until the decision changes.

#### Payroll, statutory and income tax — Stages 1 to 5 built; later stages planned

**Reference:** `backend/src/modules/payroll-core/`, `payroll-outputs/`, `tds/`; related screens in
`frontend/src/pages/payroll/` and `tax/`. **Needs:** agreed pay groups/cycles, attendance and leave inputs, statutory
policy, sample reconciled payslips/registers and approved schema. See items 11, 18, 19, 23, 24 and 29.

**The payroll plan (2026-11-26) - read before coding any payroll stage.** Kept on the user's machine, outside the repo
(where it should live in the repo is still open):
- `C:\Users\Prateek Kumar Singh\Desktop\HRMS-payroll-coding-plan.md` - **the coding plan / handover**: rules for every
  stage, stage 2 in full (tables, APIs, pages, tests), stages 3-7 with their gates (answers needed first) and blockers.
  Everything in it is proposed until the user approves each table.
- `C:\Users\Prateek Kumar Singh\Desktop\HRMS-payroll-plan.html` - the business logic and the decisions list;
  `HRMS-payroll-cases.html` - the case catalogue (every situation payroll must handle, with its building block);
  `HRMS-payroll-research\` - the research notes and the plan sources (`plan-src\`).

**Stage 2 decisions (the user, 2026-11-26):**
- Approved: the first table, `PayrollRunEmployee` (one row per person in a run), as written in the coding plan.
- Salary amounts inside a run are shown only with `SALARY` View covering the whole company as well as Payroll View;
  Payroll alone shows people, days and inputs but not the salaries (also in CLAUDE.md section 4).
- Monthly inputs are entered and changed only by someone with Payroll Edit covering the whole company; a plant-level
  HR person sends their figures to them (also in CLAUDE.md section 4).
- Everyone on the company's rolls is in its run - trainees, apprentices and consultants too; since 2026-12-31 except
  those paid outside HRMS (below). How a consultant's pay is
  taxed (salary slabs, or a flat rate on professional fees) is a question for the CA at stage 4.
- Rows the system rebuilds on every refresh (the people / salary copy) stay out of the change history, as attendance
  days do (`SKIP_MODELS` in `core/audit/capture.ts`); each refresh is recorded on the run (who, when, how many people),
  and human decisions (inputs and everything after) stay recorded. The user left it to "what is best"; CLAUDE.md
  section 3 "Change history is automatic" now names this exception (built with stage 2).
- [later] **Hidden pay list** (the user, 2026-11-26): no salary is treated as confidential beyond the access areas for
  now - everyone is an employee with a salary, seen only by those with access. Later, if needed: a list of employees
  whose pay only named people can see; everyone added to it is hidden from the other payroll users. **Needs:** the
  user to ask for it, and a design of who manages the list and how it combines with the whole-company rule.

- **Stage 1 built 2026-11-26:** approved PayrollRun model and dedicated PAYROLL area; regular monthly India
  company/month drafts, captured attendance window, unique company/month, audited creation, scoped list/count/detail
  and `/manage/payroll`. Requires one grant covering the whole company; no plant/department stitching or team fallback.
  Setup changes between preview/create cause a conflict. Captured dates do not move with later cycle changes.
- **Stage 2 built 2026-11-26** (the user approved the four tables and two columns): PayrollRunEmployee,
  PayrollRunSalarySegment, PayrollRunSalaryLine (the copy, kept out of the change history), PayrollInput;
  SalaryComponent `code` (optional until HR fills every component, then to be made required) and `enteredMonthly`;
  PayrollRun `peopleRefreshedAt / ById`. APIs `payroll.people.list / get / refresh`, `payroll.inputs.list / create /
  update / delete`; `/manage/payroll/:id` with People and Inputs. **Still open from stage 2:** Excel upload of inputs
  (waits for HR's list of monthly items; preview-then-save like the employee import, item 32.5); making `code` required;
  employees with no
  job-timeline row are silently left out of a run - a list of them for HR (or a check that the backfill script has run)
  is not built yet (run `npm run backfill-job-records -w backend` on any database with older employees).
- **Pay period (2026-11-27).** The user: "keep the payment day dynamic so we can change the month later currently in company we are using 26 to 25 cycle".
  Built as: a run pays the attendance cycle of its pay month, as captured on the run - 26th to 25th today ("March" =
  26 Feb - 25 Mar) - not the calendar month. The start day stays the setting in Attendance setup, so it can be changed
  later; runs created afterwards follow it, a run already created keeps its dates (`payPeriodOf`; the run page shows
  one "Pay period"). Draft runs created before this change hold a calendar-month copy until "Refresh from employee
  records" is pressed.
  **Confirmed by the user the same day ("yes 26 to 25 is correct"):** salary is for 26th-25th, not for the calendar
  month with the days after the 25th paid as present (the old HRMS's way). So an increment from the 1st splits the
  run (6 days at the old salary + 25 at the new) and a joiner on the 27th is first paid in next month's run.
  **Still open:**
  - [ ] **Changing the start day between two runs** can leave days that no run pays (26 -> 1: 26th to month end) or
    days paid twice (1 -> 26). Today only a locked attendance month refuses the change. **Needs:** the user's decision
    on the guard - e.g. refuse the change while it would leave a gap or overlap after a company's latest run, or a
    one-time bridging period - before the first real run is paid.
  - [ ] Is every company on the same cycle? The start day is one setting for the whole group today.
- **Stage 3, the days and the earnings - built 2026-11-27** (the user approved `PayrollRunDay`, `PayrollRun.computedAt /
  ById`, `PayrollRunLine` and `SalaryComponent.cutForUnpaidDays`, with the day and result rows out of the change
  history): "Work out pay" (`payroll.calculation.compute`) copies each person's days from the LOCKED attendance into the
  run - each half paid, unpaid or unclear, with what attendance said - and works out each earning from them; paid /
  unpaid days and the earned gross on the people list, each day and each earned line on a person's view; the header
  says when attendance was opened or locked again afterwards. Refreshing the people removes the days and the pay;
  changing a person's inputs marks them "work out again". **Decided by the user 2026-11-27:**
  - Payroll follows attendance half by half with no rule of its own: present, on duty, weekly off, holiday and paid
    leave are paid; absent, missed punch and leave without pay are unpaid; no "sandwich" rule (an off day between
    absences stays paid). An absent Saturday (half working day) costs half a day, as leave counts it.
  - [ ] **Week off unpaid when the whole week is absent** (the user, 2026-12-31 - wanted, to be built later, after the
    payroll work in hand): today every week off is paid, so someone absent all month still earns their week offs. Changes
    "no sandwich rule" above for a full week only. **Needs from the user / HR:** which week a week off belongs to (the
    working days before it?); whether leave without pay counts as absent; whether a holiday in such a week is unpaid too;
    a week that crosses the 25th / 26th; whether attendance shows the day as absent or only payroll stops paying it.
  - **Paid outside HRMS** (the user, 2026-12-31 - built, `payroll/outside/`). Chosen while building, to confirm:
    - a loan, canteen or guest-house charge, overtime or leave encashment still open is listed without its amount, and HR
      settles it outside; asking for a new loan "with salary" while outside is not refused, only listed;
    - they are left out of bonus and supplementary runs too, not only the monthly one;
    - a final settlement is refused when the pay month of the leaving date is outside;
    - a late change to an earlier month HRMS did pay is not paid while they are outside - the run lists it under Arrears;
    - CTC statements, income-tax declarations, the variance report ("Not in this run") and the plant report do not know
      about it; someone who comes back in the middle of a tax year needs the outside payroll's figures typed as opening tax
      figures, or their TDS is worked out without those months.
  - **Held salaries** (the user, 2026-12-31 - built, `payroll/held/`): HR holds only the payment or the whole salary, the rest of
    the company goes on; a whole salary is paid later in a run of its own or with a later month. Chosen while building, to
    confirm:
    - a hold on the payment only goes on into the next months too, as a whole salary's does, and releasing one month releases the
      later drafts with it;
    - a payment held on the run is released there only until the run is approved; after that it is on Salary payments (Payroll
      payments Edit, not Payroll), and releasing it there also ends the hold in the company's later drafts;
    - a late salary change (arrears without a time limit) is now looked for since the last approved MONTHLY run: before, any
      approved settlement in between moved the date on, so another employee's late change could be missed;
    - nobody is asked again each month: whoever is held is shown (Payroll page, run, month close), but no e-mail reminds HR and
      there is no limit on how long. Wages are due by law: ask HR whether a reminder is wanted;
    - paid with a later month, a held month's income tax falls in the month that pays it. A March held and paid in April or later
      so counts in the next tax year - **the CA to confirm**; a run of its own ("Pay now") keeps it in March;
    - PF and ESIC of a whole salary held back are late: paid with a later month they are in that month's deposit, paid in a run of
      its own they add to the held month's, whose due date may have passed - any interest or damages are HR's to record on the
      deposit, **the CA to confirm**.
    - [ ] Releasing several held PAYMENTS of an approved run at once: on a draft run several people are released together (built
      2027-01-02, `payroll.people.releaseHold` takes a list), but after the approval a held payment is released on Salary payments
      one by one (`payroll.payments.releaseHold`, with its note). Ask HR whether it is wanted there too.
    - [ ] A held month whose person, by today's records, was not in the company in that month any more (a corrected joining
      date or placement) stays "waiting" - nothing pays it and nothing takes it off the list; correct the records first.
    - [ ] A hold does not follow someone to another company of the group: their held months stay with the old company, whose
      next run no longer has them - pay them with "Pay now" there.
  - A day attendance never worked out, or a leave half with no approved leave found, is "unclear": listed, never
    guessed - that person's pay is held ("days missing in attendance"). The user: payroll starts after the attendance
    lock, so this should not happen; it can only if records change after the lock (see below).
  - **The money rule** (asked without a greytHR register, so it is checked against one in the parallel run): a day is
    worth the monthly amount / the days of the pay period (28 to 31); an earning is cut for unpaid days unless its
    component is set to "Paid in full" (`cutForUnpaidDays`, on for every earning); each worked-out line is rounded to
    the nearest rupee (50 paise up), once per component after adding up the stretches; inputs are paid as typed. The
    rule is code in one place (`payroll/calculation/calculation.service.ts`) - no dated setting (the user chose "rule
    in code for now").
  - **The late rule's absent half costs pay** like any absence unless it is regularized or corrected before the lock
    (the user: "money will be deducted if that attendance is not regularized or corrected"; in the company even one
    late may cost a half - the attendance policy's "late cut every N" setting, 1 = every late; since the in / out rule of
    2026-12-10 a late is one in after the start but inside the grace in, and in later than the grace, out earlier than
    the grace out or the hours not stayed cost a half or the day the same way).
  **Still open:**
  - [ ] **A greytHR salary register in `private/`** - best the 26 Feb to 25 Mar month (28 days) with at least one
    person with loss of pay - to check the rule above line by line (the divisor, which components are cut, rounding).
    If it differs, change `workOutPay` / `nearestRupee`, or propose a dated setting then.
  - [ ] **A joining or leaving date inside a locked attendance month** is not refused today (employees, onboarding, job
    changes): such a person has days missing in attendance and their pay is held until the month is opened and locked
    again. The user expects nothing to change after the lock - a guard needs the user's decision (refuse, or warn).
  - [ ] Changing a component's "cut for unpaid days" or a salary after the pay was worked out is not flagged on the run
    (an input change is); the pay follows on the next "Work out pay". Stage 5's approval works it out once more first.
  - [ ] A salary in another currency than INR is held in an India run - an overseas payroll is not planned yet.
  - **People who do not punch - built 2026-11-27** (the user approved the `AttendanceExemption` table and chose
    Schedules with Attendance setup Edit): "Not tracked" on Attendance setup > Schedules - one person or everyone ticked,
    from a day, with a last day or until ended, with a reason. A marked person counts present on working days whatever
    the punches say; leave, on duty, off days and HR's corrections stay; a locked month never changes
    (`attendance.exemptions.*`, the rule in `attendance/days/days.service.ts` - countPresent). Payroll needs no rule of
    its own: it still lists anyone absent on every working day as "Absent throughout" under "To check".
    - [ ] **HR's list of who does not punch**, per company (about a third of the active employees have no punch in
      HR's 11-day punch file of October 2026; the file may not cover every site). They are marked on Schedules - filter
      by plant or department and tick all, or paste the employee codes - while the attendance month is still open.
    - [ ] Only the marker in force (or the next to start) shows on Schedules; one that has ended is seen only in the
      change history and on its days' notes. A per-employee history, if HR asks for it.
    - [ ] On a phone the Schedules table hides the "Attendance" column (as it hides the holiday list); the "Not
      tracked" filter still works.
  - [ ] **The late rule and the wage law** (told to the user 2026-11-27): the law lets only the time actually missed be
    cut without the fine procedure (plan, "Payable days"). The user decided the half is cut; worth confirming with the CA.
  - Pay that could not be worked out blocks sending a run for approval (stage 5, the user 2026-11-27); a salary HR holds back does
    not (the user, 2026-12-31 - "Held salaries" below).
  - [ ] The run's days are taken 100 employees at a time, because the leave reader stops at 2,000 applications - fine
    for one month; to revisit if a period can ever be longer.
- **Stage 4, deductions and net pay - built 2026-11-27** (the user approved, one by one: `StatutoryRate`,
  `ProfessionalTaxSlab`, `LabourWelfareRate`, `IncomeTaxSlab`, `TaxOpeningBalance`; `SalaryComponent.pfWage / esiWage /
  taxable / statutoryRole`; `EmployeeStatutory.pfOnFullWages / epsMember / taxRegime`; `PayrollRunSalarySegment.
  workLocationId`, `PayrollRunLine.base`, `PayrollRunEmployee.heldFor / heldNote`). "Work out pay" now also works out PF
  (EPF, EPS, EDLI), ESIC, professional tax, LWF, monthly TDS, typed deductions and the net; Payroll › Statutory settings
  (`/manage/payroll/statutory`, APIs `payroll.statutory.*`, `payroll.taxOpenings.*`). **Decided by the user 2026-11-27:**
  rates are data entered from the notifications (nothing seeded - tests use made-up rows); PF on the components marked
  "PF wages", capped at the ceiling with a per-person "PF on full wages", for those whose statutory details say "PF
  applicable"; ESIC decided by the salary at the start of each ESIC period; TDS worked out now (new regime, no
  declarations - since 2026-12-04 by the regime of the tax year and the declaration: the tax year, below) or typed; regular payroll holds deductions above half of statutory wages; consultants: no ESIC / professional
  tax / LWF and their TDS typed; apprentices: no ESIC; hold reasons stored on the person; a person held by the
  deductions still shows what they earned (asked the same day). Rules in
  `payroll/deductions/deductions.service.ts`.
  **Still open:**
  - [ ] **The figures themselves**: nobody has entered the real rates and slabs yet - HR / the CA fill Statutory
    settings from the notifications (PF ceiling 25,000 from 17 Sep 2026, ESIC ceiling, WB professional tax from 1 Oct
    2026, each State's LWF, the 2026-27 new-regime slabs, standard deduction, rebate, cess - research note 02a lists
    them marked "Verify"). Until then every run holds everyone with "A rate or slab not in force".
  - [ ] **Components**: HR adds the deductions and employer contributions that do not exist yet (Employee ESIC, LWF,
    Income tax - entered each month -, EPS, EDLI, Employer ESIC / LWF) and marks each with its statutory role; ticks
    "PF wages" on Basic (and DA) and checks the ESI-wage / taxable ticks.
  - [ ] **Work locations**: every employee's job timeline needs a work location with a State, and drafts made before
    today copy it only on "Refresh from employee records".
  - [ ] **CA questions**: PF wages under the Labour Codes (the 50% rule - the two Ministry FAQs differ; today only the
    ticked components count); whether ESIC tests the ceiling on gross or on Code wages; a consultant's TDS rate; the
    late-rule half (above). The answers become ticks or settings, not code.
  - [ ] **TDS limits** (the old regime, declarations and the house-rent exemption came with stage 7, the tax year part 1,
    2026-12-04 - see "The tax year" below; proofs are part 2): no surcharge (above the limit the TDS is typed); a month of the tax year with no figures is
    counted at the current salary with nothing deducted; the months left stop at a known leaving date; another group
    company's run in the same tax year counts as income and tax; no rounding of the year's tax to ten rupees (s.288B);
    perquisites, employer NPS and arrears spread are not handled. **Definitions used** (in `monthlyTds`, to confirm with
    the CA): a pay month belongs to the tax year of the month the salary is for, not the payment date (March's salary,
    paid in early April, is in the old tax year); earlier runs of the tax year count with their worked-out lines even
    while they are drafts (stage 5 will count only finalised runs); opening figures that cover the run's own month
    replace that month's income; a mid-period company transfer gets TDS, professional tax and LWF in both companies'
    runs (each worked out on its own days).
  - [ ] **ESIC v1 limits**: the daily-wage exemption of the employee's share (up to 176 a day) and the employer share
    waiver for persons with disabilities are not applied; ESI wages are the ticked earnings of the month.
  - [ ] **Professional tax**: annual-slab States (Manipur, Jharkhand) are entered as monthly slabs; a person who moves
    State inside a period pays by the State at its end.
  - [ ] **PF**: the EPS age limit counts the age on the first day of the period (a member turning 58 inside it keeps
    EPS that month); admin and EDLI-admin charges are the establishment's (stage 6 with the challan); VPF is not built.
  - **The half-of-wages rule - decided by the user 2026-12-09:** loan instalments give way (the run takes what fits after
    the other deductions, the rest stays owed on the loan); statutory amounts and typed inputs never give way, so they
    alone can still hold the person. Chosen while building - to confirm: the interest of a loan is taken before its
    principal; with several loans, in the order the loans were made; a month that takes less than the instalment shows
    no warning of its own (the loan's ledger shows what each month took). Court orders (attachment of wages) are not built.
  - [ ] Changing a component's ticks, a statutory setting or an employee's payroll facts is not flagged on a draft run;
    it counts on the next "Work out pay" ("Send for approval" works the run out once more first).
- **Stage 5, approval and finalising - built 2026-11-27** (the user approved: `ApprovalRequest.employeeId` optional +
  `companyId` - a request about a whole company; kind `PAY_RUN`, feature `PAYROLL`; `PayrollRun.status` IN_APPROVAL /
  FINALISED, `approvalRequestId`, `finalisedAt / ById`; `PayrollRunAcknowledgement` and the `PayWarning` list;
  `PayrollSetting`). Checks tab with 15 warnings, each acknowledged with a comment; "Send for approval" (`payroll.send`)
  works the pay out once more, refuses while anyone's pay is not worked out or a warning is open, and raises the request; withdraw and
  decide through the approval service; approved = final. **Decided by the user 2026-11-27:** fix everyone before sending
  (since 2026-12-31: or hold their salary and go on without them);
  every warning acknowledged; the pay-run chain has role steps only, each role with Payroll View and Salary View; no
  auto-approve or escalation to a manager; no chain = refused (no fallback approver); TDS counts finalised runs only by
  default and the tolerances are settings ("nothing should be hardcoded").
  **Still open:**
  - [ ] Approvers are paid in the run they approve (a company run) - the one exception to "nobody decides about
    themselves"; a separate approval for the approvers' own pay lines, if the auditors ask.
  - [ ] Acknowledgements stay when the pay is worked out again (only an input change or a refresh removes a person's);
    a BIG_CHANGE acknowledged before a recalculation is not asked again.
  - [ ] An old approval request of a run sent again links to the runs list, not to the run.
  - [ ] Reopening a finalised run is not possible by design (corrections as arrears, stage 7); a payment-time reversal
    waits for stage 6.
  - [ ] Other checks from the plan: same bank account on two employees (needs a hash column next to the encrypted
    account number - propose), paid after leaving, headcount = last month + joiners - leavers, a bank account changed
    shortly before the run; minimum wages per State (needs their dated rates).
- **Stage 6, slice 1 - salary register and payslips - built 2026-11-27** (the user approved: `LetterKind` PAYSLIP;
  `PayrollRun.payslipTemplateId / payslipsReleasedAt / ById`; `Payslip`). The register (`payroll.register.export`) is Excel
  from the run's lines, downloadable before the run is final marked DRAFT. Payslip templates are letter templates of kind
  PAYSLIP (HR changes the layout - the user, 2026-11-27: "the format will not be fixed"; following the greytHR payslip
  HR uses today). Released on a final run with a template (`payroll.payslips.release`); the job `payroll.makePayslips`
  makes, stores and e-mails a link; Pay & career › Payslips in self-service. **Decided by the user 2026-11-27:** build what
  needs no outside files first (slices 1-3); employees see payslips when HR releases them; a payslip is stored and never
  changes; full bank account number and PAN on the payslip; HR viewing someone's payslip needs Payroll + Salary View over
  the whole company; the e-mail carries a link, never the PDF; the leave table is on the payslip; the register can be
  downloaded as a DRAFT.
  **Still open:**
  - **Foundation built 2026-11-28 (three fields approved):** `PayrollRunLine.kind / statutoryRole / stateCode`
    are captured on calculation. Classified totals, membership, registers, new payslips/payment amounts use the saved
    kind/role; State is retained for the upcoming statutory grouping. Pre-snapshot lines remain unknown: header notice,
    classified outputs refused, drafts can recalculate, finalised rows never backfilled from today's masters. Stored
    payslips/existing payments stay readable. A separately reviewed historical reconciliation is still needed for old
    finalised lines, including their use in later TDS / previous-net comparisons; no historical writer is approved.
    Taxable and HRA classifications were added 2026-12-09. PF-wage flags, labels and registrations need their own
    historical requirements. Statutory deposits group by the saved role and State, and reject unverified kinds.
  - [ ] Waiting for finance's real sample files (never a layout from memory): the bank's salary upload and result file,
    the SAP upload layout and the account per component, which SAP field uses cost centre vs OUMIS (2026-12-02: `oumisPostId`
    and cross-company `costCenterId` are now stored per employee and exported on the payroll register); the PF ECR and ESIC
    upload files against a file the company uploaded before.
  - [ ] Payslip cutover (2026-12-12). Eight local company templates passed branded single-page synthetic previews.
    The larger default logo and demo-only preview identities were checked for all eight companies.
    Transfer the company records, template rows and corresponding stored artwork together and verify the target
    before release. Reach Vietnam World needs a confirmed company master before its letterhead can be assigned.
    Loan deductions appear as pay lines and as an insertable period total (2026-12-12). A separate loan balance table and LOP reversal field need agreed
    period-specific sources and rendering rules. Never copy values from the October samples.
  - [ ] Organisation cutover (2026-12-22). Local HRMS corrected 132 plant assignments and made 57 shared
    centres company-wide. 215 active working placements still conflict with their centre's plant, including
    RPL-SALES-VIETNAM where one active source row lacks a working plant. Recheck the target HRMS before rollout.
    HR and Finance to reconcile missing cost centres, similar cost centre
    names and working posts outside their cost centre's plant against the approved plant mapping. Confirm
    which assignment is authoritative before changing any post, HOD routing or cost allocation.
  - [ ] A payslip that fails to be made (e.g. its file cannot be written) is tried again each minute and listed in the
    job's run notes (job_runs), not yet on the run page.
  - [ ] No "download every payslip" (a zip) - it needs a library; ask first if HR wants it.
  - [ ] A leave spanning the pay period's end counts on its first day on the payslip's leave table (as in the ledger).
- **Stage 6, slice 2 - salary payments - built 2026-11-28** (the user approved: the access area `PAYROLL_PAYMENTS`;
  `PayrollPaymentBatch`, `PayrollPayment`, `PayrollPaymentHold`; `PayrollSetting.paymentDueDays`). Salary payments
  (`/manage/salary-payments`): "To pay & owed" (verified unpaid wages, days overdue, hold / release,
  pick people -> a batch) and "Batches" (open one: plain payment list, mark sent, paid with the day and reference,
  returned with the bank's reason, take out / give up while open); a payments line on the run page. **Decided by the user
  2026-11-28:** the flow above; a plain Excel payment list with full account numbers until the bank's format comes;
  paying is its own access area (finance, HR or both); the tables as approved.
  Sending, removal and cancellation of an open batch share a transaction lock (2026-12-09). Final-wage deadlines are
  visible during clearance and approval and follow the employee's working calendar from their exit date (2026-12-09).
  The owed list identifies runs with unverified unpaid pay lines and excludes affected employees from verified totals
  and new batches (2026-12-10). The historical reconciliation above is still needed.
  **Still open:**
  - [ ] The bank's own upload file and loading its result file (each payment marked paid / returned from it) - when
    finance gives the formats; the payment list then carries the account holder's name from the account (it uses the
    employee's name now).
  - [ ] The late-payment report (days late of each paid payment). (The books check - net pay = paid + in a batch + held +
    owed - is part of closing a month since 2026-12-09.)
  - [ ] Part payments (wages paid in parts) and an approved write-off of an owed amount (death, unclaimed after three
    years in West Bengal) - need the user's and counsel's rules (plan, decisions 1 and 38).
  - [ ] A salary account changed shortly before a batch, the first payment to a new account, the same account on two
    employees - flags on the batch (the last needs a hash column - propose).
  - [ ] Payslips are released apart from payment (the plan had "released after payment") - HR decides when; a check
    could warn when payslips are released before the money is sent.
  - [ ] Counsel to confirm the regular monthly deadline for the 26th-25th cycle. The regular setting
    `paymentDueDays` defaults to 7 days after the pay period ends.
  - [ ] Chosen while building, for the user to confirm: a batch-wide step (sent, paid, given up) covers the actor's own
    payment too (only individual steps on one's own payment are refused); a payment taken out of an open batch is kept
    as REMOVED with who and when (`removedAt / ById`, beyond the approved preview); a hold's "held at / by" are its
    created columns.
  - Months finalised in the HRMS but paid outside it would show as owed - Not needed (the user, 2026-12-09): practice months stay drafts, so no month the old payroll paid is ever approved here.
- **Stage 6, slice 3 - statutory deposits - built 2026-11-28** (the user approved: the access area `STATUTORY_DEPOSITS`;
  `StatutoryDueDate`, `StatutoryDeposit`, `StatutoryDepositGap`; `PayrollSetting.depositReminderDays`). Statutory deposits
  (`/manage/statutory-deposits`): each company's month and scheme of the approved runs - PF (EPF, EPS, EDLI), ESIC,
  professional tax and LWF per State - with what is due (worked out from the run, never stored), what is deposited, the due
  date and where it stands; a month's page records returns / challans (filed, paid), marks people left out of a PF / ESIC
  return and taken in by a later one, and downloads each person's figures (Excel); Due dates on Statutory settings; a daily
  reminder e-mail; Pay & career › Statutory deposits for the employee. **Decided by the user 2026-11-28:** all four extras
  (people left out, reminders, the employee's view, the figures sheet); income-tax challans with stage 7; PF admin charges,
  interest and damages typed from the challan as "other charges" (no rate); its own access area; each person's amounts only
  with Salary View over the whole company too; employees see a month once its payslips are released. Second round, the same
  day: company totals stay with the area even when a total is one person's (one left out, one person in a State); the UAN /
  ESIC numbers show with the area (needed to file); the reminder e-mails only until the challan is paid (people still left
  out stay on the page); employees see why they are left out.
  **Still open:**
  - [ ] **Due dates**: nobody has entered them yet (PF and ESIC the 15th, WB professional tax the 21st, LWF per State - to
    enter from the rules and check with the CA). They count from the pay month (November's pay, 26 Oct-25 Nov: due in
    December) - **the CA to confirm** for the 26th-25th cycle, as wages are paid in the following month.
  - Income tax (TDS) challans: built 2026-12-07 (stage 7, the tax year part 3 - below), salary TDS and consultants'
    TDS as two lines; the quarter's people and challans together: the quarterly TDS sheet (part 4, built 2026-12-08).
  - [ ] Interest, damages and late fees worked out (they are typed as other charges today); the "cost of late compliance"
    report; a screenshot when a portal is down on the last day.
  - [ ] The PF ECR / ESIC upload files and loading the portal's results (who went in) - when finance gives a file the
    company uploaded before; until then the figures sheet (our own layout) and people left out are marked by hand.
  - Books checks (deducted = deposited) close a month together with the payments since 2026-12-09 (`payroll.monthClose`).
  - [ ] What is due is added up by the statutory role and State each pay-run line saved when its pay was worked out (the
    classification snapshots merged the same day), so later master changes never re-split an approved month. Approved runs
    worked out before the snapshots are left out of the deposits (the list names them; their month's pages refuse) until the
    historical reconciliation above is agreed and done.
  - [ ] The ESIC monthly absence return (Form 8B as reported) and the minimum-wage checks - not built.
  - [ ] Someone left out who has left the company is still followed until deposited; the EPFO exit date is marked outside.
  - **Go-live**: months approved in the HRMS whose challans were paid outside it would show as overdue - Not needed (the user, 2026-12-09): practice months stay drafts, so no month the old payroll paid is ever approved here.
  - [ ] Chosen while building, for the user to confirm: what is due is added up with one SQL query (the first raw read
    aggregate in the code - a list of every month would otherwise read every person's lines); a paid return / challan can
    still be corrected or removed (each change kept in the change history); a supplementary return takes people in when it
    is recorded (or later, "Taken in by…").
- **Stage 7 started 2026-11-28 - decided by the user:** (arrears built 2026-11-28, the simple settlement with run kinds
  2026-11-29 - below) arrears first; run kinds (supplementary, settlement, bonus - the
  "one run per company and month" rule widened to "one regular run") when a part first needs them; a simple settlement in
  payroll first (the leaving date HR records; notice and clearance entered on the settlement - the exit module feeds it
  later); loans and advances planned into stage 7 (HR's lending-policy questions first - the DEFERRED entry below).
- **Stage 7, arrears - built 2026-11-28** (the user approved: `PayrollRunLine.arrearsOfRunId / arrearsWas / arrearsNow`;
  `PayrollArrearNote` - rebuilt with the pay, out of the change history; `PayrollSetting.arrearsMonths`). "Work out pay"
  pays the difference of each approved month within the look-back, worked out twice with today's settings (its own saved copy
  against today's salary history, attendance and dates); the Arrears tab of a run; "<component> - arrears <month>" on the
  payslip, arrears columns in the register; arrears count in the net, payments, deposits and this month's TDS (one-off).
  **Decided by the user 2026-11-28:** only salary, days and joining / leaving raise arrears (settings corrections are HR's
  and the CA's); 6 months back (a setting); an overpaid month is listed, never deducted; an open month's arrears wait and the
  run can still be sent; the notes kept out of the change history like the lines. **Chosen while building, left to "what is
  best for the overall system" by the user (2026-11-28):** a past month keeps its own work location, employment type and
  ESIC coverage; a reshuffle with the month up overall pays its statutory difference (below zero too); the arrear earnings
  already paid for a month count as its own and the deductions are worked out again on them (so a rate edited after earlier
  arrears never raises any, and the PF / ESI wages of a second arrear are only its own); an older change is listed once, in
  the run after it (since the last approved run was last worked out), with no month when it starts before the company's
  first approved run.
  **Still open:**
  - [ ] Settings corrections (a rate or component tick fixed later, "PF applicable" turned on for past months, PF that should
    have been deducted) - HR and the CA decide; the EPF rule lets the employee's share come only from that period's wages.
  - **Recovering an overpaid month - built 2026-12-09** (`payroll.arrears.recover`, the Arrears tab's "Recover"; the user
    approved the approval kind OVERPAYMENT_RECOVERY and `EmployeeLoan.overpaidRunId`, decided "instalments" and "through
    the approval service"). Chosen while building - to confirm: only a loan type without interest and without a taxable
    benefit can be used; the amount is at most what is listed; what is being recovered (requested, running or done) is
    not listed again, a rejected or withdrawn one is; without its own chain the request goes to the "Admin" fallback, as
    every employee request; PF, ESIC and tax of the overpaid month are not corrected (the CA to confirm).
  - [ ] Arrears of a person no longer in the run: a leaver's arrears are paid by their final settlement (built 2026-11-29);
    arrears that turn up after the settlement is approved, or of someone who moved company, are listed every time the pay is
    worked out until a payment after exit / supplementary run exists (catalogue L19 - a run kind of its own).
  - [ ] Months paid by greytHR cannot be worked out again (no run) - changes for them are listed as older; their arrears are
    typed as inputs or come with the cut-over's imported history.
  - [ ] A work location or employment type changed later for a past month does not raise arrears (the month's own are used);
    neither does a component's PF / ESI / taxable tick.
  - [ ] A component's "paid in full" tick (`cutForUnpaidDays`) changed after arrears were paid for a month with unpaid days
    moves that month's earnings a little (the arrears already paid went by the old tick) - exact only with a copy of what each
    arrear was worked out from (a table of its own - propose to the user if it ever matters). A salary row deleted for a
    month older than the look-back is not listed (only added or corrected rows are). The very first run of a company lists
    no older changes (there is no approved run to count from) - the cut-over handles the months before.
  - [ ] Ask finance (with the ECR / ESIC samples): an arrear line below zero (a reshuffle moving pay out of Basic - PF and
    PF wages come back negative) nets into the month's PF / ESIC totals and the person's figures; how the return wants it
    (netted in the month, or a supplementary return) is theirs to say.
  - Timing (measured 2026-11-28 with 2,500 made-up people, about the largest company): "Work out pay" 17 s with no approved
    month before it, 25 s with six in the look-back and nothing changed, 24 s with 100 back-dated raises, 26 s with a month
    locked again (everyone of it worked out again) - inside the step's 120-second limit.
  - [ ] A much larger company, or a longer look-back, may need arrears as a step of their own.
- **Stage 7, the final settlement - built 2026-11-29** (the user approved: `PayrollRun.kind` REGULAR / SETTLEMENT with one
  regular run per company and month, `PayrollSettlement` - leaver + leaving date, notice days short, clearance;
  `SalaryComponent.settlementRole`). **Decided by the user 2026-11-29:** the settlement pays the last salary (from the
  leaver's days before the month is locked; that month's regular run leaves them out - two earlier rules changed for it);
  a notice shortfall is deducted from the settlement (never from gratuity; the rest owed); HR types gratuity and leave
  encashment with the facts shown beside them; clearance blocks the whole settlement; when the leaving month's regular run
  was already sent or approved with the leaver, the settlement is in the next pay month without salary days; it goes along
  the pay-run chain. Code: `payroll/settlements/`, the run's Settlement tab, "New settlement" on Payroll.
  **Still open:**
  - [ ] HR's rules, so the system works the items out instead of HR typing them (as dated settings rows, never from
    memory): which leave types are encashed and at what day rate (Basic and DA / 30 or 26); what gratuity "wages" are and
    whether 4 years 240 days counts as 5 (the CA); the gratuity ceiling; the notice rate the appointment letter names; the
    notice days per category; a gratuity fund or insurer (finance).
  - [ ] Tax on the leaving items: gratuity and leave encashment are exempt only up to the law's limits (the lifetime limit
    for encashment) - today the component's taxable tick decides; above a limit, type the TDS (the CA).
  - [ ] Confirm when the employer is permitted to deduct notice recovery from wages (CA). Since 2026-12-09, any notice
    recovery entered on a settlement uses only the statutory deduction allowance left after other deductions and loan
    recovery. The unpaid amount is shown as owed. Collection of this balance remains open.
  - [ ] Automatically value exit encashment under agreed finance/exit rules. Current-policy approved leave encashments now debit the leave ledger and feed payroll once (2026-12-01); amounts manually typed as settlement inputs still do not imply a leave deduction. Do not enter an approved encashment source again manually.
  - [ ] The settlement statement PDF (catalogue L24 - with the letters module), the experience and relieving letters.
  - [ ] Waiving the notice recovery by a named approver with the reason (L5); per-department clearance (the exit module).
  - [ ] A payment held in Salary payments for earlier months is not shown on the settlement - it is released there (a whole salary
    held back is paid by the settlement, 2026-12-31).
  - [ ] Money that turns up after the settlement (L19), death in service (part K), retrenchment compensation (L22), the
    statutory bonus in proportion (L11) - each when its part is built.
  - [ ] A settlement in the month after the leaving month (no day in its pay period) has no professional tax or LWF
    (confirmed by the user 2026-11-30; the CA to confirm the law). Professional tax is worked out on the month's
    whole gross, so gratuity and encashment typed in it count towards the slab. The CA should confirm the earnings
    included in the applicable professional tax slab. The deduction cap uses the separate statutory wage classification.
  - [ ] Deposits with a settlement in a month: the month's due is added up over all its approved runs (the regular run and
    its settlements), so a settlement approved before the regular run shows a part of the month until the regular run is
    approved; "payslips released" holds once every run of the month has them.
- **Closing a month - built 2026-12-09** (`payroll.inputs.close / reopen`, `payroll.monthClose.get / close / reopen`; the
  user approved `PayrollRun.inputsClosedAt / ById / inputsReopenReason` and `PayrollMonthClose`, and decided: a "Close
  inputs" button, close when the books match, a record only, one person with the three areas at Edit). Chosen while
  building - to confirm:
  - [ ] The month is the company's pay month as a whole - its regular run and every other run of it; any run of it not
    approved stops the close.
  - [ ] "Paid" counts what the payments paid; someone paid other than their net pay stops the close (listed). A payment
    returned by the bank counts as still owed.
  - [ ] A scheme "more deposited than due" stops the close (to check), as one not deposited does; people left out of a
    PF / ESIC return are allowed.
  - [ ] The figures kept with a close are company totals and the held people - shown to the three areas, as Payroll
    payments shows them.
  - [ ] Closing inputs freezes only what is typed: approved overtime, leave encashment, canteen charges and loans still
    feed the pay when it is worked out again.
  - [ ] Not built: a list of every month and where it stands (open / closed) - each month is closed from its run page.
- [ ] Employee run inputs: calculated items and backdated salary arrears (typed one-off earnings / deductions and
  component codes: stage 2; payable and unpaid days, component proration and the earned gross: stage 3, built
  2026-11-27 - to be checked against a register; **uploads built 2026-12-09** - `payroll.inputs.sheetRead / sheetCheck /
  sheetReport`, one row per employee and one column per component, the user decided "added, or replaced when ticked").
  Chosen while building - to confirm:
  - [ ] The sheet's own note goes on every input; a "note" column, where a row has one, takes its place for that person.
  - [ ] Only people of the run are matched (the run's copy of the code or the code today); someone not in the run is
    left out and listed, never added to the run.
  - [ ] Ticked "replace": a blank cell removes that person's inputs of that component - the sheet is taken as the whole
    month's figures of its components for its people (people not in the sheet keep theirs).
  - [ ] A sheet uploaded twice without the tick doubles the amounts - the check warns about each person concerned.
  - [ ] The uploaded file is not kept; each input is in the change history.
- [x] **Draft calculation salary holds and releases — built 2026-12-11, changed 2026-12-31** (no longer stops the run: "Held salaries" above; `MANUAL_HOLD` + `payroll.people.{hold,releaseHold}` with non-self guard; off-cycle `BONUS` and `SUPPLEMENTARY` pay runs also built 2026-12-11 alongside `REGULAR` & `SETTLEMENT`). Payment-stage holds remain on `/manage/salary-payments`.
- [ ] Run output bundles: bank payment files and SAP GL/JV mapping/exports (payslips and one's own payslips: stage 6
  slice 1, built 2026-11-27; month-over-month regular run variance report + Excel export: stage 7 slice 3, built
  2026-11-30, `payroll.variance.*`, run **Variance** tab).
- [ ] ECR, ESIC return, PTRC and Form D outputs from a finalised run (the calculations and dated rates: stage 4, built
  2026-11-27; the deposits, challans and a plain figures sheet per person: stage 6 slice 3, 2026-11-28 - the upload files
  wait for finance's samples).
- [ ] Income tax: the official quarterly statement and yearly certificate files (the CA's sample layouts - the plain
  data sheets are built: part 4, 2026-12-08, below); agree tax residential status (item 11). Proofs and HR's review
  (part 2) and the challans (part 3) are built. (New-regime monthly TDS and opening figures: stage 4, built 2026-11-27; the regime per tax year, employee
  declarations and the old regime worked out: stage 7, the tax year part 1, built 2026-12-04 - below.)
- [ ] Annual bonus true-up and retroactive arrears scheduling (**bulk annual increments from Excel built 2026-12-11** via `jobChanges.bulkRevisions.*` in Pay & career › Raise a change, routing valid rows through existing per-employee `SALARY_REVISION` approval chains; historical CTC `Employee Remarks`, probation-hold/stipend targets and greytHR modifier attribution preserved in `EmployeeSalary.note` on `2026-12-12`).
- [ ] **The cut-over (stage 7, started 2026-12-08).** Decided by the user: opening salaries are loaded once from
  HR's sheet with no approval per person; a practice (parallel) month stays a draft and is never approved.
  - **Opening salaries: built 2026-12-08** (`employees/opening-salaries/`, three APIs, no schema change). Chosen while
    building - to confirm:
    - [ ] While any row is to correct, nothing is saved (the employee import's way); rows that cannot be loaded for a
      reason outside the sheet (not found, no access, a leaver, already has a salary) are left out, listed, and do not
      block.
    - [ ] An employee number matches with its leading zeros apart when exactly one employee has those letters and that
      number AND the name in the sheet agrees with the name on record (the same words, a middle name or initials left
      out, or the first and last words) - otherwise the row is to correct and HR writes the full code. Checked against
      HR's sheet 2026-12-08: no number matches as written, more than half match this way, none ambiguously; most of
      those agree by name and some dozens do not. The rest of the sheet's numbers are not in the system at all: leavers,
      or the sheet is older than the employee master.
    - [ ] The sheet's own total (monthly total or annual fixed CTC) is compulsory and each row must equal it - to the
      paisa for the monthly total; the annual figure either as 12 x the monthly amounts or as the whole-rupee CTC.
    - [ ] Amounts are never rounded: a cell with more than 2 decimals is to correct in the sheet (a handful of rows of
      HR's sheet have formula results like that).
    - [ ] A salary counts from the day HR types, or the day of joining when later; one country and currency per sheet.
      Overseas sheets require a matching work location. Other countries and leavers are skipped (2026-12-14).
    - [ ] A second upload replaces an opening salary an earlier upload loaded (a draft pay run's copy does not stop
      it; a run sent for approval or approved does). Anyone with a salary from an offer or a job change is never touched.
    - [ ] The uploaded file is not kept - each salary is in the change history. The full row list is an Excel
      download with no amounts.
    - [ ] **To approve (schema):** a value of its own in `SalaryReason` for an opening salary (today `OTHER` with no
      job change request and no approval tells it apart, and the salary history shows "Other").
  - **The dev database is 100 test employees since 2026-12-08** (the user's request, this once, with a backup in
    `private/backups/`: `npm run keep:test-employees` - one reporting tree under SUPERADMIN, the role logins and
    everyone with records kept, permanent / trainee / consultant / contract staff - 94 of them in three India-payroll
    companies (65, 28 and 1) and 6 in overseas ones; each with a salary by the rule an offer follows - a salary structure's breakup from a made-up CTC,
    or, where no structure matches (consultants, overseas staff), the whole amount typed on one line). No apprentice
    exists among them. As everyone there now has a salary from "an offer", the opening-salaries import leaves all of
    them out on that database - to try it there, use people added afterwards.
  - [ ] **Before any practice month, HR / the CA must fill in** (checked on the dev database 2026-12-08: almost
    nobody has a work location, PF / ESIC details, a PAN or a salary bank account yet, and no statutory rate,
    tax slab or due date is entered): the work location of everyone (the State for professional tax and
    LWF), PF / ESIC details, PANs and bank accounts (the employee import has the columns), every dated rate and slab
    on Statutory settings (since B1, 2026-12-10, also the least share of wages - without it everyone with deductions is
    held), the wage classification of every earning (Salaries › Salary components), and six salary components HR's sheet has and the system has not (Telephone Reimbursement,
    Personal Development, City Compensatory, Internet, Telephone and Other allowance). The salary sheet on this machine
    may be old (a sibling workbook carries a 2022 export stamp): HR to confirm which sheet is current.
  - **Payroll readiness & missing-records audit: built 2026-12-11** (`payroll/readiness/`, `payroll.readiness.{get,export}`, Payroll › Payroll tools › Readiness & missing data): highlights unconfigured statutory rates, PT/LWF state coverage, tax slabs/window/claim heads, due dates, salary component flags, approval chains, attendance lock, holidays, and loan types, plus field-level scoped follow-up rows and Excel export (`payroll-readiness-YYYY-MM-DD.xlsx`) for active employees missing salary, work location/state, PAN, Aadhaar, UAN, DOB, or bank account.
  - **The register comparison: built 2026-12-08** (`payroll/comparison/`, three APIs, the pay run's Compare tab;
    comparing stores nothing - keeping a comparison came 2026-12-09, below). Chosen while building - to confirm:
    - [ ] A register row is matched only to a person of the run (the run's copy of the code, the code today, or with
      the leading zeros apart when the name agrees); anyone else reads "not in this pay run".
    - [ ] Money differs beyond a tolerance HR types for each comparison (0 = to the paisa); days differ at all. The
      difference shown is the run less the register.
    - [ ] A figure the run has not worked out (someone whose pay is held) is a difference of its own, never a zero.
    - [ ] A component's figure in the run adds the arrears of earlier months to the month's own line.
    - [ ] A deduction the register writes with a minus sign is read without it (counted and said on the result).
    - [ ] The suggestions for the days, gross, total deductions and net go by plain English headings ("Paid days",
      "LOP", "Gross", "Net pay"...) - only suggestions, HR confirms each column.
    - [ ] It works on a draft and on an approved run alike; the Excel of a draft says DRAFT on every sheet.
  - **Keeping and signing off the comparison: built 2026-12-09** (`payroll/comparison/`, five more APIs, the Compare
    tab's "Kept comparison" panel; tables `PayrollComparison` / `PayrollComparisonItem` approved by the user, who also
    decided: the register file is kept, the sign-off goes through the approval service, a signed-off comparison is
    marked outdated when the pay is worked out again). Who makes the register today, and which month, are still for the
    user / HR to say. Chosen while building - to confirm:
    - **Confirmed by the user 2026-12-09** ("whichever is best for proper records"): the tables stay as built - a
      signed-off comparison stays as the record beside the fresh one - and the database now refuses a second open
      comparison for a run (the partial unique index `payroll_comparisons_one_open`).
    - [ ] Against the proposal the user approved: the `unit` column was left out as derivable (days or money follows
      from the figure), `payrollRunId` is not unique in the table (see the line above), and two lists (database enums)
      were added - where a row stands, and which of the register's own figures it is. A "no" to any of these needs a
      follow-up migration.
    - [ ] A final settlement's run is refused: a register is compared with a company's regular run only.
    - [ ] A reason stays on a difference that is still the same (the same person, figure and two values) when the
      comparison is kept again - also from a signed-off one to the fresh one after it.
    - [ ] Every listed row needs a reason before sending - also the people on one side only and the rows to correct.
    - [ ] An outdated comparison is neither sent nor approved (the approver is told why); a sign-off blocks nothing
      else - the first real run is not held back by a missing sign-off.
    - [ ] Its approval reuses the PAYROLL feature (no new feature value), with the pay run's chain rule: role steps
      only, each role with Payroll View and Salary View.
    - [ ] The register file of a comparison that is replaced is deleted from file storage; a signed-off one's is kept.
    - [ ] At most 20,000 differences are kept. The totals per figure and "paid in the run with no column in the
      register" are not kept - they are in the comparison's Excel before it is kept.
    - [ ] In the change history a difference's two amounts show with Salary View, everything else with Payroll View.
    - [ ] Later: an Excel of a kept comparison with its reasons; a reason picked from a list HR builds; sending a
      kept comparison back for correction (the pay run's send-back is not built either).
  - [ ] **It cannot be tried on real figures yet:** a draft must be worked out first, which needs everyone's work
    location and statutory details, a locked attendance month and the dated rates on Statutory settings (none entered
    on the live system - they are the CA's / HR's to enter, never seeded).
  - **The dev database has a made-up practice month since 2026-12-09** (the user: "fill made up data for the 100
    employees"; a backup from before it in `private/backups/`): `npm run fill:test-payroll` - "PF wages" on Basic and a
    salary component for each statutory amount, MADE-UP rates, slabs and limits (each marked so; the tests' values), a
    work location, PF / ESIC answers, a PAN and a salary bank account for the people of the India-payroll companies
    (plainly made-up numbers), made-up punches for November 2026 (26 Oct - 25 Nov) with that month locked, and the three
    companies' draft runs of November worked out. Nothing there is a real rate. Held in those runs, as the rules say:
    the consultants (their TDS is typed) and two people whose salary starts after their joining date.
    - [ ] The script's own picks, for test data only: PF for permanent and contract staff, none for trainees; only Basic
      counts as PF wages; everyone at the one work location; no due dates, tax-year periods or claim heads.
  - **Opening tax figures and running loans from a sheet: built 2026-12-09** (`payroll.taxOpenings.sheetRead / sheetCheck
    / sheetReport`, `loans.sheetRead / sheetCheck / sheetReport / takeBack`; no new table). The user decided: existing
    tax figures are replaced only when ticked for the upload; paise are rounded to the rupee; a loan brought over by
    mistake may be taken back while nothing was recovered on it here. Chosen while building - to confirm:
    - [ ] Existing tax figures are replaced only where the uploader also has Salary View over the person's company
      (the list already hides those amounts from them).
    - [ ] The tax sheet has no rule about leavers or overseas companies - as the single entry has none.
    - [ ] A loan's reference in the old system must be a column of the sheet (never made up); the same reference twice
      for one employee in a sheet is to correct; one already brought over is "already brought over".
    - [ ] The loan type is matched by its name; without a rate column a loan takes its type's own rate of today. With a
      rate column, a blank cell is to correct for a type that charges interest and reads as 0 for one that does not.
    - [ ] A blank "principal already repaid" cell reads as 0 (nothing repaid yet - the whole amount is owed).
    - [ ] A percentage-formatted cell now reads as the number shown (6% = 6) in EVERY Excel upload, not only these two -
      checked: the other uploads (canteen, employee import, leave balances, punches) have no percentage column.
    - [ ] The sheet replaces existing opening tax figures only with Salary View over the person's company as well; the
      single entry on the page asks for no Salary View to change them (its list hides the amounts and the change button
      without it, the API does not refuse it) - to align one way or the other.
    - [ ] A day is read from a date cell or text that reads one way (30-Nov-2026, 2026-11-30) - 05/06/2026 is to
      correct; a month from a date cell or "Nov 2026"; a percentage cell reads as the number shown (6% = 6).
    - [ ] A loan taken back is CANCELLED and kept with its opening row; the reason is written at the end of the loan's
      own reason (there is no column for it - a column would be a schema change); its reference may be brought over
      again, by the sheet or the single entry.
    - [ ] The uploaded sheets are not kept (as the opening salaries' is not).
    - Every sheet now finds its people with the one `whomRowsMean` (opening salaries and the register comparison moved
      onto it 2026-12-10). Chosen while building, to confirm: someone outside the uploader's access is left out before
      matching (`sees`), so the tax and loan sheets no longer say "found as <code>" or "several" about such a person -
      it reads as nobody, as the opening salaries always did; a row whose name differs is to correct before any other
      check of it (a leaver's row with another name is to correct, not "has left").
  - **Old months' payments and statutory deposits - decided 2026-12-09, nothing to build:** salary payments owed,
    deposits due, the overdue reminders and the quarterly TDS sheet count only pay runs approved here, and the months the
    old payroll paid are never approved here (practice months stay drafts), so none of them shows as owed or overdue.
    The user decided: the go-live quarter's TDS return is combined by the CA (the old payroll's report for its earlier
    months, our quarterly sheet for the rest); employees' old payslips are not brought over (self-service shows payslips
    from the first month paid here). Arrears of the old months are listed as older (typed as inputs when needed).
  - [ ] Cut-over acceptance: who signs the comparison off, and the first real month.
**Payroll build order approved 2026-11-26:** (1) draft foundation above; (2) employee population, effective salary
snapshots and monthly inputs; (3) locked attendance, payable days/LOP and gross earnings; (4) statutory/other deductions,
net and rounding; (5) review/approval/reconciliation/finalization; (6) registers/payslips/bank/payment; (7) arrears, loans,
F&F, annual/tax outputs and parallel-run cutover. Propose each later model/field before adding it. Stages 1-5 are built
(2026-11-27), stage 6 slice 1 (register, payslips, 2026-11-27), slice 2 (salary payments) and slice 3 (statutory deposits)
2026-11-28; stage 7 started with arrears (2026-11-28).

**Important differences from main:** new has group-wide attendance locks and two-half attendance facts. Main's
company locks, SQL triggers, separate approval lifecycle, rupee rounding and post-cutoff assumed-presence policy are
not copied. The cut-off treatment follows the user's instruction of 2026-11-27 (a run pays its attendance cycle - see
"Pay period" above, confirmed the same day). The divisor, proration and rounding were decided by the user on 2026-11-27
(stage 3) and are checked against reconciled greytHR samples in the parallel run. No old rates are seeded: the statutory
figures are entered on Statutory settings and verified by the CA.

- **PRESENT:** salary structures/calculation, dated employee salary/history and individual approved revisions,
  promotions and transfers. Reuse Organization, employees and job-changes; these are not missing payroll modules.

#### Lifecycle extensions remaining (updated 2026-12-02)

**Reference:** `backend/src/modules/lifecycle/probation/`, `separation/`, `boarding-exit.service.ts`,
`frontend/src/pages/lifecycle/`. **Needs:** HR's review/notice/clearance rules and payroll for financial settlement.
See items 5, 24 and 26; reuse employee dates, letters, HOD appointments and approvals.

- [x] Probation review/evaluation, configurable approval, due reminders, confirmation/extension application, salary switch and confirmation letter (2026-12-01).
- [x] Resignation submission, appointment-notice snapshot/HR resolution, calendar-month full-notice approval gate, approval/rejection/withdrawal, scoped register/Excel and company clearance policies (2026-11-30).
- [x] HR termination, separate notice waiver approval and approved-date employment/payroll handoff (2026-12-02).
- [ ] Absconding/show-cause and amendments to an already-approved LWD need HR rules; do not silently rewrite signed exits.
- [x] Ordered configurable clearance and exit-linked experience/relieving letters; F&F reuses existing Payroll calculation/review/payment and checks HR closure (2026-12-02).
- [ ] Automatic statutory exit valuations, loan recovery and payroll filing formats retain their existing finance-policy prerequisites.
- [x] Immediate LWD business-access cutoff, scheduled HOD/session closure and retained own exit/document access (2026-12-02).
- [ ] External applications and other assignment types require their owning integration rules; HRMS does not pretend to revoke external IT accounts.
- [ ] Scheduled joiner/leaver email/configuration remains (item 32); recorded-date report + Excel are built 2026-11-25.
  HR Head receives it, Super Admin configures others; agree time/coverage and schema before enabling delivery.
- **PRESENT:** manual confirmation-date editing, manual issue of employee letters, job changes/transfers and dedicated lay-off register/entry screens (`/manage/layoffs`, 2026-12-12).
  Dedicated resignation ESS/register/policy screens are built (2026-11-30); avoid rebuilding existing APIs.

#### Attendance and biometric devices — DEFERRED extensions

**Reference:** `backend/src/modules/attendance/`, `backend/src/jobs/worker.ts`, attendance/team screens.
**Needs:** IT's device connection details/codes, HR's OT and closure policy; payroll where amounts are involved.
See items 19, 28 and 29.

- [ ] Kent rollout (2026-12-15): confirm the accounts Kent will send to the signed swipe API and check live
  device-selected directions and retries. Device health, enrolment verification and a quarantine/replay UI await
  separately agreed requirements.
- [ ] Working-day OT detection, full/partial approval, rejection, conversion to comp-off, decision deadlines/lapse
  and summaries. Keep existing weekly-off/holiday comp-off claims.
- [ ] Short permission with in/out times — **INTENTIONALLY DEFERRED** on 2026-11-22 (item 29).
- [ ] Consecutive-absence cases, stages, follow-up letters and scheduled scans; HR must explicitly enter thresholds and policy. No seeded four/seven-day defaults (user decision, recorded 2026-12-01).
- [ ] Manager month sign-off and separate week close; agree their purpose alongside the existing month lock.
- [ ] Roster publication status/revisions, coverage/meters, publication notifications and deadline reminders;
  assess what the current grid already supplies before adding any endpoint.
- **PRESENT:** shifts, patterns, dated policy, corrections, rosters/publishing, approved shift changes/swaps,
  regularization/OD, muster exports and month locking. Old shift bidding is **DECISION NEEDED** if distinct from swaps.

#### Leave — INTENTIONALLY DEFERRED extensions

**Reference:** `backend/src/modules/leave/` and attendance blackout configuration. **Why waiting:** the user chose
on 2026-11-22 to finish the core flow first. **Needs:** policy selection; encashment needs payroll/exit. Item 29 owns details.

- [ ] Location blackout dates; statutory exemption limits and automatic exit encashment valuation await approved finance rules. Current-policy leave encashment, OT and leave correction/resubmission are built 2026-12-01.
- [ ] Handling pending requests when locking attendance. Explicit company-transfer balance carry is built 2026-12-01; changed balances pause for HR review, and source-company encashment is completed before moving.
- **PRESENT:** type rules, ledger/credits/lapse, balances/import, apply/preview, cancellation, team coverage, register,
  comp-off claims/expiry and recounting. Keep the new calendar-year and December/January balance decisions.

#### Approvals, offers and letters

**Reference:** `backend/src/modules/workflows/`, `lifecycle/offers/`, `letters/`.
**Needs:** delegation authority, candidate-subject design, letter approvers and held-request expiry policy. See items 2, 5, 18, 24.

- [x] Approval delegation while away — implemented 2026-12-01; non-confidential named steps opt in, scopes and history retained.
- [x] Correction adapters for job changes, shift changes, regularization/OD, holiday comp-off, family/nominee changes, and separation — implemented 2026-12-01 (alongside existing leave/cancellation, probation, working-day OT and encashment adapters) with their existing domain validations and editable forms. Remaining if ever needed: payroll-run (`PAYROLL`) send-back and expiry of requests held for broken routing (separate).
- [ ] **INTENTIONALLY DEFERRED:** offer approval before sending (skipped 2026-11-16). Implement only when selected,
  using the existing approvals service with candidate subjects and an agreed chain.
- [ ] **DECISION NEEDED:** letter-signature approval and user-defined letter kinds/codes; new currently has nine fixed kinds (the payslip 2026-11-27, the CTC statement 2026-12-10).
- **PRESENT:** configurable approval chains, SLA actions/escalation/expiry, routing holds/retry, reminders, job/leave/
  regularization/OD/comp-off/shift-change approvals, editable templates and manual employee-letter issue.
  Held-request expiry is distinct from the existing timed approval-step expiry.

#### Employees, documents and imports

**Reference:** `backend/src/modules/employees/`, `documents/`, `bulk/registry.ts` and `bulk/importers/`.
**Needs:** sensitive-column merge rules, expiry-bearing document types and permissions per imported person.
See items 12, 13, 18 and 27.

- [ ] **DEFERRED:** sensitive ID/bank/statutory import columns (Aadhaar, PAN, UAN, PF/ESIC, salary bank account),
  encryption, existing-value matching and per-row access checks.
- [ ] **DEFERRED:** document expiry dates/status and attention filters. Reminder jobs are an additional new need;
  the previous comparison found no working expiry-reminder job in main.
- [ ] **DEFERRED with owning module:** salary-assignment/payroll-input, legacy-loan, asset, holiday, statutory-rate
  and PT-slab imports; preview/commit/discard and error-report workflow. Reuse current imports where sufficient;
  a generic import framework is not a requirement by itself.
- **DECISION REVISED (2026-11-25; family/nominees built 2026-12-01):** the user selected employee family/nominee
  submissions and document uploads with HR review. Own uploads (`employees.documents.*`) and encrypted family/nominee/Form F
  change requests (`employees.profileRequests.*`, item 32.4) are built. Direct canonical profile editing remains HR-only.
  The earlier submission exclusion no longer applies to these named flows.
- **PRESENT:** employee import/update/history/error files, punch upload and opening leave-balance import.

#### Loans and advances — built 2026-12-02 (payroll stage 7)

**Built** (`backend/src/modules/loans/`, `/ess/loans`, `/manage/loans`; the user approved `LoanType`, `EmployeeLoan`,
`LoanRecovery`, `LoanPause`, `PayrollRunLine.loanId`, `SalaryComponent.loanRole`, two dated statutory rates and the
approval kind LOAN). **Decided by the user 2026-12-02:** all five kinds of the old HRMS; the old eligibility checks as
HR's settings per loan type; the employee asks in self-service through the approval service; repaid from pay, a leaver's
balance from the final settlement (never gratuity, within half of the wages), the rest owed; paid out per loan - with
salary or outside payroll (as Keka does; the old HRMS recorded no pay-out at all).

**Confirmed by the user 2026-12-03:** an approved loan is paid out with salary unless HR switches it to "outside
payroll"; recording a pay-out outside payroll, an early payment and a paused month is one person's (Payroll Edit over
the whole company, in the change history, never on one's own loan) - **a write-off goes through the approval service**
(kind LOAN_WRITE_OFF with its own chain, built 2026-12-03); interest is charged only in the months an instalment is
taken (none between the pay-out and the first recovery month, in a paused month, or on what a settlement takes); a
settlement applies its remaining statutory deduction allowance to loan recovery first, then to notice recovery.

**Still open:**
- The starting chains for "Loan or advance" and "Loan write-off" (the user, 2026-12-03, migration
  `loan_approval_chains`): the borrower's reporting manager, then the HOD of their department, no time limit - HR changes
  them on Approval rules (e.g. finance for a write-off).
- [ ] A payment or a pause is refused, and a write-off is not approved, while a pay run waiting for approval holds the
  loan's instalment; two runs sent at once that both take a loan's last instalment make the second approval fail (withdraw it
  and work it out again).
- [ ] HR to enter the real lending policy as loan types (nothing is seeded) and create the components: one "Loan paid out", one "Loan interest", a "Loan recovery" per register column.
- [ ] The CA to confirm the cheap-loan taxable benefit (the benchmark rate and exemption limit are dated rows on
  Statutory settings; the rule used: what is owed x (benchmark - loan rate) / 12, nothing while the person's running
  loans together are within the limit; medical loans are not treated apart).
- [ ] A reducing-balance loan's interest is worked out on what the ledger says is owed: two draft runs open at once
  (two months) both see the same balance until the first is approved - work the later one out again after approving.
- [ ] "Earned gross" on a run includes a loan paid out with salary (it is an earning line that is not wages) - a label /
  split on the run header and register if finance wants it apart.
- [ ] Top-up of a running loan; changing the instalment (restructuring); several pay-outs of one loan. (An overpaid month
  is recovered since 2026-12-09; the notice shortfall a leaver still owes stays outside payroll - decided by the user
  2026-12-09: finance recovers it, nothing is built.)
- [ ] A register / Excel of the loans (the loans running in SAP / greytHR come from a sheet since 2026-12-09 -
  `loans.sheetRead / sheetCheck / sheetReport`, or one by one with `loans.bringOver`); the loan on the payslip shows as its component line, not with the balance still owed.
- [ ] A loan whose borrower moves company: the balance stays on the loan and is recovered by the new company's runs
  (the loan follows the employee) - finance to confirm the books (catalogue: "moves to the new company's books").
- [ ] A travel advance settles against the travel module's claims when that exists; today it is recovered like an advance.

#### The tax year, part 1: regime, declarations, the old regime — built 2026-12-04 (payroll stage 7)

**Built** (`backend/src/modules/payroll/tax-declarations/`, the claim heads in `payroll/statutory/`, the rule in
`payroll/deductions/`; pages Pay & career › Income tax, the IT declaration (2026-12-22), Payroll › Income tax and its
Claim heads tab (on Statutory settings until 2026-12-22); the user
approved `TaxClaimHead`, `TaxYearSetting`, `TaxRegimeChoice`, `TaxClaim`, `TaxRentClaim`, `IncomeTaxSlab.ageFrom`,
`SalaryComponent.taxRole`, seven statutory parameters, and removing `EmployeeStatutory.taxRegime`).
**Decided by the user 2026-12-04:** four parts - (1) the regime per tax year, declarations, the old regime worked out,
the tax sheet; (2) proofs and HR's review; (3) TDS challans on Statutory deposits; (4) the quarterly statement and the
yearly certificate as plain data sheets (official layouts wait for the CA's samples). A declared amount lowers the tax
at once, until proofs are due - then only what HR accepted with proof. HR's review is a payroll review list (accept in
full / in part / reject with a reason per line), not the approval service. The regime is chosen in a period HR opens,
then locked (HR changes it with a reason); one period for every company. Declarations are seen with Payroll over the
whole company (the tax sheet also needs Salary View); HR may enter a declaration for an employee (a paper form), never
their own. The single regime field and "the old regime holds the person until HR types the TDS" (both 2026-11-27) are
replaced. Asked after the build, the same day: the old regime is not chosen (by the employee or HR) and rent is not
declared until the CA's figures of that tax year are entered - never a choice that only gets the pay held; and HR alone
may still correct the regime and declaration of the tax year just ended (employees: the current and the next).

**Chosen while building - to confirm with the user / the CA:**
- [ ] The rebate's marginal relief (tax never more than the income above the rebate limit) is given in the new regime
  only; the old regime gets the rebate up to its limit and nothing above it. (The CA.)
- [ ] Senior citizens' slabs go by the age reached by 31 March of the tax year; someone whose 60th birthday is 1 April is
  not senior for the year ending the day before (the department's circulars may count them - the CA).
- [ ] The months inside an employee's opening tax figures are taken as typed: no house-rent exemption and no pay-run PF
  or professional tax is counted for them (the figure HR types is taken as already net of what was allowed).
- **Updated 2026-12-09:** approved earnings use their saved taxable and HRA classifications. Arrears carry those
  classifications into the month that pays them. Older runs without the snapshots retain their recorded TDS and
  have unknown taxable pay. Historical reconstruction awaits verified source evidence and an agreed reconciliation
  process. Automatic TDS can use verified opening figures covering the missing months; Finance can also enter a
  reviewed manual TDS amount.
- [ ] A month's own PF / professional tax of the arrears paid with it reach the head only from the next month (as that
  month's saved lines); months still to come are projected at this month's PF and professional tax.
- [ ] An employee may declare in either regime (heads marked for both count in the new one); the old regime counts as
  "ready" once its standard deduction, rebate and the slabs for everyone (age 0) exist - senior slabs alone are not enough.
- [ ] One's own tax sheet counts a month only once its payslips are released; before that it is an estimate.
- [ ] The employee's sheet does not count a running loan's taxable benefit or typed inputs of the coming month (the pay
  run does) - an estimate.
- [ ] HR sets a regime on any day with a reason of at least 3 characters; a regime switched in the middle of the year
  catches the whole year's difference up over the months left.

**Still open:**
- **Part 2 - proofs and HR's review, built 2026-12-07** (the user approved `TaxYearSetting.proofFrom / proofTo`, the
  review fields on `TaxClaim` / `TaxRentClaim`, `TaxProof`). Decided by the user: only accepted amounts count from the day
  after the proof period (until then as typed); the employee's declaration is locked from the period's first day - they
  attach proofs, HR corrects; rent is reviewed as the rent a month the receipts prove, per row. Chosen while building - to
  confirm:
  - [ ] HR may accept a line without a proof file (a paper proof seen at the desk); at most 10 files a line, 5 MB each.
  - [ ] A line whose amount, head, months, rent or city changes goes back to "to review" (a reworded description or a
    changed landlord does not); the employee adding another proof to a reviewed line sends it back too.
  - [ ] The employee removes their own proof only inside the period and before the line is reviewed; HR any time.
  - [ ] "After the period" is by today's date when pay is worked out - a run of an earlier month worked out again after
    the period counts accepted amounts only.
  - [ ] No e-mail yet when the proof period opens, a line is not accepted, or the period is about to end; no Excel of the
    review; the landlord's PAN is not checked against the proof.
- **Part 3 - TDS challans, built 2026-12-07** (the user approved the schemes `INCOME_TAX` / `INCOME_TAX_FEES`,
  `StatutoryDeposit.bankCode`, `StatutoryDueDate.specialMonth / specialDay`). Decided by the user: two lines a month -
  salary TDS and the consultants' TDS on fees; employees see their own income tax among their statutory deposits; a TDS
  challan is recorded only once paid, the same challan never twice. Chosen while building - to confirm:
  - [ ] Whose tax is "fees": the people the run had as CONSULTANT in their last stretch of the pay period (the run's own
    copy); a settlement without days in its period has no stretch and counts as salary.
  - **Updated 2026-12-09:** salary TDS uses the completed salary payment date for the reporting month, due date,
    challan allocation, reminders and employee deposit status. Return and retry follow the current completed payment.
  - [ ] **Cutover reconciliation:** compare any existing salary challans entered under payroll months with payment
    evidence and Finance's filings. Existing allocations remain visible and are never moved automatically. Record salary
    paid outside HRMS through Salary payments with its actual date. Nil-net salary has no payment event in the current
    payment workflow and needs separate CA reconciliation if there is TDS to account for.
  - [ ] Capture consultant fees' book-credit date for reporting on the earlier of credit or payment. The fees workpaper
    and deposit tracker currently use the payroll month. Finance verifies the filing dates against the books.
  - [ ] The bank code is 3-12 letters / digits and the serial number free text - their exact forms are the CA's to give
    (the old HRMS used 7 and 5 digits); the payment reference kept is "<bank code>-<serial number>".
  - [ ] One challan deposits one pay month of one line; a challan covering several months is entered once per month
    only by splitting it - not possible with the same serial number (to solve if finance pays that way).
- **Part 4 - the quarterly and yearly sheets, built 2026-12-08** (`payroll.deposits.taxQuarter`,
  `payroll.taxDeclarations.yearSheet`; no new tables). Decided by the user: both sheets carry the full PAN, with Salary
  View over the whole company (the quarter with Statutory deposits, the year with Payroll); employees get no yearly
  document from the system yet; plain Excel sheets, never the official file. Chosen while building - to confirm:
  - **Updated 2026-12-09:** salary quarters and the annual Salary payments sheet use actual payment dates, including the
    April boundary. The annual calculation workpapers still follow the payroll month and are labelled accordingly.
  - [ ] Everyone paid in the quarter is listed on their line, also with no tax deducted (HR filters as the return asks).
  - **Updated 2026-12-09:** the quarterly and annual taxable-pay fields use the run's saved tax classification. The
    fields stay blank where nonzero legacy earnings have no snapshot. Recorded withholding and deposits remain available.
  - [ ] The yearly sheet's tax is worked out on the approved months alone, with nothing projected: before the year's
    last run it is not the year's tax (the sheet says so). The full per-run tax worksheet is not stored; an automatic TDS line saves its projected taxable income as its base when a deduction is posted.
  - [ ] Someone who was a consultant in every month has no tax worked out; someone who was one in some months is
    worked out with every month as salary and flagged "check by hand" (as the pay run itself counts them).
  - The yearly sheet's Quarters (deducted against deposited) show only with Statutory deposits over the whole company
    as well - Payroll + Salary alone leaves that sheet out (the challans belong to that area): stricter than the first
    approval, **confirmed by the user 2026-12-08**.
  - [ ] A draft run never counts on either sheet, whatever the payroll setting "TDS counts draft runs" says.
  - [ ] Pay by another group company in the same tax year shows as one total apart (one company is one deductor).
- [ ] **The official files** - the quarterly TDS statement and the yearly certificate in the government's layouts (form
  numbers of the 2025 Act to verify - research 02a): wait for the CA's samples. Still missing for them: interest and
  late fee apart from the tax (today one "other charges" amount), surcharge and cess apart per person, each
  consultant's section and rate, the deductor's responsible person and address; a yearly statement for employees.
- [ ] **The figures and heads themselves**: the CA / HR enter the old regime's standard deduction, rebate and slabs
  (senior slabs with their age), the house-rent percentages, the landlord-PAN limit and every claim head with its limit
  from the law - until then the old regime cannot be chosen, rent cannot be declared and there is no head to declare
  under (someone already on the old regime whose figures are removed is held: "A rate or slab not in force").
  HR marks the house rent allowance and the salary of the rent rule on the salary components, and writes the listed
  cities into the house-rent head's help text (employees tick whether their house is in one).
- [ ] Not handled: surcharge (TDS still typed above the limit, both regimes); inoperative PAN sync (20% missing-PAN TDS minimum `TAX_NO_PAN_MIN_RATE` s.206AA built 2026-12-11 — applies when `!hasPan` and regular annual tax > 0, a zero-tax calculation does not require this rate, while a positive-tax calculation needs the rate configured for its tax year); a
  lower / nil deduction certificate; relief for arrears of earlier years (Form 39); leave travel and the children's
  education / hostel allowances; employer NPS in the new regime; limits that depend on the person (a senior citizen's own
  medical insurance, disability amounts) - one head per case meanwhile; exemptions on gratuity / leave encashment at exit
  (the component's "taxable" tick meanwhile); rounding the year's tax to ten rupees; tax residential status (item 11).
- [ ] The rent rule takes whole months as the pay months of the runs (26th to 25th) - a rent starting mid-month is typed
  from the month the employee chooses; the listed-city tick is the employee's word until proofs (part 2).
- [ ] A pay-run warning for an old-regime person with nothing declared, or a declaration above a head's limit; a register
  / Excel of the declarations; a reminder e-mail when the choice period opens and before it closes.
- [ ] The tax sheet is today's estimate; how a past month's TDS was worked out is not kept beyond the taxable income on
  its line (a stored breakdown per run person, if auditors ask).
- [ ] Not proven by a test: choosing or saving one's own with a role active is refused by the route's
  `selfServiceProcedure` (the service tests call the service directly); the migration's move of "Old" regimes to tax
  year 2026-27 ran on a database with none.
- [ ] The change history shows declaration values (claims, rent, landlord, regime) only with Payroll View over the
  employee's whole company (built 2026-12-04). Since 2026-12-09, opening tax balances, monthly inputs, loans,
  loan approval summaries and payment records follow their owning permissions in Change history and its Excel export.

#### The IT declaration — built 2026-12-22 (payroll stage 7, the tax year)

**Built** (`/ess/it-declaration`; claim heads on Payroll › Income tax › Claim heads; schema approved by the user:
`TaxClaimField`, `TaxClaimDetail`, `TaxDeclarationVerification`, `TaxClaimHead.proofChecklist`,
`TaxProof.confirmedChecklist / sha256`). Chosen while building, to confirm with the user / the CA:
- [ ] A saved line left as it is keeps counting without the details its head asks for later (only new or changed lines
  must answer them).
- [ ] A payment date (PAID_ON) may be a future day inside the tax year (planned payments are declared in April).
- [ ] The same-file flag counts proofs of every company (counts only, never names; other employees only to HR).
- [ ] Declarations saved before 2026-12-22 have no verification and keep counting.
- [ ] A detail with answers cannot be retired for later tax years - rename it, make it optional, or end the head.
- [ ] hrms_new only: the starter details and checklists on the 11 heads (made by Claude to show the feature) need the
  CA's check - e.g. "Paid on" is compulsory on 80C, NPS and 80D, but a monthly SIP or a quarterly premium has no single
  day. The server's heads get theirs from HR.

#### Reimbursements and payment batches — DEFERRED

**Reference:** `backend/src/modules/claims/` (including receipts and payments); Claims and ReimbursementPayments pages.
**Why waiting:** needs entitlements and finance/payment policy; payroll for salary-routed amounts.

- [ ] Entitlements, claims/receipts, approval, direct-payout/payroll routing and year-end recovery.
- [ ] Eligible-claim payment batches, bank files and paid status; define retry protection and reconciliation.

#### Travel — budget and approval workspace started 2026-12-23

The first HRMS stage lives in `backend/src/modules/travel-budgets/` and `frontend/src/pages/travel-budgets/`.
The reference is deployed Yatra Avedan on the Metaliks EMS account.

- [ ] Turn on company rules with an identified Southeast Asia Reviewer or Reach Dredging Auditor. Their EMS accounts have no verified HRMS employee match. Assign the prepared role with whole-company scope and select the holder in Approval rules. Active standard and Africa rules for verified companies are already configured locally.
- [ ] Review the unmatched employee and reporting-relation evidence before widening the import. Local HRMS has 1,046 verified imported policy assignments. Reconciliation and before-values are in the ignored private travel-budget-reconciliation folder.
- [ ] At booking and claims implementation, connect SEA rollups to booking and claim records, verify approval-time supplier totals, and add the EMS protection against withdrawing or reducing budgets already used for a claim or advance.
- [ ] Travel Desk and SEATD booking queues, advances and their approvals, claim reservation and headroom, itemised claims, settlement and wallet/ledger remain deferred to later stages.

#### Asset extensions

The approved physical-unit workflow and exit recovery are implemented (2026-12-02). Item 25 records the remaining
Excel import, counted consumables/kits, lockers, joining-task linkage, employee requests and integration prerequisites.

#### Helpdesk, engagement and policies — DEFERRED

**Reference:** `backend/src/modules/helpdesk/`, `engagement/`, `policies/`; workplace and policy screens.
**Why waiting:** core HR first. **Needs:** owners, employee visibility and escalation/acknowledgement rules.

- [ ] Helpdesk categories, tickets, thread/replies, statuses, SLA escalation and performance/export.
- [x] Announcements - built 2026-12-16 (`modules/announcements/`, `/ess/announcements`, `/manage/announcements`); what
  is left of them is in item 41.
- [ ] Polls/surveys with responses, results and closing/withdrawal rules.
- [ ] Policy catalogue/files, publication, employee acknowledgements, outstanding acknowledgements, reminders and reports.

#### Statutory compliance, industrial relations and privacy — DEFERRED

**Reference:** `backend/src/modules/compliance/`, `ird/`, `privacy/`; Compliance page and IRD panels.
**Why waiting:** dedicated policy/access design required. **Needs:** HR/legal ownership, confidentiality, retention
and actual registration/filing obligations; verify current legal requirements when implementing.

- [ ] Compliance registrations/retirement, posture, filing calendar, evidence, filing/waiver and expiry/due reminders.
- [ ] Internal committee, POSH cases/assignment, named or anonymous reporting/status, grievances and whistleblower cases.
- [ ] Privacy notices/acknowledgements, consents, rights requests/fulfilment/refusal, processor register, breach register,
  DPO details, personal export, retention and proposed/confirmed purge.
- **DECISION NEEDED:** retention/purge policy changes to today's retained audit history (item 3b); do not silently
  delete history. An access-history endpoint/table in main is not evidence of working read auditing: item 3b records
  that reads were not filled. Decide what to record before promising “who viewed my data”.

#### Accounts, SSO and recruitment integration

**Reference:** `backend/src/modules/accounts/`, `backend/src/modules/candidates/`.
**Needs for rollout:** configure the dedicated ordinary ATS bridge account and scoped role, deploy both versions, and run a pilot across the deployed systems. Verify linked sign-in in the deployed pilot with an explicitly confirmed employee account.
See items 3, 15 and 18.

- **Implemented 2026-12-22** HRMS account linking, one-use ATS sign-in, session checks, unlink and connected logout. The ATS owner uses independent sign-in.
- **Implemented 2026-12-22** Live hiring masters and registration of ATS sanctions using Approval/Vacancy Reference. Verify requester and HOD work email alignment and the scoped bridge role in the deployed pilot.
- [ ] Local ATS routing review (2026-12-22). 143 of 157 requesters have at least one usable placement.
  Of the 14 still blocked, eight lack an HOD on their own post, five are their own HOD and one has the CEO
  as HOD. Confirm appointments and independent authorized requesters with HR before enabling these routes.
  Recheck each intended placement after deployment. The ATS dump does not contain HRMS master changes.
- [ ] **DECISION NEEDED:** non-employee admin/service accounts; current actors are employee ids or SYSTEM_ACTOR.
- [ ] **DECISION NEEDED:** increasing lockout duration on repeated lockouts versus the new configurable fixed duration.
- **PRESENT:** password re-entry, password history/reset codes, session administration, security rules and active-role
  data access. Reuse these; main's combined-role behaviour is **INTENTIONALLY EXCLUDED** by the 2026-11-23 decision.

#### Dashboards, reports, audit search and feedback

**Reference:** `backend/src/modules/reports/`, `audit/`, `feedback/`; home/executive/report screens.
**Needs:** scoped source data and agreed metrics/recipients; avoid counting the same capability twice.

- **PRESENT (2026-11-28, updated 2026-11-30):** organisation headcount (single-company department totals and Excel drill-down detail added 2026-12-12, with reporting aliases preserving HOD assignments) by company and department, classified by employment type, workforce,
  joining type, Sales / Non-sales, tenure, grade, designation, and (with Personal details access) gender and age band (`employees.organisationBoard`, Master Control counts within active-role/HOD access). Historical trends stay deferred.
- **PRESENT (2026-11-24, selected by the user):** daily-work Home with decisions/request drill-down, own leave and
  attendance, recent requests, manager/HOD/Attendance View People today, scope selector and Reports & Excel links (item 16).
  Home separates employee, manager, HR joining-work/pre-joining and administration priorities using active capabilities.
  2026-11-27: role-home attendance-month, payroll-run and joiners & leavers cards, and self-service "My day" (item 16).
- **PRESENT (Stage 1, 2026-11-24):** attendance detail, retained raw punches and exceptions at `/attendance-reports`,
  with calendar-date/place/person/status/exception filters, scoped summaries, paging, night-shift drill-down and full
  matching Excel exports up to 20,000 attendance days. No schema changes; current placement and stored-day limitations
  are explicit. See API_TRACKER attendance.reports.* and docs/test-runs/2026-11-24-attendance-reports-home.md.
- [ ] **Stage 2:** extend/reuse Team requests for regularization/OD reporting; no second request/message store.
- **PRESENT (2026-11-25):** recorded joiner/leaver register and Excel, scoped to Employee directory & job View (item 32).
- **PRESENT (2026-11-30):** Probation & confirmation report (`employees.probation.*`, People → Probation) from recorded
  `probationEndDate` and `confirmationDate` with overdue/due-soon/later/confirmed/unset buckets, Sales filter, scope
  isolation and Excel export; full evaluation workflow, reminders and confirmation salary switch still wait under item 31
  ("Probation, confirmation and employee exit").
- [ ] **DEFERRED with owning modules (Stage 4):** OT, absence-case, probation-outcome, complete attrition, asset,
  helpdesk, policy and claim reports/exports. Needs their approved business process/schema, not report-only tables.
- [ ] **Still deferred (Stage 5 / item 16):** broader HR workload trends, payroll/leadership/device-health dashboards,
  historical headcount/movement/attrition/payroll costs and executive trends/snapshots. Agree metric definitions,
  historical placement and data access first; no snapshot model approved by Stage 1.
- [ ] **DEFERRED:** free-text history search, retaining current access rules, filters, integrity checks and export (item 18).
- [ ] **DEFERRED:** beta feedback with context, screenshot attachment and administrative triage; agree who sees it.
- **PRESENT:** change history/integrity/export, muster, employee/candidate/job-change exports and combined team-request
  reports. Preserve original reasons/comments and the known cancellation-history limitation recorded below.

#### Delivery, operations and reference material — DEFERRED release work

**Reference:** `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `scripts/deploy.sh`, `scripts/backup.sh`,
`scripts/restore.sh`, `ecosystem.config.cjs`, `DEPLOY.md`, `backend/src/modules/system/`, old `docs/` and `plans/`.
**Needs:** chosen hosting/worker/storage topology, credentials handled outside docs, recovery targets and release owner.

- [x] CI and deployment - **built 2026-12-10** (`.github/workflows/deploy.yml`, BACKLOG A1): the user chose the cPanel
  host, replacing the old HRMS in its folder and its database (built with `prisma db push`, not the migrations, while
  in development), a `release` branch, the checks before every deploy (not the tests - run locally), and the steps inline in the workflow (no deploy
  script or PM2 file). Still open: first-time server preparation and the data cut-over (A1).
- [ ] Database and stored-file backup/restore, retention/manifest and a demonstrated restore drill.
- [ ] Database readiness and broader service health suitable for the new API/worker deployment; preserve existing health.check.
- [ ] Review old SOW/requirements, phase plans, guides and E2E evidence for uncovered business rules; map relevant
  requirements to new APIs/tests and write current guides. Old green checks/screenshots do not validate new.
- **INTENTIONALLY EXCLUDED:** copying old architecture, SQL schema/migration history, hard-coded roles, duplicate
  stores/services, obsolete plans or stale test results into new as current truth. Adapt useful test scenarios instead.
- New deployment files/folders or libraries must first follow the structure/approval rules in `CLAUDE.md`.

## Questions to settle with HR

- **OU / OUMIS and DEPTMIS — settled & built 2026-12-02 (Stages 1–3 complete):** OUMIS is the operational
  `Plant + Department` (`oumisPostId -> PlantDepartment`) of an employee's chosen SAP `CostCenter` (optional; defaults to
  legal placement when unset). Stage 1 delivered cross-company cost centre assignment, OUMIS tracking across employees /
  imports / job-changes / payroll segments & register, `hodPostId` routing to OUMIS, read-only destination MIS & directory
  visibility (`legalView: false`), and `MIS` / `LEGAL` toggle on Organisation Board. Stage 2 delivered `employees.bulkUpdateMis`
  on Employee Directory, `directoryScopeWhere` HOD headcount accuracy, and current-plant / whole-plant HOD controls across
  Department Heads and Employee Profile. Stage 3 delivered `payroll.plantReport.*` (`/manage/payroll/plant-report`) with
  plant-based headcount & total salary tables, Working Plant × Billing Company matrix, and multi-sheet Excel download.
- **Position and cost centre on the offer:** should HR choose them when making the offer (copied on the joining day), or
  only on the employee (as built, 2026-11-19)?

- **Leave (built 2026-11-22 on the old HRMS's values - they were "pending sign-off" there too; the user keeps them for
  now):** which leave types and how many days a month (seeded: CL 0.75 lapsing at the year end, at most 3 at once; SL
  0.58, all carried; EL 1.25 after 12 months, carry 30, counting weekly offs; CO and ML given by HR; LWP unpaid)? (Leave
  year = calendar year and manager-only approval: settled by the user; how long a regularization stays open: the
  regularization policies, settled by the user 2026-12-11.)
- **HOD (for the leave module, 3e):** who approves for an HOD who heads the place they work in - HR, or their reporting
  manager? And should a place without an HOD send approvals to HR (as built) or somewhere else?

- **Joining form §4 nominee:** which benefit is this nomination for (PF, gratuity, group insurance, or a general
  one)?
- **Previous-employment table:** what is the unlabeled column on the joining form?
- **Overseas employees' bank:** do we need SWIFT / IBAN for salary paid abroad?
- **Overseas and foreign employees' data (asked 2026-12-13 - HR has not given it yet):**
  - Overseas companies (Bahrain, UK and the others): is pay one monthly amount, or components of their own (basic,
    housing, transport...)? HR's "CTC Structure" sheet (private/) covers only Rashmi Metaliks Limited in India; HR's overseas
    LOIs state one "overall CTC per month". Until then an overseas salary is typed on one line, and no overseas salary
    structure is set up.
  - Foreign nationals on the Indian companies' payroll: who they are. The user (2026-12-13): no PF for international
    workers - so HR leaves "PF applicable" off for them (payroll deducts PF only when it is ticked; the joining form's
    "international worker" answer, Form 11 item 10a, is recorded and used for nothing). The CA to confirm: PF law normally
    covers an international worker from the first day on the full wages, except one with a Certificate of Coverage from a
    country with a social security agreement.
- **Reporting manager — settled:** stored on the employee since phase 1 (2026-11-16, item 0); this is no longer
  an open HR question (status corrected 2026-11-24).

### Combined team-request reports (2026-11-24)

- [x] Approvals → Team requests: current team/HOD department or separately scoped Leave/Attendance access; all leave, cancellation, regularisation, OD, comp-off and shift-change outcomes with original employee messages and approval remarks. Inclusive date basis, type/status/person filters, URL persistence, paged compact table and one full Excel review export.
- [ ] Preserve source details of older, superseded leave-cancellation requests. A leave application points only to its latest cancellation approval; another cancellation can replace that relation and its reason. The new report labels unavailable details rather than reconstructing text from summaries; request-raised date filtering can still show these approval rows. Retaining every future cancellation's original dates/reason needs an agreed schema/history change; already-lost text may be unrecoverable. No speculative backfill or audit-log workaround.

### 32. Selected extensions — new-only execution plan (2026-11-25)

The user selected these four areas and requested work using **only hrms-new's current context**. This execution plan
is based on its current schema/services, not main's architecture. Deliver one tested slice at a time. Only `DailyMovementReportSetting` is approved/built below; other proposed models remain unapproved. Each model/field
is proposed before its migration per CLAUDE.md section 2.

**Confirmed decisions:** employee family/nominee submissions and document uploads require HR review (supersedes the
16 November exclusion). Daily report goes to the HR Head; only an active Super Admin configures additional recipients
(check `CurrentUser.isSuperAdmin`, not a role name). Choosing recipients never grants data access.

1. **Own document submissions — built, no schema changes.** Reuses EmployeeDocument/PENDING/VERIFIED/REJECTED and
   employees.documents.*. Own upload is authenticated and bound to employee ID; other employees keep existing HR
   scope/area checks. Review/delete/restore remain HR management operations. Self-review is forbidden. Pending own
   evidence cannot satisfy consent; verified copies stay current until a replacement is verified. HR uses the
   employee's Documents tab or **People → Documents** (`employees.documents.queue`, built 2026-11-30 — consolidated
   oldest-first pending queue over these same rows and reviewers). Remaining improvement: pending submission
   notifications.
2. **Recorded joiner/leaver register + Excel — built 2026-11-25, no schema changes.** Employee.dateOfJoining and
   dateOfLeaving exist; a complete resignation/clearance/F&F domain does not. Use inclusive work-date range, event
   type, person and company/plant/department filters; summaries and full matching export share EMPLOYEES READ scope.
   Group/company reports include only the role's authorized slice. One person may have both joining/leaving events
   in a period. Label current placement, future recorded leaving dates and the absence of exit confirmation/history;
   never infer resignation approval, clearance or settlement. Reuse core/excel review metadata. Do not call a
   current-directory export a historical exit register. Delivered in People → Joiners & leavers; list/export use one
   bounded snapshot with a 20,000-event refusal, stable pagination and future-date markers. Owning sources: employees.schema/service/repository.ts,
   employee.prisma, employees/movements and core/excel. The directory returns employees; movement APIs return events
   (two per employee when both dates match), so they have a distinct contract. No email is sent.
3. **Daily report configuration — built 2026-11-25; email delivery deferred.** Approved `DailyMovementReportSetting`
   singleton stores enabled (kept false), HR-head role FK, IST minute-of-day, coverage (same day / previous day),
   sendEmpty and standard audit fields. Defaults approved: 09:00 IST, PREVIOUS_DAY and no-movement summaries on.
   Active Super Admin configures it in People → Joiners & leavers → Email settings. Reads do not seed a role or row;
   saves check role reporting access, preserve actor history and reject stale edits. Delivery cannot be enabled yet.
   Reuse worker.ts, core/jobs/scheduler and core/mail retry/attachments for the next stage. Select the HR Head role by ID,
   never code against its name. Proposed recipient relation names employee IDs selected by Super Admin; HR Head
   role holders are included automatically, duplicates removed. Resolve recipient eligibility and role-specific
   employee data access at delivery time; do not union all assigned roles or send one group-wide attachment to
   differently scoped recipients. Missing email/disabled/exited/no longer authorized recipients are skipped visibly.
   Propose a per-date/per-recipient delivery record when adding reliable retries, with explicit attempt state and
   uniqueness; scheduler JobRun alone is not a delivery receipt. SMTP retries cannot promise exactly-once delivery.
   **Still needed:** Super Admin selects the actual HR Head role. Propose/approve the recipient and delivery models
   one at a time; build scoped recipient resolution, scheduler integration and guarded/regenerated retries before
   activation. Existing generic frozen-payload MailRetry is insufficient for changing recipient access. No real
   scheduled email is enabled by this stage.
4. **Family/nominee change requests — built 2026-12-01 (`EmployeeProfileChangeRequest`).** Schema & defaults approved
   2026-11-30 and implemented with `20261130170000_family_nominee_change_requests` + default shared HR chain
   `20261130170100_family_nominee_approval_chain` (`ACCESS: EMPLOYEE_PERSONAL_DETAILS`). Reuses `employeesSchemas` rules,
   `core/crypto/encryption`, `JoiningFormSections`/`FormDrawer`, `ProfileChangeDiffView` inside `ApprovalDrawer` and
   `EmployeeProfile`, and `approvalsService.registerFeature('FAMILY_NOMINEE_CHANGE', ...)`. Keeps `beforeSnapshotEncrypted`,
   `proposedSnapshotEncrypted` and `beforeHash` encrypted/redacted; canonical `EmployeeFamilyMember`, `EmployeeNominee` and
   Form F answers only mutate atomically in the final approval transaction after rechecking `beforeHash` (`CONFLICT` on
   intervening HR edits) and revalidating marriage, Gratuity share/family and minor-guardian rules. Enforces one open
   request per `(employee_id, section)` via partial unique index, preserves withdrawn/rejected history, blocks
   self-approval, and gates non-owner reads behind `EMPLOYEES READ + EMPLOYEE_PERSONAL_DETAILS READ`.
5. **Imports — build domain-specific slices before a shared job schema.** Current employee import already previews
   (`save:false`), commits atomically (`save:true`), records successful/failed files and exports errors; it has no
   durable staged preview or discard state. Punch upload and opening leave balances have their own real workflows.
   Holidays now use HolidayList/Category/Mode/portion/leaveType and protected taken holidays/month locks; any holiday
   import must call those current services, not an obsolete flat company holiday writer. Start with a reviewed
   holiday template/preview/commit using that model, then salary assignments through salary/job-change rules.
   Payroll inputs, legacy loans and assets wait for their models and agreed templates; statutory rates, PT slabs and
   opening tax figures have their models (payroll stage 4, 2026-11-27) and are entered on Statutory settings - an import
   of opening tax figures from greytHR waits for an agreed template. Do not store them in generic JSON import rows as a substitute for their owner.
   Only when the first two staged adapters need persistence, propose ImportJob + ImportJobRow (actor/domain/file
   key/hash/state/times; row number/validated encrypted payload/errors/target revision), with commit/discard audit,
   revalidation and scope checks at commit, concurrency protection and file retention. Share UX; keep each adapter
   in its owning module and one authoritative domain writer. **Opening salaries (ruled by the user 2026-12-08):** an
   opening assignment is a one-time import with no approval per person (`employees/opening-salaries/`, built) - it
   never overwrites an effective-dated salary made by an offer or a job change; a REVISION still goes through a job
   change request and its approval, and a bulk revision import stays unbuilt.
6. **Biometric ingestion (2026-12-10):** The Rashmi-managed webhook converts Kent JSON to the same swipe format as
   the signed greytHR-compatible route. The app stores selected In/Out events as Device punches and reuses work-date ownership and locking.
   Exact retries are idempotent. Invalid, unknown-code and conflicting batches are refused for sender review and
   replay. The signed feed is selected (2026-12-15). Verify In, Out and no selection in the live pilot.
   A device registry, enrolment verification, device-health view and retained quarantine await agreed requirements.

Verification for each slice: outside-company/plant/department reads and writes, own-vs-other records, active-role
isolation, stale/replayed/concurrent requests, invalid rows/files, true Excel scope/totals, UI loading/empty/error at
1440/390, audit attribution and all CLAUDE.md section 6 commands. Do not mark later stages built because this plan exists.

### Native role parity (2026-12-16)

- [ ] Validate authenticated delivery, protected PDF rendering and file picking, interrupted uploads, cold
  starts, role changes and motion performance on physical Android and iOS builds with authorised test accounts.
  Bundling and intercepted API tests cannot confirm native modules or email delivery.

### ESS navigation and motion (2026-12-16)

- [ ] Check interrupted dock gestures, grip near the screen edge, haptic ticks, larger text and animation
  timing on physical Android and iOS devices. Web touch emulation cannot measure native feedback or frame pacing.
  The 2026-12-16 wallet landing, reveal and conceal cues and card transfer also need physical checks for latency, silent mode, other
  audio and rapid interruptions. Verify the shortcut expansion and workspace handoff on compact devices.
- [ ] Home shortcuts, the service library, shared sliding controls, calendar highlights and the leave planner
  are in place. Validate native scroll and selection gestures on compact phones and with larger text.
- [ ] 2026-12-16 · Verify the wallet, vault, equipment, employee pass, My Day and LOI desk on signed devices.
  On Android check both widgets on a real home screen (landscape, sizes, each tap, the shift bar moving, "Open to update" the next
  morning), and listen to the
  new wallet sounds on a phone speaker.
  Validate App Group signing, widget sizing and refresh, stale data, logout clearing, reminder permission
  changes and iOS Live Activity expiry. Updates depend on app refresh. No background payroll or HR sync.
  The reload loop after sign-in (fixed 2026-12-24) was found by reading the code, not on a phone: confirm on a real Android
  phone with the shift-end reminder on and a punch in, and check the sign-in form above a real keyboard.
  Today's punches are read in the background (`mobile/Background.ts`, 2026-12-24): try it with a real punch on a real phone, app
  closed and after a restart, and on phones that stop background apps. Instant updates need push messages (a Firebase project,
  a table of phone tokens).
- [ ] 2026-12-16 · Preferences are saved per employee on this device. Verify native persistence after restart,
  account switching and failed storage writes. Translations (the Hindi briefing was removed 2026-12-24),
  company-wide milestone content and holiday planning beyond the loaded schedule remain open. Validate OT
  component naming against real payroll setups before treating label matching as comprehensive.

### Native ESS parity checklist (2026-12-15)

The React Native app (item 33 below) still has these gaps next to the website; a browser link is not native completion.

- [ ] Attendance: exact-time requests need server storage, validation, approval and recalculation. Do not
  map intervals to day fractions. Add shift changes, comp-off claims, reports and HOD attendance.
- [ ] Leave: cancellation, resubmission, optional holiday applications and broader manager filters.
- [ ] People: org chart, organisation dashboard, directory detail, HOD breakdowns, probation and separation.
- [ ] Profile: photo, personal details and change requests, family/nominee, bank and ID workflows;
  secure document upload, PDF viewing and downloads.
- [ ] Announcements (built on the website 2026-12-16): the reader's list and files (`announcements.mine` /
  `announcements.file`) on the app's home, and the once-per-device popup that only "I have read it" closes.
- [ ] Pay: tax calculation, regime selection, declarations/proofs, salary history, job-change requests,
  loan applications and schedules, overtime and encashment submissions. Registers alone are not workflows.
- [ ] Account: native password reset/change, forced first-login and retained-access parity; device testing
  of sessions, geofencing, approval revisions, role boundaries and notifications. Review privileged
  master-control separately; never expose it to general employees.
- [ ] Release: physical Android and iOS testing, production HTTPS configuration, signing and distribution.

### 33. Mobile app in React Native (the user, 2026-12-15 - replaces "Capacitor, later" of 2026-11-27)
- **Decided:** the mobile app is built in React Native with Expo, in `mobile/` (its own package and lockfile, started
  2026-12-15). It is Employee self-service on the website's own sign-in session; a role is sent only to decide a role
  step on Approvals. What it still lacks next to the website is the parity checklist above.
- **Still needed before a release:**
  - Sign-in on real phones is untested. The app uses the website's httpOnly SameSite=Strict session cookie through the
    phone's own network layer; if a phone does not keep it, the app needs a sign-in token of its own.
  - The app is outside the project's checks: the root `npm run typecheck` / `npm run build` and `deploy.yml` cover only
    the backend and the website, so a backend API change can break the app unnoticed. Until it is added, type-check it
    with `node_modules/.bin/tsc -p mobile --noEmit` from the root.
  - An installed app can be older than the server: a changed API input breaks phones that have not updated yet - it
    needs a version check or old inputs kept working for a while.
  - Store release: Android builds are made with EAS. `mobile/eas.json` profile `production` builds a Play
    `.aab` (2026-12-29). The first production bundle (`versionCode` 1) was built on 2026-12-29 and signed
    with the project's remote EAS Android keystore. Still needed: a Google Play upload of that bundle,
    and the Apple Developer account / iOS signing. The public privacy notice Google Play needs is at
    `/privacy` and `/privacy.html` (2026-12-29).
- **Later (from the research of 2026-11-27):** push notifications - a Firebase project, the Apple Developer account and
  an APNs key, a device-token table per employee and a sender on approval / leave / payroll events; home-screen widgets
  need native code per widget (SwiftUI WidgetKit, Kotlin App Widget). Live Activities / Android Live Updates were set
  aside while punches came only by upload; the Kent machines' feed came on 2026-12-10, so they can be weighed again.


### 34. Master Control — exclusive developer operations workspace (2026-11-28)

**Selected by the user:** advanced, useful and visually distinctive master controls available only to
`anoop.singh@rashmigroup.com`, linked to employee `RML033903`.

- **Built, first slice:** owner-only read-only operational console in both portals, selectable service map, open outcome numerals/proportional execution mix and exact
  24-hour job counts/selectable hourly rhythm, searchable/paged job runs with fixed safe failure advice, private mail retry
  metadata, API runtime, storage permission/capacity and migration-record diagnostics; pause/refresh and redacted
  diagnostic copy/download. Existing role/session/history/setup tools are linked only with ordinary active-role access.
  No models, migrations or libraries added. Reuses JobRun and MailRetry; neither is a delivery receipt or backup record.
- **Access:** pin `MASTER_CONTROL_ACCOUNT_ID` to the existing user account id AND verify its current exact work email.
  No role grants it. Local identity matched on 2026-12-21. Verify the deployed pin and sign-in separately.
- **Overview and navigation (2026-12-21):** service map and actionable exceptions first, recovery coverage separate,
  job drill-down with clean filters, compact phone navigation, searchable permitted tools and direct pending approvals.
  Broader cross-module exception summaries, historical comparisons, permission inspection and data-quality review
  need scoped source queries and agreed metrics.
- **Operations implemented:** dedicated heartbeat, schedule inventory, failed-job incident decisions, paged mail metadata,
  expedited pending mail, allowlisted session-cleanup retry, timed maintenance, backup and disposable restore drill,
  action history, migration-name check, SMTP connection check, scoped work totals and permission inspection.
- **Remaining release work (item 31 Delivery):** provision and verify the production encrypted backup volume, independent
  key custody, off-host retention and a restore drill on production-shaped data. Verify worker supervision, SMTP and Kent
  connectivity in the deployment environment.
- **Remaining enhancements:** persistent application error ingestion and correlation, external incident notifications,
  historical and data-quality analytics, sensitive-read auditing and integration replay need approved sources and contracts.
  Additional retry types require workflow-specific idempotency. Existing approval overrides retain their business checks.


### 35. Organisation dashboard access and drill-down hardening (2026-11-30)

- Reuses the existing organisational board for Payroll Admin / HR Head capabilities, HOD appointments, Super Admin and
  Master. No role-name conditions, new tables, fields, libraries or speculative payroll figures.
- **User decision:** Master follows the active role's existing workforce permissions; the former installation-wide
  count/export bypass was removed. A master with no HR/Payroll scope and no HOD appointment gets no workforce data.
- Added appointment-only `scope: DEPARTMENT`, used by My department and self-service Workforce. A broader HR/Payroll/
  Super Admin role cannot widen that view. "All covered departments" exposes authorized partial-company rows alongside
  whole-company access; it does not combine partial Payroll grants into a whole company.
- Count-to-record links cover the complete counted employee slice. Counts from Payroll or an HOD relationship never
  grant employee profile or salary access. Exports use the same requested scope/view. Errors clear the old board rather
  than leaving stale counts or an endless skeleton. Phone classification controls wrap and full summaries can expand.
- **User-managed configuration (confirmed 2026-11-30):** the user will configure role holders and coverage directly
  on the server through Roles & access. Role names and coverage remain configurable, independent of Master identity.
  This local development database has demo Admin, HR and Super Admin roles only. Real
  Payroll Admin/HR Head staff and company scopes must be configured against their actual accounts in Roles & access;
  no staff assignments or group-wide grants were guessed. Historical executive trends and payroll-cost dashboards
  still wait for their owning definitions and data-access decisions (item 16/31).


### 36. HR analytics/access/export review and Sales reporting (2026-11-30)

- Approved/built this slice: explicit Sales / Non-sales choice at joining/add and new Excel import rows; older records
  remain Not classified until HR reviews them. Scoped Employee records/facets and workforce graphs/exports can isolate
  each group. Payroll population/refresh captures a nullable snapshot; dedicated registers use that saved group and
  matching component totals. Employee changes never rewrite a finalised run. No role-name conditions or permission bypass.
- The evidence/report inventory is in docs/test-runs/2026-11-30-hr-analytics-sales-classification.md. Existing workforce,
  attendance, leave, onboarding, approval, payroll, payment and statutory reports retain their own access boundaries.
- Remaining analytics: historical headcount/attrition trends need dated as-of placement and a chosen denominator;
  overtime/cost comparisons need approved rules and reconciled payroll periods; recruitment funnel/time-to-fill needs
  requisition/vacancy data; budget vs actual needs approved budgets. Do not display invented trends or zeros for missing
  facts. Movement, attendance (day board, muster, detail/exception reports and their exports) and leave (applications list, balances register and their exports) Sales filtering are now implemented; other reports currently
  retain their existing filters and scopes and must be extended through their owning service when requested.
- Export presentation: technical JSON filter notes were replaced with readable filters/names in employee records,
  candidate, job-change, leave-balance, change-history and directory exports. Existing row scope and sensitive-field
  gates remain; these reports are not automatically Sales-filtered.
- Export cancellation: fixed an observed Node multipart producer crash when the client disconnected before file
  preparation finished. Shared response cancellation check; regression aborts 25 exports and verifies the next full file.
- Server rollout: apply migration and configure actual role holders/company scope; HR reviews older unclassified
  employees. Historical finalised payroll groups stay unknown; no automatic backfill. Bank/SAP/statutory upload layouts
  still need Finance samples (item 31); a regular workbook is not an official import format.


Recorded movement reporting update (2026-11-30): joiners/leavers list, totals and Excel now accept optional
Sales / Non-sales / Not classified (`salesGroup`) within existing Employee Directory View scope.
The classification is current, not historical; dashboard movement links preserve it. No Salary or personal-detail
permission is implied. The movement export adds the readable current classification column.


### Workflow batch — implemented 2026-12-01

The user approved the five-feature batch and its schemas on 2026-12-01. `probation-reviews/` uses the existing
review schema, approval engine, salary history and employee-letter writer: manager evaluation in ESS, scoped HR
proposal, explicit confirmation/extension dates, optional complete Salary-Edit-gated breakup, scheduled application,
retryable unique confirmation letter, and durable 30/14/7-day reminder checkpoints. The mail queue row and reminder
checkpoint are saved together; queued never means delivered. A changed cycle, placement or overlapping salary pauses
application. A separation recommendation does not terminate employment; use the exit workflow. No role is auto-granted.

Approval corrections support leave/cancellation, probation, working-day OT, encashment, shift change, regularization/on-duty, comp-off, resignation, family/nominee change, and job/salary changes (`JOB_CHANGE`, including `COMPANY_TRANSFER` allocations and salary proposals). SENT_BACK preserves the original proposal encrypted (with Aadhaar masked in profile-request snapshots), stops undecided steps and requires the original requester to correct it. Every resubmission validates the feature again, refreshes dynamic kinds and target placements where applicable, and restarts the entire current chain. Earlier decisions/rounds remain visible; confidential authority never carries forward. Payroll run (`PAYROLL`) send-back remains separate above.

`overtime/` and `leave/benefits/` provide versioned whole-company policies and scoped registers/Excel. Grant OVERTIME
or LEAVE_ENCASHMENT through normal configurable roles; names such as Payroll Admin and HR Head have no special powers.
Technical Master uses the active role's business permissions. No policy values are seeded: HR explicitly enters limits,
SLA/action, salary basis/divisor/multiplier, pay component, or comp-off conversion/expiry before enabling the feature.
Working-day OT uses recorded punch time above the actual planned paid shift; weekly-off/holiday comp-off stays separate.
Approved outcomes are immutable and remain owed after a switch is turned off. Encashment reserves days while pending
or returned, then atomically debits the ledger and freezes its value on approval. Payroll reserves each approved source
to one member and includes it in the existing earnings/deduction engine; recomputation cannot pay it twice. Historical arrear recomputation carries the same approved benefit into both sides, preserving already-used statutory ceilings. Removing a
draft member releases its source reservation. Manual inputs on a source's component must be resolved before computation.

Company transfers require explicit remaining leave allocations and Leave Edit at both placements. Encash under the
source company's policy first; resolve pending requests and finalise approved source-company benefit pay before moving.
Application rechecks balances, then records paired carry ledger entries atomically with the job move. Changed balances
pause the transfer for cancellation/recreation after HR review; they are never silently lost or recalculated.


Exit workflow and IT assets (approved and implemented 2026-12-02): resignation/separation approval, clearance and
post-clearance HR closure are distinct phases. Resignation uses Reporting manager → HOD → an authorised HR role or
Exit management Edit. A vacancy holds; exit signatures never auto-approve/reject/escalate on an SLA. Correcting a
resignation restarts the entire current chain and retains past rounds. HR-initiated termination needs both
EXIT_TERMINATIONS and EXIT_MANAGEMENT Edit covering another employee; its policy explicitly chooses separate approval
or authorised direct confirmation. No termination authority is assumed when the setting is unset.

Recorded appointment notice uses actual confirmation date and calendar months clamped at month end - or days counted on:
since 2026-12-22 (the user) each notice (training, probation, after confirmation; the offer, the employee, the exit case)
is written "1M" / "30D" - a bare number is months, how every notice saved before reads; one rule,
`#shared/utils/notice`; letters print months in words ("one month") and days in digits ("30 days"). Unknown terms
need an authorised HR source/reason. Short notice needs its separate NOTICE_WAIVER approval, encrypted and bound to the
case/date/exact shortfall. A date with a waiver cannot silently change; withdraw/file afresh. Approval atomically records
ON_NOTICE and the approved LWD. One open case per employee is protected by the existing partial unique index.

Exit policy supports shared group defaults (companyId=null) and atomic selected-company overrides with optimistic
versions. Existing Roles & access scopes can cover all companies, several companies or individual company/plant slices;
no hard-coded department names or automatic staff assignments. Configure required IT → Admin → Finance checks, HR
finaliser role and optional private interview reviewer. Checks/role ownership are copied onto the case. HR can explicitly
apply current policy to an unrouted case; later policy edits never rewrite routed signatures. Legacy unmapped lanes
need this explicit review rather than guessing from labels. Master retains the active role's business permissions.

Clearance signatures use the shared approval engine (EXIT_CLEARANCE), one lane at a time, with live scope and frozen
owner role checks. IT/Admin recover their assigned equipment or refer actual missing/damaged custody to Finance.
Finance records physical recovery, accepted recovery or waiver before signing. An assessment is never a collected
payment or automatic wage deduction. Custody changes before HR closure restart clearance reviews and retain prior
signatures. HR finalises only after LWD, required checks and recovery outcomes. Feedback never gates clearance/pay.

The existing Payroll settlement remains the sole F&F calculation, approval and payment system. It can be prepared
separately; sending a settlement for a lifecycle case rechecks HR finalisation under the subject lock, links the case
and copies authoritative clearance/notice facts. Draft removal releases that link. HR closure never means paid: the
exit view separately shows not prepared, draft, in approval, approved awaiting payment, payment in progress or paid,
without employee salary/bank amounts. Relieving/experience letters use the existing employee-letter system with the
approved LWD after HR closure, company-specific template/logo/address and retained PDF. Historical leavers without a
lifecycle case keep explicit HR letter/manual settlement workflows; a mismatched modern case date requires review.

After approved LWD ends (IST), authentication immediately removes business roles even if the worker is delayed. The
five-minute separations.closeDueAccess job records EXITED, ends/cancels HOD appointments and revokes existing sessions,
independent of clearance/F&F. A retained login has no role choices, business grants or Master Control. The dedicated
former-employee page (route `/former-employee`) permits only own exit progress, voluntary feedback, issued letters,
released payslips and approved own-document reads/downloads; business procedures reject it. Manual login disable still
blocks authentication. Password reset remains available for an enabled retained login.

Assets use one tagged physical unit and one current custody record, never a duplicate stock counter. Stock scope is
whole company/plant ASSETS scope; department-only rows do not authorise a store. Mutations also need the category's
managing active role (or active Super Admin). Employee allocation additionally checks the recipient's Assets Edit
placement. Category settings are whole-company/group scoped and versioned; issued categories retain return rules.
Goods physically returned become available, damaged returns open repair, and missing items stay LOST/unavailable.
Finance closure does not invent a receipt. Later physical recovery is explicit. History/maintenance pages preserve
actors, snapshots and pagination; integrity checks never truncate open repairs. Register/search/leaver/repair views and
Excel share filters/scope. Employee self-service has own receipts and acknowledgement, never self-return.

Approved Asset.brand/model/imageStorageKey/imageSourceUrl retain exact product identity and image provenance. IT may
upload an authorised PNG/JPEG or select a verified public-domain/CC0 Commons product photo. Only official Commons
metadata/upload hosts are fetched, redirects/oversize files are rejected, bytes are validated and images are stored
under readable asset tags. No automatic brand/model guess or unrestricted manufacturer-image claim. Missing photos
use a category icon. Old stored files remain retained for recovery.

Optional online exit feedback opens after approval and remains available during notice or retained own access. HR
configures shared/company questions; each questionnaire freezes questions and exact reviewer role. Draft answers stay
visible only to the employee; submitted answers and encrypted HR notes require that designated reviewer role plus
EXIT_INTERVIEWS scope. Generic HR/manager/IT/Admin/Finance and generic change history never reveal answers/HR notes.
Feedback is identifiable, voluntary and can be declined before submission; it is not promised anonymous. Notification
policy fields remain disabled/unexposed until their recipient/delivery workflow is implemented (BACKLOG).

### 37. Approved extension order and policy controls (recorded 2026-12-01)

The approved batch covers (1) approval send-back/resubmit, (2) probation reviews, (3) working-day OT with payroll
integration, (4) company-transfer leave handling, (5) leave encashment. OT and encashment need company-level on/off
controls available through configurable permissions assigned to Payroll Admin, HR Head, Super Admin and the developer's
active role; never hard-code those role names or give technical Master a business-access bypass. HR must enter OT and
absence policy explicitly: no seeded threshold, rate or 48-hour decision deadline. OT remains disabled until configured.
The user approved the full batch schemas and combined final review on 2026-12-01. The implemented behavior is recorded under Workflow batch above; no role assignments or production activation are automatic.

Other verified gaps remain in their owning items: Kent transport/device health awaits IT's contract; daily movement
email awaits recipient/delivery models and safe per-recipient retries; exit amendments/absconding and configured exit notification scheduling remain; operations need demonstrated recovery/cutover; finance output formats, tax completion, document-expiry alerts
and audit search remain. New family/nominee and sensitive-import work exists in the shared workspace and is preserved;
do not rebuild it from stale inventory entries. The source-checked remaining-gap list is recorded with the delegation
verification in `docs/test-runs/2026-12-01-approval-delegation.md`.

Delegation implementation: one unrevoked window per owner/company (expired windows close when replaced), active eligible
colleague (any group company, and several companies in one form - 2026-12-12), copied per-step opt-in, fresh authority checks, revocation/decision serialization, participant-only ESS lists,
whole-company administrative lists and matching bounded Excel. Browser schedule/policy/approve/revoke/export/retry checks
passed at desktop/phone widths. No existing staff grants or approval-chain opt-ins are changed automatically.


Company branding (approved and implemented 2026-12-01): `Company.logoStorageKey` identifies the uploaded workspace
logo; public company metadata returns only `hasLogo` and `updatedAt`. Organization → Companies offers PNG/JPEG
upload/removal (512 KB) with whole-company Organization Edit and a stale-revision guard. Company workforce dashboard
headers use the logo, with a company-code fallback. Earlier logo files remain retained for recovery. Custom letterhead headers override this default. This does not imply a global company filter on unrelated pages.

`LetterTemplate.companyId` is null for shared wording or identifies one company. Shared edits require group-wide
Letter templates Edit; company wording/images require that capability over the entire owner company. Company templates
are visible only with whole-company Letter templates View. The editor and register show ownership; document pickers
and final offer/employee-letter/probation/payslip writers enforce the recipient/run company. A template's
company can change only while it is unused (the user, 2026-12-23 - replaces "cannot change ownership after creation",
2026-12-01): no LOI / offer / employee letter written from it, no probation review, pay run or CTC statement batch
naming it - then to any company or to shared, with Edit over the old and the new owner; a shared template used in ONE
company only may become that company's own; anything else is fixed (`ownerChoicesOf`, `letterTemplates.update`; the
template's `ownerChoices` tells the page) - create a new one instead. Existing shared templates and stored PDFs are retained. Letterhead
images remain a shared asset catalogue; the company logo/name/address provide a default header; custom headers override it. Footer/signature remain explicitly configured for letters.

Company document defaults (user request, 2026-12-01): LOIs, offers, employee letters and salary slips use the target
company's uploaded logo, name and recorded address when no custom template header is selected. A custom header wins;
existing stored PDFs never change. Company address is also an insertable field on letters. Company-owned template
PDF previews use that company's actual identity with synthetic employee values; new previews accept companyId after
whole-company Letter templates View validation. Shared templates resolve identity from the recipient/run at issuance.

The header image control offers **Use company default** to clear an override; other selected parts offer **Remove image**. Assets stay in the catalogue for reuse. These controls use the existing scoped `letterTemplates.setImage` API with nullable imageId.


### 38. Exit policy extensions remaining after the approved batch (2026-12-02)

Resignation approval, HR termination, separate notice waiver, ordered clearance with Finance referrals, HR finalisation,
F&F handoff/status, exit documents, private online feedback, LWD business/HOD/session closure and IT asset operations
are implemented. Settings support shared group defaults and selected-company overrides; role data scopes can cover
all or several companies. The user approved the schema and four product-image fields on 2026-12-02.

Remaining extensions need explicit policy/data contracts:
- Amendment/withdrawal after an approved LWD, rehire-cycle history and absconding/show-cause rules: preserve signed
  history and previously approved money; no retroactive date rewrite.
- Configured exit notification schedules, recipient delivery checkpoints and escalation reporting: existing policy
  timing fields stay disabled/unexposed until durable delivery and recipient scope are implemented. Current approval
  notices and manually configured approval SLAs use the existing engine.
- Automatic F&F statutory/notice/leave/loan valuation and collections: existing Payroll owns these; Finance asset
  assessments never silently become wage deductions or collected money.
- External email/VPN/ERP/device revocation requires actual IT contracts; configurable clearance checks can attest
  manual completion without claiming an automated integration.


Raw punch import follow-up (2026-12-03): reviewed Recognition-format Excel/CSV ingestion, daily labelled In/Out review with overnight ownership and scoped filters, direction retention,
masked full review export, duplicate/conflict handling and source-history access are built. Still deferred: device-to-plant
mapping, health heartbeat and cross-plant checks; retained
original-file/archive and durable per-row import diagnostics need an agreed retention/schema contract; automatic durable background retry would require an agreed job contract. Explicit scoped retry of a failed
post-import recalculation is built (result action and Earlier uploads), without creating duplicate raw punches. No automatic feed
was enabled and no real sample punches were committed to the app database.

- [ ] Guest-house administration beyond payroll recovery. Custom XLSX intake of approved employee-payable amounts,
  row review and batch release are built (2026-12-12). Property and room setup, availability, booking and occupancy
  need Administration's booking workflow and master fields. Tariff calculation and company-paid or exempt stays need
  the approved rate and exemption rules. Confirm how uncollected charges are handled at transfer or final settlement.

Canteen implementation note (2026-12-03): approved raw usage, dated policy discounts/free meals, scoped review and
once-only payroll deductions are built. Deployment must apply the canteen migration and HR must configure the
deduction component, policy/authorisation reference and role assignments before using real reports. No defaults or
real sample imports are activated. CA confirmation of deduction authorisation/perquisite treatment remains an
operational policy responsibility; this implementation reuses the existing payroll safeguards without inventing rates.

Canteen payslip follow-through (2026-12-03): verified released charges through payroll, register, preview, stored PDF
and employee download. Financial-content validation now prevents issuing a template that hides deductions or net pay.
Company/department policy controls auto-load the selected rule, protect scope switches and retain optimistic versions.
Existing policy/template/permission activation remains HR’s configurable setup; no new schema or rate was added.


### QA review follow-through — completed locally 2026-12-04

The user requested the full consolidated QA repair batch. Reminder/outbox persistence and damaged artwork safety,
Workforce coverage, half-day reporting, onboarding counts/instructions/overseas guidance, import dismissal, settlement
readiness/tabs and mobile accessibility are repaired. The usability follow-through covers access explanations,
workspace/Payroll navigation, request reasons, visible legends/muster totals, asset prerequisites, imported canteen
periods, simpler offer entry, employee-to-login handoff, direct payslips and shared loading markup. Feature routes
load on demand. Approval-delegation regression now selects the intended step explicitly.

Verification and scope limits: `docs/test-runs/2026-12-04-qa-follow-through.md`. This is local implementation and test
evidence, not deployment or release approval. Production SMTP configuration/delivery, production artwork and the
real rollout remain operational verification. No locked attendance or stored PDF was silently rewritten.

Consolidated simulation performance evidence (reported 2026-12-03): at 200 simultaneous readers, a five-read journey
had p95 6.08 s and zero failures in 2,525 requests; initial JS was 0.80 MB gzipped. The repaired local build's entry
script is 194.24 kB gzipped; including preloaded shared JavaScript, a consistent local comparison is 795.35 kB eager
versus 341.53 kB split. Route splitting reduces initial download but does not
establish a new 200-reader p95 or production capacity. The original cloud frontend and embedded-Postgres limits are
test-environment evidence; popup suppression alone is not a failed PDF request.


### Group organisation chart — full-suite verification pending (2026-12-04)

The group chart is implemented with actual cross-company primary reporting lines, legal-company badges, expandable
teams/search and explicit missing-manager/loop labels. Focused chart/employee tests passed (12); final typecheck,
build, lint, API tracker and data-access checks passed. Desktop/phone screenshots and interactions were reviewed.

A clean whole-suite run still needs a stable host: one completed attempt had 568 passes and one 30-second comp-off
timeout; the comp-off file passed all six tests alone. The next full run, without compiler jobs alongside it, was
stopped after two further comp-off timeouts as host load exceeded 160. Rerun the normal full suite when that load is
resolved, then remove this verification item. No comp-off code or timeout limits were changed. Evidence:
`docs/test-runs/2026-12-04-group-organisation-chart.md`. This is local work, not a deployment.

Legal payer / working allocation follow-through (2026-12-04): confirmed existing flexible cost-centre-to-OUMIS
department selection. Added the explicit RML legal / RDL working regression to canteen payroll/payslip coverage,
including legal-company canteen charges and denial of RDL-only payroll access to the RML payslip. No fixed department
mapping, extra payslip OUMIS fields, schema changes or billing-rule changes were introduced.


Hiring follow-up decisions (2026-12-04): current managed hiring requires candidate email/online acceptance, uses a manager from the same company/plant, permits a fresh review after rejection and approves structured terms rather than frozen PDF wording. HR must explicitly decide whether to add assisted no-email acceptance, cross-site manager selection, terminal rejection, or exact-template/PDF approval. These wait for business agreement; do not bypass current gates. Production deployment still needs approved LOI wording, active templates and scoped role holders/chain setup.

Biometric rollout prerequisite (2026-12-04): verify one actual device export against employee codes, configured time zones, shift ownership and expected worked minutes before the first payroll. The supplied Recognition workbook uses supported headers but contains blank In/Out labels; raw import acceptance is not proof of payable attendance. User decision on 2026-12-05: retain Unknown taps but ignore them in explicit In/Out calculation and shift hand-over. Valid labelled sequences calculate normally; if no valid sequence remains, the existing missed-punch rule applies. HR/IT must resolve remaining incomplete sequences without inferring directions. Open days need recalculation to apply the policy; locked results and final payroll are not automatically rewritten. Read-only aggregate findings are retained under ignored private/comp-off-verification/. No real workbook rows were imported.

Hiring UX follow-through (2026-12-08): corrected Home/history entry points, candidate deep-link selection, paused-state wording, dashboard approval stages/filters, scoped displayed-row exports, reviewed batch facts and individual completion announcements. Queue refresh errors/moved requests preserve an open decision draft. Current independent manager/HOD and final-role authority, salary visibility, online acceptance and manual letter sending remain the owning business rules. Production prerequisites and the HR questions in item 2 remain open.

### 39. To consider next: reimbursements, the Kent feed, document and registration expiry (the user, 2026-12-09)

Noted by the user after comparing `main` with `hrms-new` on 2026-12-09 - to be thought through **together**, nothing
built or approved. Each needs its proposal (schema one model at a time) before any code; what the old HRMS had is in
item 31, in the sections named below. The order is the user's choice.

1. **Reimbursements (claims)** - item 31, "Reimbursements and payment batches". Think it together with the payroll
   cut-over: six components on HR's salary sheet are not in the system (Telephone Reimbursement, Internet, Telephone,
   Personal Development, City Compensatory, Other allowance - item 31, the cut-over) - which of them are paid against
   bills (a claim) and which are fixed allowances (a salary component)? Reuse what exists: the approval service (a new
   kind), file storage for bills (`employees/<code>/<what>/...`), the component markers for tax (`taxRole`) and the
   loans' way of paying with salary (a component marked for it) or outside payroll (like the salary payments).
   **Ask HR / finance:** the claim heads and their limits (by grade? by city?), the deadline for a bill, who approves,
   paid with salary or separately, what happens to an unused yearly entitlement, and a sample of today's claim form.
   Seen in other HRMS (later, if wanted): reading the bill by OCR, duplicate-bill check, distance worked out for fuel.
2. **The Kent automatic feed** - the user chose the signed swipe API format (2026-12-10). The backend accepts
   device-selected In/Out and ignores unselected punches. The Rashmi-managed webhook is implemented alongside the
   greytHR-managed Lambda. The signed feed awaits Kent account selection and a live comparison at one plant.
   See items 19 and 31.
3. **Document expiry reminders** - item 31, "Employees, documents and imports" (expiry dates and status). Which
   document types expire (passport, visa, driving licence, fitness certificate...), how many days before to remind
   (entered by HR, none seeded), and who is told (the employee; HR through `accountsService.mailRecipients` for the
   documents area).
4. **Company registration and licence expiry, and a filing calendar** - item 31, "Statutory compliance". The
   registrations of each company / plant (factory licence, Shops & Establishments, contract labour licence, PF / ESIC
   codes, professional tax and LWF registrations...) with their renewal dates and reminders, next to the statutory due
   dates that already exist. **Ask HR / legal:** the real list per company and plant, and who owns each renewal.

### 40. Selected requirements and the order to build them (the user, 2026-12-09)

Chosen by the user from the 2026-12-09 research (other HRMS products + the gaps in `hrms-new`). Written down so each
is built with its module; nothing here is designed or approved yet - each needs its proposal (schema one model at a
time, new libraries asked) before code. Ordered from "the HRMS cannot start without it" to "nice to have". Item 39
(reimbursements, the Kent feed, document and registration expiry) stays "to consider"; its place in this order is set
when HR / IT / finance answer its questions.

**Work order:** tier B is the next module (the user's word). Tier A1 and A2 must be done before go-live, alongside B;
A3 waits for the meeting with the finance team. Then C, D, E.

#### Tier A - cannot go live without it

- [ ] **A1. Backup / restore drill, CI and deployment on cPanel.** Item 31 "Delivery, operations" has the old
  references (`main`: `.github/workflows/ci.yml`, `deploy.yml`, `scripts/backup.sh`, `restore.sh`, `deploy.sh`,
  `DEPLOY.md` section 5-6). The old system was deployed to a cPanel host by GitHub Actions over SSH, with its own
  PostgreSQL 16 beside cPanel's older one, a deploy freeze on payroll days, a nightly backup (database + stored files
  + checksum manifest, 30 days kept) and a monthly restore drill into a separate database. **First check the cPanel
  host's status and what it offers** (the user): Node version and how a Node app runs there (cPanel's Node.js app /
  Passenger, or a kept-alive process), a second always-running process for the background jobs (`src/worker.ts`) or
  cron, PostgreSQL version, SSH access, disk for stored files and backups, SSL, SMTP, an off-site copy. Then: CI with
  the section 6 checks, deploy with `db:migrate`, health check, backup + restore drill with evidence in `docs/`.
  Never put the host's address, user or keys in the repo - GitHub secrets only.
  - [x] **CI + deploy workflow - built 2026-12-10** (`.github/workflows/deploy.yml`, README "Deploying"). Decided by
    the user: a push to the `release` branch deploys; the new HRMS **replaces the old one** in the same app folder and
    web folder (the same `production` environment secrets) **and the same database** - the old data is not needed;
    the database is built with **`prisma db push`, not the migrations** (with `--accept-data-loss` until 2026-12-14,
    while the deployed system was in development: it dropped the old system's tables in `public` and anything later removed from the schema,
    with the data; the old schemas `core`, `att`, `pay`... stay unless dropped by hand); the section 6 checks run first
    and must pass, except the tests (~4.5 min - the user, 2026-12-10: run them locally before moving `release`); all steps inline in the one workflow file. Chosen while building, to confirm: the API runs as ONE
    PM2 process (the login rate limit is kept in memory), API and worker are deleted and started afresh each deploy (a
    few seconds' gap), the payroll freeze file of the old system is kept, rollback = re-run the last good deploy.
  - [x] **`--accept-data-loss` removed - done 2026-12-14** (the user: the server holds production data). The workflow's
    `db push` now refuses a change that would lose data and the deploy stops before publishing the frontend or restarting
    PM2. The deploy touches the database only through `db push` (the user, 2026-12-17): the two SQL steps added that day
    (regularization requests' `from_at` / `to_at`, migration `20261216181839`; joining tasks' `asset_assignment_id` and its
    unique index, migration `20261217053600` - both already applied on the server by the deploys that day) and the
    Payroll month lock copy (migration `20261217160100`, never deployed) were taken out. Still known with
    `db push` (told to the user when they chose it): the
    database lacks what else exists only in the migration SQL - 26 partial unique indexes (one open request / case per
    person, one payment per person in a batch or paid, one unsigned comparison per run...), the HOD-appointment
    overlap constraint (`btree_gist`) and about 97 CHECK constraints - so concurrent duplicates are not stopped there;
    and moving to `migrate deploy` later needs the database emptied first (P3005).
  - [ ] **Never run yet.** Before the first push to `release`: check the host (Node 22.12+, pm2, rsync, PostgreSQL 16,
    disk, SSL, SMTP); write the server's `backend/.env` (`DATABASE_URL` = the old database,
    `DATA_ENCRYPTION_KEY` backed up off the server, `APP_URL` / `CORS_ORIGIN`, `PORT` = the port the web server
    forwards `/api` to - the old one used 5100, `STORAGE_DIR`, SMTP); let the `production` environment's branch rules
    allow `release`; and after go-live protect `production` or disable main's old "Deploy production" workflow -
    a push to it would deploy the old system back. Then the first admin and the data cut-over.
  - [ ] Backup (database + stored files + checksum manifest) and a restore drill with evidence in `docs/`.
- [x] **A2. Bulk creation of logins** - **built 2026-12-10** (`accounts/bulk-logins/`, Roles & access › People ›
  "Logins in bulk"). Decided by the user: the temporary password goes to the work e-mail, else the personal one; someone
  with no address is left out and listed (HR gives that login one by one, the password on screen); people are chosen
  from the list of those without a login (filters, or everyone matching) or from an Excel list of codes; temporary
  passwords still never expire (item 3). No role is ever given; each person is checked by the single login's rule (one
  copy, `accountsService.loginRefusal`) against the creator's Roles & access Edit range. Chosen while building - to
  confirm:
  - [ ] The login and its e-mail are saved together in the mail queue (`enqueueMail`): the page says "queued", never
    "delivered"; an e-mail the mail server refuses five times leaves a login on a temporary password nobody knows -
    HR finds it on People (temporary password, never signed in) and resets it. The passwords of a bulk run are never
    shown to HR or downloadable.
  - [ ] No password re-entry before a bulk run (the single login asks for none either); at most 25 people a call and
    5,000 a run (a password takes about 0.2 s to hash), the page sends them in groups.
  - [ ] In the Excel list a row to correct (a number with its zeros apart under another name) does not hold the other
    rows back - a login is per person; only the code column and, when needed, the name column are chosen (other
    columns need no "not used").
  - [ ] The list never shows an e-mail address - only "work" or "personal" (a personal address is a personal detail).
  - [ ] **Before the go-live run - the mail host's limits (ask with A1):** the mail worker sends 50 e-mails a minute
    (`retryDueMails`), so 5,000 logins take about 100 minutes; an e-mail the server refuses is tried 5 times over about
    81 minutes and then wiped. A host that caps e-mails an hour (cPanel often does) could refuse many of a large run and
    leave those logins on passwords nobody knows. To decide: run in batches under the host's limit, and whether a bulk
    "send a new password again" is needed (today: reset one by one).
  - [ ] Not tested: two people giving the same employee a login at the same moment (the unique-violation branch), and
    the page's "a call failed mid-run" view.
- [x] **`npm run test` did not pass on this machine from 2026-12-10 - fixed 2026-12-17 (the user: "fix the failed test
  or see why it is failing").** Two tests of `tests/attendance-absent-settlement.test.ts` (`refreshRecentOpenDays`,
  `closeOpenDays`) ran the group-wide attendance jobs and passed their 120 s limit: the never-wiped test database held
  about 43,000 active test employees on 2026-12-10 and, a week after it was dropped and made again, 22,000 with 955,000
  attendance days - a group-wide run is 45 batches of 500 people at about 1.7 s each even with nothing to change, and the
  runs left behind by the two timed-out tests then starved the three tests after them (5 of 7 failed). The fix: the two
  jobs (`daysService.closeOpenDays`, `refreshRecentOpenDays`) take an optional `scope` - everyone for the worker, as
  before - and the two tests pass their own company; the file runs in 10 s whatever the database holds. Nothing was
  deleted. The growth itself is still open (the first item of this file).
- [ ] **A3. Finance files - after the meeting with the finance team** (the user): the bank upload file, the SAP journal
  entry, the PF ECR / ESIC / professional tax return files, Form 16 / 24Q. Built only from the real sample files and
  layouts finance / the CA give - never from memory (CLAUDE.md, payroll stage 6). The bank file is needed before the
  first real pay month (the Excel payment list stands in until then).

#### Tier B - the next module: payroll compliance pack (the user, 2026-12-09)

- [x] **B1. Salary-structure check for the Labour Codes' wage rule** (in force since 21 Nov 2025) - **built 2026-12-10**.
  Decided by the user: two enum values (`StatutoryParameter.WAGES_MIN_SHARE`, `PayWarning.ALLOWANCES_ABOVE_LIMIT`); the
  half-of-wages deduction limit reads the same dated share (no longer 50 in code - none in force holds a person with
  deductions, like any missing rate); the warning on the salary forms (offer, job change, probation - the shared breakup
  editor), the profile's Salary tab, the opening salaries sheet and the pay run (acknowledged like the others, from the
  month's earned pay). Which components are wages is the wage classification on Salaries › Salary components. How
  the rule is read stays the CA question in item 31 ("PF wages under the Labour Codes"); a warning, never a block.
  Chosen while building - to confirm:
  - [ ] The share in force on the pay period's last day counts for a run; on a form the salary's day (a job change's
    "applies from", the Salary tab's "effective from"), and today for an offer and a probation confirmation.
  - [ ] A salary structure (Salaries › Salary structures) is not checked by itself - the breakup it works out is,
    in the form; one's own Pay & career page shows no note (only the profile's Salary tab, for HR).
  - [ ] An earning with no wage classification: the forms say "not checked" and name it; the run already holds (above).
  - [ ] The pay-run warning reads today's classification of the components (it is worked out only for drafts, which are
    worked out with today's components); the codeWages shown on a form are rounded up to the paisa.
  - [ ] Only INR salaries are checked (an overseas offer in another currency shows nothing).
- [ ] **B2. PF / ESIC enrolment files for new joiners** (UAN and ESIC registration in bulk): built from the portals'
  own sample files, never a layout from memory; from the joiners' statutory details.
- [x] **B3. Annual CTC statement letter** - **built 2026-12-10** (`payroll/ctc-statements/`, `/manage/payroll/ctc-statements`,
  Payroll tools). Decided by the user: a new letter kind `CTC_STATEMENT` (code CTC); the table `CtcStatementBatch` and
  `EmployeeLetter.ctcStatementBatchId` (unique with the employee); it shows the salary in force AND what the tax year's
  approved pay runs of the company paid with their payslips released (as an employee's own tax sheet counts them); one
  employee or the whole company (a job makes them), e-mailed as a link, never the PDF; issuing needs Payroll Edit + Salary
  View over the whole company; someone else's statement is read only with Salary View as well; a whole-company batch is
  for everyone active or on notice with a salary on the letter date (leavers left out). Chosen while building - to confirm:
  - [ ] The paid table: each component's total over the year - earnings, then the employer's contributions; deductions
    and a loan paid out with salary are left out; arrears and a final settlement paid in the year count; a month approved
    before the line classifications stops that person's statement (listed with why).
  - [ ] The salary printed is the one in force today (as on the salary certificate), whatever the letter date; a batch
    takes the people with a salary on the letter date.
  - [ ] A single statement may be issued for anyone with a salary (a leaver too); never one's own - but a whole-company
    batch includes the issuer (a whole-company step covers everyone, as with payment batches).
  - [ ] Statements of a batch are issued by System (the job); who asked is on the batch. At most one batch of a company
    and tax year is being made at a time; another can be asked for once it finishes (it makes everyone's again).
  - [ ] A person the job cannot write is not retried: the batch finishes and lists them; HR issues theirs one by one.
  - [ ] A tax year with no approved, released month of the company (the go-live year) still gives a statement: the
    salary in force and a paid table of zero months - not refused. To decide: refuse it, or leave the paid table out.
- [ ] **B4. Statutory bonus** (Payment of Bonus Act) - eligibility, the wage ceiling, the minimum / maximum percentage,
  paid yearly; every figure a dated row, entered from the law / the CA. Pending the CA.
- [ ] **B5. Automatic gratuity calculation** for the final settlement (today HR types it as an input on the
  settlement's gratuity component) - the rule from the CA, including the Labour Codes' changes. Pending the CA.

#### Tier C - important, soon after go-live

- [ ] **C1. Vietnam (VND) and Indonesia (IDR) payroll** (2026-12-14). Overseas onboarding and self-service site
  punches use the work-location clock. Payroll and settlement remain India-only. Before enabling either jurisdiction,
  agree local payroll inputs, effective-dated rules, rounding, bank/payment formats, statutory and final settlement
  examples with payroll owners. Review annual CTC's 2 billion limit and approve wider fields and currency snapshots.
  Include local payslips, exchange-rate history, consolidated reporting, benefits and work permit tracking.
  Display conversion is in since 2026-12-22 (`currency.rate`: live INR beside a contract currency on the salary
  screens). Dated finance rates, paying in another currency, and adding amounts across currencies are still not done.
  Validate complete hiring through first pay with representative local data and physical phone GPS at each site.
- [ ] **C2. E-mail (and SMS) wording and sender setup, editable** - HR edits the subject and text of each automatic
  e-mail (offer, reminders, payslip link, approvals...), with the fields that can be inserted, a preview and a reset to
  the standard wording; the sender name / address per company; for each e-mail, **whether the sender's own address is
  put in CC (yes / no) and extra CC addresses** that can be added (the user). SMS only with a chosen SMS provider (new
  library / account - ask first). Today the wording is in code and the sender is the one SMTP mailbox (`core/mail`).
- [ ] **C3. Scheduled reports by e-mail** - a chosen report (joiners & leavers, attendance exceptions, probation due,
  headcount...) mailed as Excel on a schedule to chosen people, each recipient only with the data their access covers
  (`accountsService.mailRecipients`). Includes the daily joiner / leaver e-mail already deferred (item 32, and item 31
  "Lifecycle extensions").

#### Tier D - useful

- [ ] **D1. Policy documents with acknowledgement tracking** - item 31 "Helpdesk, engagement and policies": policy
  files with versions, published to chosen companies / plants, each employee acknowledges in self-service, HR sees who
  has not, reminders.
- [ ] **D2. Historical analytics for the dashboards** - headcount, joiners / leavers, attrition and payroll cost by
  month over time (item 31 "Dashboards" Stage 5, item 16). Needs the metric definitions and how past placements are
  counted agreed first.
- [ ] **D3. HR helpdesk (a future module)** - item 31 "Helpdesk": categories, tickets with replies, owners, response
  time escalation, reports.

#### Tier E - nice to have

- [ ] **E1. Engagement** - item 31 "Helpdesk, engagement and policies": surveys / polls, birthdays and work
  anniversaries, recognition (announcements built 2026-12-16 - item 41).

### 33. Employment stages: to confirm (built 2026-12-12)

Chosen while building, to confirm with the user / HR:
- PF at a trainee's move (built 2026-12-12): the CA to confirm the EPS rule (statutoryService.epsMembership) and when a
  trainee's stipend counts as PF wages; ESIC is not switched on by the move (it follows the ESIC period's salary as before).
- The PF return file (ECR) is still not produced - it waits for a sample file from finance (the old HRMS made it).
- A trainee who joins through the Consultant & Intern pack keeps that joining type after the move (only the employment type
  changes).
- A training review writes no letter; a probation review's confirmation letter as before. HR's "Appointment Letter (For
  Trainee)" and the other letters of the archive are not templates yet.
- The planned probation end of a trainee is the offer's probation months from the day after the planned training end; the
  training review sets it again from the actual move (typed by HR, not worked out).
- A review's new salary must be at least the salary in force, and may start no earlier than the stage's first day and after
  the latest saved salary.
- Arrears with no time limit: an older month that cannot be worked out again when its change is first seen (unverified, or
  attendance open) is listed OLDER once and not retried by itself; attendance or joining / leaving date corrections in months
  older than the look-back still raise nothing - only salary changes reach them.
- The "Add employee" form has no training fields (the API accepts `trainingEndDate`).

### Workspace usability review · 2026-12-13

Shared navigation, Approvals queue controls, the Onboarding candidate list and workforce and payroll count labels are complete.

### 41. Announcements: what is left (built 2026-12-16)

Built with the user's choices of 2026-12-16: posted directly by Announcements Edit over the whole audience (no approval
step), audience rows of company -> plant -> department matched to the legal or the working placement, plain text with
links, up to 5 PDF / JPG / PNG files, withdrawn rather than deleted. Left out on purpose, each waiting for a decision:
- **E-mail copies** (the user said no for now, 2026-12-16): one mail per person through the mail queue, so a group-wide
  announcement needs a background job sending in batches (`readInBatches`), and who gets one (work e-mail, else personal).
- **Read receipts / who has read it**: the new-announcement popup (the user, 2026-12-16 - "once on every device") is
  remembered per browser in localStorage, so nobody can see who read what, and clearing the browser shows it again. A
  person-wide record needs a row per person per announcement, which would also fill the change history unless the table
  is added to `SKIP_MODELS` (needs the user's approval); belongs with the policy acknowledgements of item 31 "Helpdesk,
  engagement and policies".
- **Pinning** an urgent one above newer ones: the latest first day comes first for now.
- **The mobile app** shows none yet - in the native ESS parity checklist.
- **The audience is today's placement**: someone who moves sees the new place's announcements (current and the last
  year's) and no longer the old place's - chosen while building; ask HR whether a mover should keep the old ones.
- **Former employees with a retained login** see none (`authedProcedure`) - chosen while building, to confirm with HR.

### 42. E-mail settings: what is left (built 2026-12-22)

Built: a switch per kind of e-mail (the approval notices per request type), the "never e-mail" list, the area
`EMAIL_SETTINGS` and the page `/manage/email-settings` (CLAUDE.md, "E-mail switches").
- **On the server nobody but the Super Admin role has the area** until it is given on Roles & access.
- **The list is by address, not by person** (chosen while building): a person's work and personal address are two
  entries, and a changed address must be added again. A list by employee would follow the person - ask the user if the
  list grows beyond a few addresses.
- **A dropped e-mail leaves no record** beyond the server log and the worker's "dropped" count in the job run: Master
  Control's mail panel does not show e-mails that were switched off or blocked. A count per kind would need a table.
- **A candidate whose own address is on the list** and whose letter has copied colleagues: the letter goes to the copies
  and is recorded as e-mailed (chosen while building - an unlikely case; the list is meant for colleagues).
- **The mobile app** has no E-mail settings screen.

## Mobile hiring at every width (checked 2026-12-26 in a browser, sample data only)

- [ ] **Try it on real phones:** a small Android, a foldable and an iPhone Duo - folding with the keyboard open, the date
      picker and the file picker. The browser check covers widths only, not the hinge or the keyboard.
- [ ] **Try the signed-in actions on a test candidate:** each closing outcome, Accepted on paper (upload, then accept), and a
      phone-number correction on a draft whose vacancy is closed. The browser build cannot sign in, so these were type-checked only.

## Mobile Home on foldables and tablets (built 2026-12-23, first version)

- [ ] **Physical device checks (2026-12-30).** Measure frame pacing, touch latency, battery and memory with scenery
  running. Check large text, VoiceOver, TalkBack and interrupting `Unfold` on HR and self-service pages. Native panels
  use layout transitions and a native fade. Browser results cannot establish hardware performance.
- [ ] **Read a document on a real phone:** a PDF opens in the right half in desktop Chrome, which uses the browser's own viewer
  (2026-12-24). The app's viewer on iPhone and Android, and photos, are not tried.
- [ ] **Fold posture checks (2026-12-30).** Angle-driven scenery, book-side sheets and tabletop controls use
  `expo-hinge`. Verify real hinges, tent mode, rotation, keyboard and the Duo system strip. The module does not
  expose hinge bounds or orientation, so check the window-based direction on devices with unusual aspect ratios.

### Requests of 2027-01-02 - decided with the user, still to build (one at a time)
- **ESI on statutory wages, in the CTC structure and in payroll:** wages = included pay + what the excluded allowances
  exceed 50% of total pay by; that figure decides the ceiling and carries the rates, each share rounded up to the rupee.
  Built 2027-01-02: each structure line says whether its limit is tested against the Gross or the Basic (`limitBase`), as HR
  asked (Basic up to 21,000); the structures there keep the gross until HR changes them on Salaries › Salary structures.
  Payroll takes the components ticked "ESI wage". HR's "Basic alone" and the rule above give different ESI whenever there
  is other included pay (Special Allowance): which one is right waits for HR and the CA; the add-back is not built.
  Rates and ceilings stay dated rows on Statutory settings; the CA to confirm the rule and the low-wage exemption.
