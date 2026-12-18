-- The candidate's own position (the user, 2026-12-18): compulsory at onboarding, checked in the service; empty on older candidates
-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "position_id" INTEGER;

-- CreateIndex
CREATE INDEX "candidates_position_id_idx" ON "candidates"("position_id");

-- AddForeignKey
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

