-- CreateEnum
CREATE TYPE "arrear_note_reason" AS ENUM ('OVERPAID', 'NOT_IN_THIS_RUN', 'MONTH_OPEN', 'MONTH_UNVERIFIED', 'NOT_WORKED_OUT', 'OLDER');

-- DropIndex
DROP INDEX "payroll_run_lines_payroll_run_employee_id_salary_component__key";

-- AlterTable
ALTER TABLE "payroll_run_lines" ADD COLUMN     "arrears_now" DECIMAL(12,2),
ADD COLUMN     "arrears_of_run_id" INTEGER,
ADD COLUMN     "arrears_was" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "payroll_settings" ADD COLUMN     "arrears_months" SMALLINT NOT NULL DEFAULT 6;

-- CreateTable
CREATE TABLE "payroll_arrear_notes" (
    "id" SERIAL NOT NULL,
    "payroll_run_id" INTEGER NOT NULL,
    "employee_id" INTEGER,
    "for_run_id" INTEGER,
    "reason" "arrear_note_reason" NOT NULL,
    "amount" DECIMAL(12,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "payroll_arrear_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payroll_arrear_notes_payroll_run_id_idx" ON "payroll_arrear_notes"("payroll_run_id");

-- CreateIndex
CREATE INDEX "payroll_arrear_notes_for_run_id_idx" ON "payroll_arrear_notes"("for_run_id");

-- CreateIndex
CREATE INDEX "payroll_arrear_notes_employee_id_idx" ON "payroll_arrear_notes"("employee_id");

-- CreateIndex
CREATE INDEX "payroll_run_lines_payroll_run_employee_id_salary_component__idx" ON "payroll_run_lines"("payroll_run_employee_id", "salary_component_id");

-- CreateIndex
CREATE INDEX "payroll_run_lines_arrears_of_run_id_idx" ON "payroll_run_lines"("arrears_of_run_id");

-- AddForeignKey
ALTER TABLE "payroll_run_lines" ADD CONSTRAINT "payroll_run_lines_arrears_of_run_id_fkey" FOREIGN KEY ("arrears_of_run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_arrear_notes" ADD CONSTRAINT "payroll_arrear_notes_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_arrear_notes" ADD CONSTRAINT "payroll_arrear_notes_for_run_id_fkey" FOREIGN KEY ("for_run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_arrear_notes" ADD CONSTRAINT "payroll_arrear_notes_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Stage 7 arrears rules the schema cannot say (approved 2026-11-28)
-- one line of a person and component for the month itself; one for each earlier month it pays arrears of
CREATE UNIQUE INDEX "payroll_run_lines_one_own" ON "payroll_run_lines" ("payroll_run_employee_id", "salary_component_id") WHERE "arrears_of_run_id" IS NULL;
CREATE UNIQUE INDEX "payroll_run_lines_one_arrear" ON "payroll_run_lines" ("payroll_run_employee_id", "salary_component_id", "arrears_of_run_id") WHERE "arrears_of_run_id" IS NOT NULL;
-- the arrear columns are set together; an amount below zero only on an arrear line (a component down while the month is up)
ALTER TABLE "payroll_run_lines" ADD CONSTRAINT "payroll_run_lines_arrears_together" CHECK (("arrears_of_run_id" IS NULL) = ("arrears_was" IS NULL) AND ("arrears_of_run_id" IS NULL) = ("arrears_now" IS NULL));
ALTER TABLE "payroll_run_lines" DROP CONSTRAINT "payroll_run_lines_amount_not_negative";
ALTER TABLE "payroll_run_lines" ADD CONSTRAINT "payroll_run_lines_amount_not_negative" CHECK ("amount" >= 0 OR "arrears_of_run_id" IS NOT NULL);
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_arrears_months" CHECK ("arrears_months" BETWEEN 0 AND 24);
