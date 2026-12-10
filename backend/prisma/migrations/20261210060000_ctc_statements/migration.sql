-- AlterEnum
ALTER TYPE "letter_kind" ADD VALUE 'CTC_STATEMENT';

-- AlterTable
ALTER TABLE "employee_letters" ADD COLUMN     "ctc_statement_batch_id" INTEGER;

-- CreateTable
CREATE TABLE "ctc_statement_batches" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "tax_year_from" DATE NOT NULL,
    "letter_template_id" INTEGER NOT NULL,
    "letter_date" DATE NOT NULL,
    "finished_at" TIMESTAMPTZ(3),
    "finished_by_id" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by_id" INTEGER NOT NULL,

    CONSTRAINT "ctc_statement_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ctc_statement_batches_company_id_tax_year_from_idx" ON "ctc_statement_batches"("company_id", "tax_year_from");

-- CreateIndex
CREATE UNIQUE INDEX "employee_letters_ctc_statement_batch_id_employee_id_key" ON "employee_letters"("ctc_statement_batch_id", "employee_id");

-- AddForeignKey
ALTER TABLE "employee_letters" ADD CONSTRAINT "employee_letters_ctc_statement_batch_id_fkey" FOREIGN KEY ("ctc_statement_batch_id") REFERENCES "ctc_statement_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ctc_statement_batches" ADD CONSTRAINT "ctc_statement_batches_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ctc_statement_batches" ADD CONSTRAINT "ctc_statement_batches_letter_template_id_fkey" FOREIGN KEY ("letter_template_id") REFERENCES "letter_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- B3 (approved by the user 2026-12-10): at most one unfinished CTC statement batch per company and tax year
CREATE UNIQUE INDEX "ctc_statement_batches_one_open" ON "ctc_statement_batches"("company_id", "tax_year_from") WHERE "finished_at" IS NULL;
