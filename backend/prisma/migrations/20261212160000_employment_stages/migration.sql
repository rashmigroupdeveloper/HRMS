-- CreateEnum
CREATE TYPE "employment_stage" AS ENUM ('TRAINEE', 'PROBATION', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "review_stage" AS ENUM ('TRAINING', 'PROBATION');

-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'TRAINING_REVIEW';

-- AlterEnum
ALTER TYPE "job_change_kind" ADD VALUE 'ARREARS';

-- AlterEnum
ALTER TYPE "salary_reason" ADD VALUE 'PROBATION_START';

-- DropIndex
DROP INDEX "probation_reviews_employee_id_due_date_key";

-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "notice_months_training" SMALLINT,
ADD COLUMN     "training_months" SMALLINT;

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "notice_months_training" SMALLINT,
ADD COLUMN     "probation_start_date" DATE,
ADD COLUMN     "training_end_date" DATE;

-- AlterTable
ALTER TABLE "job_change_requests" ADD COLUMN     "arrears_salary_from" DATE;

-- AlterTable
ALTER TABLE "probation_reviews" ADD COLUMN     "probation_end_date" DATE,
ADD COLUMN     "salary_from" DATE,
ADD COLUMN     "stage" "review_stage" NOT NULL DEFAULT 'PROBATION';

-- CreateTable
CREATE TABLE "candidate_stage_pays" (
    "id" SERIAL NOT NULL,
    "candidate_id" INTEGER NOT NULL,
    "stage" "employment_stage" NOT NULL,
    "annual_ctc" INTEGER NOT NULL,
    "performance_pay_annual" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "candidate_stage_pays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_stage_pay_lines" (
    "id" SERIAL NOT NULL,
    "candidate_stage_pay_id" INTEGER NOT NULL,
    "salary_component_id" INTEGER NOT NULL,
    "monthly_amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "candidate_stage_pay_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_stage_pays" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "stage" "employment_stage" NOT NULL,
    "annual_ctc" INTEGER NOT NULL,
    "performance_pay_annual" INTEGER,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "employee_stage_pays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_stage_pay_lines" (
    "id" SERIAL NOT NULL,
    "employee_stage_pay_id" INTEGER NOT NULL,
    "salary_component_id" INTEGER NOT NULL,
    "monthly_amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "employee_stage_pay_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "candidate_stage_pays_candidate_id_stage_key" ON "candidate_stage_pays"("candidate_id", "stage");

-- CreateIndex
CREATE INDEX "candidate_stage_pay_lines_salary_component_id_idx" ON "candidate_stage_pay_lines"("salary_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_stage_pay_lines_candidate_stage_pay_id_salary_com_key" ON "candidate_stage_pay_lines"("candidate_stage_pay_id", "salary_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_stage_pays_employee_id_stage_key" ON "employee_stage_pays"("employee_id", "stage");

-- CreateIndex
CREATE INDEX "employee_stage_pay_lines_salary_component_id_idx" ON "employee_stage_pay_lines"("salary_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "employee_stage_pay_lines_employee_stage_pay_id_salary_compo_key" ON "employee_stage_pay_lines"("employee_stage_pay_id", "salary_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "probation_reviews_employee_id_stage_due_date_key" ON "probation_reviews"("employee_id", "stage", "due_date");

-- AddForeignKey
ALTER TABLE "candidate_stage_pays" ADD CONSTRAINT "candidate_stage_pays_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_stage_pay_lines" ADD CONSTRAINT "candidate_stage_pay_lines_candidate_stage_pay_id_fkey" FOREIGN KEY ("candidate_stage_pay_id") REFERENCES "candidate_stage_pays"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_stage_pay_lines" ADD CONSTRAINT "candidate_stage_pay_lines_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_stage_pays" ADD CONSTRAINT "employee_stage_pays_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_stage_pay_lines" ADD CONSTRAINT "employee_stage_pay_lines_employee_stage_pay_id_fkey" FOREIGN KEY ("employee_stage_pay_id") REFERENCES "employee_stage_pays"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_stage_pay_lines" ADD CONSTRAINT "employee_stage_pay_lines_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

