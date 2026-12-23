-- AlterEnum
ALTER TYPE "access_area" ADD VALUE 'TRAVEL_BUDGETS';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "approval_kind" ADD VALUE 'TRAVEL_BUDGET';
ALTER TYPE "approval_kind" ADD VALUE 'TRAVEL_BUDGET_SEA';
ALTER TYPE "approval_kind" ADD VALUE 'TRAVEL_BUDGET_AFRICA';

-- AlterEnum
ALTER TYPE "approval_feature" ADD VALUE 'TRAVEL_BUDGET';

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "domestic_travel_level" TEXT,
ADD COLUMN     "international_travel_level" TEXT;

-- CreateTable
CREATE TABLE "travel_budgets" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "approval_request_id" INTEGER,
    "travel_type" TEXT NOT NULL,
    "travel_month" TEXT NOT NULL,
    "travel_start" DATE,
    "travel_end" DATE,
    "region" TEXT NOT NULL,
    "region_other" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "from_location" TEXT NOT NULL,
    "to_location" TEXT NOT NULL,
    "purpose_of_travel" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "costs" JSONB NOT NULL,
    "policy_snapshot" JSONB,
    "attachment" JSONB,
    "withdrawn_at" TIMESTAMPTZ,
    "withdrawn_by_id" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "travel_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "travel_budgets_approval_request_id_key" ON "travel_budgets"("approval_request_id");

-- CreateIndex
CREATE INDEX "travel_budgets_employee_id_travel_start_travel_end_idx" ON "travel_budgets"("employee_id", "travel_start", "travel_end");

-- AddForeignKey
ALTER TABLE "travel_budgets" ADD CONSTRAINT "travel_budgets_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "travel_budgets" ADD CONSTRAINT "travel_budgets_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

