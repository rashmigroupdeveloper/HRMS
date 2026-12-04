# Canteen payroll and legal-employer payslips — 2026-12-04

## Scope

Completed the canteen payroll/payslip follow-through on `hrms-new`, preserving concurrent work. No schema,
migration or dependency additions. Payroll and PF remain with the legal employer. The user's clarified example
is explicit: legal RML plus an RDL cost centre/OUMIS still prints RML on the payslip. Working allocation does
not change the employee code. Existing payslip department layout is unchanged.

## Behaviour verified

- Saved payroll lines supply the named canteen deduction and net pay. A retained actual cost of ₹135 with
  40% company support produces ₹81 recovery; the workbook's subsidised item-price reference is not the basis.
- Recomputing does not duplicate the recovery. Free usage creates no positive deduction. Pausing a policy
  after release does not rewrite frozen charges. Later template/policy changes do not rewrite stored PDFs.
- New payslip PDFs require exactly one Earnings and deductions block and a Net pay field. Incomplete drafts
  remain saveable; preview/release refuses them. Template `ready` still describes letterhead readiness.
- Tests allocate two legally RML employees to one RDL cost centre and two RDL OUMIS departments. Payslip
  data and generated PDF keep RML. RDL-only payroll scope cannot open the RML payslip.
- Canteen policies still use legal company/department. Master policy access follows its active role's
  authorised scope; partial/read-only scopes cannot write policies.

## UI and PDF review

Policy controls automatically load the selected scope, identify inherited rules, show the actual payroll/payslip
deduction label, distinguish Free from Off, and protect unsaved drafts when changing scope. Saved-version checks
remain intact. Desktop 1440px and phone 390px browser captures covered company, department and shared policies,
dirty-scope confirmation, free meals and paused recovery. No overflow or runtime errors were observed.
Independent visual reviews returned ship; no further design-system changes were needed.

Artifacts: `/tmp/hrms-canteen-payslips-20261203/` contains before/after screenshots, `ui-checks.json`, command logs,
and synthetic `canteen-salary-slip.pdf` / `free-meal-salary-slip.pdf`. Rendered PDF inspected: RML header, ₹81
deduction and ₹99,919 net pay. Free-meal PDF has zero deduction and ₹100,000 net pay. Synthetic QA app fixtures
created for this slice were removed; earlier reviewed fixtures belonging to other work were retained. The real
source workbook was not imported or modified.

## Checks

- Focused payslip/branding/canteen checks: 10 tests passed before the RML/RDL clarification.
- Focused RML/RDL regression: 2 tests passed after the clarification.
- Earlier full check for this slice: typecheck/build passed; 555 tests across 104 files passed.
- Final current-worktree typecheck and production build passed. Build retains the existing >500kB chunk warning.
- Frontend lint passed with the existing `HodDialogs.tsx` Fast Refresh warning.
- API tracker passed (493 APIs); data-access check passed (214 functions, 56 watched tables); `git diff --check` passed.
- Final full run: 107 files passed; `retired-masters.test.ts` failed during fixture creation because a random company
  code collided with an existing retained test record (`companies_code_key`). Result: 565 passed, one failed and
  three skipped. No payslip/canteen failure occurred. Reran only that affected file: all four tests passed in 2.44s.
  The full run itself is recorded as failed, not relabelled green; no production logic or unrelated tests were
  changed to hide the collision. Full run log: `legal-final-full-tests.log`; rerun: `legal-final-collision-rerun.log`.

Docs updated: `CLAUDE.md`, `README.md`, `BACKLOG.md`, `API_TRACKER.md` and this record.
