import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import { SegmentedControl } from '@/components/SegmentedControl'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { FILTER_LABELS } from '../labels'

export type Scope = 'ROLE' | 'DEPARTMENT'
export type Basis = 'MIS' | 'LEGAL'
export type ShowBy = 'AUTO' | 'DEPARTMENTS'
export type SalesFilter = 'SALES' | 'NON_SALES' | 'NONE' | undefined

const ALL = 'ALL'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="px-1 text-xs font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  )
}

// What each setting means, in the words of the person reading the numbers.
const EXPLAIN = {
  DEPARTMENT: 'Your current HOD appointments (OUMIS); you are excluded.',
  MIS: 'MIS / OUMIS working placement (cost centre & OUMIS department).',
  LEGAL: 'Grouped by current legal employer. Payroll counts follow saved runs.',
} as const

// The Workforce page's filters in one card: whose people, on which basis, how to group, which sales classification.
// Each is a segmented switch - one tap, the choice always visible (the old page hid two of them in drop-downs).
export function WorkforceFilters({ heads, scope, basis, show, sales, onChange }: {
  heads: boolean
  scope: Scope
  basis: Basis
  show: ShowBy
  sales: SalesFilter
  onChange: (key: 'scope' | 'basis' | 'view' | 'sales', value: string | null) => void
}) {
  return (
    <section aria-label="Dashboard coverage" className="surface-card space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        {heads && (
          <Field label={FILTER_LABELS.whose}>
            <SegmentedControl label="Whose departments" value={scope} onChange={(value) => onChange('scope', value)} options={[{ value: 'ROLE', label: 'Active role' }, { value: 'DEPARTMENT', label: 'Departments I head' }]} />
          </Field>
        )}
        {scope === 'ROLE' && (
          <Field label={FILTER_LABELS.basis}>
            <SegmentedControl label="Reporting basis" value={basis} onChange={(value) => onChange('basis', value)} options={[{ value: 'MIS', label: 'MIS / OUMIS' }, { value: 'LEGAL', label: 'Legal' }]} />
          </Field>
        )}
        {scope === 'ROLE' && (
          <Field label={FILTER_LABELS.show}>
            <SegmentedControl label="Dashboard level" value={show} onChange={(value) => onChange('view', value)} options={[{ value: 'AUTO', label: 'Companies' }, { value: 'DEPARTMENTS', label: 'All departments' }]} />
          </Field>
        )}
        <Field label={FILTER_LABELS.sales}>
          <SegmentedControl
            label="Sales classification"
            value={sales ?? ALL}
            onChange={(value) => onChange('sales', value === ALL ? null : value)}
            options={[{ value: ALL, label: 'All employees' }, ...Object.entries(SALES_CLASSIFICATION).map(([value, label]) => ({ value, label }))]}
          />
        </Field>
      </div>
      <p className="flex items-start gap-1.5 px-1 text-xs text-muted-foreground"><Info aria-hidden className="mt-px size-3.5 shrink-0" />{scope === 'DEPARTMENT' ? EXPLAIN.DEPARTMENT : EXPLAIN[basis]}</p>
    </section>
  )
}
