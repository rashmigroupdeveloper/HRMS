CREATE TYPE "WageClassification" AS ENUM ('WAGE', 'ADD_BACK', 'EXCLUDED');

ALTER TABLE "salary_components" ADD COLUMN "wage_classification" "WageClassification";
