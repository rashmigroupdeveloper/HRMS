# Onboarding review · 13 December 2026

Reviewed candidate 38 in Safari through the page's accessibility tree. The draft had no usable hiring rule. No record, approval, rule or file was submitted or changed. The remaining checks used synthetic candidates in Chromium with intercepted API responses.

- Checked the list, draft with and without an approval route, joining form, documents, medical and background checks. Checked desktop at 1440 pixels, mobile draft at 390 and later stages at 360. No page-level horizontal overflow at the tested widths.
- Checked approved vacancies with no records and opened New candidate at 360 pixels. Corrected the premature saved message.
- Searched for a candidate, opened the result, jumped to Pay and returned to the same search. An initial failure exposed lost navigation state on fragment changes. The in-page links now move focus without replacing the route.
- Verified Hiring / LOI opens from the missing-rule prompt. Opened and cancelled the approver chooser. Opened and dismissed the no-show dialog without submitting.
- Verified that missing consent disables Start check for an accepted candidate and Open Documents takes the user to the upload panel.
- Checked type validation, lint, production build, API tracker and data access. Lint reported a pre-existing Fast Refresh warning in HodDialogs.tsx.
- Excluded live approval configuration, writes, uploads, sending letters and employee creation.
