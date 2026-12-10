-- The in / out rule of the attendance policy (the user, 2026-12-10).
-- "Grace out": the minutes before a session's end one may leave. Left empty on every version there is: a version without
-- it keeps judging its days by the hours alone, so no day before the change is moved to the new rule. HR sets it (with
-- the date it applies from) on Attendance setup > Policies.
-- "In later than" / "Out earlier than" (very_late_minutes / very_early_minutes) are removed: the grace in and the grace
-- out do that job now. Their values are lost.

-- AlterTable
ALTER TABLE "attendance_policy_versions" DROP COLUMN "very_early_minutes",
DROP COLUMN "very_late_minutes",
ADD COLUMN     "grace_out_minutes" SMALLINT;
