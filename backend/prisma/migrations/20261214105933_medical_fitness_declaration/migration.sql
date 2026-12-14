-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "medical_declaration" "medical_result",
ADD COLUMN     "medical_declaration_note" TEXT,
ADD COLUMN     "medical_declared_at" TIMESTAMPTZ(3),
ADD COLUMN     "medical_declared_by_id" INTEGER;

-- AlterTable
ALTER TABLE "employee_onboardings" ADD COLUMN     "medical_declaration" "medical_result",
ADD COLUMN     "medical_declaration_note" TEXT,
ADD COLUMN     "medical_declared_at" TIMESTAMPTZ(3),
ADD COLUMN     "medical_declared_by_id" INTEGER;
