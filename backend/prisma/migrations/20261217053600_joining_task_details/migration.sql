-- Joining tasks with details (approved by the user, 2026-12-17): what marking a task done records - nothing more, a unit of
-- the asset stock handed over, or the employee's work e-mail - and closing a task as not needed. Every existing task
-- type and task is GENERAL (as before).

-- CreateEnum
CREATE TYPE "joining_task_kind" AS ENUM ('GENERAL', 'ASSET', 'WORK_EMAIL');

-- AlterTable
ALTER TABLE "joining_task_types" ADD COLUMN     "asset_category_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "kind" "joining_task_kind" NOT NULL DEFAULT 'GENERAL';

-- AlterTable
ALTER TABLE "joining_tasks" ADD COLUMN     "asset_assignment_id" INTEGER,
ADD COLUMN     "kind" "joining_task_kind" NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "not_needed_at" TIMESTAMPTZ(3),
ADD COLUMN     "not_needed_by_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "joining_tasks_asset_assignment_id_key" ON "joining_tasks"("asset_assignment_id");

-- AddForeignKey
ALTER TABLE "joining_tasks" ADD CONSTRAINT "joining_tasks_asset_assignment_id_fkey" FOREIGN KEY ("asset_assignment_id") REFERENCES "asset_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

