import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { FormDrawer, DrawerCancel } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { formatDate, formatMoney, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import type { CanteenSetup } from '../CanteenPage'
import { MODE } from './canteen-labels'

type Scope = { company: string; department: string }
type Draft = { mode: keyof typeof MODE; percent: string; component: string; date: string; enabled: boolean; reference: string; expectedVersion: number }
const selectClass = 'h-10 w-full rounded-xl border bg-card px-3 text-sm'

export function CanteenPolicyDrawer({ setup, companyId, onClose, onSaved }: {
  setup: CanteenSetup; companyId?: number; onClose: () => void; onSaved: () => void
}) {
  const qc = useQueryClient()
  const matching = (s: Scope) => setup.policies.filter(p => p.companyId === (s.company ? Number(s.company) : null) && p.departmentId === (s.department ? Number(s.department) : null))
  const latestFor = (s: Scope) => [...matching(s)].sort((a, b) => b.version - a.version)[0]
  function valuesFor(s: Scope): Draft {
    const policy = latestFor(s)
    const today = toDateInput(todayDay())
    return {
      mode: policy?.mode ?? 'FULL_COST', percent: policy?.discountPercent == null ? '' : String(policy.discountPercent),
      component: policy?.deductionComponentId ? String(policy.deductionComponentId) : '',
      date: policy && toDateInput(policy.effectiveFrom) > today ? toDateInput(policy.effectiveFrom) : today,
      enabled: policy?.isEnabled ?? true, reference: policy?.authorisationReference ?? '', expectedVersion: policy?.version ?? 0,
    }
  }
  const [scope, setScope] = useState<Scope>(() => ({
    company: setup.companies.some(c => c.id === companyId && c.canConfigure) ? String(companyId) : setup.canConfigureGroup ? '' : String(setup.companies.find(c => c.canConfigure)?.id ?? ''), department: '',
  }))
  const [baseline, setBaseline] = useState(() => valuesFor(scope))
  const [draft, setDraft] = useState(baseline)
  const [pendingScope, setPendingScope] = useState<Scope | null>(null)
  const [closed, setClosed] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline)
  const latest = latestFor(scope), policies = matching(scope)
  const loadedPolicy = policies.find(p => p.version === baseline.expectedVersion)
  const save = useMutation(orpc.canteen.savePolicy.mutationOptions({
    onSuccess: () => { onSaved(); setClosed(true) },
    onError: () => { void qc.invalidateQueries({ queryKey: orpc.canteen.setup.key() }) },
  }))
  function switchScope(next: Scope) {
    if (dirty) { setPendingScope(next); return }
    applyScope(next)
  }
  function applyScope(next: Scope) {
    const values = valuesFor(next)
    setScope(next); setBaseline(values); setDraft(values); setPendingScope(null); save.reset()
  }
  function change<K extends keyof Draft>(key: K, value: Draft[K]) { setDraft(v => ({ ...v, [key]: value })) }
  const date = fromDateInput(draft.date)
  const companyName = setup.companies.find(c => c.id === Number(scope.company))?.name
  const departmentName = setup.departments.find(d => d.id === Number(scope.department))?.name
  const componentName = setup.components.find(c => c.id === Number(draft.component))?.name
  // Explain inheritance without silently copying another company's policy into the editable draft.
  const inherited = scope.company && date ? setup.policies.filter(p => p.effectiveFrom <= date &&
    (p.companyId === null || p.companyId === Number(scope.company) && p.departmentId === null))
    .sort((a, b) => Number(b.companyId !== null) - Number(a.companyId !== null) || +b.effectiveFrom - +a.effectiveFrom || b.version - a.version)[0] : undefined
  const invalid = !date || draft.reference.trim().length < 5 || draft.mode !== 'FREE' && !componentName ||
    draft.mode === 'DISCOUNT_PERCENT' && (draft.percent === '' || !Number.isFinite(Number(draft.percent)) || Number(draft.percent) < 0 || Number(draft.percent) > 100)
  const employeeExample = draft.mode === 'FREE' ? 0 : draft.mode === 'DISCOUNT_PERCENT' ? 100 - Number(draft.percent || 0) : 100

  return <FormDrawer title="Canteen policies" description="Choose a shared, company or department rule. Released charges keep their saved policy." width={600}
    dirty={dirty && !closed} closed={closed} onClose={onClose} footer={<><DrawerCancel /><Button variant="gold" disabled={save.isPending || !!invalid || !dirty || !!pendingScope}
      onClick={() => save.mutate({ companyId: scope.company ? Number(scope.company) : null, departmentId: scope.department ? Number(scope.department) : null,
        expectedVersion: baseline.expectedVersion, effectiveFrom: date!, isEnabled: draft.enabled, mode: draft.mode,
        discountPercent: draft.mode === 'DISCOUNT_PERCENT' ? Number(draft.percent) : null, deductionComponentId: draft.mode === 'FREE' ? null : Number(draft.component), authorisationReference: draft.reference })}>
      {save.isPending ? 'Saving…' : latest ? 'Save new version' : 'Create policy'}</Button></>}>
    <FormError error={save.error} />
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm">Company<select aria-label="Policy company" className={selectClass} value={scope.company} disabled={save.isPending} onChange={e => switchScope({ company: e.target.value, department: '' })}>
        {setup.canConfigureGroup && <option value="">All companies · shared default</option>}{setup.companies.filter(c => c.canConfigure).map(c => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label>
      <label className="space-y-1 text-sm">Department<select aria-label="Policy department" className={selectClass} disabled={!scope.company || save.isPending} value={scope.department} onChange={e => switchScope({ ...scope, department: e.target.value })}>
        <option value="">{scope.company ? 'Whole company' : 'All departments'}</option>{setup.departments.filter(d => d.isActive).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    </div>
    {pendingScope && <div role="alertdialog" aria-label="Unsaved policy changes" className="mt-3 rounded-xl bg-gold-soft p-3 text-sm"><p>Discard this draft and switch policy scope?</p><div className="mt-2 flex gap-2"><Button size="sm" variant="secondary" onClick={() => setPendingScope(null)}>Keep editing</Button><Button size="sm" variant="destructive" onClick={() => applyScope(pendingScope)}>Discard and switch</Button></div></div>}
    <section className="mt-3 rounded-xl bg-surface-2 p-3 text-sm">
      <p className="font-medium">{departmentName ? `${departmentName} · ${companyName}` : companyName ?? 'All companies and departments'}</p>
      {latest ? <p className="mt-1 text-xs text-muted-foreground">Loaded version {baseline.expectedVersion} · saved from {formatDate(loadedPolicy?.effectiveFrom ?? latest.effectiveFrom)} · {loadedPolicy?.isEnabled ? 'On' : 'Off'}</p> :
        <p className="mt-1 text-xs text-muted-foreground">{inherited ? `No override yet. ${inherited.companyId === null ? 'Shared default' : 'Company default'}: ${inherited.isEnabled ? MODE[inherited.mode] + (inherited.discountPercent === null ? '' : ` ${inherited.discountPercent}%`) : 'Off · review required'}. Enter this scope’s rule below.` : 'No saved rule. Enter a policy before releasing charges.'}</p>}
      {latest && latest.version !== baseline.expectedVersion && <Button size="sm" variant="secondary" className="mt-2" onClick={() => switchScope(scope)}>Reload saved rule</Button>}
      <p className="mt-1 text-xs text-muted-foreground">Department rule <ArrowRight aria-hidden className="inline size-3" /> Company default <ArrowRight aria-hidden className="inline size-3" /> Shared default</p>
    </section>
    <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-sm">Effective from<Input aria-label="Policy effective from" type="date" value={draft.date} disabled={save.isPending} onChange={e => change('date', e.target.value)} /></label>
      <label className="space-y-1 text-sm">Automatic calculation<select className={selectClass} value={draft.enabled ? 'on' : 'off'} disabled={save.isPending} onChange={e => change('enabled', e.target.value === 'on')}><option value="on">On</option><option value="off">Off · hold new charges for review</option></select></label></div>
    <fieldset className="mt-4" disabled={save.isPending}><legend className="mb-2 text-sm font-medium">Company support</legend><div className="grid grid-cols-3 gap-2">{Object.entries(MODE).map(([v, label]) => <button type="button" key={v} aria-pressed={draft.mode === v} onClick={() => change('mode', v as keyof typeof MODE)} className={`min-h-11 rounded-xl px-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring ${draft.mode === v ? 'bg-hero text-hero-foreground' : 'bg-surface-2 hover:bg-muted'}`}>{label}</button>)}</div></fieldset>
    {draft.mode === 'DISCOUNT_PERCENT' && <label className="mt-3 block space-y-1 text-sm">Company discount (%)<Input type="number" min="0" max="100" step="0.01" value={draft.percent} disabled={save.isPending} onChange={e => change('percent', e.target.value)} /></label>}
    {draft.mode !== 'FREE' && <label className="mt-3 block space-y-1 text-sm">Payroll deduction component<select className={selectClass} value={draft.component} disabled={save.isPending} onChange={e => change('component', e.target.value)}><option value="">Select an active monthly deduction</option>{setup.components.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    <div className="mt-3 rounded-xl bg-linear-to-br from-gold-soft/70 to-surface-2 p-3"><p className="text-xs text-muted-foreground">Illustrative ₹100 meal</p><p className="mt-1 text-lg font-medium">{draft.enabled ? `Employee pays ${formatMoney(Math.max(0, Math.min(100, employeeExample)), 'INR')}` : 'New charges wait for review'}</p>
      <p className="mt-1 text-xs text-muted-foreground">{draft.mode === 'FREE' ? 'This rule releases no new canteen deduction to payroll or payslips.' : componentName ? `Payroll and payslips print “${componentName}” under Deductions.` : 'Choose a clearly named canteen component; that name appears in payroll and on payslips.'}</p></div>
    <label className="mt-3 block space-y-1 text-sm">Policy / authorisation reference<Textarea value={draft.reference} maxLength={2000} disabled={save.isPending} placeholder="Approved policy reference and recovery basis" onChange={e => change('reference', e.target.value)} /></label>
    <p className="mt-3 flex gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0" />Policy changes apply to unreleased bookings from the effective date. Already released charges keep their amount, even when calculation is turned off.</p>
    {policies.length > 0 && <details className="mt-4 text-sm"><summary className="cursor-pointer font-medium">Version history ({policies.length})</summary>{policies.map(p => <p key={p.id} className="border-b py-2 text-xs">Version {p.version} · {formatDate(p.effectiveFrom)} · {MODE[p.mode]}{p.discountPercent !== null && ` ${p.discountPercent}%`} · {p.isEnabled ? 'On' : 'Off'}</p>)}</details>}
  </FormDrawer>
}
