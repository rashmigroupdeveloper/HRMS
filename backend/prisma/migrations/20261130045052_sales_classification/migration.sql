-- CreateEnum
CREATE TYPE "SalesClassification" AS ENUM ('SALES', 'NON_SALES');

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "sales_classification" "SalesClassification";

-- AlterTable
ALTER TABLE "payroll_run_employees" ADD COLUMN     "sales_classification" "SalesClassification";
