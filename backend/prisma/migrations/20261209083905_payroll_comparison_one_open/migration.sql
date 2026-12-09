-- A pay run has at most ONE register comparison that is not signed off (the cut-over, 2026-12-09 - the user: "whichever
-- is best for proper records"): a signed-off comparison stays as the record beside the fresh one after it, so the run id
-- alone is not unique. Prisma cannot write a partial unique index, so it lives here (see PayrollComparison in
-- prisma/schema/payroll.prisma).
CREATE UNIQUE INDEX "payroll_comparisons_one_open" ON "payroll_comparisons" ("payroll_run_id") WHERE "signed_off_at" IS NULL;
