-- Two access areas for the Salaries page (the user, 2026-12-19): "Salaries" (everyone's current salary, by data access)
-- and "Salary setup" (salary components and structures, moved from Organization). No role gets them here - they are
-- given on Roles & access.
ALTER TYPE "access_area" ADD VALUE 'SALARIES';
ALTER TYPE "access_area" ADD VALUE 'SALARY_SETUP';
