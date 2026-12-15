-- CreateEnum
CREATE TYPE "attendance_recalculation_status" AS ENUM ('WAITING', 'RUNNING', 'DONE', 'FAILED');

-- CreateTable
CREATE TABLE "attendance_recalculations" (
    "id" SERIAL NOT NULL,
    "reason" TEXT NOT NULL,
    "everyone" BOOLEAN NOT NULL,
    "employee_ids" INTEGER[],
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "status" "attendance_recalculation_status" NOT NULL,
    "total_people" INTEGER,
    "done_people" INTEGER NOT NULL DEFAULT 0,
    "last_employee_id" INTEGER,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "error" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "attendance_recalculations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_recalculations_status_idx" ON "attendance_recalculations"("status");
