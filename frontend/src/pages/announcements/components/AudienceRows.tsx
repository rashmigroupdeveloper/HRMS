import { useQuery } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { SearchableSelect } from '@/components/SearchableSelect'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import type { AudienceRow } from '../announcement-labels'
import { plantLabel } from '@/lib/utils'

// Who an announcement is for (the user, 2026-12-16): rows of company -> plant -> department, "All" at any level - the
// shape of a role's data-access rows. Only what the active role's Announcements Edit can reach is offered; a row it does
// not cover in full is marked (the backend refuses it).

const ALL = 'ALL'
const toValue = (id: number | null) => (id === null ? ALL : String(id))
const toId = (value: string) => (value === ALL || value === '' ? null : Number(value))

export function AudienceRows({ rows, onChange, idPrefix }: { rows: AudienceRow[]; onChange: (rows: AudienceRow[]) => void; idPrefix: string }) {
  const { me } = useAccess()
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const plants = useQuery(orpc.organization.plants.list.queryOptions())
  const departments = useQuery(orpc.organization.departments.list.queryOptions())

  // Whether a row (undefined = not chosen yet, any) can be inside the Edit's data access: a level of the access covers
  // the row's when it is "all" or the same
  const slices = me?.dataAccess.ANNOUNCEMENTS?.WRITE
  const fit = (have: number | null, want: number | null | undefined) => want === undefined || have === null || have === want
  const reachable = (companyId: number | null | undefined, plantId: number | null | undefined, departmentId: number | null | undefined) =>
    slices === 'ALL' || (slices ?? []).some((s) => fit(s.companyId, companyId) && fit(s.plantId, plantId) && fit(s.departmentId, departmentId))

  const companyOptions = [
    ...(reachable(null, null, undefined) ? [{ value: ALL, label: 'All companies' }] : []),
    ...(companies.data ?? []).filter((c) => reachable(c.id, undefined, undefined)).map((c) => ({ value: String(c.id), label: `${c.code} · ${c.name}` })),
  ]
  const plantOptions = (companyId: number | null) => [
    ...(reachable(companyId, null, undefined) ? [{ value: ALL, label: 'All plants' }] : []),
    ...(plants.data ?? [])
      .filter((p) => p.company.id === companyId && reachable(companyId, p.id, undefined))
      .map((p) => ({ value: String(p.id), label: plantLabel(p) })),
  ]
  const departmentOptions = (row: AudienceRow) => [
    ...(reachable(row.companyId, row.plantId, null) ? [{ value: ALL, label: 'All departments' }] : []),
    ...(departments.data ?? []).filter((d) => reachable(row.companyId, row.plantId, d.id)).map((d) => ({ value: String(d.id), label: d.name })),
  ]

  const update = (index: number, change: Partial<AudienceRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  // a new row starts at the widest place the role reaches: the whole group, else its first company
  const firstRow = (): AudienceRow => {
    if (reachable(null, null, null)) return { companyId: null, plantId: null, departmentId: null }
    const company = (companies.data ?? []).find((c) => reachable(c.id, undefined, undefined))
    return { companyId: company?.id ?? null, plantId: null, departmentId: null }
  }

  return (
    <div className="space-y-2">
      {rows.map((row, index) => (
        <div key={index} className="space-y-1">
          <div className="grid items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <SearchableSelect
              id={`${idPrefix}-company-${index}`}
              value={toValue(row.companyId)}
              options={companyOptions}
              placeholder="Company…"
              className="h-9 rounded-lg bg-card text-xs"
              // another company has other plants
              onChange={(value) => update(index, { companyId: toId(value), plantId: null })}
            />
            <SearchableSelect
              id={`${idPrefix}-plant-${index}`}
              value={toValue(row.plantId)}
              options={plantOptions(row.companyId)}
              placeholder="Plant…"
              disabled={row.companyId === null}
              className="h-9 rounded-lg bg-card text-xs"
              onChange={(value) => update(index, { plantId: toId(value) })}
            />
            <SearchableSelect
              id={`${idPrefix}-department-${index}`}
              value={toValue(row.departmentId)}
              options={departmentOptions(row)}
              placeholder="Department…"
              className="h-9 rounded-lg bg-card text-xs"
              onChange={(value) => update(index, { departmentId: toId(value) })}
            />
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground hover:text-negative-ink"
              aria-label="Remove this row"
              title="Remove this row"
              disabled={rows.length === 1}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              <X />
            </Button>
          </div>
          {me && !reachable(row.companyId, row.plantId, row.departmentId) && (
            <p className="text-xs text-warning-ink">Your active role cannot post to all of this - choose a narrower place.</p>
          )}
        </div>
      ))}
      <Button variant="ghost" size="sm" className="text-xs" disabled={rows.length >= 20} onClick={() => onChange([...rows, firstRow()])}>
        <Plus /> {rows.length ? 'Add another group' : 'Choose who it is for'}
      </Button>
    </div>
  )
}
