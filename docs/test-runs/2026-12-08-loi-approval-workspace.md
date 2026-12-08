# LOI approval workspace — 8 December 2026

## Scope and rules

Implemented the usability findings from the independent LOI review within the existing Crextio / Warm Editorial styling. No approval authority, schema model/field, online-acceptance gate, production account or letter-sending rule changed. No production migration or deployment was performed.

Home decisions open the dedicated hiring workspace with the candidate selected. Raised/history requests retain candidate identity and approval history; candidate-record links require server-evaluated Onboarding View at the subject placement. Generic hiring drawers offer the full review workspace instead of recording decisions without employment facts.

The scoped candidate list now includes only latest-review status, held reason and zero-based current stage. Counts, attention/review/ready filters and rows use this one list. Export takes the displayed IDs as a narrowing filter after normal scope and lifecycle filters; an empty selection exports no candidates. The workbook includes readable internal approval status and the current review step. No decision notes, reviewer identities or additional compensation data were added to the list summary.

## Browser checks

Used the actual React components with fictional candidate/reviewer data in a temporary local preview. Query data and decision responses were fixtures, not an authenticated application session. This checks rendered components and client interactions; backend authorization/state transitions were checked separately by database tests. No candidate letter was sent and no real candidate decision was recorded.

Captured and inspected before/after screenshots of the hiring workspace, onboarding dashboard and paused approval panel against `.claude/agents/ui-critic.md`. The browser viewport override was affected by its existing scaling. Final breakpoint checks used same-origin preview frames with DOM-confirmed widths of 390 and 1440 CSS pixels. Screenshots were inspected in the browser tool; no screenshot files were committed. Compared hiring loading and loaded layouts at both widths. The preview HTML, fixture component and temporary ignore entries were removed after checking.

| Check | Result |
|---|---|
| Candidate deep link | Candidate 2 opened Rohan's review rather than the oldest request |
| Absent candidate deep link | Explicit unavailable/current-queue message; no substitute candidate or runtime error |
| Home decision | Candidate name/initials present; click navigated to `/manage/approvals?tab=hiring&candidate=2` |
| Shared drawer | Candidate name in title, scoped candidate link and dedicated review action; no generic Approve/Reject/Send back bypass |
| Individual decision | Fictional approval produced candidate-specific success status, focus on that status, and “No letters were sent” |
| Bulk review | Start, employment, grade, fixed CTC and performance pay visible; full terms, compensation and prior sign-offs expandable |
| Salary-restricted review | Compensation remained Restricted; shared terms component did not introduce hidden figures |
| Hidden selection | Selecting three then searching one showed “2 outside this search”; confirmation still listed all three |
| Bulk completion | Fictional three-item batch produced explicit success status and caught-up state |
| Failed background refresh | Open return dialog and typed reason survived; confirmation disabled; refresh available inside dialog |
| Moved request | Open return dialog and its exact typed reason survived an empty refreshed queue; confirmation remained disabled |
| Phone selection | Queue closes after selecting, and detail receives programmatic focus rather than leaving focus on a hidden button |
| Phone actions | All three decision buttons fit one row; sticky footer measured 61px high with its bottom at the 844px viewport edge |
| Phone layout | 390px document width equalled scroll width; readable stage labels and two-column facts |
| Desktop layout | 1440px document width equalled scroll width; equal-width lifecycle stages retained zero-count labels |
| Held route | “Approval paused — route needs attention”, repair guidance and explicit resubmission action |
| Loading states | Fixed fact/term/action labels retained; queue metadata and compact footer mirror live layout |

Candidate detail header now receives the same review summary as the list, so an approved candidate is directed to the LOI/formal offer rather than back to a completed approval.

Compact follow-through: removed the onboarding eyebrow, reduced oversized summary figures, made stage widths independent of counts, moved the candidate link beside the review name, and kept the main approval action visible on phone. Shared history actions wrap with a real gap.

## Automated checks

- Full `npm run test`: **111 files, 610 tests passed** (428.80 seconds).
- Four focused candidate/LOI files: **22 tests passed**.
- Final `recruitment-approval.test.ts` and `data-access-candidates.test.ts`: **12 tests passed**, including new latest-stage summary checks, candidate-record-link permission checks and displayed-ID export scope/empty-selection regressions.
- `npm run typecheck`: passed, including the final repeat after preview cleanup.
- `npm run lint -w frontend`: passed, with the existing `HodDialogs.tsx` Fast Refresh warning.
- `npm run build`: passed, including the final repeat after the candidate-header consistency fix. Existing large-chunk guidance remains.
- `npm run check:api-tracker`: passed (515 APIs).
- `npm run check:data-access`: passed (230 scoped/reasoned repository functions, 61 watched tables); also run immediately after editing the candidate repository.

## Shared-checkout notes

Unrelated payroll work was present and committed/staged concurrently. Regenerated the Prisma client after those schema changes caused stale generated-type errors. Resolved the existing IncomeTaxPage stash conflict by retaining the new yearly-sheet download action together with shared `page-title` / `surface-card` styles. No payroll business logic was rewritten. Other changes and staging were preserved.

Rules/docs updated together: `CLAUDE.md`, `README.md`, `BACKLOG.md`, `API_TRACKER.md`. Removed the obsolete backlog assertion that hiring still owned an independent engine; the shared engine is already implemented. Existing HR business questions and production rollout prerequisites remain open.

Final cleanup: preview files and local ignore entries removed, test Vite server stopped, browser viewport reset and temporary preview tab closed. `git diff --check HEAD` passed; no unresolved merge markers or preview files remain. Changes remain local and were not deployed.
