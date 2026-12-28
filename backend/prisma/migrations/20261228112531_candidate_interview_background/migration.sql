-- AlterTable
ALTER TABLE "candidates" ADD COLUMN     "date_of_birth" DATE,
ADD COLUMN     "existing_annual_ctc" INTEGER,
ADD COLUMN     "final_interviewer" TEXT,
ADD COLUMN     "last_company" TEXT,
ADD COLUMN     "recruiter_name" TEXT,
ADD COLUMN     "total_experience_years" DECIMAL(3,1);
