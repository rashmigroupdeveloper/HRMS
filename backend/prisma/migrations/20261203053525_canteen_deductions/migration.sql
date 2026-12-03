-- CreateEnum
CREATE TYPE "canteen_mode" AS ENUM ('FULL_COST', 'DISCOUNT_PERCENT', 'FREE');

-- AlterEnum
ALTER TYPE "access_area" ADD VALUE 'CANTEEN';

-- AlterEnum
ALTER TYPE "pay_warning" ADD VALUE 'CANTEEN_PENDING';

-- CreateTable
CREATE TABLE "canteen_policies" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER,
    "department_id" INTEGER,
    "version" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "is_enabled" BOOLEAN NOT NULL,
    "mode" "canteen_mode" NOT NULL,
    "discount_percent" DECIMAL(5,2),
    "deduction_component_id" INTEGER,
    "authorisation_reference" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "canteen_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_imports" (
    "id" SERIAL NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" CHAR(64) NOT NULL,
    "file_storage_key" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL,
    "added_count" INTEGER NOT NULL,
    "duplicate_count" INTEGER NOT NULL,
    "skipped_count" INTEGER NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "canteen_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_bookings" (
    "id" SERIAL NOT NULL,
    "import_id" INTEGER NOT NULL,
    "source_row_number" INTEGER NOT NULL,
    "source_key" CHAR(64) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "plant_id" INTEGER NOT NULL,
    "department_id" INTEGER NOT NULL,
    "consumed_at" TIMESTAMPTZ(3) NOT NULL,
    "food_type" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "actual_unit_price" DECIMAL(14,2),
    "actual_total" DECIMAL(14,2),
    "item_unit_price" DECIMAL(14,2),
    "item_total" DECIMAL(14,2),
    "device_name" TEXT,
    "device_code" TEXT,
    "transaction_location" TEXT,
    "source_snapshot_encrypted" TEXT NOT NULL,
    "duplicate_reason" TEXT,
    "actual_unit_price_override" DECIMAL(14,2),
    "correction_reason" TEXT,
    "corrected_at" TIMESTAMPTZ(3),
    "corrected_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "canteen_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canteen_charges" (
    "id" SERIAL NOT NULL,
    "booking_id" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "policy_id" INTEGER NOT NULL,
    "basis_amount" DECIMAL(14,2),
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "released_at" TIMESTAMPTZ(3) NOT NULL,
    "released_by_id" INTEGER NOT NULL,
    "payroll_run_employee_id" INTEGER,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_id" INTEGER,
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "canteen_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "canteen_policies_company_id_department_id_effective_from_ve_idx" ON "canteen_policies"("company_id", "department_id", "effective_from", "version");

-- CreateIndex
CREATE INDEX "canteen_imports_file_hash_idx" ON "canteen_imports"("file_hash");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_bookings_source_key_key" ON "canteen_bookings"("source_key");

-- CreateIndex
CREATE INDEX "canteen_bookings_company_id_consumed_at_idx" ON "canteen_bookings"("company_id", "consumed_at");

-- CreateIndex
CREATE INDEX "canteen_bookings_employee_id_consumed_at_idx" ON "canteen_bookings"("employee_id", "consumed_at");

-- CreateIndex
CREATE INDEX "canteen_bookings_fingerprint_idx" ON "canteen_bookings"("fingerprint");

-- CreateIndex
CREATE INDEX "canteen_charges_payroll_run_employee_id_idx" ON "canteen_charges"("payroll_run_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "canteen_charges_booking_id_revision_key" ON "canteen_charges"("booking_id", "revision");

-- AddForeignKey
ALTER TABLE "canteen_policies" ADD CONSTRAINT "canteen_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_policies" ADD CONSTRAINT "canteen_policies_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_policies" ADD CONSTRAINT "canteen_policies_deduction_component_id_fkey" FOREIGN KEY ("deduction_component_id") REFERENCES "salary_components"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_bookings" ADD CONSTRAINT "canteen_bookings_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "canteen_imports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_bookings" ADD CONSTRAINT "canteen_bookings_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_bookings" ADD CONSTRAINT "canteen_bookings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_bookings" ADD CONSTRAINT "canteen_bookings_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_bookings" ADD CONSTRAINT "canteen_bookings_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_charges" ADD CONSTRAINT "canteen_charges_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "canteen_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_charges" ADD CONSTRAINT "canteen_charges_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "canteen_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canteen_charges" ADD CONSTRAINT "canteen_charges_payroll_run_employee_id_fkey" FOREIGN KEY ("payroll_run_employee_id") REFERENCES "payroll_run_employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX canteen_one_active_charge ON canteen_charges(booking_id) WHERE voided_at IS NULL;
CREATE UNIQUE INDEX canteen_policy_version ON canteen_policies(COALESCE(company_id,0),COALESCE(department_id,0),version);
ALTER TABLE canteen_policies ADD CONSTRAINT canteen_policy_scope CHECK (department_id IS NULL OR company_id IS NOT NULL);
ALTER TABLE canteen_policies ADD CONSTRAINT canteen_discount_valid CHECK ((mode='DISCOUNT_PERCENT' AND discount_percent IS NOT NULL AND discount_percent>=0 AND discount_percent<=100) OR (mode<>'DISCOUNT_PERCENT' AND discount_percent IS NULL));
ALTER TABLE canteen_bookings ADD CONSTRAINT canteen_quantity_positive CHECK (quantity>0);
ALTER TABLE canteen_charges ADD CONSTRAINT canteen_charge_nonnegative CHECK (amount>=0 AND (basis_amount IS NULL OR (basis_amount>=0 AND amount<=basis_amount)));
