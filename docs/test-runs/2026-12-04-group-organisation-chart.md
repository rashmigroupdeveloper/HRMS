# Group organisation chart — 2026-12-04

## Scope and behaviour

People → Org chart now loads the current group in one request. Saved primary reporting-manager relationships determine
placement across companies; designation, legal employer, OUMIS and functional manager do not create reporting edges.
An executive or manager may report directly to the CEO. Every card shows its legal-company code, with the company
name available on the badge and colleague detail. No employee relationships, schema, role grants or libraries changed.

The existing `employees.orgChart` API returns the group forest rather than a capped neighbourhood. The response uses
only the existing group-wide directory fields, and full-profile links retain their own access checks. The service
builds safe parent connections and bottom-up counts without a depth cap. All members of a reporting loop are detached
and labelled for display; an unavailable/exited manager is labelled. Saved manager relationships remain untouched.

On desktop, small top-level teams use connected columns; wide/deeper teams use indented branches. Phone uses compact
indented branches within a scrollable chart. Teams expand in batches of 30, with Show more and automatic inclusion of
a focused descendant beyond that batch. Search reuses the loaded group and opens the complete ancestor path. Company
highlighting never removes other-company managers. Isolated people appear under No reporting manager, automatically
open when there are no connected reporting lines. No title is assumed to identify the group head.

## Automated verification

- Focused run: `npm run test -w backend -- tests/data-access-org-chart.test.ts tests/data-access-employees.test.ts`:
  **12 tests passed**, including cross-company ancestry, directory-only visibility outside role scope, 205 direct
  reports, a path deeper than 15, unavailable managers, loops, leaver exclusion and no mutation by chart reads.
- Initial `npm run typecheck`: passed after the group API, chart, skeleton and regression-test changes. Later layout,
  loading and focus refinements require the final rerun recorded below.
- `npm run check:data-access`: passed after the repository edit and again before completion.
- `npm run check:api-tracker`: passed, 493 documented APIs, after the documentation update.
- Frontend lint initially passed with one pre-existing warning in `HodDialogs.tsx`; the temporary screenshot fixture
  briefly introduced its own Fast Refresh warning and was removed after review.
- `git diff --check`: passed.
- Full `npm run test`: attempted; five attendance/settlement tests failed during severe host load (first file took
  415 seconds). The run was stopped before final failure diagnostics. These results do not establish a regression
  caused by the chart, nor a clean full suite.
- Initial build compiled the backend; frontend compilation was stopped during host overload. A concurrent final
  typecheck was also stopped. Host load average exceeded 130 and browser requests repeatedly timed out.

## Screenshot and interaction review

Reviewed before screenshots at 1440 × 900 and 390 × 844 against `.claude/agents/ui-critic.md`: the existing chart showed
one disconnected user in a mostly empty canvas, without a company label. Preserve the warm palette and compact controls;
replace the single-person default and make company identity visible.

Reviewed the changed app's group count, isolated-person list and company cards. The local app held ten current sample
employees without reporting managers; no real reporting assignments were invented to make the chart look populated.
A temporary browser fixture used 43 synthetic people with CEO → executive → manager, a business head, mixed RML/RDL
teams, missing manager and loop examples. It used the actual chart component with cached synthetic query data, leaving
saved employees untouched. The fixture and its HTML entry were removed after review.

Observed interactions: expand an executive's team to a manager in another company; search for the 34th report beyond
the visible batch and open its ancestor chain; preserve RDL managers when highlighting RML; show the empty-state
message and loading placeholders. A phone DOM check reported viewport width 390 and document width 390 (no page-wide
overflow). Deep branches scroll inside the chart. Desktop screenshot review led to connected top-level columns instead
of wasting the available width. Phone screenshots confirmed company badges and legible compact cards. The final
loading-layout/focus-resize refinements could not receive another browser pass because the browser tool repeatedly timed out. Full screen, final retry behaviour and keyboard traversal were not verified end to end.

## Final command results

- Final `GOMAXPROCS=2 npm run typecheck`: **passed** (exit 0), after all chart and skeleton refinements and removal of the fixture.
- Final `GOMAXPROCS=2 npm run lint -w frontend`: **passed**, one pre-existing Fast Refresh warning in `HodDialogs.tsx`.
- Final frontend typecheck after the capability-visibility refinement: **passed** (exit 0).
- Final whole-repository build after that refinement: **passed** (exit 0; existing large-chunk warning).
- Full-suite retry completed: **568 passed, 1 failed**. The sole failure was `comp-off.test.ts` → “a claim approved
  late still leaves 30 days to use it”, a 30-second timeout. All organisation-chart tests passed in that run.
- Isolated `comp-off.test.ts` retry: **6 tests passed** in 27 seconds, without changes to that module or its test.
- Last full-suite attempt, with no overlapping compiler jobs: stopped after two more 30-second comp-off timeouts
  while host load average rose above 160. This run did not finish; no clean full-suite result is claimed. The stable
  full-suite rerun remains in `BACKLOG.md`. No comp-off code or timeout limits were changed to mask the failure.
- Final `check:data-access`, `check:api-tracker`, frontend lint and `git diff --check`: **passed**, with the same existing
  lint warning. The broad-suite limitation does not change the focused 12-test chart/employee pass or the successful
  final typecheck/build.

A fresh browser tab recovered after host load dropped. Final app screenshots at 1440 × 900 and 390 × 844 were
reviewed: group list/company badges, search, company highlighting and Show whole group worked. The focused phone
card remained entirely in the viewport; DOM viewport/document widths were both 390. Colleague details displayed the
full legal company and existing work fields. An attempted Full screen click did not visibly enter full screen in
the in-app browser. The control is conditional on browser-reported Fullscreen API support; native entry/exit remains
unverified. The earlier timeout limitation applies to the final synthetic loading/deep-focus-resize fixture pass,
not the recovered final real-app review.
