# Local ATS linked sign-in · 22 December 2026

The active ATS API connected to interview_scheduling on port 5432. Its 17 migrations were verified after a backup. The separate 5433 ATS copy was untouched. The HRMS database hrms_new on port 5433 was backed up before deploying the two-table sign-in migration. The sign-in configuration uses a dedicated local secret.

A read-only comparison found both an employee-code and work-email match for 162 of 163 active ATS users. This count does not establish unique eligibility, login readiness or hiring access. The owner had a different work email and retains independent ATS sign-in. No application accounts were linked in this exercise.

In a separate test database, a group-wide HRMS access editor confirmed an account link with password re-entry. Chrome at 1440 and 390 px opened ATS through the workspace menu, completed the authorization screen and received a connected manager session from the ATS callback. The desktop check verified that connected logout ended the originating HRMS browser session. The phone check verified rejection after unlinking a live session. This test used synthetic accounts, a temporary ATS database, the actual ATS sign-in router and the HRMS test API. It did not exercise production deployment or real staff.

The portable test in backend/tests/ats-signin.test.ts checks administrator access, password confirmation, exact callback, verifier, replay and unlink. The live local servers accepted the configured client credentials and returned inactive for an unknown session and no match for an unknown employee. HRMS sign-in does not activate the separate hiring integration.

## Subsequent local cutover

The operator then approved the 162 exact staff matches and the account RML033903 for recruitment sync. Verified and linked all staff in one HRMS transaction. A repeat read found all 162 links. The 58 temporary-password accounts remain gated. The ATS owner keeps a separate reserved login at core_developers@rashmigroup.com. HRMS stores anoop.singh@rashmigroup.com as the primary work address and accepts the reserved address as a login alias only for the pinned account. The ordinary integration role has only Onboarding Edit. No other account was assigned.

The clean archive was restored to an empty database, validated against all 18 migration receipts and compared by ID and employee code with the approved roster. The local active database kept its existing account passwords. The archive contains setup markers in place of all password hashes. The owner must complete SMTP verification on a new installation.

A combined synthetic test used HRMS browser login, ATS connected manager authorization, manager submission, HOD, TA and CEO decisions, worker registration and retry, allocation, interview and selection, HRMS draft, hiring review, both online acceptances, joining form and completed joining. ATS observed JOINED and the employee ID. Other participants used test sessions or service calls, worker batches were driven explicitly, letter rendering was stubbed and test acceptance codes were seeded. No production login, email, document delivery or real employee joining was exercised.

Of 157 local manager or business-head requesters, 65 had a distinct approval route including 25 with a temporary password. 85 had a working plant inconsistent with their cost centre, three had no current HOD and four would self-approve. The local private exception report identifies them. No reporting lines or HRMS approvals were changed.
