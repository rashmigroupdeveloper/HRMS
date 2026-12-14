# Hiring approval: configuration and verification
The candidate's internal review is separate from their response to a Letter of Intent or formal offer. HR submits from the candidate page. Reporting Manager, HOD, HR Head and CEO are mandatory in that order. If the Reporting Manager is the HOD, one signed decision expressly covers both duties, then HR Head and CEO still approve independently. The HR person who submits may be the Reporting Manager and/or HOD (a hiring manager hiring under themselves) and approves that step later in Employee self-service; they can never be the HR Head or CEO approver. HR manually previews and sends the approved LOI. The candidate must accept it online before HR can send the formal offer. The candidate separately accepts the formal offer and submits the signed joining form. The joining service checks both online letter acceptances and the candidate’s signature. The recorded-on-paper action remains only for historical offers outside this workflow.

## Before testing or rollout
1. Apply the new migration and generate the Prisma client using the repository's normal commands. Deploy the frontend and backend together. Back up production before any rollout.
2. In Approval rules, configure **Hiring / LOI** as Reporting Manager → HOD → the HR Head role → the CEO role. The final two roles must be distinct; their IDs, not names, define authority. Use Wait only and no delegation. Assign separate active holders with Write data scope covering the candidate placement. No fallback or automatic signature is allowed. Active reviewers see the proposed pay for their assigned hiring case. This does not grant access to the general salary directory. For replacement cases, assigned HOD, HR Head and CEO reviewers see the case-specific frozen old/new comparison without broad salary access. This update does not grant any production roles.
3. Configure active department head appointments in Organization. The draft suggests the currently appointed HOD. A current appointment is required; a role named HOD never substitutes for the appointed department head. Configure a missing appointment before submitting.
4. HR picks an active Reporting Manager with an enabled login at the candidate's company and plant. That selection defaults into Complete joining and remains editable there. A placement with no eligible approver cannot submit until the setup is corrected. Moving, disabling or changing named authority stops an open request from being approved by an ineligible person; HR can replace the approvers and resubmit.
5. Named manager/HOD steps are decided in Employee self-service only; the final role steps require that exact role active. Reviewers open Approvals → Hiring approvals. A review shows their specific responsibility. Bulk approval takes at most 25 explicitly selected requests; any ownership or version conflict rolls back the entire batch. Return and Reject are individual actions and require a reason. The named Reporting Manager and HOD decide in Employee self-service only (no role active); HR Head and CEO decide with that role active in the role portal.
6. A changed recipient, placement, CTC, grade or other approved letter term supersedes the stored approval. The separate formal offer after an accepted LOI may reuse its approval only when the reviewed terms are unchanged. Before the first formal offer, a change to the reviewed terms also requires a fresh online acceptance of the revised LOI. Already-issued legacy offers keep their existing response links; start a new approval draft before reissuing an old formal offer that never had an online LOI.

## Run the focused checks
Use a disposable TEST_DATABASE_URL ending in _test. From the project root:
```sh
npm run db:generate -w backend
npm run typecheck
npm run test -w backend -- tests/recruitment-approval.test.ts tests/candidate-jobs-and-races.test.ts tests/data-access-candidates.test.ts tests/candidate-portal-review.test.ts
```

No production migration, accounts, email or deployment was performed in the sandbox.

## Shared engine and rollout verification (2026-12-04)
Hiring requests now have a candidate subject on the existing approval engine. RecruitmentApproval keeps only review metadata and its request link; status and all signatures live on shared requests/steps. Existing signatures are converted by the history migration, including combined manager/HOD signatures. The enum migration commits first, before history conversion. New submissions retain encrypted terms snapshots through ApprovalSubmission. No prior snapshot is fabricated for historical approvals.

Hiring is included in the shared approval count, raised/decided history and normal notices. It retains a dedicated review queue with plant/department, employment terms, prior actors/times and compensation breakdown for the currently assigned reviewer, plus the assigned-reviewer replacement comparison described above. Decisions never send candidate letters automatically. Failed queue loads show Retry, not an empty-queue message. Required production role assignments, company chain configuration, templates and approved wording remain deployment prerequisites.

Current business rules remain: online email acceptance is mandatory for managed candidates, managers are selected within the candidate company/plant, rejected proposals may be submitted as a new review, and approval covers structured terms rather than a frozen template/PDF. An assisted no-email route, cross-site manager selection or binding approval to exact wording needs HR agreement before implementation.


Before starting a new candidate, record the already-approved vacancy in **Onboarding → Approved vacancies**.
Use HRMS master data, select the legal placement and working cost centre/OUMIS, choose the separate grade (optional), and enter the annual fixed CTC range. The reporting manager needs an active login at the legal site;
the working department must have an eligible current HOD. Candidate review uses that approved manager and the current
appointed HOD. Replacement proposals require the replaced employee's HRMS ID. Verify missing-salary and currency
mismatch states during rollout; neither is treated as zero. ATS import is not connected yet.
