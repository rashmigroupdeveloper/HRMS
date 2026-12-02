# Workflow batch — 1 December 2026

Local `hrms-new` work only. Existing delegation, family/nominee and other working-tree changes were preserved. No commit, push or deployment. Synthetic data only; no real mail delivery.

## Implemented paths

- Approval return/resubmit: immutable encrypted submission snapshots, explicit rounds, original-requester correction, fresh routing and retained earlier decisions. Leave/cancellation, probation, OT and encashment adapters were verified in the batch; additional adapters present in the working tree have their own integration file.
- Probation: current manager evaluation, scoped non-self HR proposal, confirmation/extension/separation recommendation, optional Salary-Edit-gated confirmation breakup, effective application and unique retryable stored confirmation letter. Changed cycle, placement or overlapping salary holds application. Separation recommendation does not terminate employment.
- Durable probation reminders: 30/14/7-day checkpoints enqueue mail atomically. Queueing is not delivery; test mailbox only.
- Working-day OT: explicit versioned HR-entered eligibility/calculation/SLA/outcome policy; switch controls new claims. Approval freezes pay or creates a unique expiring comp-off credit. Weekly-off/holiday comp-off remains separate.
- Encashment: explicit company/leave-type policies; pending and returned requests reserve leave, approval freezes value and debits once. Disabling does not remove approved obligations.
- Company transfer: explicit full remaining leave carry allocation, both-placement permissions, pending/unpaid source-benefit checks and atomic paired ledger provenance. Carry does not extend comp-off expiry.
- Payroll: benefits reserve to one run member, draft-member removal releases them, recomputation does not duplicate earnings, historical arrears retain the same benefit on both sides.

## Evidence

Artifacts: `/tmp/hrms-workflow-batch-20261201/`.

- Typecheck, frontend lint, build, API tracker and data-access checks passed for the batch. Existing HodDialogs Fast Refresh warning and bundle-size advisory remain.
- Initial combined regression: 484 passed, one pre-existing job-change test exceeded the 30-second timeout. Focused rerun with 90-second timeout: 21 passed across job changes, workflow batch and payroll arrears.
- Following final leave/payroll changes: 40 passed across workflow batch, leave, payroll pay and calculation tests.
- Browser: 1440 and 390 widths, loaded/loading/error states for probation, OT and encashment; no horizontal overflow or JavaScript exceptions. Error retry recovered.
- Actual UI actions: manager evaluation, HR extension proposal, send-back, corrected resubmission, approval, policy off/on, policy save and Excel export. A first approver attempt used an incomplete QA chain; a correctly scoped fixture then passed.
- Synthetic preview company, three employees, preview accounts/roles/sessions, policies and reviews were removed. Audit history retained. Session-token file deleted.

## Limits

Payroll-run send-back is not implemented. Device protocol, absence policy automation, joiner/leaver delivery and unfinished exit clearance/closure stages remain in BACKLOG. This is not a claim that every HRMS page or deferred workflow is complete. Policy values are intentionally not seeded.
