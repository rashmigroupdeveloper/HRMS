# Historical payroll taxable pay · 9 December 2026

## Authenticated end-to-end check

Used the local browser and API against an isolated test database. The fixture was a completed synthetic June salary
payment. A scoped payroll reporting role downloaded the Q2 TDS workbook. A separate Organization Edit role changed the
salary component from taxable HRA to non-taxable with no HRA role. The reporting role downloaded the workbook again.

Both downloads had the same employee row, payroll month, salary payment date, ₹60,000 taxable pay, and ₹1,700 TDS.
The component edit succeeded. No bank payment or government submission was made.

## Regression coverage

Integration tests calculate and approve payroll, compare the quarterly and annual workbooks before and after the
component edit, and check the employee's historical month and the projections for future months. They also cover a
legacy earning without a tax snapshot and a pending submission lacking snapshots. For legacy reports, the taxable
amount is blank and the original withholding remains visible. A worksheet that needs unverified history requires
verified opening figures. A reviewed manual TDS input is available for the pay run. Approved rows are never backfilled
from the current component.

The migration adds two nullable columns and contains no data update. It was applied to the local app database and to
the test database.

On a fresh isolated database, 60 focused tests passed across six test files, including the attendance backfill case.
Typecheck, build, API tracker and data-access checks passed. Frontend lint passed with the existing Fast Refresh
warning in `HodDialogs.tsx`.

The shared database run was stopped after its attendance backfill timed out. On a clean disposable database, the
full run finished with 640 passing tests. The existing `mail-delivery.test.ts` initialization failure
(`employeeCodeSchema` undefined) skipped its five tests. Attendance passed in the clean full run.
