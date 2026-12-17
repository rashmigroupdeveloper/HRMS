-- CreateTable
CREATE TABLE "approval_request_ccs" (
    "id" SERIAL NOT NULL,
    "approval_request_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "approval_request_ccs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approval_request_ccs_employee_id_idx" ON "approval_request_ccs"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_request_ccs_approval_request_id_employee_id_key" ON "approval_request_ccs"("approval_request_id", "employee_id");

-- AddForeignKey
ALTER TABLE "approval_request_ccs" ADD CONSTRAINT "approval_request_ccs_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request_ccs" ADD CONSTRAINT "approval_request_ccs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
