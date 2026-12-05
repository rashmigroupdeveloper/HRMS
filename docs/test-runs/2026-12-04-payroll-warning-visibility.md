# Payroll warning visibility — 2026-12-04

## User-reported baseline

The user tested build `70653d3` in Chromium at desktop and 390px with company-scoped operator, reviewer and view-only logins. They reported matching final figures, Excel register and issued PDF; working bulk acknowledgement and independent approval; and salary/download masking for view-only access. These are the user's observations, not a newly repeated financial end-to-end run.

The three reported usability defects were an ambiguous “0 To check” metric despite four submission-blocking warnings, Checks hidden in the phone's horizontal tab bar with explanations requiring table scrolling, and an arrow-only next-run shortcut.

## Changes

- Renamed the summary metric to **People to review**, reflecting its existing employee count. Its source includes unclear attendance, absence throughout the period and pay not worked out. Unacknowledged warnings remain a separate server count.
- Added **Review N warnings** beside **Send for approval** for editable drafts with open warnings. The shortcut opens Checks, moves keyboard focus to its tab and scrolls it into view. Server `canSend` and blocker checks remain authoritative.
- Run tabs use a two-row grid on phones and a single row at larger widths. Every regular/settlement section fits without hiding Checks behind a swipe.
- Phone warnings use compact stacked records with employee identity, complete warning explanation, acknowledgement and accessible selection controls. Desktop retains its table. Both use the existing selection, filtering and acknowledgement logic; the actor's own pay remains excluded. The loading skeleton follows the same responsive layout.
- Dashboard shortcut visibly says **Open next run**, keeping the existing target selection. Its skeleton uses the same label and geometry.

## Rendered verification

Before changes, inspected the actual Payroll dashboard and a historical run at 1440px and 390px. The existing historical-classification refusal was preserved.

After changes, used a temporary preview rendering the actual PayrollRunPage, RunChecks, PayrollDesk and skeleton components with a seeded query cache and synthetic people/amounts. At 390px, confirmed all five regular-run tabs fit, document width equals viewport width (390px), and the warning shortcut scrolls/focuses Checks. Full long warning explanations fit vertically without horizontal scrolling. Bulk selection picked three eligible warnings, excluded the fourth person's own pay, and opened the three-item acknowledgement dialog; cancelled without submission. Warning-type filtering cleared the selection and showed only the matching item. A view-only fixture hid salary values, downloads and acknowledgement controls. This fixture verifies rendering, not server authorization.

Inspected loaded and loading layouts at 1440px and 390px. The dashboard label fits on a phone; headings, labels and skeleton fields remain consistent. Rechecked the actual application run and its historical-classification error after the UI changes. Removed preview entry files and closed its browser tab. No live payroll was computed, acknowledged, submitted, approved or paid during this pass.

## Automated checks

- `npm run typecheck`: passed.
- `npm run build`: passed (existing large-chunk warning).
- `npm run lint -w frontend`: passed (existing `HodDialogs.tsx` Fast Refresh warning).
- `npm run check:api-tracker`: passed, 499 documented APIs.
- `npm run check:data-access`: passed, 223 repository functions.
- `npm run test`: **109 files, 577 tests passed**, exit 0 in 201.08 seconds against the isolated local `_test` database, preserving all existing test data.
- `git diff --check`: passed.

Logs are in ignored `private/payroll-warning-verification/`. An initial build encountered the temporary synthetic preview's deliberately partial fixtures while they were still present; removing the preview and rerunning root typecheck/build produced clean passes. The test suite retains PostgreSQL client concurrency deprecation warnings.

## Documentation and scope

Updated README's payroll navigation explanation and this verification record. No API, schema, authorization, payroll calculation or approval-rule change; existing API tracker entries and backend rules remain accurate. Prior LOI/home changes in the worktree were preserved.
