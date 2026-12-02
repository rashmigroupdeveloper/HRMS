-- AlterTable
ALTER TABLE "employee_job_records" ADD COLUMN     "oumis_post_id" INTEGER;

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "oumis_post_id" INTEGER;

-- AlterTable
ALTER TABLE "job_change_requests" ADD COLUMN     "oumis_post_id" INTEGER;

-- AlterTable
ALTER TABLE "payroll_run_salary_segments" ADD COLUMN     "oumis_post_id" INTEGER;

-- CreateIndex
CREATE INDEX "employee_job_records_oumis_post_id_idx" ON "employee_job_records"("oumis_post_id");

-- CreateIndex
CREATE INDEX "employees_oumis_post_id_idx" ON "employees"("oumis_post_id");

-- CreateIndex
CREATE INDEX "job_change_requests_oumis_post_id_idx" ON "job_change_requests"("oumis_post_id");

-- CreateIndex
CREATE INDEX "payroll_run_salary_segments_oumis_post_id_idx" ON "payroll_run_salary_segments"("oumis_post_id");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_oumis_post_id_fkey" FOREIGN KEY ("oumis_post_id") REFERENCES "plant_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_job_records" ADD CONSTRAINT "employee_job_records_oumis_post_id_fkey" FOREIGN KEY ("oumis_post_id") REFERENCES "plant_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_change_requests" ADD CONSTRAINT "job_change_requests_oumis_post_id_fkey" FOREIGN KEY ("oumis_post_id") REFERENCES "plant_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_run_salary_segments" ADD CONSTRAINT "payroll_run_salary_segments_oumis_post_id_fkey" FOREIGN KEY ("oumis_post_id") REFERENCES "plant_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
