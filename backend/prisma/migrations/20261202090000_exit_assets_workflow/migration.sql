-- CreateEnum
CREATE TYPE "asset_service_state" AS ENUM ('IN_SERVICE', 'REPAIR', 'LOST', 'RETIRED');

-- CreateEnum
CREATE TYPE "asset_condition" AS ENUM ('GOOD', 'DAMAGED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "asset_maintenance_kind" AS ENUM ('SCHEDULED', 'INCIDENT', 'DAMAGE', 'LOSS');

-- CreateEnum
CREATE TYPE "asset_resolution_outcome" AS ENUM ('RECOVERED', 'RECOVERY_ACCEPTED', 'WAIVED');

-- CreateEnum
CREATE TYPE "exit_interview_answer_kind" AS ENUM ('TEXT', 'CHOICE', 'RATING');

-- CreateEnum
CREATE TYPE "exit_clearance_stage" AS ENUM ('IT', 'ADMIN', 'FINANCE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "access_area" ADD VALUE 'ASSETS';
ALTER TYPE "access_area" ADD VALUE 'EXIT_INTERVIEWS';
ALTER TYPE "access_area" ADD VALUE 'EXIT_TERMINATIONS';

-- AlterEnum
ALTER TYPE "approval_feature" ADD VALUE 'EXIT_CLEARANCE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "approval_kind" ADD VALUE 'TERMINATION';
ALTER TYPE "approval_kind" ADD VALUE 'EXIT_CLEARANCE';

-- AlterEnum
ALTER TYPE "exit_clearance_state" ADD VALUE 'REFERRED_TO_FINANCE';

-- AlterTable
ALTER TABLE "company_exit_policies" ADD COLUMN     "hr_finaliser_role_id" INTEGER,
ADD COLUMN     "interview_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "interview_reviewer_role_id" INTEGER,
ADD COLUMN     "termination_approval_required" BOOLEAN,
ALTER COLUMN "company_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "exit_clearance_rules" ADD COLUMN     "stage" "exit_clearance_stage";

-- AlterTable
ALTER TABLE "exit_clearances" ADD COLUMN     "approval_request_id" INTEGER,
ADD COLUMN     "stage" "exit_clearance_stage";

-- AlterTable
ALTER TABLE "separation_cases" ADD COLUMN     "finalisation_note" TEXT,
ADD COLUMN     "finalised_at" TIMESTAMPTZ(3),
ADD COLUMN     "finalised_by_id" INTEGER;

-- CreateTable
CREATE TABLE "asset_categories" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "managing_role_id" INTEGER NOT NULL,
    "return_required" BOOLEAN NOT NULL,
    "clearance_stage" "exit_clearance_stage",
    "acknowledgement_required" BOOLEAN NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "asset_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "plant_id" INTEGER NOT NULL,
    "category_id" INTEGER NOT NULL,
    "asset_tag" TEXT NOT NULL,
    "serial_number" TEXT,
    "description" TEXT,
    "brand" TEXT,
    "model" TEXT,
    "image_storage_key" TEXT,
    "image_source_url" TEXT,
    "purchased_on" DATE,
    "warranty_until" DATE,
    "condition" "asset_condition" NOT NULL,
    "service_state" "asset_service_state" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_assignments" (
    "id" SERIAL NOT NULL,
    "asset_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "plant_id" INTEGER NOT NULL,
    "employee_id" INTEGER,
    "third_party_name" TEXT,
    "third_party_org" TEXT,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "issued_by_id" INTEGER NOT NULL,
    "issue_note" TEXT,
    "acknowledged_at" TIMESTAMPTZ(3),
    "acknowledged_by_id" INTEGER,
    "returned_at" TIMESTAMPTZ(3),
    "returned_by_id" INTEGER,
    "return_condition" "asset_condition",
    "return_note" TEXT,
    "written_off_at" TIMESTAMPTZ(3),
    "written_off_by_id" INTEGER,
    "write_off_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "asset_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_maintenance" (
    "id" SERIAL NOT NULL,
    "asset_id" INTEGER NOT NULL,
    "kind" "asset_maintenance_kind" NOT NULL,
    "description" TEXT NOT NULL,
    "scheduled_for" DATE,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by_id" INTEGER,
    "resolution" TEXT,
    "cost" DECIMAL(12,2),
    "currency" CHAR(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "asset_maintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_asset_resolutions" (
    "id" SERIAL NOT NULL,
    "separation_case_id" INTEGER NOT NULL,
    "asset_assignment_id" INTEGER NOT NULL,
    "issue_kind" "asset_maintenance_kind" NOT NULL,
    "note" TEXT NOT NULL,
    "proposed_amount" DECIMAL(12,2),
    "approved_amount" DECIMAL(12,2),
    "currency" CHAR(3),
    "finance_outcome" "asset_resolution_outcome",
    "finance_note" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decided_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "exit_asset_resolutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_interview_questions" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER,
    "code" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "answer_kind" "exit_interview_answer_kind" NOT NULL,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "min_rating" INTEGER,
    "max_rating" INTEGER,
    "is_required" BOOLEAN NOT NULL,
    "display_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "exit_interview_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_interviews" (
    "id" SERIAL NOT NULL,
    "separation_case_id" INTEGER NOT NULL,
    "reviewer_role_id" INTEGER NOT NULL,
    "questionnaire_snapshot" JSONB NOT NULL,
    "answers_encrypted" TEXT NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "submitted_by_id" INTEGER,
    "declined_at" TIMESTAMPTZ(3),
    "declined_by_id" INTEGER,
    "reviewed_at" TIMESTAMPTZ(3),
    "reviewed_by_id" INTEGER,
    "hr_notes_encrypted" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "exit_interviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_categories_company_id_code_key" ON "asset_categories"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "assets_asset_tag_key" ON "assets"("asset_tag");

-- CreateIndex
CREATE INDEX "assets_company_id_plant_id_category_id_service_state_idx" ON "assets"("company_id", "plant_id", "category_id", "service_state");

-- CreateIndex
CREATE INDEX "assets_serial_number_idx" ON "assets"("serial_number");

-- CreateIndex
CREATE INDEX "asset_assignments_employee_id_returned_at_idx" ON "asset_assignments"("employee_id", "returned_at");

-- CreateIndex
CREATE INDEX "asset_assignments_company_id_plant_id_idx" ON "asset_assignments"("company_id", "plant_id");

-- CreateIndex
CREATE INDEX "asset_maintenance_asset_id_resolved_at_idx" ON "asset_maintenance"("asset_id", "resolved_at");

-- CreateIndex
CREATE UNIQUE INDEX "exit_asset_resolutions_separation_case_id_asset_assignment__key" ON "exit_asset_resolutions"("separation_case_id", "asset_assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "exit_interview_questions_company_id_code_key" ON "exit_interview_questions"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "exit_interviews_separation_case_id_key" ON "exit_interviews"("separation_case_id");

-- CreateIndex
CREATE UNIQUE INDEX "exit_clearances_approval_request_id_key" ON "exit_clearances"("approval_request_id");

-- AddForeignKey
ALTER TABLE "asset_categories" ADD CONSTRAINT "asset_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_categories" ADD CONSTRAINT "asset_categories_managing_role_id_fkey" FOREIGN KEY ("managing_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "asset_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_maintenance" ADD CONSTRAINT "asset_maintenance_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_asset_resolutions" ADD CONSTRAINT "exit_asset_resolutions_separation_case_id_fkey" FOREIGN KEY ("separation_case_id") REFERENCES "separation_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_asset_resolutions" ADD CONSTRAINT "exit_asset_resolutions_asset_assignment_id_fkey" FOREIGN KEY ("asset_assignment_id") REFERENCES "asset_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_interview_questions" ADD CONSTRAINT "exit_interview_questions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_interviews" ADD CONSTRAINT "exit_interviews_separation_case_id_fkey" FOREIGN KEY ("separation_case_id") REFERENCES "separation_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_interviews" ADD CONSTRAINT "exit_interviews_reviewer_role_id_fkey" FOREIGN KEY ("reviewer_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_exit_policies" ADD CONSTRAINT "company_exit_policies_hr_finaliser_role_id_fkey" FOREIGN KEY ("hr_finaliser_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_exit_policies" ADD CONSTRAINT "company_exit_policies_interview_reviewer_role_id_fkey" FOREIGN KEY ("interview_reviewer_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_clearances" ADD CONSTRAINT "exit_clearances_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Shared defaults are singletons; PostgreSQL NULL uniqueness otherwise allows duplicates.
CREATE UNIQUE INDEX company_exit_policies_shared_unique ON company_exit_policies ((1)) WHERE company_id IS NULL;
CREATE UNIQUE INDEX asset_categories_shared_code ON asset_categories(code) WHERE company_id IS NULL;
CREATE UNIQUE INDEX exit_interview_questions_shared_code ON exit_interview_questions(code) WHERE company_id IS NULL;
-- Custody is unambiguous and cannot be duplicated by competing issue requests.
ALTER TABLE asset_assignments ADD CONSTRAINT asset_assignment_holder CHECK ((employee_id IS NOT NULL AND third_party_name IS NULL AND third_party_org IS NULL) OR (employee_id IS NULL AND length(trim(third_party_name)) > 0));
CREATE UNIQUE INDEX asset_assignments_one_open ON asset_assignments(asset_id) WHERE returned_at IS NULL AND written_off_at IS NULL;
ALTER TABLE asset_assignments ADD CONSTRAINT asset_return_complete CHECK ((returned_at IS NULL AND returned_by_id IS NULL AND return_condition IS NULL) OR (returned_at IS NOT NULL AND returned_by_id IS NOT NULL AND return_condition IS NOT NULL));
ALTER TABLE asset_assignments ADD CONSTRAINT asset_writeoff_complete CHECK ((written_off_at IS NULL AND written_off_by_id IS NULL) OR (written_off_at IS NOT NULL AND written_off_by_id IS NOT NULL AND write_off_reason IS NOT NULL));
ALTER TABLE asset_categories ADD CONSTRAINT asset_category_return_stage CHECK ((NOT return_required AND clearance_stage IS NULL) OR (return_required AND clearance_stage IN ('IT','ADMIN')));
ALTER TABLE asset_maintenance ADD CONSTRAINT asset_maintenance_cost CHECK ((cost IS NULL AND currency IS NULL) OR (cost >= 0 AND currency IS NOT NULL));
