-- Locking was part of "Attendance setup" (Edit for all companies) until 2026-12-17. So that nobody loses it on the day of
-- the move, every role with Attendance setup at Edit gets "Payroll month lock" at Edit (the user, 2026-12-17); roles are
-- then trimmed on the Roles & access page. Data access rows are on the role given to the employee, so they apply as
-- before. Done by System (0). (A separate migration: a new enum value is usable only once committed.)
-- The server is built with `db push`, so .github/workflows/deploy.yml runs this same copy once, on the deploy that adds
-- the area.
INSERT INTO "role_permissions" ("role_id", "area", "level", "created_at", "created_by_id", "updated_at", "updated_by_id")
SELECT rp."role_id", 'PAYROLL_MONTH_LOCK'::"access_area", 'WRITE'::"access_level", now(), 0, now(), 0
FROM "role_permissions" rp
WHERE rp."area" = 'ATTENDANCE_SETUP'
  AND rp."level" = 'WRITE'
  AND NOT EXISTS (SELECT 1 FROM "role_permissions" x WHERE x."role_id" = rp."role_id" AND x."area" = 'PAYROLL_MONTH_LOCK');
