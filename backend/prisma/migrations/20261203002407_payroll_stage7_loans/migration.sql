-- CreateEnum
CREATE TYPE "loan_method" AS ENUM ('REDUCING_BALANCE', 'FLAT', 'NO_INTEREST', 'SALARY_ADVANCE', 'TRAVEL_ADVANCE');

-- CreateEnum
CREATE TYPE "loan_status" AS ENUM ('REQUESTED', 'APPROVED', 'ACTIVE', 'CLOSED', 'REJECTED', 'CANCELLED', 'WRITTEN_OFF');

-- CreateEnum
CREATE TYPE "loan_disbursal_mode" AS ENUM ('WITH_SALARY', 'OUTSIDE_PAYROLL');

-- CreateEnum
CREATE TYPE "loan_recovery_kind" AS ENUM ('OPENING', 'INSTALMENT', 'PREPAYMENT', 'SETTLEMENT', 'WRITE_OFF');

-- CreateEnum
CREATE TYPE "loan_role" AS ENUM ('DISBURSAL', 'RECOVERY', 'INTEREST');

-- AlterEnum
ALTER TYPE "approval_feature" ADD VALUE 'LOANS';

-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'LOAN';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "statutory_parameter" ADD VALUE 'LOAN_BENCHMARK_RATE';
ALTER TYPE "statutory_parameter" ADD VALUE 'LOAN_BENEFIT_EXEMPT_LIMIT';

-- AlterTable
ALTER TABLE "payroll_run_lines" ADD COLUMN     "loan_id" INTEGER;

-- AlterTable
ALTER TABLE "salary_components" ADD COLUMN     "loan_role" "loan_role";

-- CreateTable
CREATE TABLE "loan_types" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "method" "loan_method" NOT NULL,
    "interest_rate_percent" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "min_service_months" SMALLINT NOT NULL,
    "max_instalments" SMALLINT NOT NULL,
    "max_open" SMALLINT NOT NULL,
    "max_instalment_percent_of_gross" DECIMAL(5,2) NOT NULL,
    "recovery_component_id" INTEGER NOT NULL,
    "taxable_benefit" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "loan_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_loans" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "loan_type_id" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "interest_rate_percent" DECIMAL(6,3) NOT NULL,
    "instalments" SMALLINT NOT NULL,
    "instalment" DECIMAL(12,2) NOT NULL,
    "first_recovery_month" DATE NOT NULL,
    "status" "loan_status" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT NOT NULL,
    "disbursal_mode" "loan_disbursal_mode" NOT NULL,
    "approval_request_id" INTEGER,
    "disbursed_on" DATE,
    "disbursement_reference" TEXT,
    "disbursed_by_id" INTEGER,
    "disbursed_in_run_employee_id" INTEGER,
    "source_reference" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "employee_loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_recoveries" (
    "id" SERIAL NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "kind" "loan_recovery_kind" NOT NULL,
    "principal" DECIMAL(12,2) NOT NULL,
    "interest" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxable_benefit" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "payroll_run_employee_id" INTEGER,
    "recovered_on" DATE,
    "reference" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "loan_recoveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_pauses" (
    "id" SERIAL NOT NULL,
    "loan_id" INTEGER NOT NULL,
    "pay_month" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "loan_pauses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loan_types_name_key" ON "loan_types"("name");

-- CreateIndex
CREATE INDEX "loan_types_recovery_component_id_idx" ON "loan_types"("recovery_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_loans_approval_request_id_key" ON "employee_loans"("approval_request_id");

-- CreateIndex
CREATE INDEX "employee_loans_employee_id_status_idx" ON "employee_loans"("employee_id", "status");

-- CreateIndex
CREATE INDEX "employee_loans_loan_type_id_idx" ON "employee_loans"("loan_type_id");

-- CreateIndex
CREATE INDEX "employee_loans_disbursed_in_run_employee_id_idx" ON "employee_loans"("disbursed_in_run_employee_id");

-- CreateIndex
CREATE INDEX "loan_recoveries_payroll_run_employee_id_idx" ON "loan_recoveries"("payroll_run_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "loan_recoveries_loan_id_payroll_run_employee_id_key" ON "loan_recoveries"("loan_id", "payroll_run_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "loan_pauses_loan_id_pay_month_key" ON "loan_pauses"("loan_id", "pay_month");

-- CreateIndex
CREATE INDEX "payroll_run_lines_loan_id_idx" ON "payroll_run_lines"("loan_id");

-- AddForeignKey
ALTER TABLE "loan_types" ADD CONSTRAINT "loan_types_recovery_component_id_fkey" FOREIGN KEY ("recovery_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_loan_type_id_fkey" FOREIGN KEY ("loan_type_id") REFERENCES "loan_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_disbursed_in_run_employee_id_fkey" FOREIGN KEY ("disbursed_in_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_recoveries" ADD CONSTRAINT "loan_recoveries_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_recoveries" ADD CONSTRAINT "loan_recoveries_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_pauses" ADD CONSTRAINT "loan_pauses_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_lines" ADD CONSTRAINT "payroll_run_lines_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "employee_loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Stage 7 loans and advances: rules the schema cannot say (approved by the user 2026-12-02)
-- a person's line of a component: one for the month itself, one per loan on a loan's component, one per earlier month of arrears
DROP INDEX "payroll_run_lines_one_own";
CREATE UNIQUE INDEX "payroll_run_lines_one_own" ON "payroll_run_lines" ("payroll_run_employee_id", "salary_component_id") WHERE "arrears_of_run_id" IS NULL AND "loan_id" IS NULL;
CREATE UNIQUE INDEX "payroll_run_lines_one_loan" ON "payroll_run_lines" ("payroll_run_employee_id", "salary_component_id", "loan_id") WHERE "loan_id" IS NOT NULL;
ALTER TABLE "payroll_run_lines" ADD CONSTRAINT "payroll_run_lines_loan_not_arrears" CHECK ("loan_id" IS NULL OR "arrears_of_run_id" IS NULL);
-- one DISBURSAL and one INTEREST component; a loan role fits its kind, is never statutory or a settlement item; the
-- pay-out earning is never wages (entered monthly - so never on a salary breakup), the deductions are never typed
CREATE UNIQUE INDEX "salary_components_one_loan_role" ON "salary_components" ("loan_role") WHERE "loan_role" IN ('DISBURSAL', 'INTEREST');
ALTER TABLE "salary_components" ADD CONSTRAINT "salary_components_loan_role_fits" CHECK ("loan_role" IS NULL OR ("statutory_role" IS NULL AND "settlement_role" IS NULL AND "kind" = (CASE WHEN "loan_role" = 'DISBURSAL' THEN 'EARNING' ELSE 'DEDUCTION' END)::"salary_component_kind" AND "entered_monthly" = ("loan_role" = 'DISBURSAL') AND ("loan_role" <> 'DISBURSAL' OR (NOT "pf_wage" AND NOT "esi_wage" AND NOT "taxable"))));
-- a loan type's settings
ALTER TABLE "loan_types" ADD CONSTRAINT "loan_types_settings" CHECK ("interest_rate_percent" >= 0 AND "interest_rate_percent" <= 100 AND ("method" IN ('REDUCING_BALANCE', 'FLAT') OR "interest_rate_percent" = 0) AND "min_service_months" >= 0 AND "max_instalments" >= 1 AND "max_open" >= 1 AND "max_instalment_percent_of_gross" > 0 AND "max_instalment_percent_of_gross" <= 100);
-- a loan: amounts above nothing; its pay-out recorded once, one way (outside: day and who together)
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_amounts" CHECK ("amount" > 0 AND "instalments" >= 1 AND "instalment" > 0 AND "interest_rate_percent" >= 0 AND EXTRACT(DAY FROM "first_recovery_month") = 1);
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_disbursed_together" CHECK (("disbursed_on" IS NULL) = ("disbursed_by_id" IS NULL) AND ("disbursement_reference" IS NULL OR "disbursed_on" IS NOT NULL) AND ("disbursed_on" IS NULL OR "disbursed_in_run_employee_id" IS NULL));
-- the ledger: never below nothing; a pay-run row has its run person, any other row its day
ALTER TABLE "loan_recoveries" ADD CONSTRAINT "loan_recoveries_amounts" CHECK ("principal" >= 0 AND "interest" >= 0 AND "taxable_benefit" >= 0 AND "principal" + "interest" + "taxable_benefit" > 0);
ALTER TABLE "loan_recoveries" ADD CONSTRAINT "loan_recoveries_source" CHECK ((("payroll_run_employee_id" IS NOT NULL) = ("kind" IN ('INSTALMENT', 'SETTLEMENT'))) AND (("recovered_on" IS NOT NULL) = ("kind" NOT IN ('INSTALMENT', 'SETTLEMENT'))));
ALTER TABLE "loan_pauses" ADD CONSTRAINT "loan_pauses_month" CHECK (EXTRACT(DAY FROM "pay_month") = 1);
