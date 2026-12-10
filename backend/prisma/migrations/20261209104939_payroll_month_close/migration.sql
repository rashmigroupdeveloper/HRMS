-- CreateTable
CREATE TABLE "payroll_month_closes" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "pay_month" DATE NOT NULL,
    "closed_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_by_id" INTEGER NOT NULL,
    "note" TEXT,
    "figures" JSONB NOT NULL,
    "reopened_at" TIMESTAMPTZ(3),
    "reopened_by_id" INTEGER,
    "reopen_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "payroll_month_closes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payroll_month_closes_company_id_pay_month_idx" ON "payroll_month_closes"("company_id", "pay_month");

-- AddForeignKey
ALTER TABLE "payroll_month_closes" ADD CONSTRAINT "payroll_month_closes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- At most one close of a company's pay month is not reopened (the user, 2026-12-09) - a reopened close stays as a record
-- beside a later one. Prisma cannot write a partial unique index, so it lives here (see PayrollMonthClose).
CREATE UNIQUE INDEX "payroll_month_closes_one_open" ON "payroll_month_closes" ("company_id", "pay_month") WHERE "reopened_at" IS NULL;
