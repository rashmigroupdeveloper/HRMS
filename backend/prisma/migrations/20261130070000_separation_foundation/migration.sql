-- CreateEnum
CREATE TYPE "separation_kind" AS ENUM ('RESIGNATION', 'TERMINATION', 'ABSCONDING', 'RETIREMENT', 'CONTRACT_END', 'DEATH');

-- CreateEnum
CREATE TYPE "separation_state" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXITED');

-- CreateEnum
CREATE TYPE "exit_clearance_state" AS ENUM ('PENDING', 'CLEARED', 'BLOCKED', 'WAIVED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "access_area" ADD VALUE 'EXIT_MANAGEMENT';
ALTER TYPE "access_area" ADD VALUE 'EXIT_CLEARANCE';

-- AlterEnum
ALTER TYPE "approval_feature" ADD VALUE 'SEPARATION';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "approval_kind" ADD VALUE 'SEPARATION';
ALTER TYPE "approval_kind" ADD VALUE 'NOTICE_WAIVER';

-- CreateTable
CREATE TABLE "separation_cases" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "kind" "separation_kind" NOT NULL,
    "state" "separation_state" NOT NULL DEFAULT 'SUBMITTED',
    "reason" TEXT NOT NULL,
    "filed_on" DATE NOT NULL,
    "requested_lwd" DATE NOT NULL,
    "approved_lwd" DATE,
    "notice_months" INTEGER,
    "notice_resolution_reason" TEXT,
    "notice_resolved_at" TIMESTAMPTZ(3),
    "notice_resolved_by_id" INTEGER,
    "approval_request_id" INTEGER,
    "waived_notice_days" INTEGER,
    "waiver_reason" TEXT,
    "waiver_approval_request_id" INTEGER,
    "waiver_applied_at" TIMESTAMPTZ(3),
    "waiver_applied_by_id" INTEGER,
    "settlement_run_id" INTEGER,
    "access_closed_at" TIMESTAMPTZ(3),
    "access_closed_by_id" INTEGER,
    "close_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "separation_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_exit_policies" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "notifications_enabled" BOOLEAN NOT NULL DEFAULT false,
    "reminder_days_before" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "reminder_time" VARCHAR(5),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "company_exit_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_clearance_rules" (
    "id" SERIAL NOT NULL,
    "policy_id" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "role_id" INTEGER NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "exit_clearance_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_clearances" (
    "id" SERIAL NOT NULL,
    "separation_case_id" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "role_id" INTEGER NOT NULL,
    "is_required" BOOLEAN NOT NULL,
    "state" "exit_clearance_state" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decided_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "exit_clearances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "separation_cases_approval_request_id_key" ON "separation_cases"("approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "separation_cases_waiver_approval_request_id_key" ON "separation_cases"("waiver_approval_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "separation_cases_settlement_run_id_key" ON "separation_cases"("settlement_run_id");

-- CreateIndex
CREATE INDEX "separation_cases_company_id_state_approved_lwd_idx" ON "separation_cases"("company_id", "state", "approved_lwd");

-- CreateIndex
CREATE INDEX "separation_cases_employee_id_created_at_idx" ON "separation_cases"("employee_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "company_exit_policies_company_id_key" ON "company_exit_policies"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "exit_clearance_rules_policy_id_label_key" ON "exit_clearance_rules"("policy_id", "label");

-- CreateIndex
CREATE INDEX "exit_clearances_role_id_state_idx" ON "exit_clearances"("role_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "exit_clearances_separation_case_id_label_key" ON "exit_clearances"("separation_case_id", "label");

-- AddForeignKey
ALTER TABLE "separation_cases" ADD CONSTRAINT "separation_cases_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "separation_cases" ADD CONSTRAINT "separation_cases_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "separation_cases" ADD CONSTRAINT "separation_cases_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "separation_cases" ADD CONSTRAINT "separation_cases_waiver_approval_request_id_fkey" FOREIGN KEY ("waiver_approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "separation_cases" ADD CONSTRAINT "separation_cases_settlement_run_id_fkey" FOREIGN KEY ("settlement_run_id") REFERENCES "payroll_settlements"("payroll_run_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_exit_policies" ADD CONSTRAINT "company_exit_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_clearance_rules" ADD CONSTRAINT "exit_clearance_rules_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "company_exit_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_clearance_rules" ADD CONSTRAINT "exit_clearance_rules_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_clearances" ADD CONSTRAINT "exit_clearances_separation_case_id_fkey" FOREIGN KEY ("separation_case_id") REFERENCES "separation_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_clearances" ADD CONSTRAINT "exit_clearances_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One open separation per employee. Partial uniqueness is maintained here, as for payroll's regular-run index.
CREATE UNIQUE INDEX "separation_cases_one_open" ON "separation_cases" ("employee_id") WHERE "state" IN ('SUBMITTED', 'APPROVED');
