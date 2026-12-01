# Movement Sales filters — 2026-11-30

Extended recorded joiners/leavers with optional Sales / Non-sales / Not classified filtering. List events, summaries
and workbook share the filter inside Employee Directory View scope. The workbook adds the current classification;
it does not claim historical Sales status. Dashboard movement links preserve the group and retain complete-slice
Directory permission checks. Failed movement refreshes no longer present cached results as current.

Checks: typecheck, frontend lint, build, API tracker and data-access checks passed. Completed full run: 431 tests;
a separately added focused movement Sales integration test passed (scoped rows/totals/workbook and outside-company
empty result). The full run did not include that newly added file or later concurrent additions.

Visual verification remains pending: the capture attempt initially opened the wrong view, and the corrected attempt
reached sign-in because the synthetic session was invalidated. Those captures are not movement-page evidence.
Do not claim a completed desktop/phone review. Concurrent pending-document and payroll-variance work was observed
and left untouched. Earlier audit notes describe previous stages and do not verify these new concurrent features.

Docs updated: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md, the analytics audit and this record.
