-- AlterEnum
ALTER TYPE "punch_source" ADD VALUE 'MOBILE';

-- AlterTable
ALTER TABLE "punches" ADD COLUMN     "accuracy_meters" DOUBLE PRECISION,
ADD COLUMN     "distance_meters" DOUBLE PRECISION,
ADD COLUMN     "work_location_id" INTEGER;

-- AlterTable
ALTER TABLE "work_locations" ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "radius_meters" INTEGER;

-- AddForeignKey
ALTER TABLE "punches" ADD CONSTRAINT "punches_work_location_id_fkey" FOREIGN KEY ("work_location_id") REFERENCES "work_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
