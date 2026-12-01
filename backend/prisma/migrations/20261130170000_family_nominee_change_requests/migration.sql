-- CreateEnum
CREATE TYPE "profile_change_section" AS ENUM ('FAMILY', 'NOMINEES');

-- AlterEnum
ALTER TYPE "approval_feature" ADD VALUE 'FAMILY_NOMINEE_CHANGE';

-- AlterEnum
ALTER TYPE "approval_kind" ADD VALUE 'FAMILY_NOMINEE_CHANGE';

-- CreateTable
CREATE TABLE "employee_profile_change_requests" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "section" "profile_change_section" NOT NULL,
    "reason" TEXT NOT NULL,
    "before_snapshot_encrypted" TEXT NOT NULL,
    "before_hash" TEXT NOT NULL,
    "proposed_snapshot_encrypted" TEXT NOT NULL,
    "approval_request_id" INTEGER NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "applied_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "employee_profile_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_profile_change_requests_approval_request_id_key" ON "employee_profile_change_requests"("approval_request_id");

-- CreateIndex
CREATE INDEX "employee_profile_change_requests_employee_id_section_create_idx" ON "employee_profile_change_requests"("employee_id", "section", "created_at");

-- One pending request per employee and section while closed_at IS NULL; rejected, withdrawn and expired rows stay as history.
CREATE UNIQUE INDEX "employee_profile_change_requests_one_pending" ON "employee_profile_change_requests"("employee_id", "section") WHERE "closed_at" IS NULL;

-- AddForeignKey
ALTER TABLE "employee_profile_change_requests" ADD CONSTRAINT "employee_profile_change_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_profile_change_requests" ADD CONSTRAINT "employee_profile_change_requests_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
