# Approved positions linked to onboarding — 2026-12-08

Implemented a dedicated approved-position register linked from Onboarding, using HRMS masters only. No external data workbooks were imported. Designations and grade remain separate; annual fixed CTC bounds are explicit.

Two read-only reviewers checked backend boundaries and the form. Fixed reservation reassignment, work-location enforcement, routine-edit blocking, audit visibility, manager eligibility at joining, selected-manager retention, draft navigation, empty designation guidance, retired designation names and skeleton alignment.

Validation: 20 focused tests passed across approved positions, recruitment approval and candidate data access. These cover encrypted frozen replacement comparisons, review assignments, returns/resubmission, missing old salary, legal/working placement distinction, immutable used terms, scoped access and concurrent last-opening reservations. API tracker passed (528 APIs); data-access check passed (236 functions, 61 watched tables). Frontend lint passed with an existing HodDialogs fast-refresh warning. Final typecheck and production build subsequently completed successfully (exit 0). Build reports existing bundle-size warnings. A fresh full-suite run is recorded separately; browser control became unavailable in the follow-up turn, so authenticated browser completion remains blocked.

A full-suite attempt was interrupted after attendance, approval send-back/delegation and HOD tests reported failures/timeouts under heavy host load. Their cause is not confirmed; repository-wide validation remains incomplete.

Desktop form reviewed at actual CSS width 1440; narrow capture was actual CSS448 because of browser viewport scaling, so exact390 remains unverified. Populated comparison rendering and full authenticated joining remain unverified in browser; backend focused cases passed. No production deployment or business approval was performed. Inter remains intentionally retained per the supplied Crextio reference, with the existing narrow warning exception.

Updated rule/setup docs: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md and RECRUITMENT_APPROVAL_SETUP.md.
