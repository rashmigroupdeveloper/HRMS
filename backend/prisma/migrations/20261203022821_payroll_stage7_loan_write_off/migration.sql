-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'LOAN_WRITE_OFF';

-- AlterTable
ALTER TABLE "employee_loans" ADD COLUMN     "write_off_reason" TEXT,
ADD COLUMN     "write_off_request_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "employee_loans_write_off_request_id_key" ON "employee_loans"("write_off_request_id");

-- AddForeignKey
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_write_off_request_id_fkey" FOREIGN KEY ("write_off_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- a write-off waiting for (or given) approval: its request and its reason together (approved by the user 2026-12-03)
ALTER TABLE "employee_loans" ADD CONSTRAINT "employee_loans_write_off_together" CHECK (("write_off_request_id" IS NULL) = ("write_off_reason" IS NULL));
