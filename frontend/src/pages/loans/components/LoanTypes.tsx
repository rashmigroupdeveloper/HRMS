import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { LoanTypesSkeleton } from '@/components/skeletons/loans/LoanTypesSkeleton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { type client, orpc } from '@/lib/orpc'
import { METHOD, TYPE_COLUMNS, TYPE_WIDTHS, TYPES_NOTE } from '../loan-labels'

type LoanType = Awaited<ReturnType<typeof client.loans.types>>[number]
type Setup = Awaited<ReturnType<typeof client.loans.typeSetup>>
type MethodKey = keyof typeof METHOD

// HR's loan types (payroll stage 7): each kind of loan or advance with its interest and eligibility settings - one list for
// every company; changing it needs Payroll Edit for every company.
export function LoanTypes() {
  const types = useQuery(orpc.loans.types.queryOptions({ input: { includeInactive: true } }))
  const setup = useQuery(orpc.loans.typeSetup.queryOptions())
  const [editing, setEditing] = useState<LoanType | 'new' | null>(null)
  const canEdit = !!setup.data?.canEdit
  return (
    <section className="min-w-0 space-y-3 rounded-2xl bg-card p-3 shadow-card sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1"><h2 className="text-base font-medium">Loan types</h2><p className="max-w-3xl text-xs text-muted-foreground">{TYPES_NOTE}</p></div>
        {canEdit && <Button variant="secondary" className="min-h-9 rounded-full" onClick={() => setEditing('new')}><Plus aria-hidden />Add a loan type</Button>}
      </div>
      {setup.data && !setup.data.recoveryComponents.length && <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">First add a deduction component marked “Loan recovery” on Organization › Salary components (and “Loan paid out” to pay loans with salary, “Loan interest” for loans with interest).</p>}
      <FormError error={types.error ?? setup.error} />
      {types.isPending ? (
        <LoanTypesSkeleton label="Loading the loan types" />
      ) : types.data && (types.data.length === 0 ? (
        <EmptyState className="py-6" title="No loan types yet" hint="Add each kind of loan or advance the company gives, with its limits." />
      ) : (
        <div className="overflow-x-auto">
          <Table aria-label="Loan types" className="min-w-[860px] table-fixed text-[13px]">
            <TableHeader>
              <TableRow>{TYPE_COLUMNS.map((h, i) => <TableHead key={i} style={{ width: TYPE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {types.data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="px-2 py-1.5"><p className="flex items-center gap-2 truncate font-medium">{t.name}{!t.isActive && <Pill tone="neutral" className="py-0">Not in use</Pill>}</p><p className="truncate text-xs text-muted-foreground">{METHOD[t.method]}{t.taxableBenefit ? ' · taxable benefit' : ''}</p></TableCell>
                  <TableCell className="px-2 py-1.5 tabular-nums">{t.interestRatePercent ? `${t.interestRatePercent}%` : 'None'}</TableCell>
                  <TableCell className="px-2 py-1.5 tabular-nums">{t.minServiceMonths} months</TableCell>
                  <TableCell className="px-2 py-1.5 tabular-nums">{t.maxInstalments}</TableCell>
                  <TableCell className="px-2 py-1.5 tabular-nums">{t.maxOpen}</TableCell>
                  <TableCell className="px-2 py-1.5 tabular-nums">{t.maxInstalmentPercentOfGross}% of gross</TableCell>
                  <TableCell className="truncate px-2 py-1.5">{t.recoveryComponent.name}</TableCell>
                  <TableCell className="px-2 py-1.5 text-right">{canEdit && <Button size="sm" variant="secondary" className="h-7 rounded-full px-2.5" aria-label={`Change ${t.name}`} onClick={() => setEditing(t)}><Pencil className="size-3.5" aria-hidden /></Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
      {editing && setup.data && <TypeDialog type={editing === 'new' ? null : editing} setup={setup.data} close={() => setEditing(null)} />}
    </section>
  )
}

function TypeDialog({ type, setup, close }: { type: LoanType | null; setup: Setup; close: () => void }) {
  const initial = {
    name: type?.name ?? '',
    method: (type?.method ?? '') as MethodKey | '',
    rate: type ? String(type.interestRatePercent) : '0',
    service: type ? String(type.minServiceMonths) : '',
    instalments: type ? String(type.maxInstalments) : '',
    open: type ? String(type.maxOpen) : '',
    percent: type ? String(type.maxInstalmentPercentOfGross) : '',
    component: type ? String(type.recoveryComponent.id) : '',
    taxable: type?.taxableBenefit ?? false,
    active: type?.isActive ?? true,
  }
  const [v, setV] = useState(initial)
  const set = <K extends keyof typeof initial>(key: K, value: (typeof initial)[K]) => setV((old) => ({ ...old, [key]: value }))
  const queryClient = useQueryClient()
  const save = useMutation({ ...orpc.loans.saveType.mutationOptions(), onSuccess: () => { void queryClient.invalidateQueries({ queryKey: orpc.loans.key() }); close() } })
  const charges = v.method === 'REDUCING_BALANCE' || v.method === 'FLAT'
  const whole = (text: string, min: number, max: number) => /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max
  const decimal = (text: string, max: number) => /^\d+(\.\d{1,3})?$/.test(text) && Number(text) <= max
  const valid = v.name.trim().length >= 2 && !!v.method && (charges ? decimal(v.rate, 100) : true) && whole(v.service, 0, 600) && whole(v.instalments, 1, 360) && whole(v.open, 1, 20) && /^\d+(\.\d{1,2})?$/.test(v.percent) && Number(v.percent) > 0 && Number(v.percent) <= 100 && !!v.component
  const dirty = JSON.stringify(v) !== JSON.stringify(initial)
  return (
    <FormDialog onOpenChange={() => { if (!save.isPending) close() }} dirty={dirty && !save.isSuccess} className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{type ? `Change ${type.name}` : 'Add a loan type'}</DialogTitle><DialogDescription>Loans already given keep the terms they were given with.</DialogDescription></DialogHeader>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid || !v.method || save.isPending) return
          save.mutate({ ...(type && { id: type.id }), name: v.name.trim(), method: v.method, interestRatePercent: charges ? Number(v.rate) : 0, minServiceMonths: Number(v.service), maxInstalments: Number(v.instalments), maxOpen: Number(v.open), maxInstalmentPercentOfGross: Number(v.percent), recoveryComponentId: Number(v.component), taxableBenefit: v.taxable, isActive: v.active })
        }}
      >
        <fieldset disabled={save.isPending} className="space-y-3">
          <div className="space-y-1.5"><Label htmlFor="lt-name">Name</Label><Input id="lt-name" className="h-9" value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Festival advance" /></div>
          <div className="space-y-1.5">
            <Label htmlFor="lt-method">Kind</Label>
            <NativeSelect id="lt-method" className="w-full [&_select]:h-9" value={v.method} onChange={(e) => set('method', e.target.value as MethodKey | '')}>
              <NativeSelectOption value="">Choose</NativeSelectOption>
              {(Object.keys(METHOD) as MethodKey[]).map((m) => <NativeSelectOption key={m} value={m}>{METHOD[m]}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {charges && <div className="space-y-1.5"><Label htmlFor="lt-rate">Interest (% a year)</Label><Input id="lt-rate" className="h-9" inputMode="decimal" value={v.rate} onChange={(e) => set('rate', e.target.value)} /></div>}
            <div className="space-y-1.5"><Label htmlFor="lt-service">Least service (months)</Label><Input id="lt-service" className="h-9" inputMode="numeric" value={v.service} onChange={(e) => set('service', e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="lt-instalments">Most instalments</Label><Input id="lt-instalments" className="h-9" inputMode="numeric" value={v.instalments} onChange={(e) => set('instalments', e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="lt-open">Open at once (per person)</Label><Input id="lt-open" className="h-9" inputMode="numeric" value={v.open} onChange={(e) => set('open', e.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="lt-percent">Instalment at most (% of monthly gross)</Label><Input id="lt-percent" className="h-9" inputMode="decimal" value={v.percent} onChange={(e) => set('percent', e.target.value)} /></div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lt-component">Instalments are taken on</Label>
            <NativeSelect id="lt-component" className="w-full [&_select]:h-9" value={v.component} onChange={(e) => set('component', e.target.value)}>
              <NativeSelectOption value="">Choose a “Loan recovery” deduction</NativeSelectOption>
              {setup.recoveryComponents.map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={v.taxable} onCheckedChange={(value) => set('taxable', value === true)} />A cheap or free loan of this type is a taxable benefit (your CA confirms)</label>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={v.active} onCheckedChange={(value) => set('active', value === true)} />In use - can be asked for</label>
        </fieldset>
        {charges && Number(v.rate) > 0 && !setup.hasInterestComponent && <p role="alert" className="text-sm text-negative-ink">Add a deduction component marked “Loan interest” first (Organization › Salary components).</p>}
        <FormError error={save.error} />
        <DialogFooter><DialogCancel disabled={save.isPending} /><Button type="submit" disabled={!valid || !dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button></DialogFooter>
      </form>
    </FormDialog>
  )
}
