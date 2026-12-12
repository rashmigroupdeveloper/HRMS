-- AlterEnum
ALTER TYPE "pay_hold" ADD VALUE 'MANUAL_HOLD';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "payroll_run_kind" ADD VALUE 'BONUS';
ALTER TYPE "payroll_run_kind" ADD VALUE 'SUPPLEMENTARY';

-- AlterEnum
ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_NO_PAN_MIN_RATE';

-- AlterTable
ALTER TABLE "payroll_run_employees" ADD COLUMN     "manual_held_at" TIMESTAMPTZ(3),
ADD COLUMN     "manual_held_by_id" INTEGER,
ADD COLUMN     "manual_hold_reason" TEXT;
