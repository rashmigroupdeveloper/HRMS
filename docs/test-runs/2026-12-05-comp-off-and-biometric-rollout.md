# Comp-off and biometric rollout checks — 2026-12-05

## Comp-off UI

The employee calendar returned immediately when the attendance month was locked, hiding every day action. Comp-off is a leave credit and does not alter that attendance record. The lock now gates regularization and shift-change actions independently, while eligible weekly-off/holiday claims keep the existing date, hours and duplicate-claim rules. The locked-day message explains this distinction.

Before/after screenshots were reviewed at 1440px and 390px using the real MyAttendance/MonthCalendar/CompOffDialog components with a synthetic locked holiday and seeded query cache. Before, the claim action was absent. After, the action was visible and opened the claim dialog with the correct day and earned credit. Cancelled without sending. Expired (31 days), insufficient hours and already-claimed fixtures did not show a claim action; an eligible unlocked fixture still did. Day-specific attendance correction/shift actions remained absent on the locked fixture. Preview entry files were removed after inspection.

Extended the existing comp-off regression to claim and approve under a real test-database lock, assert the entire saved attendance row remains identical, verify the lock remains in place, and check the leave credit and expiry as before. Only the synthetic lock created by the test is released in its cleanup.

## Biometric source verification

Read the user-supplied Recognition attendance workbook with the application's typed Excel reader. The original file was not edited or imported. Structural aggregates and the source checksum are retained in ignored `private/comp-off-verification/`; no employee names, codes or source rows are copied into repository documentation or tests.

The export uses supported Recognition Logs headers and contains both explicit In/Out labels and missing labels. Blank-only and mixed-label calendar-day groups require review. Calendar-day grouping is a source-quality check, not shift ownership or payable attendance. Supported headers do not establish employee-code matches, correct time zones or payroll readiness.

To exercise the application parser, two representative source patterns were anonymized in memory and previewed against a synthetic employee, date and schedule in the isolated `_test` database. Source times and direction values were preserved. A complete labelled pair produced worked-time preview; missing labels produced a review reason and no confirmed worked minutes. Punch and upload row counts were unchanged before/after preview. Synthetic fixture setup writes occurred only in the isolated test database. No real employee punch, attendance, payroll or payment record was changed.

Before first payroll, HR/IT must resolve the missing device directions and incomplete daily sequences, confirm code/time-zone/shift mapping, and reconcile expected hours for the affected employees. Do not infer In/Out from timestamp order. README and BACKLOG record this remaining rollout requirement.

## Payroll warning navigation

Confirmed the existing local changes in PayrollRunPage: **Review N warnings** is grouped beside submission, opens/focuses/scrolls Checks, and the mobile tab grid keeps Checks visible. Compact mobile warnings and desktop table use the same acknowledgement behavior. No additional payroll change was needed. See the separate payroll warning visibility report for rendered verification.

## Checks

- Focused comp-off, punch import and attendance lock suites: **3 files, 24 tests passed**, exit 0.
- Root typecheck and production build passed; build retains the existing large-chunk warning.
- Frontend lint passed with the existing `HodDialogs.tsx` Fast Refresh warning.
- API tracker passed for 499 endpoints; data-access check passed for 223 repository functions. `git diff --check` passed.
- Full suite: **109 files, 577 tests passed**, exit 0 in 125.57 seconds, on the isolated `_test` database. Test output retains the PostgreSQL client concurrency deprecation warning. Ignored logs are under `private/comp-off-verification/`.

Updated README, BACKLOG and this verification record. No production API/schema/business-rule changes. Existing unrelated LOI, payroll, home and company-simulation work was preserved.
