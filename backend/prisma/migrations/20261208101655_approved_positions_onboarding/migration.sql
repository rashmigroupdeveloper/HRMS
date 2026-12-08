-- CreateEnum
CREATE TYPE "HiringReason" AS ENUM ('NEW_POSITION', 'REPLACEMENT');

-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "approved_position_id" INTEGER,
ADD COLUMN     "hiring_reason" "HiringReason",
ADD COLUMN     "replacement_employee_id" INTEGER;

-- CreateTable
CREATE TABLE "approved_positions" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "approval_reference" TEXT NOT NULL,
    "approved_on" DATE NOT NULL,
    "company_id" INTEGER NOT NULL,
    "plant_id" INTEGER NOT NULL,
    "department_id" INTEGER NOT NULL,
    "cost_center_id" INTEGER,
    "oumis_post_id" INTEGER,
    "work_location_id" INTEGER,
    "position_id" INTEGER,
    "grade_id" INTEGER,
    "manager_id" INTEGER NOT NULL,
    "hod_id" INTEGER NOT NULL,
    "designation_ids" INTEGER[],
    "annual_ctc_min" INTEGER NOT NULL,
    "annual_ctc_max" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "openings" INTEGER NOT NULL DEFAULT 1,
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "approved_positions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approved_positions_company_id_plant_id_department_id_idx" ON "approved_positions"("company_id", "plant_id", "department_id");

-- CreateIndex
CREATE INDEX "candidates_approved_position_id_idx" ON "candidates"("approved_position_id");

-- CreateIndex
CREATE INDEX "candidates_replacement_employee_id_idx" ON "candidates"("replacement_employee_id");

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_approved_position_id_fkey" FOREIGN KEY ("approved_position_id") REFERENCES "approved_positions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_replacement_employee_id_fkey" FOREIGN KEY ("replacement_employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_plant_id_company_id_fkey" FOREIGN KEY ("plant_id", "company_id") REFERENCES "plants"("id", "company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_plant_id_department_id_fkey" FOREIGN KEY ("plant_id", "department_id") REFERENCES "plant_departments"("plant_id", "department_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_cost_center_id_fkey" FOREIGN KEY ("cost_center_id") REFERENCES "cost_centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_oumis_post_id_fkey" FOREIGN KEY ("oumis_post_id") REFERENCES "plant_departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_work_location_id_fkey" FOREIGN KEY ("work_location_id") REFERENCES "work_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approved_positions" ADD CONSTRAINT "approved_positions_hod_id_fkey" FOREIGN KEY ("hod_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
