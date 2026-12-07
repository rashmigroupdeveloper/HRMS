-- Payroll stage 7, the tax year, part 3 (approved by the user 2026-12-07): income tax (TDS) on Statutory deposits - two
-- schemes (the employees' salary TDS, the consultants' TDS on fees), the bank code of an income-tax challan, and a pay
-- month with a due day of its own (March's income tax).

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "statutory_scheme" ADD VALUE 'INCOME_TAX';
ALTER TYPE "statutory_scheme" ADD VALUE 'INCOME_TAX_FEES';

-- AlterTable
ALTER TABLE "statutory_deposits" ADD COLUMN     "bank_code" TEXT;

-- AlterTable
ALTER TABLE "statutory_due_dates" ADD COLUMN     "special_day" SMALLINT,
ADD COLUMN     "special_month" SMALLINT;

-- What Prisma's schema cannot say. (The checks name only the schemes that existed before: a value added to an enum
-- cannot be used in the migration that adds it.)
ALTER TABLE "statutory_due_dates"
  ADD CONSTRAINT "statutory_due_dates_special" CHECK (
    ("special_month" IS NULL) = ("special_day" IS NULL)
    AND ("special_month" IS NULL OR ("special_month" BETWEEN 1 AND 12 AND "special_day" BETWEEN 1 AND 31))
  );
-- an income-tax challan carries its bank code and is recorded only once paid; the other schemes have no bank code
ALTER TABLE "statutory_deposits"
  ADD CONSTRAINT "statutory_deposits_bank_code" CHECK (
    ("scheme" IN ('PF', 'ESIC', 'PROFESSIONAL_TAX', 'LWF')) = ("bank_code" IS NULL)
    AND ("bank_code" IS NULL OR "paid_on" IS NOT NULL)
  );
-- the same challan (bank code, serial number, day) is never recorded twice
CREATE UNIQUE INDEX "statutory_deposits_one_challan" ON "statutory_deposits" ("bank_code", "reference", "paid_on") WHERE "bank_code" IS NOT NULL;
