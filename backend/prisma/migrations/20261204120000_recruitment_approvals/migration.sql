CREATE TABLE "recruitment_approvals" (
  "id" SERIAL PRIMARY KEY,
  "candidate_id" INTEGER NOT NULL REFERENCES "candidates"("id") ON DELETE RESTRICT,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "terms_hash" TEXT NOT NULL,
  "manager_id" INTEGER NOT NULL,
  "hod_id" INTEGER NOT NULL,
  "hr_head_role_id" INTEGER NOT NULL,
  "ceo_role_id" INTEGER NOT NULL,
  "status" TEXT NOT NULL CHECK ("status" IN ('PENDING','APPROVED','RETURNED','REJECTED','SUPERSEDED')),
  "stage" INTEGER NOT NULL DEFAULT 0 CHECK ("stage" BETWEEN 0 AND 4),
  "decisions" JSONB NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by_id" INTEGER NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  "updated_by_id" INTEGER NOT NULL,
  UNIQUE ("candidate_id","revision")
);
CREATE INDEX "recruitment_approvals_status_idx" ON "recruitment_approvals" ("status");
CREATE UNIQUE INDEX "recruitment_approvals_one_pending" ON "recruitment_approvals" ("candidate_id") WHERE "status" = 'PENDING';
