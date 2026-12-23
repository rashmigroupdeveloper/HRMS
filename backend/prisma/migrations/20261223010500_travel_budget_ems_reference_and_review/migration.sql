BEGIN;

ALTER TABLE "travel_budgets"
  ADD COLUMN "reference" TEXT,
  ADD COLUMN "review_draft" JSONB;

WITH bases AS (
  SELECT "id", 'BUD-' || to_char("created_at" AT TIME ZONE 'Asia/Kolkata', 'DDMMYYHH24MISS') AS base
  FROM "travel_budgets"
), numbered AS (
  SELECT "id", base, row_number() OVER (PARTITION BY base ORDER BY "id") - 1 AS suffix
  FROM bases
)
UPDATE "travel_budgets" AS budget
SET "reference" = numbered.base || CASE WHEN numbered.suffix = 0 THEN ''
  ELSE '-' || lpad(numbered.suffix::TEXT, greatest(2, length(numbered.suffix::TEXT)), '0') END
FROM numbered WHERE budget."id" = numbered."id";

ALTER TABLE "travel_budgets" ALTER COLUMN "reference" SET NOT NULL;
CREATE UNIQUE INDEX "travel_budgets_reference_key" ON "travel_budgets"("reference");

COMMIT;
