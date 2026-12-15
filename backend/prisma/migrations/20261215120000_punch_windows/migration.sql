-- The punch windows (the user, 2026-12-15): the grace in / out are renamed to the late-in / early-out limits - their
-- values kept, so every policy judges as before - and the early-in / late-out limits are added, empty (no limit).
ALTER TABLE "attendance_policy_versions" RENAME COLUMN "grace_in_minutes" TO "late_in_limit_minutes";
ALTER TABLE "attendance_policy_versions" RENAME COLUMN "grace_out_minutes" TO "early_out_limit_minutes";
ALTER TABLE "attendance_policy_versions" ADD COLUMN "early_in_limit_minutes" SMALLINT;
ALTER TABLE "attendance_policy_versions" ADD COLUMN "late_out_limit_minutes" SMALLINT;
