# Statutory deduction cap verification

Tested on 9 December 2026 with synthetic accounts and a disposable local database.

## Regular payroll

The run calculated gross pay of ₹20,000 and statutory wages of ₹15,000. Using **Work out pay** in the browser, a ₹7,500.01 deduction held the employee. Reducing the deduction to ₹7,500 and calculating again saved net pay of ₹12,500. The payroll APIs returned the same results.

The automated scenarios also checked the hold for an unclassified earning, an add-back using signed arrears and employer PF, and rounding down to a paisa.

## Final settlement

The browser and payroll APIs showed the same ₹7,500 cap. With ₹1,000 in other deductions, the settlement took ₹6,500 of the ₹12,000 notice recovery and showed ₹5,500 owed. The full ₹30,000 gratuity stayed payable. Net settlement was ₹42,500.

A separate automated scenario sent and approved a settlement whose outstanding loan used the remaining allowance. Notice recovery was zero and the full requested notice amount remained visible as owed. The approved loan ledger reflected only the amount taken.

## Validation

- The wage classification was saved through the Organization form and read back from the API. The form and settlement were checked at 1440 px and 390 px. The existing settlement table scrolls horizontally on phones.
- The six focused backend suites passed all 63 tests. The full run passed 641 tests. One canteen payslip test timed out, and the pre-existing mail initialization error skipped five mail tests. The canteen payslip suite passed both tests on a separate run.
- Typecheck, frontend lint, build, API tracker, data-access check and diff whitespace check passed.
- Salary-component changes still require group-wide Organization Edit. Payroll calculations still require whole-company Payroll Edit, and payroll amounts still require whole-company Salary View.

## Production setup

Apply the migration and classify the earnings components before processing payroll under the new cap. Withdraw and recalculate any runs that are still awaiting approval and were submitted under the previous rule. The test database and browser accounts were disposable.
