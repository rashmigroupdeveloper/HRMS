-- CreateEnum
CREATE TYPE "punch_direction" AS ENUM ('IN', 'OUT', 'UNKNOWN');

-- AlterTable
ALTER TABLE "punches" ADD COLUMN     "direction" "punch_direction";
