# Raw punch import and daily In/Out review — 3 December 2026

## Scope and approval

The user supplied Recognition_attendance.xlsx as a format sample, confirmed future punches use the exact same layout,
and asked for duplicate/missing-label handling, scoped access and improved UI without overwriting existing work.
They approved one nullable Punch.direction field (IN / OUT / UNKNOWN; null reserved for existing timestamp-only
history). They subsequently selected first In / last Out from labelled punches, with unclear days flagged, and rejected
the earlier text-heavy review. No new library or second punch store was added.

The source was inspected read-only: 26,939 raw rows over 26–31 October 2026, 2,401 source employee IDs. Its SHA-256
remains b55f1a238958309d4e041da08999064a5830a3d126e715b946402d109bc78a73. Actual importer preview read all 26,939
rows. No source ID matched the local demo employee records, so all were correctly left out (no real raw punches were
committed). The source workbook and its names/codes were not copied into committed fixtures or documentation.

## Behaviour

- Recognition Logs columns S.No, Employee ID, Employee Name, Company, Device Name, Date, Time and Attendance Type
  work without mapping/renaming. Code/time/device/direction drive ingestion; the employee master determines identity,
  legal-placement scope and timezone. File Company/name text does not confer authority or move an employee.
- Preview and complete review Excel do not save punches. Commit revalidates scope, exact duplicates, conflicting
  evidence, locks and the review fingerprint. Fingerprints include the derived daily evidence. Existing raw rows are
  never overwritten, including old null-direction evidence and unplaced legacy rows.
- Exact duplicates (including former employee-code aliases) are skipped; different directions/devices/ownership at one
  employee/instant are blocked. Conflicting duplicates within the same file block all those rows. Concurrent imports
  serialize and cannot double-insert. Numeric vendor direction codes require a future explicit mapping.
- Blank labels become UNKNOWN. Labelled dates need complete alternating In/Out evidence after repeated near taps;
  unclear sequences produce missed-punch review without worked time/OT pairing. Existing null-only historical
  calculation stays intact. Existing regularization, HR corrections, leave and payroll rules remain authoritative.
- Daily preview reuses attendance shift/work-date ownership. It shows observed first labelled In and last labelled Out,
  even when an incomplete pair prevents worked hours. Night Out remains on its owning shift date with +1d; out-of-window
  punches remain visible as Unassigned/Needs review. Worked hours use the configured shift break, not a salary/pay claim.
- Daily search, review-only filter and 50-row pagination stay within the same scope. Punch evidence expands in place
  (first 100 with total disclosed); complete Excel contains daily summaries and every masked source-row diagnostic.
- Unknown employee codes are left out, with no guessed timezone. Scoped operators cannot distinguish outside employees
  from unknown codes, and their preview/Excel hides identity, device and time values. Legacy unplaced-code lists require
  whole-group View and linking requires whole-group Edit. Upload history is own-source only unless group-wide View.
- Raw import survives a subsequent calculation failure. Its result and Earlier uploads offer explicit scoped retry,
  requiring Edit for every matched employee and reusing existing raw rows; retry never imports again or changes locked
  attendance. Automatic durable background retry is still deferred.

## Design and browser evidence

The initial import review was replaced with daily In/Out as the primary view: compact charcoal gradient summary,
readable desktop table, phone daily rows, source issues in their own tab, and a single gold import action. Shared
protected drawers retain the discard guard. No durable design-system/token changes were made.

Before and after 1440/390 screenshots were captured and reviewed against .claude/agents/ui-critic.md. Initial pending
text and phone density were fixed; after the user's rejection the daily view received a fresh full visual review.
The final reviewer disposition was ship for the bounded extension across ten supplied daily/source/evidence/filter/
loading screenshots, with no material findings. This is visual evidence, not an independent security certification.
The read-only documenter confirmed the existing token-based Warm Editorial world; no PRODUCT.md/DESIGN.md files were
present and no new design-system files were invented. Loading controls were aligned with the final daily structure.

Browser controls tested with synthetic data only: preview, matched In/Out display, unknown label warning, daily filter,
evidence expansion at both widths, source tab, complete Excel, actual four-punch import, result, and discard/keep editing.
No horizontal document overflow or console errors were recorded. Temporary captures/action logs are in
/tmp/hrms-punch-import-20261203/. Production data, device configuration and the worker were not activated.

## Verification record

- Initial affected regression: 12/12 tests across three files passed.
- Daily and import/access/report regression: 21/21 tests across four files passed; subsequent final suite includes an
  additional labelled overnight/out-of-window case.
- An intermediate full suite passed 526/527: the failure was an existing raw-export column-position assertion after
  inserting Direction in the middle. Direction was moved to the end, preserving existing columns; the affected report
  regression then passed. An earlier parallel run timed out under shared-machine load and was stopped; final heavy
  checks run sequentially with a larger test timeout, without weakening stored test assertions.
- Latest API tracker: 480 documented APIs, each with Scope. Latest data-access check: 204 classified readers.
- Frontend lint: no errors; existing HodDialogs.tsx:62 Fast Refresh warning.
- Migration 20261203043824_raw_punch_direction contains only the approved enum/nullable column. Existing pending local
  payroll-loan migrations were also applied by normal migrate-dev history; they were not edited.

Final suite/typecheck/build and synthetic-session cleanup results are appended below after completion.

## Limits retained

10 MB / 50,000 raw rows / 62 days per file. Original-file archival and durable per-row diagnostics require a retention
contract/schema. Kent automatic delivery, authenticated device/plant mapping, heartbeat/device health and cross-plant
checks still need IT's protocol. No imaginary direction labels, manufacturer/device ownership, attendance defaults or
payroll recoveries were invented. Nothing was deployed or committed by this task.

## Final results

- Full suite: **529/529 tests, 100/100 files passed** (`final-suite.log`, sequential run with testTimeout 120000).
- `npm run typecheck`: passed (`final-types.log`).
- `npm run build`: passed (`final-build.log`); existing large-bundle warning remains.
- Frontend lint: passed with the existing HodDialogs Fast Refresh warning; no new errors.
- API tracker: passed, **480 APIs**. Data access: passed, **204 readers**. `git diff --check`: passed.
- Daily browser review: no document overflow or console errors at 1440/390. Daily table/phone rows, labelled In/Out,
  evidence expansion, review-only filter, source tab, complete Excel and discard guard passed. Earlier uploads'
  recalculation control also passed against the real API (`retry-control.json`). Fresh visual reviewer: ship for the
  bounded extension, no material findings; final read-only documenter: no durable system/token changes needed.
- Removed the guarded synthetic preview account, role, upload history, four synthetic raw punches and derived days.
  Cleanup refused unexpected fixture edits by design; the guard passed. The source workbook hash was rechecked and
  unchanged. Existing company/plant/department records and other work were preserved.
- Branch verified `hrms-new`; code remains uncommitted and undeployed for user review.
