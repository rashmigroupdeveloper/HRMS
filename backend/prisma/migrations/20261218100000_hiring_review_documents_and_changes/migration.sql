-- Hiring review (the user, 2026-12-18): payslip / other documents with a label, the named HR Head and CEO, and the changes
-- made while a review runs (it keeps its place)
-- AlterEnum


ALTER TYPE "document_type" ADD VALUE 'PREVIOUS_PAYSLIP';
ALTER TYPE "document_type" ADD VALUE 'OTHER_DOCUMENT';

-- AlterTable
ALTER TABLE "candidate_documents" ADD COLUMN     "label" TEXT;

-- AlterTable
ALTER TABLE "recruitment_approvals" ADD COLUMN     "ceo_id" INTEGER,
ADD COLUMN     "hr_head_id" INTEGER;

-- CreateTable
CREATE TABLE "recruitment_changes" (
    "id" SERIAL NOT NULL,
    "recruitment_approval_id" INTEGER NOT NULL,
    "round_no" INTEGER NOT NULL,
    "at_step_no" SMALLINT,
    "reopened_from_step_no" SMALLINT,
    "summary" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "recruitment_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recruitment_changes_recruitment_approval_id_idx" ON "recruitment_changes"("recruitment_approval_id");

-- AddForeignKey
ALTER TABLE "recruitment_changes" ADD CONSTRAINT "recruitment_changes_recruitment_approval_id_fkey" FOREIGN KEY ("recruitment_approval_id") REFERENCES "recruitment_approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

