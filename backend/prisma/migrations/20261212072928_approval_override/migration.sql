-- CreateEnum
CREATE TYPE "approval_override_scope" AS ENUM ('STEP', 'FULL_REQUEST');

-- AlterTable
ALTER TABLE "approval_request_steps" ADD COLUMN     "is_override" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "overridden_for_id" INTEGER,
ADD COLUMN     "override_scope" "approval_override_scope";
