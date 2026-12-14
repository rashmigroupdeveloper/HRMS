# Access Area Audit Report

**Date:** 2026-12-14  
**Scope:** Read-only audit of all 34 `AccessArea` enum values across `backend/prisma/schema/access.prisma`, `backend/src/modules/accounts/roles/roles.service.ts`, all backend routers/services, and `frontend/src/pages/access/components/labels.ts`.

---

## Executive Summary

1. **Active privilege / gating leaks (giving more access than intended):**
   - `EMPLOYEE_DOCUMENTS` leaks employee salaries through `employee-letters` (`APPOINTMENT_LETTER`, `CONFIRMATION_LETTER`, `SALARY_CERTIFICATE`).
   - `ONBOARDING` bypasses `MEDICAL`, `EMPLOYEE_IDS_BANK`, `EMPLOYEE_PERSONAL_DETAILS`, and `SALARY` gates on pre-joining candidates (unlike `candidates.documents.download`, which enforces them).
   - `SALARY: WRITE` unlocks bulk opening-salary imports and planned stage-pay edits even though `AREA_INFO.SALARY.write` says it does *"Nothing more for now"*.
   - `EMPLOYEES: WRITE` can cancel another person's pending `JOB_CHANGE` / `SALARY_REVISION` approval request without holding `JOB_CHANGE_REQUEST` or `SALARY_CHANGE_REQUEST`.

2. **Over-bundled areas that should be divided:**
   - `PAYROLL` (bundles pay runs/settlements/arrears + Loans & advances + Income tax declarations/proof review/openings + Group-wide statutory/tax rule setup).
   - `ONBOARDING` (bundles Approved Vacancies & CTC budgets + Offer/LOI compensation + Post-acceptance joining formalities/documents/BGV).
   - `ACCESS` (bundles IT Helpdesk login ops/password resets/sessions + Role & data-access administration + Global security rules).
   - `ATTENDANCE_SETUP` (bundles plant rosters/punch uploads + Global shifts/policies/holidays + Attendance exemptions + Month-end payroll attendance lock/unlock).
   - `ORGANIZATION` (bundles org structure masters + `SalaryComponent` statutory/tax flags & `SalaryStructure` formulas).
   - `LEAVE` (lower priority: bundles operational balance adjustments/imports with group-wide `LeaveType` policy setup).

3. **Confusing / misleading names, labels, descriptions, and UI drift:**
   - `JOB_CHANGE_APPROVAL` (`"Approve job & salary changes"`), `JOB_CHANGE_REQUEST`, `SALARY_CHANGE_REQUEST`, `EXIT_TERMINATIONS`, `SALARY`, `PAYROLL`, `ORGANIZATION`, `ACCESS`, `CHANGE_HISTORY`.
   - `AREA_ORDER` (`roles.service.ts`) is missing 12 newer areas; `ACCESS_GROUPS` (`frontend/src/pages/access/components/labels.ts`) is missing 10 newer areas.

---

## 1. Access Areas Giving More Access Than Intended (Gating Gaps)

### 1.1 `EMPLOYEE_DOCUMENTS` leaks employee salaries via `employee-letters`
- **Files:**
  - `backend/src/modules/employee-letters/employee-letters.router.ts` (L7, L11-L18)
  - `backend/src/modules/employee-letters/employee-letters.service.ts` (L128-L196, L353-L371)
  - `backend/src/modules/employees/employees.service.ts` (`getForLetter`, L1164-L1177)
- **Current behaviour:**
  - `issue = () => accessAllProcedure(['EMPLOYEES', 'READ'], ['EMPLOYEE_DOCUMENTS', 'WRITE'])`.
  - `listLetters` and `downloadLetter` hide `CTC_STATEMENT` unless `employeesService.seesPart(viewer, employee, 'SALARY')` is true.
  - **Gap:** `previewLetter`, `issueLetter`, `listLetters`, and `downloadLetter` do **not** require `SALARY: READ` for `APPOINTMENT_LETTER`, `CONFIRMATION_LETTER`, or `SALARY_CERTIFICATE`. Yet `writePdf` injects `annual_ctc`, `monthly_ctc`, `performance_pay`, `total_ctc`, `ctc_table` (full component-by-component salary breakup), `stage_pay_table`, and `confirmed_ctc_table` directly from `getForLetter`.
- **Impact:** Anyone with `EMPLOYEES: READ` + `EMPLOYEE_DOCUMENTS: WRITE` (and no `SALARY` access) can preview or issue a `SALARY_CERTIFICATE` or `APPOINTMENT_LETTER` for any employee in scope and see their full salary. Anyone with `EMPLOYEE_DOCUMENTS: READ` can download previously issued appointment/confirmation/salary-certificate PDFs.
- **Recommended fix:** Gate `APPOINTMENT_LETTER`, `CONFIRMATION_LETTER`, and `SALARY_CERTIFICATE` on `SALARY: READ` in `listLetters`, `downloadLetter`, `templatesFor`, `previewLetter`, and `issueLetter` (mirroring the `CTC_STATEMENT` check), or strip salary fields/tables when the viewer lacks `SALARY: READ` (for issuing a salary certificate, `SALARY: READ` should be mandatory).

### 1.2 `ONBOARDING` bypasses `MEDICAL`, `EMPLOYEE_IDS_BANK`, `EMPLOYEE_PERSONAL_DETAILS`, and `SALARY` on candidates
- **Files:**
  - `backend/src/modules/candidates/documents/documents.service.ts` (L215-L223)
  - `backend/src/modules/candidates/candidates.service.ts` (L389-L399, L711-L734)
  - `backend/src/modules/candidates/joining-form/joining-form.service.ts` (L56-L69, L79-L91, L132-L137)
  - `backend/src/modules/candidates/printed-forms/printed-forms.service.ts` (L153-L156)
  - `backend/src/modules/candidates/offer-letters/offer-letters.service.ts` (L224-L239)
- **Current behaviour vs inconsistency:**
  - `candidates.documents.download` checks `employeeDocumentsService.sensitiveAreasOf(document.type)`, requiring:
    - `EMPLOYEE_IDS_BANK: READ` for `AADHAAR_COPY`, `PAN_COPY`, `PASSPORT_COPY`, `DRIVING_LICENCE_COPY`, `VISA_COPY`, `BANK_PROOF`, `EPF_FORM_11`, `ESIC_FORM_1`, `SIGNED_JOINING_FORM`, `SIGNED_FORMS_PACK`
    - `MEDICAL: READ` for `MEDICAL_FORM`, `MEDICAL_FITNESS_CERTIFICATE`, `SIGNED_FORMS_PACK`
    - `SALARY: READ` for `SIGNED_OFFER_LETTER`
  - **Gap A (Medical):** `candidates.get` (`getCandidateDetails`) returns `medicalResult`, `medicalExamDate`, `medicalExaminer`, and `medicalRestrictions` without checking `MEDICAL: READ`, and `candidates.recordMedical` writes them with only `ONBOARDING: WRITE` (bypassing `MEDICAL: WRITE`). Meanwhile `AREA_INFO.MEDICAL` explicitly states *"See the medical information of candidates' joining forms and of employees"*, and `employees.getByCode` masks those exact pre-employment medical fields behind `MEDICAL: READ` after joining.
  - **Gap B (IDs & Bank / Personal):** `joiningForm.get` (`getJoiningFormFor`), `joiningForm.save` (`saveJoiningFormFor`), and `printedForms.print` (`printFormsFor`) gate the `medical` section on `MEDICAL`, **but do not gate** `identityDocuments` (raw Aadhaar, PAN, passport), `bankAccount` (raw account number, IFSC), `statutory` (PF/ESIC), or `personal`/`familyMembers`/`nominees` on `EMPLOYEE_IDS_BANK` or `EMPLOYEE_PERSONAL_DETAILS`. Thus a user blocked from downloading `AADHAAR_COPY` or `SIGNED_JOINING_FORM` can still read, edit, and print the raw numbers from the joining form.
  - **Gap C (Offer Salary):** `candidates.list`, `candidates.export`, `candidates.get`, and `offerLetters.preview` / `download` expose `annualCtc`, `performancePayAnnual`, `salaryLines`, `stagePays`, and offer/LOI PDFs under `ONBOARDING: READ` alone—even though downloading `SIGNED_OFFER_LETTER` requires `SALARY: READ`.
- **Recommended fix:** Align candidate endpoints with `candidates.documents.download` (and `employees.getByCode`): gate candidate medical result read/write on `MEDICAL`, gate joining-form & printed-form IDs/bank/statutory on `EMPLOYEE_IDS_BANK` (and personal/family on `EMPLOYEE_PERSONAL_DETAILS` if desired), and decide whether offer compensation should also check `SALARY: READ` or if `SIGNED_OFFER_LETTER` / `ONBOARDING` should be aligned after splitting `ONBOARDING`.

### 1.3 `SALARY: WRITE` grants unapproved salary-loading powers despite `AREA_INFO` claiming otherwise
- **Files:**
  - `backend/src/modules/accounts/roles/roles.service.ts` (L88)
  - `backend/src/modules/employees/opening-salaries/opening-salaries.router.ts` (L7)
  - `backend/src/modules/employees/employees.service.ts` (`saveStagePay`, L1607-L1610)
- **Current behaviour:** `AREA_INFO.SALARY.write` says *"Nothing more for now - salary changes are asked for with 'Request salary changes' and go for approval"*. In code, however, `SALARY: WRITE` allows:
  1. Importing/replacing cut-over **opening salaries** without approval (`employees.openingSalaries.*`).
  2. Editing **planned probation/confirmed stage pay** (`employees.saveStagePay`).
- **Recommended fix:** Update `AREA_INFO.SALARY.write` immediately to document these two powers accurately, or split opening-salary cut-over import into its own permission / `PAYROLL` cut-over workflow if needed.

### 1.4 `EMPLOYEES: WRITE` can cancel another person's salary/job-change approval request
- **File:** `backend/src/modules/job-changes/job-changes.service.ts` (L317-L318)
- **Current behaviour:** `approvalsService.registerFeature('JOB_CHANGE', ...)` sets `canCancel: (viewer, placement) => hasLevelAt(viewer, 'EMPLOYEES', placement, 'WRITE')`.
- **Impact:** Someone with `EMPLOYEES: WRITE` (and without `JOB_CHANGE_REQUEST` or `SALARY_CHANGE_REQUEST`) can cancel pending promotion or salary-revision requests.
- **Recommended fix:** Gate `canCancel` on `JOB_CHANGE_REQUEST: WRITE` (for job-only changes) / `SALARY_CHANGE_REQUEST: WRITE` (when salary is included), or `JOB_CHANGE_APPROVAL: WRITE`.

---

## 2. Over-Bundled Areas That Should Be Divided

### 2.1 `PAYROLL` (`Payroll`) — Priority 1
Currently `PAYROLL` bundles **four separate domains** (in addition to `PAYROLL_PAYMENTS` and `STATUTORY_DEPOSITS`, which were already split out):
1. **Monthly Pay Runs, Settlements & Arrears:** `payroll.*`, `payroll.people.*`, `payroll.inputs.*`, `payroll.calculation.*`, `payroll.checks.*`, `payroll.register.*`, `payroll.payslips.*`, `payroll.settlements.*`, `payroll.arrears.*`, `payroll.comparison.*`, `payroll.readiness.*`, `payroll.variance.*`, `payroll.ctcStatements.*`, `payroll.plantReport.*`, `payroll.variablePay.*`.
2. **Loans & Advances:** `loans.*` (`backend/src/modules/loans/loans.router.ts` & `loans.service.ts`) — loan type configuration (`saveType`), creating loans for employees, switching disbursal mode, recording outside-payroll disbursal, pausing/prepaying/cancelling, cut-over bring-over/take-back, and initiating write-offs are all gated solely on `PAYROLL`. There is no `LOANS` area (unlike `OVERTIME` or `LEAVE_ENCASHMENT`).
3. **Income Tax Declarations, Proof Review & Opening Tax Balances:** `payroll.taxDeclarations.*` and `payroll.taxOpenings.*` — a tax/compliance reviewer checking 80C/rent proofs, landlord PANs, and Form 122 openings currently needs `PAYROLL: WRITE`, which also grants full pay-run execution, payslip release, loan administration, and statutory rate editing. Conversely, a payroll clerk entering monthly inputs gets access to everyone's rent proofs and landlord PANs.
4. **Group-wide Statutory & Tax Rule Configuration:** `payroll.statutory.*` (`saveRate`, `savePtSlabs`, `saveLwf`, `saveTaxSlabs`, `saveClaimHead`, `saveDueDate`, `saveSettings`) — changing group-wide PF/ESIC/PT/LWF rates, tax slabs, Code-on-Wages minimum share, and payroll tolerances.

- **Suggested split:**
  - `PAYROLL` — pay runs, inputs, calculation, checks, register, payslips, settlements, arrears, comparisons, CTC statements.
  - `LOANS` — loan types setup and loan administration (`loans.*`).
  - `INCOME_TAX` (or `TAX_DECLARATIONS`) — regime choice windows, proof periods, declaration entry/proof review, opening tax figures, tax workbook.
  - *(Optional)* `STATUTORY_SETTINGS` (or `PAYROLL_SETUP`) — statutory rates, PT/LWF/tax slabs, claim heads, due dates, `PayrollSetting`.

### 2.2 `ONBOARDING` (`Onboarding`) — Priority 1
- **Current bundle:**
  - Approved Vacancies & CTC ranges (`candidates.approvedPositions.*`).
  - Candidate offers, LOI generation, and hiring review submission (`candidates.create`, `update`, `offerLetters.*`, `recruitmentApprovals.submit`).
  - Pre-joining operations: joining form, document verification, background checks, medical recording, and joining confirmation.
- **Problem:** A pre-joining coordinator who only needs to verify candidate documents, run BGV, and complete joining checklists (`ONBOARDING: WRITE`) can also create/edit/close Approved Vacancies, create/edit offers and CTC packages, send LOIs/Offers, and access medical/ID/bank/salary data.
- **Suggested split:**
  - `RECRUITMENT` (or `OFFERS_VACANCIES`) — approved vacancies, candidate creation, offer terms/CTC, LOI/offer sending, hiring approval submission.
  - `ONBOARDING` — post-acceptance joining formalities (joining form, document review, BGV, joining confirmation), respecting `MEDICAL`, `EMPLOYEE_IDS_BANK`, and `SALARY` sub-gates.

### 2.3 `ACCESS` (`Roles & access`) — Priority 2
- **Files:** `accounts.router.ts`, `bulk-logins.router.ts`, `roles.router.ts`, `security.router.ts`.
- **Current bundle:**
  1. **IT Helpdesk / Account Operations:** create logins (single & bulk), reset passwords, unlock/enable/disable logins, list & terminate active sessions.
  2. **Role & Data-Access Administration:** create/update/delete roles, assign roles and company/plant/department slices to employees.
  3. **Global Security Policy:** update `SecuritySetting` (failed-login lockout, session TTL, min password length, password history, reset-code expiry).
- **Problem:** Granting `ACCESS: WRITE` to IT support for unlocking accounts or resetting forgotten passwords also lets them modify global security policy (`security.update`), create/delete roles, terminate sessions, and reassign roles within their data scope.
- **Suggested split:**
  - `USER_LOGINS` — create/enable/disable/unlock logins, reset passwords, view/end sessions.
  - `ACCESS` — roles, permissions, role assignments, and global security settings (or a separate super-admin-only gate for `security.update`).

### 2.4 `ATTENDANCE_SETUP` (`Attendance setup`) — Priority 2
- **Files:** `attendance/shifts/`, `policies/`, `regularization-policies/`, `holidays/`, `holiday-lists/`, `holiday-categories/`, `rosters/`, `punches/`, `exemptions/`, `locks/`.
- **Current bundle:**
  1. **Plant/Operational Scheduling & Punches:** managing rosters, assigning employee shifts, uploading/recalculating/linking biometric punches.
  2. **Global Attendance & Holiday Masters:** shifts, attendance policies (grace/late cuts), regularization windows, holiday lists/categories.
  3. **Attendance Exemptions ("not tracked"):** `exemptions.*` marks employees present without punches (directly drives payroll pay).
  4. **Month-End Attendance Lock/Unlock & Cycle Start:** `locks.*` locks/unlocks the entire group's payroll attendance month.
- **Problem:** A plant timekeeper given `ATTENDANCE_SETUP: WRITE` to upload punches or edit plant rosters can also mark employees "attendance not tracked" (bypassing punches for pay), and group-scoped setup editors can unlock closed payroll attendance months or edit global grace/late-cut rules.
- **Suggested split:**
  - `ATTENDANCE_OPERATIONS` (or `ATTENDANCE_ROSTERS_PUNCHES`) — rosters, employee shift/holiday-list assignments, punch upload/linking.
  - `ATTENDANCE_SETUP` — shifts, attendance/regularization policies, holidays/lists/categories, exemptions, and month lock/unlock (or keep locks under a dedicated/payroll-adjacent gate).

### 2.5 `ORGANIZATION` (`Organization`) — Priority 2
- **Files:** `backend/src/modules/organization/salary-components/*`, `salary-structures/*`.
- **Current bundle:** Org hierarchy/master data (companies, plants, regions, work locations, departments, cost centres, designations, grades, positions) **plus** `SalaryComponent` (PF wage, ESI wage, taxable, Code-on-Wages classification, statutory/loan/settlement roles) and `SalaryStructure` (CTC breakup calculation rules).
- **Problem:** Anyone maintaining plants, departments, or designations (`ORGANIZATION: WRITE` group-wide) can alter statutory wage flags (`pfWage`, `esiWage`, `taxable`, `wageClassification`) that directly change payroll deductions and tax calculations.
- **Suggested split:** Move `salary-components` and `salary-structures` to a **`COMPENSATION_SETUP`** (or `PAYROLL_SETUP`) area.

### 2.6 `LEAVE` (`Leave`) & `APPROVAL_CHAINS` (`Approval chains`) — Lower Priority
- **`LEAVE`:** `LEAVE: WRITE` bundles operational leave balance adjustments/imports/recounts (`balances.*`, `applications.recount`) with group-wide `LeaveType` policy configuration (`types.create`, `types.update`). Could split `LEAVE_SETUP` if policy configuration should be separated from HR balance adjustments.
- **`APPROVAL_CHAINS`:** Bundles configuring/repairing approval chains with reading and creating/revoking manager/HOD **approval delegations on behalf of any employee** in a covered company (`delegations.service.ts`).

---

## 3. Confusing Names, Labels, Descriptions & UI Drift

All labels inspected in `backend/src/modules/accounts/roles/roles.service.ts` (`AREA_INFO`, L16-L154) and `frontend/src/pages/access/components/labels.ts` (`ACCESS_GROUPS`, L33-L37):

1. **`JOB_CHANGE_APPROVAL` (`"Approve job & salary changes"`) — Most confusing**
   - **Why:**
     - Its name implies it is only for approving workflow requests, whereas its primary power is **bypassing the approval workflow** to directly edit job details in `Edit details`, `Bulk MIS`, and Excel import (`mayChangeJobDirectly` in `employees.service.ts`, `bulkUpdateMis`, `imports.service.ts`).
     - It does **not** allow direct salary changes (despite *"job & salary changes"* in the label).
     - Its `read` description says *"Nothing on its own - View and Edit are the same here"*, which is false: `READ` does nothing, and `WRITE` is required everywhere.
   - **Suggestion:** Rename to `"Direct job edits & change approval"` (or split direct job edits from approval-step authority) and fix the `read` description to clearly state View grants nothing.

2. **`JOB_CHANGE_REQUEST` (`"Request job changes"`) & `SALARY_CHANGE_REQUEST` (`"Request salary changes"`)**
   - **Why:** Both have `read: 'Nothing on its own - View and Edit are the same here'`, contradicting the backend checks (`employeesService.assertCanChange(viewer, employee, 'JOB_CHANGE_REQUEST', ...)` and `hasLevelAt(viewer, 'SALARY_CHANGE_REQUEST', at, 'WRITE')`), which require `WRITE`. Giving `READ` grants nothing.
   - `SALARY_CHANGE_REQUEST` description also omits that it gates **Arrears requests** (`kind: 'ARREARS'`) and **Bulk annual salary revisions from Excel** (`jobChanges.bulkRevisions.*`, which requires `SALARY_CHANGE_REQUEST: WRITE` + `SALARY: READ` + `EMPLOYEES: READ`).

3. **`EXIT_TERMINATIONS` (`"HR termination authority"`)**
   - **Why:** `read` says *"View termination subjects within scope"*, but **no endpoint checks `EXIT_TERMINATIONS: READ`** (`separations.subjects` and `separations.terminate` in `separations.router.ts` both require `EXIT_TERMINATIONS: WRITE`).

4. **`SALARY` (`"Employee · Salary"`)**
   - **Why:** `write` says *"Nothing more for now - salary changes are asked for with 'Request salary changes' and go for approval"*, which is inaccurate—`SALARY: WRITE` currently gates `employees.openingSalaries.*` and `employees.saveStagePay`.

5. **`PAYROLL` (`"Payroll"`)**
   - **Why:** Name does not indicate that it also controls **Loans & Advances**, **Income Tax Declarations & Proofs**, **Opening Tax Figures**, and **Annual CTC Statements**.

6. **`ORGANIZATION` (`"Organization"`)**
   - **Why:** Name does not indicate that it also controls **Salary Components** and **Salary Structures**.

7. **`ACCESS` (`"Roles & access"`)**
   - **Why:** Name does not indicate that it also controls **IT Helpdesk login operations** (bulk logins, password resets, unlocks, disabling, session termination) and **Global Security Rules**.

8. **`CHANGE_HISTORY` (`"Change history"`)**
   - **Why:** `read` text only mentions *"salary and medical values"* being gated separately, whereas `change-history.service.ts` (`neededAccess` & `PAYROLL_HISTORY_ACCESS`) gates ~20 areas (personal details, IDs/bank, documents, onboarding/positions, payroll, payroll payments, overtime, leave encashment, exits, assets, probation, approvals/delegations, etc.).

9. **Roles & Access UI ordering & grouping drift**
   - **`AREA_ORDER`** (`backend/src/modules/accounts/roles/roles.service.ts`, L225-L248) lists only 22 of the 34 areas; the 12 newer areas (`PAYROLL_PAYMENTS`, `STATUTORY_DEPOSITS`, `PROBATION_REVIEWS`, `OVERTIME`, `LEAVE_ENCASHMENT`, `EXIT_MANAGEMENT`, `EXIT_CLEARANCE`, `EXIT_TERMINATIONS`, `EXIT_INTERVIEWS`, `ASSETS`, `CANTEEN`, `GUEST_HOUSE`) fall to the bottom in enum order.
   - **`ACCESS_GROUPS`** (`frontend/src/pages/access/components/labels.ts`, L33-L37) lists only 24 of the 34 areas; the 10 newest areas (`PROBATION_REVIEWS`, `OVERTIME`, `LEAVE_ENCASHMENT`, `EXIT_*`, `ASSETS`, `CANTEEN`, `GUEST_HOUSE`) are missing from all three category tabs (`People & pay`, `Time & tasks`, `Administration`) and only appear under `All areas`.

---

## 4. Suggested Implementation Sequence (for the next agent)

> **Note for implementing agent:** Follow `CLAUDE.md` and `AGENTS.md` (especially `CLAUDE.md` sections 2, 4, 6, 7, 8 — schema changes require user confirmation, update `API_TRACKER.md`, `CLAUDE.md`, `README.md`, `BACKLOG.md` in the same change, and run `typecheck`, `lint`, `build`, `check:api-tracker`, `check:data-access`, and relevant Vitest suites).

1. **Phase 1 — Fix active gating gaps (no schema enum migration needed):**
   - Gate `APPOINTMENT_LETTER`, `CONFIRMATION_LETTER`, `SALARY_CERTIFICATE` in `employee-letters` on `SALARY: READ`.
   - Gate `candidates.get` medical fields & `candidates.recordMedical` on `MEDICAL` (`READ`/`WRITE`); gate candidate `joiningForm` & `printedForms` IDs/bank/statutory on `EMPLOYEE_IDS_BANK` (and personal/family on `EMPLOYEE_PERSONAL_DETAILS`).
   - Tighten `JOB_CHANGE` `canCancel` so `EMPLOYEES: WRITE` alone cannot cancel salary/job-change approval requests.
2. **Phase 2 — Fix misleading `AREA_INFO` texts and UI ordering/grouping:**
   - Update `AREA_INFO` for `JOB_CHANGE_APPROVAL`, `JOB_CHANGE_REQUEST`, `SALARY_CHANGE_REQUEST`, `EXIT_TERMINATIONS`, `SALARY`, and `CHANGE_HISTORY`.
   - Add all 34 areas to `AREA_ORDER` (`roles.service.ts`) and `ACCESS_GROUPS` (`labels.ts`).
3. **Phase 3 — Split over-bundled `AccessArea` enums (with Prisma migration + role-permission backfill for existing roles):**
   - `PAYROLL` → split out `LOANS`, `INCOME_TAX` (declarations, proof review, openings), and optionally `STATUTORY_SETTINGS`.
   - `ONBOARDING` → split out `RECRUITMENT` (approved positions, offers, LOIs, hiring reviews).
   - `ACCESS` → split out `USER_LOGINS` (login creation, password reset, unlock, disable/enable, sessions).
   - `ATTENDANCE_SETUP` → split out `ATTENDANCE_ROSTERS_PUNCHES` (rosters, shift assignments, punch uploads/linking).
   - `ORGANIZATION` → move salary components & salary structures to `COMPENSATION_SETUP`.
