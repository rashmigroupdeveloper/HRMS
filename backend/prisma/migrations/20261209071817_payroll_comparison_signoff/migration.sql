-- CreateEnum
CREATE TYPE "payroll_comparison_status" AS ENUM ('DIFFERENT', 'NOT_IN_RUN', 'NOT_IN_REGISTER', 'TO_CORRECT');

-- CreateEnum
CREATE TYPE "payroll_comparison_figure" AS ENUM ('GROSS', 'TOTAL_DEDUCTIONS', 'NET_PAY', 'PAID_DAYS', 'UNPAID_DAYS');

-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'REGISTER_COMPARISON';

-- CreateTable
CREATE TABLE "payroll_comparisons" (
    "id" SERIAL NOT NULL,
    "payroll_run_id" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_storage_key" TEXT NOT NULL,
    "sheet_name" TEXT NOT NULL,
    "columns" JSONB NOT NULL,
    "tolerance" DECIMAL(10,2) NOT NULL,
    "run_computed_at" TIMESTAMPTZ(3) NOT NULL,
    "compared_at" TIMESTAMPTZ(3) NOT NULL,
    "compared_by_id" INTEGER NOT NULL,
    "in_register" INTEGER NOT NULL,
    "in_run" INTEGER NOT NULL,
    "same" INTEGER NOT NULL,
    "different" INTEGER NOT NULL,
    "not_in_run" INTEGER NOT NULL,
    "not_in_register" INTEGER NOT NULL,
    "to_correct" INTEGER NOT NULL,
    "approval_request_id" INTEGER,
    "signed_off_at" TIMESTAMPTZ(3),
    "signed_off_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "payroll_comparisons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_comparison_items" (
    "id" SERIAL NOT NULL,
    "comparison_id" INTEGER NOT NULL,
    "employee_id" INTEGER,
    "typed_code" TEXT,
    "row_number" INTEGER,
    "status" "payroll_comparison_status" NOT NULL,
    "salary_component_id" INTEGER,
    "figure" "payroll_comparison_figure",
    "label" TEXT,
    "register_value" DECIMAL(14,2),
    "run_value" DECIMAL(14,2),
    "note" TEXT,
    "reason" TEXT,
    "reason_at" TIMESTAMPTZ(3),
    "reason_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "payroll_comparison_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_comparisons_approval_request_id_key" ON "payroll_comparisons"("approval_request_id");

-- CreateIndex
CREATE INDEX "payroll_comparisons_payroll_run_id_id_idx" ON "payroll_comparisons"("payroll_run_id", "id");

-- CreateIndex
CREATE INDEX "payroll_comparison_items_comparison_id_status_idx" ON "payroll_comparison_items"("comparison_id", "status");

-- CreateIndex
CREATE INDEX "payroll_comparison_items_employee_id_idx" ON "payroll_comparison_items"("employee_id");

-- CreateIndex
CREATE INDEX "payroll_comparison_items_salary_component_id_idx" ON "payroll_comparison_items"("salary_component_id");

-- AddForeignKey
ALTER TABLE "payroll_comparisons" ADD CONSTRAINT "payroll_comparisons_payroll_run_id_fkey" FOREIGN KEY ("payroll_run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_comparisons" ADD CONSTRAINT "payroll_comparisons_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_comparison_items" ADD CONSTRAINT "payroll_comparison_items_comparison_id_fkey" FOREIGN KEY ("comparison_id") REFERENCES "payroll_comparisons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_comparison_items" ADD CONSTRAINT "payroll_comparison_items_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_comparison_items" ADD CONSTRAINT "payroll_comparison_items_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
