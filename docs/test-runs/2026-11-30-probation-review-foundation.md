# Probation review foundation — 2026-11-30

The user approved the workflow schema, salary proposal lines, reminder checkpoints, dedicated permission area and
approval kind. This stage implements the persistence/configuration foundation only. It does not implement the full
workflow, manager/HR UI, reminder delivery, salary application or automatic letter issuance.

Added `ProbationReview` (unique employee/due-date cycle) and `ProbationReviewSalaryLine`, a unique optional review link
on EmployeeLetter, PROBATION_REVIEWS access metadata and PROBATION_REVIEW approval metadata. Dates, evaluations,
application and reminder queue checkpoints have actor attribution. Approval state stays in the existing approval
engine. Salary proposal amounts follow EmployeeSalary units and do not change live salary. Reminder queue timestamps
are not delivery receipts. Existing reports and manual employee functions remain unchanged.

Migration `20261130060000_probation_review_foundation` is additive. `prisma migrate dev --create-only` applied pending
arrears/settlement migrations locally, then refused its unique-index warning in this non-interactive environment.
Generated the migration using Prisma's `migrate diff --from-config-datasource --to-schema ... --script`, reviewed it,
and applied with migrate deploy. No handwritten SQL, reset, table drop or production database change. Client generated.

Protection: saved pre-existing diff to a temporary local file before edits. All 10 protected pre-existing source diffs
(document queue, payroll wiring and frontend pages/components) compare byte-for-byte unchanged. Existing untracked
variance/document work was not edited, committed, deleted or moved. Shared docs received labelled foundation notes.

Required checks: typecheck, frontend lint, build, API tracker and data-access checks passed. API count remains 370;
data-access check covers 165 readers and 48 watched tables. Full suite passed: **459 tests in 87 files**, including the new persistence test.
Existing non-failing Fast Refresh/bundle-size/pg deprecation advisories remain.

The new integration test checks cycle uniqueness, independent extension-cycle persistence, automatic audit capture,
and proposal isolation from EmployeeSalary. No end-to-end workflow or visual testing is claimed: this stage adds no
review API or screen. Existing configuration labels explicitly mark the workflow as pending implementation.

Remaining: scoped read/change services; ESS manager evaluation with self-review exclusion; HR proposals through the
shared approval chain; effective-day salary/date application and conflict checks; durable reminders with authorized
recipients; one linked template-rendered PDF per confirmed review; exports and a responsive reviewed workspace.
A separation recommendation is not a completed employee exit; the separation workflow remains a later stage.

Docs updated: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md and this record.
