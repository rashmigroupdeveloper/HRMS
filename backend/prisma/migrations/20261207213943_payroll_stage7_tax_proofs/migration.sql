-- Payroll stage 7, the tax year, part 2 (approved by the user 2026-12-07): the proof period of a tax year, HR's review of
-- each line of a declaration (accepted in full, in part or rejected), and the proof files attached to the lines.

-- CreateEnum
CREATE TYPE "tax_review_status" AS ENUM ('PENDING', 'ACCEPTED', 'PARTLY', 'REJECTED');

-- AlterTable
ALTER TABLE "tax_claims" ADD COLUMN     "accepted_amount" INTEGER,
ADD COLUMN     "review_note" TEXT,
ADD COLUMN     "review_status" "tax_review_status" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(3),
ADD COLUMN     "reviewed_by_id" INTEGER;

-- AlterTable
ALTER TABLE "tax_rent_claims" ADD COLUMN     "accepted_amount" INTEGER,
ADD COLUMN     "review_note" TEXT,
ADD COLUMN     "review_status" "tax_review_status" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(3),
ADD COLUMN     "reviewed_by_id" INTEGER;

-- AlterTable
ALTER TABLE "tax_year_settings" ADD COLUMN     "proof_from" DATE,
ADD COLUMN     "proof_to" DATE;

-- CreateTable
CREATE TABLE "tax_proofs" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "tax_year_from" DATE NOT NULL,
    "claim_id" INTEGER,
    "rent_claim_id" INTEGER,
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tax_proofs_storage_key_key" ON "tax_proofs"("storage_key");

-- CreateIndex
CREATE INDEX "tax_proofs_employee_id_tax_year_from_idx" ON "tax_proofs"("employee_id", "tax_year_from");

-- AddForeignKey
ALTER TABLE "tax_proofs" ADD CONSTRAINT "tax_proofs_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_proofs" ADD CONSTRAINT "tax_proofs_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "tax_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_proofs" ADD CONSTRAINT "tax_proofs_rent_claim_id_fkey" FOREIGN KEY ("rent_claim_id") REFERENCES "tax_rent_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What Prisma's schema cannot say
ALTER TABLE "tax_year_settings"
  ADD CONSTRAINT "tax_year_settings_proof_period_check" CHECK (("proof_from" IS NULL) = ("proof_to" IS NULL) AND ("proof_to" IS NULL OR "proof_to" >= "proof_from"));
-- (a review: nothing while pending; the whole amount, a part of it with the reason, or nothing with the reason)
ALTER TABLE "tax_claims"
  ADD CONSTRAINT "tax_claims_review_check" CHECK (
    ("review_status" = 'PENDING' AND "accepted_amount" IS NULL AND "reviewed_at" IS NULL AND "reviewed_by_id" IS NULL)
    OR ("review_status" <> 'PENDING' AND "accepted_amount" IS NOT NULL AND "reviewed_at" IS NOT NULL AND "reviewed_by_id" IS NOT NULL AND (
      ("review_status" = 'ACCEPTED' AND "accepted_amount" = "amount")
      OR ("review_status" = 'PARTLY' AND "accepted_amount" > 0 AND "accepted_amount" < "amount" AND "review_note" IS NOT NULL)
      OR ("review_status" = 'REJECTED' AND "accepted_amount" = 0 AND "review_note" IS NOT NULL)
    ))
  );
ALTER TABLE "tax_rent_claims"
  ADD CONSTRAINT "tax_rent_claims_review_check" CHECK (
    ("review_status" = 'PENDING' AND "accepted_amount" IS NULL AND "reviewed_at" IS NULL AND "reviewed_by_id" IS NULL)
    OR ("review_status" <> 'PENDING' AND "accepted_amount" IS NOT NULL AND "reviewed_at" IS NOT NULL AND "reviewed_by_id" IS NOT NULL AND (
      ("review_status" = 'ACCEPTED' AND "accepted_amount" = "monthly_rent")
      OR ("review_status" = 'PARTLY' AND "accepted_amount" > 0 AND "accepted_amount" < "monthly_rent" AND "review_note" IS NOT NULL)
      OR ("review_status" = 'REJECTED' AND "accepted_amount" = 0 AND "review_note" IS NOT NULL)
    ))
  );
ALTER TABLE "tax_proofs"
  ADD CONSTRAINT "tax_proofs_one_line_check" CHECK (("claim_id" IS NULL) <> ("rent_claim_id" IS NULL)),
  ADD CONSTRAINT "tax_proofs_size_check" CHECK ("size_bytes" > 0);
CREATE INDEX "tax_proofs_claim_id_idx" ON "tax_proofs"("claim_id");
CREATE INDEX "tax_proofs_rent_claim_id_idx" ON "tax_proofs"("rent_claim_id");
