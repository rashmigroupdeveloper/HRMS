-- The time asked (from_at / to_at) becomes compulsory (the user, 2026-12-16).
-- The requests by halves asked before then have none: they get the period they cover - the start of their first day to
-- the end of their last, on the employee's work-location clock (India's where no location is set). They keep their
-- portion and are still judged by it; these two values are never used to judge their days.
UPDATE "regularization_requests" r
SET "from_at" = (r."from_date"::timestamp AT TIME ZONE COALESCE(w."timezone", 'Asia/Kolkata')),
    "to_at" = ((r."to_date" + 1)::timestamp AT TIME ZONE COALESCE(w."timezone", 'Asia/Kolkata'))
FROM "employees" e
LEFT JOIN "work_locations" w ON w."id" = e."work_location_id"
WHERE e."id" = r."employee_id" AND (r."from_at" IS NULL OR r."to_at" IS NULL);

-- AlterTable
ALTER TABLE "regularization_requests" ALTER COLUMN "from_at" SET NOT NULL,
ALTER COLUMN "to_at" SET NOT NULL;
