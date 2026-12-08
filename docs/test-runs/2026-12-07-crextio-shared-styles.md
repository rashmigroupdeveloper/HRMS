# Shared Crextio styles, payroll and role home — 2026-12-07

## Scope

Implemented the user's requested order: shared styles, payroll, role home, then adoption across the remaining
existing page panels and their loading placeholders. The comparison reference was the supplied
`Crextio-HR-Dashboard-DESIGN.md`. Its material, palette and typography guide the result; compact operational
layouts and the repository's 12px text floor take precedence over its 48px display/10px body suggestions.

No backend, schema, access rules, payroll calculations or permissions were changed. No dependencies were added.

## Changes

- Inter is the shared application font. Canonical cream/charcoal/gold tokens now also supply the existing
  attendance Crextio aliases. Classification chart tokens use gold and neutrals; semantic status colours remain.
- Shared `surface-card` and `page-title` utilities replace repeated page-local panel and heading recipes.
  Panels use 24px corners, a translucent fill, 20px blur and a warm shadow. Popovers remain opaque.
- The app frame uses the available width with 16/24/32px gutters. Shared small buttons have 36px phone targets;
  10/11px metadata utilities in feature pages, the shell and skeletons were raised to 12px.
- Payroll uses compact paired summaries, captured pay dates instead of a duplicate period ruler, shorter register
  rows and a Payroll tools menu. Report/settings/settlement actions remain available; New payroll run stays visible.
  Run-detail counts, amounts and preparation steps were compacted together with their skeletons.
- Role home puts operational tiles before the organisation board. Its cycle is shorter and tiles grow with content.
  Home organisation summaries show three classifications on desktop, one on phone; expansion reveals the rest.
- Empty self-service holiday states become a calm link instead of a full tile, using the same current/next-year
  holiday queries through `useHomeHolidays`. Error/loading states retain their tile. Attention hints wrap rather
  than truncating, with corresponding skeleton row heights.
- Assets, loans, employee/profile, leave, approvals, onboarding, organisation, payroll companion pages and other
  existing panels adopt the shared classes. Master Control's independent CSS recipe now uses the shared material
  and heading scale. This is a shared styling rollout, not a claim that every business workflow was retested.

## Browser review

Used the connected in-app browser with explicit 1440×900 and 390×844 overrides; temporary overrides were reset.
Screenshots were inspected in the tool session. No durable screenshot files were returned by that interface.

- Before screenshots: self-service home, role home and payroll at desktop and phone widths.
- After screenshots: self-service home, role home, payroll overview, payroll detail, assets, employees, loans,
  team attendance, onboarding and approvals; companion payroll/error states were inspected as noted below.
- Compared payroll overview, payroll detail summary and role-cycle loading components using a temporary Vite
  preview outside repository source. Real titles/labels and the panel ordering remain in the skeletons. This preview
  rendered the actual skeleton components; it did not intercept or simulate the production API. The preview was
  stopped and its temporary script removed.
- Payroll overview: register heading at roughly y=607 on phone, versus below y=800 in the baseline. Desktop run
  detail tabs moved to roughly y=688. These are observed layout positions with the demo fixtures, not guarantees
  for every possible warning/content combination.
- Checked settled phone document width at 390px for the main pages above; no horizontal page overflow observed.
  An immediate resize capture of onboarding briefly showed an expanded layout; a settled DOM measurement and
  screenshot confirmed client/scroll widths of 390px, with no overflowing main-content element.
- Payroll tools opened with all authorized links, closed with Escape, and preserved the visible New payroll run
  action. Classification expansion/collapse worked; all role-page shortcuts remained reachable. Workspace switching
  and the self-service no-holiday-list notice were verified.
- Did not submit payroll, pay anyone, change HR records or alter credentials during this visual review.

## Environment/data limits

- The app database lacks `salary_components.tax_role`. `prisma migrate status` reports exactly one pending migration:
  `20261204005357_payroll_stage7_tax_year`. Statutory setup and canteen setup therefore display server errors;
  the canteen register itself loads. This pre-existing schema/data alignment issue limits complete loaded-page
  verification. The migration was not applied as part of the styling change.
- Salary payments correctly refuses the current historical runs with unverified line classifications. Its error
  state was checked on desktop and phone; payment records were not reconciled or rewritten.
- Master Control and token-specific candidate/form states were updated through their shared styles/source;
  no new technical identity or candidate credentials were created to open restricted states.

## Checks

- Typecheck, production build, frontend lint, API tracker and data-access checks passed. Lint retains one existing
  Fast Refresh warning in `HodDialogs.tsx`; build retains the existing large-chunk warning.
- Initial full suite: 599 passed, 2 timed out (org-chart and joining-task data-access tests), 111 files total.
  Both affected files then passed in isolation: 10/10 tests.
- Final full-suite rerun: **601/601 tests passed, 111/111 files passed** (354.35 seconds).
- The user confirmed visual verification on 2026-12-08. Final review restored an opaque `--card` for drawers and
  sticky cells, with a dedicated translucent `--panel` for glass panels. The empty role-home away tile now uses
  the calm line through the same scoped reader; a user-selected scope retains its selector even when empty.

Rule/setup docs updated in the same change: `CLAUDE.md`, `README.md`, `BACKLOG.md`.
