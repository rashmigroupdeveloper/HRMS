import { type ReactNode, useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatMoney } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { orpc } from '@/lib/orpc'
import { createBudget, type Budget, type BudgetOptions, type BudgetRow, type Costs } from '../travel-budget-labels'

type Choice = [value: string, label: string]
const choices = (values: readonly string[]): Choice[] => values.map(value => [value, value])
const deskChoices: Choice[] = [['SELF', 'Self-arranged'], ['TRAVEL_DESK', 'Travel Desk'], ['SEATD', 'SEATD']]
const grid = 'grid grid-cols-1 gap-3 sm:grid-cols-2'
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring'
const currencies = Intl.supportedValuesOf('currency')

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return <label htmlFor={id} className="grid min-w-0 content-start gap-1 text-xs font-medium">{label}{children(id)}</label>
}

function Pick({ label, value, options, change }: { label: string; value: string; options: Choice[]; change: (value: string) => void }) {
  return <Field label={label}>{id => <select id={id} className={selectClass} value={value} onChange={e => change(e.target.value)}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>}</Field>
}

function Amount({ label, value, change, integer = false }: { label: string; value: number; change: (value: number) => void; integer?: boolean }) {
  return <Field label={label}>{id => <Input id={id} type="number" min={0} step={integer ? 1 : 0.01} value={value || ''} placeholder="0" onChange={e => change(Math.max(0, Number(e.target.value)))} />}</Field>
}

function Text({ label, value, change, type = 'text', multiline = false }: { label: string; value: string; change: (value: string) => void; type?: string; multiline?: boolean }) {
  return <Field label={label}>{id => multiline ? <Textarea id={id} value={value} onChange={e => change(e.target.value)} /> : <Input id={id} type={type} value={value} onChange={e => change(e.target.value)} />}</Field>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-3 rounded-2xl border bg-card p-4"><h3 className="text-sm font-semibold">{title}</h3>{children}</section>
}

export function BudgetEditor({ options, row, close }: { options: BudgetOptions; row?: BudgetRow; close: () => void }) {
  const cache = useQueryClient()
  const [initial] = useState(() => row?.budget ?? createBudget(options.months[0] ?? ''))
  const [items, setItems] = useState<{ budget: Budget; file?: File }[]>([{ budget: initial }])
  const [active, setActive] = useState(0)
  const { budget, file } = items[active]!
  const [estimateInput, setEstimateInput] = useState(initial)
  useEffect(() => {
    const timer = setTimeout(() => setEstimateInput(budget), 350)
    return () => clearTimeout(timer)
  }, [budget])
  const estimate = useQuery({ ...orpc.travelBudgets.estimate.queryOptions({ input: estimateInput }), enabled: row?.status !== 'APPROVED' })
  const [removeAttachment, setRemoveAttachment] = useState(false)
  const [closed, setClosed] = useState(false)
  const amend = row?.status === 'APPROVED'
  const procedure = amend ? orpc.travelBudgets.amendApproved : orpc.travelBudgets.save
  const onSaved = () => {
    void cache.invalidateQueries({ queryKey: orpc.travelBudgets.key() })
    void cache.invalidateQueries({ queryKey: orpc.approvals.key() })
    setClosed(true)
  }
  const save = useMutation(procedure.mutationOptions({ onSuccess: onSaved }))
  const batch = useMutation(orpc.travelBudgets.saveBatch.mutationOptions({ onSuccess: onSaved }))
  const pending = save.isPending || batch.isPending
  const dirty = items.length > 1 || JSON.stringify(budget) !== JSON.stringify(initial) || !!file || removeAttachment
  const domestic = budget.travelType === 'Domestic'
  const level = amend ? row?.snapshot?.level : domestic ? options.domesticLevel : options.internationalLevel
  const update = <K extends keyof Budget>(key: K, value: Budget[K]) => setItems(previous => previous.map((item, index) =>
    index === active || key === 'travelMonth' || key === 'travelType' ? { ...item, budget: { ...item.budget, [key]: value } } : item))
  const setFile = (next: File | undefined) => setItems(previous => previous.map((item, index) => index === active ? { ...item, file: next } : item))
  const add = () => {
    setItems(previous => [...previous, { budget: { ...createBudget(budget.travelMonth), travelType: budget.travelType } }])
    setActive(items.length)
  }
  const remove = () => {
    setItems(previous => previous.filter((_, index) => index !== active))
    setActive(Math.max(0, active - 1))
  }
  const persist = (intent: 'draft' | 'submit') => {
    if (items.length > 1) batch.mutate({ items, intent })
    else save.mutate({ budget, intent, file, removeAttachment, record: row ? { id: row.id, revision: row.revision } : undefined })
  }

  return (
    <FormDrawer width={740} title={row ? `Edit ${row.reference}` : 'New travel budget'} description={level ? `${level} travel policy` : 'Travel policy level needs to be assigned before submission.'} onClose={close} closed={closed} dirty={!closed && dirty} busy={pending}
      footer={<div className="space-y-2">
        <FormError error={save.error ?? batch.error} />
        <div className="flex flex-wrap justify-end gap-2">
        <DrawerCancel />
        {!amend && row?.status !== 'PENDING' && <Button variant="secondary" onClick={() => persist('draft')} disabled={pending}>Save draft</Button>}
        <Button variant="gold" onClick={() => persist('submit')} disabled={pending || (!level && !amend)}>{pending ? 'Saving…' : amend ? 'Save amendment' : row?.status === 'SENT_BACK' || row?.status === 'PENDING' ? 'Resubmit' : 'Send for approval'}</Button>
        </div>
      </div>}>
      <FormError error={estimate.error} />
      {!row && <div className="flex flex-wrap items-center justify-between gap-2" aria-label="Budget trips">
        {items.length > 1 && <div className="flex flex-wrap gap-1">{items.map((_, index) => <Button key={index} variant={active === index ? 'secondary' : 'ghost'} size="sm" aria-pressed={active === index} onClick={() => setActive(index)}>Trip {index + 1}</Button>)}</div>}
        <div className="ml-auto flex items-center gap-2">
          {items.length > 1 && <Button variant="ghost" size="sm" onClick={remove}><Trash2 /> Remove trip</Button>}
          <Button variant="secondary" size="sm" disabled={items.length >= 20} onClick={add}><Plus /> Add trip</Button>
        </div>
      </div>}
      {!amend && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-hero px-4 py-3 text-hero-foreground">
        <div><p className="text-xs">Estimated budget</p>{estimate.isPending ? <Skeleton className="mt-1 h-6 w-28 bg-hero-foreground/10" /> : estimate.data && <p className="text-xl tabular-nums">{formatMoney(estimate.data.total, estimateInput.travelType === 'Domestic' ? 'INR' : estimateInput.currency)}</p>}</div>
        <div className="text-right"><p className="text-xs">Maximum advance</p>{estimate.isPending ? <Skeleton className="ml-auto mt-1 h-4 w-20 bg-hero-foreground/10" /> : estimate.data && <p className="text-sm tabular-nums">{formatMoney(estimate.data.maxAdvance, estimateInput.travelType === 'Domestic' ? 'INR' : estimateInput.currency)}</p>}</div>
      </div>}
      <BudgetFields budget={budget} update={update} options={options} seaReviewer={amend ? row?.snapshot?.seaReviewer : options.seaReviewer} />
      <Section title="Supporting document">
        <Field label="Attachment (PDF, JPG or PNG, up to 5 MB)">{id => <Input key={active} id={id} type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => setFile(e.target.files?.[0])} />}</Field>
        {file && <p className="break-all text-xs text-muted-foreground">{file.name}</p>}
        {row?.attachment && <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={removeAttachment} onChange={e => setRemoveAttachment(e.target.checked)} /> Remove {row.attachment.name}</label>}
      </Section>
    </FormDrawer>
  )
}

export function BudgetFields({ budget, update, options, seaReviewer, review = false }: {
  budget: Budget
  update: <K extends keyof Budget>(key: K, value: Budget[K]) => void
  options: Pick<BudgetOptions, 'regions' | 'domesticCities'> & { months?: string[] }
  seaReviewer?: boolean
  review?: boolean
}) {
  const domestic = budget.travelType === 'Domestic'
  const sea = !domestic && budget.region === 'South East Asia'
  const c = budget.costs
  const months = Array.from(new Set([...(options.months ?? []), budget.travelMonth]))
  const costs = <K extends keyof Costs>(key: K, value: Costs[K]) => update('costs', { ...c, [key]: value })
  const amount = (label: string, key: { [K in keyof Costs]-?: Costs[K] extends number ? K : never }[keyof Costs], integer = false) =>
    <Amount label={label} value={c[key]} change={value => costs(key, value)} integer={integer} />
  return <>
      <Section title="Itinerary">
        <div className={grid}>
          {!review && <><Pick label="Travel type" value={budget.travelType} options={choices(['Domestic', 'International'])} change={value => update('travelType', value as Budget['travelType'])} />
          <Pick label="Travel month" value={budget.travelMonth} options={months.map(month => [month, new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01`))])} change={value => update('travelMonth', value)} /></>}
          <Text label="Travel from" value={budget.fromLocation} change={value => update('fromLocation', value)} />
          <Text label="Travel to" value={budget.toLocation} change={value => update('toLocation', value)} />
          <Text label="Travel start" type="date" value={budget.travelStart} change={value => update('travelStart', value)} />
          <Text label="Travel end" type="date" value={budget.travelEnd} change={value => update('travelEnd', value)} />
          {domestic
            ? <Field label="Destination city">{id => <><Input id={id} list={`${id}-cities`} value={budget.city} onChange={event => update('city', event.target.value)} /><datalist id={`${id}-cities`}>{options.domesticCities.map(city => <option value={city} key={city} />)}</datalist></>}</Field>
            : <><Pick label="Region" value={budget.region} options={[[ '', 'Choose region' ], ...choices(options.regions.filter(region => !review || (sea ? region === 'South East Asia' : budget.region === 'Africa' ? region === 'Africa' : !['South East Asia', 'Africa'].includes(region))))]} change={value => update('region', value as Budget['region'])} />
              {!review && <Pick label="Currency" value={budget.currency} options={choices(currencies)} change={value => update('currency', value)} />}
              {budget.region === 'Others' && <Text label="Specify region" value={budget.regionOther} change={value => update('regionOther', value)} />}</>}
        </div>
        <Text label="Purpose of travel" value={budget.purposeOfTravel} change={value => update('purposeOfTravel', value)} multiline />
      </Section>
      {domestic ? <DomesticTransport costs={c} change={costs} /> : (
        <Section title="Travel and local transport">
          <div className={grid}>
            <Pick label="Air ticket booking" value={c.airBooking} options={deskChoices.slice(0, sea ? 3 : 2)} change={value => costs('airBooking', value as Costs['airBooking'])} />
            {amount('Lowest logical airfare', 'lowestLogicalAirfare')}
            {amount('Flying hours', 'flyingHour')}
            {sea ? <>{amount('Transport per day', 'localTransportPerDay')}{amount('Transport days', 'localTransportDays', true)}</> : amount('Total local transport', 'localTransport')}
          </div>
        </Section>
      )}
      <Section title="Accommodation and meals">
        <div className={grid}>
          <Pick label="Hotel booking" value={c.hotelBooking} options={deskChoices.slice(0, sea ? 3 : 2)} change={value => costs('hotelBooking', value as Costs['hotelBooking'])} />
          {amount('Hotel budget per night', 'hotelBudgetPerNight')}
          {amount('Hotel nights', 'noOfNights', true)}
          {domestic && <>{amount('Own arrangement per night', 'ownArrangementBudgetPerNight')}{amount('Own arrangement nights', 'ownArrangementNoOfNights', true)}</>}
          {sea ? <>{amount('Meal allowance per day', 'dailyAllowancePerDay')}{amount('Meal allowance days', 'dailyAllowanceDays', true)}</> : amount('Food and meals', 'dailyAllowance')}
        </div>
      </Section>
      {!domestic && <Section title="Visa">
        <div className={grid}>
          <Text label="Visa status" value={c.visaStatus} change={value => costs('visaStatus', value)} />
          <Pick label="Visa booking" value={c.visaBooking} options={deskChoices.slice(0, sea ? 3 : 2)} change={value => costs('visaBooking', value as Costs['visaBooking'])} />
          {amount('Visa cost', 'visaCost')}
        </div>
      </Section>}
      <Section title="Other costs">
        <div className={grid}>
          {amount('Miscellaneous expense', 'miscellaneousExpense')}
          {amount('Advance requested', 'advanceRequired')}
          {sea && seaReviewer && <>{amount('Admin expense', 'adminExpense')}{amount('BD expense', 'bdExpense')}</>}
        </div>
        {domestic && c.ownArrangementBudgetPerNight > 0 && <Text label="Own arrangement reason" value={c.ownArrangementReason ?? ''} change={value => costs('ownArrangementReason', value)} multiline />}
        {c.advanceRequired > 0 && <Text label="Advance reason" value={c.advanceReason ?? ''} change={value => costs('advanceReason', value)} multiline />}
        {c.miscellaneousExpense > 0 && <Text label="Reason for miscellaneous expense" value={c.miscellaneousReason} change={value => costs('miscellaneousReason', value)} multiline />}
        {!domestic && <Text label="Justification for exceeding policy limit" value={c.limitExceedReason} change={value => costs('limitExceedReason', value)} multiline />}
        <Text label="Remarks" value={c.remarks} change={value => costs('remarks', value)} multiline />
      </Section>
  </>
}

function DomesticTransport({ costs, change }: { costs: Costs; change: <K extends keyof Costs>(key: K, value: Costs[K]) => void }) {
  const legs = costs.travelModes
  const local = costs.localConveyanceDetails
  const replaceLeg = (index: number, patch: Partial<Costs['travelModes'][number]>) => change('travelModes', legs.map((row, i) => i === index ? { ...row, ...patch } : row))
  const replaceLocal = (index: number, patch: Partial<Costs['localConveyanceDetails'][number]>) => change('localConveyanceDetails', local.map((row, i) => i === index ? { ...row, ...patch } : row))
  return <>
    <Section title="Travel modes">
      {legs.map((row, index) => <div key={index} className="space-y-2 rounded-xl bg-surface-2 p-3">
        <div className={grid}>
          <Pick label="Mode" value={row.mode} options={choices(['Air', 'Train', 'Bus'])} change={mode => replaceLeg(index, { mode: mode as typeof row.mode, deskBooked: mode !== 'Bus' && row.deskBooked })} />
          {row.mode !== 'Bus' && <Text label={`${row.mode} class`} value={row.travelClass} change={travelClass => replaceLeg(index, { travelClass })} />}
          <Amount label={`${row.mode} budget`} value={row.amount} change={value => replaceLeg(index, { amount: value })} />
          {row.mode === 'Air' && <Amount label="Flying hours" value={row.flyingHour} change={flyingHour => replaceLeg(index, { flyingHour })} />}
        </div>
        <div className="flex items-center justify-between gap-2">
          {row.mode !== 'Bus' && <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={row.deskBooked} onChange={e => replaceLeg(index, { deskBooked: e.target.checked })} /> Book through Travel Desk</label>}
          <Button className="ml-auto" size="icon" variant="ghost" onClick={() => change('travelModes', legs.filter((_, i) => i !== index))} aria-label="Remove travel mode"><Trash2 /></Button>
        </div>
      </div>)}
      <Button variant="secondary" onClick={() => change('travelModes', [...legs, { mode: 'Air', travelClass: '', amount: 0, flyingHour: 0, deskBooked: false }])}><Plus /> Add travel mode</Button>
    </Section>
    <Section title="Local conveyance">
      <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={costs.localTravelRequired} onChange={e => { change('localTravelRequired', e.target.checked); if (!e.target.checked) change('localConveyanceDetails', []) }} /> Local travel required</label>
      {costs.localTravelRequired && <>
        {local.map((row, index) => <div key={index} className="space-y-2 rounded-xl bg-surface-2 p-3">
          <div className={grid}>
            <Pick label="Type" value={row.mode} options={[[ 'auto', 'Auto' ], [ 'cab', 'Cab' ], [ 'self_vehicle', 'Self vehicle' ]]} change={mode => replaceLocal(index, { mode: mode as typeof row.mode })} />
            <Amount label="Budget amount" value={row.amount} change={value => replaceLocal(index, { amount: value })} />
            {row.mode === 'self_vehicle' && <>
              <Pick label="Vehicle" value={row.vehicleType} options={[[ '', 'Choose vehicle' ], [ 'two_wheeler', 'Two wheeler' ], [ 'four_wheeler', 'Four wheeler' ]]} change={value => replaceLocal(index, { vehicleType: value as typeof row.vehicleType })} />
              <Amount label="Distance (km)" value={row.distanceKm} change={distanceKm => replaceLocal(index, { distanceKm })} />
            </>}
          </div>
          <Button size="icon" variant="ghost" onClick={() => change('localConveyanceDetails', local.filter((_, i) => i !== index))} aria-label="Remove conveyance"><Trash2 /></Button>
        </div>)}
        <Button variant="secondary" onClick={() => change('localConveyanceDetails', [...local, { mode: 'auto', vehicleType: '', distanceKm: 0, amount: 0 }])}><Plus /> Add conveyance</Button>
      </>}
    </Section>
  </>
}
