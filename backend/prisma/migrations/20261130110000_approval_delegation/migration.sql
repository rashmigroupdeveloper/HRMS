-- AlterTable
ALTER TABLE "approval_chain_steps" ADD COLUMN     "allow_delegation" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "approval_request_steps" ADD COLUMN     "allow_delegation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "delegated_from_id" INTEGER,
ADD COLUMN     "delegation_id" INTEGER;

-- CreateTable
CREATE TABLE "approval_delegations" (
    "id" SERIAL NOT NULL,
    "from_employee_id" INTEGER NOT NULL,
    "to_employee_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "approval_delegations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approval_delegations_to_employee_id_from_date_to_date_idx" ON "approval_delegations"("to_employee_id", "from_date", "to_date");

-- AddForeignKey
ALTER TABLE "approval_request_steps" ADD CONSTRAINT "approval_request_steps_delegation_id_fkey" FOREIGN KEY ("delegation_id") REFERENCES "approval_delegations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_from_employee_id_fkey" FOREIGN KEY ("from_employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_to_employee_id_fkey" FOREIGN KEY ("to_employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One unrevoked authority per owner/company; new schedules close an expired window first.
CREATE UNIQUE INDEX "approval_delegations_one_unrevoked" ON "approval_delegations" ("from_employee_id", "company_id") WHERE "revoked_at" IS NULL;
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_valid_window" CHECK ("from_date" <= "to_date" AND "from_employee_id" <> "to_employee_id");
