# LOI approval and workspace UI verification — 2026-12-04

## Scope and implementation

Hiring now uses the shared approval engine with candidate subjects. Review metadata links to its shared request; status/signatures have one owner. The configured route is Reporting Manager → appointed HOD → HR Head role → CEO role. Named decisions require ESS. Role decisions require the configured active role and candidate placement scope; sender and prior/named reviewers are excluded. Manager/HOD may sign both duties once. Invalid/unavailable authority holds rather than skipping. Material candidate edits supersede the request; new submissions retain encrypted terms snapshots.

Existing signing history is preserved through two migrations: first commit HIRING enum values, then convert existing recruitment decisions into shared requests and steps. The user explicitly authorized reconciliation of an overlapping local migration and repair of the new uncommitted migration/bookkeeping after PostgreSQL rejected enum use in the same migration transaction. No business data reset or production deployment.

## Backend checks

- Focused recruitment and candidate-race suites: 14 tests passed, including shared inbox/history, ESS enforcement, HOD ownership, Salary masking, stale shared-API decisions, batch rollback, LOI and offer online acceptance, joining signature and retained PDF failure behavior.
- The full suite and final compilation/build results are recorded in private/loi-verification/; see final verification update below.
- Scope: candidate View/Edit for HR reads/submission, current named identity in ESS or configured active-role placement coverage for decisions, separately intersected Salary visibility for figures, per-item checks in batches. Repository bulk reads document their internal picker/assignment/subject rule; data-access checker passed.

## Screenshots and visual review

Screenshots were inspected through the in-app browser at requested 1440px desktop, 390px phone and the reported 1099px tablet width. Synthetic render fixtures used actual RecruitmentInbox, RecruitmentReviewCard and RecruitmentApprovalPanel components, a seeded React Query cache and made-up people/amounts; no synthetic approval was sent to the application API. Temporary preview entry files were removed after inspection.

- Initial hiring UI: error plus false empty-queue message; fixed to a retryable load error.
- Final reviewer layout: compact queue, candidate/company/plant/department identity, structured employment terms, collapsible Salary-gated breakdown, visible prior actors/times, clear final actions. Phone queue collapses so candidate details start above the fold. No horizontal clipping seen.
- Loaded/loading comparison: real field labels and section headings remain; dedicated skeletons follow the queue/review and candidate progress layouts.
- HR progress: correct current step and next action; human signature gate and history remain visible at desktop and phone widths.
- Home defect reproduced at 1099px: fixed 316px wrapper plus overflow-hidden clipped the final workspace links, including Change history. Workspace links now have their own content-height full-width responsive grid. Verified all links remain visible at 1099px and 390px, and clicked Change history successfully. Desktop 1440px uses four columns. Existing link scope/targets stay intact.

## Remaining business/setup decisions

Production still needs configured Hiring / LOI chains, separate scoped role holders, active templates and approved wording. Existing managed hiring rules remain: email/online acceptance, same-site manager selection, new reviews after rejection, and structured-term approval rather than approval of exact PDF wording. Assisted no-email acceptance, cross-site manager selection, terminal rejection or frozen PDF approval wait for HR decisions in BACKLOG.md.

## Final verification

- Full suite: **109 files, 577 tests passed**, exit 0, in 131.64 seconds against a newly created isolated local `_test` database. This includes candidate closure cancelling an unfinished shared hiring request. No existing database was wiped. An earlier run on the accumulated test database hit three approval-suite timeouts; the isolated run passed all suites.
- Root typecheck and backend/frontend production build passed. Frontend typecheck/build passed again after the final home skeleton adjustment.
- Data-access check passed for 223 repository functions; API tracker check passed for 499 endpoints. Frontend lint passed with the existing `HodDialogs.tsx` Fast Refresh warning. Build retains its large-chunk warning; test output includes a PostgreSQL client concurrency deprecation warning.
- Local Prisma migration status was up to date, with no unfinished migration. The enum/history split was also exercised by migrations on the fresh test database before the complete suite.
- Temporary preview files were removed. Desktop/phone render checks used synthetic hiring fixtures; actual home navigation was tested in the running application. A live multi-person hiring approval, real candidate email delivery and production deployment were not performed.
