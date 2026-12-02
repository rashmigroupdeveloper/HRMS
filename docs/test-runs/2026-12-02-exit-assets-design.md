# Exit and IT asset design review — 2 December 2026

Main reference commit: `4e87cf2478f877ffafbd2f041b2b9a67cbbf74b5`.

Status: user-approved schema and controls implemented and locally migrated on 2 December 2026.
The user separately approved Asset.brand, model, imageStorageKey and imageSourceUrl. Final verification and
remaining integration boundaries are recorded in `2026-12-02-exit-assets-verification.md`.
Existing `hrms-new` work is preserved. Read `main` with `git show`; no checkout, merge, database import or deployment.

## Confirmed user workflow

Resignation: employee submission → reporting manager → HOD → HR authorisation.
Then clearance: IT → Admin → Finance. HR performs post-clearance finalisation.
Termination is initiated by authorised HR, not by the employee. Its authorisation is separately configurable.
The exit interview is online. Existing configurable roles identify IT, Admin, Finance and HR responsibilities across all, selected or one
company. Shared group policy defaults and selected-company overrides are supported; role names are not code. Technical Master uses the active role's business permissions.

Physical employment exit/access cutoff and administrative closure are distinct. Preserve the previously approved
rule: close business access/HOD appointments after the approved LWD in IST even when asset recovery or payment is
unfinished. Keep the restricted own-document/settlement contract; do not leave business access alive for clearance.

## Research consulted

- ServiceNow, Employee off-boarding process for asset reclamation:
  https://www.servicenow.com/docs/r/it-asset-management/software-asset-management/itasset-offboarding.html
  Separates asset reclamation tasks, assigned resources and completion. Supports a linked recovery work queue rather
  than disconnected free-text checkboxes. The design recommendation here is our inference, not a quoted product rule.
- SHRM, Employee Offboarding & Exit Toolkit:
  https://www.shrm.org/in/topics-tools/tools/toolkits/employee-offboarding---exit-toolkit
  Describes coordinated property, access, handover, exit-interview and compensation work. It does not establish our
  statutory amounts, lawful termination grounds or deduction rules; those are not inferred from generic articles.
- LinkedIn Talent Solutions, How to conduct an effective exit interview:
  https://business.linkedin.com/hire/resources/talent-management/exit-interview-questions
  Recommends a neutral interviewer, clear expectations and a short, accessible interview. Proposed implementation:
  identifiable employee feedback visible only to authorised HR interview reviewers, not managers or asset staff.

## Main branch inventory and migration decisions

Read these owning sources on `main`:
- backend/migrations/1751980000000_assets-module.ts
- backend/src/modules/assets/assets.router.ts and assets.service.ts
- frontend/src/pages/workplace/AssetsPage.tsx
- backend/tests/assets.integration.test.ts and transfers-and-assets.test.ts
- backend/src/modules/lifecycle/separation/{separation.service,clearance.service}.ts

Retain the useful rules: tagged/serial-searchable assets, employee OR third-party holder (never neither/both), one
open allocation per unit, historic warranty dates accepted, custody history, maintenance and an explicit leaver queue.
Port into Prisma + router/service/repository + typed oRPC client; do not transplant Kysely, old SQL schemas, triggers,
permission strings, hand-written response interfaces or the old UI library.

Observed defect to avoid: main's returnAsset assigns `in_stock` for any condition except `damaged`, including
`not_returned`. A missing unit must remain held/lost and unavailable; a financial write-off must never claim physical
receipt. Damaged physical returns go to repair, not available stock. Main clearance also hard-codes department names;
new clearance owners use configurable role references and the active role's existing company/plant scope.

## Approved schema implemented

Every new table also has the project's required id, createdAt/By and updatedAt/By. All relations below are actual
foreign keys; choices are typed enums, not role-name comparisons. No new package or top-level folder is needed.

### Existing exit schema extensions

- ExitClearanceRule and ExitClearance: `stage` (IT / ADMIN / FINANCE). The case copies the stage and configured role
  from policy. Existing unclassified rules need an explicit administrator mapping; never infer stage from a label.
- ExitClearance: nullable unique `approvalRequestId`, linked to the existing approval engine. Clearance reviews use
  its immutable rounds/actors/notifications; no second approval engine or mutable replacement of previous decisions.
- ExitClearanceState: add REFERRED_TO_FINANCE, meaning IT/Admin assessment is signed with explicitly linked unresolved
  items for Finance. It permits the next assessment without falsely calling the property returned. Finance cannot
  sign off with unresolved referred items, and HR cannot finalise before every required stage and resolution is ready.
- SeparationCase: nullable `finalisedAt`, `finalisedById`, `finalisationNote` for HR's post-clearance closure, distinct
  from the approved LWD and already-approved accessClosedAt/By. Existing notice/waiver/settlement fields are reused.
- CompanyExitPolicy: `hrFinaliserRoleId`, nullable `terminationApprovalRequired` (unset means not configured),
  `interviewEnabled`, nullable `interviewReviewerRoleId`. Termination route configuration is explicit; when approval
  is required, use a separate termination kind/chain and disallow self-approval. Do not seed a real role or person.
- ApprovalKind: TERMINATION and EXIT_CLEARANCE where absent; ApprovalFeature: EXIT_CLEARANCE. Existing SEPARATION
  remains resignation; existing waiver kind/fields are reused. The resignation route enforces RM → HOD → configured
  HR. Missing mandatory authority is a visible hold, never an automatic approval or an unrelated fallback signature.
- AccessArea: ASSETS, EXIT_INTERVIEWS and EXIT_TERMINATIONS. Existing EXIT_MANAGEMENT and EXIT_CLEARANCE remain the
  other authority gates. No employee role grants or company coverage are assigned automatically.

### AssetCategory

Fields: companyId, code, name, managingRoleId, returnRequired, clearanceStage (IT / ADMIN when returnRequired),
acknowledgementRequired, isActive. Configures who manages the category, whose clearance owns recovery, and whether
physical return/employee receipt acknowledgement is needed. Company+code unique. No guessed IT/Admin staff.

### Asset

Fields: companyId, plantId, categoryId, assetTag (unique lasting business key), serialNumber?, description?,
brand?, model?, imageStorageKey?, imageSourceUrl?, purchasedOn?, warrantyUntil?, condition, serviceState (IN_SERVICE / REPAIR / LOST / RETIRED).
In stock versus assigned is derived from open custody, not another independent stock counter. Past warranty dates
are valid. Asset tags cannot be rewritten after use. Cross-scope changes need old and new placement permissions.

### AssetAssignment

Fields: assetId, companyId and plantId at issue (historical ownership), employeeId? OR thirdPartyName?/thirdPartyOrg?,
issuedAt/By, issueNote?, acknowledgedAt/By?, returnedAt/By?, returnCondition?, returnNote?, writtenOffAt/By?,
writeOffReason?. Exactly one identifiable holder; at most one assignment with neither return nor write-off.
A write-off retains the missing/lost truth. A damaged physical return creates a repair issue. Assign/return and
availability changes are atomic; double issue and double return are refused. Receipt acknowledgement is not authority
for an employee to write their own return or clearance.

### AssetMaintenance

Fields: assetId, kind (scheduled / incident / damage / loss), description, scheduledFor?, resolvedAt/By?, resolution?,
cost?, currency?. Actual repair/incident history; no invented purchase/depreciation or recovery calculation.
A unit does not return to available stock while an active assignment or blocking repair remains.

### ExitAssetResolution

Fields: separationCaseId, assetAssignmentId, issueKind (missing / damaged), note, proposedAmount?, approvedAmount?, currency?,
financeOutcome?, financeNote?, decidedAt/By?. Unique case+assignment. Links a real outstanding item to the leaver.
IT/Admin record facts; the configured Finance authority accepts a documented recovery plan or waiver. Missing/damaged
items remain explicit until returned or financially resolved. Monetary values are reviewed data, never derived from
an arbitrary percentage, silently deducted from wages, or posted twice. Payroll handoff reuses the existing settlement
and independently authorised inputs; legal valuation/deduction rules are not invented in this port.

### ExitInterviewQuestion

Fields: companyId, code, prompt, answerKind (TEXT / CHOICE / RATING), options[], minRating?, maxRating?, isRequired, displayOrder, isActive.
Shared or company-owned HR question configuration, not a generic survey subsystem. Rating bounds/choices must be explicit in
its validated configuration. Retire questions without rewriting already-issued interview prompts.

### ExitInterview

Fields: unique separationCaseId, reviewerRoleId (snapshot), questionnaireSnapshot (validated question definitions),
answersEncrypted, submittedAt/By?, declinedAt/By?, reviewedAt/By?, hrNotesEncrypted?. The snapshot freezes what the
employee was asked. Draft answers and HR notes remain encrypted and redacted from generic audit/history/export.
An employee can submit or decline their own interview online; authorised HR reviews it. No promise of anonymity.
Manager/HOD/IT/Admin/Finance access to a case does not expose interview answers. Interview completion does not silently
withhold salary/payment; any required HR follow-up is visible and separately recorded.

## Operational and UI behaviour

- Extend `/ess/exits` and `/manage/exits`, not another exit store. Show three explicit phases: Approval → Clearance → Post-clearance, with
  IT → Admin → Finance inside Clearance, current owner, LWD, next action and actual blockers.
- Managers/HOD see only their approval work. Clearance staff see their company-scoped queue and relevant asset facts;
  sensitive HR interview responses and salary remain separately gated.
- Assets workspace: Register, With people, Leaving, Repairs. Search tag/serial/holder, filter company/plant/category,
  one useful stock summary and matching Excel. Unit detail shows custody/maintenance history, not invented charts.
- Employee view: their actual issued items and receipt acknowledgements. IT's leaver view lists each required return,
  who holds it, LWD, condition and next action. Missing stock never becomes available through a clearance checkbox.
- Finance referral avoids a sequential deadlock: IT/Admin can finish assessment with itemised referrals, then Finance
  resolves them at its final stage. HR sign-off remains blocked until the full case is ready.
- Changes to holdings after a signed assessment must invalidate/reopen affected downstream reviews through retained
  approval rounds; a signed clearance cannot remain silently valid against new facts.
- Warm Editorial incumbent design: cream canvas, charcoal emphasis, restrained gold primary action, compact rows,
  protected drawers, readable status+text, clear empty/error/loading states. Desktop 1440 and phone 390 review.
- Use only existing UI/storage/mail/excel/approval infrastructure. Keep each stock count/export under the same scope;
  retain minimal historical custody identity without granting employee profile, salary or interview access.

## Verification coverage

One combined end-of-batch review as requested; affected reruns only after real failures or changed behaviour.
Test RM/HOD/HR ordering and missing authorities; HR-only termination entry; sequential clearance plus Finance referrals;
cross-company denials; concurrent/double issue/return; damaged/missing outcomes; asset changes after clearance;
confidential interview access and stale submissions; HR finalisation prerequisites and access closure after LWD;
matching list/count/Excel filters. Run the repository's required checks and record results honestly. No production configuration, inventory import, deployment or real employee exit was performed.

## Product imagery and further primary references

- SAP offboarding: https://help.sap.com/docs/successfactors-onboarding/implementing-onboarding/offboarding
  Supports treating offboarding as coordinated tasks; our three-phase terminology follows the user's process.
- Commons image metadata: https://www.mediawiki.org/wiki/API:Imageinfo
- Commons reuse: https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia
  Product images require verified provenance. Implemented lookup accepts only public-domain/CC0 PNG/JPEG
  results from official Commons hosts, with bounded downloads and byte validation. IT confirms the exact model
  or uploads an authorised photo. Category icons remain until a verified photo is saved; no fabricated product match.
