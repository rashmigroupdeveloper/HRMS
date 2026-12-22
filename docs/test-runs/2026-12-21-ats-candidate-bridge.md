# ATS candidate draft through joining, 21 December 2026

Local verification used synthetic accounts and candidates, temporary ATS tables, and the HRMS test database.
The separate browser run used a read-only placement lookup from local HRMS. No production deployment or mail delivery.

1. Published a scoped placement in the fixture and assigned the TA reviewer. Saved and submitted a manager draft.
   Checked HOD review, TA return, resubmission, TA budget, management sanction and stale decision rejection.
2. Linked the approved position by verified receipt, assigned a recruiter, created a candidate and interview, and
   submitted selection. Confirmed that another recruiter lacked access and a legacy ATS offer was blocked.
3. Prepared the packet at INR 2,400,000. Sent twice and simulated a lost response after HRMS committed.
   Confirmed that the assigned recruiter, assigned TA head and owner could see the exception. Another recruiter,
   another HR head and the manager could not. Retrying recovered the same HRMS candidate and cleared the exception.
4. Exercised the actual ATS worker over loopback HTTP. Forced the next poll due between steps. Verified DRAFT,
   HIRING_REVIEW, HIRING_APPROVED, LOI_SENT, LOI_ACCEPTED, FORMAL_OFFER_SENT, JOINING and JOINED. HR entered
   offer validity and evidence in HRMS. The fixture combined manager and HOD, used a test PDF writer and synthetic
   OTPs, and exercised the normal decisions, online acceptance, joining form and employee creation.
5. Checked reservation at letter issue and conversion to filled at joining. Injected an incorrect later draft
   observation, confirmed the joined employee remained linked and recovered on a valid retry.
6. Checked manual verification on desktop at 1440 pixels, recruiter readout at 390 pixels and denial for a different
   recruiter. Checked the ATS migration runner twice using a disposable schema copy with its migration ledger.

The cross-application harness was temporary. The HRMS recruitment approval test retains concurrent HTTP replay,
authorization and stage checks. ATS retains worker retry, receipt and validation tests. A deployed pilot must still
check the real assignment, credentials, HTTPS routing, polling under load and mail delivery.
