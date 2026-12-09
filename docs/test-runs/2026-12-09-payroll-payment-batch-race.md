# Salary payment batch concurrency

Tested on 9 December 2026 in a disposable local database with synthetic payroll and two separate Payroll payments operators assigned to the same company.

## Sending gets the lock first

Both operators opened the same batch and confirmed their actions while PostgreSQL held its row. After release, **Mark sent** returned HTTP 200 and **Take out** returned HTTP 409. The batch was saved as SENT and the payment stayed IN_BATCH, with no removal recorded. The payment desk showed the person as **In a batch** without a selection control. The automated test also confirmed that creating a second batch was rejected. A recorded return made the payment eligible again.

## Removing gets the lock first

**Take out** returned HTTP 200 and **Mark sent** returned HTTP 400 because the only payment had been removed. The empty batch stayed OPEN without a sent timestamp, and the person became selectable on the owed list. The automated test put the payment into a replacement batch.

## Cancelling gets the lock first

The concurrency test confirmed that giving up the batch closed it and removed its payments together. The waiting send request got a conflict, and the payment could be put into a replacement batch.

## Checks

- All 19 focused payment and tax-reporting tests passed. These included company-scope and read-only restrictions.
- The full suite passed 645 tests. The existing mail initialization error prevented its five mail tests from running.
- Typecheck, build, lint, API tracker and data-access checks passed.
- The two browser sessions exercised the production UI and RPC routes against local PostgreSQL. No bank transfer or production payment was made.
