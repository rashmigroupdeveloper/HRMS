-- The starting approval chains for loans (the user, 2026-12-03), shared by every company: a loan or advance asked for, and
-- the write-off of what is still owed, both go to the borrower's reporting manager, then the HOD of their department. No
-- time limit (money is never approved by a clock). Changed on the Approval rules page like any chain; a chain HR already
-- made is left as it is.
INSERT INTO "approval_chains" ("kind", "company_id", "is_active", "created_by_id", "updated_at", "updated_by_id")
SELECT k.kind::"approval_kind", NULL, true, 0, now(), 0
FROM (VALUES ('LOAN'), ('LOAN_WRITE_OFF')) AS k(kind)
WHERE NOT EXISTS (SELECT 1 FROM "approval_chains" c WHERE c."kind" = k.kind::"approval_kind" AND c."company_id" IS NULL);

INSERT INTO "approval_chain_steps" ("chain_id", "step_no", "approver_type", "created_by_id", "updated_at", "updated_by_id")
SELECT c."id", s.step_no, s.approver_type::"approver_type", 0, now(), 0
FROM "approval_chains" c
CROSS JOIN (VALUES (1, 'REPORTING_MANAGER'), (2, 'HOD')) AS s(step_no, approver_type)
WHERE c."kind" IN ('LOAN', 'LOAN_WRITE_OFF') AND c."company_id" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "approval_chain_steps" x WHERE x."chain_id" = c."id");
