# Company branding — 1 December 2026

Local `hrms-new`, no deployment or commit. User explicitly approved nullable Company.logoStorageKey and LetterTemplate.companyId. Existing work was retained. Migration `20261201130000_company_branding` was applied locally and the Prisma client regenerated; deployment still needs migration application.

## Behaviour

Organization → Companies → Company logo supports PNG/JPEG upload and removal (512 KB), with a stale revision guard and whole-company Organization Edit. Company identity metadata stays shared; no people/salary access is implied. Public service DTOs never include logo storage keys. Logos appear in Organization and company workforce headers; code tiles remain when no logo is set. Earlier assets stay retained for recovery. Company logo/name/address provide the default document header; a custom template header overrides it. Letters still require a footer and stamp/signature; payslips do not.

Letter templates can be shared or assigned to a company when created. Shared changes require group-wide Letter templates Edit; company wording and letterhead edits require that permission over the whole company. Ownership is immutable after creation, preventing concurrent issuance from racing a reassignment. Create another template for a different company. Existing templates remain shared; stored PDFs remain unchanged.

Company template list/detail/preview are scoped. The shared letterhead image catalogue filters template references by active-role visibility. Offer, employee-letter, probation and payslip pickers plus final writers enforce the recipient/run company. Company-specific ready matching templates take suggestion priority over shared templates.

## Focused verification

Artifacts: `/tmp/hrms-branding-20261201/` (synthetic preview company/accounts only; never production identities).

- First focused run: **14 passed / 3 files**, company branding, payroll payslips and workflow batch, using a 90-second test timeout.
- Tests cover outside/partial-company write denials, storage-key omission, invalid file rejection, actual logo bytes/removal, stale revision rejection, company template visibility, shared creation denial to a company-only role, final letter/payslip mismatch rejection and immutable ownership.
- Browser actions at 1440 and 390 widths: actual file control, Save logo, Remove logo, company logo rendering, company template metadata and actual PDF preview. Loaded/loading organisation dashboard and template register/editor captures; no horizontal overflow or JavaScript exceptions in the completed action run.
- The existing localhost dev surface intermittently returned a plain Bad Gateway page. A separate owned Vite process bound to 127.0.0.1:5181 completed the action checks. A repeated fixture creation hit the existing unique template name; the QA script was made idempotent and reran using its recorded template id. These were QA setup issues, not silently counted as product passes.
- Visual review: compact company identity and clear independent template ownership; fixed the dashboard loading header's logo space and payslip-specific loading settings. The editor retains its established paper-at-real-size interaction on phones.

This does not install a global selected-company filter across unrelated pages. Workforce company/department drilldown and exports continue to use their existing active-role scopes; technical Master grants no business-access bypass. Real company logos and HR-approved wording must be supplied through the controls.

## Final checks

Focused reruns, final checks and cleanup results are recorded below. The interrupted full regression is explicitly distinguished.

Company document defaults (user request, 2026-12-01): LOIs, offers, employee letters and salary slips use the target
company's uploaded logo, name and recorded address when no custom template header is selected. A custom header wins;
existing stored PDFs never change. Company address is also an insertable field on letters. Company-owned template
PDF previews use that company's actual identity with synthetic employee values; new previews accept companyId after
whole-company Letter templates View validation. Shared templates resolve identity from the recipient/run at issuance.

The header image control offers **Use company default** to clear an override; other selected parts offer **Remove image**. Assets stay in the catalogue for reuse. These controls use the existing scoped `letterTemplates.setImage` API with nullable imageId.

- Final document/access coverage: 3 branding tests passed, including real LOI and salary-slip PDFs, company logo/address defaults, custom header override, restoring the default via nullable imageId, and outside-company denial. Payroll payslip and workflow files contributed 12 further passing tests.
- The existing candidate race file initially had 6 passes/1 failure because feature-registration setup preloaded employee letters before its factory mocks. Binding the same fault injection to the actual exports restored the intended test; all 7 passed. A synchronous mock preserves Prisma's return type. No business permission or document requirement was weakened. Across these four focused files, all 22 distinct tests passed through the initial run plus affected reruns.
- The broad regression attempt was interrupted when the conversation was steered. It had reported a letter-fixture assertion and two 30-second timeouts; it did not complete and is not an all-green full-suite result. Other verification processes were observed in this shared workspace and left untouched.
- Final browser checks: default company header in the editor at 1440/390, actual custom-header → Use company default button at both widths, API read-back confirming header cleared, no root horizontal overflow and no JavaScript exceptions. Downloaded LOI and payslip PDFs were rendered to PNG and visually inspected; text extraction confirmed the actual company name and address. Only synthetic content was used.
- Cleanup completed: synthetic company, 3 employees/accounts/sessions, 2 templates, the preview role and owned logo/header assets removed with ownership guards. Audit rows retained and the session-token file deleted.

- Final root typecheck and build passed. Frontend lint passed with the existing HodDialogs Fast Refresh warning; build retained the existing bundle-size advisory. API tracker passed for 422 APIs, data-access checker passed (183 repository reads / 53 watched tables), and `git diff --check` passed. No deployment or commit was performed.
- Documentation updated in the same change: CLAUDE.md, README.md, BACKLOG.md, API_TRACKER.md and this report; workflow-batch evidence is recorded separately in 2026-12-01-workflow-batch.md.
