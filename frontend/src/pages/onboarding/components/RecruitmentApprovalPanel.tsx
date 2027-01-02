import { ReplacementComparison } from './ReplacementComparison'
import { LoiCheck } from './LoiCheck'
import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Clock3, GitBranch, LockKeyhole, MailCheck, Pencil, TriangleAlert, UserRoundCheck } from 'lucide-react'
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
export type Pick = { id: number; name: string; code: string }

export function ApproverPicker({ candidateId, kind, picked, onPick, label: title }: {
  candidateId: number
  // the HR Head / CEO (2026-12-18): named when the review is sent - the role's one holder is filled in, several are chosen from
  kind: 'manager' | 'hod' | 'hrHead' | 'ceo'
  picked: Pick | null
  onPick: (person: Pick | null) => void
  label?: string
}) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const label = (p: Pick) => p.code ? `${p.name} · ${p.code}` : p.name
  const term = typed.trim()
  useEffect(() => {
    const t = setTimeout(() => setQ(term), 200)
    return () => clearTimeout(t)
  }, [term])
  const options = useQuery(orpc.candidates.recruitment.people.queryOptions({ input: { id: candidateId, kind, q } }))
  const suggested = options.data?.suggested
  const role = kind === 'hrHead' || kind === 'ceo'
  // a role with one eligible holder: they are the step's person
  useEffect(() => { if (role && suggested && !picked) onPick(suggested) }, [role, suggested, picked, onPick])
  const searching = term !== q || options.isFetching
  const found = term !== q ? [] : options.data?.people ?? []
  // The search list replaces itself when the query clears. Keep the person already chosen in it.
  const items = picked && !found.some((p) => p.id === picked.id) ? [picked, ...found] : found
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{title ?? (kind === 'manager' ? 'Reporting Manager' : kind === 'hod' ? 'HOD' : kind === 'hrHead' ? 'HR Head' : 'CEO')}</label>
      <Combobox<Pick> items={items} filter={null} value={picked} onValueChange={onPick} onInputValueChange={(text, details) => setTyped(details.reason === 'input-change' ? text : '')}
        itemToStringLabel={label} itemToStringValue={(p) => String(p.id)} isItemEqualToValue={(a,b) => a.id === b.id} autoHighlight>
        <ComboboxInput id={id} placeholder="Search name or employee code" className="h-11 w-full rounded-xl bg-card text-foreground" showClear={!!picked} />
        <ComboboxContent>
          <ComboboxEmpty>{searching ? 'Searching…' : 'No eligible employees match.'}</ComboboxEmpty>
          <ComboboxList>{(p: Pick) => <ComboboxItem key={p.id} value={p}><span className="min-w-0 truncate">{p.name}</span><span className="ml-auto pl-2 text-xs text-muted-foreground">{p.code}</span></ComboboxItem>}</ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FormError error={options.error} />
      {suggested && !term && suggested.id !== picked?.id && <button type="button" className="block text-left text-sm font-medium underline decoration-gold underline-offset-4" onClick={() => onPick(suggested)}>{kind==='hod'?'Use vacancy HOD':'Use approved manager'}: {suggested.name}</button>}
      {kind==='manager'&&!suggested&&!options.isPending&&<p className="text-xs text-muted-foreground">Review the approved vacancy’s reporting manager before submitting.</p>}
      {kind === 'hod' && !picked && !suggested && !options.isPending && <p className="text-xs text-muted-foreground">Search for an appointed HOD in any company.</p>}
      {role && !picked && !options.isPending && <p className="text-xs text-muted-foreground">{(options.data?.people.length ?? 0) ? 'Several people hold this role - choose who approves.' : 'Nobody with this role covers the candidate.'}</p>}
    </div>
  )
}


// a person on a step: the name and the code as two pieces - a narrow step breaks between them ("Amit Kumar Ghosh" /
// "· RML090002"), not inside the name or after the dot; a name too long for the step still wraps inside itself
function person(p: { name: string; code: string | null } | null | undefined) {
  return p ? <><span className="inline-block max-w-full">{p.name}</span>{p.code && <> <span className="inline-block whitespace-nowrap">· {p.code}</span></>}</> : null
}

// a text ending in an icon that stays with its last word (never alone on the next line)
function withTrailing(text: string, icon: React.ReactNode) {
  const cut = text.lastIndexOf(' ') + 1
  return <>{text.slice(0, cut)}<span className="whitespace-nowrap">{text.slice(cut)}{icon}</span></>
}

export function RecruitmentApprovalPanel({ id, view, error, loading, action, secondaryAction, onRetry, unsetStages = [], missingConfirmed = false }: {
  id: number
  // a trainee's probation pay left unset - sending warns (optional - the user, 2026-12-13)
  unsetStages?: StageKey[]
  // confirmed pay missing - the review cannot be sent (the user, 2026-12-27)
  missingConfirmed?: boolean
  view: View | undefined
  error: unknown
  loading: boolean
  onRetry: () => void
  action?: { label: string; run: () => void } | undefined
  // a second way forward next to it - skipping the formal offer for the joining form (2026-12-13)
  secondaryAction?: { label: string; run: () => void } | undefined
}) {
  const [editing, setEditing] = useState(false)
  const [editingVersion, setEditingVersion] = useState<{ candidate: string; review: number | null }>()
  const [manager, setManager] = useState<Pick | null>(null)
  const [hod, setHod] = useState<Pick | null>(null)
  const [hrHeadPick, setHrHeadPick] = useState<Pick | null>(null)
  const [ceoPick, setCeoPick] = useState<Pick | null>(null)
  // the LOI the review is sent with (the user, 2026-12-13): reviewers open it; once approved it is the one sent
  const [loi, setLoi] = useState<number | null>(null)
  const [loiError, setLoiError] = useState<string | null>(null)
  // the last step (the user, 2026-12-22): the LOI as it will be written, then "Yes, submit"
  const [checking, setChecking] = useState(false)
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
  const named = ((row && !needsNew ? row.approvers : route?.approvers) ?? []).map(p => p ? person({ name: p.name, code: p.employeeCode }) : null)
  const stages = ['Reporting Manager', 'HOD', roles[0] ?? 'Role step', roles[1] ?? 'Final role step']
  const workflow = ['HR submission', ...stages]
  // the vacancy already names the manager and its default HOD is eligible: a first review only needs them confirmed (2026-12-12)
  const prefilled = !row && !!view?.proposed.manager && !!view.proposed.hod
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
    // a first review starts from the vacancy's manager and HOD (2026-12-12)
    setManager(view?.proposed.manager ?? null)
    setHod((needsNew ? view?.proposed.hod : row?.hod) ?? view?.proposed.hod ?? null)
    const currentPick = (index: number) => {
      const p = row?.approvers[index]
      const personId = index === 0 ? row?.hrHeadId : row?.ceoId
      return !needsNew && p && personId ? { id: personId, name: p.name, code: p.employeeCode ?? '' } : null
    }
    setHrHeadPick(currentPick(0)); setCeoPick(currentPick(1)); setLoi(null); setLoiError(null); setChecking(false)
    if (!view) return
    setEditingVersion({ candidate: view.candidateUpdatedAt, review: row?.id ?? null })
    send.reset()
    setEditing(true)
  }
  const send = useMutation(orpc.candidates.recruitment.submit.mutationOptions({
    onSuccess: () => {
      setEditing(false)
      void cache.invalidateQueries({ queryKey: orpc.candidates.key() })
      void cache.invalidateQueries({ queryKey: orpc.approvals.key() })
    },
    onError: () => void cache.invalidateQueries({ queryKey: orpc.candidates.recruitment.view.key({ input: { id } }) }),
  }))
  const canSubmit = !!view?.canSubmit
  // the LOI chosen, else the one sent before, else the template suggested for the company and joining type
  const loiId = loi ?? loiTemplates.data?.templates.find(t => t.id === row?.loi?.templateId)?.id ?? loiTemplates.data?.suggestedId ?? loiTemplates.data?.templates[0]?.id ?? null
  const loiChosen = loiTemplates.data?.templates.find((t) => t.id === loiId)
  const dirty = (row?.manager ?? view?.proposed.manager)?.id !== manager?.id
    || (row?.hod ?? view?.proposed.hod)?.id !== hod?.id
    || (loi !== null && loi !== (row?.loi?.templateId ?? loiTemplates.data?.suggestedId ?? loiTemplates.data?.templates[0]?.id))
  const changed = (row?.manager.id ?? null) !== (manager?.id ?? null) || (row?.hod.id ?? null) !== (hod?.id ?? null) || (row?.loi?.templateId ?? null) !== loiId || !!hrHeadPick || !!ceoPick
  // one approval a person, at their highest step (2026-12-18): the lower steps of someone on several are skipped
  const chosen = [manager, hod, hrHeadPick, ceoPick]
  const skipPreview = chosen.flatMap((p, i) => {
    if (!p) return []
    const top = chosen.map((x) => x?.id).lastIndexOf(p.id)
    return top > i ? [`${p.name} approves once, as ${stages[top]} - the ${stages[i]} step is skipped.`] : []
  })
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
              <div><dt>Reporting manager</dt><dd>{person(view?.proposed.manager) ?? 'Not assigned'}</dd></div>
              <div><dt>HOD</dt><dd>{person(view?.proposed.hod) ?? 'Not assigned'}</dd></div>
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
      ? noRoute ? { title: 'Set up the approval chain', text: 'On Approval rules, Hiring / LOI: Reporting Manager → HOD → two different roles, for this company or every company.' } : { title: prefilled ? 'Confirm the approvers' : 'Prepare the approval route', text: prefilled ? `Confirm the vacancy manager and choose an appointed HOD from any company. ${stages[2]} and ${stages[3]} then approve.` : `Confirm the vacancy manager and choose an appointed HOD. ${stages[2]} and ${stages[3]} then approve.` }
      : { title: 'Letter sending is locked', text: `${stages[3]} gives the final approval. Nothing goes to the candidate automatically.` }
    if (status === 'JOINED') return { title: 'Joined', text: 'The candidate has joined. Nothing further is needed from this approval.' }
    if (status === 'ACCEPTED') return view.offerNumber
      ? { title: 'Offer accepted', text: 'The candidate accepted the formal offer online. Joining formalities come next.' }
      : { title: 'Joining form sent', text: 'The formal offer was skipped - the candidate accepted the LOI online. Joining formalities come next.' }
    if (status === 'OFFERED') return view.loiConfirmed
      ? { title: 'Formal offer sent', text: 'Waiting for the candidate to accept the formal offer online.' }
      : { title: 'Letter of Intent sent', text: 'Waiting for the candidate to accept the LOI online. HR can resend the link from the candidate header.' }
    if (view.loiConfirmed) return view.offerNumber
      ? { title: 'Revised offer to send', text: 'The candidate accepted the LOI online. Send the revised formal offer.' }
      : { title: 'LOI accepted', text: 'The candidate accepted the LOI online. Send the formal offer, or skip it and send the joining form - the offer is optional.' }
    return action
      ? { title: 'Letter of Intent unlocked', text: 'The candidate must accept the LOI before the formal offer opens.' }
      : { title: 'Waiting for candidate', text: 'The candidate must accept the LOI online. HR can resend the link from the candidate header.' }
  })()
  const nextTitle = next.title
  const nextText = next.text
  const submitted = !!row && !needsNew
  // something can be done now (a letter to send, approvers to choose, a chain to set up): the Next action column turns
  // gold - waiting or locked, it stays grey
  const canAct = !error && (view?.ready ? !!action || !!secondaryAction : canSubmit && needsNew && (!noRoute || can('APPROVAL_CHAINS', 'WRITE')))
  const NextIcon = view?.ready ? MailCheck : canAct ? (noRoute ? GitBranch : UserRoundCheck) : LockKeyhole

  return (
    <section id="hiring-approval" aria-labelledby={loading ? undefined : `approval-heading-${id}`} className="scroll-mt-6 overflow-hidden rounded-2xl border border-border bg-card">
      <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 p-4 sm:p-5">
          {/* the status, the review's version and changing the approvers (it is about the chain, not the next step) */}
          <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="sr-only">Hiring approval</span>
            <h2 id={`approval-heading-${id}`} className="min-w-0 break-words text-lg leading-tight font-medium tracking-tight">{heading}</h2>
            {row && <span className="rounded-full border border-border/60 bg-surface-2/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">Review v{row.revision}</span>}
            {/* on a phone the pencil alone, so the heading keeps one line */}
            {!loading && canSubmit && !needsNew && route?.usable && <Button variant="ghost" size="sm" className="min-h-10 px-3 text-muted-foreground hover:text-foreground" onClick={open}><Pencil aria-hidden /><span>Edit approval setup</span></Button>}
          </header>
          {routeText && <p className="mt-1 text-xs text-muted-foreground"><GitBranch className="mr-1.5 inline size-3.5 align-[-3px]" aria-hidden />{routeText}{route?.source !== 'NONE' && can('APPROVAL_CHAINS') && <Link className="ml-1.5 whitespace-nowrap underline underline-offset-4 hover:text-foreground" to="/manage/approval-chains#hiring">Approval rules</Link>}</p>}
          {noRoute && <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-gold-soft/55 px-3 py-2 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{noRouteText}</p>}
          <FormError error={error} />
          {/* the steps as a track (as the onboarding progress in the header): green once signed, charcoal for the one
              waiting, grey still to come; across on a wider screen, down the side on a phone */}
          <ol aria-label="Approval steps" className="mt-4 grid min-w-0 gap-x-5 divide-y divide-border/60 border-y border-border/60 md:grid-cols-2 md:divide-y-0">
            {workflow.map((label,i) => {
              const step = i-1
              const current = i === 0 ? !submitted : pending && (step === doneCount || combined && doneCount === 0 && step === 1)
              // a role step can be signed ahead with the Reporting Manager's / HOD's own approval (2026-12-13)
              const skipped = i > 0 && !needsNew ? row?.skips?.[step] ?? null : null
              const complete = i === 0 ? submitted : (step < doneCount || !!row?.signed[step] || !!skipped) && !needsNew
              const signer = i > 2 && !needsNew ? row?.signedWith[i - 3] : null
              const who = skipped ? skipped.replace(/^Skipped: /, '') : i === 0 ? row && 'HR team' : i === 1 ? person(row?.manager ?? view?.proposed.manager) : i === 2 ? person(row?.hod ?? view?.proposed.hod) : noRoute && i > 2 ? 'Not set up' : signer ? <>{person(signer === 'HOD' ? row?.hod : row?.manager)} · one approval as {signer}</> : named[i - 3] ?? (i === 3 ? 'Any holder of this role' : 'Any holder - final sign-off')
              return (
                <li key={label} aria-current={current && (i === 0 || step === doneCount) ? 'step' : undefined} className="flex min-w-0 gap-3 py-2.5">
                  <span aria-hidden className={cn('mt-1 size-2 shrink-0 rounded-full', complete ? 'bg-positive' : current ? 'bg-foreground' : 'bg-border')} />
                  <div className="min-w-0 flex-1">
                    <span className={cn('flex items-center gap-1 text-xs leading-snug font-semibold', complete || current ? 'text-foreground' : 'text-muted-foreground')}>
                      {complete ? <Check className="size-3.5 shrink-0 text-positive-ink" strokeWidth={3} aria-hidden /> : current ? <Clock3 className="size-3.5 shrink-0" aria-hidden /> : null}
                      {label}{skipped && <span className="font-normal text-muted-foreground"> · skipped</span>}
                      <span className="sr-only">{skipped ? '' : complete ? ' - done' : current ? ' - current step' : ''}</span>
                    </span>
                    <span className="mt-0.5 block break-words text-xs leading-snug text-muted-foreground">{who || (current ? 'Current step' : 'Not assigned')}</span>
                  </div>
                </li>
              )
            })}
          </ol>
          {combined && !row?.skips?.[0] && <p className="mt-3 flex items-start gap-2 rounded-xl bg-surface-2/65 px-3 py-2 text-xs text-muted-foreground"><UserRoundCheck className="size-4 shrink-0 text-foreground" aria-hidden /> One decision covers both Reporting Manager and HOD.</p>}
          {row?.heldReason && <p role="alert" className="mt-3 text-sm text-negative-ink">{row.heldReason}</p>}
          {/* the approved vacancy was edited since and the offer no longer fits it (2026-12-18) - shown, never blocking */}
          {!!view?.vacancyMismatch.length && <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-gold-soft/55 px-3 py-2 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />No longer matches the approved vacancy: {view.vacancyMismatch.join(', ')}.</p>}
          {needsNew && last?.reason && <p className="mt-3 break-words rounded-xl bg-gold-soft/45 px-3 py-2 text-sm"><strong>{last.actorName}:</strong> {last.reason}</p>}
          {row?.replacementComparison&&<div className="mt-4 border-t border-border/55 pt-4"><ReplacementComparison comparison={row.replacementComparison}/></div>}
          {row && <details className="mt-3 border-t border-border/55 pt-2.5">
            <summary className="cursor-pointer text-xs font-medium text-foreground max-sm:py-2.5">Approval history</summary>
            <p className="mt-2 text-xs text-muted-foreground">This version submitted {formatDateTime(row.submittedAt)}.</p>
            {/* changes made while it ran (2026-12-18): it kept its place */}
            {row.changes.length > 0 && <ol className="mt-2 space-y-1.5">{row.changes.map((ch, i) => (
              <li key={i} className="rounded-xl bg-surface-2/60 px-3 py-2 text-xs">
                <span className="font-medium">{ch.by?.name ?? 'Someone'} changed the terms</span> · {formatDateTime(new Date(ch.at))}{ch.reopenedFromStepNo ? ` · ${stages[ch.reopenedFromStepNo - 1]} onward approve again` : ch.atStepNo ? ' · stayed at its step' : ' · after approval'}
                <span className="mt-0.5 block break-words text-muted-foreground">{ch.summary}</span>
              </li>
            ))}</ol>}
            <ol className="mt-1 divide-y divide-border/55">{view?.history.flatMap(r => r.decisions.map((d,i) => (
              <li key={`${r.revision}-${i}`} className="py-2 text-sm">
                <span className="font-medium">{d.actorName}</span> · {d.stages.join(' + ')} · {d.action === 'APPROVE' ? 'Approved' : d.action === 'RETURN' ? 'Returned' : 'Rejected'}
                <span className="block text-xs text-muted-foreground">Review v{r.revision} · {formatDateTime(new Date(d.at))}</span>
                {d.reason && <span className="mt-1 block break-words text-sm">{d.reason}</span>}
              </li>
            )))}</ol>
          </details>}
        </div>
        {/* its tile is charcoal when something can be done, so the button stays the one solid gold */}
        <aside id="hiring-approval-lock" className={cn('flex min-w-0 flex-col gap-2.5 rounded-b-3xl border-t border-border/45 p-4 sm:p-5 lg:border-t-0 lg:border-l', canAct ? 'bg-gold-soft/50' : 'bg-surface-2/75')}>
          <div className="flex items-center gap-2.5">
            <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', canAct ? 'bg-foreground text-background' : 'border border-border/60 bg-card')}><NextIcon className="size-4" aria-hidden /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Next action</p>
              {/* what it means goes behind the (i) - CLAUDE.md section 5, explanations behind an info icon */}
              <p className="text-base leading-snug font-semibold">{withTrailing(nextTitle, <InfoTip label={`About: ${nextTitle}`} className="-my-1.5 ml-0.5">{nextText}</InfoTip>)}</p>
            </div>
          </div>
          {/* the LOI the review was sent with (2026-12-13) - its name opens it */}
          {row?.loi && !needsNew && <div className="text-xs"><p className="text-muted-foreground">LOI</p><button type="button" aria-label={`View LOI: ${row.loi.name}`} className="rounded-sm text-left font-medium underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-2" onClick={() => { setLoiError(null); void openPdf(() => client.candidates.recruitment.loiPreview({ requestId: row.requestId }), setLoiError) }}>{withTrailing(row.loi.name, <ArrowUpRight className="ml-0.5 inline size-3.5 align-[-2px]" aria-hidden />)}</button></div>}
          {loiError && !editing && <p className="text-xs text-negative-ink">{loiError}</p>}
          {!loading && canAct && (
            <div className="flex flex-wrap gap-2">
              {!loading && action && view?.ready && !error && <Button className="rounded-full" variant="gold" onClick={action.run}>{action.label}<ArrowRight aria-hidden /></Button>}
              {!loading && secondaryAction && view?.ready && !error && <Button className="rounded-full bg-card" variant="outline" onClick={secondaryAction.run}>{secondaryAction.label}</Button>}
              {!loading && canSubmit && noRoute && can('APPROVAL_CHAINS', 'WRITE') && <Button variant="gold" className="rounded-full" nativeButton={false} render={<Link to="/manage/approval-chains#hiring" />}>Set up approval chain <ChevronRight aria-hidden /></Button>}
              {!loading && canSubmit && needsNew && !noRoute && <Button variant="gold" className="rounded-full" onClick={open}>{row ? 'Prepare resubmission' : prefilled ? 'Confirm approvers' : 'Choose approvers'} <ChevronRight aria-hidden /></Button>}
            </div>
          )}
        </aside>
      </div>
      {editing && <FormDialog className={cn('approver-dialog max-h-[90dvh] overflow-y-auto rounded-3xl', checking ? 'sm:max-w-4xl' : 'sm:max-w-2xl')} onOpenChange={open => { if (!open && !send.isPending) setEditing(false) }} dirty={dirty && !send.isSuccess}>
        {checking && loiId && editingVersion ? <LoiCheck candidateId={id} templateId={loiId} templateName={loiChosen?.name ?? 'Letter of Intent'} version={editingVersion.candidate} pending={send.isPending} error={send.error} onBack={() => { send.reset(); setChecking(false) }}
          onSubmit={() => { if (manager && hod && !send.isPending) send.mutate({ id, managerId: manager.id, hodId: hod.id, ...(hrHeadPick && { hrHeadId: hrHeadPick.id }), ...(ceoPick && { ceoId: ceoPick.id }), loiTemplateId: loiId, expected: editingVersion.review, expectedCandidate: editingVersion.candidate }) }} /> : <>
        <DialogHeader><DialogTitle className="flex items-center gap-2 text-xl font-light tracking-tight">{row && !needsNew ? 'Edit approval setup' : 'Prepare hiring approval'}<InfoTip label="About the approvers">The vacancy sets the reporting manager. You can choose any currently appointed HOD with an active login across companies for this candidate. Submitting starts internal review without contacting the candidate.</InfoTip></DialogTitle></DialogHeader>
        <form id={`hiring-approvers-${id}`} className="space-y-4" onSubmit={(e) => {
          e.preventDefault()
          // the LOI is shown first; "Yes, submit" under it sends the review (2026-12-22)
          if (manager && hod && loiId && editingVersion && (needsNew || changed)) { send.reset(); setChecking(true) }
        }}>
          <div className="grid divide-y divide-border/65 border-y border-border/65">
            <div className="py-3"><ApproverPicker candidateId={id} kind="manager" picked={manager} onPick={setManager} /></div>
            <div className="py-3"><ApproverPicker candidateId={id} kind="hod" picked={hod} onPick={setHod} /></div>
            <div className="py-3"><ApproverPicker candidateId={id} kind="hrHead" label={stages[2]} picked={hrHeadPick} onPick={setHrHeadPick} /></div>
            <div className="py-3"><ApproverPicker candidateId={id} kind="ceo" label={stages[3]} picked={ceoPick} onPick={setCeoPick} /></div>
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
            {loiChosen && !loiChosen.ready && <p className="text-xs text-warning-ink">This template is not ready - add its header or stamp + signature on Letter templates before the review can be submitted.</p>}
            {loiTemplates.data && loiTemplates.data.templates.length === 0 && <p className="text-xs text-negative-ink">No active Letter of Intent template for this company - add one on Letter templates.</p>}
            {loiError && <p className="text-xs text-negative-ink">{loiError}</p>}
          </div>
          {skipPreview.map((text) => <p key={text} className="flex items-center gap-2 rounded-xl bg-gold-soft/55 p-3 text-sm"><UserRoundCheck className="size-4 shrink-0" /> {text}</p>)}
          {hrHeadPick && ceoPick && hrHeadPick.id === ceoPick.id && <p className="text-sm text-negative-ink">{stages[2]} and {stages[3]} must be two different people.</p>}
          {view?.documentsMissing && <p className="flex items-start gap-2 rounded-xl bg-gold-soft/55 p-3 text-sm text-warning-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{view.documentsMissing} under Hiring review documents first.</p>}
          {missingConfirmed && <p className="flex items-start gap-2 rounded-xl bg-gold-soft/55 p-3 text-sm text-negative-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />Enter the pay after confirmation with Edit → Stage pay before sending the review.</p>}
          {unsetStages.length > 0 && <p className="flex items-start gap-2 rounded-xl bg-gold-soft/55 p-3 text-sm text-warning-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{unsetStages.map((s) => STAGE_TITLE[s]).join(' and ')} not set on the offer - reviewers see it as not set. Add it with Edit → Stage pay if it is decided.</p>}
          {row && !needsNew && <p className="text-xs text-muted-foreground">Changing a reviewer or the LOI template restarts approval.</p>}
          <FormError error={send.error} />
        </form>
        <DialogFooter><DialogCancel disabled={send.isPending} /><Button type="submit" form={`hiring-approvers-${id}`} variant="gold" disabled={!manager || !hod || !hrHeadPick || !ceoPick || hrHeadPick.id === ceoPick.id || !!view?.documentsMissing || missingConfirmed || !loiId || (!needsNew && !changed)}>Submit for approval <ChevronRight aria-hidden /></Button></DialogFooter>
        </>}
      </FormDialog>}
    </section>
  )
}
