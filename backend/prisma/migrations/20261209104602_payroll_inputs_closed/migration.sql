-- AlterTable
ALTER TABLE "payroll_runs" ADD COLUMN     "inputs_closed_at" TIMESTAMPTZ(3),
ADD COLUMN     "inputs_closed_by_id" INTEGER,
ADD COLUMN     "inputs_reopen_reason" TEXT;
