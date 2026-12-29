import { IntakeDraftActions } from './IntakeDraftActions'
import { useIntakeDraft, useProtectIntakeDraft } from './useIntakeDraft'
import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Check, FileCheck2, type LucideIcon, UsersRound, Wallet } from 'lucide-react'
import { FormDrawer, DrawerCancel } from '@/components/FormDrawer'
import { FieldInput } from '@/components/FormFields'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { SearchableSelect } from '@/components/SearchableSelect'
import { Label } from '@/components/ui/label'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { type FieldDef, type FormValues, type Option, fromFormValues, toFormValues } from '@/lib/form-values'
import { cn, costCentreLabel, formatDate, formatMoney, fromDateInput, todayDay, plantLabel } from '@/lib/utils'
import type { ApprovedPosition } from '../ApprovedPositionsPage'

// The form in four cards (redesigned 2026-12-11, the user: "very boring" - after the Crextio references): a dark live
// preview of the vacancy on top, then Approval, Placement, Reviewers, Grade & pay - each with its icon, what is still
// required, and its explanation behind an (i). `group` names the card a field belongs to.
const fields: FieldDef[] = [
  {name:'title',label:'Vacancy title',required:true,group:'approval',placeholder:'e.g. Sales Executive'},
  {name:'approvalReference',label:'Approval / vacancy reference',required:true,group:'approval',placeholder:'e.g. MRF/RML/2026/045'},
  {name:'approvedOn',label:'Approval date',type:'date',required:true,group:'approval'},
  {name:'openings',label:'Openings',type:'number',required:true,group:'approval'},
  {name:'companyId',label:'Legal company',type:'search',required:true,group:'legal'},
  {name:'plantId',label:'Legal plant',type:'search',required:true,group:'legal'},
  {name:'departmentId',label:'Legal department',type:'search',required:true,group:'legal'},
  {name:'costCenterId',label:'Cost centre',type:'search',group:'working'},
  {name:'oumisPostId',label:'OUMIS working post',type:'search',group:'working'},
  {name:'workLocationId',label:'Work location',type:'search',group:'working'},
  {name:'positionId',label:'Position master',type:'search',group:'working'},
  {name:'managerId',label:'Hiring / reporting manager',type:'search',required:true,group:'reviewers'},
  {name:'gradeId',label:'Grade',type:'search',group:'pay'},
  {name:'annualCtcMin',label:'Min annual fixed CTC',type:'number',required:true,group:'pay'},
  {name:'annualCtcMax',label:'Max annual fixed CTC',type:'number',required:true,group:'pay'},
  {name:'currency',label:'Currency',type:'search',required:true,group:'pay',options:Intl.supportedValuesOf('currency').map(value=>({value,label:value}))},
]
const ids = ['companyId','plantId','departmentId','costCenterId','oumisPostId','workLocationId','positionId','managerId','gradeId']

export function ApprovedPositionForm({position,onDone}:{position?:ApprovedPosition;onDone:()=>void}) {
  const { covers, me } = useAccess()
  // in use by a candidate: a Super Admin edits the other terms, only Master Control the reporting manager and HOD (2026-12-29)
  const inUse = !!position && !position.editable
  const locked = inUse && !me?.canMasterControl
  const queryClient = useQueryClient()
  const draft = useIntakeDraft({ kind: 'VACANCY' }, !position, onDone)
  const lastSection = useRef('approval')
  // today in India, never toISOString (yesterday before 05:30)
  const [initial] = useState(() => ({ ...toFormValues(fields,position ?? {approvedOn:todayDay(),openings:1,currency:'INR'}), ...(position ? { hodId: String(position.hodId) } : {}) }))
  const [currencyChosen, setCurrencyChosen] = useState(!!position)
  const [values,setValues] = useState<FormValues>(initial)
  const [managerSearch,setManagerSearch] = useState('')
  const [hodSearch,setHodSearch] = useState('')
  const managerQuery = useDeferredValue(managerSearch)
  const hodQuery = useDeferredValue(hodSearch)
  const [chosenManager,setChosenManager] = useState<Option|null>(position?{value:String(position.managerId),label:`${position.manager.name} · ${position.manager.employeeCode}`}:null)
  const [chosenHod,setChosenHod] = useState<Option|null>(position?{value:String(position.hodId),label:`${position.hod.name} · ${position.hod.employeeCode}`}:null)
  // false until HR picks an HOD, so the working post's appointed HOD can fill in
  const [hodTouched,setHodTouched] = useState(!!position)
  const companyId = Number(values.companyId) || 0, plantId = Number(values.plantId) || 0, departmentId = Number(values.departmentId) || 0
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const plants = useQuery({...orpc.organization.plants.list.queryOptions({input:{companyId}}),enabled:!!companyId})
  const departments = useQuery({...orpc.organization.departments.list.queryOptions({input:{plantId}}),enabled:!!plantId})
  const costCenters = useQuery(orpc.organization.costCenters.list.queryOptions({input:{}}))
  const grades = useQuery(orpc.organization.grades.list.queryOptions())
  const positions = useQuery(orpc.organization.positions.list.queryOptions())
  const locations = useQuery(orpc.organization.workLocations.list.queryOptions())
  const people = useQuery({...orpc.candidates.approvedPositions.people.queryOptions({input:{companyId,plantId,departmentId,costCenterId:Number(values.costCenterId)||undefined,oumisPostId:Number(values.oumisPostId)||undefined,search:managerQuery,hodSearch:hodQuery}}),enabled:!!(companyId&&plantId&&departmentId)})
  const options: Record<string,Option[]> = {
    companyId:(companies.data??[]).filter(c=>covers('ONBOARDING','WRITE',{companyId:c.id})).map(c=>({value:String(c.id),label:`${c.code} · ${c.name}`})),
    plantId:(plants.data??[]).filter(p=>covers('ONBOARDING','WRITE',{companyId,plantId:p.id})).map(p=>({value:String(p.id),label:plantLabel(p)})),
    departmentId:(departments.data??[]).filter(d=>covers('ONBOARDING','WRITE',{companyId,plantId,departmentId:d.id})).map(d=>({value:String(d.id),label:d.name})),
    costCenterId:(costCenters.data??[]).map(c=>({value:String(c.id),label:costCentreLabel(c)})),
    oumisPostId:(people.data?.workingPosts??[]).map(p=>({value:String(p.id),label:`${p.plant.company.code} · ${p.plant.name} · ${p.department.name}`})),
    workLocationId:(locations.data??[]).map(l=>({value:String(l.id),label:l.name})),
    positionId:(positions.data??[]).map(p=>({value:String(p.id),label:p.name})),
    gradeId:(grades.data??[]).map(g=>({value:String(g.id),label:`${g.code} · ${g.name}`})),
    managerId:(managerSearch === managerQuery ? people.data?.people ?? [] : []).map(p=>({value:String(p.id),label:`${p.name} · ${p.employeeCode}`})),
    hodId:(hodSearch === hodQuery ? people.data?.hods ?? [] : []).map(p=>({value:String(p.id),label:`${p.name} · ${p.employeeCode}`})),
  }
  const done = () => { void queryClient.invalidateQueries({queryKey:orpc.candidates.approvedPositions.key()}); onDone() }
  const create = useMutation(orpc.candidates.approvedPositions.create.mutationOptions({onSuccess:done}))
  const update = useMutation(orpc.candidates.approvedPositions.update.mutationOptions({onSuccess:done}))
  const busy = create.isPending||update.isPending||draft.busy
  const dirty = JSON.stringify(values)!==JSON.stringify(initial)
  useProtectIntakeDraft(!position && dirty && !busy, !position && draft.busy)
  const set = (name:string,value:string) => {
    if(name==='managerId')setChosenManager(current=>options.managerId!.find(o=>o.value===value)??(current?.value===value?current:null))
    if(name==='hodId')setChosenHod(current=>options.hodId!.find(o=>o.value===value)??(current?.value===value?current:null))
    if (name === 'currency') setCurrencyChosen(true)
    const site = locations.data?.find(l => l.id === Number(name === 'workLocationId' ? value : values.workLocationId))
    const company = companies.data?.find(c => c.id === Number(name === 'companyId' ? value : values.companyId))
    const country = site?.countryCode ?? company?.countryCode ?? 'IN'
    // Foreign postings can be contracted in INR or USD. Require HR to confirm the pay currency.
    const currencyDefault: FormValues = !currencyChosen && (name === 'companyId' || name === 'workLocationId')
      ? { currency: country === 'IN' ? 'INR' : '' } : {}
    if(name==='companyId'||name==='plantId') { setChosenManager(null); setManagerSearch('') }
    const resetsHod = !hodTouched && ['companyId','plantId','departmentId','costCenterId','oumisPostId'].includes(name)
    if (resetsHod) { setChosenHod(null); setHodSearch('') }
    setValues(v=>({ ...v,...currencyDefault,[name]:value,...(name==='companyId'?{plantId:'',departmentId:'',managerId:'',oumisPostId:''}:{}),...(name==='plantId'?{departmentId:'',managerId:''}:{}),...(name==='costCenterId'?{oumisPostId:''}:{}),...(resetsHod?{hodId:''}:{}),...(locked?{managerId:v.managerId,hodId:v.hodId}:{}) }))
  }
  const placementKey = [companyId, plantId, departmentId, values.costCenterId, values.oumisPostId].join(':')
  const hodDefaultFor = useRef('')
  useEffect(() => {
    // Searching must not put the post's HOD back over the text being typed.
    if (hodTouched || !people.data || hodDefaultFor.current === placementKey) return
    hodDefaultFor.current = placementKey
    const next = people.data.hod
    const id = next ? String(next.id) : ''
    setChosenHod(next ? { value: id, label: `${next.name} · ${next.employeeCode}` } : null)
    setValues(v => v.hodId === id ? v : { ...v, hodId: id })
  }, [people.data, hodTouched, placementKey])
  const prepared = fields.map(f=>({...f,options:options[f.name]??f.options,...(f.name==='plantId'&&{disabled:!companyId,...(!companyId&&{placeholder:'Choose the company first'})}),...(f.name==='departmentId'&&{disabled:!plantId,...(!plantId&&{placeholder:'Choose the plant first'})}),...(['managerId','oumisPostId'].includes(f.name)&&{disabled:!departmentId,...(!departmentId&&{placeholder:f.name==='managerId'?'Choose the department first':'After the department'})}),...(locked&&['managerId','hodId'].includes(f.name)&&{disabled:true,hint:'Only Master Control can change this while candidates use this vacancy'})}))
  const field = (name: string) => { const f = prepared.find((x) => x.name === name)!; return <FieldInput key={name} field={f} value={values[name] ?? ''} onChange={(v) => set(name, v)} disabled={busy} /> }

  const left = (groups: string[]) => fields.filter((f) => groups.includes(f.group!) && f.required && !values[f.name]?.trim()).length
  const leftOf = { approval: left(['approval']), placement: left(['legal']), reviewers: left(['reviewers']) + (values.hodId?.trim() ? 0 : 1), pay: left(['pay']) }
  const totalLeft = leftOf.approval + leftOf.placement + leftOf.reviewers + leftOf.pay
  const min = Number(values.annualCtcMin) || 0, max = Number(values.annualCtcMax) || 0
  const rangeWrong = !!min && !!max && max < min
  const save = () => {
    const data = fromFormValues(fields,values)
    for(const id of ids) data[id] = values[id] ? Number(values[id]) : null
    const hodId = Number(values.hodId)
    if (!hodId) return
    const input = {...data,hodId} as Parameters<typeof client.candidates.approvedPositions.create>[0]
    if(position) update.mutate({...input,id:position.id,expectedUpdatedAt:position.updatedAt})
    else create.mutate({...input, draftRevision: draft.revision})
  }

  // the live preview reads the labels the pickers show
  const labelOf = (name: string) => options[name]?.find((o) => o.value === values[name])?.label ?? (name === 'managerId' ? chosenManager?.label : undefined)
  const currency = /^[A-Za-z]{3}$/.test(values.currency ?? '') ? values.currency!.toUpperCase() : ''
  const approvedOn = fromDateInput(values.approvedOn ?? '')
  const draftDetails = () => ({ values: { ...values, managerLabel: chosenManager?.label ?? '', hodLabel: chosenHod?.label ?? '' }, section: lastSection.current })

  return <FormDrawer
    onClose={onDone}
    width={800}
    bodyClassName="border-t bg-surface-2/50"
    title={<span className="flex items-center gap-1">{position?'Edit approved vacancy':'Record approved vacancy'}<InfoTip label="What an approved vacancy is">A vacancy already approved outside RashmiOne (a manpower request, a management e-mail...). Recording it here lets HR start candidates against it; each candidate's own terms still go through the hiring review.</InfoTip></span>}
    dirty={dirty}
    busy={busy}
    footer={<>
      <p role="status" className={cn('mr-auto flex items-center gap-1.5 text-xs font-medium', totalLeft ? 'text-muted-foreground' : 'text-positive-ink')}>
        {totalLeft ? <><span className="grid size-5 place-items-center rounded-full bg-gold-soft text-xs text-foreground tabular-nums">{totalLeft}</span><span className="sm:hidden">left</span><span className="hidden sm:inline">required {totalLeft === 1 ? 'item' : 'items'} left</span></> : <><Check className="size-4" /> Ready to save</>}
      </p>
      {!position && <IntakeDraftActions part="save" draft={draft} disabled={busy} read={draftDetails} />}
      <DrawerCancel disabled={busy}/>
      <Button variant="gold" disabled={!!totalLeft||rangeWrong||busy||people.isFetching} onClick={save}>{busy?'Saving…':<>Save<span className="hidden sm:inline">approved vacancy</span></>}</Button>
    </>}
  >
    {/* the vacancy as it will be listed - the one dark block of the drawer, one row */}
    <section aria-label="Preview" className="flex items-center gap-4 rounded-2xl bg-hero px-4 py-3 text-hero-foreground">
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-lg font-light tracking-tight', !values.title?.trim() && 'text-hero-muted')}>{values.title?.trim() || 'Vacancy title'}</p>
        <p className="truncate text-xs text-hero-muted">{[values.approvalReference?.trim() || 'Approval reference', labelOf('companyId')?.split(' · ')[0], labelOf('departmentId'), approvedOn && `approved ${formatDate(approvedOn)}`].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <p className={cn('font-light tabular-nums', min || max ? 'text-gold' : 'text-hero-muted')}>{!currency ? 'Choose currency' : min || max ? `${min ? formatMoney(min, currency) : '…'} – ${max ? formatMoney(max, currency) : '…'}` : 'Pay range'}</p>
        <p className="text-xs text-hero-muted">annual fixed CTC</p>
      </div>
      <div className="shrink-0 border-l border-hero-foreground/15 pl-4 text-right">
        <p className="text-3xl leading-none font-light tabular-nums">{Number(values.openings) || 0}</p>
        <p className="mt-0.5 text-xs text-hero-muted">{Number(values.openings) === 1 ? 'opening' : 'openings'}</p>
      </div>
    </section>

    {!position && <IntakeDraftActions part="resume" draft={draft} disabled={busy} dirty={dirty}
      read={draftDetails}
      restore={({ values: saved, section }) => {
        setValues(saved)
        setCurrencyChosen(!!saved.currency)
        setChosenManager(saved.managerId ? { value: saved.managerId, label: saved.managerLabel ?? '' } : null)
        setChosenHod(saved.hodId ? { value: saved.hodId, label: saved.hodLabel ?? '' } : null)
        setHodTouched(!!saved.hodId)
        lastSection.current = section
        requestAnimationFrame(() => document.getElementById('vacancy-' + section)?.scrollIntoView({ block: 'start' }))
      }} />}
    <Card section='approval' onFocus={() => { lastSection.current = 'approval' }} icon={FileCheck2} title="Approval" left={leftOf.approval} info="Copy the reference and date from the approval itself (manpower request, management e-mail or note), so every hire can be traced back to it. Openings is how many people may be hired against it.">
      <div className="@container"><div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3 @2xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_minmax(0,1fr)_6rem]"><div className="col-span-2 grid gap-3 @md:grid-cols-2 @2xl:contents">{['title','approvalReference'].map(field)}</div>{['approvedOn','openings'].map(field)}</div></div>
    </Card>

    <Card section='placement' onFocus={() => { lastSection.current = 'placement' }} icon={Building2} title="Placement" left={leftOf.placement} info="The legal company, plant and department employ the person (payroll, PF, the employee code). The working allocation is optional: a cost centre and OUMIS post may belong to another group company - the legal employer stays as above.">
      <div className="@container space-y-3">
        <div className="grid gap-3 @md:grid-cols-3">{['companyId','plantId','departmentId'].map(field)}</div>
        <div className="space-y-2 rounded-xl bg-surface-2/60 p-3">
          <p className="text-xs font-medium">Working allocation <span className="font-normal text-muted-foreground">· optional</span></p>
          <div className="grid gap-3 @md:grid-cols-2 @2xl:grid-cols-4">{['costCenterId','oumisPostId','workLocationId','positionId'].map(field)}</div>
        </div>
      </div>
    </Card>

    <Card section='reviewers' onFocus={() => { lastSection.current = 'reviewers' }} icon={UsersRound} title="Reviewers" left={leftOf.reviewers} info="Type a name or employee ID. Any active employee with a login can be the reporting manager, in any company or plant. Any current HOD can be the HOD approver; the working post's appointed HOD is filled in when there is one. A different appointed HOD can still be chosen for one candidate when the review is sent.">
      <div className="@container">
        <div className="grid gap-3 @md:grid-cols-2">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="field-managerId" className="text-xs font-medium text-muted-foreground">Hiring / reporting manager <span className="text-negative-ink">*</span></Label>
            <SearchableSelect id="field-managerId" value={values.managerId ?? ''} onChange={(v) => set('managerId', v)} onQuery={setManagerSearch} selectedOption={chosenManager} options={options.managerId ?? []} disabled={!departmentId || busy} placeholder={departmentId ? 'Type a name or employee ID' : 'Choose the department first'} className="h-9 w-full rounded-xl bg-card" />
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor="field-hodId" className="text-xs font-medium text-muted-foreground">HOD approver <span className="text-negative-ink">*</span></Label>
            <SearchableSelect id="field-hodId" value={values.hodId ?? ''} onChange={(v) => { setHodTouched(true); set('hodId', v) }} onQuery={(q) => { if (q.trim()) setHodTouched(true); setHodSearch(q) }} selectedOption={chosenHod} options={options.hodId ?? []} disabled={!departmentId || busy || locked} placeholder={departmentId ? (people.isLoading ? 'Checking…' : 'Type a name or employee ID') : 'Choose the department first'} className="h-9 w-full rounded-xl bg-card" />
          </div>
        </div>
        {inUse && !locked && <p className="mt-2 text-xs text-muted-foreground">Candidates use this vacancy. Hiring reviews already sent keep their reviewers; reviews sent from now on use the people chosen here.</p>}
      </div>
    </Card>

    <Card section='pay' onFocus={() => { lastSection.current = 'pay' }} icon={Wallet} title="Grade & pay" left={leftOf.pay} info="The range of the yearly FIXED cost to company a candidate may be offered; performance pay is separate and not part of it. The grade is optional - when set, the candidate's grade must match.">
      <div className="@container space-y-2">
        <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_6rem]"><div className="col-span-2 grid grid-cols-[minmax(0,1fr)_6rem] gap-3 @2xl:contents">{field('gradeId')}<div className="@2xl:order-last">{field('currency')}</div></div>{['annualCtcMin','annualCtcMax'].map(field)}</div>
        {rangeWrong && <p role="alert" className="text-xs font-medium text-negative-ink">The maximum is below the minimum.</p>}
      </div>
    </Card>

    <FormError error={create.error??update.error??people.error??companies.error??plants.error??departments.error??costCenters.error??grades.error??positions.error??locations.error}/>
  </FormDrawer>
}

// one card of the form: icon, title, its (i), and what is still required
function Card({ icon: Icon, title, info, left, children, section, onFocus }: { section: string; onFocus: () => void; icon: LucideIcon; title: string; info: string; left: number; children: React.ReactNode }) {
  return (
    <section id={'vacancy-' + section} onFocus={onFocus} className="rounded-lg border border-border/75 bg-card p-4">
      <header className="mb-3 flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground"><Icon className="size-4" /></span>
        <h3 className="flex min-w-0 flex-1 items-center gap-0.5 text-sm font-semibold tracking-tight">{title}<InfoTip label={`About ${title.toLowerCase()}`}>{info}</InfoTip></h3>
        {left ? <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 text-xs font-medium tabular-nums">{left} required left</span>
          : <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-positive-ink"><Check className="size-3.5" />Complete</span>}
      </header>
      {children}
    </section>
  )
}
