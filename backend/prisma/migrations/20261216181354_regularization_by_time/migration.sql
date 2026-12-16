-- AlterTable
ALTER TABLE "regularization_requests" ADD COLUMN     "from_at" TIMESTAMPTZ(3),
ADD COLUMN     "to_at" TIMESTAMPTZ(3),
ALTER COLUMN "portion" DROP NOT NULL;
