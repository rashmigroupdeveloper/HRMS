-- CreateEnum
CREATE TYPE "overtime_outcome" AS ENUM ('PAY', 'COMP_OFF');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "access_area" ADD VALUE 'OVERTIME';
ALTER TYPE "access_area" ADD VALUE 'LEAVE_ENCASHMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "approval_feature" ADD VALUE 'OVERTIME';
ALTER TYPE "approval_feature" ADD VALUE 'LEAVE_ENCASHMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "approval_kind" ADD VALUE 'OVERTIME';
ALTER TYPE "approval_kind" ADD VALUE 'LEAVE_ENCASHMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "leave_entry_kind" ADD VALUE 'ENCASHMENT';
ALTER TYPE "leave_entry_kind" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "leave_entry_kind" ADD VALUE 'TRANSFER_IN';

-- AlterTable
ALTER TABLE "leave_ledger_entries" ADD COLUMN     "encashment_id" INTEGER,
ADD COLUMN     "overtime_entry_id" INTEGER,
ADD COLUMN     "transfer_line_id" INTEGER;

-- CreateTable
CREATE TABLE "leave_encashment_policies" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "leave_type_id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "is_enabled" BOOLEAN NOT NULL,
    "maximum_days" DECIMAL(6,2) NOT NULL,
    "retained_days" DECIMAL(6,2) NOT NULL,
    "yearly_days" DECIMAL(6,2) NOT NULL,
    "basis_component_id" INTEGER NOT NULL,
    "monthly_days" DECIMAL(6,2) NOT NULL,
    "earning_component_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "leave_encashment_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_encashments" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "leave_type_id" INTEGER NOT NULL,
    "policy_id" INTEGER NOT NULL,
    "effective_date" DATE NOT NULL,
    "days" DECIMAL(6,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "approval_request_id" INTEGER NOT NULL,
    "amount" DECIMAL(12,2),
    "currency" CHAR(3),
    "approved_at" TIMESTAMPTZ(3),
    "approved_by_id" INTEGER,
    "payroll_run_employee_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "leave_encashments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_transfer_leaves" (
    "id" SERIAL NOT NULL,
    "job_change_request_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "from_company_id" INTEGER NOT NULL,
    "to_company_id" INTEGER NOT NULL,
    "effective_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "company_transfer_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_transfer_leave_lines" (
    "id" SERIAL NOT NULL,
    "transfer_id" INTEGER NOT NULL,
    "leave_type_id" INTEGER NOT NULL,
    "opening_days" DECIMAL(6,2) NOT NULL,
    "carried_days" DECIMAL(6,2) NOT NULL,
    "encashed_days" DECIMAL(6,2) NOT NULL,
    "encashment_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "company_transfer_leave_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_policies" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "is_enabled" BOOLEAN NOT NULL,
    "employment_types" "employment_type"[],
    "workforce_categories" "workforce_category"[],
    "minimum_minutes" INTEGER NOT NULL,
    "rounding_minutes" INTEGER NOT NULL,
    "maximum_minutes" INTEGER NOT NULL,
    "decision_hours" INTEGER NOT NULL,
    "on_breach" "approval_breach_action" NOT NULL,
    "allow_pay" BOOLEAN NOT NULL,
    "allow_comp_off" BOOLEAN NOT NULL,
    "basis_component_id" INTEGER,
    "monthly_hours" DECIMAL(8,2),
    "multiplier" DECIMAL(6,3),
    "earning_component_id" INTEGER,
    "minutes_per_day" INTEGER,
    "expiry_days" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "overtime_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overtime_entries" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "work_date" DATE NOT NULL,
    "policy_id" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL,
    "outcome" "overtime_outcome" NOT NULL,
    "reason" TEXT NOT NULL,
    "approval_request_id" INTEGER NOT NULL,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by_id" INTEGER,
    "amount" DECIMAL(12,2),
    "currency" CHAR(3),
    "payroll_run_employee_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "overtime_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_encashment_policies_company_id_leave_type_id_effectiv_idx" ON "leave_encashment_policies"("company_id", "leave_type_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "leave_encashment_policies_company_id_leave_type_id_version_key" ON "leave_encashment_policies"("company_id", "leave_type_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "leave_encashments_approval_request_id_key" ON "leave_encashments"("approval_request_id");

-- CreateIndex
CREATE INDEX "leave_encashments_employee_id_effective_date_idx" ON "leave_encashments"("employee_id", "effective_date");

-- CreateIndex
CREATE UNIQUE INDEX "company_transfer_leaves_job_change_request_id_key" ON "company_transfer_leaves"("job_change_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_transfer_leave_lines_encashment_id_key" ON "company_transfer_leave_lines"("encashment_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_transfer_leave_lines_transfer_id_leave_type_id_key" ON "company_transfer_leave_lines"("transfer_id", "leave_type_id");

-- CreateIndex
CREATE INDEX "overtime_policies_company_id_effective_from_idx" ON "overtime_policies"("company_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "overtime_policies_company_id_version_key" ON "overtime_policies"("company_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "overtime_entries_approval_request_id_key" ON "overtime_entries"("approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "overtime_entries_employee_id_work_date_key" ON "overtime_entries"("employee_id", "work_date");

-- CreateIndex
CREATE UNIQUE INDEX "leave_ledger_entries_overtime_entry_id_key" ON "leave_ledger_entries"("overtime_entry_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_ledger_entries_encashment_id_key" ON "leave_ledger_entries"("encashment_id");

-- AddForeignKey
ALTER TABLE "leave_encashment_policies" ADD CONSTRAINT "leave_encashment_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_policies" ADD CONSTRAINT "leave_encashment_policies_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_policies" ADD CONSTRAINT "leave_encashment_policies_basis_component_id_fkey" FOREIGN KEY ("basis_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_policies" ADD CONSTRAINT "leave_encashment_policies_earning_component_id_fkey" FOREIGN KEY ("earning_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "leave_encashment_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashments" ADD CONSTRAINT "leave_encashments_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_transfer_leaves" ADD CONSTRAINT "company_transfer_leaves_job_change_request_id_fkey" FOREIGN KEY ("job_change_request_id") REFERENCES "job_change_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_transfer_leaves" ADD CONSTRAINT "company_transfer_leaves_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_transfer_leaves" ADD CONSTRAINT "company_transfer_leaves_from_company_id_fkey" FOREIGN KEY ("from_company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_transfer_leaves" ADD CONSTRAINT "company_transfer_leaves_to_company_id_fkey" FOREIGN KEY ("to_company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_transfer_leave_lines" ADD CONSTRAINT "company_transfer_leave_lines_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "company_transfer_leaves"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_transfer_leave_lines" ADD CONSTRAINT "company_transfer_leave_lines_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_transfer_leave_lines" ADD CONSTRAINT "company_transfer_leave_lines_encashment_id_fkey" FOREIGN KEY ("encashment_id") REFERENCES "leave_encashments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger_entries" ADD CONSTRAINT "leave_ledger_entries_overtime_entry_id_fkey" FOREIGN KEY ("overtime_entry_id") REFERENCES "overtime_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger_entries" ADD CONSTRAINT "leave_ledger_entries_encashment_id_fkey" FOREIGN KEY ("encashment_id") REFERENCES "leave_encashments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_ledger_entries" ADD CONSTRAINT "leave_ledger_entries_transfer_line_id_fkey" FOREIGN KEY ("transfer_line_id") REFERENCES "company_transfer_leave_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_policies" ADD CONSTRAINT "overtime_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_policies" ADD CONSTRAINT "overtime_policies_basis_component_id_fkey" FOREIGN KEY ("basis_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_policies" ADD CONSTRAINT "overtime_policies_earning_component_id_fkey" FOREIGN KEY ("earning_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_entries" ADD CONSTRAINT "overtime_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_entries" ADD CONSTRAINT "overtime_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_entries" ADD CONSTRAINT "overtime_entries_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "overtime_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_entries" ADD CONSTRAINT "overtime_entries_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overtime_entries" ADD CONSTRAINT "overtime_entries_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
