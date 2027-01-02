-- A structure line's limit (ESIC: 21,000) is tested against the Gross or the Basic, as HR chooses. Lines there keep the gross.
CREATE TYPE "salary_limit_base" AS ENUM ('GROSS', 'BASIC');

ALTER TABLE "salary_structure_lines" ADD COLUMN "limit_base" "salary_limit_base" NOT NULL DEFAULT 'GROSS';
