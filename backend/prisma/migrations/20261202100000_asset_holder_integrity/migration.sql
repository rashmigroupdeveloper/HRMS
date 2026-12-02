ALTER TABLE "asset_assignments" DROP CONSTRAINT "asset_assignment_holder";
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignment_holder" CHECK ((employee_id IS NOT NULL AND third_party_name IS NULL AND third_party_org IS NULL) OR (employee_id IS NULL AND third_party_name IS NOT NULL AND length(trim(third_party_name)) > 0));
