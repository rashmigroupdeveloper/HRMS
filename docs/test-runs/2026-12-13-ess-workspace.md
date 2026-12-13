# Employee self-service screens · 13 December 2026

Headless Chromium used intercepted API responses with synthetic employees, attendance, leave and pay records. No database-backed tests, submissions, PDF downloads or uploads were performed.

- Checked My attendance, My profile, Holidays, Payslips, People, Approvals, My leave and Pay & career overview at 320, 390, 1024 and 1440 CSS pixels. Document width matched viewport width in all 32 checks.
- Verified that the active daily hours column was in view at 390 px and that selecting another day changed the pressed column. Inspected the corresponding calendar selection and detail panel.
- Filtered holidays to upcoming dates and checked that a past entry disappeared.
- Switched from 2026 to 2025 payslips, checked that the later year disappeared, selected a month, checked for one Open action and restored all payslips.
- Selected another colleague and confirmed that the detail header changed. Clipboard access was not exercised.
- With reduced motion enabled, checked that leave rings had no entrance animation.

The production build, typecheck, frontend lint, API tracker, data access check and whitespace check passed. Existing warnings remain for fast refresh in HodDialogs and large production chunks. These checks do not cover live data, permissions by role, Safari on these internal pages or end-to-end submissions.

## Pay, People and navigation follow-up

Ran Chromium against intercepted responses at 320, 390, 1024 and 1440 px. Pay overview, directory, a focused seven-person reporting chart and Holidays fit the document width. Checked that the hidden Overview DOM omitted currency amounts, that Show pay exposed the test CTC, monthly component and planned salary, and that Hide pay removed them. Switched colleagues, returned a focused branch to the group, located the current employee and moved to the manager. Checked the Leave navigation highlight on Holidays.

Income Tax used synthetic calculation, zero and missing-sheet cases at those four widths. Checked the selected month's recorded TDS and the different headings for zero and missing values. No tax choices, proofs, declarations or changes were submitted. The tests concern display and navigation, not tax accuracy.
