-- CreateEnum
CREATE TYPE "punch_mode" AS ENUM ('OFF', 'GEOFENCED', 'TRACKED');

-- AlterTable
ALTER TABLE "work_locations" ADD COLUMN     "punch_mode" "punch_mode" NOT NULL DEFAULT 'GEOFENCED';

-- CreateTable
CREATE TABLE "employee_punch_modes" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "mode" "punch_mode" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "employee_punch_modes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_punch_modes_employee_id_key" ON "employee_punch_modes"("employee_id");

-- AddForeignKey
ALTER TABLE "employee_punch_modes" ADD CONSTRAINT "employee_punch_modes_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
