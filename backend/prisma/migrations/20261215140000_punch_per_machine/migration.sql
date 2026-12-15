-- One punch per employee code + time + machine (the user, 2026-12-15): two machines at one gate may read one tap at the
-- same second and both reads are kept. NULLS NOT DISTINCT: a punch with no machine (mobile, a file without Device
-- Name) stays one per code + time. Prisma cannot write NULLS NOT DISTINCT, so it is only here.
DROP INDEX "punches_employee_code_punched_at_key";

CREATE UNIQUE INDEX "punches_employee_code_punched_at_device_key" ON "punches"("employee_code", "punched_at", "device") NULLS NOT DISTINCT;
