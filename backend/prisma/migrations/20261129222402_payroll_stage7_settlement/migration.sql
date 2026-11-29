-- CreateEnum
CREATE TYPE "settlement_role" AS ENUM ('GRATUITY', 'LEAVE_ENCASHMENT', 'NOTICE_PAY', 'NOTICE_RECOVERY');

-- CreateEnum
CREATE TYPE "payroll_run_kind" AS ENUM ('REGULAR', 'SETTLEMENT');

-- DropIndex
DROP INDEX "payroll_runs_company_id_pay_month_key";

-- AlterTable
ALTER TABLE "payroll_runs" ADD COLUMN     "kind" "payroll_run_kind" NOT NULL DEFAULT 'REGULAR';

-- AlterTable
ALTER TABLE "salary_components" ADD COLUMN     "settlement_role" "settlement_role";

-- CreateTable
CREATE TABLE "payroll_settlements" (
    "id" SERIAL NOT NULL,
    "payroll_run_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "leaving_date" DATE NOT NULL,
    "notice_days_short" SMALLINT,
    "cleared_at" TIMESTAMPTZ(3),
    "cleared_by_id" INTEGER,
    "clearance_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "payroll_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_settlements_payroll_run_id_key" ON "payroll_settlements"("payroll_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_settlements_employee_id_leaving_date_key" ON "payroll_settlements"("employee_id", "leaving_date");

-- CreateIndex
CREATE INDEX "payroll_runs_company_id_pay_month_idx" ON "payroll_runs"("company_id", "pay_month");

-- CreateIndex
CREATE UNIQUE INDEX "salary_components_settlement_role_key" ON "salary_components"("settlement_role");

-- AddForeignKey
ALTER TABLE "payroll_settlements" ADD CONSTRAINT "payroll_settlements_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_settlements" ADD CONSTRAINT "payroll_settlements_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Stage 7 settlement rules the schema cannot say (approved by the user 2026-11-29)
-- one regular run per company and month; settlement runs are one per leaving (payroll_settlements)
CREATE UNIQUE INDEX "payroll_runs_one_regular" ON "payroll_runs" ("company_id", "pay_month") WHERE "kind" = 'REGULAR';
-- clearance recorded with who recorded it; remarks only with it; notice days short more than none
ALTER TABLE "payroll_settlements" ADD CONSTRAINT "payroll_settlements_cleared_together" CHECK (("cleared_at" IS NULL) = ("cleared_by_id" IS NULL) AND ("clearance_note" IS NULL OR "cleared_at" IS NOT NULL));
ALTER TABLE "payroll_settlements" ADD CONSTRAINT "payroll_settlements_notice_days_short" CHECK ("notice_days_short" IS NULL OR "notice_days_short" > 0);
-- a leaving item is typed monthly: the notice recovery a deduction, the others earnings
ALTER TABLE "salary_components" ADD CONSTRAINT "salary_components_settlement_role_kind" CHECK ("settlement_role" IS NULL OR ("entered_monthly" AND "kind" = (CASE WHEN "settlement_role" = 'NOTICE_RECOVERY' THEN 'DEDUCTION' ELSE 'EARNING' END)::"salary_component_kind"));
