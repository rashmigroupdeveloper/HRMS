-- CreateEnum
CREATE TYPE "evaluation_criterion" AS ENUM ('JOB_KNOWLEDGE', 'QUALITY_OF_WORK', 'PRODUCTIVITY', 'LEARNING_ABILITY', 'INITIATIVE', 'TEAMWORK', 'COMMUNICATION', 'DEPENDABILITY', 'ATTENDANCE_PUNCTUALITY', 'CONDUCT_SAFETY');

-- CreateTable
CREATE TABLE "probation_review_ratings" (
    "id" SERIAL NOT NULL,
    "probation_review_id" INTEGER NOT NULL,
    "criterion" "evaluation_criterion" NOT NULL,
    "score" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "probation_review_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "probation_review_ratings_probation_review_id_criterion_key" ON "probation_review_ratings"("probation_review_id", "criterion");

-- AddForeignKey
ALTER TABLE "probation_review_ratings" ADD CONSTRAINT "probation_review_ratings_probation_review_id_fkey" FOREIGN KEY ("probation_review_id") REFERENCES "probation_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- a score is 1 to 10 (the user, 2026-12-13)
ALTER TABLE "probation_review_ratings" ADD CONSTRAINT "probation_review_ratings_score_check" CHECK ("score" BETWEEN 1 AND 10);
