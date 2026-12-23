-- AlterTable
ALTER TABLE "offer_letters" ADD COLUMN     "signature_storage_key" TEXT,
ADD COLUMN     "signed_sha256" CHAR(64),
ADD COLUMN     "signed_storage_key" TEXT;

