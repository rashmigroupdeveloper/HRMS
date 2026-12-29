-- CreateEnum
CREATE TYPE "tracking_end" AS ENUM ('PUNCHED_OUT', 'STOPPED');

-- CreateTable
CREATE TABLE "tracking_sessions" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "end_reason" "tracking_end",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tracking_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tracking_points" (
    "id" SERIAL NOT NULL,
    "session_id" INTEGER NOT NULL,
    "captured_at" TIMESTAMPTZ(3) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "accuracy_meters" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tracking_points_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tracking_sessions_employee_id_started_at_idx" ON "tracking_sessions"("employee_id", "started_at");

-- CreateIndex
CREATE INDEX "tracking_sessions_ended_at_started_at_idx" ON "tracking_sessions"("ended_at", "started_at");

-- CreateIndex
CREATE INDEX "tracking_points_captured_at_idx" ON "tracking_points"("captured_at");

-- CreateIndex
CREATE UNIQUE INDEX "tracking_points_session_id_captured_at_key" ON "tracking_points"("session_id", "captured_at");

-- AddForeignKey
ALTER TABLE "tracking_sessions" ADD CONSTRAINT "tracking_sessions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tracking_points" ADD CONSTRAINT "tracking_points_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "tracking_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
