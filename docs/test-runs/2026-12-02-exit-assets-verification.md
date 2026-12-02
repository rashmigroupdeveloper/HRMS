# Exit and IT assets — implementation and verification, 2 December 2026

## Delivered behaviour

The approved batch separates resignation/termination approval, clearance and post-clearance HR closure. Resignation
requires Reporting manager → HOD → HR; clearance requires configured IT → Admin → Finance responsibilities. Shared group
defaults and selected-company overrides use existing scoped roles, with no hard-coded department names or automatic
staff grants. Technical Master retains its active role's business scope. Policy revisions do not rewrite signatures.

The IT workspace supports tagged stock, holder/search/filter views, leaving employees, issue/receipt acknowledgement,
physical returns, repair and explicit recovery. Missing units stay unavailable; damaged returns enter repair. Finance
assessments require actual missing/damaged evidence and never fabricate physical receipt, payroll deductions or payment.
History is paginated, while integrity checks inspect all outstanding repairs. Exact product metadata and authorised
uploads are supported; Commons lookup requires verified public-domain/CC0 provenance.

Private feedback opens after approval and is optional. Drafts remain employee-only; submitted answers and encrypted
HR notes require the frozen reviewer role and interview scope. Feedback does not block pay. HR closure, Payroll's F&F
approval/payment and issued company-branded relieving/experience letters are shown separately. LWD cutoff removes
business authority independently of administrative closure; restricted former-employee access retains own documents.

## Usability and visual review

Before and after desktop (1440) and phone (390) screenshots were reviewed against `.claude/agents/ui-critic.md`.
The initial review found uneven product-card alignment, ambiguous future clearance states, an unhelpful termination
notice label, blue native checkboxes and empty detail footers. These were corrected. The latest polish adds restrained
warm gradients, a visible next-action strip, plain Finance/status wording, compact phone cards and readable submitted
feedback. No new animation library was introduced; existing protected drawers and reduced-motion behaviour remain.

Screenshot and action artifacts are local under `/tmp/hrms-exit-assets-20261202/` (temporary, not committed).
The initial complete rendered run reported no horizontal overflow at either width and no console errors. Final polish
recapture and current workspace check outcomes are recorded below; a timed-out capture is not a product pass.

## Functional evidence

- Targeted exit/assets regression: 25 tests across five files passed (`scoped-final.log`). Coverage includes scope
  denials, concurrent custody, physical return conditions, private drafts, referral authority, ordered clearance,
  retained approval rounds, separate waiver/date authority, LWD authentication, real Payroll settlement linking and
  wrong-date letter refusal.
- Full suite before concurrent OUMIS edits: 502/502 tests, 96/96 files passed (`full-tests-reviewed.log`).
- Subsequent full run: 498/502 passed; four older tests expected same-company cost centres while concurrent OUMIS work
  allowed cross-company allocation. The user explicitly approved retaining cross-company OUMIS on 2 December 2026.
  Tests now assert the new rule and raw versus public employee DTOs correctly. The current full rerun encountered repeated 30-second test timeouts under heavy shared-machine load (including
  job-changes and comp-off), and was stopped; this run is not green.
- Real browser controls passed: issue equipment; physically receive/inspect good return; create/revise category;
  selected-company policy save; feedback draft save; HR cannot read the draft; confirmed submission; private HR review;
  scoped assets and exit Excel. `actions.json` records these without session credentials.
- Latest data-access check passed: 195 classified repository readers. API tracker passed: 457 documented APIs with
  scope statements. An accidentally removed payroll checks documentation block was restored without reverting other
  concurrent API documentation edits.
- Frontend lint has no errors; an existing Fast Refresh warning remains in `HodDialogs.tsx:62`.

## Boundaries and preservation

No deployment, production staff configuration or real employee exit was performed. Preview controls used explicitly
synthetic people, companies and equipment. Concurrent workspace changes were preserved. Another actor returned the
synthetic Apple device with note “good condition”; this unexpected change was retained rather than undone. The preview
dataset is therefore retained for review; both known temporary preview sessions were revoked (cleanup.log: 2). No preview inventory or unexpected edits
were deleted.

Live product-photo lookup was not universally successful: the Dell search returned no eligible result, and Apple/HP
requests returned unavailable. The authorised upload fallback remains available. This is not automatic manufacturer
catalogue coverage. No payroll deduction/collection or statutory policy was inferred from research. Notification
recipient/delivery work, bulk asset import/kits and external IT-account revocation remain documented in BACKLOG.md.

## Final check status and limits

- `npm run check:data-access`: passed, 195 readers.
- `npm run check:api-tracker`: passed, 457 APIs.
- `npm run lint -w frontend`: no errors, existing HodDialogs Fast Refresh warning.
- `git diff --check`: passed.
- `npm run typecheck`: an earlier current-workspace run found raw/public OUMIS DTO assertions in
  employee-job-fields.test.ts. The assertions were corrected to the repository DTO's oumisPost shape. A complete
  green rerun after that correction was not obtained.
- `npm run build`: backend compilation passed on the first current-workspace attempt; frontend compilation remained
  running under severe shared-machine pressure. The redundant compiler was stopped. A bounded-resource retry also
  could not finish promptly and was stopped. Earlier build/typecheck snapshots passed, but do not verify today's
  concurrent OUMIS edits.
- `npm run test`: earlier 502/502 passed; the latest rerun encountered repeated timeouts and was stopped. It must be
  rerun on a stable current checkout before release.
- Final recapture: assets register at 1440 was captured with the warm product-frame gradient and reviewed. Further
  recapture attempts timed out (one API response exceeded 23 seconds; a later page remained blank during loading).
  Prior complete desktop/phone screenshots were reviewed, but the final small polish needs a fresh complete rendered
  check when the shared development environment is responsive.

The 8 GB machine had concurrent native TypeScript compilers, IDE services and test/browser workloads. This is observed
local verification pressure, not a claim about hosted application performance. No system settings, user processes or
other actors' compilers were changed. Only this review's redundant/unfinished verification processes were stopped.

