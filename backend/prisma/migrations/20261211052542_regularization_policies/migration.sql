-- Regularization policies (the user, 2026-12-11 - replaces "at most 30 days back"): when a day may be regularized or
-- asked on duty, a window from the day's shift end. Every shift must name one. The shifts that exist get "Standard",
-- the company's rule as the user gave it (2026-12-11): the window opens at the shift's end and closes at 04:00 two days
-- after the day it opens (shift 09:00-18:00 on 3 Dec: open 3 Dec 18:00 to 5 Dec 04:00). HR may change it or add others.

-- CreateEnum
CREATE TYPE "regularization_close_rule" AS ENUM ('AFTER_OPENING', 'FIXED_TIME');

-- CreateTable
CREATE TABLE "regularization_policies" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "opens_after_minutes" INTEGER NOT NULL,
    "close_rule" "regularization_close_rule" NOT NULL,
    "open_for_minutes" INTEGER,
    "close_days_after" SMALLINT,
    "close_at_minute" SMALLINT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "regularization_policies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "regularization_policies_name_key" ON "regularization_policies"("name");

-- The company's rule, by the migration (0 = System)
INSERT INTO "regularization_policies" ("name", "opens_after_minutes", "close_rule", "close_days_after", "close_at_minute", "created_by_id", "updated_at", "updated_by_id")
VALUES ('Standard', 0, 'FIXED_TIME', 2, 240, 0, CURRENT_TIMESTAMP, 0);

-- AlterTable: every existing shift follows it, then the column is compulsory
ALTER TABLE "shifts" ADD COLUMN "regularization_policy_id" INTEGER;
UPDATE "shifts" SET "regularization_policy_id" = (SELECT "id" FROM "regularization_policies" WHERE "name" = 'Standard');
ALTER TABLE "shifts" ALTER COLUMN "regularization_policy_id" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_regularization_policy_id_fkey" FOREIGN KEY ("regularization_policy_id") REFERENCES "regularization_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
