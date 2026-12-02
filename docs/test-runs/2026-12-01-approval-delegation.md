# Approval delegation — 2026-12-01

Branch: `hrms-new`. This stage completes delegation only. No deployment was performed.

## Delivered and access rules

- Approvals → Delegation in ESS: own given/received register, company filter, pagination, dated scheduling, protected unsaved input, immediate end/revoke and matching Excel export.
- Role portal: whole-company Approval chains View for the register; whole-company Edit plus View over the original approver for administration. Partial rows never combine into company-wide policy powers. Own actions require switching to ESS. Master Control's shortcut uses its active role's business permission.
- Approval rules: per-step opt-in on non-confidential reporting-manager, functional-manager and HOD steps. Existing chain/request flags default false. Requests retain their copied policy; merged steps require all contributing steps to opt in.
- Live routing applies to eligible new and waiting requests inside an inclusive IST date window. Revocation, expiry, unavailable login or an ineligible colleague removes delegated authority. Current original ownership is checked. No self-approval, chained delegation, role/access/fallback/escalation transfer or confidential salary widening.
- The deciding transaction claims the delegation row, serializing against revocation. Decisions retain actual actor, original owner and authority link. The trail, current-step labels, inbox counts, mail/reminder routing and exports resolve the same owner.
- One unrevoked window per owner/company; an expired prior window is closed when replaced. Active/scheduled cover must be ended before another window is saved.

Migration `20261130110000_approval_delegation` was generated with Prisma migrate diff, reviewed, augmented before application with the partial uniqueness/window/self-delegation constraints, then applied locally. No applied migration was edited. No real staff grants or policy opt-ins were changed automatically.

## Verification

- Full regression: **479 tests passed in 92 files**. This includes five delegation integration tests for scope, eligibility, new/waiting routing, live original ownership, revocation, expiry, disabled login, confidential exclusion, self-approval, no forwarding, matching scoped export and revocation/decision races.
- Root typecheck passed. Final build passed after the final UI changes. Frontend lint passed with only the pre-existing HOD dialog Fast Refresh warning. API tracker passed (390 APIs at this run); data-access check and diff whitespace check passed.
- Browser tested: schedule/save/close, company policy opt-in/save, real request routing to the colleague, visible on-behalf trail, delegated approval, revocation, actual Excel download and recovery through Try again after a deliberately blocked list request.
- Desktop 1440 px and phone 390 px: no horizontal overflow or console errors in successful flows. Loaded/loading structures were compared at both widths. Intentional network failure was isolated to error-state verification and recovered.
- Before captures used the incumbent Approvals screen. One final independent visual review returned **ship**, with no material findings: named attribution, labelled phone rows, neutral revoked state and compact policy/editor controls were retained. No new palette, stylesheet or library was introduced.
- Evidence is local under `/tmp/hrms-delegation-20261130/`; exported workbook, screenshots, check logs and QA results are retained. Session tokens are not project documentation.

## Preservation and cleanup

The shared workspace gained family/nominee and sensitive-import work while this stage was active. Those sources were not overwritten. All 46 tracked source contents in the continuation snapshot matched their recorded Git content hashes before final cleanup; the delegation UI refinements were in its own new files. HEAD advanced externally to `818d307`; this run did not commit, reset, amend or deploy it.

Only the owned synthetic preview company, three employees, role, sessions, delegation, company approval chain and request were removed after browser testing. Ownership/dependency guards ran first. Automatic audit history remains. Real company records and staff access were preserved.

## Remaining source-checked gaps

This is the main remaining-gap inventory, not a claim that every backlog entry is current or that existing modules need rebuilding.

| Priority | Gap | Boundary/dependency |
|---|---|---|
| Next | Approval send-back/resubmit | Preserve immutable submission rounds and earlier decisions; revalidate corrected feature data and restart approval. Not supplied by delegation. |
| High | Full probation review | Foundation exists; manager evaluation, outcomes, reminders, salary application and automatic confirmation letter remain. |
| High | Exit completion | Clearance decisions, notice waivers/date amendments, employment/HOD/login closure, payroll handoff and exit letters remain. |
| High | Working-day OT and payroll | Detection, full/partial decisions, deadlines and pay/comp-off conversion. HR must enter the policy; no seeded thresholds, rate or 48-hour deadline. Company on/off controls required. |
| High | Consecutive-absence cases | HR-entered thresholds, case stages, show-cause/warning letters and follow-up. No seeded four/seven-day defaults or automatic termination. |
| High | Company-transfer leave handling | Same employee identity currently retains its ledger; explicit carryover/settlement policy and transaction are missing. |
| High | Leave encashment | Payroll accepts typed amounts; ledger deduction, eligibility/valuation and linked settlement remain. Company on/off controls required. |
| High | Daily movement email delivery | Settings exist; eligible scoped recipients, per-recipient delivery records and safe retry handling remain. |
| IT-dependent | Kent feed and device health | Real protocol/adapter, source cursor/completeness, quarantine/replay, enrollment evidence and cross-plant door validation need IT's contract. Current file upload is retained. |
| Before production | Recovery and operations | Demonstrated database/file restore, worker supervision, deployment/cutover and recovery procedures. Diagnostics alone do not complete these. |
| Finance-dependent | Payroll output/tax completion | Agreed bank/SAP/statutory file formats, declarations/proofs, remaining tax-year and reconciliation workflows. Existing payroll calculations/payments are retained. |
| Medium | Expiry/audit tools | Document-expiry attention/reminders and audit free-text search. |
| Later | Other modules | Loans/advances, reimbursements, travel, assets, helpdesk and policy acknowledgements, following their approved rollout/policies. |

Meaningful future graphs depend on these records: probation outcomes, OT decisions/pay, absence-case trends and exit-clearance ageing. They must not be populated with invented figures.

Family/nominee requests and sensitive ID/bank import columns have newer implementation in this workspace; they are not listed as missing here and were not rebuilt by this stage.

## User's next priorities and controls

Finish delegation, then **send-back/resubmit → probation → working-day OT with payroll → company-transfer leave handling → leave encashment**. OT and encashment need company-level on/off controls governed by configurable permissions for Payroll Admin, HR Head, Super Admin and the developer's active role. No role-name checks or technical-Master business bypass. OT stays disabled until HR enters its policy; no defaults. Concrete later schema additions still follow CLAUDE.md section 2.

Updated documents: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md and this record.
