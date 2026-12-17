-- "Payroll month lock" (the user, 2026-12-17): the attendance month lock moves from Attendance setup into Payroll, with
-- an area of its own - someone may lock (and open again) without preparing the payroll
-- AlterEnum
ALTER TYPE "access_area" ADD VALUE 'PAYROLL_MONTH_LOCK';
