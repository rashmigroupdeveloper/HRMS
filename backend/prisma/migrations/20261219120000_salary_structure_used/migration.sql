-- The salary structure a breakup was worked out by - a record only (the user, 2026-12-19): on the offer, the salary
-- revision, the probation / training review and the saved salary. Existing rows stay empty.
-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "salary_structure_id" INTEGER;

-- AlterTable
ALTER TABLE "employee_salaries" ADD COLUMN     "salary_structure_id" INTEGER;

-- AlterTable
ALTER TABLE "job_change_salaries" ADD COLUMN     "salary_structure_id" INTEGER;

-- AlterTable
ALTER TABLE "probation_reviews" ADD COLUMN     "salary_structure_id" INTEGER;

-- CreateIndex
CREATE INDEX "candidates_salary_structure_id_idx" ON "candidates"("salary_structure_id");

-- CreateIndex
CREATE INDEX "employee_salaries_salary_structure_id_idx" ON "employee_salaries"("salary_structure_id");

-- CreateIndex
CREATE INDEX "job_change_salaries_salary_structure_id_idx" ON "job_change_salaries"("salary_structure_id");

-- CreateIndex
CREATE INDEX "probation_reviews_salary_structure_id_idx" ON "probation_reviews"("salary_structure_id");

-- AddForeignKey
ALTER TABLE "job_change_salaries" ADD CONSTRAINT "job_change_salaries_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_salaries" ADD CONSTRAINT "employee_salaries_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "probation_reviews" ADD CONSTRAINT "probation_reviews_salary_structure_id_fkey" FOREIGN KEY ("salary_structure_id") REFERENCES "salary_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

