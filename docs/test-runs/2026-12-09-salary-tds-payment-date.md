# Salary TDS by payment date · 9 December 2026

The stage uses the calendar date saved when an approved salary payment is marked paid. The payroll month remains on
the workpaper for reconciliation. The payment month drives the quarter, due-date settings, challan allocation,
reminders and the employee's statutory deposit status.

## Browser run

Used the local app against the isolated test database and a synthetic operator scoped to one company. No bank
instruction or statutory submission was sent.

| Step | Result |
| --- | --- |
| Create a synthetic cash batch in Salary payments and mark the June 2026 payroll paid on 6 July | The July Statutory deposits page showed ₹1,700 of salary TDS, even though the company had no July payroll run. |
| Open the July salary line and record a synthetic ₹1,700 challan dated 10 July | The challan was saved in July and the workpaper showed ₹1,700 deposited. |
| Request the salary TDS sheet for April–June 2026 | No salary payments or challans for the quarter. |
| Download the salary TDS sheet for July–September 2026 | The workbook contained the employee's June payroll month, 6 July salary payment date, ₹1,700 TDS and ₹1,700 deposited. |
| Check the statutory deposits page and export dialog at 1440 px and 390 px | The payment-month wording and controls were visible and the dialog fit both widths. |

## Automated coverage

The tax-year integration tests exercise separate payroll and payment months, a quarter boundary and the April tax-year
boundary. They cover sent and held payments, returned payments and retry, the payment-month due date and reminder,
whole-company scope, challan reconciliation, employee deposit status and the annual payment-date workbook.

Existing salary challans retain their recorded month. Finance can review unmatched figures without guessing old payment
dates. The consultant fees workpaper uses payroll months until the book-credit date can be captured. The payroll-month
calculation workpapers and the actual Salary payments sheet are labelled separately.

The full backend run reported 639 passing tests. The pre-existing failure initializing `mail-delivery.test.ts`
skipped its five tests with `employeeCodeSchema` undefined. Typecheck, build, API tracker and data-access checks
passed. Frontend lint reported the existing Fast Refresh warning in `HodDialogs.tsx`.
