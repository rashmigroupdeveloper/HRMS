-- Preserve existing hiring decisions in the shared engine; enum values were committed by the preceding migration.
-- DropForeignKey
ALTER TABLE "recruitment_approvals" DROP CONSTRAINT "recruitment_approvals_candidate_id_fkey";

-- DropIndex
DROP INDEX "recruitment_approvals_status_idx";

-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "candidate_id" INTEGER;

-- Preserve every existing hiring signature in the common engine before removing the duplicate state store.
ALTER TABLE "recruitment_approvals" ADD COLUMN "request_id" INTEGER;
ALTER TABLE "approval_requests" DROP CONSTRAINT "approval_requests_one_subject";
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_one_subject" CHECK (num_nonnulls(employee_id, company_id, candidate_id) = 1);
DO $$
DECLARE r RECORD; request_key INTEGER; n INTEGER; signature JSONB; state "approval_step_status"; role_key INTEGER;
BEGIN
 FOR r IN SELECT ra.*, concat_ws(' ', c.first_name,c.middle_name,c.last_name) AS candidate_name FROM recruitment_approvals ra JOIN candidates c ON c.id=ra.candidate_id ORDER BY ra.id LOOP
  INSERT INTO approval_requests(feature,kinds,candidate_id,requested_by_id,status,summary,closed_at,closed_by_id,cancel_reason,created_at,created_by_id,updated_at,updated_by_id)
  VALUES ('HIRING',ARRAY['HIRING']::approval_kind[],r.candidate_id,r.created_by_id,
   (CASE r.status WHEN 'RETURNED' THEN 'SENT_BACK' WHEN 'SUPERSEDED' THEN 'CANCELLED' ELSE r.status END)::approval_status,
   'Hiring review for '||r.candidate_name,
   CASE WHEN r.status IN ('APPROVED','REJECTED','SUPERSEDED') THEN r.updated_at END,
   CASE WHEN r.status IN ('APPROVED','REJECTED','SUPERSEDED') THEN r.updated_by_id END,
   CASE WHEN r.status='SUPERSEDED' THEN 'Superseded by revised hiring terms or routing.' END,
   r.created_at,r.created_by_id,r.updated_at,r.updated_by_id) RETURNING id INTO request_key;
  UPDATE recruitment_approvals SET request_id=request_key WHERE id=r.id;
  FOR n IN 1..4 LOOP
   SELECT d INTO signature FROM jsonb_array_elements(r.decisions) d WHERE d->'stages' ? (ARRAY['Reporting Manager','HOD','HR Head','CEO'])[n] LIMIT 1;
   state := CASE WHEN signature IS NOT NULL THEN (CASE signature->>'action' WHEN 'APPROVE' THEN 'APPROVED' WHEN 'RETURN' THEN 'SENT_BACK' ELSE 'REJECTED' END)::approval_step_status
    WHEN r.status='PENDING' AND n=r.stage+1 THEN 'OPEN'::approval_step_status
    WHEN r.status='PENDING' AND n>r.stage+1 THEN 'WAITING'::approval_step_status ELSE 'CANCELLED'::approval_step_status END;
   role_key := CASE WHEN n=3 THEN r.hr_head_role_id WHEN n=4 THEN r.ceo_role_id END;
   IF NOT EXISTS (SELECT 1 FROM roles WHERE id=role_key) THEN role_key := NULL; END IF;
   INSERT INTO approval_request_steps(request_id,step_no,approver_type,role_id,role_name,approver_id,status,opened_at,opened_by_id,decided_at,decided_by_id,comment,created_at,created_by_id,updated_at,updated_by_id)
   VALUES(request_key,n,(CASE n WHEN 1 THEN 'REPORTING_MANAGER' WHEN 2 THEN 'HOD' ELSE 'ROLE' END)::approver_type,
    role_key,(SELECT name FROM roles WHERE id=role_key),CASE n WHEN 1 THEN r.manager_id WHEN 2 THEN r.hod_id END,state,
    CASE WHEN state IN ('OPEN','APPROVED','REJECTED','SENT_BACK') THEN r.created_at END,
    CASE WHEN state IN ('OPEN','APPROVED','REJECTED','SENT_BACK') THEN r.created_by_id END,
    (signature->>'at')::timestamptz,(signature->>'actorId')::integer,signature->>'reason',r.created_at,r.created_by_id,r.updated_at,r.updated_by_id);
  END LOOP;
 END LOOP;
END $$;
ALTER TABLE "recruitment_approvals" ALTER COLUMN "request_id" SET NOT NULL;
ALTER TABLE "recruitment_approvals" DROP COLUMN "ceo_role_id", DROP COLUMN "decisions", DROP COLUMN "hr_head_role_id", DROP COLUMN "stage", DROP COLUMN "status";

-- CreateIndex
CREATE UNIQUE INDEX "recruitment_approvals_request_id_key" ON "recruitment_approvals"("request_id");

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruitment_approvals" ADD CONSTRAINT "recruitment_approvals_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recruitment_approvals" ADD CONSTRAINT "recruitment_approvals_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "approval_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

