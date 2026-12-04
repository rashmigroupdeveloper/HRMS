# Reminder queue delivery repair — 2026-12-03

Scope: first repair slice from the supplied HRMS QA review. No UI, schema, permission or API contract changes.

Cause: the retry worker used a send-only path. With SMTP unset, Nodemailer successfully produced an in-memory
message, but the worker did not persist it and removed the queue row while incrementing its sent count.

Repair: direct sends and queue retries share the same delivery function. Without SMTP it writes the complete .eml
before returning SAVED_TO_OUTBOX. Retry results count sent and saved-to-outbox separately. Delivery failures update
the existing queue row under the existing attempt/backoff/terminal-failure policy; retry failures do not enqueue a
second copy. The probation reminder/checkpoint transaction stays unchanged.

Verification:

- `npm run test -w backend -- tests/mail-delivery.test.ts`: 5/5 passed. Direct outbox delivery; queued outbox delivery
  with readable body and attachment; injected outbox write failure retaining encrypted pending mail; successful
  transport outcome; rejected transport outcome retaining the existing row. Only the fixture's queued row is selected.
- `npm run test`: 560/560 passed across 105 files, including approval delegation (286.83 seconds).
- `npm run typecheck`: passed after correcting the test fixture's Prisma mock return type.
- `npm run build`: passed; existing large frontend chunk warning remains.
- `npm run lint -w frontend`: passed with the existing HodDialogs.tsx Fast Refresh export warning.
- `npm run check:api-tracker`: passed, 493 documented APIs.
- `npm run check:data-access`: passed, 214 repository functions / 56 watched tables.
- `git diff --check`: passed.

The first focused run exposed that setup-modules had already loaded mail infrastructure before the filesystem mock.
The regression file reloads modules with that fault probe installed; the corrected focused and full runs passed.
The test runner emitted PostgreSQL client.query deprecation warnings. Tests use the configured isolated *_test
database and test outbox; SMTP is disabled. SMTP success/failure outcomes are stubbed at the retry boundary, not a
real receiver. No real message was sent, deployment performed or live SMTP delivery verified.

CLAUDE.md, README.md and BACKLOG.md were updated. Other reported defects and usability follow-ups remain listed in
BACKLOG.md for later stages under the repository's one-stage-per-turn rule.
