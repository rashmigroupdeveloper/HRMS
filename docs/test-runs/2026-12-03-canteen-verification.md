# Canteen import and payroll verification — 3 December 2026

The user approved the schema and controls in `2026-12-03-canteen-design.md`. Work is on `hrms-new`.
Existing and concurrent attendance/payroll changes were preserved. No real source bookings were imported and no
production payroll was changed. The original workbook still has SHA-256
`b1306fa164df0aa4c832cfbb3618cb4df29c251aa721e2d0ac675fb9b57f8d71`.

## Implemented behaviour

- Original 18-column XLSX intake, preview, complete masked review export and retained original download.
  Invalid/outside-scope rows are excluded. Missing actual prices remain reviewable evidence. Exact rows skip;
  cross-file matching evidence needs an explicit separate-booking reason. Commit rechecks its preview under a lock.
- Dated immutable shared/company/department policies: full actual cost, percentage discount, or Free. Super Admin
  or verified Master needs whole-company/group Canteen Edit; ordinary scoped operators cannot change policy.
  Legal placement at consumption determines access and policy. Source department/company names and OUMIS do not.
- Reasoned non-self price corrections retain original values. Charge release freezes cost, policy and amount.
  Ready selection covers matching pages in reviewed batches up to 2,000. Stale release, correction, policy and void
  controls refuse changed records. A stale void cannot affect a newer charge revision.
- Payroll reserves each positive source once, aggregates it as a deduction, preserves it on historical arrears
  calculations, refuses manual component conflicts and retains the existing aggregate deduction hold. Zero-charge
  meals remain visible. Unreleased usage produces the ordinary acknowledged CANTEEN_PENDING warning.
- Draft charge void requires whole-company Payroll Edit when linked, clears computed person lines and acknowledgements,
  and releases its source. Sending/finalization prevents later voids. Draft writers authorize before locking and
  re-read status after waiting. Company transfers must resolve source-company usage and deductions first.

## Automated evidence

The initial combined run passed **543 tests in 102 files**. After adding the stale-void guard and strengthening
export assertions, the four focused Canteen/payroll people/approval/deduction files passed **26 tests**.
These cover actual-cost versus item-price charging, paise rounding, missing prices, Free/off policy semantics,
scoped and read-only access, no preview writes, repeat and cross-file duplicates, original byte preservation,
masked review export, stale price/policy/charge decisions, frozen released amounts, multi-page ready selection,
repeated payroll computation, historical source inputs, manual conflicts, OVER_HALF, sent-run protection,
draft invalidation, reservation release, pending warnings and transfer readiness.

Final repository checks are recorded below after their sequential run. Intermediate compilation was stopped when
other work in the shared workspace ran multiple compilers/tests concurrently; that interruption is not a passing check.

## Rendered and interactive evidence

All preview identities and transactions are synthetic. Browser checks exercised policy saving, verified price entry,
charge review/release, a two-booking import, repeat preview, full register export, retained-original download and the
unsaved-change guard. Downloaded workbooks had the expected XLSX type; source review showed repeats and excluded rows
separately. Screenshots and browser matrices are under `/tmp/hrms-canteen-20261203/`.

Desktop 1440 px and phone 390 px captures cover loaded/loading register, filters, policy, details, release, import review
and retained imports. No document-width overflow or runtime exceptions were recorded. The settled release shows the
actual selected count, known cost, employee charges and individual amounts. Phone policy reference and correction
evidence fields were measured reachable above their fixed footers.

The independent visual review first requested settled release captures, then identified three density fixes. Its
verdict pass scored all three resolved: one-row phone actions, compact shared totals and a shorter import review.
An independent read-only documentation review confirmed the incumbent Warm Editorial system; no durable design/token
change was needed. Skeleton row geometry was subsequently aligned with the real heading/actions and three-line
employee/meal layout; final loading captures are checked separately.

## Local activation and boundaries

The approved canteen migration is applied locally. Normal migration execution also applied the existing pending
loan-approval-chain migration; its SQL was not edited. No production deployment was performed.
HR still configures real policy references, a deduction component and role assignments before operational use.
No recovery rate, employee acceptance, statutory rate or perquisite valuation is invented by this feature.
The design proposal retains the official research references and the legal implementation boundary.

## Final checks

| Check | Result |
|---|---|
| `npm run typecheck` | Passed, backend/scripts and frontend |
| `npm run lint -w frontend` | Passed; existing HodDialogs Fast Refresh warning |
| `npm run build` | Passed; existing large JavaScript chunk warning |
| `npm run check:api-tracker` | Passed: 493 APIs, all with scopes |
| `npm run check:data-access` | Passed: 214 checked repository functions, 56 watched tables |
| `npm run test -- --testTimeout=120000` | Passed: 553 tests in 103 files; final shared workspace |
| `git diff --check` | Passed |

Typecheck, build and the final full suite ran sequentially after other checks stopped. Final logs are
`final-types.log`, `final-build.log`, `final-full-tests.log`, `lint.log`, `tracker.log` and `access.log` under the
preview directory above. Test output retains the existing pg concurrent-query deprecation warning.

The final loading capture was taken after role/setup resolution, while only the list response was paused. Both
Write-action skeleton branches and the three-line row geometry were reviewed. Final browser matrices record no
overflow or runtime exceptions; the independent documenter confirmed continuity after that last change.

### Verified flow

| Boundary | Evidence |
|---|---|
| UI → typed Canteen API | Browser exercised policy save, price correction, release, import and exports |
| API → scoped data | Outside-company/read-only/non-self integration cases; saved legal placements |
| Evidence → payroll | Recompute, historical input, deduction-limit, reservation and sent-run tests |
| Saved data → UI | Final synthetic register showed persisted values and correct ready/released states |

The temporary preview operator, sessions and its isolated Super Admin role were removed. Synthetic canteen company
and booking records were retained because they include another operator's review work; that work was not discarded.
The API/frontend were restarted for final verification, with no background worker started.

Docs maintained: `CLAUDE.md`, `README.md`, `BACKLOG.md`, `API_TRACKER.md`, the approved canteen design proposal and this
verification record. No durable design-system/token change or new dependency was introduced.
