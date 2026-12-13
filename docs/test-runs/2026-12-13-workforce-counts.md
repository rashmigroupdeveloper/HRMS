# Workforce and payroll counts · 13 December 2026

Reviewed Home, Employees, Workforce, Payroll and Plant headcount & salary in Chromium at 1440 and 390 px. Intercepted RPC calls with local aggregate fixtures and synthetic responses. Compared loading and loaded screenshots before and after the changes. No database operations.

- Employees showed 10 active plus 2 on notice as 12 working now before filters. Selected Working now and On notice and checked the status parameters. The simulated directory had empty results. Record-level matching was outside this check.
- Home and Workforce showed notice as part of the total. The active percentage previously rounded to 100% with one person on notice. It now reads >99.9% for that fixture. Switched to Legal and checked the URL.
- A regular payroll run with 10 people, a settlement with one and a bonus with three appeared together. The summary showed one regular run and 10 people.
- The plant report showed nine people with salary and three without. Switching to monthly payroll showed nine calculated and three held. Early test fixtures omitted available months and paid days. The complete fixture passed.
- The phone plant loading state now uses cards. Document widths matched both viewports throughout the final run.

No live access, calculation, workbook or payment tests were performed.
