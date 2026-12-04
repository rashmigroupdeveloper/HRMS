# Hiring approval: configuration and verification
The candidate's internal review is separate from their response to a Letter of Intent or formal offer. HR submits from the candidate page. Reporting Manager, HOD, HR Head and CEO are mandatory in that order. If the Reporting Manager is the HOD, one signed decision expressly covers both duties, then HR Head and CEO still approve independently. HR manually previews and sends the approved LOI. The candidate must accept it online before HR can send the formal offer. The candidate separately accepts the formal offer and submits the signed joining form. The joining service checks both online letter acceptances and the candidate’s signature. The recorded-on-paper action remains only for historical offers outside this workflow.

## Before testing or rollout
1. Apply the new migration and generate the Prisma client using the repository's normal commands. Deploy the frontend and backend together. Back up production before any rollout.
2. In Roles & access, create or confirm the **HR Head** and **CEO** roles, and assign separate active employees with Write data scope covering the intended company, plant and department. Exact role names are matched case-insensitively. Do not use Super Admin as a substitute. To show CTC to a reviewer, explicitly grant Salary View or Edit for the placement. This update does not grant any production roles.
3. Configure active department head appointments in Organization. The draft suggests the currently appointed HOD. Where no current appointment exists, HR can choose a scoped role holder named HOD, Department Head or Head of Department. The selected HOD for this approval does not change the department's organizational appointment.
4. HR picks an active Reporting Manager with an enabled login at the candidate's company and plant. That selection defaults into Complete joining and remains editable there. A placement with no eligible approver cannot submit until the setup is corrected. Moving, disabling or changing named authority stops an open request from being approved by an ineligible person; HR can replace the approvers and resubmit.
5. Reviewers open Approvals → Hiring approvals. A review shows their specific responsibility. Bulk approval takes at most 25 explicitly selected requests; any ownership or version conflict rolls back the entire batch. Return and Reject are individual actions and require a reason. The named Reporting Manager and HOD decide in Employee self-service only (no role active); HR Head and CEO decide with that role active in the role portal.
6. A changed recipient, placement, CTC, grade or other approved letter term supersedes the stored approval. The separate formal offer after an accepted LOI may reuse its approval only when the reviewed terms are unchanged. Before the first formal offer, a change to the reviewed terms also requires a fresh online acceptance of the revised LOI. Already-issued legacy offers keep their existing response links; start a new approval draft before reissuing an old formal offer that never had an online LOI.

## Run the focused checks
Use a disposable TEST_DATABASE_URL ending in _test. From the project root:
```sh
npm run db:generate -w backend
npm run typecheck
npm run test -w backend -- tests/recruitment-approval.test.ts tests/candidate-jobs-and-races.test.ts tests/data-access-candidates.test.ts tests/candidate-portal-review.test.ts
```

No production migration, accounts, email or deployment was performed in the sandbox.
