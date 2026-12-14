import { ReplacementComparison } from './ReplacementComparison'
import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, ChevronRight, Clock3, GitBranch, LockKeyhole, MailCheck, TriangleAlert, UserRoundCheck } from 'lucide-react'
import { Link } from 'react-router'
import { useAccess } from '@/hooks/useAccess'
import { Button } from '@/components/ui/button'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { HiringApprovalSkeleton } from '@/components/skeletons/onboarding/HiringApprovalSkeleton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { client, orpc } from '@/lib/orpc'
import { STAGE_TITLE, type StageKey } from '@/lib/form-values'
import { cn, formatDateTime, openPdf } from '@/lib/utils'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

type View = Awaited<ReturnType<typeof client.candidates.recruitment.view>>
type Pick = { id: number; name: string; code: string }

function ApproverPicker({ candidateId, kind, picked, onPick }: {
  candidateId: number
  kind: 'manager' | 'hod'
  picked: Pick | null
  onPick: (person: Pick | null) => void
}) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const label = (p: Pick) => p.code ? `${p.name} · ${p.code}` : p.name
  useEffect(() => {
    const t = setTimeout(() => setQ(typed === (picked ? label(picked) : '') ? '' : typed.trim()), 200)
    return () => clearTimeout(t)
  }, [typed, picked])
  const options = useQuery(orpc.candidates.recruitment.people.queryOptions({ input: { id: candidateId, kind, q } }))
  const suggested = options.data?.suggested
  const items = [...new Map([...(picked ? [picked] : []), ...(!q && suggested ? [suggested] : []), ...(options.data?.people ?? [])].map(p => [p.id,p])).values()]
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{kind === 'manager' ? 'Reporting Manager' : 'HOD'}</label>
      <Combobox<Pick> items={items} filter={null} value={picked} onValueChange={onPick} onInputValueChange={setTyped}
        itemToStringLabel={label} itemToStringValue={(p) => String(p.id)} isItemEqualToValue={(a,b) => a.id === b.id} autoHighlight>
        <ComboboxInput id={id} placeholder="Search name or employee code" className="h-11 w-full rounded-xl bg-card text-foreground" showClear={!!picked} />
        <ComboboxContent>
          <ComboboxEmpty>{options.isFetching ? 'Searching…' : 'No eligible employees match.'}</ComboboxEmpty>
          <ComboboxList>{(p: Pick) => <ComboboxItem key={p.id} value={p}><span className="min-w-0 truncate">{p.name}</span><span className="ml-auto pl-2 text-xs text-muted-foreground">{p.code}</span></ComboboxItem>}</ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FormError error={options.error} />
      {suggested && !picked && <button type="button" className="block text-left text-sm font-medium underline decoration-gold underline-offset-4" onClick={() => onPick(suggested)}>{kind==='hod'?'Use current HOD':'Use approved manager'}: {suggested.name}</button>}
      {kind==='manager'&&!suggested&&!options.isPending&&<p className="text-xs text-muted-foreground">Review the approved vacancy’s reporting manager before submitting.</p>}
      {kind === 'hod' && !suggested && !options.isPending && <p className="text-xs text-muted-foreground">Appoint the HOD for this plant and department in Organization before submitting.</p>}
    </div>
  )
}


export function RecruitmentApprovalPanel({ id, view, error, loading, action, onRetry, unsetStages = [] }: {
  id: number
  // the later stages the offer has no planned pay for - sending warns (optional - the user, 2026-12-13)
  unsetStages?: StageKey[]
  view: View | undefined
  error: unknown
  loading: boolean
  onRetry: () => void
  action?: { label: string; run: () => void } | undefined
}) {
  const [editing, setEditing] = useState(false)
  const [manager, setManager] = useState<Pick | null>(null)
  const [hod, setHod] = useState<Pick | null>(null)
  // the LOI the review is sent with (the user, 2026-12-13): reviewers open it; once approved it is the one sent
  const [loi, setLoi] = useState<number | null>(null)
  const [loiError, setLoiError] = useState<string | null>(null)
  const loiTemplates = useQuery({ ...orpc.candidates.offerLetters.templates.queryOptions({ input: { id, kind: 'LETTER_OF_INTENT' } }), enabled: editing })
  const cache = useQueryClient()
  const { can } = useAccess()
  const row = view?.row
  const held = !!row?.heldReason
  const pending = row?.status === 'PENDING' && !view?.changed && !held
  const needsNew = !row || !!row.heldReason || view?.changed || ['SENT_BACK','REJECTED','CANCELLED'].includes(row.status)
  const doneCount = view?.ready ? 4 : needsNew ? 0 : row?.stage ?? 0
  const combined = !!row && row.manager.id === row.hod.id
  // the real flow (the user, 2026-12-12): a sent review shows the steps copied onto it; a new one, the chain it will follow -
  // the company's own Hiring / LOI chain, else the shared one; with none usable, sending waits for the chain to be set up
  const route = view?.route
  const noRoute = needsNew && !!route && !route.usable
  const roles = (row && !needsNew ? row.roles : route?.roles) ?? []
  // the person a role step is named to on the chain (or the sent review), else anyone holding the role
  const named = ((row && !needsNew ? row.approvers : route?.approvers) ?? []).map(p => p ? (p.employeeCode ? `${p.name} · ${p.employeeCode}` : p.name) : null)
  const stages = ['Reporting Manager', 'HOD', roles[0] ?? 'Role step', roles[1] ?? 'Final role step']
  const workflow = ['HR submission', ...stages]
  // the vacancy already names the manager and the post has an HOD: a first review only needs them confirmed (2026-12-12)
  const prefilled = !row && !!view?.proposed.manager && !!view.proposed.hod
  const personText = (p: { name: string; code: string } | null | undefined) => p ? (p.code ? `${p.name} · ${p.code}` : p.name) : null
  const routeText = !route ? null : row && !needsNew ? 'Steps as copied when this review was sent' : route.source === 'COMPANY' ? `Follows ${route.companyName}'s Hiring / LOI chain` : route.source === 'SHARED' ? 'Follows the shared Hiring / LOI chain (every company)' : null
  const noRouteText = !route ? '' : (route.source === 'NONE' ? `No Hiring / LOI approval chain is set up for ${route.companyName} or for every company.` : !route.isActive ? 'The Hiring / LOI approval chain is switched off.' : 'The Hiring / LOI approval chain needs Reporting Manager → HOD → two different roles.')
    + (can('APPROVAL_CHAINS', 'WRITE') ? ' Set it up before choosing approvers.' : ' Ask someone with Approval rules access to set it up.')
  const heading = held ? 'Approval paused — route needs attention' : view?.ready ? 'Approved to send'
    : pending ? `Waiting for ${combined && doneCount === 0 ? 'Reporting Manager + HOD' : stages[doneCount] ?? 'approval'} approval`
    : error ? 'Approval status unavailable'
    : row ? row.status === 'SENT_BACK' ? 'Returned for changes' : row.status === 'REJECTED' ? 'Approval rejected' : 'Ready for a new review'
    : 'Set up hiring approval'
  const last = row?.decisions.at(-1)
  const open = () => {
    // a first review starts from the vacancy's manager and the post's current HOD (2026-12-12)
    setManager(row?.manager ?? view?.proposed.manager ?? null); setHod(row?.hod ?? view?.proposed.hod ?? null); setLoi(null); setLoiError(null)
    send.reset()
    setEditing(true)
  }
  const send = useMutation(orpc.candidates.recruitment.submit.mutationOptions({
    onSuccess: () => { setEditing(false); void cache.invalidateQueries({ queryKey: orpc.candidates.recruitment.key() }) },
    onError: () => void cache.invalidateQueries({ queryKey: orpc.candidates.recruitment.view.key({ input: { id } }) }),
  }))
  const canSubmit = !!view?.canSubmit
  // the LOI chosen, else the one sent before, else the template suggested for the company and joining type
  const loiId = loi ?? row?.loi?.templateId ?? loiTemplates.data?.suggestedId ?? loiTemplates.data?.templates[0]?.id ?? null
  const loiChosen = loiTemplates.data?.templates.find((t) => t.id === loiId)
  const dirty = (row?.manager ?? view?.proposed.manager)?.id !== manager?.id
    || (row?.hod ?? view?.proposed.hod)?.id !== hod?.id
    || (loi !== null && loi !== (row?.loi?.templateId ?? loiTemplates.data?.suggestedId ?? loiTemplates.data?.templates[0]?.id))
  const changed = (row?.manager.id ?? null) !== (manager?.id ?? null) || (row?.hod.id ?? null) !== (hod?.id ?? null) || (row?.loi?.templateId ?? null) !== loiId
  if (loading) return <HiringApprovalSkeleton />
  if (error) return <section id="hiring-approval" role="alert" className="surface-card p-5 shadow-card"><h2 className="text-base font-semibold">Hiring approval couldn’t load</h2><FormError error={error} /><Button variant="secondary" className="mt-2 rounded-full" onClick={onRetry}>Try again</Button></section>
  if (!row && !canSubmit) return null
  if (!row && noRoute) {
    const editable = can('APPROVAL_CHAINS', 'WRITE')
    return (
      <section id="hiring-approval" className="approval-blocker" aria-labelledby="approval-needed">
        <span className="approval-symbol"><GitBranch aria-hidden /></span>
        <div>
          <h2 id="approval-needed">Hiring approval required</h2>
          <p>{route.source === 'NONE' ? `No hiring rule covers ${route.companyName}.`
            : !route.isActive ? 'The hiring rule is switched off.' : 'The hiring rule needs a reporting manager, an HOD and two distinct role steps.'}
            {' '}{editable ? 'Set up the rule before choosing approvers.' : 'Ask an approval rules administrator to set it up.'}</p>
          <details>
            <summary>View proposed approvers</summary>
            <dl>
              <div><dt>Reporting manager</dt><dd>{personText(view?.proposed.manager) ?? 'Not assigned'}</dd></div>
              <div><dt>HOD</dt><dd>{personText(view?.proposed.hod) ?? 'Not assigned'}</dd></div>
            </dl>
          </details>
        </div>
        {editable && <Button variant="gold" nativeButton={false} render={<Link to="/manage/approval-chains#hiring" />}>Set up approval chain <ArrowRight /></Button>}
      </section>
    )
  }
  // What happens next follows the candidate's real status, so it never says "formal offer is next" after it was sent.
  const status = view?.candidateStatus
  const closed = !!status && ['DECLINED', 'EXPIRED', 'WITHDRAWN', 'BACKED_OUT', 'NO_SHOW'].includes(status)
  const next = ((): { title: string; text: string } => {
    if (closed) return { title: 'Candidate process closed', text: 'No further letters can go out for this candidate.' }
    if (!view?.ready) return !row || needsNew
      ? noRoute ? { title: 'Set up the approval chain', text: 'On Approval rules, Hiring / LOI: Reporting Manager → HOD → two different roles, for this company or every company.' } : { title: prefilled ? 'Confirm the approvers' : 'Prepare the approval route', text: prefilled ? `Check the manager and HOD above, change them if needed, and send. ${stages[2]} and ${stages[3]} then approve.` : `Choose the manager and HOD. ${stages[2]} and ${stages[3]} then approve.` }
      : { title: 'Letter sending is locked', text: `${stages[3]} gives the final approval. Nothing goes to the candidate automatically.` }
    if (status === 'JOINED') return { title: 'Joined', text: 'The candidate has joined. Nothing further is needed from this approval.' }
    if (status === 'ACCEPTED') return { title: 'Offer accepted', text: 'The candidate accepted the formal offer online. Joining formalities come next.' }
    if (closed) return { title: 'Candidate process closed', text: 'No further letters can go out for this candidate.' }
    if (status === 'OFFERED') return view.loiConfirmed
      ? { title: 'Formal offer sent', text: 'Waiting for the candidate to accept the formal offer online.' }
      : { title: 'Letter of Intent sent', text: 'Waiting for the candidate to accept the LOI online. HR can resend the link from the candidate header.' }
    if (view.loiConfirmed) return { title: 'Formal offer unlocked', text: 'The candidate accepted the LOI online. The formal offer is next.' }
    return action
      ? { title: 'Letter of Intent unlocked', text: 'The candidate must accept the LOI before the formal offer opens.' }
      : { title: 'Waiting for candidate', text: 'The candidate must accept the LOI online. HR can resend the link from the candidate header.' }
  })()
  const nextTitle = next.title
  const nextText = next.text
  const nextIcon = view?.ready ? MailCheck : LockKeyhole
  const NextIcon = nextIcon
  const submitted = !!row && !needsNew

  return (
    <section id="hiring-approval" aria-labelledby={loading ? undefined : `approval-heading-${id}`} className="scroll-mt-6 rounded-3xl border border-border/45 bg-card shadow-card">
      <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 p-4 sm:p-5">
          <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <span className="sr-only">Hiring approval</span>
              {<h2 id={`approval-heading-${id}`} className="mt-1 break-words text-[clamp(1.2rem,2.1vw,1.65rem)] leading-tight font-light tracking-tight">{heading}</h2>}
            </div>
            {row && <span className="rounded-full border border-border/60 bg-surface-2/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">Review v{row.revision}</span>}
          </header>
          {routeText && <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><GitBranch className="size-3.5 shrink-0" aria-hidden />{routeText}{route?.source !== 'NONE' && can('APPROVAL_CHAINS') && <Link className="underline underline-offset-4 hover:text-foreground" to="/manage/approval-chains#hiring">Approval rules</Link>}</p>}
          {noRoute && <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-gold-soft/55 px-3 py-2 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{noRouteText}</p>}
          <FormError error={error} />
          <ol aria-label="Approval steps" className="relative mt-4 grid min-w-0 gap-0.5 sm:grid-cols-5 sm:gap-2">
            {workflow.map((label,i) => {
              const step = i-1
              const current = i === 0 ? !submitted : pending && (step === doneCount || combined && doneCount === 0 && step === 1)
              // a role step can be signed ahead with the Reporting Manager's / HOD's own approval (2026-12-13)
              const complete = i === 0 ? submitted : (step < doneCount || !!row?.signed[step]) && !needsNew
              const signer = i > 2 && !needsNew ? row?.signedWith[i - 3] : null
              const who = i === 0 ? row && 'HR team' : i === 1 ? personText(row?.manager ?? view?.proposed.manager) : i === 2 ? personText(row?.hod ?? view?.proposed.hod) : noRoute && i > 2 ? 'Not set up' : signer ? `${personText(signer === 'HOD' ? row?.hod : row?.manager)} · one approval as ${signer}` : named[i - 3] ?? (i === 3 ? 'Any holder of this role' : 'Any holder - final sign-off')
              return (
                <li key={label} aria-current={current && (i === 0 || step === doneCount) ? 'step' : undefined} className="relative flex min-h-11 min-w-0 items-center gap-3 sm:block">
                  {i < workflow.length-1 && <span aria-hidden className={cn('absolute top-1/2 left-3.5 h-[calc(100%+2px)] w-px sm:top-3.5 sm:left-4 sm:h-px sm:w-[calc(100%+0.5rem)]', complete ? 'bg-positive/40' : 'bg-border')} />}
                  <span className={cn('relative z-[1] grid size-7 shrink-0 place-items-center rounded-full text-xs font-medium',
                    complete ? 'bg-positive/15 text-positive-ink' : current ? 'bg-foreground text-background' : 'border border-border bg-card text-muted-foreground')}>
                    {complete ? <Check className="size-3.5" aria-label="Complete" /> : current ? <Clock3 className="size-3.5" aria-label="Current step" /> : String(i+1)}
                  </span>
                  <div className="min-w-0 flex-1 py-0.5 sm:mt-2 sm:py-0">
                    <span className="block text-xs leading-snug font-semibold text-foreground">{label}</span>
                    {<span className="mt-0.5 block break-words text-xs leading-snug text-muted-foreground">{who || (current ? 'Current step' : 'Not assigned')}</span>}
                  </div>
                  {complete && <span className="shrink-0 text-xs text-positive-ink sm:sr-only">Done</span>}
                </li>
              )
            })}
          </ol>
          {combined && <p className="mt-3 flex items-start gap-2 rounded-xl bg-surface-2/65 px-3 py-2 text-xs text-muted-foreground"><UserRoundCheck className="size-4 shrink-0 text-foreground" aria-hidden /> One decision covers both Reporting Manager and HOD.</p>}
          {row?.heldReason && <p role="alert" className="mt-3 text-sm text-negative-ink">{row.heldReason}</p>}
          {needsNew && last?.reason && <p className="mt-3 break-words rounded-xl bg-gold-soft/45 px-3 py-2 text-sm"><strong>{last.actorName}:</strong> {last.reason}</p>}
          {row?.replacementComparison&&<div className="mt-4 border-t border-border/55 pt-4"><ReplacementComparison comparison={row.replacementComparison}/></div>}
          {row && <details className="mt-3 border-t border-border/55 pt-2.5">
            <summary className="cursor-pointer text-xs font-medium text-foreground">Approval history</summary>
            <p className="mt-2 text-xs text-muted-foreground">This version submitted {formatDateTime(row.submittedAt)}.</p>
            <ol className="mt-1 divide-y divide-border/55">{view?.history.flatMap(r => r.decisions.map((d,i) => (
              <li key={`${r.revision}-${i}`} className="py-2 text-sm">
                <span className="font-medium">{d.actorName}</span> · {d.stages.join(' + ')} · {d.action === 'APPROVE' ? 'Approved' : d.action === 'RETURN' ? 'Returned' : 'Rejected'}
                <span className="block text-xs text-muted-foreground">Review v{r.revision} · {formatDateTime(new Date(d.at))}</span>
                {d.reason && <span className="mt-1 block break-words text-sm">{d.reason}</span>}
              </li>
            )))}</ol>
          </details>}
        </div>
        <aside id="hiring-approval-lock" className="flex min-w-0 flex-col justify-center gap-2 rounded-b-3xl border-t border-border/45 bg-surface-2/75 p-4 sm:p-5 lg:rounded-r-3xl lg:rounded-bl-none lg:border-t-0 lg:border-l">
          <div className="flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border/60 bg-card"><NextIcon className="size-4" aria-hidden /></span>
            <p className="text-xs font-medium text-muted-foreground">Next action</p>
          </div>
          {/* the LOI the review was sent with (2026-12-13) */}
          {row?.loi && !needsNew && <p className="flex flex-wrap items-center gap-x-2 text-xs"><span className="text-muted-foreground">LOI</span><span className="font-medium">{row.loi.name}</span><Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => { setLoiError(null); void openPdf(() => client.candidates.recruitment.loiPreview({ requestId: row.requestId }), setLoiError) }}>View LOI</Button></p>}
          {loiError && !editing && <p className="text-xs text-negative-ink">{loiError}</p>}
          {/* what it means goes behind the (i) - CLAUDE.md section 5, explanations behind an info icon */}
          <p className="flex items-center gap-1.5 text-base leading-snug font-semibold">{nextTitle}<InfoTip label={`About: ${nextTitle}`}>{nextText}</InfoTip></p>
          {!loading && action && view?.ready && !error && <Button className="mt-1 w-fit rounded-full" variant="gold" onClick={action.run}>{action.label}<ArrowRight aria-hidden /></Button>}
          {!loading && canSubmit && noRoute && can('APPROVAL_CHAINS', 'WRITE') && <Button variant="gold" className="mt-1 w-fit rounded-full" nativeButton={false} render={<Link to="/manage/approval-chains#hiring" />}>Set up approval chain <ChevronRight aria-hidden /></Button>}
          {!loading && canSubmit && needsNew && !noRoute && <Button variant="gold" className="mt-1 w-fit rounded-full" onClick={open}>{row ? 'Prepare resubmission' : prefilled ? 'Confirm approvers' : 'Choose approvers'} <ChevronRight aria-hidden /></Button>}
          {!loading && canSubmit && !needsNew && route?.usable && <Button variant="ghost" className="mt-0.5 w-fit rounded-full px-0 text-xs hover:bg-transparent hover:underline" onClick={open}>Change approvers</Button>}
        </aside>
      </div>
      {editing && <FormDialog className="approver-dialog max-h-[90dvh] overflow-y-auto rounded-3xl sm:max-w-2xl" onOpenChange={open => { if (!open && !send.isPending) setEditing(false) }} dirty={dirty && !send.isSuccess}>
        <DialogHeader><DialogTitle className="flex items-center gap-2 text-xl font-light tracking-tight">{prefilled ? 'Confirm approvers' : 'Choose approvers'}<InfoTip label="About the approvers">{prefilled ? 'Filled in from the approved vacancy and the post’s current HOD - change either if needed, then send.' : 'Pick the approved reporting manager and the current appointed HOD.'} Submitting starts the internal review; it does not contact the candidate.</InfoTip></DialogTitle></DialogHeader>
        <form id={`hiring-approvers-${id}`} className="space-y-4" onSubmit={(e) => {
          e.preventDefault()
          if (manager && hod && view && !send.isPending && (needsNew || changed)) send.mutate({ id, managerId: manager.id, hodId: hod.id, loiTemplateId: loiId!, expected: row?.id ?? null, expectedCandidate: view.candidateUpdatedAt })
        }}>
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border/55 bg-surface-2/55 p-3"><ApproverPicker candidateId={id} kind="manager" picked={manager} onPick={setManager} /></div>
            <div className="rounded-2xl border border-border/55 bg-surface-2/55 p-3"><ApproverPicker candidateId={id} kind="hod" picked={hod} onPick={setHod} /></div>
          </div>
          <div className="space-y-1.5 rounded-2xl border border-border/55 bg-surface-2/55 p-3">
            <Label htmlFor={`hiring-loi-${id}`} className="flex items-center gap-1.5">
              Letter of Intent
              <InfoTip label="About the LOI of the review">Every reviewer can open this LOI. Once the review is approved it is the LOI sent - another one needs sending the review again.</InfoTip>
            </Label>
            <div className="flex gap-2">
              <NativeSelect id={`hiring-loi-${id}`} className="min-w-0 flex-1 [&_select]:h-10 [&_select]:rounded-xl" value={loiId ? String(loiId) : ''} disabled={loiTemplates.isPending} onChange={(e) => setLoi(Number(e.target.value) || null)}>
                <NativeSelectOption value="">{loiTemplates.isPending ? 'Loading…' : 'Choose the LOI'}</NativeSelectOption>
                {loiTemplates.data?.templates.map((t) => <NativeSelectOption key={t.id} value={String(t.id)}>{t.name}</NativeSelectOption>)}
              </NativeSelect>
              <Button type="button" variant="secondary" className="h-10 rounded-xl" disabled={!loiId} onClick={() => { setLoiError(null); void openPdf(() => client.candidates.offerLetters.preview({ id, templateId: loiId! }), setLoiError) }}>View LOI</Button>
            </div>
            {loiChosen && !loiChosen.ready && <p className="text-xs text-warning-ink">This template has no stamp / signature yet - upload it on Letter templates before the LOI can be sent.</p>}
            {loiTemplates.data && loiTemplates.data.templates.length === 0 && <p className="text-xs text-negative-ink">No active Letter of Intent template for this company - add one on Letter templates.</p>}
            {loiError && <p className="text-xs text-negative-ink">{loiError}</p>}
          </div>
          {manager && hod && manager.id === hod.id && <p className="flex items-center gap-2 rounded-xl bg-gold-soft/55 p-3 text-sm"><UserRoundCheck className="size-4 shrink-0" /> {manager.name} will approve once for both steps.</p>}
          {unsetStages.length > 0 && <p className="flex items-start gap-2 rounded-xl bg-gold-soft/55 p-3 text-sm text-warning-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{unsetStages.map((s) => STAGE_TITLE[s]).join(' and ')} not set on the offer - reviewers see it as not set. Add it with Edit → Stage pay if it is decided.</p>}
          {row && !needsNew && <p className="text-xs text-muted-foreground">Changing approvers restarts the review and locks letter sending again.</p>}
          <FormError error={send.error} />
        </form>
        <DialogFooter><DialogCancel disabled={send.isPending} /><Button type="submit" form={`hiring-approvers-${id}`} variant="gold" disabled={!manager || !hod || !loiId || send.isPending || (!needsNew && !changed)}>{send.isPending ? 'Submitting…' : 'Submit for approval'} <ChevronRight aria-hidden /></Button></DialogFooter>
      </FormDialog>}
    </section>
  )
}
