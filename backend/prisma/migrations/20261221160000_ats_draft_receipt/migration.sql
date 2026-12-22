-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "ats_intake_hash" CHAR(64),
ADD COLUMN     "ats_selection_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "candidates_ats_selection_id_key" ON "candidates"("ats_selection_id");
