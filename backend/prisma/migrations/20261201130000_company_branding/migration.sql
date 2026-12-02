-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "logo_storage_key" TEXT;

-- AlterTable
ALTER TABLE "letter_templates" ADD COLUMN     "company_id" INTEGER;

-- AddForeignKey
ALTER TABLE "letter_templates" ADD CONSTRAINT "letter_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
