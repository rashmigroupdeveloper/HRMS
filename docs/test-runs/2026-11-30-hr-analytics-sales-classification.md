# HR analytics, access and Sales reporting — 2026-11-30

Local implementation on `hrms-new`; not deployed. The user approved the employee classification and payroll snapshot
fields. Actual server roles, staff assignments and company coverage remain configurable by the user; there is no
hard-coded Payroll Admin / HR Head role or Master business role.

## What this slice delivers

- HR selects **Sales** or **Non-sales** at Complete joining / Add employee and for a new Excel import row.
- Older unreviewed employees and older payroll snapshots stay **Not classified**. No inference from a department,
  designation or role, and no default to Non-sales. Existing-row imports with blank cells keep the saved choice.
- Employee Edit within scope can correct the reporting classification; changes use normal audit history.
- Employee records, facet counts, workforce graphs, company → department drill-down and Excel exports can isolate
  Sales / Non-sales / Not classified. Names, labels, employee codes and dates are shown instead of raw database IDs.
- Employee export adds classification, grade and joining type, and replaces JSON filter notes with readable labels.
- Payroll population/refresh saves the nullable group on each PayrollRunEmployee, including an existing member whose
  employee code did not change. Salary register group filters and component totals use the saved group. Today's employee
  corrections cannot change a finalised register. Null snapshots remain explicitly unclassified.
- Master uses its active role's scope for the same graphs and filtered exports. It grants no HR or Salary access.
- Movement and employee count links preserve the Sales filter; movement, attendance (day board, muster, detail/exception
  reports), leave (applications list, balances register) and employee exports remain available for the filtered counts.

## Useful graph/report review

Every additional graph should answer a decision and lead to the corresponding authorized records or export.

| Question | Current supported data / surface | Boundary and interpretation |
|---|---|---|
| How many people work here, by company/plant/department? | Organisation overview/table, drill-down and export | Current active + on-notice people; explicit current HOD view excludes its owner. |
| Sales vs Non-sales? | New classification graph and filters; employee and salary-register exports | Unclassified is a separate bucket. Payroll uses saved run groups; workforce uses current master. |
| Permanent/contract/trainee, staff/worker, joining pack? | Existing proportion bars with counts and percentages | No salary inference; each category total reconciles to working headcount. |
| Grade/designation and missing information? | Existing graph, full table and Excel | Missing is explicit; a chart's Other means grouped values, not missing data. |
| Gender composition? | Existing conditional breakdown | Directory + Personal details View must cover every counted row; Payroll alone cannot see it. |
| Who joined or left this month? | Board counts and dated joiners/leavers report + export | Recorded dates/current placement; not a historical attrition rate. |
| Who is in/away, late, absent or missing punches? | Attendance overview, day board, muster, dated exception reports | Attendance scope or explicit self/team/HOD relationship. Facts and penalties remain separate. |
| Leave taken/balance and pending decisions? | Leave overview/register and request reports | Leave scope or authorized relationships; leave access does not grant attendance request access. |
| Where is onboarding blocked? | Candidate stages, joining checklist/tasks and exports | Onboarding coverage and assigned-task rules. No invented vacancy conversion or time-to-fill. |
| What needs approving? | Approval queue, decision history, combined request report/export | The active portal/role and each request's feature scope; not a universal HR queue. |
| What is payroll holding, and what does the run pay? | Run flags, paid/unpaid days, saved earnings/deductions/net, register | Whole-company Payroll; salary values additionally require whole-company Salary View. Missing figures are not zero. |
| What has been paid, returned or held? | Owed list, payment batches/status and payment list | Separate Payroll payments area, whole-company; bank list is operational sensitive data. |
| What statutory amount is due/deposited/outstanding? | Deposit month/status, people and figures workbook | Separate Statutory deposits area; individual amounts additionally need Salary View. |

Additional charts are not automatically truthful just because an HR dashboard commonly has them. Historical as-of
headcount/attrition requires dated placement coverage and an agreed denominator; recruitment conversion/time-to-fill
requires vacancy/requisition records; budget vs actual requires approved budgets; overtime costs require approved
rules and reconciled periods. These remain BACKLOG items, not decorative zero-valued charts.

## Access review

The rule is capability + active-role company/plant/department coverage, not the displayed role name. One active role
at a time; other assigned roles do not silently combine. Master identity adds technical workspace access only.

| Configurable responsibility | Access it uses | Access it does not imply |
|---|---|---|
| HR operations / HR Head | Employee directory + appropriate subareas, Onboarding, Attendance, Leave according to duties and assigned scope | Salary, payroll payments, statutory filings and role administration are separate decisions. |
| Payroll preparation | Whole-company Payroll View/Edit; Salary View where figures are needed | Employee personal details, unrelated companies, payments or statutory filing rights. |
| HOD | Current appointments, self-service department/team views | Company-wide payroll, other departments, employee profile/salary access. |
| Super Admin | Existing full access when selected as active role | Selecting appointment-only HOD view still keeps that view appointment-only. |
| Developer Master | Pinned identity, exact email and normal valid login | No extra workforce data; active business permissions still govern. |

Counts/facets/exports use their owning reader's scope, not only a frontend button. Outside-range person/run/company
reads return NOT_FOUND; a visible record without the necessary write/salary permission is FORBIDDEN. Public candidate
files are limited by their secret-link/portal contract, not an employee role. Own-record file access remains own only.

## Export/file inventory

This is a source/catalogue inventory, not a claim that every export was clicked in a browser. The full automated
suite exercises access boundaries across the owning modules; new Sales exports additionally have real workbook-row
and totals assertions. Unchanged attendance, leave and other exports keep their existing filters; the new Sales
filter is implemented in employee records, the workforce board and salary registers in this slice.

| Tracked export / file API | Existing access gate |
|---|---|
| `employees.export` | Employees: View. |
| `employees.documents.download` | as `employees.documents.list`. |
| `employees.exportOrganisationBoard` | as `employees.organisationBoard` (any logged-in employee; what it holds follows the active role and the places headed). |
| `accounts.roles.export` | Roles & access: View. |
| `candidates.export` | Onboarding: View. |
| `candidates.offerLetters.download` | Onboarding: View. |
| `candidates.offerResponse.download` | **public** (secret link). |
| `candidates.printedForms.print` | Onboarding: View (as `joiningForm.get` - the print shows the full numbers). The medical pages only with **Medical information: View**; without it they are left out. |
| `candidates.documents.download` | Onboarding: View. |
| `changeHistory.export` | as `changeHistory.list`. |
| `employeeLetters.download` | as `list` (the letter's employee). |
| `attendance.days.exportMuster` | as `board`. |
| `jobChanges.export` | Employees: View. |
| `leave.balances.export` | as `register`. |
| `organization.export` | Organization: View. |
| `approvals.export` | Logged in; held mode additionally Approval chains: Edit. The waiting / decided / mine lists are per portal, as `listToDecide` / `listDecided` / `listMine` (2026-11-25). |
| `approvals.chains.export` | Approval chains: View. |
| `attendance.days.exportMonth` | Logged in; another employee as employeeMonth. |
| `attendance.days.exportBoard` | Logged in; as board. |
| `attendance.exportSetup` | Attendance setup: View; locks additionally group-wide Edit. |
| `attendance.rosters.export` | Attendance setup: View. |
| `employees.exportDirectory` | Logged in; exporting everyone (no `group`) needs Employees: View. |
| `employees.hods.export` | Logged in; heads additionally HOD appointments: View. |
| `joiningTasks.export` | Logged in; MINE Joining tasks: View, ALL Onboarding: View. |
| `joiningTasks.types.export` | As joiningTasks.types.list. |
| `leave.applications.export` | Logged in; as applications.list. |
| `leave.applications.exportMine` | Logged in. |
| `leave.applications.exportRecounts` | Leave: View. |
| `leave.types.export` | Logged in. |
| `attendance.reports.export` | same as attendance.reports.list. |
| `attendance.reports.exportPunches` | logged in, same as attendance.days.punches. |
| `employees.movements.export` | Employee · Directory & job: View, on the active role. |
| `payroll.register.export` | Payroll: View, plus Salary View covering the whole company (checked in the service). |
| `payroll.payslips.download` | Payroll: View, plus Salary View covering the whole company (checked in the service). |
| `payroll.payslips.downloadMine` | any logged-in employee (`authedProcedure`), in either portal. |
| `payroll.payments.paymentList` | Payroll payments: Edit (it holds full account numbers). |
| `payroll.deposits.figures` | Statutory deposits: View, and Salary View over the whole company (checked in the service). |
| `masterControl.exportOrganisation` | same exclusive owner identity gate as `masterControl.overview`. |

All plain review exports use curated columns; no generic record flattening was introduced. Reports retain their
prepared-by/time/coverage notes. Large matching sets fail explicitly instead of silently exporting only one page.
Official bank/SAP/PF/ESIC upload layouts still require Finance samples; a review workbook does not claim to be one.

The audit also found technical JSON in older review-export filter notes. Employee-record, candidate, job-change,
leave-balance, change-history and directory notes now use readable statuses, dates, scopes and placement names/codes;
no permission or row-scope change accompanies that presentation fix. Technical audit record identifiers remain in
change-history rows because they identify the record being investigated.
Movement, attendance (day board, muster, detail/exception reports and exports) and leave (applications list, balances register and exports) Sales filtering are now implemented. Remaining non-report surfaces retain their existing filters and scopes.

## Export cancellation defect found and fixed

A browser QA run disconnected while an export was still preparing and the Node process terminated with
`ERR_INVALID_STATE: ReadableStream is already closed`. Reproduced independently with delayed authenticated File
responses and early TCP disconnects. The oRPC Node adapter constructs its multipart stream before checking whether the
HTTP response is closed; an already-aborted response could cancel the producer before its first enqueue.

The supported request interceptor now drops the response body after the procedure finishes when the connection's
AbortSignal is already aborted, before the adapter creates that producer. Authorized actions still finish and retain
their audit behavior. No global exception suppression or library patch was added. A separate-process regression test
aborts 25 preparing exports, then verifies health and a complete multipart file response. The original reproducer
crashed before the change; it passes after the change. Browser exports are rechecked against this final handler.

## Database rollout

Generated migration `20261130045052_sales_classification` adds the nullable enum fields to Employee and
PayrollRunEmployee. No existing employee or finalised run is backfilled. Prisma client regenerated. Applied locally;
other environments still require deployment of the migration. Prisma's local migrate command also applied the already
pending `20261128092035_payroll_stage6_deposits` migration before generating this one. No production database changed.

## Verification record

- Required: typecheck, frontend lint, production build, API tracker, data-access check, full test suite, diff whitespace.
- Full suite: 431 tests / 76 files passed; final status/logs recorded after the final changes.
- Focused: Sales choice validation, scoped rows/facets/counts/Excel, unclassified bucket, outside-company read/write,
  Payroll-only privacy, actual workbook detail/Total, saved payroll group vs changed current employee, group-specific
  register totals, Salary denial, outside-company denial and draft refresh with unchanged employee code.
- Saved browser downloads were reopened and checked: employee Sales workbook has exactly 5 scoped Sales records,
  Grade/Joining type columns and readable metadata; Sales salary register has exactly 1 saved-group person, net 28,000
  in synthetic test currency and group component totals 28,000, excluding the full-run total 56,000.
- The final main browser matrix has 20 passing results, including actual employee/register downloads and 1440/390
  screen/loading captures, with no document overflow or console errors. Final Master checks at 1440/390 both passed: Sales total 5, unrelated company 404, no overflow or console errors, with the Payroll role active.
- Authenticated Chrome uses the real API and isolated `_test` database, synthetic data only. Check 1440/390 layouts,
  selecting a group, company drill-down preserving it, employee count links preserving it, new onboarding/add fields,
  payroll register group selector, loading skeleton and actual export downloads. No SMTP/worker, real staff provisioning
  or production login was used. See local evidence directory for exact browser results and reviewed captures.
- Final UI review: no blocking layout defects in the captured board, drill-down, filtered records, joining/add,
  register selector or Master view. Desktop classification density was tightened to two rows; phone controls wrap
  and drawer fields remain readable. The skeleton check confirms unavailable total links do not appear while loading.
- Before screenshots: Add employee and Employee records at 1440/390; prior board screenshots from the same day.
  Review uses `.claude/agents/ui-critic.md`: compact Warm Editorial, readable labels, phone targets and no page overflow.
  The seven-group summary uses four columns on wide screens to avoid an unnecessary third row; phone summaries
  expand on demand. Loading placeholders carry the same classification labels and omit unavailable total links.
- Local evidence: `/tmp/hrms-sales-20261130/`; prior hardening evidence `/tmp/hrms-org-access-20261130/`.
  Temporary QA sessions are removed when the preview stops; test records are retained, not wiped.

Existing non-failing advisories: HodDialogs Fast Refresh warning, production bundle-size advisory, pg client.query
deprecation during tests. These are not presented as new Sales feature failures.

Docs updated: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md and this test record. No new root documentation file.
