-- The attendance policy's two graces side by side (the user, 2026-12-10): "grace_minutes" is the grace in, renamed so
-- (its values kept), and the grace out is compulsory - 0 = none. Versions saved before the in / out rule had no grace
-- out: they get 0, so the rule judges every day worked out from now on (locked months never change). The user chose it.

-- AlterTable
ALTER TABLE "attendance_policy_versions" RENAME COLUMN "grace_minutes" TO "grace_in_minutes";
UPDATE "attendance_policy_versions" SET "grace_out_minutes" = 0 WHERE "grace_out_minutes" IS NULL;
ALTER TABLE "attendance_policy_versions" ALTER COLUMN "grace_out_minutes" SET NOT NULL;
