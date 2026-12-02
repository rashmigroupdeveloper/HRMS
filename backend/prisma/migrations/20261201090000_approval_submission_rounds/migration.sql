-- AlterEnum
ALTER TYPE "approval_status" ADD VALUE 'SENT_BACK';

-- AlterEnum
ALTER TYPE "approval_step_status" ADD VALUE 'SENT_BACK';

-- DropIndex
DROP INDEX "approval_request_steps_request_id_step_no_key";

-- AlterTable
ALTER TABLE "approval_request_steps" ADD COLUMN     "round_no" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "current_round" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "approval_submissions" (
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "round_no" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "snapshot_encrypted" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "approval_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "approval_submissions_request_id_round_no_key" ON "approval_submissions"("request_id", "round_no");

-- CreateIndex
CREATE UNIQUE INDEX "approval_request_steps_request_id_round_no_step_no_key" ON "approval_request_steps"("request_id", "round_no", "step_no");

-- AddForeignKey
ALTER TABLE "approval_submissions" ADD CONSTRAINT "approval_submissions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
