# Exit policy controls and resignation submission — 2026-11-30

Branch: `hrms-new`. Local implementation; not deployed. No schema additions or new library in this stage.

## Delivered

- `/manage/exits`: current-placement-scoped exit register, company/status filters, pagination, authorized case drawer and matching Excel export (20,000-row cap).
- Company clearance policy: whole-company View/Edit, capability-based role choices, named required/optional and active/paused responsibilities, add/remove/save, revision protection and protected unsaved input. Existing case assignments remain copied snapshots.
- `/ess/exits`: session-owned request history, recorded appointment notice, resignation form, readable review before confirmation, shared approval routing and pending withdrawal. Neither form input nor Master can substitute another employee identity.
- Scoped HR resolution of missing appointment terms with source/reason and actor/time attribution; no self-resolution. Unknown notice is not zero. Actual confirmation date selects applicable terms. Short notice approval is blocked pending the separate waiver stage; month ends clamp conventionally.
- Shared approvals: resignation kind/tab, case facts in the approval drawer, rollback on unresolved/short notice or changed employment, rejected/withdrawn history. Worker also registers the handler for existing approval retries/time limits.
- Master Control shortcut requires the active role's Exit management access. Roles & access and Approval rules remain the configuration surfaces for grants and routing. No automatic grants or role-name checks.

## Boundaries

Approval saves the requested LWD as the approved case date. It does not yet alter employee status/leaving date, HOD appointments, login access, clearance decisions, settlement or money. Notice waivers, agreed-date amendments, scheduled closure with restricted former-employee self-service, clearance decisions, dedicated exit reminders, letters and payroll handoff remain in BACKLOG. Notification settings are not exposed as working controls before scheduling exists.

## Verification

- Five focused integration tests passed: company/plant scope, whole-company policy gates (partial rows do not combine), read-only denial, invalid responsibility roles, stale edits, duplicate/open cases, session identity, copied clearances, matching scoped Excel content, shared withdrawal, missing-term resolution, approval rollback and short-notice blocking.
- Browser checks on synthetic records: policy edit/save and drawer close, review/confirm submission, copied clearance, withdrawal and case/approval status, register and actual Excel download. No overflow at 1440 or 390; no browser console errors in these checks.
- Before/after screenshots reviewed against `.claude/agents/ui-critic.md`. Existing pay/career screens supplied incumbent reference at both widths. New policy/register/own-request loaded and held-loading captures, editor and submission drawers checked at both widths. Visual reviewer found missing phone notice label and ISO date in review; both fixed and rescored resolved, with no visible regressions from those fixes.
- React review: unconditional hooks; scoped query enabling; inferred RPC types; controlled form fields; native labels, focus styles and disabled states; shared FormDrawer discard protection; no new styling library or palette.
- Source protection: compared pre-stage diff snapshot for existing employee/document/payroll source changes; all 10 protected sections unchanged. Existing untracked payroll variance/document components were not edited.
- The first full regression run overlapped edits to the new setup behavior and test assertions, so it mixed revisions and produced three cascading failures in the new test file. The stable focused rerun passed; a clean full rerun and final required check results are recorded below when complete.

Screenshots and logs: `/tmp/hrms-exit-controls/` (local QA evidence; session tokens are not part of project documentation). No production records were touched. Browser fixture data is synthetic.

Docs updated: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md and this record. Older statements that no resignation record/page exists were corrected; the pending closure and payroll boundaries remain explicit.


## Final results

- Clean full regression: **466 tests passed in 89 files**; final focused run: five tests passed.
- Final typecheck, frontend lint, full build, API tracker (380 APIs), data-access check and diff whitespace check passed.
- Existing non-failing warnings remain: HOD dialog Fast Refresh export, frontend bundle-size advisory and pg query deprecation in tests.
- Browser HR notice resolution also passed: authorized colleague entered one month and an appointment source; refreshed case showed the saved source, with no overflow/console errors on phone.
- Visual verdict: initial fix; both listed findings were rescored resolved and the reviewer returned ship for those fixes. Documentation reviewer confirmed incumbent tokens/components and identified older backlog/HOD descriptions; those were corrected.
- Synthetic preview company, two employees, policies, cases, approval requests, role, sessions and fixture-only local outbox messages were removed after verification. Automatic audit history remains. No real employee or grant was removed.
- Initial standard dev startup ran the existing worker once; it was stopped before exit UI testing, which used API/web only. Existing worker logs recorded its usual attendance/leave/approval jobs. This stage adds no exit scheduler and changes no existing job policy.

Development hot reload briefly refused requests while the API restarted during source edits; final stable browser checks completed without console errors. API/web processes started for this verification were stopped afterward.
