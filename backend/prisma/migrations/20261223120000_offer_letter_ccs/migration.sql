-- The colleagues HR copied on a candidate's letter e-mail, kept so they hear when the candidate answers online (2026-12-23)

-- CreateTable
CREATE TABLE "offer_letter_ccs" (
    "id" SERIAL NOT NULL,
    "offer_letter_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "offer_letter_ccs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "offer_letter_ccs_employee_id_idx" ON "offer_letter_ccs"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "offer_letter_ccs_offer_letter_id_employee_id_key" ON "offer_letter_ccs"("offer_letter_id", "employee_id");

-- AddForeignKey
ALTER TABLE "offer_letter_ccs" ADD CONSTRAINT "offer_letter_ccs_offer_letter_id_fkey" FOREIGN KEY ("offer_letter_id") REFERENCES "offer_letters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_letter_ccs" ADD CONSTRAINT "offer_letter_ccs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
