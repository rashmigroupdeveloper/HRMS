-- CreateEnum
CREATE TYPE "probation_outcome" AS ENUM ('CONFIRM', 'EXTEND', 'SEPARATE');

-- AlterEnum
ALTER TYPE "access_area" ADD VALUE 'PROBATION_REVIEWS';

-- AlterEnum
ALTER TYPE "approval_feature" ADD VALUE 'PROBATION_REVIEW';

-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'PROBATION_REVIEW';

-- AlterTable
ALTER TABLE "employee_letters" ADD COLUMN     "probation_review_id" INTEGER;

-- CreateTable
CREATE TABLE "probation_reviews" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "manager_id" INTEGER,
    "recommendation" "probation_outcome",
    "evaluation_notes" TEXT,
    "evaluated_at" TIMESTAMPTZ(3),
    "evaluated_by_id" INTEGER,
    "proposed_outcome" "probation_outcome",
    "decision_notes" TEXT,
    "effective_from" DATE,
    "extended_until" DATE,
    "annual_ctc" INTEGER,
    "performance_pay_annual" INTEGER,
    "currency" CHAR(3),
    "letter_template_id" INTEGER,
    "approval_request_id" INTEGER,
    "applied_at" TIMESTAMPTZ(3),
    "applied_by_id" INTEGER,
    "apply_error" TEXT,
    "reminder_30_queued_at" TIMESTAMPTZ(3),
    "reminder_30_queued_by_id" INTEGER,
    "reminder_14_queued_at" TIMESTAMPTZ(3),
    "reminder_14_queued_by_id" INTEGER,
    "reminder_7_queued_at" TIMESTAMPTZ(3),
    "reminder_7_queued_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "probation_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "probation_review_salary_lines" (
    "id" SERIAL NOT NULL,
    "probation_review_id" INTEGER NOT NULL,
    "salary_component_id" INTEGER NOT NULL,
    "monthly_amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "probation_review_salary_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "probation_reviews_approval_request_id_key" ON "probation_reviews"("approval_request_id");

-- CreateIndex
CREATE INDEX "probation_reviews_manager_id_due_date_idx" ON "probation_reviews"("manager_id", "due_date");

-- CreateIndex
CREATE INDEX "probation_reviews_applied_at_due_date_idx" ON "probation_reviews"("applied_at", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "probation_reviews_employee_id_due_date_key" ON "probation_reviews"("employee_id", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "probation_review_salary_lines_probation_review_id_salary_co_key" ON "probation_review_salary_lines"("probation_review_id", "salary_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_letters_probation_review_id_key" ON "employee_letters"("probation_review_id");

-- AddForeignKey
ALTER TABLE "employee_letters" ADD CONSTRAINT "employee_letters_probation_review_id_fkey" FOREIGN KEY ("probation_review_id") REFERENCES "probation_reviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_letter_template_id_fkey" FOREIGN KEY ("letter_template_id") REFERENCES "letter_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_review_salary_lines" ADD CONSTRAINT "probation_review_salary_lines_probation_review_id_fkey" FOREIGN KEY ("probation_review_id") REFERENCES "probation_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_review_salary_lines" ADD CONSTRAINT "probation_review_salary_lines_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
