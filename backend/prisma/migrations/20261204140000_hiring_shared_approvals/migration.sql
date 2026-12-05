-- Candidate hiring approval kinds. Commit these before using the values in the history conversion.
ALTER TYPE "approval_feature" ADD VALUE IF NOT EXISTS 'HIRING';
ALTER TYPE "approval_kind" ADD VALUE IF NOT EXISTS 'HIRING';
