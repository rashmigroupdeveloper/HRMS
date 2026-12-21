# Master Control operations

## Browser and worker

Signed into the employee portal with a synthetic pinned account against a fresh local PostgreSQL 17 test database.
Acknowledged a failed session-cleanup job with password confirmation, queued and executed its retry, and resolved the
incident. Brought forward a pending mail and verified one saved message in the local outbox. The SMTP check reported
local outbox mode. Started maintenance and verified HTTP 503 for attendance, then resumed and verified HTTP 200.

Queued a database and file backup and ran a restore drill. The worker restored into a disposable database, validated
the restored schema and file hashes, and recorded a completed result. The source database was never the restore target.
Opened Workflows, verified that Permissions required role access, switched to a synthetic authorised role and checked
the account’s scoped access on the Manage page. All nine tabs fit at 320 px and 390 px. Reviewed loading and populated
layouts on desktop and mobile.

## Local schema

Verified the local `hrms_new` target on port 5433, checked for the pending columns and enum labels, took a private
19,482,155-byte PostgreSQL dump, and verified its restore catalog before applying and confirming all three pending
migrations. Test backup storage was isolated. Production worker supervision, SMTP delivery, Kent traffic, backup
volume, separate key custody and out-of-band retention require deployment verification.

## Automated checks

The isolated Master Control suite passed all seven tests. A fresh run with the Leave suite passed 25 of 27 tests.
Two Leave tests failed outside the Master Control workflows. The approval test reported taken leave as zero where it
expected two days, and the holiday-adjustment test stopped on an insufficient-balance error. The broader run also
reported a timeout in the half-day on-duty and leave test. That case passed on the isolated rerun.
