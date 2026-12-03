# Canteen payroll deductions — schema and control proposal, 3 December 2026

Status: schema and controls approved by the user on 3 December 2026; implemented locally. Combined verification is recorded separately. No real sample bookings have been imported.
The existing uncommitted raw-punch work is preserved (before.patch under /tmp/hrms-canteen-20261203/).

## Confirmed business choices

The source is the exact Canteen Report layout supplied by the user. It covers 26 October–25 November 2026,
34,600 booking rows and 1,453 employee codes. Four Snacks rows lack both Actual Price and Total Actual Price;
these are not inferred from Item Price. Sample fingerprint:
b1306fa164df0aa4c832cfbb3618cb4df29c251aa721e2d0ac675fb9b57f8d71.

The user chose Total Actual Price as the employee charge basis before new discounts, and legal company/department
as the policy placement. Source Company/Department text is reconciliation evidence, never authority. Registered employee codes and recorded job placement as of consumption are used; unknown codes and missing placement are excluded for review.
No price, subsidy, employee or department classification is guessed from names.

Policy precedence: company+department override → company default → shared group default. Normal full-cost charge,
percentage discount and Free are explicit choices. A paused/missing policy leaves usage for review, not an assumed free
meal. New policy versions never rewrite released charges. Super Admin configures policies; verified technical Master
also needs its active role's Canteen Edit for the whole target company/group, preserving the user's earlier access rule.
Other scoped Canteen operators import/review usage; payroll collection needs existing whole-company Payroll authority.

## Approved schema

Every model has id, createdAt/By and updatedAt/By. Money uses Decimal to paise; source prices are INR as the supplied
Item Price(Rs.) header states. Relations are actual foreign keys, not names. These are all fields of this proposal:

1. **CanteenPolicy**: companyId? (shared default), departmentId? (only with a company), version, effectiveFrom,
   isEnabled, mode (FULL_COST / DISCOUNT_PERCENT / FREE), discountPercent?, deductionComponentId?, authorisationReference.
   A charged policy requires an existing active monthly DEDUCTION component with no statutory/loan/settlement role.
   The required reference records HR's policy authority/reason. New versions are immutable. No rates/discounts are seeded.
2. **CanteenImport**: fileName, fileHash, fileStorageKey, rowCount, addedCount, duplicateCount, skippedCount,
   fromDate, toDate. Original upload retained under a readable storage key for reconciliation, never a public path.
   Metadata is own-source or group scope; original multi-company file download is restricted to group authority.
3. **CanteenBooking**: importId, sourceRowNumber, sourceKey (unique file-hash+physical-row identity), fingerprint
   (cross-file duplicate review), employeeId, companyId, plantId, departmentId (legal placement at consumption),
   consumedAt, foodType, quantity, actualUnitPrice?, actualTotal?, itemUnitPrice?, itemTotal?, deviceName?, deviceCode?,
   transactionLocation?, sourceSnapshotEncrypted, duplicateReason?, actualUnitPriceOverride?, correctionReason?,
   correctedAt?, correctedById?. Source values remain immutable; a verified price correction is separate, dated,
   attributed and reasoned. A missing source actual price remains missing until corrected or explicitly Free.
   Source snapshots retain the other supplied columns without exposing untrusted identity/department as authority.
4. **CanteenCharge**: bookingId, revision, policyId, basisAmount?, amount, currency, releasedAt, releasedById,
   payrollRunEmployeeId?, voidedAt?, voidedById?, voidReason?. One active charge per booking (partial unique index),
   unique booking+revision. This freezes the policy calculation and billing placement through its booking. Discount
   amount is derived from frozen basis minus final amount, not another balance column. A Free item can be zero with
   unknown provider cost clearly flagged. Corrections before final payroll void and replace, preserving prior revisions;
   finalized charges are never silently edited or made collectible again. Void requires a reason and is refused after
   payroll is sent/finalized. A linked draft is invalidated/released before revision.

Add `AccessArea.CANTEEN` and its View/Edit descriptions. Add `PayrollWarning.CANTEEN_PENDING` (or the owning existing
payroll-warning enum's equivalent) so unreviewed usage is visible before sending payroll; the ordinary payroll warning
acknowledgement records why payroll may proceed. Add relation arrays on Employee, Company, Plant, Department,
SalaryComponent and PayrollRunEmployee. No new salary calculation, payment engine or duplicate approval system.

## Import and payroll integrity

Exact same file+row is idempotent. Cross-file matching booking evidence is a possible duplicate, not silently assumed
a second meal: block it for review; explicitly keeping a separate legitimate booking requires a reason. Row serial is
not a vendor transaction ID. Invalid totals, unknown employee codes and outside-scope data are never posted to salary.
The raw intake and a charge release are separate actions; nobody releases or manually reprices their own charge.

Before release, show meal counts, original full cost, policy discount, employee charge and clear exceptions by employee/
department/company. Free meals remain visible as zero employee charge. Payroll consumes released charges once through
source reservations on PayrollRunEmployee, aggregates on the configured deduction component, retains manual-input
conflict checks and the existing aggregate deduction safeguards. Removing a draft member releases its reservation;
recomputing cannot deduct twice. Arrears reuse already-collected frozen sources on both historical calculations.
Late/released historical charges stay visible with their original period; no silent reassignment to another employer.
Company transfer readiness must not orphan an approved unpaid source-company charge.

## UI direction

An operational Canteen workspace, following the existing Warm Editorial system: compact period/company controls,
clear full-cost → discount → employee-charge breakdown, employee/department daily or period tables, meal evidence,
searchable exception queue and matching Excel. The primary work is visible first; policies use a protected drawer with
Normal / Discount / Free choices and a live numerical example. Restrained warm gradients, tabular money and explicit
labels, responsive phone rows, matching loading states and visible next action. No invented charts, financial defaults
or decorative metrics.

## Legal/reference boundary

Existing payroll deduction checks remain central. Official sources consulted:
- https://www.labour.gov.in/static/uploads/2025/06/c328da14bbb15fc4ad571dc33e7a4ab3.pdf
- https://www.indiacode.nic.in/bitstream/123456789/15793/1/aA2019-29.pdf
Sections 18 and 22 describe authorised deductions/service acceptance and deduction limits. This proposal does not
establish the company's legal authority/employee agreement or seed a recovery rate; HR supplies its policy reference.
Only the user's confirmed full-cost basis and legal-placement choice are treated as configured business requirements.
