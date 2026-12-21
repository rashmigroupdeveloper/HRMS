-- CreateTable
CREATE TABLE "master_operations" (
    "id" SERIAL NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "result" TEXT,
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "master_operations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "master_operations_action_target_id_idx" ON "master_operations"("action", "target", "id");

-- CreateIndex
CREATE INDEX "master_operations_status_id_idx" ON "master_operations"("status", "id");

