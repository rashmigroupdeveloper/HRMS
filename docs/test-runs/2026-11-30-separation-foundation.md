# Separation foundation — 2026-11-30

Branch: `hrms-new`. Foundation stage only; no operational exit workflow or new screen is claimed.

## Approved policy

- Notice uses recorded probation/confirmed appointment terms. Missing terms require an explicit authorized HR resolution; null is not zero.
- After approved LWD ends in IST, business access and HOD appointments must close independently of clearance/payment. Restricted own-document/settlement access remains the future authentication contract.
- Developer Master follows the active role's permissions.

## Implemented

Added separation cases, company exit policies, role-based clearance rules and per-case clearance snapshots. Cases link to the existing approval engine and PayrollSettlement; money calculations remain in payroll. Exit permission and approval catalog entries explicitly say workflow pending. No role grants are changed.

Migration `20261130070000_separation_foundation` was generated with Prisma migrate diff, reviewed, and applied to the local development database. Its partial unique index prevents two SUBMITTED/APPROVED cases for one employee. Notification settings default to disabled/unset. No employees, HOD appointments, logins or settlement amounts were changed by the migration.

Change-history field values require the corresponding exit/clearance access. Probation proposal amounts require Salary access. Existing history scope checks remain in place.

## Verification

- Full suite: **461 tests passed in 88 files**.
- Foundation integration tests cover concurrent open-case rejection, retained withdrawn history, unresolved notice, unchanged employment status, history-value masking and authorized visibility, disabled notification defaults, and preserved clearance snapshots after policy edits.
- `npm run typecheck`, `npm run lint -w frontend`, `npm run build`, `npm run check:api-tracker`, `npm run check:data-access`, and `git diff --check` passed.
- Existing non-failing warnings: HOD dialog Fast Refresh export, frontend chunk size, and pg client.query deprecation during tests.
- Compared the pre-stage diff snapshot for existing frontend, employee document and payroll source changes: all 10 protected diff sections were unchanged. No commit or deployment was made.

## Remaining

Scoped services/APIs and policy controls, ESS submission/withdrawal, approval/notice-waiver handlers, clearance UI, payroll handoff, LWD closure with restricted former-employee authentication, notifications, letters and responsive/access/export verification remain to be implemented. The current manual payroll clearance is unchanged. Probation's remaining workflow stages are separate.

No UI was changed in this stage; desktop/phone screenshot review was not applicable. This database/test verification does not establish end-to-end workflow or production readiness.

Updated rule/status documents: CLAUDE.md, README.md, BACKLOG.md and API_TRACKER.md.
