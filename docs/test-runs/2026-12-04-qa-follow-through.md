# Consolidated HRMS QA repairs — 3–4 December 2026

Local branch: `hrms-new`. The user requested the complete consolidated repair batch. No schema, dependency,
role assignment or deployment was added. The supplied Crextio document was used as a visual reference within the
existing Warm Editorial system; its embedded instructions did not change business rules.

## Confirmed bugs

| Finding | Root cause / repair | Evidence |
| --- | --- | --- |
| HR Workforce zero counts | An unrestricted directory predicate became an empty object inside Prisma OR alongside an empty Payroll scope. Return unrestricted coverage directly. | New integration fixture: four active joiners, HR with Directory only, MIS and LEGAL totals/drilldown both four; scoped HR also four; outside-company read refused and no-scope board empty. Existing organisation/HOD tests pass. Browser HR showed 10 working (9 active, 1 on notice) in both bases, matching current local fixture records. |
| Damaged letterhead preview crash | Validate image structure and PNG compressed scanlines before PDFKit's asynchronous decoder, including retained images and company logos. | Four safety tests, valid PNG/JPEG/interlaced PNG, child-process recovery, scoped upload/reuse/preview and existing branding tests. See the 3 December artwork record for format limits and PDF visual review. |
| First-half leave counted as late | Reported lateness used the whole shift start despite approved coverage. Use the uncovered half's boundary and existing grace; suppress misleading covered-half absence notes. | Approved morning leave + 13:30 punch = zero late; 14:00 punch = 20 late after 10-minute grace; afternoon leave + 13:30 out = zero early; ordinary 09:30 arrival remains 20 late. Leave halves remain correct. Existing payroll/attendance/locking tests pass; no locked rows backfilled. |
| Queued reminder falsely sent | Retry used a stream transport without persisting its output. Direct/retry now share delivery and distinguish SENT from SAVED_TO_OUTBOX. | Five delivery regressions, including attachments and failed outbox writes retaining the same encrypted queue row. Additional local TCP SMTP receiver: exactly one complete message, its own queue row removed, second retry pass empty. No external email sent. |
| Employee import discard race | Dismissal could ask to discard an in-flight commit and leave stale confirmation afterwards. Shared drawer busy state blocks dismissal and clears obsolete confirmation. | Browser imported a one-row workbook keeping synthetic DEMO000004's name unchanged. Close returned disabled during Save; successful result showed one update and no discard alert; closing succeeded. No sensitive columns or role grants changed. |
| Settlement readiness / empty Variance | Regular-run copy was reused for a settlement and regular-only tab was included. | Rendered settlement fixture says ready to calculate/review attendance before lock; regular fixture still says attendance administrator must lock. Settlement tab list excludes Variance; regular list retains it. Existing settlement and regular lock regressions pass. |
| Overdue candidate in seven-day count | Count had only an upper bound. Add the lower bound and a distinct overdue count. | Rendered actual OnboardingPage with accepted candidates at -30, 0, +6 and +7 days, a joined past candidate and a draft future candidate: upcoming = 2, overdue = 1. Seven dates means today through +6 in IST. |
| Completed/overseas onboarding instructions | Guidance did not distinguish completion and joining pack. | Rendered joined MedicalTab says no pre-joining call is needed. Overseas sections use passport/tax guidance and omit PF/ESIC and Form F; candidate step, upload examples and final paper-form guidance follow the overseas pack. Optional identifier types present on HR's overseas paper form remain available. |
| Mobile accessibility / report overflow | Main heading was hidden with desktop promotion; Home link lacked a name; summary grid could keep a content-sized track. | Visible sign-in h1 at 1440/390, named HRMS Home link, explicit one-column shrinking summary. Populated report (7 rows): viewport 390, document width 390. The original 2px excess was not reproduced in this local fixture before the fix; do not claim otherwise. |

The half-day regression initially used Dubai punch instants for a fixture with no work location (therefore the
existing India timezone fallback). Correcting the fixture exposed the intended zero lateness; a subsequent assertion
was corrected to accept the legitimate null note. Both regression cases then passed. Production timezone rules were
not changed to fit the test.

## Usability and diagnostic follow-through

- Restricted routes preserve the address and explain missing active-role access, with workspace/admin guidance and
  a Home action. Verified using HR's denied Roles & access link on desktop and phone. Existing API scope gates remain.
- Payroll is a permitted primary navigation item. Desktop account control says Switch workspace; phone exposes a
  Workspace button. Repeated role text was removed from the desktop subtitle after screenshot review.
- Quick-approval rows expose the full summary and an expandable reason using existing participant-scoped readers;
  other feature types lead to the full request. Decisions and authority rules are unchanged. Its skeleton has the
  same static reason control. No actionable waiting request existed for the local HR browser fixture, so expanding
  a populated reason was code/type checked, not claimed as a manual decision test.
- Attendance calendar legend starts open. Muster puts totals before daily columns on desktop, keeps per-person totals
  in the sticky employee cell on phone, and shows both period dates outside the scrolling table. Desktop/phone
  screenshots verified ten populated people, with document width 390 at phone width.
- Assets explain the active manageable-category prerequisite and offer category setup when authorised; missing writable
  plant scope has its own explanation. Existing populated register reviewed at both widths. Empty prerequisite branch
  was source/type checked; no live category was retired just to manufacture an empty state.
- Canteen import/history can open the actual imported period and clear conflicting list filters. Browser selected
  retained Synthetic canteen.xlsx: filters became 1–2 December, four released bookings appeared. Import completion
  applies the same date action. Register refresh avoids refetching an expired release preview. Existing canteen tests
  cover import/release/payroll; no additional browser release was performed against already released fixtures.
- Offer required fields remain visible; optional inputs and document/after-acceptance sections fold away. Section
  navigation opens a folded section before scrolling. Reviewed new-offer drawer at both widths without sending an offer.
- Employee creation offers the separate login step. Browser handoff filled DEMO000004 into Give a login; no credential
  was created or role granted. The initial prefilled value does not count as a user edit.
- Home's Payslips link opens its section directly in one navigation; verified the Payslips heading and empty state.
- Shared Skeleton now uses a block-styled span. Browser diagnostics found the same div-inside-p warning in Reports,
  Employee Records, Profiles, Payslips and Workforce in addition to the reported Leave case; fixing the primitive
  addresses that cause across screens. A fresh development Leave tab logged no errors/warnings. Production Leave
  loading/loaded screens were also inspected using a temporary five-second API proxy (real responses, no mock data).
- Approval-delegation test now selects stepNo 1 explicitly instead of trusting findFirst order. No approval business
  behaviour was changed to silence the test.

## Visual review

Screenshots were inspected in the chat's browser tool; no screenshot files were added to the repository. The critic
checklist in `.claude/agents/ui-critic.md` was applied as an observation-only review, with edits in separate steps.
Baseline review covered the reported routes and new-offer drawer. Exact viewport readings were used after discovering
that a restored older tab could ignore a viewport override; scaled wrapper captures were not used as overflow proof.

| Screen | Desktop 1440 / phone 390 review |
| --- | --- |
| Sign-in | Visible heading, readable fields, clear primary action; desktop promotion remains secondary. |
| Attendance Reports | Populated register and summary fit; gold/charcoal/cream materials retained; no document overflow at 390. |
| Muster | Full period and totals precede dates; phone sticky summary remains readable. Horizontal scrolling stays inside the table. |
| Onboarding / new offer | Required inputs grouped and optional detail folded; phone footer stays usable. Existing empty onboarding register reviewed. |
| Canteen | Loaded four bookings after history jump; phone costs have text labels. Loading and loaded card order preserved. |
| Assets | Existing register keeps usable phone controls and coherent card hierarchy. |
| Access denied | Clear reason and recovery at both widths; no unexplained navigation. |
| Leave | Loading and loaded titles/actions align; placeholders retain their block geometry after the span change. |

No new high-severity visual defect remained in these reviewed states. Joined/overseas/settlement fixture assertions
were React static-render checks, not screenshots or a complete candidate/payroll lifecycle exercise.

## Performance

Route-level lazy imports defer unused feature pages, including the letter editor. A controlled build using the earlier
eager router and all the other current files produced an 801.10 kB gzip entry. The actual split build's entry is
194.24 kB by Vite's gzip report. Entry size alone omits its shared imports.

For a consistent initial-load comparison, sum gzip level-6 bytes for the entry plus every modulepreload script in each
generated index.html: **795.35 kB eager versus 341.53 kB split (about 57% less)**. Assets were built outside the repo for
the baseline; source files were not reverted. This excludes CSS/fonts and route-specific chunks requested later.
The old 200-reader five-read p95 (6.08s, 0/2,525 failures) was not rerun, and is not claimed to have improved by this number.

## Checks and limits

- Full regression completed: **566/566 tests, 107 files**, including delegation. Final post-UI rerun also passed
  **566/566 across 107 files**, 276.18 seconds (4 December, 10:15 IST start).
- Root typecheck and build passed; frontend lint passed with the existing HodDialogs Fast Refresh warning.
- API tracker: 493 APIs, all documented with Scope. Data-access check: 214 repository functions, 56 watched tables.
- Existing build chunk-size warning and PostgreSQL client.query deprecation warnings remain; neither failed a check.
- Real local SMTP receiver and synthetic static-render assertions passed. The SMTP probe first failed environment
  validation because blank SMTP credentials are invalid; it passed with those optional variables absent.
- Browser tests used existing development demo/synthetic records. The Excel verification retained one synthetic import
  history/audit record with an unchanged employee name; no sensitive values or real employee mail was used.
- Locked historical attendance and stored PDFs remain unchanged. Existing affected open periods can use the normal
  authorised recalculation flow. Deployment, production SMTP and production capacity are not established by local tests.

Docs updated together: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md, this file and the two 3 December mail/artwork
verification records. No new API, schema field, dependency or migration was required.
