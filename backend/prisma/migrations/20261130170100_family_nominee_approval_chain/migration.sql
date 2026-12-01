-- Default shared approval chain for employee family & nominee change requests: HR with Personal details: Edit covering
-- the employee, reminded every 72 hours. Configurable on Approval rules like any shared or company-specific chain.
INSERT INTO "approval_chains" ("kind", "company_id", "is_active", "created_by_id", "updated_at", "updated_by_id")
SELECT 'FAMILY_NOMINEE_CHANGE', NULL, true, 0, now(), 0
WHERE NOT EXISTS (SELECT 1 FROM "approval_chains" WHERE "kind" = 'FAMILY_NOMINEE_CHANGE' AND "company_id" IS NULL);

INSERT INTO "approval_chain_steps" ("chain_id", "step_no", "approver_type", "access_area", "sla_hours", "on_breach", "created_by_id", "updated_at", "updated_by_id")
SELECT c."id", 1, 'ACCESS'::"approver_type", 'EMPLOYEE_PERSONAL_DETAILS'::"access_area", 72, 'WAIT'::"approval_breach_action", 0, now(), 0
FROM "approval_chains" c
WHERE c."kind" = 'FAMILY_NOMINEE_CHANGE'
  AND c."company_id" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "approval_chain_steps" x WHERE x."chain_id" = c."id");
