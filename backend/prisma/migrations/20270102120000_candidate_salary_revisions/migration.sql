-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'CANDIDATE_SALARY_REVISION';

-- CreateTable
CREATE TABLE "candidate_salary_revisions" (
    "id" SERIAL NOT NULL,
    "candidate_id" INTEGER NOT NULL,
    "approval_request_id" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "candidate_salary_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_salary_revision_pays" (
    "id" SERIAL NOT NULL,
    "candidate_salary_revision_id" INTEGER NOT NULL,
    "stage" "employment_stage" NOT NULL,
    "annual_ctc" INTEGER NOT NULL,
    "performance_pay_annual" INTEGER,
    "salary_structure_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "candidate_salary_revision_pays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_salary_revision_lines" (
    "id" SERIAL NOT NULL,
    "candidate_salary_revision_pay_id" INTEGER NOT NULL,
    "salary_component_id" INTEGER NOT NULL,
    "monthly_amount" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "candidate_salary_revision_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "candidate_salary_revisions_approval_request_id_key" ON "candidate_salary_revisions"("approval_request_id");

-- CreateIndex
CREATE INDEX "candidate_salary_revisions_candidate_id_idx" ON "candidate_salary_revisions"("candidate_id");

-- CreateIndex
CREATE INDEX "candidate_salary_revision_pays_salary_structure_id_idx" ON "candidate_salary_revision_pays"("salary_structure_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_salary_revision_pays_candidate_salary_revision_id_key" ON "candidate_salary_revision_pays"("candidate_salary_revision_id", "stage");

-- CreateIndex
CREATE INDEX "candidate_salary_revision_lines_salary_component_id_idx" ON "candidate_salary_revision_lines"("salary_component_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_salary_revision_lines_candidate_salary_revision_p_key" ON "candidate_salary_revision_lines"("candidate_salary_revision_pay_id", "salary_component_id");

-- AddForeignKey
ALTER TABLE "candidate_salary_revisions" ADD CONSTRAINT "candidate_salary_revisions_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_salary_revisions" ADD CONSTRAINT "candidate_salary_revisions_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_salary_revision_pays" ADD CONSTRAINT "candidate_salary_revision_pays_candidate_salary_revision_i_fkey" FOREIGN KEY ("candidate_salary_revision_id") REFERENCES "candidate_salary_revisions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_salary_revision_pays" ADD CONSTRAINT "candidate_salary_revision_pays_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_salary_revision_lines" ADD CONSTRAINT "candidate_salary_revision_lines_candidate_salary_revision__fkey" FOREIGN KEY ("candidate_salary_revision_pay_id") REFERENCES "candidate_salary_revision_pays"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_salary_revision_lines" ADD CONSTRAINT "candidate_salary_revision_lines_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

