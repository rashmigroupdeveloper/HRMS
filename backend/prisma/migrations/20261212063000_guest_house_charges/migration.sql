-- AlterEnum
ALTER TYPE "access_area" ADD VALUE 'GUEST_HOUSE';

-- CreateTable
CREATE TABLE "guest_house_charges" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "plant_id" INTEGER NOT NULL,
    "department_id" INTEGER NOT NULL,
    "booking_reference" TEXT NOT NULL,
    "check_in" DATE NOT NULL,
    "check_out" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "salary_component_id" INTEGER,
    "released_at" TIMESTAMPTZ(3),
    "released_by_id" INTEGER,
    "payroll_run_employee_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "guest_house_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guest_house_charges_company_id_check_out_idx" ON "guest_house_charges"("company_id", "check_out");

-- CreateIndex
CREATE INDEX "guest_house_charges_payroll_run_employee_id_idx" ON "guest_house_charges"("payroll_run_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "guest_house_charges_employee_id_booking_reference_key" ON "guest_house_charges"("employee_id", "booking_reference");

-- AddForeignKey
ALTER TABLE "guest_house_charges" ADD CONSTRAINT "guest_house_charges_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_house_charges" ADD CONSTRAINT "guest_house_charges_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_house_charges" ADD CONSTRAINT "guest_house_charges_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_house_charges" ADD CONSTRAINT "guest_house_charges_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_house_charges" ADD CONSTRAINT "guest_house_charges_salary_component_id_fkey" FOREIGN KEY ("salary_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_house_charges" ADD CONSTRAINT "guest_house_charges_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
