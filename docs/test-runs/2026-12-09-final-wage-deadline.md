# Final-wage deadline verification

Tested on 9 December 2026 using synthetic employees and a disposable local database.

## Pending clearance

The browser showed a 27 November exit with clearance pending and a deadline of 2 December. The employee's schedule excluded Saturday and Sunday. The holiday list excluded Monday, 30 November. Tuesday and Wednesday were the two working days. The regular payment on the same page still used its configured monthly deadline of 1 January. The pending entry exposed no amount and could not be selected for a batch.

The automated scenarios also covered an approved exit before a settlement exists, a revised exit date, a published roster day off, a half-day holiday with a working half, and an already-approved regular run that contained the last salary. Whole-company Payroll payments scope was required for pending records.

## Approved and paid

After moving the synthetic fixture to approved status, the payment desk displayed the same 2 December deadline on the approved payment. Sending the test cash batch kept the deadline and the payment in the batch. Marking the batch paid through the payment desk cleared the owed row. The approval status was prepared in the test fixture, and the browser used the standard payment desk and RPC actions for sending and recording payment.

## Calendar and display

The deadline counts two scheduled working dates after the exit. A date with a working half counts as one working day. The overdue count reports elapsed calendar days after the deadline. A missing historical exit date or a calendar without two identifiable working dates in the next 364 days displays an unavailable deadline.

Before, loading, and populated views were captured at 1440 px and 390 px. Tests used local data and synthetic payment records.

## Checks

The 24 focused payroll, settlement, and exit tests passed. The full run passed 648 tests. A pre-existing mail suite initialization failure prevented five mail tests from running. Typecheck, build, frontend lint, API tracker, data-access checks and diff whitespace checks passed.
