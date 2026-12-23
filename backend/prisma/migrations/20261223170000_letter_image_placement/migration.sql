-- Where a template's header / footer image sits on the page (the user, 2026-12-23): its top-left corner and width in
-- points; empty = the standard place, as before. No template has one when this is applied.

-- AlterTable
ALTER TABLE "letter_templates" ADD COLUMN "header_x" DOUBLE PRECISION,
ADD COLUMN "header_y" DOUBLE PRECISION,
ADD COLUMN "header_width" DOUBLE PRECISION,
ADD COLUMN "footer_x" DOUBLE PRECISION,
ADD COLUMN "footer_y" DOUBLE PRECISION,
ADD COLUMN "footer_width" DOUBLE PRECISION;
