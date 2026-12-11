# Two-cycle company simulation — 4 December 2026

User explicitly requested the current application database, 250 dummy employees, the hierarchy and two months of attendance, leave, comp off and payroll. User authorized database-wide attendance locking/unlocking. No database reset, schema migration, new library or application business-code change was made by this task.

Removed on 10 December 2026 at the user's request: all 500 dummy employees (both simulation companies), their logins, attendance, leave, the two finalised 2100 payroll runs, the fictional payments and the payslip files. The empty company rows were left in place. Real company headcounts were unchanged.

## Dataset and dates

- Active simulation: company **12**, **SIMMX8UULPP DUMMY simulation**, employee codes `SIMMX8UULPP001`–`SIMMX8UULPP250`.
- Five departments, five reporting managers, five appointed HODs; named HR, payroll, Finance, CEO and Super Admin roles. All 250 have synthetic login rows; passwords are invalid fixture hashes, not usable credentials.
- Process-local clock only: 26 December 2099–25 January 2100 and 26 January–25 February 2100. Computer/server clocks were not changed. Far-future dates prevent fictional statutory settings becoming current payroll rates. The ordinary application clock cannot perform historical employee actions in this dataset until those simulated dates.
- Fictional monthly basic salary: ₹30,000; six-day pattern, Saturday half day, Sunday off. Fictional statutory settings start in 2099, marked `made up for tests`, synthetic State ZX. These are demonstration fixtures, not statutory/legal verification. No PF-applicable employee configuration was introduced; this cohort does not verify actual PF/ESIC/TDS deductions.
- The first harness attempt used the wrong approval-step response property. A mistaken restart created an additional 250-person fixture in company **11**, `SIMMX8UTOXV`. Its company was inactive, employees marked EXITED and all 250 logins disabled. Thus **500 dummy employee rows were created in total; 250 belonged to the active simulation**. Original ten employee identities were retained. Those 500 rows were removed on 10 December 2026.

## Executed flows

Imported Recognition-format CSV through the actual preview/token/commit services: 12,725 punches in cycle 1, 13,225 in cycle 2, total **25,950**. Both imports reported recalculation successful, zero conflicts, zero unmatched codes and zero unknown directions.

Every cohort contains 25 people; employee actions run for indices 10–249 (24 per cohort) to leave senior fixtures outside employee-request loops. Ten cohorts model approved missed-punch regularization; pending regularization; direct HR correction; complete absence; approved paid leave; pending leave; approved LWP; approved on duty; Sunday work earning comp off; and ordinary attendance. All 250 participate in both payroll runs.

- Named reporting manager → HOD → HR approvals actually decided through the shared approval service.
- 48 comp-off claims approved. Duplicate claims refused. Twenty-four employees used earned comp off in cycle 2.
- 48 regularization requests intentionally pending and 48 leave applications intentionally pending. Pending requests did not make attendance paid.
- Additional on-duty cases verified self-approval refusal; manager send-back, requester correction/resubmission and complete reapproval; rejection with a reason; employee withdrawal.
- HR corrections before cutoff succeeded. Corrections while each attendance period was locked were refused.
- Payroll preparer acknowledged other employees' warnings; HR independently acknowledged the preparer's warnings. Finance and CEO approved payroll as separate role steps.
- Runs **5** (January 2100) and **6** (February 2100): FINALISED, 250 members each, zero held employees.
- **500 fictional cash-payment records** recorded as PAID through payment services. Finance's own payment was handled by HR. These records do not transfer money.
- **500 payslip PDFs** generated and released through payslip services, 250 for each run.

## Independent reconciliation

`company-process-simulation-review.ts` independently counts paid half-days from each run's saved days and checks `round(30000 × paid halves / total halves)` against the saved basic earning for every member. It independently sums earning minus deduction lines and compares the result to exactly one PAID payment per person. **500/500 comparisons passed**.

Representative ordinary employees with 31 payable days received ₹30,000 basic; unresolved missed punch, absence, pending leave and approved LWP with 30 payable days received ₹29,032. Approved paid leave, on duty and regularization preserved full basic. Senior fixture exceptions are retained in the evidence; totals are not inferred from cohort labels.

Recomputing a finalized payroll was refused. After the periods were reopened, HR corrected one unpaid attendance day in each cycle; every saved payroll line remained byte-for-byte unchanged. This proves final-pay preservation, not payment of subsequent arrears. A future arrears run was not part of this two-run reconciliation.

Original lock state restored and asserted: May 2026 remains locked; January/February 2100 remain open. Lock/unlock history and simulation records remain. Global final attendance calculations also generated far-future attendance for other employees; current-period attendance was not recalculated by these two locks.

## Evidence and boundaries

- Scripts: `backend/scripts/company-process-simulation.ts`, `backend/scripts/company-process-simulation-review.ts`.
- Machine-local evidence: `/tmp/hrms-company-simulation.json`, `/tmp/hrms-company-reconciliation.json`, `/tmp/hrms-company-final-stats.json`; detailed logs with the same prefixes.
- These are service/repository/database/job simulations, **not 250 browser login sessions**. Actor contexts use broad synthetic grants. Distinct least-privilege roles, actual session/header resolution, phone/desktop usability, real biometric connectivity, banking delivery, real mail delivery, statutory compliance, and every HRMS module are not established by this run. No UI code was changed by this task.
- Existing test suite provides additional regression coverage separately; it uses the repository's ordinary configured test database. The 250-person simulation itself ran entirely in the application database.

Both scripts require `--run-on-application-database`. The company script requires `--resume` when its machine-local report already exists and skips cycles recorded complete. These are run-specific operational harnesses: inspect retained state before resuming a partially completed phase. They are not a general reset/cleanup facility.

## Repository checks

Typecheck, build, frontend lint, API tracker and data-access checks were run. Frontend lint retains a pre-existing Fast Refresh warning in HodDialogs.tsx; build retains the bundle-size warning. Full-suite result is recorded below after completion.
