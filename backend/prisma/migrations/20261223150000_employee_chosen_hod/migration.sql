-- The HOD HR chose for an employee (the user, 2026-12-23): a person, used while they head at least one post; empty =
-- the HOD of the employee's own post (hod_post_id), as before. Nobody has one when this is applied.

-- AlterTable
ALTER TABLE "employees" ADD COLUMN "chosen_hod_id" INTEGER;

-- CreateIndex
CREATE INDEX "employees_chosen_hod_id_idx" ON "employees"("chosen_hod_id");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_chosen_hod_id_fkey" FOREIGN KEY ("chosen_hod_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
