-- Payroll stage 7, the tax year, part 1 (approved by the user 2026-12-04): the claim heads HR / the CA set up, the regime
-- choice period of a tax year, each employee's regime per tax year (instead of one value for every year on their statutory
-- details), what they declare (claims, rent), the old regime's figures and senior citizens' slabs, and the house-rent
-- markers on salary components. Nothing is seeded.

-- CreateEnum
CREATE TYPE "tax_role" AS ENUM ('HOUSE_RENT_ALLOWANCE', 'HOUSE_RENT_SALARY');

-- CreateEnum
CREATE TYPE "tax_claim_kind" AS ENUM ('AMOUNT', 'HOUSE_RENT', 'PAYROLL_ONLY');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_OLD_STANDARD_DEDUCTION';
ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_OLD_REBATE_INCOME_LIMIT';
ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_OLD_REBATE_MAX';
ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_RENT_LISTED_CITY_PERCENT';
ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_RENT_OTHER_CITY_PERCENT';
ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_RENT_OVER_SALARY_PERCENT';
ALTER TYPE "statutory_parameter" ADD VALUE 'TAX_RENT_PAN_ABOVE';

-- DropIndex
DROP INDEX "income_tax_slabs_regime_tax_year_from_income_from_key";

-- AlterTable
ALTER TABLE "income_tax_slabs" ADD COLUMN     "age_from" SMALLINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "salary_components" ADD COLUMN     "tax_role" "tax_role";

-- CreateTable
CREATE TABLE "tax_claim_heads" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "tax_claim_kind" NOT NULL,
    "yearly_limit" INTEGER,
    "payroll_role" "statutory_role",
    "new_regime_too" BOOLEAN NOT NULL DEFAULT false,
    "reference" TEXT NOT NULL,
    "help" TEXT,
    "from_tax_year" DATE NOT NULL,
    "to_tax_year" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_claim_heads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_year_settings" (
    "id" SERIAL NOT NULL,
    "tax_year_from" DATE NOT NULL,
    "regime_choice_from" DATE NOT NULL,
    "regime_choice_to" DATE NOT NULL,
    "joiner_choice_days" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_year_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_regime_choices" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "tax_year_from" DATE NOT NULL,
    "regime" "tax_regime" NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_regime_choices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_claims" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "tax_year_from" DATE NOT NULL,
    "head_id" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rent_claims" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "tax_year_from" DATE NOT NULL,
    "head_id" INTEGER NOT NULL,
    "from_month" DATE NOT NULL,
    "to_month" DATE NOT NULL,
    "monthly_rent" INTEGER NOT NULL,
    "in_listed_city" BOOLEAN NOT NULL,
    "landlord_name" TEXT NOT NULL,
    "landlord_address" TEXT NOT NULL,
    "landlord_pan_encrypted" TEXT,
    "landlord_pan_last4" CHAR(4),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_rent_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tax_claim_heads_name_from_tax_year_key" ON "tax_claim_heads"("name", "from_tax_year");

-- CreateIndex
CREATE UNIQUE INDEX "tax_year_settings_tax_year_from_key" ON "tax_year_settings"("tax_year_from");

-- CreateIndex
CREATE UNIQUE INDEX "tax_regime_choices_employee_id_tax_year_from_key" ON "tax_regime_choices"("employee_id", "tax_year_from");

-- CreateIndex
CREATE INDEX "tax_claims_employee_id_tax_year_from_idx" ON "tax_claims"("employee_id", "tax_year_from");

-- CreateIndex
CREATE INDEX "tax_rent_claims_employee_id_tax_year_from_idx" ON "tax_rent_claims"("employee_id", "tax_year_from");

-- CreateIndex
CREATE UNIQUE INDEX "income_tax_slabs_regime_tax_year_from_age_from_income_from_key" ON "income_tax_slabs"("regime", "tax_year_from", "age_from", "income_from");

-- AddForeignKey
ALTER TABLE "tax_regime_choices" ADD CONSTRAINT "tax_regime_choices_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_claims" ADD CONSTRAINT "tax_claims_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_claims" ADD CONSTRAINT "tax_claims_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "tax_claim_heads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rent_claims" ADD CONSTRAINT "tax_rent_claims_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rent_claims" ADD CONSTRAINT "tax_rent_claims_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "tax_claim_heads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The regime was one value for every year (employee_statutory.tax_regime): the OLD ones become choices of tax year 2026-27
-- (from 1 April 2026 - the tax year this was written in), set by the system; NEW is the default and needs no row.
INSERT INTO "tax_regime_choices" ("employee_id", "tax_year_from", "regime", "note", "created_by_id", "updated_at", "updated_by_id")
SELECT s."employee_id", DATE '2026-04-01', 'OLD', 'Moved from the statutory details (one regime for every year until 4 Dec 2026)', 0, now(), 0
FROM "employee_statutory" s
WHERE s."tax_regime" = 'OLD';

-- AlterTable
ALTER TABLE "employee_statutory" DROP COLUMN "tax_regime";

-- What Prisma's schema cannot say
ALTER TABLE "income_tax_slabs" ADD CONSTRAINT "income_tax_slabs_age_from_check" CHECK ("age_from" >= 0);
-- (a house-rent marker only on an earning)
ALTER TABLE "salary_components" ADD CONSTRAINT "salary_components_tax_role_check" CHECK ("tax_role" IS NULL OR "kind" = 'EARNING');
ALTER TABLE "tax_claim_heads"
  ADD CONSTRAINT "tax_claim_heads_payroll_role_check" CHECK (("kind" <> 'PAYROLL_ONLY' OR "payroll_role" IS NOT NULL) AND ("kind" <> 'HOUSE_RENT' OR "payroll_role" IS NULL)),
  ADD CONSTRAINT "tax_claim_heads_yearly_limit_check" CHECK ("yearly_limit" IS NULL OR "yearly_limit" >= 0),
  ADD CONSTRAINT "tax_claim_heads_tax_years_check" CHECK (
    EXTRACT(MONTH FROM "from_tax_year") = 4 AND EXTRACT(DAY FROM "from_tax_year") = 1
    AND ("to_tax_year" IS NULL OR (EXTRACT(MONTH FROM "to_tax_year") = 4 AND EXTRACT(DAY FROM "to_tax_year") = 1 AND "to_tax_year" >= "from_tax_year"))
  );
ALTER TABLE "tax_year_settings"
  ADD CONSTRAINT "tax_year_settings_tax_year_check" CHECK (EXTRACT(MONTH FROM "tax_year_from") = 4 AND EXTRACT(DAY FROM "tax_year_from") = 1),
  ADD CONSTRAINT "tax_year_settings_period_check" CHECK ("regime_choice_to" >= "regime_choice_from"),
  ADD CONSTRAINT "tax_year_settings_joiner_days_check" CHECK ("joiner_choice_days" >= 0);
ALTER TABLE "tax_regime_choices"
  ADD CONSTRAINT "tax_regime_choices_tax_year_check" CHECK (EXTRACT(MONTH FROM "tax_year_from") = 4 AND EXTRACT(DAY FROM "tax_year_from") = 1);
ALTER TABLE "tax_claims"
  ADD CONSTRAINT "tax_claims_tax_year_check" CHECK (EXTRACT(MONTH FROM "tax_year_from") = 4 AND EXTRACT(DAY FROM "tax_year_from") = 1),
  ADD CONSTRAINT "tax_claims_amount_check" CHECK ("amount" > 0);
ALTER TABLE "tax_rent_claims"
  ADD CONSTRAINT "tax_rent_claims_tax_year_check" CHECK (EXTRACT(MONTH FROM "tax_year_from") = 4 AND EXTRACT(DAY FROM "tax_year_from") = 1),
  ADD CONSTRAINT "tax_rent_claims_months_check" CHECK (
    EXTRACT(DAY FROM "from_month") = 1 AND EXTRACT(DAY FROM "to_month") = 1 AND "to_month" >= "from_month"
    AND "from_month" >= "tax_year_from" AND "to_month" < "tax_year_from" + INTERVAL '1 year'
  ),
  ADD CONSTRAINT "tax_rent_claims_monthly_rent_check" CHECK ("monthly_rent" > 0),
  ADD CONSTRAINT "tax_rent_claims_landlord_pan_check" CHECK (("landlord_pan_encrypted" IS NULL) = ("landlord_pan_last4" IS NULL));
