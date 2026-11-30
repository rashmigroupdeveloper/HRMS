# Organisation dashboard access — 2026-11-30

Local changes on `hrms-new`; not deployed. No models, migrations, libraries or real staff assignments changed.

## Decisions and implementation

The user confirmed that Master workforce information follows the selected active role, and that they will configure
business role holders and coverage directly on the server. Payroll Admin and HR Head are configurable roles, not code
conditions. Master remains an account-pinned technical capability; it does not grant workforce or salary access.
Existing Roles & access controls retain their ordinary active-role permission requirements.

- Whole-company Directory View or Payroll View provides company cards and company → department drill-down.
- All covered departments includes valid partial Directory scope alongside whole-company scope. Partial Payroll
  grants cannot combine into company access. Company-less plant/department grants resolve actual placements.
- Appointment-only department view and My department exclude the HOD and cannot widen under an active Super Admin.
- Employment, workforce, joining type, grade and designation counts reconcile with headcount. Gender requires
  Directory and Personal details access to every counted row. Missing classifications remain explicit.
- Master board and Excel export now use the ordinary scoped service. Removed the installation-wide bypass.
- People/movement links require coverage of the complete counted slice. Overview total links without a company
  filter are hidden because the destination directory could include additional partial-company records.
- Excel export follows the same scope/view. Loading skeletons match the responsive board; failed refreshes clear
  stale counts and offer recovery. Phone controls wrap and summaries can expand; Master tabs wrap at phone widths.

## Verification

All required commands completed successfully:

- `npm run typecheck`
- `npm run lint -w frontend` (existing HodDialogs Fast Refresh warning)
- `npm run build` (existing large-chunk advisory)
- `npm run check:api-tracker` — 359 APIs documented
- `npm run check:data-access` — 154 repository functions, 45 watched tables
- `npm run test` — 428 tests in 74 files
- `git diff --check`

Focused access tests: 17 tests across organisation-board and master-controls suites. Actual Excel workbook rows and
Total were loaded and checked. Cases cover partial scope, inactive broader roles, unrelated company/plant denial,
HOD-only scope under Super Admin, Master without workforce grants, and matching scoped exports.

Authenticated Chrome checks ran through the real API and isolated `_test` database with synthetic North/South Works
fixtures, not production employees. At 1440 and 390 px: company drill-down and department names, overview/table,
expanded classifications, Payroll privacy and denied company 404, HOD total excluding self, Master active-role scope,
Super Admin broad company access, loading and forced error recovery. No horizontal document overflow or console
errors in the final matrix. A targeted final browser check verified the unfiltered total link is hidden and the
selected-company link carries the correct company filter. The full suite ran before the synthetic Master preview to avoid reserved-email conflicts.
No mail worker or SMTP ran. Preview session/email were cleaned up after checks; test records were not wiped.

## Screenshot review

Before/after at 1440/390 and loading states were reviewed against `.claude/agents/ui-critic.md`. The old phone chip
strip overflowed and all summary classifications pushed department/company rows too far down; the controls now wrap
and the phone summary expands on demand. The old Master five-tab row also overflowed; it now wraps.
Final inspection also covered 768 px. No clipped text, overlapping controls, broken images or document overflow seen.

Automated design inspection reports two intentional/non-actionable findings, not a clean detector pass:

- Active Workforce nav contrast is a probe false positive: it ignores the absolute charcoal `.nav-active-surface`
  behind the cream label. Screenshot confirms cream-on-charcoal; no white-on-white text renders.
- The inherited `shadow-card` token exceeds the detector's generic opacity threshold. Warm Editorial explicitly
  requires soft shadows and rounded cream/charcoal surfaces; this task preserves that established token.
- Its small-type warning counts 12 px auxiliary captions/percentages and compact controls. Visible working labels
  remain at least 12 px as required by the project; main row labels use 14 px. Phone targets are at least 36 px.

Evidence during this run: `/tmp/hrms-org-access-20261130/` contains logs, browser-results.json and before/after screenshots.
These are local temporary evidence, not committed production datasets. Browser export download was not separately
clicked; export authorization and workbook content were tested through the backend.

## Configuration and limits

The user will set actual holders and company/plant/department coverage in Roles & access on the server. No fixed
Master business role or predetermined staff mapping is required. No production permissions were changed here.
Counts use current placements and this month's recorded joins/leavers, not historical attrition or payroll costs.
The unfinished technical Master controls/recovery integrations remain listed in BACKLOG item 34; this slice does not
claim they are implemented or that production activation/deployment has been verified.

Docs updated: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md, and this test record.
