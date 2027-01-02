# RashmiOne

Rashmi Group’s human resource management system, rebuilt step by step with a simple, conventional stack.
The database schema is added **one model at a time**; every feature is built on top of it.

## Stack

| Part | Technology |
|---|---|
| Backend | Node.js 22, Express 5, TypeScript 7 |
| API layer | oRPC 1.15 - typed procedures; the frontend gets backend types automatically |
| Database | PostgreSQL + Prisma 7 (schema, migrations, typed client) |
| Validation | zod 4 |
| Excel | exceljs 4.4 (employee import template + import, directory export) |
| Letters / e-mail | TipTap 3 (letter template editor), pdfmake 0.3 (offer letter PDFs), pdf-lib 1.17 (HR's paper forms printed filled in), Fontsource (Roboto - the PDF's default font, so the editor's pages break where the PDF's do - and the WordCraft open fonts for letters: Carlito, Caladea, Arimo, Tinos, Cousine, Inter, Source Sans 3, Source Serif 4, JetBrains Mono), nodemailer 10 (offer e-mails, one-time codes) |
| Frontend | React 19, Vite 8, TypeScript 7 |
| UI | Tailwind CSS 4 + shadcn/ui (Base UI) + lucide icons |

**Appearance** in the account menu (Menu on phones) previews nine colour tints across workspaces (Rashmi, the group's red and black, is optional; Marigold stays the default). Save remembers
the choice per employee in this browser. Reset previews Marigold and Save confirms it. Each tint pairs the Home
portrait with an illustrated My Profile cover. Uploaded photos keep their original colours.

Shared Crextio styles default to Inter, a warm canvas, charcoal focus and a gold accent.
Before creating or changing a webpage screen, read `Crextio-HR-Dashboard-DESIGN.md` (the visual tokens) and
implement with `frontend/src/index.css`. `index.css` owns `page-title` (26–32px, weight 500) and `surface-card`
(24px radius, translucent fill, 20px blur and a warm shadow). Work panels and their loading placeholders share
this recipe across modules; popovers stay opaque, semantic statuses keep their colours, and metadata stays at
least 12px. The app uses the available width with responsive 16/24/32px gutters. Small shared buttons keep 36px
phone touch targets.
| Data fetching | TanStack Query 5 (through oRPC's query helpers) |
| Routing | React Router 8 |

Types flow in one direction, with nothing written twice:
Prisma schema -> Prisma client -> backend procedures -> frontend (`orpc.*`).
Rename a field in the schema and every place that uses it shows a TypeScript error.

## Native app – employee sign-in, role workspaces and sample mode

Install root dependencies and generate the backend client as above, then run `cd mobile && npm ci`.
Start the local API on port 5200. For PDF review, build the app from mobile with `npx expo run:ios`
or `npx expo run:android` after installing dependencies. Expo Go lacks the native PDF and blob modules.
The web preview uses the browser PDF viewer. Local development
uses localhost on the iOS simulator and 10.0.2.2 on the Android emulator. A phone in development calls that
API on the same computer address Metro used to load the app, port 5200. A release build sets
`EXPO_PUBLIC_HRMS_URL` to the trusted HTTPS API origin (no trailing slash or /api). `mobile/eas.json`
profile `preview` builds an installable Android APK for `https://one.rashmimetaliks.com`. Profile
`production` builds the signed Android App Bundle (`.aab`) for Google Play, with `versionCode` 1 in
`mobile/app.json`. The root `.easignore` keeps Git history, live env files, keys and employee-storage
files out of the EAS upload. Browser sign-in also
requires an allowed credentialed CORS origin. From the root, type-check with `node_modules/.bin/tsc -p mobile --noEmit`.
The public privacy notice is at `/privacy` and, for crawlers that do not run JavaScript, `/privacy.html`.

The app fills any screen. From 600 points wide (more with large text; an open iPhone Duo is 669) pages have two columns
that meet at the centre of the screen, clear of a fold there; `mobile/layout.tsx` holds these measurements. Team, Inbox,
More and Documents keep their list on the left and open an item on the right. So do HR candidates, Vacancies and Joining tasks;
Profile keeps the employee pass and shortcuts on the left. `Leaves` in `mobile/layout.tsx` lays out the two halves, each with its own scroll.
One landscape runs behind both halves with its middle on the fold; the pages lie in front of it. Scrolling either half raises both
over the landscape; back at the top it returns. A request shows who, what, why and the decision first; hiring reviews and
requests about a company put the decision after their details.
With nothing open, Team shows today's arrivals and who is away, Inbox what you are waiting for, and More break ideas. Inbox
opens the first request to review, and the next one after a decision; Documents opens the file that needs attention. Add candidate keeps the offer so far beside the form. A document is read in the right half. Leave shows break ideas
under the applications. Only a phone on its side has its tab bar on the right edge. Folding or unfolding keeps the open item and typed text: a page must keep one component tree for both sizes (`Leaves` with or without `left`). Each colour tint is a pop-up landscape: `mobile/Scenery.tsx` draws
the nine worlds, `mobile/Sky.tsx` shows and folds them. Moving parts are an `Actor` with one kind of `move`; they use transforms and
opacity only and stand still with reduced motion. A phone sees only the middle of a world (x 337 to 863). One value (`fold`: 0 closed, 0.5 standing book, 1 panorama)
drives opening, tapping and the hinge angle when available. The app shares one posture subscription across pages.
On wide book screens, sheets stay beside the centre crease even when large text collapses the page to one column.
In tabletop mode, sheets stay below the fold. The fold direction is inferred from the window and platform because
the hinge module supplies angle and status only. Rotation needs a new native build (`orientation` in `app.json`).

The RashmiOne monogram is drawn in `frontend/public/favicon.svg`. The PNGs referenced in `mobile/app.json` carry
the same mark into the app header, Expo web preview and iOS and Android launchers. Android uses separate transparent
layers for adaptive and themed icons. Launcher artwork changes appear in a new native build.

Employee sign-in uses the existing HRMS session and self-service scope. A temporary password must first be
changed on the website. Signed-in and sample mode use the same screens. Home shows the signed-in name and
today's recorded times, and can send a mobile punch. A punch needs an assigned geofenced site from
attendance.overview and an explicit confirmation. The app requests foreground location only at confirmation;
the server checks eligibility, distance, accuracy and locks. Employees on tracked duty punch in anywhere and
`mobile/Duty.ts` records their route until the punch out. That needs an installed build, not Expo Go.

After login the shared screens start in employee self-service. Tap the RashmiOne wordmark or More → Switch workspace
to pick a workspace card. Tap the active role at the top to switch. Long role lists support search.
Closing the picker without entering a role restores your previous screen. Choose Employee self-service
to go Home. An assigned role is limited to its workspace. Returning from a role reloads employee records.
The LOI desk groups candidates by their next step. In the sample, choose People operations → Approved vacancies
→ Design engineer → Add candidate here to start with a position. Enter contact and employment details,
propose salary and review the LOI. Approval, sending and candidate acceptance are separate steps. Try Aria Paul
for an existing draft. Choose All hiring → Joining → Maya Roy to start at joining. Sample decisions and acceptances stay local to the workspace.

The joining calendar counts accepted candidates by proposed date. Tap a day to filter the list, tap the
week heading to return to this week, or choose Next arrival. All candidates shows the hiring stages.
Tap a bar to focus on that queue. Search and plant filters update both the board and the records below.
The filter beside search also sorts by earliest or latest proposed date and by name.

Approval rules opens for roles with Approval chains access. Choose a request type and Every company
or one company. A company rule overrides the shared rule. Switch it off to stop new requests or remove
the company rule to use shared settings. Review the route before confirming. Hiring / LOI keeps the
manager, HOD and two distinct final roles, with reminders only.

For Hiring sign-off, open Inbox for personal duties or enter the role workspace for a role step.
Select up to 25 candidates. Review each candidate’s pay, proposed terms and available LOI, then check
the named steps on the final list before confirming. The app refreshes the queue and stops if a
review changed. Approval itself sends no letter. Use individual review to return or reject a request.

Open Approved vacancies to search by site, reference, title or manager and inspect seat counts.
Record vacancy captures an existing approval. Choose legal placement, working post, a reporting manager
(any active employee with a login), an HOD approver (any current appointment; the working post's HOD is filled in
and can be changed) and pay range. At review submission HR can
choose a different currently appointed HOD with an active login from any company for that candidate alone. At joining
that HOD (the review's, else the vacancy's) becomes the new employee's HOD (2026-12-23). Once a candidate uses a
vacancy only a Super Admin or Master Control can change it, and only Master Control its manager or HOD. Resolve reserved seats
before closing. Add candidate here carries the vacancy into the draft.

With Onboarding Edit, Add candidate starts from an open approved vacancy. Choose the designation, employment
terms, fixed and staged annual pay and additional documents. If the vacancy is missing, record one
from the Role step to continue with the same contact details. Tap any completed step to revisit it.
Use **Save draft** to pause a new candidate, a new approved vacancy or **Complete joining**, including
before all required fields are filled. Reopen the same form and choose **Resume saved draft** using
the same HR login on web or mobile. Each login keeps one new-candidate draft, one new-vacancy draft
and a separate Complete joining draft for each accepted candidate. To keep a different new form in the
same slot, first discard the saved draft. Save again before leaving after further edits.
Use the calendar for dates or type YYYY-MM-DD. On Review, expand fixed, probation or confirmed pay
to edit monthly components. Balance here assigns the remaining monthly amount to that component.
Review earnings and employer contributions separately. Clear breakdown removes all lines for that
stage. Restore original amounts returns to saved or calculated amounts before you save the draft. In All candidates, filter
by stage to find a draft or a returned review. Edit draft corrects the terms before resubmission. Tap a step
above a candidate to see who acts next. Submit the selected LOI template for the configured hiring route.
Assigned approvers inspect the letter and decide in Inbox. After approval HR sends the LOI, waits for online
acceptance, then issues the formal offer or skips it when HRMS permits. Check delivery feedback and refresh
after a signature. Letter history opens the issued revisions.

Open Joining form on an accepted candidate. Still needed narrows the list to outstanding required
sections visible to this role. Select a section to review or correct it, then save the entire section.
Use Copy permanent to present for matching addresses. The medical section needs placement-specific
Medical access and recording it requires confirmation of the candidate’s consent. HR cannot sign online
for the candidate. Leave and reopen a changed record before retrying a conflicting save.

Background checks tracks agency cases before and after joining. Upload the signed consent first on an
accepted record. After joining the server checks employee documents. Record remarks for discrepancies
or failed checks. Only pending checks can be deleted. Open checks do not block joining.

Under Documents & fitness, inspect the joining pack, return a submitted form with a reason, issue a new
link, upload files and verify or reject inspected originals. Candidate files accept PDF, JPEG or PNG up to
5 MB, including image-only photos. Medical answers require Medical View at the placement. Recording a fitness
declaration also requires Onboarding Edit. The joining checklist distinguishes required checks from reminders.
Doctor’s report records the separate optional exam. An unfit result blocks joining.
Candidates use their own secure links to accept and sign.

The role workspace lists candidates within Onboarding View. Search by name, company, plant or designation and open
an accepted offer to check readiness. Onboarding Edit at the candidate’s placement allows recording a pre-joining call,
reviewing the date, manager, sales classification, work email, holidays, appointment letter and tasks, then creating
the employee. Review the final confirmation carefully. A live join can send a letter. Training and probation dates
start from the offer. Override the planned end dates if needed or choose Restore offer dates.
The mobile role desk, vacancy register, vacancy form and joining work use two columns when space and text size allow.
Changing the legal placement, cost centre or working post resets the vacancy reviewers. At joining, pick an eligible
owner or explicitly skip each task. Check the choices in the review before creating the employee.

All joining tasks uses Onboarding access. My joining tasks uses Joining tasks access. Search by employee and
switch between Open and Closed. Record a completion note, choose an in-stock unit with Assets Edit or confirm
a work email as the task requires. Closing work as not needed requires a reason. Reopening clears that reason.
Receive issued equipment back in Assets before reopening a task while the employee still holds the unit.
HR can also reassign open work to an eligible team member. The server checks scope on each operation.

More → Edit lets an employee choose four Home shortcuts on this device. Select a spot, then
a service. Picking an existing shortcut swaps the two. Save applies the selection, Cancel discards the
draft and Reset restores the default choices in the editor. More shows pinned services first and keeps
them searchable. Former employees retain only their allowed destinations. A service opened from More
returns to More. A service pinned to Home opens directly and returns to its shortcut.

Slide along a row of dates on Home to preview a day. The week splits into two rows if seven touch targets cannot fit.
On wide screens, shortcut editing and colour settings share a row below both columns. Slide or tap segmented controls to change views.
When a shift schedule is available, tap the schedule bar to toggle hours and time until the scheduled
start or end. This uses the device clock and the scheduled instants, separately from attendance records.
Home shortcuts, weekly date strip link, attendance header and leave and pay summaries expand from their
measured positions. System Reduce Motion or the app’s quiet-motion preference turns the shared page transitions into fades or immediate
changes and pauses ambient motion. Everything that moves on a page comes from `mobile/Motion.tsx`: `Rise` (rows arrive in turn), `Unfold`
(native layout transition and opacity on phones, animated height in the web preview), `Roll` (a figure changes), `Turn`, `Fill`, `Pop`, and `Done` for a finished action. `Done` is only for
success: a letter saved but not e-mailed stays a plain alert.

My Day opens the shift, approvals, next holiday in the current attendance cycle, break planner and help centre.
Birthdays, joining anniversaries and today's holiday use the employee's available records. Break ideas join
one or two requested workdays to scheduled days off. They prepare dates only. Choose a leave balance and
check the HRMS preview. Command search matches keywords and available pay months. Try “my October payslip”,
“apply leave tomorrow”, “my missing punches” or “find my laptop serial number”.

The app opens with the phone's last sign-in while the server still accepts it (`restore` in `mobile/SignIn.tsx`). Returning
within 30 seconds reloads nothing; after that the records are read again behind the open page; after 5 minutes the app starts
again from Home (`Session` in `mobile/Live.tsx`). Never reload only because the app became active: Android reports that after
its own permission questions too. Only switching the shift-end reminder on asks for the notification permission.

On sign-in the app restores this employee’s preferences for this HRMS origin from local app documents
(browser storage in the web preview). Saving a preference updates only that local profile. Sign-out
keeps preferences, including opt-ins, but requests removal of current device updates. Clearing app data
or browser storage removes preferences. Sample settings stay in memory. No pay, attendance, employee
records or credentials are stored in the preferences file. Move My Day relative to shortcuts, edit favourites, change appearance,
reduce motion, disable haptics or hide summaries. The shift-end reminder and the iOS Live Activity start off.
The home-screen widgets need no switch: whoever wants one adds it from the phone's own widget list.
The expo-widgets plugin in mobile/app.json configures RashmiDay ("My Day", iOS and Android) and RashmiShift ("My Shift", Android only), with iOS App Group
`group.in.rashmione.ess` and extension `in.rashmione.ess.ExpoWidgetsTarget`. The Android application id is
`com.rashmione.ess`: a package segment named `in` is illegal in Kotlin, so the widget source would not compile. A native development client
with these capabilities and matching signing is required. My Day shows today's status, punches, shift, leave left,
what needs the person (requests to review, else missed punches, else "All clear") and the next holiday; My Shift the status,
punches and a bar of how far the shift is. A tap opens the part tapped (`mobile/Links.ts`, `rashmione://open?to=leave`). On Android both lie on the landscape of the
chosen colour (`mobile/widgets/`). They show the time of their last update. With the app closed, `mobile/Background.ts`
(`expo-background-task`, approved by the user 2026-12-24) reads today's attendance only, about every 15 to 30 minutes when the phone
allows it, with the session of the last sign-in; leave, requests and the holiday change when the app is opened. No connection
keeps the last update; an ended session shows "Sign in to update"; signing out or hiding summaries stops it. What the widgets show
is kept in `rashmione-widget.json` on the phone until then. Android also
redraws them every 30 minutes (`mobile/widget-refresh.js`): the bar moves, and after the day ends they say "Open to update".
The layouts are `Glance.android.tsx` and `Glance.ios.tsx`; the browser's empty stand-in must stay `Glance.tsx` - as
`Glance.ts` it was picked over the Android file, and the widget never worked. The optional iOS Live Activity and local reminder use scheduled shift times after
an In with no Out. These do not measure worked time. Hiding summaries hides them on the widgets too. Sign-out requests
widget clearing, activity termination and reminder cancellation. Neither credentials nor pay go into the widget.

Swipe the front card or choose a month on the rail. The next masked card moves into place beneath
the outgoing one. The month indicator follows the drag and returns on cancellation. The incoming
card stays in place when selected and Pay insights keeps its current tab. Starting a drag or switching tabs hides the
amounts immediately. The eye control and Pay insights reveal figures for 15 seconds.
Wallet sounds are always on and have no setting; the phone's volume decides. Card landings, manual reveals and manual hides use separate local cues. Automatic masking
and cancelled gestures stay silent. The three sounds are original, made for the app. They work
independently of haptics. No microphone or background audio is needed. Slips without a breakdown
still allow navigation.
Salary structure shows the recorded annual fixed CTC and performance pay separately, with their
combined annual total. Switch Fixed pay between Annual and Monthly and expand a group to inspect its
components. The monthly view uses the recorded monthly lines and excludes performance pay. Annual
component amounts use twelve times each monthly line. The annual fixed total stays at the agreed
amount even when component rounding differs. Hiding salary conceals the chart, amounts and salary note.

The payslip wallet compares classified lines against the preceding available breakdown from the same employer.
Overtime lists explicitly named overtime or OT earnings. Loan balances open separately. Figures mask again
after 15 seconds. Search the document vault or select a folder to filter by kind. Tap the profile pass for
employment details or a Career entry to explore the recorded job history.

Missing or inaccessible records never fall
back to examples. Team members have read-only calendars. In Leave, choose a balance and tap a date for one day, or tap the other end of a range. You can
move between months. Single days offer half days where allowed. HRMS calculates the deduction on
Preview. Confirm separately to send. Sample mode counts calendar days and keeps simulated requests
in Applications until you leave sample mode. Attendance
requests use HRMS windows and full or half days. Home and Attendance read each half independently.
A continuous bar represents matching halves. Split bars read first half on the left and second on the right.
Select a date for the text labels, punches and exceptions. Generated payslips show saved classified earnings and
deductions. Leave and Documents open as full pages. Inbox opens Approvals with separate For review and My requests tabs.
The Home, Team, Inbox and More tabs stay visible on the main screens. Tap a tab or slide along the
dock and release to switch. Cancelling the drag leaves the page unchanged. Tap the current tab to
return to the top. The app remembers each main page's scroll offset during the session. Former
employees see only Home and More in the dock. Open a request to review its details,
submission history and approval steps. Select a listed role when required. That role applies only to the open
review. HRMS determines whether you can approve, reject or send back the request. Rejections and returns
need a reason. Hiring decisions use the recruitment workflow. Employee documents remain read-only and unlocked files open inside the app.

More → Find a service opens the directory, department, team leave, holidays, overtime, encashment,
loans, statutory deposits, equipment and sessions. Team and department entries depend on the overview.
Tap a colleague to expand their details or email them when a work address is available. Reporting structure shows the managers
above them and their direct reports (`employees.orgChart`, read only when asked); tap anyone in it to move there.
My profile → Records shows identity, UAN, PF, ESIC and bank account numbers masked. The eye shows the full number for 30 seconds.
My department filters by work location. Holidays shows the next holiday and filters by upcoming
or optional dates. In Equipment, swipe the device or select its tab to see its receipt. Tap the device to zoom.
For active assignments, reveal the serial for 12 seconds and check recorded condition and warranty.
Switching clears the reveal and confirmation.
Equipment receipts and ending another session require confirmation. Financial figures start masked.
Website links open the system browser without forwarding credentials. Set EXPO_PUBLIC_HRMS_WEB_URL
to the HTTPS website origin in release builds or when overriding the development API. Otherwise the
development website defaults to the same host on port 5180. Browser sign-in may be required.
More → Refresh records reloads the session. In Appearance, swipe between live scenes, tap a palette or slide along the colour strip to preview a scene.
Apply the scene or pull down on the gallery header to close it without changing the scene.
On Home, drag horizontally across the scenery to change the landscape. The scene nudges with
the finger, and the tint changes when the swipe completes. Appearance still opens from the palette
control. Reduced motion changes the tint on release without the nudge.
Tap the Attendance dial to visit the next day to review. Each pair of marks represents one day.
With no exceptions the dial returns to today or the end of a past cycle. The selected date shows full
or separate half-day statuses. On Leave, tap the pending count for Applications or a balance to plan.
The Inbox envelope switches between review and submitted requests. Longer queues have search, and the
overdue filter uses recorded step flags. Team initials open individual calendars from the current results.
Attendance → Calendar displays punches and day status under the month, with separate labels when the
two halves differ. Select Present, On leave or Weekly off to highlight matching dates. A half day
can match two filters, so a date count can differ from the day total.
Attendance → Week charts recorded minutes for the selected week within the attendance cycle. Review lists
missing punches, absences, half days, late arrivals, early departures and pending corrections. Open a day
to see its records and any available actions. Team calendars stay read-only.
Standalone iOS builds opt into higher frame rates on supported ProMotion devices. iOS selects the actual refresh rate.
**Try sample data** opens the same screens without a session. Use Attendance → 10 Dec → Regularise time to try 09:00–09:31 against the recorded 09:30
arrival. More → Employee sign-in returns to the server login, and More → Sign out ends the session.
No sample records are uploaded.

## Project structure

The backend is a **modular monolith**: one app, split into self-contained business modules.

```
HRMS_NEW/
├─ mobile/                      Expo + React Native self-service and role workspaces. Signed-in and sample mode share one interface, separate package and lockfile
├─ .easignore                   EAS upload exclusions: copies .gitignore, plus Git history and the mobile native folders
├─ .github/workflows/deploy.yml push to `release` -> checks -> deploy to the server (see "Deploying" below)
├─ Crextio-HR-Dashboard-DESIGN.md  Crextio visual tokens - read before creating or changing a webpage screen
├─ package.json                 npm workspaces + root scripts (runs both apps)
├─ API_TRACKER.md               every API: access, input, output, behaviour
├─ BACKLOG.md                   work deferred for later + open questions for HR
├─ docs/test-runs/              one log per manual end-to-end test run: steps, results, bugs, suggestions
├─ docs/hr-forms/               HR's joining form RML/HR/02/01 (Regular, Consultant & Intern, Overseas packs) - also the template the filled forms are printed on
├─ private/                     (git-ignored, never committed) real company data files kept for reference: salaries, employee lists, punches; local scripts that name a server (connect-server-db.ps1)
├─ backend/
│  ├─ package.json              also defines the import aliases (#core, #modules, #shared)
│  ├─ prisma.config.ts          Prisma CLI config (reads DATABASE_URL)
│  ├─ prisma/
│  │  ├─ schema/                ← every table, one file per domain (Prisma merges them)
│  │  │  ├─ _base.prisma        generator, datasource, naming conventions
│  │  │  ├─ access.prisma       UserAccount (login), Session, Role, RolePermission, UserAccountRole, AccessArea
│  │  │  ├─ audit.prisma        AuditLog (the change history - written only by core/audit, hash-chained)
│  │  │  ├─ jobs.prisma         JobRun (each run of a background job: when, OK / failed, what it did)
│  │  │  ├─ organization.prisma Company, WorkLocation, Plant, CostCenter, Department, Designation,
│  │  │  │                      Grade
│  │  │  ├─ salary.prisma       SalaryComponent, SalaryStructure(Line) (the salary setup), EmployeeSalary(Line) (the
│  │  │  │                      salary from a date on - the first is the offer's), EmployeeStagePay(Line) - 2026-12-19
│  │  │  ├─ employee.prisma     Employee, EmployeeOnboarding (the joining record), EmployeeAddress, EmployeeEmergencyContact, EmployeeDocument
│  │  │  ├─ employee-statutory.prisma  EmployeeIdentityDocument, EmployeeBankAccount, EmployeeStatutory (encrypted numbers)
│  │  │  ├─ employee-background.prisma EmployeeQualification, EmployeeCertification, EmployeePreviousEmployment,
│  │  │  │                      EmployeeFamilyMember, EmployeeNominee, EmployeeProfileChangeRequest (joining form §6-8, family, nominations & change requests)
│  │  │  ├─ employee-medical.prisma EmployeeMedicalInfo (the joining form's medical pages - health data, MEDICAL area)
│  │  │  ├─ onboarding.prisma   Candidate (offer -> joining day), CandidateSalaryLine, OfferLetter (sent letters + online
│  │  │  │                      answer), OfferNumberSequence, CandidateDocument, BackgroundCheck,
│  │  │                      CandidateSession (the candidate's sign-in to their joining-form page)
│  │  │  ├─ payroll.prisma     PayrollRun + a run's copy: PayrollRunEmployee, PayrollRunSalarySegment,
│  │  │  │                      PayrollRunSalaryLine, PayrollInput (the month's typed amounts) and PayrollRunDay (each
│  │  │  │                      day paid / unpaid, copied from the locked attendance)
│  │  │  └─ letters.prisma      LetterTemplate (the wording + letterhead of an offer letter, edited by HR), LetterheadImage
│  │  │                          (every uploaded header / footer / stamp - kept, reusable by several templates)
│  │  └─ migrations/            generated by `npm run db:migrate`
│  ├─ tests/                    integration tests (Vitest) + helpers/ that make test data; run with `npm run test`
│  └─ src/
│     ├─ server.ts              entry: starts the HTTP API
│     ├─ app.ts                 Express assembly: security headers, CORS, logging, oRPC
│     ├─ router.ts              root oRPC router - combines all module routers (exports AppRouter type)
│     ├─ core/                  infrastructure - knows nothing about HR, never imports modules
│     │  ├─ config/env.ts       validated environment variables
│     │  ├─ db/prisma.ts        database client + DbClient type + generated Prisma types
│     │  ├─ rpc/procedures.ts   procedure builders: publicProcedure, candidateProcedure, authedProcedure, accessProcedure(area, level)
│     │  ├─ rpc/handler.ts      serves the router at /api/rpc
│     │  ├─ rpc/errors.ts       turns validation / Prisma errors into clean API errors
│     │  ├─ crypto/encryption.ts encrypts Aadhaar / PAN / passport / bank numbers (key: DATA_ENCRYPTION_KEY)
│     │  ├─ clock/pretend-clock.ts development only: the pretend date (PRETEND_NOW), loaded first by `npm run dev` / the worker
│     │  ├─ currency/rates.ts   live exchange rates for display (INR beside a contract currency; never used to pay)
│     │  ├─ storage/            uploaded files on disk under STORAGE_DIR (later: cloud storage)
│     │  ├─ mail/               sending e-mail (SMTP); without SMTP_HOST, e-mails are saved to STORAGE_DIR/outbox/;
│     │  │                      retry.ts: queued/refused e-mails use the same delivery path; saved-to-outbox and sent counts are distinct
│     │  │                      types.ts: every kind of e-mail (each has a switch); switches.ts: a kind switched off or an address on the
│     │  │                      "never e-mail" list is not sent and not tried again (2026-12-22)
│     │  ├─ pdf/                letters as A4 PDFs from the editor's rich-text document, with validated letterhead images (pdfmake); writing onto an existing PDF form (pdf-lib)
│     │  ├─ excel/              writing .xlsx sheets (exports, templates with dropdowns) and reading one back (imports) - exceljs
│     │  ├─ audit/              the change history: records every create / change / delete automatically (Prisma hook), hash chain
│     │  ├─ jobs/scheduler.ts   the background worker's scheduler: every N minutes / daily / weekly, one run at a time (lock), job_runs
│     │  ├─ auth/               password hashing (scrypt), session token + cookie, access levels (View / Edit), limits on repeated password tries
│     │  └─ http/               request logger, 404 / fallback error handler
│     ├─ modules/               business features, one folder per domain
│     │  ├─ health/
│     │  ├─ currency/           live exchange rate for display (`currency.rate`)
│     │  ├─ accounts/           login / logout / change password, lockout, giving logins, who has which role
│     │  │                      sub-folders: roles/ (roles and their View / Edit per area), security/ (the security
│     │  │                      rules: lockout, sign-in length, password rules)
│     │  ├─ organization/       sub-folders: companies/ work-locations/ plants/ cost-centers/ departments/
│     │  │                      designations/ grades/ salary-components/ salary-structures/ (an offer's breakup from its CTC)
│     │  ├─ letter-templates/   the wording + letterhead images of letters, placeholders, writing a letter PDF (Annexure-I table)
│     │  ├─ change-history/     reading the change history (filters, names for ids, hidden values) and checking its chain
│     │  ├─ employee-letters/   letters issued to employees: appointment (on the joining day), confirmation, experience, relieving
│     │  ├─ joining-tasks/      the tasks other teams do for a new employee: task list, given to a person, My tasks, reminders
│     │  ├─ attendance/         sub-folders: shifts/ (shifts, default shifts, roster patterns) holidays/ holiday-lists/
│     │  │                      (named lists, plants' defaults, who follows which from when) holiday-categories/ punches/ (machine
│     │  │                      uploads, unmatched codes) days/ (each day worked out, month, board, muster, corrections)
│     │  │                      rosters/ shift-changes/ (employee -> manager -> HR) regularizations/ (regularization / on
│     │  │                      duty requests by time, through approval) regularization-policies/ (when a day may be asked for -
│     │  │                      one per shift); exemptions/ ("attendance not tracked": who counts
│     │  │                      present without punches, set on Schedules); reports/ (scoped detail/exceptions and raw-punch Excel); attendance.jobs.ts (04:00 IST settle + 2h refresh)
│     │  ├─ leave/              sub-folders: types/ (leave types and their rules) balances/ (the ledger: monthly credits,
│     │  │                      year-end lapse, HR's adjustments, the register) applications/ (apply, withdraw, cancel -
│     │  │                      through approval; its leave on the attendance days); leave.jobs.ts (credits)
│     │  ├─ candidates/         offer -> acceptance -> joining day (before someone is an employee)
│     │  │                      sub-folders: joining-form/ (encrypted draft) documents/ (uploads + verification)
│     │  │                      background-checks/ (BGV) joining/ (checklist + candidate -> employee)
│     │  │                      offer-letters/ (sending the letter, offer number, revisions, the candidate's public
│     │  │                      page: accept / decline online with a one-time code) portal/ (the candidate's own
│     │  │                      joining-form page: sign-in with link + code, fill, upload, sign online)
│     │  │                      printed-forms/ (HR's paper forms printed filled in from the joining form)
│     │  ├─ payroll/            regular monthly company drafts; people/ (who is in a run + salary copy), inputs/ (the
│     │  │                      month's amounts), days/ (paid and unpaid days from the locked attendance),
│     │  │                      calculation/ ("Work out pay"), deductions/ (PF, ESIC, PT, LWF, TDS rules),
│     │  │                      statutory/ (dated rates and slabs, the claim heads of income tax, run
│     │  │                      settings), tax-openings/ (opening tax figures), tax-declarations/ (the regime of
│     │  │                      a tax year, what employees declare, the tax sheet), checks/ (warnings to acknowledge before sending for approval),
│     │  │                      register/ (the salary register, Excel), payslips/ (release, make, download;
│     │  │                      one's own) + payroll.jobs.ts (makes the released payslips, reminds of deposits),
│     │  │                      payments/ (batches, holds, what is owed), deposits/ (PF, ESIC, PT and LWF
│     │  │                      due, returns and challans, people left out), arrears/ (differences of earlier
│     │  │                      approved months, worked out with the pay), settlements/ (a leaver's final
│     │  │                      settlement - a run of its own), outside/ (people whose payroll is done outside HRMS),
│     │  │                      held/ (salaries HR held back, paid later in a run of their own)
│     │  ├─ loans/              loan types (HR's lending settings), loans and advances, their ledger; payroll pays them
│     │  │                      out and takes the instalments
│     │  ├─ separations/        separation approval, ordered clearance, HR closure, private interviews and LWD job
│     │  ├─ assets/             scoped physical inventory, custody, returns/repairs and verified product photos
│     │  ├─ daily-movement-reports/ group-wide email schedule and HR Head role settings; delivery follows later
│     │  ├─ mail-settings/      E-mail settings: a switch per kind of e-mail (approval notices per request type) and the
│     │  │                      addresses that never get e-mail (2026-12-22)
│     │  ├─ announcements/      notices for a group of employees (company / plant / department rows), their files;
│     │  │                      shown in self-service, posted in the role portal (2026-12-16)
│     │  └─ employees/          directory (+ Excel export), profile, "Add employee" / "Edit details", reporting manager,
│     │     │                           creating the employee on the joining day, codes from the company's series
│     │     ├─ movements/               recorded joining/leaving events, scoped summaries and Excel (no exit workflow)
│     │     ├─ documents/               sub-folder: the employee's documents (moved in on the joining day)
│     │     ├─ imports/                 sub-folder: Excel import of employees incl. encrypted ID/PF/ESIC/bank columns (template, check, save)
│     │     ├─ profile-requests/        sub-folder: self-service family & nominee / Form F change requests with encrypted snapshots & approval diff
│     │     ├─ employees.router.ts      layer 1: routes + controller (thin)
│     │     ├─ employees.service.ts     layer 2: business rules
│     │     ├─ employees.repository.ts  layer 3: database queries
│     │     ├─ employees.schema.ts      zod input schemas
│     │     └─ index.ts                 public API - the only file other modules may import
│     ├─ shared/                pure helpers, no DB: schemas/ (id, name, email, mobile...), utils/ (dates, time zones, json, file type,
│     │                         identity: Aadhaar check digit, a person's PAN, mobile numbers)
│     └─ generated/prisma/      generated Prisma client (git-ignored, never edit)
└─ frontend/
   └─ src/
      ├─ main.tsx          providers (TanStack Query, Router)
      ├─ app/              page router + query client
      ├─ lib/orpc.ts       typed API client (`orpc` for queries, `client` for direct calls); lib/form-values.ts field-list forms; lib/choices.ts shared dropdown lists; lib/places.ts the place library (states, cities, Indian PIN codes); lib/paid-outside.ts the words of "Paid outside HRMS"; lib/pretend-clock.ts the pretend date in development
      ├─ components/ui/    shadcn components (add with `npx shadcn@latest add <name>`)
      ├─ components/layout/ app shell (pill navigation, logged-in user, logout)
      ├─ components/skeletons/ loading placeholders that look like the real page with the data missing: <feature>/ (one per
                           page area, e.g. attendance/, employees/) and common/ (UI several modules share: the header, Today card, change history...)
      ├─ components/       app components used by several pages: RouteGuards (RequireLogin / RequireAccess), Pill, FormError,
                           SearchableSelect (type-to-filter dropdown), FormDrawer (where every add / edit form opens), FormDialog (a small form in a centred dialog; both ask before
                           discarding unsaved input), InfoTip (an explanation behind an (i) icon - hover or tap; 2026-12-11),
                           FormFields (field-list form sections), JoiningFormSections (the joining form - HR + candidate)
      ├─ hooks/            useCurrentUser (accounts.me), useAccess (can(area, level) - what to show), useSettled (a value once typing stops), useStructureBreakup (an offer / salary revision breakup from the CTC by a salary structure), useRegularizationWindows (when one's own days may be regularized)
      └─ pages/<feature>/  one folder per feature (auth/ login + change password, privacy/ the public privacy notice, home/, onboarding/ list + one page per candidate, employees/
                           directory + profile, organization/ masters, access/ roles + logins, letter-templates/
                           list + one page per template with the Word-like letter editor, joining-tasks/ My tasks + the task list,
                           attendance/ My attendance, Team attendance (board + muster), Attendance setup and Attendance reports,
                           leave/ My leave (balances, applying, history) + Team leave (who is away, the register, leave types),
                           separations/ phased exit register, policies, private feedback and retained own access; assets/ inventory and own receipts,
                           offer-response/ the candidate's public offer page + their joining form after accepting, not-found/)
```

## Two portals, home and attendance reports (2026-11-24, portals 2026-11-25)

Everyone signs in to **Employee self-service** (`/ess/...`): one's own attendance, leave, pay & career, profile and
requests, plus one's team and HOD department (team attendance and leave, the steps named to them on Approvals). Picking a
role in the account menu opens the **role portal** (`/manage/...`): the role's pages, its approval steps and the requests
raised for others; its employee lists show the role's records plus one's own team. Payroll runs require explicit
whole-company Payroll access and have no team/HOD fallback. One's own actions (leave, comp-off,
regularizations, shift changes, own documents) are refused there. Each browser tab keeps its own choice; a page of the
other portal shows a switch screen and comes back to it, and the old addresses redirect.

**Find a page or task** opens from the header magnifier or Ctrl+K / ⌘K outside text fields and dialogs.
Type a task, use the arrow keys and press Enter, or select a result. Escape closes search.
Results follow the current workspace menu and permissions. Search runs locally over navigation labels and keywords.
It never looks up people or sends a request on the user's behalf. In self-service, “salary slip” finds Payslips and
“Apply for leave” opens the usual form. In the role portal, “cost center” opens the Cost centres tab when permitted.

**Approvals** keeps Waiting for me, Hiring approvals, Decided by me and My requests visible on desktop.
Authorized users have a dedicated **Master Override** tab on desktop and phone. It shows pending and held requests
across the group, regardless of submitter. For candidates who need a submission or correction, use the
Candidates needing attention link when you have Onboarding access.
More views lists the remaining permitted queues. On smaller screens one queue picker lists them all.
Filter by request type or search the loaded requests by name, code, request number or summary.
Overdue narrows Waiting for me to late steps. Clear filters returns to the whole queue. Choosing a different
queue starts a fresh view. Existing links with a queue and request type still open that selection.
Standard queue exports follow the request type across the queue, independent of local search and urgency.
Team requests has its own report filters and export.

The self-service home (`/ess`, redesigned 2026-11-27 after Crextio's composition - `crextio-ref/NOTES.md`) opens with the
greeting, the attendance month as a segmented strip and big headline numbers (a team: its size, punched in today, decisions
waiting; otherwise: leave days left, days to fix, days present). Below: "Today" as a ring (the shift so far by the clock,
the first punch in the middle, last out / worked / late below it, or the IST clock without a shift), "My week" as selectable bars of hours worked, "Needs your
attention" (the days of the last 30 still to fix: a missed punch while its regularization window is open, opening its
regularization at `/ess/attendance?regularize=<date>`; an absence also after it, opening leave - 2026-12-11),
leave, coming holidays, recent requests and details - for a manager also the decisions named to them, People today (in /
total, refreshing every 2 minutes) and who is away this week. Since 13 December 2026 the self-service home pairs the weekly chart with an interactive attendance calendar.
Select a weekday or calendar date to see its status and available punches. Today resets the selection. The calendar uses
the existing attendance cycle. The portrait appears over the selected landscape. Reduced motion
disables its entrance animation. Cards fit their content, with decisions first and corrections prioritised on phones.
Quiet items such as an empty requests list use a short check below the grid.

In self-service, My attendance links the daily hours chart to the selected calendar day. Daily bars show hours relative
to the longest day in the cycle. The cycle's figures share one compact line above the calendar with Today, Daily hours and
Review (16 December 2026). Today's status sits in the cycle card's top row beside the two requests from 1024 px; from
1280 px, where the top menu names the page, there is no title row. In the month calendars a day drawn half and half shows each half's
mark in its own half, and lateness sits at the end of the date's row; My attendance colours every status at the same
strength and writes it as its code (P, A, WO, MP), with the times centred below. Daily hours opens the chart, inside the calendar column, when the cycle has recorded hours. The Review control steps through
absences and missed punches, including half days. The selected date shows its existing correction options and deadlines. My leave shows available days alongside pending and taken days. The gold arc represents
available days as a share of those three figures. Unpaid leave has no arc. Holidays highlights the next date on the
employee’s own list and filters by upcoming or optional dates. Payslips can be filtered by year and month. Pay & career opens with pay hidden.
Show pay reveals annual compensation, the breakup, salary history, planned pay and salary change details.
Salary history lists effective dates, reasons, annual fixed CTC and changes. Open a row for the monthly breakdown and approval details.
Leaving Overview or hiding the browser tab resets disclosure. This controls presentation only.
Income tax distinguishes a missing sheet from zero, with recorded TDS and estimates selectable by month.
People includes a work email copy button and a team chart. A focused chart shows the employee's own branch
or their manager and peers when they have no reports. The full chart remains available.
Approval queue counts describe the loaded lists before local filtering.

My profile (`/ess/me`) shares the home photo picker and shows a riverfront illustration. Employees can copy their
code, open their reporting line and search profile sections by topic. The job overview shows populated placement
fields first. All fields expands the list. Salary, IDs and bank, PF and ESIC, and medical details require a reveal
on the employee screen. This display preference does not change access. Documents can be filtered by review status
across versions. Motion respects the device's reduced-motion setting.

**Manager attendance (2026-12-14):** Full team includes direct and indirect reports through the existing reporting tree.
ESS Home opens on My day, with profile, today, week and leave together even when tasks are pending.
My team (Department for HODs without reports) opens the separate briefing. Pending approvals remain accessible from My day.
The My team briefing, Team attendance day board and month muster default to Full team. Choose Direct reports to narrow the list.
The Direct reports today card opens that narrower view. The seven-day leave outlook still covers direct reports or the
selected HOD department. These views do not grant correction or approval rights.

The role home (`/manage`) shows the role's decisions, open joining tasks and accepted offers (Onboarding), and the
role's numbers, each only with the access its reader needs (2026-11-27): the attendance month to close (Attendance setup
Edit for every company), payroll runs (Payroll View, no amounts), joiners & leavers (Employees View) and who is away
(Leave View); then People today in its access, the requests raised for others and the role's pages. Where Workforce is available, Super Admin and Access readers start there; other roles start on My work. Choose a month to inspect six months of
recorded joins and departures by current placement. The last month runs through today. Search companies or
departments and sort by people, joins, exits or notice. Select a company in the distribution strip or table to inspect its movement, composition and departments
on Home. Select a consolidated department for its plant assignments, or use By plant for all assignments.
The right column shows pending decisions or length of service. Daily work covers the full active role. Attendance, hiring and payroll open their own filtered lists within the reader's access. Attendance uses
employment dates, so its roster can differ from current headcount. Coming up links to the next 30 days in the separate employee movement register. Other roles
keep the operational header. The Brief tab links the largest contributor to new joins to its departments or plants.
Tasks and deadlines groups upcoming changes by recorded date, shows payroll status without amounts, and opens
attendance on a selected past day. Pin up to two pages per role in this browser for quick access in Daily work.

Admin Head can review canteen usage and guest house charges (not live occupancy). Attendance HR can open filtered
exceptions, approvals and month muster. Access Admin can search logins or review account states. Master control
readers see worker, storage, email queue and job status. Links and imports follow the active role’s permissions.


Employment mix follows the same company and placement selection as the overview. Select an employment type
to rank companies or department and plant rows by people or by their share of each unit. Where directory access
allows, open the filtered employees from a row. The full Workforce breakdown remains available below.
**Group organisation chart (2026-12-04):** People → Org chart opens the whole current group, following saved primary
reporting managers across company boundaries. Every card shows its legal-company code. Any designation can report to
any other; there is no assumed CEO → business head → manager sequence. The chart is drawn top-down (2026-12-10): a
manager above their team, joined by lines, team members without a team of their own in two columns (blocks of ten for a
big team), with independent reporting lines side by side on desktop and stacked in an indented tree on phones. The first view shows up to
five reports per open team. Show more reveals the next batch. On desktop, drag or use a two-finger scroll to move
the chart, and use the mouse wheel or a touchpad pinch to zoom at the pointer. Fit width shows the visible reporting
lines. Below 55% the chart uses compact avatars, and below 40% it uses markers to keep the connections legible.
Search opens a person's path at 100% zoom. Expand teams or highlight a company (other
companies fade, never disappear) while preserving cross-company managers. Functional managers are not drawn. Missing managers
and reporting loops are labelled for HR review; no relationships are changed by viewing the chart. Basic directory
visibility remains available to logged-in employees; full profiles retain separate access checks.

**Organisation (revised 2026-11-30):** Payroll Admin and HR Head use their active role's existing permissions,
not a role-name check. Whole-company Payroll View or Employee directory & job View gives company cards at `/manage`
and Workforce (`/manage/organisation-dashboard`); opening a company shows departments. Partial directory scope stays
at department level; partial Payroll scope cannot be stitched into a company. "All covered departments" includes both
whole- and partial-company coverage, so narrower authorized departments are not hidden by another whole company.
"Departments I head" uses the current HOD relationship only - the employees whose HOD they are now, including those of
other departments given them as chosen HOD (2026-12-23) - and excludes the HOD, even with a broader active role.
HODs also have `/ess/organisation-dashboard` and My department; their board/export stays appointment-only there.

**Who an employee's HOD is (2026-12-23).** Each plant-department still has one HOD at a time (Organization › Department
heads). An employee's HOD is the head of their own department - unless HR gave them a **chosen HOD**: a person, picked
by name among the people who head a department now (profile › Job › Change HOD, or tick employees in the Employees
list), for someone who works for another department's head (an IT engineer serving the Production head). The chosen HOD
approves their requests and sees them in My department; the own department's HOD does not. It needs Employee · Directory
& job Edit. The choice stops counting when that person heads nothing any more (the employee is back with their
department's HOD and shows in the gap list) and is cleared when the employee is moved. The HOD named for a hire becomes
the new employee's chosen HOD at joining. The rules are in `CLAUDE.md`, "A chosen HOD per employee".

Classifications are employment, workforce, joining type, Sales / Non-sales, tenure, grade and designation; gender and age band require both Directory View
and Personal details View for every counted person in the row. The dashboard has an overview or full table and matching
Excel export. Count links open Employee records/movement reports only when Directory View covers the complete slice;
Payroll counts do not imply profile access. Department rows may be grouped by plant. Counts are current placement,
active/on-notice people and recorded joiners/leavers this month, not historical attrition or salary figures.
Master's Organisation tab follows these same active-role/relationship rules; the technical master capability alone
returns no workforce data. Local demo role names do not provision production Payroll Admin/HR Head assignments:
configure the needed area and company/plant/department coverage in Roles & access for the actual holders. The user
will configure these assignments on the server (confirmed 2026-11-30); no Master role or fixed business role name is required.

**Sales / Non-sales (2026-11-30):** HR must choose at Complete joining / Add employee and for new Excel import rows.
Older records remain **Not classified** until reviewed; there is no department-name inference or default to Non-sales.
Edit details or an existing-row import corrects the group within Employee Edit scope. The workforce dashboard,
Employee records filter (including saved views), and matching exports support Sales / Non-sales / Not classified.
Review notes for employee/candidate/job-change/leave-balance/history/directory exports use readable filters rather than request JSON.
The RPC handler discards a preparing export’s response body if its browser connection already closed, avoiding a
closed multipart producer crash while retaining completed actions.
Payroll captures the choice when populating/refreshing a draft; the salary register's Register group filter uses that
saved value and matching totals, with ordinary whole-company Payroll + Salary access. Changing today's employee group
never changes a finalised run. A new nullable-field migration is required on other environments; old runs keep null.

Motion on the homes
only tells something (a changed number glows once, bars grow to their value, the "now" marker slides) and stops under
reduced motion. The cream/charcoal/gold tiles follow Crextio's composition. Self-service groups personal time in a responsive grid; the role portal uses content-height tiles, with its compact attendance cycle and operational work before the
detailed composition. The full Workforce page shows five figure tiles. Both views include a Composition card with one classification at a time (chips; the home offers the
first three), which also draws the bar on every company / department row. Company cards show uploaded logos or company codes, workforce shares and monthly movement.
  The home preview shows six companies with search, sorting and expansion across the full scoped list; the Table view shows all of them. The
Workforce page's filters are one card of segmented switches and its list is searchable and sortable.

**Reading employee counts (2026-12-13)**

- Employees shows the directory totals within your access before filters. **Working now** adds **Active** and **On notice**. The directory match count reflects the selected filters.
- Home and Workforce include people on notice in **Working now**. MIS uses working assignments and Legal uses the current legal employer. Both follow the selected scope.
- Payroll shows one pay month at a time. Its headline adds the people saved in that month's regular runs. The month's net pay covers all its runs and shows only with salary access to every company in it. Settlements, bonus, supplementary and held-salaries runs appear separately under **Other runs**.
- Plant headcount & salary uses employee and salary access for **Current workforce**. Missing salary records still count towards headcount. **Monthly payroll** counts people in calculated regular and held-salaries runs, including held pay, within whole-company payroll and salary access. Someone held out of the monthly run and paid in a run of their own counts once.

Business priorities come from main. Both reuse existing typed APIs, without schema changes, role-name
checks or invented payroll/KPI values. Switching reloads once at the new portal.

`/attendance-reports` shows attendance detail and exceptions over explicit calendar work dates. People scope, dates,
search, company/plant/department/status and exception filters persist in the URL. Summaries cover every matching page;
Excel exports all matching stored rows (maximum 20,000, refusing larger files). Whole-company/group viewing and exports
follow Attendance View data access. Raw-punch drill-down/export reuses night-shift ownership and shows only retained
source metadata. Missing days are not inferred as absence; current placement/team membership is used.

Comp-off claims (2026-12-04): My attendance keeps **Claim comp-off** available for eligible weekly-off/holiday work within the existing 30-day window, including locked attendance months. Approval credits leave without changing the locked attendance day. Attendance corrections and shift changes for locked days stay blocked.

Raw punch import (2026-12-03): Attendance setup → Punches previews Excel/CSV before commit and offers a complete
row-by-row review export. The primary review calculates daily first In/last Out from labelled punches, shows
worked-time preview and overnight exits, and filters to days needing review. Recognition Logs headers work directly. One punch is employee code + time + machine (2026-12-15): two machines' reads at one
time are both saved, exact duplicates are skipped, the same machine at one time with another In/Out is blocked (a blank row beside an In/Out there is skipped and the In/Out kept); blank In/Out labels are retained as Unknown. As decided on 2026-12-05, Unknown taps are ignored for pairing, worked time and labelled shift hand-over while remaining visible in raw evidence and counts. Since 2026-12-15 a day takes its first In and the last Out after it, whatever taps lie between or around them. With no In, or no Out after it, the existing missed-punch rule applies;
old timestamp-only calculations and locked attendance remain unchanged. Before first payroll, verify a real device export: valid In/Out labels, employee-code matches, the configured time zone, overnight ownership and expected worked minutes. Blank labels remain Unknown even when two timestamps exist; Unknown-only working days remain missed punches, and imported rows alone do not prove payable attendance. Resolve review days before locking and calculating pay. A failed post-import calculation can be
retried from the result or Earlier uploads without importing again. Imports use legal-placement Attendance setup
Edit, not Company text in the file. Unknown employee codes must be corrected before import; no timezone is guessed.
Scoped operators see only their own upload history; legacy unplaced-code queues/linking need group-wide authority.

## Employee submissions (documents 2026-11-25; family & nominees 2026-12-01)

In **My profile → IDs & bank**, an eye reveals one encrypted identity or account number for 30 seconds. The employee can reveal their own numbers; other viewers need Directory and IDs & bank View over legal placement. Ordinary profile responses stay masked. The server logs reveal metadata, not the number.

Employees can add a PDF/JPG/PNG up to 5 MB in **My profile → Documents**, and submit family details or nominees & Form F change requests in **My profile → Family & nominees** (`employees.profileRequests.*`, one open request per section, withdrawn/rejected history kept). Documents remain pending until another scoped HR reviewer verifies or rejects them; verified copies stay current while a replacement waits. Family/nominee change requests keep encrypted before/proposed snapshots (`beforeHash` stale guard + Aadhaar masked to last 4 digits in diffs) and route through shared Approvals (`FAMILY_NOMINEE_CHANGE` chain) where HR reviews the field-by-field before/after diff in `ApprovalDrawer`; canonical `EmployeeFamilyMember`, `EmployeeNominee` and Form F declarations only update atomically upon approval. Scheduled report emails, additional imports and biometric stages remain in BACKLOG item 32.

## Recorded joiners and leavers (2026-11-25)

**People → Joiners & leavers** (`/employees?view=movements`) and **People → Probation** (`/employees?view=probation`) require Employee directory & job View. Inclusive dates,
joining/leaving type, name/code and company/plant/department filters stay in the URL. Company-wide and group-wide views
follow the active role's permitted range; totals and full Excel exports share those filters and scope. One employee
may have both events. Viewing/exporting above 20,000 matching events is refused rather than truncated.

This uses recorded employee dates and current placement/status, including imported/directly added employees. Future
dates are marked. Leaving dates do not confirm approved exits, clearance or settlement; missing rehire/exit history is
not reconstructed. No salary, identity, bank or medical data is selected. The register itself requires no schema change;
the separate daily email configuration below uses the approved setting model. Scheduled delivery remains deferred.

Daily movement email settings (2026-11-25): only the **active Super Admin** sees **Email settings** in People → Joiners
& leavers. Choose the HR Head role (must have Employee directory & job View); defaults are 09:00 IST, previous-day
coverage and summaries even on no-movement days. Settings are global, audited and reject stale edits. Configuration
is saved with delivery disabled: scheduled email, extra recipients and safe delivery/retries remain the next stage.
The approved migration adds only DailyMovementReportSetting; apply pending migrations to the app database before use.

## Getting started

Prerequisites: Node.js 22.12+ and PostgreSQL 15 or newer running locally. The per-machine punch index uses NULLS NOT DISTINCT. Use a supported server for TEST_DATABASE_URL too.

```bash
# 1. Install everything (both apps) from the root
npm install

# 2. Create backend/.env from the example, set your DB password and generate DATA_ENCRYPTION_KEY
#    (command is in the file). Back the key up - without it encrypted Aadhaar/PAN/bank numbers are unreadable.
#    Uploaded documents go to backend/storage/ (STORAGE_DIR) - back that folder up with the database.
#    E-mail: set SMTP_* and MAIL_FROM to send offer e-mails; without SMTP_HOST they are saved as .eml files in
#    backend/storage/outbox/. APP_URL is the web address candidates open their offer link on.
cp backend/.env.example backend/.env

# 3. Create the database (once)
psql -U postgres -c "CREATE DATABASE hrms_new;"

# 4. Apply migrations (once there are models)
npm run db:migrate

# 5. Start backend + frontend together
npm run dev
```

- Tests: set `TEST_DATABASE_URL` in `backend/.env` (a database whose name ends in `_test`, see `.env.example`), then
  `npm run test`. The tests migrate it themselves and add their own uniquely named data - nothing is deleted.

- Frontend: http://localhost:5180 - log in with an employee code; on an empty database create the first super admin with `npm run create-admin` (every login signs in to Employee self-service; the Super Admin role is picked in the account menu - 2026-11-25), later logins with `npm run set-password` or the Roles & access page.
  For testing, list accounts in `frontend/.env.development.local` (`VITE_TEST_ACCOUNTS`, see `frontend/.env.example`; never
  committed): the login page then shows them for one-click sign-in, and with `VITE_TEST_PASSWORD` + `VITE_TEST_EMPLOYEES`
  a searchable employee picker that signs in as anyone with the shared password - `npm run set:test-passwords -w backend`
  sets that password and writes all three (development only, never in a production build).
- API: http://localhost:5200/api/rpc (health check: `POST /api/rpc/health/check`)

In development the frontend calls `/api/...` and Vite forwards it to the backend, so there are no CORS issues.

### Kent attendance feed

Use the signed greytHR-format endpoint for Kent (2026-12-15). POST to `/api/v2/attendance/asca/swipes` through the
public API proxy. The backend also accepts `/v2/attendance/asca/swipes`. Sign the exact UTF-8 swipe text before
form encoding. Kent selects the source accounts. The form ID identifies the signing credential and the swipe
rows carry no Kent account ID. Confirm the account and plant list with Kent before enabling delivery.

#### Optional JSON webhook

The Rashmi-managed connector runs inside the HRMS backend. Kent Cloud sends a JSON array by HTTPS POST to
`/api/v2/attendance/kent/webhook` with the dedicated secret in the `Authorization: Bearer <secret>` header. Forward this
path to the backend if HTTPS terminates at a reverse proxy. The connector converts selected taps to the same
swipe rows as the signed API below. The greytHR-managed Lambda can keep serving greytHR during the parallel run.

1. Ask Kent to confirm it can send the bearer header and provide three samples from one device: In, Out, and no
   selection. Ask which `accountId` to expect, whether `time` is ISO with an offset or Unix seconds/milliseconds,
   and how failed webhook deliveries can be retried or replayed.
2. Set `KENT_WEBHOOK_SECRET` on HRMS. Authenticated requests receive HTTP 503 until `KENT_WEBHOOK_PROFILE` is configured.
   Generate an independent token with
   `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` and transfer it to Kent
   through an approved secret-sharing channel. Send Kent the full deployed HTTPS URL separately from the token.
3. Set the profile from the confirmed samples. For example only,
   `{"accountId":"42","timestampFormat":"iso","directionField":"punchSelection","inValue":"Entry","outValue":"Exit"}`.
   Keep numeric direction values numeric. Use `noSelectionValue` for a confirmed nonblank sentinel and
   `missingDirectionIsUnselected: true` only if Kent confirms that omission means no selection. Blank and null
   direction values are ignored. An unfamiliar value is refused for review. Use `iso`, `unix-seconds` or `unix-ms`
   for the confirmed time format.
4. Verify the three real events in a pilot before rolling out. HTTP 200 returns the added, duplicate and ignored
   counts. Retry a network error or 5xx with the same batch. A 4xx requires review and replay after correction.

#### Signed swipe setup

Use the `POST /api/v2/attendance/asca/swipes` endpoint.
It accepts the URL-encoded `id`, `swipes` and `sign` fields and SHA1withRSA signing. The sender keeps the HRMS
private key. Set `KENT_SWIPE_API_ID` and `KENT_SWIPE_PUBLIC_KEY_BASE64` on HRMS and export its public key as
DER SPKI encoded in base64, for example with
`openssl pkey -in hrms-kent-private.pem -pubout -outform DER | openssl base64 -A`.

Send `1` only when the employee selects In and `0` only when they select Out. Leave direction blank for unselected
taps. HR can also upload reviewed Excel/CSV exports.

## Scripts (run from the root)

| Command | What it does |
|---|---|
| `npm run dev` | Starts backend (auto-restart), the background worker and frontend (hot reload) |
| `npm run worker -w backend` | Only the background worker (scheduled jobs: reminders, clean-ups) - in production `npm run start:worker -w backend`, a process of its own next to the API |
| `npm run build` | Production build of both apps |
| `npm run typecheck` | Type-checks both apps |
| `npm run db:migrate -- --name <change>` | Creates + applies a migration after changing the schema, then regenerates the client |
| `npm run db:generate` | Regenerates the Prisma client |
| `npm run db:studio` | Opens Prisma Studio to browse / add data |
| `npm run db:reset` | Drops and recreates the dev database (deletes all data!) |
| `npm run import:old-hrms -- <old backend/.env> [--dry-run]` | Imports companies + employees from the old HRMS (read-only on the old DB; safe to re-run) |
| `npm run places:build -w backend` | Makes the place lists of the address forms again (`frontend/public/places/`: every country's states / provinces and cities, India's PIN codes) from GeoNames (https://www.geonames.org, CC BY 4.0). Needs the internet; run it when new districts or PIN codes are missing, check the diff and commit it |
| `npm run check:api-tracker` | Fails if `API_TRACKER.md` does not match the real APIs |
| `npm run check:data-access` | Fails if a repository reads people's records in bulk without data access (a `DataScope`) or a written `// data access:` reason (CLAUDE.md section 8) |
| `npm run test` | Runs the automated tests (Vitest) against the test database (`TEST_DATABASE_URL`) |
| `npm run set-password -- <employeeCode> [--role "<role name>"] [--password <p>]` | Gives an employee a login or resets the password (printed once; random if not given; temporary - must be changed at the next sign-in); `--role` adds a role, e.g. `"Super Admin"` for the first super admin (a role given this way covers every company at Edit - narrow its data access on Roles & access). After that, logins are given on the Roles & access page |
| `npm run create-admin -- --company <code> --plant <plant code> --department "<name>" --name "<first [last]>" [--code <c>] [--password <p>]` | Creates the first super admin of an empty database: an employee at that company / plant / department (the next code of the company's series unless `--code`) and its login with the "Super Admin" role (password printed once; random if not given; temporary). Run `import:vbms` first so the place exists |
| `npm run create-super-admin -w backend [-- --password <p>]` | The first sign-in on any database, even one built with `prisma db push` (the server, 2026-12-10 - it has none of the migrations' data): adds the built-in "Super Admin" role if missing, the Demo Company / Head Office / Human Resources place if missing, and an employee "Super Admin" (`super-admin@demo.example`) with a login holding that role. Password `Test@123456` unless `--password`; temporary - changed at the first sign-in. Safe to run again (gives that login the password again). Prints the employee code to sign in with |
| `npm run create-role-employees` | On a new database: one employee and a temporary login for every role (Super Admin, HR, Admin), at Demo Company / Head Office / Human Resources, which it adds if missing. Safe to run again - an existing login is left as it is. The password is printed once and must be changed at the first sign-in |
| `npm run rename-stored-files` | Gives files stored before the readable names (2026-11-13) their readable name (`<area>/<owner>/<what>/<date>_<random>.<ext>`) and updates their keys (safe to run again) |
| `npm run backfill-job-records -w backend` | Gives employees added before the job timeline (2026-11-19) their first entry - their details now, from the date of joining (safe to run again; once per database that has employees) |
| `npm run import:vbms -- <path to vbms backend/.env> [--dry-run]` | Imports companies, plants and departments from the VBMS database (safe to run again) |
| `npm run import:employee-master -w backend -- "../private/Employee Master Report.xlsx" [--top <code>] [--dry-run]` | **Test data only - never on the live database.** Imports every employee of HR's Employee Master Excel and makes up what it lacks (gender, birth date, plant from the cost centre, employment type, reporting manager = someone more senior in the same company); adds missing departments, designations and grades; every login gets the password `test@12345`, not to be changed at sign-in. `--top <code>`: each company's most senior people report to that employee, so the org chart is one tree. Safe to run again. Department names match the shared master ignoring case, spaces and hyphens. |
| `npm run keep:test-employees -w backend [-- --database <name> --delete] [--keep <n>]` | **Test data only - never on the live database.** Cuts a development database down to a small set of test employees (default 100) in one reporting tree: everyone somebody signs in as or has records for stays, with the managers above them, then a mix of contract staff, consultants, trainees, overseas staff and white / blue collar; everyone else is deleted with their login, attendance and job timeline. Then gives everyone without a salary one by the rule an offer follows (the matching salary structure works out the breakup from a made-up CTC, from the day of joining). Without `--delete` it is a rehearsal that rolls everything back; `--delete` needs `--database` naming the database the environment points at. Take a backup first (`pg_dump`). Prints codes and counts only. |
| `npm run fill:test-payroll -w backend [-- --database <name> --fill] [--month <yyyy-mm> --attendance --pay]` | **Test data only - never on the live database.** Makes a development database ready for a practice pay month, with MADE-UP values only, through the same APIs the pages call (the work location alone is written directly, on the employee and the job timeline rows that have none), and only where something is empty: `--fill` marks the statutory salary components ("PF wages" on Basic, each statutory amount's component), enters made-up rates, slabs and limits (each marked "MADE UP for testing"), and gives the people of the India-payroll companies a work location, PF / ESIC answers, a PAN and a salary bank account (plainly made-up numbers); `--attendance` imports made-up punches for that attendance month and LOCKS it; `--pay` makes each company's draft run of the month and works the pay out. Without `--database` it only says what it would do. Take a backup first. Prints codes and counts only. |
| `npm run set:test-passwords -w backend [-- --database <name> --password <password>]` | **Test data only - never on the live database.** Gives every enabled login of an active or on-notice employee the same password (not temporary, unlocked; everyone's sessions end) and writes the list into `frontend/.env.development.local` (`VITE_TEST_PASSWORD`, `VITE_TEST_EMPLOYEES`, `VITE_TEST_ACCOUNTS` = the Super Admin role holders), so the login page's employee picker can sign in as anyone. Without `--database` it only lists how many logins it would change. Restart the frontend dev server afterwards. Prints codes and counts only. |
| `npm run pretend:date -w backend [-- 2026-11-26 [22:00] | off]` | **Development only.** Sets the pretend date: the API, the worker and the browser treat that moment (India time) as "now" and the clock runs on from it - to try a month day by day. Without a time it keeps the current time of day; `off` goes back to the real clock; no argument shows what is set. Writes `PRETEND_NOW` / `PRETEND_SET_AT` to `backend/.env` and the same to `frontend/.env.local` (both git-ignored); `npm run dev` restarts the API and worker by itself - reload the page. A badge in the corner shows the pretend date. Saved timestamps (`createdAt`, `updatedAt`) follow it too. Never set in production (the API refuses to start). |

## Deploying (2026-12-10)

`.github/workflows/deploy.yml` is the only CI / deploy file. Work happens on `hrms-new`; **moving the `release`
branch up to it deploys it** to the cPanel server, replacing the old HRMS in the same app folder. `release` moves by
**fast-forward only** - never a merge commit, never a force push (CLAUDE.md section 2):

```bash
git push origin hrms-new:release      # refused unless it is a fast-forward
```

1. **Checks** on GitHub: typecheck, frontend lint, build, `check:api-tracker`, `check:data-access`. Any failure stops
   here - nothing reaches the server. **The tests are not run there** (the user, 2026-12-10 - they take ~4.5 minutes):
   run `npm run test` locally before moving `release`.
2. **Deploy** over SSH into `CPANEL_APP_DIR`: refuses while the payroll freeze file exists (`/var/hrms/DEPLOY_FREEZE`,
   or `HRMS_FREEZE_FILE`), without Node 22.12+, pm2 or rsync, or without a new-HRMS `backend/.env`
   (`NODE_ENV=production` and `DATA_ENCRYPTION_KEY`); then checks out the tested commit (every file or folder not in it - e.g. the old system's leftovers - is archived
   to `~/hrms-deploy-leftovers/` and removed; files the `.gitignore` ignores, such as `backend/.env`, stay), `npm ci`, `npm run build`,
   `prisma db push` (below - stops the deploy on any change that would lose data), copies `frontend/dist` to `~/public_html` (`HRMS_PUBLIC_HTML`) -
   `assets/` first and never mirrored: a page file is removed only once no deploy has copied it for 7 days, so a tab
   opened before the deploy can still open its pages; the hand-kept `.htaccess` gives a missing asset a real 404 and
   `index.html` `Cache-Control: no-cache` (see the top of `deploy.yml`) - restarts PM2's
   `hrms-api` (`dist/server.js`, one process) and `hrms-worker` (`dist/worker.js`) from `backend/`, and checks
   `POST /api/rpc/health/check` on the `.env`'s `PORT`.

Secrets (GitHub environment `production`): `CPANEL_HOST`, `CPANEL_PORT`, `CPANEL_USER`, `CPANEL_SSH_KEY`,
`CPANEL_APP_DIR` - never in the repo. Rollback: re-run the last good Deploy run. Never push to `production` after
go-live - main's old workflow would put the old system back. Backups and the restore drill are still to do (BACKLOG A1).

**The database** (the user, 2026-12-10): the new HRMS takes over the old one's database (`DATABASE_URL` in the
server's `backend/.env` = the old system's) and the deploy builds it with **`prisma db push`, not the migrations**.
**Since 2026-12-14 the server holds production data** (the user), so it runs **without `--accept-data-loss`**:

- It makes the `public` schema match `prisma/schema/`. A change that would drop a table or column holding data, or
  cannot be applied to the rows there (e.g. a new required column without a default), makes `db push` refuse and the
  deploy stop before the web app is copied and the API restarted - nothing is dropped. Such a change needs a planned
  data step on the server first (copy or move the data), then the deploy again. Never add `--accept-data-loss` or
  `--force-reset` back. **The deploy touches the database only through `db push`** (the user, 2026-12-17 - the SQL
  steps added to it that day were taken out): a data step a change needs is planned and run on the server apart from
  the deploy. A migration's data copy (e.g. `20261217160100`, Payroll month lock given to the roles with Attendance
  setup Edit) therefore does not reach the server - after the deploy, give the access on Roles & access. The same for
  the two areas of the Salaries page (2026-12-19): nobody gets **Salary · Details** or **Salary · Setup** by themselves - give
  Salary · Setup Edit (all companies) to whoever kept the salary components and structures with Organization Edit, and
  Salary · Details View (with its data access) to those who should see everyone's salary.
- The old system's own schemas (`core`, `att`, `pay`...) are left alone.
- What exists only in the migration SQL is **not** created there: the partial unique indexes (one open request per
  person, one payment per person...), the HOD overlap constraint and the CHECK constraints. Development and the tests
  keep using the migrations (`npm run db:migrate`).

## API

**Every API is documented in [API_TRACKER.md](API_TRACKER.md)**: path, who can access it, input fields,
what it returns, what it does and its errors, plus the total count. Search it before adding an API so nothing
is built twice, and update it in the same change whenever an API changes (`npm run check:api-tracker` verifies).

## Adding a table

1. Add the model to the right domain file in `backend/prisma/schema/` (or create a new one, e.g.
   `organization.prisma`). Follow the conventions in `_base.prisma`.
2. `npm run db:migrate -- --name add_departments` - creates the SQL migration, applies it, and regenerates the
   typed client.
3. Commit the schema change **and** the new folder in `prisma/migrations/` together.

## Adding a feature

**Backend** - every request goes through three layers: `router -> service -> repository -> database`.
Create `backend/src/modules/<feature>/`:

| File | Layer | Responsibility |
|---|---|---|
| `<feature>.router.ts` | routes + controller | auth, input schema -> call one service function -> return. No logic. |
| `<feature>.service.ts` | business | rules and decisions (e.g. throw `NOT_FOUND`), transactions; calls repositories |
| `<feature>.repository.ts` | data access | the only place with Prisma queries; explicit `select`, never whole rows |
| `<feature>.schema.ts` | - | zod schemas for procedure inputs |
| `index.ts` | - | public API: the router + the service namespace (+ the schema namespace when other modules validate the same data); the repository stays private |

There is no separate controller layer - the oRPC procedure already is the controller.

```ts
// employees.repository.ts - data access
export function findByCode(employeeCode: string, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { employeeCode }, select: employeeSelect })
}

// employees.service.ts - business rules
export async function getByCode(employeeCode: string, db?: DbClient) {
  const employee = await employeesRepository.findByCode(employeeCode, db)
  if (!employee) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  return employee
}

// departments.router.ts - routes + controller: who may call it (area + level), input, one service call
export const departmentsRouter = {
  list: authedProcedure.input(listInput).handler(({ input }) => departmentsService.listDepartments(input?.includeInactive)),
  create: accessProcedure('ORGANIZATION', 'WRITE')
    .input(createDepartmentInput)
    .handler(({ input }) => departmentsService.createDepartment(input)),
}
```

Then add the router to `backend/src/router.ts` (`employees: employeesRouter`).

**Access:** reading APIs use `accessProcedure(area, 'READ')`, changing APIs `accessProcedure(area, 'WRITE')`.
Roles are data (the "Roles & access" page), so code never names a role. Someone with several roles works in one at a
time: they pick it in the account menu (per tab), and only that role's areas and data access count. A new module adds its area to
`AccessArea` in `access.prisma` and its View / Edit text to `AREA_INFO` in `modules/accounts/roles/roles.service.ts`;
the frontend shows pages and buttons with `useAccess().can(area, level)`.

**Where every kind of file goes, naming, and the dependency rules are defined in [CLAUDE.md](CLAUDE.md)
(section 1, "Folder structure").** They apply to everyone - people and AI assistants. Follow them for every change;
the structure itself only changes by agreement, and then CLAUDE.md is updated in the same change.
Codex and other AI agents start from [AGENTS.md](AGENTS.md), which sends them to the same CLAUDE.md.

Errors: throw `new ORPCError('NOT_FOUND', { message: 'Department not found' })` for expected failures.
Invalid input (400 with a list of field issues) and common Prisma errors (duplicate -> 409, missing -> 404) are
converted automatically in `core/rpc/errors.ts`.

**Frontend** - no API types to write; they come from the backend:

```tsx
const departments = useQuery(orpc.departments.list.queryOptions())
const create = useMutation(orpc.departments.create.mutationOptions())
```

Dates and files work as-is: a `Date` returned by the backend arrives in the browser as a `Date`.

## Payroll — Stages 1, 2 and the days of stage 3 (2026-11-27)

`/manage/payroll` is in the role portal under Payroll. Give the role the dedicated **Payroll** View/Edit area and
data access covering a whole company (every plant/department). Salary-profile access does not imply Payroll access.
Partial rows never combine into a whole-company grant; group-wide access can cover all companies. Existing roles
receive no automatic grant; the built-in Super Admin includes the new area.

Create/view regular monthly India payroll **drafts**, one per company/month. The company picker offers active India
companies within full-company access. The attendance window comes from attendance settings (e.g. November = 26 October
to 25 November) and is saved with the run. If the preview changes before creation, reopen the form and review it.
Later setting changes do not rewrite saved dates. Retired companies' existing runs remain accessible within scope.
**The saved window is the run's pay period** (2026-11-27): with the start day of 26 the March run pays 26 February to
25 March. The start day is changed in Attendance setup (Attendance month), not in code; runs created afterwards follow it.

**Stage 2:** creating a draft also copies its people - everyone the job timeline places in the company on at least one
day of the pay period (consultants included) - with the salary and placement in force on each day; an increment or
transfer inside the period makes two stretches. People **paid outside HRMS** (More › Paid outside HRMS, 2026-12-31: their
payroll is done elsewhere from a chosen pay month, everything else stays here) are left out and named on the run. Open a run (`/manage/payroll/:id`) for its **People** (days, stretches, days without a
salary) and **Inputs** (amounts for this month only, e.g. an incentive, with a reason). Managed canteen charges come
from the Canteen register and show as **From canteen** in the person’s pay breakdown. "Refresh from employee records" rebuilds the copy while the run is a draft; people with inputs are never dropped. Only someone
with Payroll Edit over the whole company enters inputs, never for themselves. Salary figures also need **Salary** View
over the whole company. Items typed each month are salary components marked "Changes each month" on
Salaries › Salary components (they never appear in a salary breakup); components also get a short code there.

**Stage 3, the days and the earnings (2026-11-27):** once the attendance month of the pay period is locked (Payroll ›
Attendance month lock - its own access, Payroll month lock, since 2026-12-17; it was on Attendance setup), **Work out pay** on the run page copies each person's days into the run: every half is paid
(present, on duty, weekly off, holiday, paid leave), unpaid (absent, missed punch, leave without pay - and a half the
late rule made absent, unless regularized) or "to check" (attendance has no day, or a leave half with no approved
leave). From those days it works out what each person earned: a day is worth the monthly amount ÷ the days of the pay
period, each line rounded to the nearest rupee; an earning is cut for unpaid days unless its salary component is set
to "Paid in full" (Salaries › Salary components); inputs are paid as typed. Someone whose pay cannot be worked out
(no salary on some days, days missing in attendance, another currency) is held and listed under "Pay not worked out" -
never guessed. Changing a person's inputs afterwards marks them "Work out again". The people table shows days in the
run, paid, unpaid and earned; a person's view shows each day and each earned line. Earned amounts are salary figures
(Salary View over the whole company). The run keeps this copy even if attendance is opened again later, and says so
when it was. Refreshing the people removes the days and the pay - work it out again. People absent on every working
day with no punch at all are listed
under "To check" (most likely they do not punch - mark them **Not tracked** on Attendance setup › Schedules while
the month is open: from that day they count present on their working days, whatever the punches say; leave, off days and
HR's corrections stay. Needs Attendance setup: Edit covering the employee; migration `attendance_not_tracked`).

**Stage 4, deductions and net pay (2026-11-27):** **Payroll › Statutory settings** (`/manage/payroll/statutory`) holds
every rate, ceiling and slab as a dated row with its notification - PF, EPS, EDLI and ESIC rates and ceilings, the
professional-tax slabs and labour welfare fund of each State, the new-regime income-tax slabs, standard deduction,
rebate and cess - plus each employee's **opening tax figures** (earned and deducted earlier in the tax year outside this
system). Nothing is filled in for you: enter them from the official notifications (Payroll Edit for every company) and
have the CA check them. Then **Work out pay** also works out PF (on the salary components ticked "PF wages", up to the
ceiling - or on full wages where the employee's PF details say so - for employees whose statutory details say "PF
applicable"), ESIC (when the salary at the start of the ESIC period was within the ceiling), professional tax and LWF
(by the State of the work location), the month's TDS (by the regime each person chose for the tax year and what they
declared - stage 7, below; HR types it for a consultant) and
the typed deductions, and shows the net. Anyone whose pay cannot be worked out - no work location, a rate not in
force, a statutory component not set, or deductions over half of statutory wages - is held with the reason and their
earnings stay visible. Before processing deductions, assign **Statutory wages for deductions** to each earnings component
in use. The cap uses the classified pay including arrears and the statutory add-back. Gratuity and loan payouts are
excluded automatically. Mark the other component settings
on Salaries › Salary components (PF wages, ESI wages, taxable; the statutory amount a deduction carries) and the PF
facts and tax regime on the employee's "PF, ESIC and payroll" details. Run the wage-classification migration
and complete the component setup before the first payroll using the new cap. Withdraw and recalculate runs still awaiting
approval if they were submitted using the previous cap.

**Payroll review navigation (2026-12-04):** the run summary labels its employee count “People to review”; this is separate from unacknowledged warnings. Drafts with open warnings show “Review N warnings” beside “Send for approval”. All run sections remain visible on phones, where warnings use compact cards with full explanations and the same selection/acknowledgement controls. The dashboard shortcut says “Open next run”.

**Stage 5, approval and finalising (2026-11-27):** the run's **Checks** tab lists warnings about its people (no salary
account, no PAN, a big change from last month, a PF member without UAN, leaving, a duplicate input...); each must be
acknowledged with a comment (several at once). **Send for approval** works the pay out once more and sends the run along
the **Pay run** approval chain - set it up first on Approvals › Approval rules with roles only, each having Payroll View
and Salary View over the whole company (e.g. Payroll head, then Finance head). Sending is refused while anyone's pay
cannot be worked out or a warning is open. While it waits nothing in the run changes; the sender never approves it (except via verified Master Control approval override, 2026-12-12); it can be withdrawn.
On the last approval the run is **Final** and never changes (a correction comes later as arrears); rejected or withdrawn,
it is a draft again. **Run settings** on Statutory settings hold the tolerances: whether earlier months' TDS counts draft
runs (default: finalised only), the big-change % (20) and the EPS warning months (2).

**Holding someone's salary (2026-12-31):** open the person in a draft run and choose **Hold salary**, with the reason - everyone
else goes on. *Only the payment*: worked out and approved with everyone, the money waits until it is released on Salary payments.
*The whole salary*: left out of the run and paid later. They stay held in the months after until released: in a draft run
with **Release**, or several at once - tick them under People › **Held by HR** and release them together. A whole salary held
back is listed on the Payroll page (**Held salaries**) and on its run: **Pay** makes a small run of the same month with the people
picked, or releases them in the next month's draft, which then pays both months. A leaver's settlement pays it as well.

**Stage 6, salary register and payslips (2026-11-27):** **Salary register** on a run downloads Excel with every person's
days and amounts and the totals per component (before the run is final it is marked DRAFT). Set up a payslip layout first
on **Letter templates › Payslip**. Choosing a company suggests its full name followed by “Monthly payslip”.
Use **Insert field** for values such as pay dates, monthly earnings and loan deductions. Use **Insert table** to
restore employee details, earnings and deductions, or leave balances. Issuing requires exactly one earnings and
deductions table and a numeric Net pay field. A custom header overrides the company logo and address. On a final run, **Release payslips** with a
template (open a person and **Preview payslip** to check first): the worker makes each payslip within minutes, keeps it
(it never changes) and e-mails the employee a link; employees open theirs in **Pay & career › Payslips**. Payslips show the
full bank account number and PAN, so they are never attached to e-mails. The background worker must be running (`npm run
worker -w backend`; `npm run dev` starts it).

**Stage 6, salary payments (2026-11-28):** give the new **Payroll payments** area (Roles & access) to whoever pays - finance,
HR or both; it is apart from Payroll. **Salary payments** (`/manage/salary-payments`) lists verified unpaid wages from
approved runs (to pay, no salary account, returned, held, in a batch) with the days overdue. The page identifies runs
with unverified pay lines and excludes the affected employees from owed totals and batch selection. Pick people of one company and
**Make a batch** (bank transfer, cheques or cash). In the batch: download the plain **Payment list** (full account numbers -
until finance gives the bank's own format), pay it at the bank, **Mark sent**, then **Mark paid** with the day and the bank's
reference (each cheque with its number); a payment the bank sends back is **Returned** with its reason and paid again in a
later batch. When two operators act on an open batch together, the first action to acquire the batch lock takes effect first.
After sending, a payment remains in the batch until marked paid or returned. Pay can be held with a reason and released.
Run settings sets the regular payment deadline (default 7 days after the pay period). **Pending final wages** shows
the second working day after exit using the employee's attendance schedule and holidays. The deadline stays visible
during clearance and payroll approval. If the last salary is already in a regular run, that payment uses the final-wage
deadline too. Only approved pay can be batched. Nobody pays themselves.

**Stage 6, statutory deposits (2026-11-28):** give the new **Statutory deposits** area (Roles & access) to whoever files PF,
ESIC, professional tax and LWF; each person's amounts also need Salary View. First enter the due dates on **Payroll ›
Statutory settings › Due dates** (PF and ESIC once, professional tax and LWF per State - nothing is filled in). **Statutory
deposits** (`/manage/statutory-deposits`) lists each company's month and scheme of the approved runs with what is due, what
is deposited and the due date - the open ones first. Open a month: **Record a return / challan** (its reference, the day it
was filed, the contributions, any admin charges or interest), then **Paid** with the day and reference; download
**Figures** (each person's PF, ESIC, PT and LWF - a plain sheet, not the upload file). For PF and ESIC, mark anyone who
could not go into the return as **left out** (no UAN, details not matching...) and later **taken in** by the supplementary
return. The people who record deposits get a daily e-mail from 3 days (Run settings) before a due date until the challan is
paid; employees see their own months in **Pay & career › Statutory deposits**.

The earnings rule is checked against a greytHR salary register in the parallel run (BACKLOG item 31). The bank file and
statutory files follow the staged plan in BACKLOG.md, with each new model/field agreed before
migration. Apply the migrations with `npm run db:migrate` (stage 2: `payroll_stage2_people_inputs`; stage 3:
`payroll_stage3_days`, `payroll_stage3_amounts`; stage 4: `payroll_stage4_deductions`; stage 5: `payroll_stage5_approval`;
stage 6: `payroll_stage6_payslips`, `payroll_stage6_payments`, `payroll_line_classifications`, `payroll_stage6_deposits`;
stage 7: `payroll_stage7_arrears`, `payroll_stage7_settlement`).

**Stage 7, arrears (2026-11-28):** apply `payroll_stage7_arrears` with `npm run db:migrate`. When a salary revision is
approved with an earlier date, attendance or leave is corrected after a month was approved, or a joining / leaving date
is corrected, **Work out pay** on the next draft run pays the difference as arrears - see the run's **Arrears** tab (what
each month had, what it comes to, the difference) and "Basic - arrears Oct 2026" on the payslip. It looks 6 months back at approved regular and settlement runs
(**Arrears look-back** on Payroll › Statutory settings › Run settings). An overpaid month, someone who left, a month whose
attendance is open again and older changes are listed there, never paid or deducted by themselves.

**Stage 7, the final settlement (2026-11-29):** apply `payroll_stage7_settlement` with `npm run db:migrate`. First set up
the leaving items on Salaries › Salary components: one component each for gratuity, leave encashment and notice pay
(earnings) and the notice recovery (a deduction), "Changes each month", with its **Settlement item**. Record the
leaver's leaving date on the employee, then **New settlement** on Payroll: it makes the leaver's own run in the pay month of
the leaving date (that month's regular run leaves them out). On its **Settlement** tab type the gratuity, encashment and
notice amounts (the facts are beside them), record the notice days short and the clearance, then **Work out pay** (no
attendance lock needed - check the leaver's days) and **Send for approval** (the pay-run chain). Other deductions and loan
recovery use the statutory deduction allowance first. Notice recovery uses any room left, and its unpaid balance appears
in the settlement. A changed leaving date:
**Remove settlement** and make it again.

**Stage 7, loans and advances (2026-12-02):** apply `payroll_stage7_loans`, `payroll_stage7_loan_write_off` and `loan_approval_chains` with `npm run db:migrate`. Set up first: on
Salaries › Salary components one earning "Loan paid out" (entered each month; not a PF or ESI wage, not taxable), one
deduction "Loan interest" and a deduction "Loan recovery" (the **Loans** choice on each); on Payroll › Statutory settings
the benchmark rate and exemption limit for the cheap-loan benefit, if a type is taxable; on **Loans & advances › Loan
types** each kind the company gives with its limits. The approval chains for "Loan or advance" and "Loan write-off"
start as reporting manager, then HOD (migration `loan_approval_chains`) - change them on Approval rules. An employee asks
on **Loans & advances** in Employee self-service (HR: **Loan for an employee**). Once approved it is paid out with the
next pay run, or - **Pay outside payroll instead** - by finance, recorded with **Record it paid out**. The pay run then
takes the instalment each month; HR can pause a month, record an early payment, or ask to write off what is owed (that
goes for approval). A leaver's
balance is taken by the final settlement.

**Stage 7, the tax year, part 1 (2026-12-04):** apply `payroll_stage7_tax_year` with `npm run db:migrate` (the single
"income-tax regime" of an employee's statutory details becomes a choice per tax year; today's "Old" ones move to tax year
2026-27). Set up first, from the law and with the CA's check - nothing is filled in: on Payroll › Statutory settings ›
**Rates** the old regime's standard deduction and rebate and the four house-rent figures; on **Income tax** the old
regime's slabs (and senior citizens' slabs with their starting age); on **Payroll › Income tax › Claim heads** (on
Statutory settings before 2026-12-22) each head an employee may claim under - amounts they type, house rent, or what the pay runs deducted (the employee's PF, professional tax) - with its
yearly limit and whether it counts in the new regime too. On Salaries › Salary components mark the house rent
allowance and the salary the rent is measured against (**House-rent rule**). On **Payroll › Income tax** open the period
in which employees choose their regime. Employees then choose on **Pay & career › Income tax**, where they
also see how their monthly tax is worked out for both regimes, and declare on **IT declaration** (2026-12-22); HR can enter a paper declaration or set a regime (with
the reason) on Payroll › Income tax - HR also for the tax year just ended. The old regime cannot be chosen, and rent
cannot be declared, until that tax year's figures are entered. What is declared counts from the next **Work out pay**;
the old regime is worked out, no longer typed.

**Stage 7, the tax year, part 2 - proofs (2026-12-07):** apply `payroll_stage7_tax_proofs` with `npm run db:migrate`. On
Payroll › Income tax set the **proof period** of the tax year (with the regime period). From its first day employees can
no longer change their declaration: on the IT declaration page (Pay & career › Income tax until 2026-12-22) they attach a proof (PDF, JPG or PNG) to each line. HR
opens a person on Payroll › Income tax and **Review**s each line - accepted, accepted in part (with the amount and the
reason) or not accepted - and can attach a paper proof or correct a line. Until the period's last day what was declared
still counts; after it only what HR accepted counts in the monthly tax.

**The IT declaration (2026-12-22):** apply `tax_declaration_details` with `npm run db:migrate`. Employees declare on
their own page, **IT declaration** (`/ess/it-declaration`, linked from Pay & career): each line answers the details its
claim head asks for, each save confirms that the declaration is true, and in the proof period each proof is attached
with the head's checklist ticked. On **Payroll › Income tax › Claim heads** give each head its details (e.g. policy
number, insured person, paid on) and what a proof must show. HR's review shows the details next to the proofs and flags
a file attached elsewhere.

**Payroll Change history (2026-12-09).** Payroll values in Change history and its Excel export require whole-company View in the owning area. Opening tax
balances require Payroll and Salary, monthly inputs and loan records require Payroll, and payment batches, amounts and
holds require Payroll payments. Loan approval summaries follow Payroll scope. When the owner company cannot be resolved,
the applicable permissions must cover the whole group. Restricted values are masked and private details omitted.

**Stage 7, the tax year, part 3 - TDS challans (2026-12-07):** apply `payroll_stage7_tds_challans` with
`npm run db:migrate`. On Payroll › Statutory settings › **Due dates** add a row for "Income tax (salary)" and one for
"Income tax (consultants)" - the day of the next month, and the pay month with its own day (March) - from the rule, with
the CA's check. **Statutory deposits** compares the tax due with the challans recorded. Allocate salary challans to
the calendar month of the completed salary payment recorded in Salary payments, including when it differs from the
payroll month. The consultant line uses payroll months for tracking and needs credit/payment dates checked in the books. Record a challan once it is paid at the bank - bank code, serial number, the day
and the amount (interest or a late fee as other charges); the same challan cannot be entered twice. Employees see their
own income tax under Pay & career › Statutory deposits once the payslips are released.

**Stage 7, the tax year, part 4 - the quarterly and yearly sheets (2026-12-08):** no migration. Enter each company's PAN
and TAN on Organization › Companies and each person's PAN on their profile - the sheets print what is on record and
leave the rest empty. **Statutory deposits › TDS quarter sheet**: choose the company, tax year, quarter and whose tax
(salary or consultants). The salary workbook selects payments by actual date and includes the payroll month, PAN, tax
deducted and challans. Unpaid and returned salary is excluded. **Payroll › Income tax › Yearly sheet** includes Salary
payments by actual payment date, payroll-month calculation workpapers, claims and, with Statutory deposits access,
quarterly challan reconciliation.
Both need Salary View over the whole company, count approved runs only, and are plain sheets for preparing the returns
- **not the official files or certificates**, which wait for the CA's sample layouts.

**Stage 7, the cut-over - opening salaries (2026-12-08):** no migration. Before the first practice month everyone needs
a salary in the system. With Salary Edit and Employees View: **Employees › Opening salaries** - choose HR's salary sheet
as it is (one row per employee with the monthly breakup) and the day the salaries count from; say what each column is
(employee number, employee name, a salary component, the sheet's own monthly total or annual fixed CTC, annual variable
pay, not used) - a number the sheet writes without its leading zeros is accepted only when the name agrees too; **Check the sheet** lists every row that is left out (and why) or to correct; **Save** loads all the rest
together. A salary component the sheet has and the system has not is added first on Salaries › Salary components.
Someone who already has a salary is never changed - later changes go through a job change request. A practice month is
then worked out as a **draft** and compared with the old system's salary register; it is never approved.

**Stage 7, the cut-over - the register comparison (2026-12-08):** no migration. On a pay run whose pay is worked out,
the **Compare** tab (Payroll and Salary View over the whole company): choose the old payroll's salary register of the
month as it is, say what each column is (employee number and name, paid and unpaid days, each salary component, the
register's gross, total deductions and net), type how much money difference to ignore (0 = to the paisa) and press
**Compare**. It shows how many people are the same or differ, each figure's totals on both sides, the people to look at
with what differs, who is only in the register or only in the run, and what the run paid that the register has no
column for; **Everything (Excel)** downloads it all. Comparing saves nothing.

**Stage 7, the cut-over - keeping and signing off a comparison (2026-12-09):** run `npm run db:migrate` (two tables,
`payroll_comparisons` and `payroll_comparison_items`, and the approval kind "Register comparison sign-off"). On the
Compare tab, **Keep this comparison** (Payroll Edit over the whole company) saves the result with the register file. The
**Kept comparison** panel below it then shows where it stands (kept, waiting for sign-off, signed off - and "outdated" once
the run's pay is worked out again), its counts and every difference; tick differences (or filter them) and **Give a
reason**; when each has one, **Send for sign-off**. Set up its chain first on Approval rules ("Register comparison
sign-off": role steps only, each role with Payroll View and Salary View). A signed-off comparison never changes; after
the pay is worked out again a fresh one is kept and signed off, and the earlier one stays as a record.

**Stage 7, the cut-over - opening tax figures and loans from a sheet (2026-12-09):** run `npm run db:migrate` (one
index: at most one open comparison per pay run; no new table). **Opening tax figures:** Payroll > Statutory settings >
opening tax figures > **Load from a sheet** - choose the old payroll's sheet of the tax year so far, type the last
month it covers, say what each column is (employee number, name, taxable income, income tax deducted), **Check the
sheet**, then load. People who already have figures are left alone unless **Replace existing figures** is ticked.
**Loans:** Payroll > Loans > **Bring over from a sheet** - the old system's running loans, one row per loan with its
reference, amount, instalments, instalment and what is already repaid; the loan type, the day repaid up to and the
first month an instalment is taken here are columns or typed once for the sheet. Set up the loan types first. A loan
brought over by mistake: open it and **Take back** (only while nothing was recovered on it here).

**Payroll - monthly inputs from a sheet (2026-12-09):** no migration. On a draft run's **Inputs** tab, **Load from a
sheet** - HR's sheet of the month, one row per employee and one column per component (only components marked "entered
each month"). Type why the amounts are entered, say what each column is, **Check the sheet**, then load. Not ticked, the
amounts are added next to what is there; with **Replace existing inputs** ticked, each person's inputs of those
components are replaced. Work out pay again afterwards.

**Payroll - recovery plans (2026-12-09):** run `npm run db:migrate` (the approval kind "Overpayment recovery" and one
column on a loan). Loan instalments now give way to the half-of-wages rule: a run takes of them only what fits after the
other deductions, and the rest stays owed (only statutory and typed deductions can still hold someone). An overpaid month
on a run's **Arrears** tab has **Recover**: choose a loan type without interest (set one up, e.g. "Overpayment
recovery"), the amount and the monthly instalment - it goes for approval (set up its chain on Approval rules, "Overpayment
recovery") and runs as a loan from the last approval.

**Payroll - closing a month (2026-12-09):** run `npm run db:migrate` (three columns on a pay run and the table
`payroll_month_closes`). On a draft run's **Inputs** tab, **Close inputs** once HR has collected them (sending for
approval needs it; **Reopen** with a reason). After the run is approved and paid, the run page's **Month close** tab
shows the month's books - net pay against paid, in a batch, held and still owed, and each statutory scheme deducted
against deposited - and what still stops closing it; **Close the month** when nothing does (Payroll, Payroll payments and
Statutory deposits - each at Edit for the whole company). A closed month can be reopened with a reason.

**Stage 7, month-over-month variance (2026-11-30):** worked-out regular runs add a **Variance** tab comparing the run
against the latest (or chosen) finalised earlier regular run of the same company (`payroll.variance.get / export`),
highlighting additions, exits/settlement exclusions, held pay, paid-day changes and net pay deltas with reason cues,
Sales / change / search filters and a matching Excel export (Payroll + Salary View over the whole company; Payroll without
Salary View sees paid-day and status variance without amounts).

### Payroll classification snapshots (2026-11-28)

Apply `payroll_line_classifications` with `npm run db:migrate`. Each calculation now saves the result line's kind,
statutory role and State alongside its amount. Later edits to a salary component's classification or a location's
State do not reclassify those lines in totals, registers, new payslip renders or salary payment amounts.

Existing lines are left unknown, without backfill. Their run opens with an unverified notice and no classified totals;
recalculate a draft using **Work out pay**. Approved runs stay unchanged and need a separately agreed historical
reconciliation before producing classified outputs or new payments. Old stored payslips and existing payment records
remain available. Earlier-run tax inputs and previous-net comparisons also refuse unknown kinds. The 2026-12-09
`payroll_tax_classification_snapshots` migration adds taxable and HRA classifications to worked-out lines. Component edits
apply to future calculations. Earlier approved taxable amounts use the saved markers, and legacy amounts without
evidence stay blank while the saved TDS stays visible. Withdraw and recalculate any pending pre-migration submission
before approval. For a later run using incomplete legacy tax history, record verified opening figures or use a reviewed
manual TDS input.
Statutory deposits (above, built the same day) add up these saved roles and States; a run with unverified lines stays out
of them until it is reconciled.


## Master Control — private developer workspace (2026-11-28)

The developer workspace at `/ess/master-control` or `/manage/master-control` shows a selectable service map,
an Organisation tab (active-role-scoped headcount by company and department, counts only, with matching Excel export),
open outcome numerals, proportional execution mix, selectable 24-hour execution rhythm, job search/result/time filters and paging, mail retry metadata, runtime/storage/migration
observations and a redacted diagnostic copy/download. Automatic refresh can be paused. The worker publishes a dedicated heartbeat. Scheduled jobs, incidents, maintenance, recovery and integration observations have their own views.

The HRMS login alias `core_developers@rashmigroup.com` resolves only to the pinned account while its primary email matches and no employee holds the alias as a work email. The alias is also the separate ATS owner login.

Access belongs only to the existing account for `anoop.singh@rashmigroup.com`; the user identified its employee
as `RML033903`. Set `MASTER_CONTROL_ACCOUNT_ID` in the backend environment to that employee's **user account id**,
not employee id. Verify the employee's current work email, enabled login and ACTIVE/ON_NOTICE status first; the backend
checks all of these every request. Restart API processes after changing environment configuration. With no pin it is
disabled for everyone. Role grants, including Super Admin, cannot grant it; changing someone else's email does not
transfer the pinned identity. It works in either portal and grants no HR access (except approval override via `approvals.listAllPending` / `approvals.override`, 2026-12-12, where Master Control is also the only actor permitted to override its own requests). `accounts.me.canMasterControl`
controls menu visibility; direct API requests are independently protected. Optional `APP_RELEASE` supplies the actual
release/commit label; without it the UI says "Not supplied".

Local identity and account configuration matched on 2026-12-21. Verify the pin independently in each environment.
Overview lists detected issues separately from unknown backup coverage. Job totals open matching runs, clearing prior
filters. Worker activity uses the latest independent heartbeat. Scheduled jobs link to seven-day execution history. Toolbox searches authorised
destinations and links to the existing Approvals › Master Override workflow in the current portal.

Master Control commands require a reason and recent password confirmation. A timed maintenance window rejects new business RPCs with 503 and pauses scheduled batches. Health checks, login, logout, account status, password confirmation and change, and Master Control stay available. In-flight requests and device webhooks continue. An active window can be ended early.

Set `MASTER_BACKUP_DIR` to a private encrypted volume outside the app and file storage on the API and worker. The worker needs PostgreSQL dump and restore tools on its PATH or under `MASTER_PG_BIN`. The restore drill creates a new randomly named database, verifies its restored schema and file hashes, then cleans up the drill. The worker needs permission to create and drop that temporary database. Keep the application encryption key in separately recoverable custody. Use an operational maintenance window and verify database and file consistency when taking recovery snapshots. Deployments using schema push can have incomplete migration history.

The incident queue retains job failures within job history retention. Acknowledge and resolve decisions record the actor and reason. Only the latest failed expired-session cleanup can be retried manually. The scheduler rechecks it under its own lock. Mail can be brought forward only while its payload is intact and it is still waiting. The attempt limit remains in force. The mail connection check verifies SMTP connectivity and sign-in, with inbox delivery outside its scope. Workflows and Permissions use existing access-controlled APIs.


Observations are deliberately precise: a recent mail-retry job is worker-activity evidence, SMTP is only configuration,
storage checks permissions/free space, and applied migration counts do not prove release alignment. A failed background
refresh labels the retained snapshot as stale. Recipients, mail bodies/subjects, raw errors, paths and credentials are
excluded. Business administration shortcuts retain the active role's ordinary access checks.

The Payroll page shows one pay month (2026-12-31): its people by where their company's run stands, the month's steps with
the next one to do, twelve pay months to choose from, the companies and the other runs, and whoever's salary is held.
Payroll tools holds setup/report links and New settlement, while New payroll run remains visible.
A pay run's page (2027-01-02) has the same look: its people by where their pay stands - select a part to see those
people - **Run steps** with the next one lit (who did each and when is written on it; a phone shows the next step, the rest
behind "All 7 steps"), the held salaries, and the tabs with their counts. The net pay, with where the money goes, is on the
People tab. **Run tools** holds the rest (the register, refreshing the people, removing a draft). Up to five held people are
named; more are counted, with a link to the whole list. Long lists are shown a page at a time with a search: ticked warnings
stay ticked while you search or turn pages, and the bar at the foot acknowledges them together.
Desktop and phone loading layouts share the real labels and structure.


Executive overview (2026-12-14). A role with only Employee directory and Attendance read access, with optional Salary read, opens the decision list, Hiring approvals, today's attendance and MIS workforce comparisons on the management home page. The queue prioritises past-due requests. Select a month to compare joiners and leavers over the last six months, or sort companies by headcount or net change. The check-in percentage uses the entire day-board population. Role titles have no authority. For group hiring approvals give the named executive a group-wide Write scope for signing, with only Read permissions on the directory and attendance. The active hiring reviewer sees proposed pay on that case. No payroll administration or salary-directory grant is required.

Specialist roles configured locally are Recruitment HR (candidate and joining work), HR Operations (employee records, personal details, documents and joining tasks), Attendance HR (attendance and leave) and Payroll Executive (payroll processing with salary read access). These roles have no holders until explicitly assigned within a business scope. The local setup does not provision other databases.

Attendance workspace (2026-12-13). On the day board, select a count to filter people and select it again to clear. Counts cover the selected population and can overlap. Compare groups opens company, plant and department details. The Everyone view links to the exception report with the date range, placement, search and supported exception type. Attendance tools appears in the management portal with Attendance setup access. Open a name on the day board or a marked day in the muster to review that date in its payroll cycle.

Recorded movement, attendance and leave reporting update (2026-11-30): joiners/leavers list, totals and Excel; attendance day board, month muster, detail/exception reports and exports; and leave applications list, balances register and exports now accept optional
Sales / Non-sales / Not classified (`salesGroup`) within existing Employee Directory / Attendance / reporting-tree / HOD scopes.
The classification is current, not historical; dashboard movement links preserve it. No Salary or personal-detail
permission is implied. Those exports add the readable current classification column.


### Workflow batch — implemented 2026-12-01

The user approved the five-feature batch and its schemas on 2026-12-01. `probation-reviews/` uses the existing
review schema, approval engine, salary history and employee-letter writer: manager evaluation in ESS, scoped HR
proposal, explicit confirmation/extension dates, optional complete Salary-Edit-gated breakup, scheduled application,
retryable unique confirmation letter, and durable 30/14/7-day reminder checkpoints. The mail queue row and reminder
checkpoint are saved together; queued never means delivered. A changed cycle, placement or overlapping salary pauses
application. A separation recommendation does not terminate employment; use the exit workflow. No role is auto-granted.

Approval corrections support leave/cancellation, probation, working-day OT, encashment, shift change, regularization/on-duty, comp-off, resignation, family/nominee change, and job/salary changes (`JOB_CHANGE`, including `COMPANY_TRANSFER` allocations and salary proposals). SENT_BACK preserves the original proposal encrypted (with Aadhaar masked in profile-request snapshots), stops undecided steps and requires the original requester to correct it. Every resubmission validates the feature again, refreshes dynamic kinds and target placements where applicable, and restarts the entire current chain. Earlier decisions/rounds remain visible; confidential authority never carries forward. Payroll run (`PAYROLL`) send-back remains separate in `BACKLOG`.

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

**Placing and cropping the header / footer (2026-12-23):** on a letter template's page, **Arrange letterhead** (the
toolbar's move icon) puts a frame on the header and the footer of the first page: drag it to move the image, pull a
corner to resize it (proportions kept, edge to edge too), arrow keys and + / − for small steps, **Reset** on its label
for the standard place. Every page follows and the letter's text starts just below the header and ends just above the
footer, in the editor and in every PDF; saved with the template (**Save changes**). **Crop** under the header / footer in
the Letterhead card cuts the image in the browser and saves the cut as a new image - the original stays under Choose.
Limits (one rule, `placementProblem` in `backend/src/core/pdf/letter-pdf.ts`, mirrored in the editor's `letter-pages.ts`):
on the page, at least 40 pt wide, the header ending in the top 300 pt, the footer starting below 540 pt.

**Guest house:** Create an active monthly deduction named **Guest House Deduction** with code
`GUEST_HOUSE_DEDUCTION` in **Salaries › Salary components**. Grant the Administration provider role **Guest house
Edit** for each company or plant it serves in **Roles & access**. In **More → Guest house**, record a completed stay
with the employee code, booking reference, stay dates and approved employee deduction. Select **Review & release**
to make it available to a regular payroll run. Another authorised operator handles the provider's own charges.
Use **Import bookings** to map those fields from an XLSX workbook, check row errors and repeats, and save the valid
batch as drafts once all errors are fixed. The **Draft** filter supports reviewing and releasing the current page's
selected charges together. Importing uses the approved employee-payable amount from Administration.
Filter by checkout month to review the matching charge count and rupee total across all pages.
**Work out pay** includes eligible releases once and shows **From guest house** on the person's deduction line. The
salary register and payslip use the saved component label. To correct an unreserved charge, withdraw it, edit it,
and release it again.

Canteen (2026-12-03): **More → Canteen** imports the original Canteen Report workbook, reviews missing prices/possible
duplicates, and releases full-actual-cost deductions after dated company/department discounts or explicit Free rules.
Super Admin and verified Master configure shared/company/department rules within active-role CANTEEN scope. Grant
Canteen View/Edit through Roles & access; Payroll authority remains separate. The register shows source evidence,
price corrections, policy versions, free meals and once-only payroll reservations with matching Excel. No rates or
real bookings are seeded. Original files are retained; only group-wide Canteen viewers can download them.

Attendance punch flow (hardened 2026-12-03): a month lock atomically saves the final calculation and lock while
excluding concurrent attendance calculations/corrections. Later imports, retries and employment-date refreshes keep
locked day rows unchanged until Payroll month lock Edit covering all companies (Attendance setup Edit until 2026-12-17)
explicitly unlocks them with a reason.
Regularization creation and resubmission reserve the same employee halves as leave under one transaction guard.
Night/morning hand-over respects In/Out labels before repeated taps are collapsed. The attendance Today card and home Today/week widgets show
incomplete evidence as needing review, rather than claiming the employee is currently in or has not arrived.

Canteen deductions also appear on salary slips under the configured component name, with the same saved amount used
by the salary register and net pay. Free meals have no positive deduction. Payslip templates remain editable, but
issuing/previewing a payroll payslip requires exactly one **Earnings and deductions** block and the **Net pay** field;
existing downloaded PDFs are retained. The policy drawer loads the selected scope’s saved values and protects unsaved
changes when switching company/department, with the payslip label shown beside the calculation example.


Document artwork validation (2026-12-03): uploads and retained letterhead selection reject damaged/unsupported PNG or
JPEG structure before selection. Company-logo uploads use the same check. PNG compressed scanlines and filters are
checked before the asynchronous PDF decoder runs (16 million pixels; 64 MiB maximum inflated PNG data). Letter rendering
rechecks retained header/footer/signature, company-logo and image-block bytes and returns a recoverable error for
invalid artwork. Interlaced PNGs under five pixels wide must be re-exported without interlacing because the renderer
cannot safely decode their empty passes. Existing stored PDFs and original artwork are retained.

QA follow-through (2026-12-04): unrestricted Directory HR sees Workforce counts in both reporting bases without
needing Payroll permission. Approved half-day leave shifts reported late/early minutes to the uncovered work half,
with the existing grace (under the in / out rule of 2026-12-10 the grace is no longer taken off; being late at the
split costs nothing by itself); locked stored attendance stays frozen. Upcoming onboarding counts exclude overdue dates,
completed hires have completed instructions, and overseas joining guidance follows its passport pack.

Restricted pages explain the missing active-role permission. Payroll is in the main permitted navigation and the
account menu says **Switch workspace**. Sign-in has a visible phone heading and the Home link is named for assistive
technology. Imports prevent dismissal during commit and offer the imported canteen period; release does not refetch
the expired review. Assets explain the category prerequisite. Settlement readiness follows its pre-lock calculation
rule and has no regular-run Variance tab. Employee creation links to the separate login form; Home links straight to
Payslips. Offer forms fold optional inputs; quick approvals can expand the reason before opening the full request.
Attendance legends start open; muster totals and both period dates are available before scrolling daily columns.

Feature routes load on demand, keeping unused editors/modules off the initial JavaScript bundle. Shared loading
placeholders use valid phrasing markup with block geometry, including when placed inside text. Local verification,
measured bundle sizes and remaining operational verification limits are in
`docs/test-runs/2026-12-04-qa-follow-through.md`.

Legal versus working allocation (confirmed 2026-12-04): cost centre/OUMIS can belong to another group company.
Several working departments can use the same cost centre, with HR choosing each employee’s OUMIS post. Payroll,
PF billing and payslip employer identity continue to use the legal company: legal RML + working RDL still prints
RML on the payslip. The working allocation is not a company transfer and does not change the employee code.

In Organization, filter Departments by initial or Cost centres by company and plant. Search by name or code
within those results. Export includes the matching rows only.

In Workforce, open a company for department totals, then a department for the original plant assignments.
Assignment rows show the plant first. Their percentages use the selected department headcount.
The workbook includes both views. Reviewed spelling variants affect reporting only. Template previews use
demo identities. Issued payslips fill the employee name from payroll and use the legal employer’s branding.

### Hiring approvals (2026-12-04)

See [configuration and testing](RECRUITMENT_APPROVAL_SETUP.md). The candidate page separates internal approval from online candidate acceptance. Reviewers use **Approvals → Hiring approvals** for individual decisions and reviewed batches.


Hiring / LOI uses the shared candidate-subject approval engine (2026-12-04). Configure its four-step chain in Approval rules; named manager/HOD reviews use ESS and HR Head/CEO steps require the configured active roles. The shared count/history/notices and the dedicated Hiring approvals queue use the same requests. Salary scope normally controls compensation; assigned HOD/HR Head/CEO reviewers additionally see the frozen old/new comparison for their current replacement case, without broader salary/profile access. See [configuration and rollout](RECRUITMENT_APPROVAL_SETUP.md).

Hiring workspace improvements (2026-12-08): Home opens pending hiring reviews in the dedicated terms/sign-off workspace, selecting the linked candidate. Shared history drawers name candidate subjects and route decisions into that workspace. Onboarding shows the latest internal review stage with Needs attention / In review / Approved filters; Excel follows the displayed IDs and existing Onboarding scope. Phone lifecycle stages retain readable labels. Individual decisions announce their outcome; batch confirmation includes start, grade, fixed CTC and expandable terms/sign-offs. Background refresh failures preserve an open review and unsaved note and disable confirmation until refreshed; a request leaving the queue preserves its open draft for explicit discard. Access loss still hides protected data.


Onboarding list (2026-12-13). Each open candidate shows who acts next and what to check. Pending approvals use the stage label when available. The candidate page verifies the latest terms and online LOI acceptance before sending a formal offer. Search includes roles, tasks and pause reasons. Select a joining count to see the matching accepted candidates across all stages, keeping any search text. Select the same count again to clear it. Excel uses the visible candidate IDs.

Candidate review (2026-12-13). Open a candidate from a filtered list and use **Back to results** to retain the search and filters. Before acceptance the offer includes section shortcuts and explains when the later stages open. If no usable hiring rule exists, users with approval rule write access can jump to Hiring / LOI. Closing outcomes are under **More candidate actions**. For accepted candidates missing signed background check consent, **Open Documents** leads to the upload screen. The server checks employee documents after joining.

Approved positions and onboarding (2026-12-08): open **Onboarding → Approved vacancies** (called "Approved positions" in the code and APIs; renamed on screen 2026-12-11) to record an already-approved
vacancy with its reference, HRMS placement/reviewers, separate grade, annual fixed CTC range and
headcount. No vacancy reapproval is created. Start onboarding from that record; placement and approved bounds carry
through, and HR chooses New position or Replacement. Replacement uses an HRMS employee ID and freezes old/new salary
at hiring submission for the assigned HOD, HR Head and CEO. Missing salary is shown as unavailable. The LOI reserves
an opening, joining fills it and withdrawal releases it. Used approved terms remain immutable. Vacancy registration
stays on this form; selected ATS applications can enter as ordinary drafts. Legal employer is preserved when a working cost centre/OUMIS belongs to another group company.

### Mobile attendance and overseas joining

In Organization → Work locations, set the country and local time zone, then enter the site latitude, longitude and
radius in metres. Group-wide Organization Edit is required. Clear all three to switch off mobile punches.
Attendance setup → Geofencing sets who may use it: a punch type for each work location, and for single employees or many
at once (Off or Geofenced punch). An employee's own type wins over their location's.
Choose this work location on the vacancy or offer. Complete joining shows the site, time zone and active radius.
Use Asia/Ho_Chi_Minh for Vietnam and select the appropriate Indonesian time zone for the site.
The actual joining date follows that clock, with IST when no location is assigned.

Employees open My attendance over HTTPS and tap Punch in or Punch out, then allow precise location.
The server checks the browser reading once per punch. A reading whose accuracy extends beyond the site is refused.
Browser GPS is self-reported and cannot prove physical presence. Raw punches keep site ID, distance and accuracy
without employee coordinates. Machine punches remain available. VND and IDR offers do not enable foreign payroll.


### Linked ATS sign-in

Run the HRMS migrations and generate the Prisma client. Set the three ATS_SSO values together in backend/.env.
Use the exact ATS web origin with no trailing slash. Its /api routes must proxy to the ATS backend.
Configure the same client ID and dedicated secret in ATS, with HRMS_SSO_ISSUER equal to APP_URL.
ATS uses the HRMS web route /connect/ats and the API base /api/rpc/accounts/ats for token, introspect and logout.
Use HTTPS outside local development. Never reuse the hiring bridge or ATS login key.

For local development use http://localhost:5180 for HRMS and http://127.0.0.1:5173 for ATS so that cookies stay on
separate hosts. The respective API ports are 5200 and 5001. Restart both APIs after changing the environment.

1. An administrator with Roles & access Edit for every company opens **Roles & access → People**.
2. Find another employee and choose **Account actions → ATS account**. Verify the ATS name and work email,
   confirm the administrator's HRMS password and select **Link account**. Both work email and employee code
   must identify the same active ATS user uniquely. The ATS owner keeps separate password access.
3. The employee chooses **Switch workspace → Open ATS → Continue to ATS**, or starts with **Sign in with HRMS**
   on the ATS login screen. Roles come from ATS. The HRMS link in ATS returns to the HRMS workspace.
4. **Unlink account** ends linked ATS access. Connected ATS logout ends the originating HRMS session.
   An independent ATS password login is separate. Browser sign-in does not enable the hiring bridge.

### ATS candidate drafts and progress

The ATS can use `candidates.ats.draft` and `candidates.ats.progress` after a vacancy is registered in HRMS. Set
`ATS_DRAFT_BRIDGE_SECRET`, `ATS_DRAFT_BRIDGE_ACCOUNT_ID` and `ATS_DRAFT_BRIDGE_ROLE_ID` together in HRMS. Use a
dedicated active account with an ordinary role covering the intended legal placements. A Super Admin role is refused.
The bearer secret authorizes only the four ATS procedures. Draft creation reuses the normal candidate service and
stores a unique selection receipt with the candidate. HRMS continues to own hiring approvals, letters and joining.

Apply the HRMS migration and regenerate the Prisma client before enabling the bridge. Use a dedicated random
base64url secret (43–128 characters) over HTTPS. Configure the same value in ATS as `HRMS_DRAFT_BRIDGE_SECRET`
and set `HRMS_DRAFT_BRIDGE_RPC_URL` to the HRMS origin followed by `/api/rpc/candidates/ats`. Keep both secrets
on the servers. Verify the pinned role has Onboarding Edit on each intended placement and the account has
completed initial login. Keep the ATS TA reviewer assignment separate.

For a pilot, match the manager and HOD work emails to their active ATS accounts. ATS reads current master choices
from `candidates.ats.masters` at form load and rechecks placement on submission and approval. The existing
Approval/Vacancy Reference receives the ATS reference automatically via `candidates.ats.vacancy` after sanction.
Wait for the returned HRMS ID in ATS and send one prepared selection. Confirm one HRMS draft before proceeding. HR Operations sets offer validity,
completes the evidence and salary review, then uses the existing approval and letter screens. At joining, check the
same HRMS candidate ID, the employee ID and the vacancy's filled count in ATS. Progress reads the candidate and
opening counts from one database snapshot. If the connection fails, retry the same selection after restoring service.

#### Import the approved ATS roster

From the HRMS backend, run `node --conditions=development --import tsx scripts/link-ats-roster.ts 162 < roster.json` for a read-only check. Use a private JSON array of approved staff records containing only `subject` (ATS ID as a string) and `employeeCode`. Exclude Master Control. Require the expected count, verify the installation and identity matches, then add `--apply` after the count for an audited System import. An existing conflicting link stops the import. Repeating the check should show every record already linked. Users with temporary passwords must still change them before connected access works. Treat this as an operator-only migration. Routine link changes use the password-confirmed People screen.

### Travel budgets

Employee self-service has **My travel budgets** at `/ess/travel-budgets` and the role portal has **Travel budgets** at
`/manage/travel-budgets`. Those menu entries are hidden from the navbar and search in both portals (the user,
2026-12-23); open the pages by URL. The register and entitlement setup use Travel budgets View/Edit at the employee's
legal placement. Review a submitted budget from Approvals. Before allowing submissions, assign verified EMS domestic and international levels and configure the
three Travel Budget rules with the named reviewers, including the company-specific Auditor rules for Reach Dredging.

Go to **Approval rules** and open **Travel budget**, **Travel budget · South East Asia** and **Travel budget · Africa**.
Set up one shared chain under **Every company**, or select **Use for every company** on a company's own chain to copy
it there. Its named role holders need their role for every company under **Roles & access**. A company's own chain
(whole-company scope) overrides the shared one until it is removed, even when it is off. Reach Dredging always needs
its own chains because its independent Auditor comes first.
Inactive rules can be prepared before a role holder is assigned. Turn them on after every specialist has a
verified enabled login. Reporting Manager and HOD come from the current HRMS organisation structure.

**Budget approvals** offers the EMS Pending Action, Approved, Sent Back, Expired and Rejected tabs.
The Export action uses the selected tab, submission dates and sort to generate the EMS XLSX layout.
