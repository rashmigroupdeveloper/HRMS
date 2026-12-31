-- AlterEnum
ALTER TYPE "access_area" ADD VALUE 'PAYROLL_OUTSIDE';

-- CreateTable
CREATE TABLE "employee_outside_payroll" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "from_month" DATE NOT NULL,
    "to_month" DATE,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "employee_outside_payroll_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_outside_payroll_from_month_idx" ON "employee_outside_payroll"("from_month");

-- CreateIndex
CREATE UNIQUE INDEX "employee_outside_payroll_employee_id_from_month_key" ON "employee_outside_payroll"("employee_id", "from_month");

-- AddForeignKey
ALTER TABLE "employee_outside_payroll" ADD CONSTRAINT "employee_outside_payroll_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One open entry a person at most (Prisma cannot write a partial index)
CREATE UNIQUE INDEX "employee_outside_payroll_one_open" ON "employee_outside_payroll"("employee_id") WHERE "to_month" IS NULL;
