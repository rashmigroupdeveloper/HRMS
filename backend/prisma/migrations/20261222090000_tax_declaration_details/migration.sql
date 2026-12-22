-- The IT declaration (the user, 2026-12-22): details each claim head asks for on a line, their answers, the proof checklist, the proof file's fingerprint and the declaration's verification
-- CreateEnum
CREATE TYPE "tax_claim_field_type" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'CHOICE', 'PAID_ON');

-- AlterTable
ALTER TABLE "tax_claim_heads" ADD COLUMN     "proof_checklist" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "tax_proofs" ADD COLUMN     "confirmed_checklist" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sha256" CHAR(64);

-- CreateTable
CREATE TABLE "tax_claim_fields" (
    "id" SERIAL NOT NULL,
    "head_id" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "type" "tax_claim_field_type" NOT NULL,
    "choices" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "position" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_claim_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_claim_details" (
    "id" SERIAL NOT NULL,
    "claim_id" INTEGER NOT NULL,
    "field_id" INTEGER NOT NULL,
    "value" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_claim_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_declaration_verifications" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "tax_year_from" DATE NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL,
    "verified_by_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "tax_declaration_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tax_claim_fields_head_id_label_key" ON "tax_claim_fields"("head_id", "label");

-- CreateIndex
CREATE INDEX "tax_claim_details_field_id_idx" ON "tax_claim_details"("field_id");

-- CreateIndex
CREATE UNIQUE INDEX "tax_claim_details_claim_id_field_id_key" ON "tax_claim_details"("claim_id", "field_id");

-- CreateIndex
CREATE UNIQUE INDEX "tax_declaration_verifications_employee_id_tax_year_from_key" ON "tax_declaration_verifications"("employee_id", "tax_year_from");

-- CreateIndex
CREATE INDEX "tax_proofs_sha256_idx" ON "tax_proofs"("sha256");

-- AddForeignKey
ALTER TABLE "tax_claim_fields" ADD CONSTRAINT "tax_claim_fields_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "tax_claim_heads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_claim_details" ADD CONSTRAINT "tax_claim_details_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "tax_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_claim_details" ADD CONSTRAINT "tax_claim_details_field_id_fkey" FOREIGN KEY ("field_id") REFERENCES "tax_claim_fields"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_declaration_verifications" ADD CONSTRAINT "tax_declaration_verifications_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

