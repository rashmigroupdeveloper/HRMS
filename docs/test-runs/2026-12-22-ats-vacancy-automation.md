# ATS vacancy automation verification · 22 December 2026

## Local evidence

- Applied the ATS migrations twice on a disposable database. All 211 backend tests and 102 frontend tests passed. The ATS frontend build passed.
- Ran the HRMS approved positions, ATS bridge and recruitment approval suites against the test database. All 36 tests passed.
- Ran a separate local integration exercise over HTTP using synthetic identities, temporary ATS data and the HRMS test database. Drove worker batches directly, so this checks processing and recovery without measuring production timer intervals. No production email or real interview invitation was sent.
- Loaded scoped HRMS choices for a manager, saved a draft in Chrome at desktop width and reopened it at phone width. The location and position survived and neither viewport overflowed horizontally. Browser coverage used a fixture session. The approval and joining checks used services and API calls.
- Checked that an unavailable bridge preserved a saved draft and that an unavailable CEO blocked approval. Exercised the manager, HOD, configured TA Head and CEO path. Simulated a lost response after HRMS committed registration. Retrying returned the original approved position under the existing Approval/Vacancy Reference.
- Allocated a recruiter, attached a candidate and interview, checked access denial for a different recruiter, recorded selection and verified that a repeated selection did not create duplicate feedback. Legacy offer creation was blocked for the linked candidate.
- Verified the HRMS draft and observed DRAFT, HIRING_REVIEW, HIRING_APPROVED, LOI_SENT, LOI_ACCEPTED, FORMAL_OFFER_SENT, JOINING and JOINED in ATS. The test exercised a stale status after joining.
- The HRMS API tracker and data access checks passed with 632 APIs and 294 reviewed repository functions.

## Deployment boundary

Use the setup in the two READMEs. Include the ATS migrations and worker files and the HRMS candidate receipt migration. Vacancy registration needs no additional HRMS column. Confirm the scoped integration account, matching work emails, TA assignment and CEO route on the deployed systems. Run one pilot with the background workers enabled and verify a single HRMS vacancy, a single candidate receipt, the employee ID and the vacancy count. Reconcile historical unlinked sanctions before retrying them. This run did not verify production credentials, worker uptime or the full HRMS regression suite.
