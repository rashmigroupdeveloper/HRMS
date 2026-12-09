# Payroll Change history access · 9 December 2026

The integration test writes synthetic opening balances, payroll inputs, loans, recoveries, payment amounts and a
loan approval summary through audited Prisma writes. It then calls the real Change history list and Excel RPCs
over HTTP using synthetic active-role contexts. It checks full-company access, Change history alone, Payroll
without Salary, plant-only access, and access to a different company. It also verifies the employee-profile
history path for opening tax data. The audit records stay intact and restricted values are masked in the response.

The focused HTTP test passed. The clean full run passed 641 tests, with five tests skipped by the existing
mail-delivery suite initialization failure. Typecheck, build, API tracker, lint and data access checks passed.
