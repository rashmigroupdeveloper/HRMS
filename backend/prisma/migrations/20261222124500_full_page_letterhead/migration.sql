-- Full-page A4 letterheads (2026-12-22): a letterhead image can be the whole printed page, drawn edge to edge behind
-- every page of a template's letters (letter_templates.background_image_id). Templates without one are unchanged.

-- AlterEnum
ALTER TYPE "letterhead_part" ADD VALUE 'FULL_PAGE';

-- AlterTable
ALTER TABLE "letter_templates" ADD COLUMN "background_image_id" INTEGER;

-- CreateIndex
CREATE INDEX "letter_templates_background_image_id_idx" ON "letter_templates"("background_image_id");

-- AddForeignKey
ALTER TABLE "letter_templates" ADD CONSTRAINT "letter_templates_background_image_id_fkey" FOREIGN KEY ("background_image_id") REFERENCES "letterhead_images"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
