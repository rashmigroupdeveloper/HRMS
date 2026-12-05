# Ignore Unknown taps during In/Out calculation — 2026-12-05

## User decision and behavior

The user explicitly chose: ignore Unknown taps, calculate from valid explicit In/Out pairs, and follow the existing missed-punch rule if no valid pair remains. This supersedes the earlier rule where an Unknown could invalidate an otherwise complete labelled sequence.

The shared attendance engine now filters Unknown taps before labelled boundary validation and near-repeat handling. It uses the surviving first In and final Out with the existing shift, break, full/half-day and lateness rules. Explicit malformed sequences still require review; this change does not invent missing counterparts or alter first-to-last worked-time semantics. Unknown-only working days remain MISSED_PUNCH with zero worked minutes. Weekly offs/holidays, approved covers and HR corrections retain their existing precedence.

Night/morning hand-over filters Unknown taps before assigning explicit Out taps to the ending shift and In taps to the starting shift. Unknown taps retain their nearest-shift raw ownership and stay in history, drill-down, punch counts and source review. They never acquire a direction. Entirely null-direction historical evidence keeps the existing timestamp-only behavior; null cannot complete a new labelled sequence.

Import preview and review export use the same engine. A valid labelled sequence with Unknown taps shows calculated minutes and no daily sequence error. A day without a valid sequence stays in Needs review with no confirmed preview minutes. Source notes explain that Unknown taps are retained and ignored. Duplicate/conflict/scope validation remains intact.

## Verification

- Focused import, hand-over, attendance-lock, timestamp-file and comp-off suites: 4 files, 36 tests passed, exit 0 before adding the dedicated old-snapshot lock regression.
- New cases cover Unknown taps before/between/after a valid pair, Unknown-only evidence, each missing counterpart, malformed explicit labels, and near-repeat handling with intervening Unknown taps. They compare read-only preview, imported attendance, worked/late/early minutes and retained raw directions/counts.
- Extended both repeated In/Out night/morning hand-over cases to include Unknown evidence between the valid Out/In boundary.
- Added a pre-policy locked MISSED_PUNCH snapshot test. Recompute must preserve the entire locked saved row; only after explicitly reopening the synthetic test period can recompute produce the new valid-pair result. Raw Unknown evidence stays unchanged.
- Root typecheck and backend/frontend production build passed. Build retains the existing large-chunk warning.
- Frontend lint passed with the existing `HodDialogs.tsx` Fast Refresh warning. Data-access check passed for 223 repository functions; API tracker passed for 499 endpoints. `git diff --check` passed.
- Full suite: **109 files, 584 tests passed**, exit 0, including the dedicated old-snapshot lock regression. PostgreSQL client concurrency deprecation warnings remain. Logs are in ignored `private/unknown-punch-verification/`.

## Application and scope

No real source workbook, employee attendance, payroll or payment was imported, corrected, unlocked or recalculated. The new rule applies to new imports and subsequent calculations of open dates. Saved open results may need an explicit authorized recalculation; locked saved rows and final payroll are not silently backfilled. No migration or new API is needed.

Existing data scope is unchanged: previews/exports/imports require per-row Attendance setup Edit at legal placement; recalculation requires authority over every matched employee. Raw day drill-down keeps its employee scope. No additional data is exposed.

Updated CLAUDE.md, README.md, BACKLOG.md and API_TRACKER.md in the same change. Earlier test-run notes remain historical records of the policy then in force. No frontend layout changed.
