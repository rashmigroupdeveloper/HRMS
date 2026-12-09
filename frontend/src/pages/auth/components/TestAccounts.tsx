import { FlaskConical } from 'lucide-react'
import { SearchableSelect } from '@/components/SearchableSelect'
import { Label } from '@/components/ui/label'

// Development only: one-click sign-in with the test accounts, so testers do not type codes and passwords each time.
// Everything comes from frontend/.env.development.local (never committed), written by
// `npm run set:test-passwords -w backend` on a development database:
// - VITE_TEST_ACCOUNTS  the one-click buttons (the Super Admin), as "CODE:password:label" separated by commas;
// - VITE_TEST_PASSWORD + VITE_TEST_EMPLOYEES  a searchable picker of every test login ("CODE:label" separated by
//   commas), all signing in with the one shared password.
// Nothing shows in a production build (Vite reads that file only in development) or when the variables are not set.

type TestAccount = { employeeCode: string; password: string; label: string }

const split = (variable: unknown) =>
  String(variable ?? '')
    .split(',')
    .map((entry) => entry.trim().split(':'))
    .filter(([code]) => code)

const ACCOUNTS: TestAccount[] = import.meta.env.DEV
  ? split(import.meta.env.VITE_TEST_ACCOUNTS)
      .filter(([, password]) => password)
      .map(([code, password, ...label]) => ({ employeeCode: code.trim().toUpperCase(), password, label: label.join(':').trim() }))
  : []

const SHARED_PASSWORD: string = import.meta.env.DEV ? String(import.meta.env.VITE_TEST_PASSWORD ?? '').trim() : ''
const EMPLOYEES = SHARED_PASSWORD
  ? split(import.meta.env.VITE_TEST_EMPLOYEES).map(([code, ...label]) => ({ value: code.trim().toUpperCase(), label: `${code.trim().toUpperCase()} · ${label.join(':').trim()}` }))
  : []

export function TestAccounts({ onPick, disabled }: { onPick: (account: TestAccount) => void; disabled: boolean }) {
  if (ACCOUNTS.length === 0 && EMPLOYEES.length === 0) return null
  return (
    <section className="mt-8 rounded-2xl border border-dashed border-border p-4">
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <FlaskConical className="size-3.5" aria-hidden /> Test accounts - development only, click to sign in
      </p>
      {ACCOUNTS.length > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {ACCOUNTS.map((account) => (
            <button
              key={account.employeeCode}
              type="button"
              disabled={disabled}
              onClick={() => onPick(account)}
              className="rounded-xl bg-surface-2/70 px-3 py-2 text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
            >
              <span className="block font-mono text-sm font-medium">{account.employeeCode}</span>
              {account.label && <span className="block text-xs text-muted-foreground">{account.label}</span>}
            </button>
          ))}
        </div>
      )}
      {EMPLOYEES.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <Label htmlFor="testEmployee" className="text-xs text-muted-foreground">
            Or sign in as any of {EMPLOYEES.length} employees
          </Label>
          <SearchableSelect
            id="testEmployee"
            value=""
            options={EMPLOYEES}
            placeholder="Search by code, name or role…"
            disabled={disabled}
            className="h-10 w-full rounded-xl"
            onChange={(code) => {
              const employee = EMPLOYEES.find((e) => e.value === code)
              if (employee) onPick({ employeeCode: employee.value, password: SHARED_PASSWORD, label: employee.label })
            }}
          />
        </div>
      )}
    </section>
  )
}
