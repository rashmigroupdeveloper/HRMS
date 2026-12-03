import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { FormDrawer, DrawerCancel } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { formatDate, formatMoney as formatCurrency, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
const formatMoney = (amount: number) => formatCurrency(amount, 'INR')
import type { CanteenSetup } from '../CanteenPage'
import { MODE } from './canteen-labels'
const selectClass = 'h-10 w-full rounded-xl border bg-card px-3 text-sm'
export function CanteenPolicyDrawer({ setup, onClose, onSaved }: { setup: CanteenSetup; onClose: () => void; onSaved: () => void }) {
  const [company, setCompany] = useState(setup.canConfigureGroup ? '' : String(setup.companies.find(c => c.canConfigure)?.id ?? ''))
  const [department, setDepartment] = useState('')
  const [mode, setMode] = useState<keyof typeof MODE>('FULL_COST'), [percent, setPercent] = useState(''), [component, setComponent] = useState('')
  const [date, setDate] = useState(() => toDateInput(todayDay())), [enabled, setEnabled] = useState('on'), [reference, setReference] = useState('')
  const [dirty, setDirty] = useState(false), [closed, setClosed] = useState(false)
  const policies = setup.policies.filter(p => p.companyId === (company ? Number(company) : null) && p.departmentId === (department ? Number(department) : null))
  const version = Math.max(0, ...policies.map(p => p.version))
  const latest = [...policies].sort((a, b) => b.version - a.version)[0]
  const save = useMutation(orpc.canteen.savePolicy.mutationOptions({ onSuccess: () => { onSaved(); setClosed(true) } }))
  function edit(fn: () => void) { fn(); setDirty(true) }
  function loadLatest() { if (!latest) return; setMode(latest.mode); setPercent(String(latest.discountPercent ?? '')); setComponent(String(latest.deductionComponentId ?? '')); setEnabled(latest.isEnabled ? 'on' : 'off'); setReference(latest.authorisationReference); setDirty(true) }
  const invalid = !fromDateInput(date) || reference.trim().length < 5 || mode !== 'FREE' && !component || mode === 'DISCOUNT_PERCENT' && (percent === '' || !Number.isFinite(Number(percent)) || Number(percent) < 0 || Number(percent) > 100)
  return <FormDrawer title="Canteen policies" description="Shared default, company rule, or department support. A more specific rule takes priority." width={600} dirty={dirty && !closed} closed={closed} onClose={onClose} footer={<><DrawerCancel /><Button variant="gold" disabled={save.isPending || !!invalid} onClick={() => save.mutate({ companyId: company ? Number(company) : null, departmentId: department ? Number(department) : null, expectedVersion: version, effectiveFrom: fromDateInput(date)!, isEnabled: enabled === 'on', mode, discountPercent: mode === 'DISCOUNT_PERCENT' ? Number(percent) : null, deductionComponentId: mode === 'FREE' ? null : Number(component), authorisationReference: reference })}>{save.isPending ? 'Saving…' : `Save version ${version + 1}`}</Button></>}>
    <FormError error={save.error} />
    <div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-sm">Company<select className={selectClass} value={company} onChange={e => edit(() => { setCompany(e.target.value); setDepartment('') })}>{setup.canConfigureGroup && <option value="">All companies · shared default</option>}{setup.companies.filter(c => c.canConfigure).map(c => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label><label className="space-y-1 text-sm">Department<select className={selectClass} disabled={!company} value={department} onChange={e => edit(() => setDepartment(e.target.value))}><option value="">Whole company</option>{setup.departments.filter(d => d.isActive).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label></div>
    <div className="mt-4 rounded-xl bg-surface-2 p-3 text-sm">{latest ? <div className="flex flex-wrap items-center justify-between gap-2"><p>Latest saved: version {latest.version} · {MODE[latest.mode]} · {latest.isEnabled ? 'On' : 'Off'}</p><Button variant="ghost" size="sm" onClick={loadLatest}>Use these values</Button></div> : 'No rule saved for this scope. Shared rules may apply.'}</div>
    <div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-sm">Effective from<Input type="date" value={date} onChange={e => edit(() => setDate(e.target.value))} /></label><label className="space-y-1 text-sm">Automatic calculation<select className={selectClass} value={enabled} onChange={e => edit(() => setEnabled(e.target.value))}><option value="on">On</option><option value="off">Off · hold new charges for review</option></select></label></div>
    <fieldset className="mt-5"><legend className="mb-2 text-sm font-medium">Company support</legend><div className="grid grid-cols-3 gap-2">{Object.entries(MODE).map(([v, label]) => <button type="button" key={v} aria-pressed={mode === v} onClick={() => edit(() => setMode(v as keyof typeof MODE))} className={`min-h-12 rounded-xl px-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring ${mode === v ? 'bg-hero text-hero-foreground' : 'bg-surface-2 hover:bg-muted'}`}>{label}</button>)}</div></fieldset>
    {mode === 'DISCOUNT_PERCENT' && <label className="mt-4 block space-y-1 text-sm">Company discount (%)<Input type="number" min="0" max="100" step="0.01" value={percent} onChange={e => edit(() => setPercent(e.target.value))} /></label>}
    {mode !== 'FREE' && <label className="mt-4 block space-y-1 text-sm">Payroll deduction component<select className={selectClass} value={component} onChange={e => edit(() => setComponent(e.target.value))}><option value="">Select an active monthly deduction</option>{setup.components.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    <div className="mt-4 rounded-xl bg-linear-to-br from-gold-soft/70 to-surface-2 p-4"><p className="text-xs text-muted-foreground">Illustrative ₹100 meal</p><p className="mt-1 text-lg font-medium">Employee pays {enabled === 'off' ? '— review required' : formatMoney(mode === 'FREE' ? 0 : mode === 'DISCOUNT_PERCENT' ? Math.max(0, 100 - Number(percent || 0)) : 100)}</p><p className="mt-1 text-xs text-muted-foreground">Actual imports use Total Actual Price, never the subsidised item price.</p></div>
    <label className="mt-4 block space-y-1 text-sm">Policy / authorisation reference<Textarea value={reference} maxLength={2000} placeholder="Approved policy reference and recovery basis" onChange={e => edit(() => setReference(e.target.value))} /></label>
    <p className="mt-3 flex gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0" />Released charges retain their original policy and amount. Saving another version changes only unreleased bookings covered by its date.</p>
    {policies.length > 0 && <details className="mt-5 text-sm"><summary className="cursor-pointer font-medium">Version history ({policies.length})</summary>{policies.map(p => <p key={p.id} className="border-b py-2 text-xs">Version {p.version} · {formatDate(p.effectiveFrom)} · {MODE[p.mode]}{p.discountPercent !== null && ` ${p.discountPercent}%`} · {p.isEnabled ? 'On' : 'Off'}</p>)}</details>}
  </FormDrawer>
}
