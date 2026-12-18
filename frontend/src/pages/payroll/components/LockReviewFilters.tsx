import { useQuery } from '@tanstack/react-query'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { EMPLOYMENT_TYPE, SALES_CLASSIFICATION, WORKFORCE } from '@/lib/choices'
import { orpc } from '@/lib/orpc'
import { costCentreLabel } from '@/lib/utils'

// The lock review's extra filters (the user, 2026-12-18: "the filters in one line, the extra ones behind the filter icon -
// cost centre, OU, OUMIS, department MIS..."): the directory's working placement (OUMIS company / plant / department - the
// OUMIS post, else the cost centre's, else the legal placement, as Employees filters them), the cost centre, the work
// location, designation, grade, employment type, workforce and sales classification. '' = anyone. The choices are the
// shared master lists every logged-in person may read; they load when the panel first opens.
export type MoreFilters = Record<'costCenter' | 'misCompany' | 'misPlant' | 'misDepartment' | 'workLocation' | 'designation' | 'grade' | 'employmentType' | 'workforce' | 'sales', string>

const FIELD = 'w-full [&_select]:h-9 lg:[&_select]:h-8 [&_select]:w-full [&_select]:rounded-full [&_select]:border-transparent [&_select]:bg-card [&_select]:text-xs [&_select]:shadow-xs'

export function LockReviewFilters({ value, onChange }: { value: MoreFilters; onChange: (next: MoreFilters) => void }) {
  const costCenters = useQuery(orpc.organization.costCenters.list.queryOptions({ input: {} }))
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const plants = useQuery(orpc.organization.plants.list.queryOptions({ input: {} }))
  const departments = useQuery(orpc.organization.departments.list.queryOptions({ input: {} }))
  const locations = useQuery(orpc.organization.workLocations.list.queryOptions())
  const designations = useQuery(orpc.organization.designations.list.queryOptions())
  const grades = useQuery(orpc.organization.grades.list.queryOptions())
  const set = (key: keyof MoreFilters) => (next: string) => {
    const changed = { ...value, [key]: next }
    // an OUMIS plant of another company goes when the OUMIS company changes
    if (key === 'misCompany' && next && value.misPlant && String(plants.data?.find((p) => String(p.id) === value.misPlant)?.company.id) !== next) changed.misPlant = ''
    onChange(changed)
  }
  const misPlants = (plants.data ?? []).filter((p) => !value.misCompany || String(p.company.id) === value.misCompany)
  const field = (key: keyof MoreFilters, label: string, any: string, options: { value: string; label: string }[] | undefined) => (
    <label className="min-w-0 space-y-0.5">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <NativeSelect className={FIELD} value={value[key]} onChange={(e) => set(key)(e.target.value)}>
        <NativeSelectOption value="">{options ? any : 'Loading…'}</NativeSelectOption>
        {options?.map((o) => (
          <NativeSelectOption key={o.value} value={o.value}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
  const entries = (labels: Record<string, string>) => Object.entries(labels).map(([v, label]) => ({ value: v, label }))
  return (
    <div id="lock-review-more" className="grid gap-x-3 gap-y-2 rounded-2xl bg-surface-2/60 p-2.5 sm:grid-cols-2 lg:grid-cols-5">
      {field('costCenter', 'Cost centre', 'Every cost centre', costCenters.data?.map((c) => ({ value: String(c.id), label: `${costCentreLabel(c)} · ${c.company.code}` })))}
      {field('misCompany', 'OUMIS company', 'Every company', companies.data?.map((c) => ({ value: String(c.id), label: c.code })))}
      {field('misPlant', 'OUMIS plant', 'Every plant', plants.data && misPlants.map((p) => ({ value: String(p.id), label: `${p.name} · ${p.company.code}` })))}
      {field('misDepartment', 'OUMIS department', 'Every department', departments.data?.map((d) => ({ value: String(d.id), label: d.name })))}
      {field('workLocation', 'Work location', 'Every location', locations.data?.map((l) => ({ value: String(l.id), label: l.name })))}
      {field('designation', 'Designation', 'Every designation', designations.data?.map((d) => ({ value: String(d.id), label: d.name })))}
      {field('grade', 'Grade', 'Every grade', grades.data?.map((g) => ({ value: String(g.id), label: g.name })))}
      {field('employmentType', 'Employment type', 'Every type', entries(EMPLOYMENT_TYPE))}
      {field('workforce', 'Workforce', 'Everyone', entries(WORKFORCE))}
      {field('sales', 'Sales classification', 'All classifications', entries(SALES_CLASSIFICATION))}
    </div>
  )
}
