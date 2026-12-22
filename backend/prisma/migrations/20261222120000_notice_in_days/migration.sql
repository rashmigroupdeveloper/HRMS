-- Notice periods in months or days (the user, 2026-12-22): "1M" one month, "30D" 30 days. The columns held months; each
-- value is kept and marked as months ("1" -> "1M"). On the server `db push` casts them without the mark ("1"), which
-- reads as months too.
-- AlterTable
ALTER TABLE "candidates" ALTER COLUMN "notice_months_confirmed" SET DATA TYPE VARCHAR(4) USING ("notice_months_confirmed"::text || 'M'),
ALTER COLUMN "notice_months_probation" SET DATA TYPE VARCHAR(4) USING ("notice_months_probation"::text || 'M'),
ALTER COLUMN "notice_months_training" SET DATA TYPE VARCHAR(4) USING ("notice_months_training"::text || 'M');

-- AlterTable
ALTER TABLE "employees" ALTER COLUMN "notice_months_confirmed" SET DATA TYPE VARCHAR(4) USING ("notice_months_confirmed"::text || 'M'),
ALTER COLUMN "notice_months_probation" SET DATA TYPE VARCHAR(4) USING ("notice_months_probation"::text || 'M'),
ALTER COLUMN "notice_months_training" SET DATA TYPE VARCHAR(4) USING ("notice_months_training"::text || 'M');

-- AlterTable
-- VARCHAR(11): as wide as any integer, so the server's db push converts it without a data-loss refusal
ALTER TABLE "separation_cases" ALTER COLUMN "notice_months" SET DATA TYPE VARCHAR(11) USING ("notice_months"::text || 'M');
