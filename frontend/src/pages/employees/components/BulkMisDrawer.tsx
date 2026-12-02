import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Layers, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { SearchableSelect } from '@/components/SearchableSelect'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'

export type BulkPerson = { employeeCode: string; name: string; companyCode: string }
type ActionMode = 'KEEP' | 'SET' | 'CLEAR'

// Bulk update Cost Centre & OUMIS working placement for ticked employees (Stage 2).
// Legal company, employee codes, PF/statutory & payroll billing stay untouched on their legal company (e.g. RML);
// HOD approvals and directory MIS visibility follow the updated Cost Centre / OUMIS department.
export function BulkMisDrawer({ people, onClose, onDone }: { people: BulkPerson[]; onClose: () => void; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [closed, setClosed] = useState(false)
  const [ccMode, setCcMode] = useState<ActionMode>('SET')
  const [oumisMode, setOumisMode] = useState<ActionMode>('SET')
  const [costCenterId, setCostCenterId] = useState('')
  const [oumisCompanyId, setOumisCompanyId] = useState('')
  const [oumisPlantId, setOumisPlantId] = useState('')
  const [oumisDepartmentId, setOumisDepartmentId] = useState('')

  const costCenters = useQuery(orpc.organization.costCenters.list.queryOptions({ input: {} }))
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const selectedCc = (costCenters.data ?? []).find((c) => String(c.id) === costCenterId)
  const resolvedOumisCompanyId = ccMode === 'SET' && selectedCc ? selectedCc.company.id : Number(oumisCompanyId) || 0
  const resolvedOumisPlantId = ccMode === 'SET' && selectedCc?.plant ? selectedCc.plant.id : Number(oumisPlantId) || 0

  const plants = useQuery({
    ...orpc.organization.plants.list.queryOptions({ input: { companyId: resolvedOumisCompanyId } }),
    enabled: oumisMode === 'SET' && resolvedOumisCompanyId > 0 && !(ccMode === 'SET' && !!selectedCc?.plant),
  })
  const departments = useQuery({
    ...orpc.organization.departments.list.queryOptions({ input: { plantId: resolvedOumisPlantId } }),
    enabled: oumisMode === 'SET' && resolvedOumisPlantId > 0,
  })

  const save = useMutation(
    orpc.employees.bulkUpdateMis.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.employees.key() })
        void queryClient.invalidateQueries({ queryKey: orpc.employees.hods.key() })
        onDone()
        setClosed(true)
      },
    }),
  )

  const handleCcMode = (mode: ActionMode) => {
    setCcMode(mode)
    if (mode !== 'SET') {
      setCostCenterId('')
      if (mode === 'CLEAR' && oumisMode === 'SET') {
        setOumisCompanyId('')
        setOumisPlantId('')
        setOumisDepartmentId('')
      }
    }
  }

  const handleCostCenterChange = (value: string) => {
    setCostCenterId(value)
    const next = (costCenters.data ?? []).find((c) => String(c.id) === value)
    if (next?.plant) {
      setOumisCompanyId(String(next.company.id))
      setOumisPlantId(String(next.plant.id))
      if (String(next.plant.id) !== oumisPlantId) setOumisDepartmentId('')
    } else if (next) {
      if (String(next.company.id) !== oumisCompanyId) {
        setOumisCompanyId(String(next.company.id))
        setOumisPlantId('')
        setOumisDepartmentId('')
      }
    }
  }

  const handleOumisCompanyChange = (value: string) => {
    setOumisCompanyId(value)
    setOumisPlantId('')
    setOumisDepartmentId('')
  }

  const handleOumisPlantChange = (value: string) => {
    setOumisPlantId(value)
    setOumisDepartmentId('')
  }

  const legalSummary = [...people.reduce((map, p) => map.set(p.companyCode, (map.get(p.companyCode) ?? 0) + 1), new Map<string, number>()).entries()]
    .map(([code, count]) => `${code} (${count})`)
    .join(', ')

  const ccValid = ccMode !== 'SET' || Number(costCenterId) > 0
  const oumisValid = oumisMode !== 'SET' || (resolvedOumisPlantId > 0 && Number(oumisDepartmentId) > 0)
  const nothingSelected = ccMode === 'KEEP' && oumisMode === 'KEEP'
  const ready = !nothingSelected && ccValid && oumisValid
  const dirty = !nothingSelected || !!costCenterId || !!oumisPlantId || !!oumisDepartmentId

  const ccOptions = (costCenters.data ?? []).map((c) => ({
    value: String(c.id),
    label: `${c.company.code} · ${c.code} · ${c.name}${c.plant ? ` (${c.plant.plantCode})` : ''}`,
  }))
  const companyOptions = (companies.data ?? []).map((c) => ({ value: String(c.id), label: `${c.code} · ${c.name}` }))
  const plantOptions = (plants.data ?? []).map((p) => ({ value: String(p.id), label: `${p.plantCode} · ${p.name}` }))
  const deptOptions = (departments.data ?? []).map((d) => ({ value: String(d.id), label: d.name }))

  function submit() {
    save.mutate({
      employeeCodes: people.map((p) => p.employeeCode),
      ...(ccMode === 'SET' && { costCenterId: Number(costCenterId) }),
      ...(ccMode === 'CLEAR' && { costCenterId: null }),
      ...(oumisMode === 'SET' && { oumisPlantId: resolvedOumisPlantId, oumisDepartmentId: Number(oumisDepartmentId) }),
      ...(oumisMode === 'CLEAR' && { oumisPlantId: null, oumisDepartmentId: null }),
    })
  }

  return (
    <FormDrawer
      onClose={onClose}
      closed={closed}
      dirty={dirty && !save.isPending}
      width={620}
      title={`Update Cost Centre & OUMIS (${people.length})`}
      description="Assign where these employees work day-to-day. Legal employment, codes, PF/statutory registration and payroll billing stay with their legal company."
      footer={
        <>
          <DrawerCancel />
          <Button variant="gold" disabled={!ready || save.isPending} onClick={submit}>
            {save.isPending ? 'Updating…' : `Apply to ${people.length} employee${people.length === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <section className="space-y-2 rounded-2xl bg-surface-2/60 p-3.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <ShieldCheck className="size-3.5 text-gold-ink" aria-hidden />
            Legal billing stays with {legalSummary}
          </span>
          <span className="text-muted-foreground tabular-nums">{people.length} ticked</span>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {people.slice(0, 8).map((p) => (
            <span key={p.employeeCode} className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card px-2.5 py-0.5 text-xs">
              <span className="font-medium">{p.name}</span>
              <span className="text-muted-foreground tabular-nums">{p.employeeCode}</span>
            </span>
          ))}
          {people.length > 8 && (
            <span className="inline-flex items-center rounded-full bg-card px-2.5 py-0.5 text-xs text-muted-foreground tabular-nums">
              +{people.length - 8} more
            </span>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label className="inline-flex items-center gap-1.5 text-sm font-medium">
            <Building2 className="size-4 text-muted-foreground" aria-hidden /> Cost centre (SAP / MIS)
          </Label>
          <ModePills ariaLabel="Cost centre update mode" value={ccMode} onChange={handleCcMode} clearLabel="Clear" />
        </div>
        {ccMode === 'SET' && (
          <div className="space-y-1.5">
            <SearchableSelect
              id="bulk-cost-center"
              value={costCenterId}
              onChange={handleCostCenterChange}
              options={ccOptions}
              placeholder="Pick any active group cost centre…"
              className="h-9 w-full rounded-xl bg-card"
            />
            <p className="text-xs text-muted-foreground">
              Picking a cost centre from another company (e.g. RDL Plant 1 for RML staff) grants directory MIS visibility there while keeping legal payroll billing on the employee&apos;s company.
            </p>
          </div>
        )}
        {ccMode === 'CLEAR' && (
          <p className="rounded-xl bg-surface-2/60 px-3 py-2 text-xs text-muted-foreground">
            Clears the cost centre on every selected employee. Any cross-company OUMIS must also be cleared or changed below.
          </p>
        )}
      </section>

      <section className="space-y-3 border-t border-border/70 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label className="inline-flex items-center gap-1.5 text-sm font-medium">
            <Layers className="size-4 text-muted-foreground" aria-hidden /> OUMIS (working plant + department)
          </Label>
          <ModePills ariaLabel="OUMIS update mode" value={oumisMode} onChange={setOumisMode} clearLabel="Same as legal" />
        </div>
        {oumisMode === 'SET' && (
          <div className="grid gap-3 sm:grid-cols-2">
            {!(ccMode === 'SET' && selectedCc) && (
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="bulk-oumis-company" className="text-xs text-muted-foreground">
                  OUMIS company
                </Label>
                <Select items={companyOptions} value={oumisCompanyId || null} onValueChange={(v) => handleOumisCompanyChange(v ?? '')}>
                  <SelectTrigger id="bulk-oumis-company" className="w-full rounded-xl bg-card px-3 text-sm data-[size=default]:h-9">
                    <SelectValue placeholder="Choose company…" />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false} className="rounded-2xl p-1.5 shadow-float ring-border">
                    {companyOptions.map((c) => (
                      <SelectItem key={c.value} value={c.value} className="rounded-xl py-2 pl-3">
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="bulk-oumis-plant" className="text-xs text-muted-foreground">
                OUMIS plant *
              </Label>
              {ccMode === 'SET' && selectedCc?.plant ? (
                <p id="bulk-oumis-plant" className="flex h-9 items-center rounded-xl bg-surface-2/80 px-3 text-sm text-foreground">
                  {selectedCc.company.code} · {selectedCc.plant.plantCode} {selectedCc.plant.name}
                </p>
              ) : (
                <Select
                  items={plantOptions}
                  value={oumisPlantId || null}
                  disabled={!resolvedOumisCompanyId}
                  onValueChange={(v) => handleOumisPlantChange(v ?? '')}
                >
                  <SelectTrigger id="bulk-oumis-plant" className="w-full rounded-xl bg-card px-3 text-sm data-[size=default]:h-9">
                    <SelectValue placeholder={resolvedOumisCompanyId ? 'Choose plant…' : 'Pick cost centre / company first'} />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false} className="rounded-2xl p-1.5 shadow-float ring-border">
                    {plantOptions.map((p) => (
                      <SelectItem key={p.value} value={p.value} className="rounded-xl py-2 pl-3">
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="bulk-oumis-dept" className="text-xs text-muted-foreground">
                OUMIS department *
              </Label>
              <Select
                items={deptOptions}
                value={oumisDepartmentId || null}
                disabled={!resolvedOumisPlantId}
                onValueChange={(v) => setOumisDepartmentId(v ?? '')}
              >
                <SelectTrigger id="bulk-oumis-dept" className="w-full rounded-xl bg-card px-3 text-sm data-[size=default]:h-9">
                  <SelectValue placeholder={resolvedOumisPlantId ? 'Choose department…' : 'Choose plant first'} />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} className="rounded-2xl p-1.5 shadow-float ring-border">
                  {deptOptions.map((d) => (
                    <SelectItem key={d.value} value={d.value} className="rounded-xl py-2 pl-3">
                      {d.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              All selected employees&apos; HOD approvals and My Department views automatically route to the HOD of this plant + department.
            </p>
          </div>
        )}
        {oumisMode === 'CLEAR' && (
          <p className="rounded-xl bg-surface-2/60 px-3 py-2 text-xs text-muted-foreground">
            Clears OUMIS overrides so each employee&apos;s HOD and MIS follow their legal plant + department.
          </p>
        )}
      </section>

      <FormError error={save.error} />
    </FormDrawer>
  )
}

function ModePills({
  ariaLabel,
  value,
  onChange,
  clearLabel,
}: {
  ariaLabel: string
  value: ActionMode
  onChange: (value: ActionMode) => void
  clearLabel: string
}) {
  const options: [ActionMode, string][] = [
    ['SET', 'Assign'],
    ['KEEP', 'Keep'],
    ['CLEAR', clearLabel],
  ]
  return (
    <div role="group" aria-label={ariaLabel} className="inline-flex rounded-full bg-surface-2 p-0.5">
      {options.map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
          className={cn(
            'rounded-full px-3 py-1 text-xs font-medium transition-colors',
            value === mode ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
