-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'OVERPAYMENT_RECOVERY';

-- AlterTable
ALTER TABLE "employee_loans" ADD COLUMN     "overpaid_run_id" INTEGER;

-- CreateIndex
CREATE INDEX "employee_loans_overpaid_run_id_idx" ON "employee_loans"("overpaid_run_id");

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_overpaid_run_id_fkey" FOREIGN KEY ("overpaid_run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- At most one open recovery per person and overpaid month (the user, 2026-12-09): requested, running or done - a rejected
-- or withdrawn one does not count. Prisma cannot write a partial unique index, so it lives here (see EmployeeLoan).
CREATE UNIQUE INDEX "employee_loans_one_open_recovery" ON "employee_loans" ("employee_id", "overpaid_run_id") WHERE "overpaid_run_id" IS NOT NULL AND "status" NOT IN ('REJECTED', 'CANCELLED');
