import './onboarding.css'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { RecruitmentApprovalPanel } from './components/RecruitmentApprovalPanel'
import { SalaryRevisionCard } from './components/SalaryRevisionCard'
import { useRecruitmentApproval } from '@/hooks/useRecruitmentApproval'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Check,
  ClipboardList,
  Ellipsis,
  FileText,
  FolderOpen,
  HeartPulse,
  History,
  Link2,
  type LucideIcon,
  Lock,
  Pencil,
  ShieldCheck,
  Signature,
  UserPlus,
  UserRound,
  Wallet, Scale,
} from 'lucide-react'
import { CandidateBackground } from '@/components/CandidateBackground'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormError } from '@/components/FormError'
import { CandidatePageSkeleton } from '@/components/skeletons/onboarding/CandidatePageSkeleton'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { missingConfirmedPay, stagesAfterFirst, UNSET_STAGE, unsetStages } from '@/lib/form-values'
import { client, orpc } from '@/lib/orpc'
import { InrEquivalent } from '@/components/InrEquivalent'
import { cn, errorMessage, formatDate, formatDoneBy, formatMoney, noticeText, sumMoney, plantLabel } from '@/lib/utils'
import { BackgroundChecksTab } from './components/BackgroundChecksTab'
import { DocumentsTab } from './components/DocumentsTab'
import { ReviewDocumentsCard } from './components/ReviewDocumentsCard'
import { JoiningDialog } from './components/JoiningDialog'
import { JoiningFormTab } from './components/JoiningFormTab'
import {
  type Candidate,
  candidateCode,
  candidatePlace,
  CLOSED_STATUSES,
  EMPLOYMENT_TYPE,
  fullName,
  JOINING_TYPE,
  joiningDatePassed,
  loiOut,
  loiSent,
  offerSent,
  offerSkipped,
  progressOf,
  SALUTATION,
  type SentKind,
  statusLabel,
  STATUS_TONE,
  viaLoi,
  WORKFORCE,
} from './components/labels'
import { MedicalTab } from './components/MedicalTab'
import { OfferDialog } from './components/OfferDialog'
import { type LinkResult, LinkDialog, NewLinkDialog, OfferLettersCard, PaperAcceptDialog, SendOfferDialog } from './components/OfferLetters'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from './components/ReasonDialog'
import { DetailCard } from './components/DetailCard'
import { CandidateHeaderPhoto, CandidatePhotoField } from './components/CandidatePhoto'

type Outcome = Parameters<typeof client.candidates.close>[0]['outcome']

const OUTCOMES: Record<Outcome, { label: string; title: string; description: string }> = {
  DECLINED: { label: 'Declined', title: 'Candidate declined the offer', description: 'Record why, if the candidate said.' },
  EXPIRED: { label: 'Expired', title: 'Offer expired', description: 'No answer by the valid-until date.' },
  WITHDRAWN: { label: 'Withdraw', title: 'Withdraw the offer', description: 'The company cancels it (failed BGV, unfit, fake document, position closed...). The reason is required.' },
  BACKED_OUT: { label: 'Backed out', title: 'Candidate backed out', description: 'The candidate accepted (the offer or the Letter of Intent), then said they will not join.' },
  NO_SHOW: { label: 'No-show', title: 'Did not turn up', description: 'The candidate did not come on the joining date.' },
}

const TABS = [
  ['offer', 'Offer', FileText],
  ['joining', 'Joining form', ClipboardList],
  ['documents', 'Documents', FolderOpen],
  ['medical', 'Medical & confirmation', HeartPulse],
  // last: not needed to join (decided 2026-11-12) - may still be running on the joining day
  ['bgv', 'Background checks', ShieldCheck],
] as const satisfies readonly (readonly [string, string, LucideIcon])[]
type TabKey = (typeof TABS)[number][0]

// What each stage tab shows next to its name: "3/7" while in progress, a tick when done, nothing when unknown
type Progress = { done: number; total: number } | 'done' | null

// Each stage's progress, from the joining checklist and the background checks
function stageProgress(c: Candidate, items: { key: string; ok: boolean }[], bgv: { status: string }[]): Record<TabKey, Progress> {
  const count = (pick: (key: string) => boolean): Progress => {
    const mine = items.filter((i) => pick(i.key))
    if (!mine.length) return null
    const done = mine.filter((i) => i.ok).length
    return done === mine.length ? 'done' : { done, total: mine.length }
  }
  return {
    offer: c.acceptedAt ? 'done' : null,
    joining: c.employee ? 'done' : count((k) => ['personal', 'addresses', 'emergency', 'education', 'family', 'nominees', 'gratuity', 'identity', 'bank', 'statutory', 'medicalInfo', 'signed'].includes(k)),
    documents: c.employee ? 'done' : count((k) => k.startsWith('document:')),
    bgv: bgv.length
      ? bgv.every((b) => b.status === 'CLEAR')
        ? 'done'
        : { done: bgv.filter((b) => b.status === 'CLEAR').length, total: bgv.length }
      : null,
    // the fitness declaration and the doctor's report (2026-12-14)
    medical: c.employee ? 'done' : count((k) => k === 'medical' || k === 'medicalReport'),
  }
}

// The tab the page opens on: the offer until it is accepted (and once the candidate joined or the offer closed);
// for an accepted offer the first stage still open - joining form, documents, medical, then background checks (when
// started; not needed to join) - or the joining form when all are done
const PRE_JOINING_STAGES: TabKey[] = ['joining', 'documents', 'medical', 'bgv']
function currentStage(c: Candidate, progress: Record<TabKey, Progress>): TabKey {
  if (c.status !== 'ACCEPTED') return 'offer'
  return PRE_JOINING_STAGES.find((stage) => progress[stage] !== null && progress[stage] !== 'done') ?? 'joining'
}

// One candidate on its own page (/onboarding/:id): the offer and every pre-joining step, one tab each.
// The open tab is kept in the address (?tab=documents), so a reload or a shared link opens the same tab.
export function CandidatePage() {
  const id = Number(useParams().id)
  // a fresh page per candidate (no state carried over from the previous one)
  return <CandidatePanel key={id} id={id} />
}

function CandidatePanel({ id }: { id: number }) {
  const location = useLocation()
  const list = location.state?.candidateList
  const back = (
    <Link to={{ pathname: '/manage/onboarding', search: list?.filters ?? '' }} state={{ candidateSearch: list?.search ?? '' }}
      className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> {list?.search || list?.filters ? 'Back to results' : 'Onboarding'}
    </Link>
  )
  const queryClient = useQueryClient()
  const query = useQuery(orpc.candidates.get.queryOptions({ input: { id } }))
  const approval = useRecruitmentApproval(id)
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.candidates.key() })
  const [editing, setEditing] = useState(false)
  const [closing, setClosing] = useState<Outcome | null>(null)
  const [joining, setJoining] = useState(false)
  const [paperAccept, setPaperAccept] = useState(false)
  // the candidate's link after sending / a new link (shown once)
  const [linkResult, setLinkResult] = useState<{ title: string; result: LinkResult } | null>(null)
  const { can, covers } = useAccess()

  // picking the letter template, previewing and sending happen in the send dialog - the Letter of Intent or the offer
  const [sending, setSending] = useState<SentKind | null>(null)
  // "New link" asks first: what happens, and whom to copy (2026-12-22)
  const [askingNewLink, setAskingNewLink] = useState(false)
  // straight to the joining form, without the formal offer (optional - the user, 2026-12-13)
  const [skipping, setSkipping] = useState(false)
  const skipOffer = useMutation(
    orpc.candidates.offerLetters.skipOffer.mutationOptions({
      onSuccess: (result) => {
        setSkipping(false)
        setLinkResult({ title: 'Joining form sent - formal offer skipped', result })
        void refresh()
      },
    }),
  )
  const close = useMutation(orpc.candidates.close.mutationOptions({ onSuccess: () => { setClosing(null); void refresh() } }))
  const [searchParams, setSearchParams] = useSearchParams()
  // the stage tabs' progress: the joining checklist (form, documents, medical) and the background checks
  const preJoining = query.data?.status === 'ACCEPTED'
  const checklist = useQuery({ ...orpc.candidates.joining.checklist.queryOptions({ input: { candidateId: id } }), enabled: preJoining })
  const checks = useQuery({ ...orpc.candidates.backgroundChecks.list.queryOptions({ input: { candidateId: id } }), enabled: !!query.data?.acceptedAt })
  const asked = searchParams.get('tab')
  // Opened without ?tab: go to the stage in progress once it is known, and keep it in the address - so the page
  // does not jump to the next stage while HR works on this one
  const stage =
    query.data && (query.data.status !== 'ACCEPTED' || (checklist.isSuccess && !checks.isPending))
      ? currentStage(query.data, stageProgress(query.data, checklist.data?.items ?? [], checks.data ?? []))
      : null
  useEffect(() => {
    if (!asked && stage && stage !== 'offer') setSearchParams({ tab: stage }, { replace: true, state: location.state })
  }, [asked, stage, setSearchParams, location.state])

  if (query.isPending) {
    // the tab asked for in the address (a reload keeps it) - the stage tabs stay usable while the candidate loads
    const loadingTab = TABS.some(([value]) => value === asked) ? asked! : 'offer'
    return (
      <CandidatePageSkeleton
        back={back}
        tabs={TABS}
        tab={loadingTab}
        onTab={(value) => setSearchParams({ tab: value }, { replace: true, state: location.state })}
        groups={OFFER_GROUPS}
        pay={PAY_LABELS}
        timeline={TIMELINE_LABELS}
        medical={can('MEDICAL', 'READ')}
        label="Loading the candidate"
      />
    )
  }
  if (query.error) {
    return (
      <div className="space-y-4">
        {back}
        <p className="text-sm text-negative-ink">{errorMessage(query.error)}</p>
      </div>
    )
  }
  const c = query.data
  // Onboarding Edit covering where this candidate is placed (the backend checks the same)
  const canChange = covers('ONBOARDING', 'WRITE', candidatePlace(c))
  // the tabs after "Offer" open once the candidate accepted; without ?tab, the stage in progress (the joining form
  // while that is still being worked out)
  const fallback = stage ?? (c.status === 'ACCEPTED' ? 'joining' : 'offer')
  const tab = TABS.some(([value]) => value === asked) && (asked === 'offer' || c.acceptedAt) ? asked! : fallback
  const openTab = (value: string) => setSearchParams({ tab: value }, { replace: true, state: location.state })
  const closeButtons: Outcome[] =
    c.status === 'DRAFT'
      ? ['WITHDRAWN']
      : c.status === 'OFFERED'
        ? ['DECLINED', 'EXPIRED', 'WITHDRAWN']
        : c.status === 'LOI_ACCEPTED'
          ? ['BACKED_OUT', 'WITHDRAWN']
          : c.status === 'ACCEPTED'
            ? ['BACKED_OUT', 'NO_SHOW', 'WITHDRAWN']
            : []
  // a Letter of Intent only before the full offer
  const canSendLoi = c.status === 'DRAFT' && !c.loiAcceptedAt && !c.offerNumber
  const canSendFullOffer = (c.status === 'DRAFT' || c.status === 'LOI_ACCEPTED') && !!approval.data?.loiConfirmed
  // or skip it and send the joining form - only before any offer was sent (2026-12-13)
  const canSkipOffer = c.status === 'LOI_ACCEPTED' && !c.offerNumber && !!approval.data?.loiConfirmed
  // Action buttons: only while the candidate is still open, and only with edit access
  const showActions = closeButtons.length > 0 && canChange

  const progress = stageProgress(c, checklist.data?.items ?? [], checks.data ?? [])
  const journey = progressOf({ ...c, hiringApproval: approval.data?.row ?? null })
  const closed = CLOSED_STATUSES.includes(c.status)
  const beforeAcceptance = !c.acceptedAt && !closed

  return (
    <Tabs value={tab} onValueChange={(value) => openTab(String(value))} className="candidate-record gap-4">
      {back}
      {/* Charcoal hero header - the one dark surface of the page: who, where it stands, the actions and the stages */}
      <header className="candidate-banner u-grain relative space-y-3 overflow-hidden rounded-3xl bg-hero px-5 pt-4 text-hero-foreground shadow-card sm:px-6">
        <svg aria-hidden className="candidate-lines" viewBox="0 0 640 200" preserveAspectRatio="none">
          {Array.from({ length: 18 }, (_, i) => <path key={i} d={`M0 ${192-i*5} C210 ${198+i*3} 290 ${-85+i*9} 460 ${36+i*6} S605 ${190-i*7} 670 ${124-i*7}`} />)}
        </svg>
        <div className="candidate-identity flex flex-wrap items-center gap-x-4 gap-y-3">
          <CandidateHeaderPhoto candidate={c} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="page-title [overflow-wrap:anywhere]">{fullName(c)}</h1>
              <Pill tone={STATUS_TONE[c.status]} className="bg-hero-foreground/10 text-hero-foreground">
                {statusLabel(c)}
              </Pill>
              {!canChange && <span className="rounded-full bg-hero-foreground/10 px-2.5 py-0.5 text-xs text-hero-foreground">View only</span>}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-hero-foreground/75">
              <span>{candidateCode(c.id)}</span>
              <span className="flex items-center gap-1">
                <BriefcaseBusiness className="size-3.5" /> {c.designation.name}
              </span>
              <span className="flex items-center gap-1">
                <Building2 className="size-3.5" /> {c.company.name}
              </span>
              <span className="flex items-center gap-1">
                <CalendarDays className="size-3.5" /> Joining {formatDate(c.proposedJoiningDate)}
              </span>
              {/* not joined yet and the day is gone: the date probably moved */}
              {joiningDatePassed(c) && (
                <span className="rounded-full bg-amber-300 px-2 py-0.5 font-medium text-amber-950" title="Change the joining date with Edit if it moved">
                  Date passed - change it with Edit if it moved
                </span>
              )}
            </p>
          </div>
          {(showActions || c.employee) && (
            <div className="candidate-actions flex flex-wrap items-center gap-1.5">
              {showActions && (
                <>
                  {c.status === 'ACCEPTED' && (
                    <Button variant="gold" size="sm" onClick={() => setJoining(true)}>
                      <UserPlus /> Complete joining
                    </Button>
                  )}
                  {c.status === 'OFFERED' && (
                    <>
                      {approval.isSuccess && !approval.data.row && <Button variant="gold" size="sm" onClick={() => setPaperAccept(true)}>
                        <Signature /> Accepted on paper
                      </Button>}
                      <Button variant="secondary" size="sm" onClick={() => setAskingNewLink(true)}>
                        <Link2 /> New link
                      </Button>
                    </>
                  )}
                  <Button variant="secondary" size="sm" disabled={!approval.isSuccess} onClick={() => setEditing(true)}>
                    <Pencil /> {c.status === 'ACCEPTED' && !approval.data?.editor.master ? 'Edit joining details' : 'Edit candidate details'}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger aria-label="More candidate actions" className="grid size-9 place-items-center rounded-full bg-hero-foreground/10 hover:bg-hero-foreground/20">
                      <Ellipsis className="size-5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {closeButtons.map((outcome) => (
                        <DropdownMenuItem key={outcome} onClick={() => setClosing(outcome)}>
                          {OUTCOMES[outcome].label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
              {c.employee && (
                <Button variant="gold" size="sm" nativeButton={false} render={<Link to={`/manage/employees/${c.employee.employeeCode}`} />}>
                  Joined as {c.employee.employeeCode} <ArrowRight />
                </Button>
              )}
            </div>
          )}
        </div>
        {beforeAcceptance ? (
          <p className="candidate-gate"><Lock aria-hidden className="size-3.5 shrink-0" />
            Joining steps open when the candidate accepts the formal offer or HR skips it after LOI acceptance.
          </p>
        ) : <p className="text-sm text-gold">{journey.next}</p>}
        {/* employees with the same mobile or e-mail - a rehire, or an offer made twice (shown, never blocking) */}
        {c.possibleDuplicates.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-amber-300/90 px-4 py-2.5 text-sm text-amber-950">
            <span className="font-medium">Possibly already an employee:</span>
            {c.possibleDuplicates.map((d) =>
              // one outside your data access comes as code + name only (no status) - not a link you could open
              d.status === null ? (
                <span key={d.employeeCode}>
                  {d.name} ({d.employeeCode}) - same {d.matchedOn.join(' and ')}
                </span>
              ) : (
                <Link key={d.employeeCode} to={`/manage/employees/${d.employeeCode}`} className="underline underline-offset-2">
                  {d.name} ({d.employeeCode}
                  {d.status === 'EXITED' ? ', left' : ''}) - same {d.matchedOn.join(' and ')}
                </Link>
              ),
            )}
          </div>
        )}

        {/* The stages, as tabs along the bottom of the header (scroll sideways on a phone) */}
        {c.acceptedAt && <TabsList
          variant="line"
          className="-mx-5 flex h-auto w-[calc(100%+2.5rem)] group-data-horizontal/tabs:h-auto flex-nowrap justify-start gap-0 overflow-x-auto border-t border-hero-foreground/10 px-2 py-0 [scrollbar-width:none] sm:-mx-6 sm:w-[calc(100%+3rem)] sm:px-3 [&::-webkit-scrollbar]:hidden"
        >
          {TABS.map(([value, label, Icon]) => {
            return (
              <TabsTrigger
                key={value}
                value={value}
                onClick={(event) => event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
                className="h-auto flex-none gap-2 rounded-none px-3 py-3 whitespace-nowrap text-hero-foreground/75 group-data-horizontal/tabs:after:bottom-0 after:h-[3px] after:rounded-full after:bg-gold hover:text-hero-foreground data-active:text-hero-foreground"
              >
                <Icon className="size-4" />
                {label}
                <StageBadge progress={progress[value]} />
              </TabsTrigger>
            )
          })}
        </TabsList>}
      </header>

      {tab === 'offer' && <RecruitmentApprovalPanel key={approval.data?.row?.id ?? 'new'} id={id} view={approval.data} error={approval.error} loading={approval.isPending} onRetry={()=>void approval.refetch()}
        unsetStages={unsetStages({ trainee: c.employmentType === 'TRAINEE', probationMonths: c.probationMonths, given: c.stagePays.map((s) => s.stage) })}
        missingConfirmed={missingConfirmedPay(c.stagePays.map((s) => s.stage))}
        action={!canChange ? undefined : canSendLoi ? { label: c.loiNumber ? 'Send revised Letter of Intent' : 'Send Letter of Intent', run: () => setSending('LETTER_OF_INTENT') }
          : canSendFullOffer ? { label: c.offerNumber ? 'Send revised offer' : 'Send full offer', run: () => setSending('OFFER_LETTER') } : undefined}
        secondaryAction={canChange && canSkipOffer ? { label: 'Skip offer · send joining form', run: () => setSkipping(true) } : undefined} />}
      {tab === 'offer' && <SalaryRevisionCard candidate={c} />}
      {/* the hiring review's documents (2026-12-18): attached from the draft on, approved by the review's HR Head */}
      {tab === 'offer' && c.status !== 'JOINED' && <ReviewDocumentsCard candidate={c} missing={approval.data?.documentsMissing} />}
      <div>
          <TabsContent value="offer" className="space-y-4">
            <nav aria-label="Offer details" className="offer-jumps">
              {['Position', 'Candidate', 'Dates and terms', 'Pay', 'Timeline', 'Letters'].map((label, i) =>
                <a key={label} href={`#offer-${i}`} onClick={event => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  const section = document.getElementById(`offer-${i}`)
                  if (!section) return
                  event.preventDefault()
                  section.focus({ preventScroll: true })
                  section.scrollIntoView({ block: 'start' })
                }}>{label}</a>)}
            </nav>
            <OfferDetails c={c} />
            <div id="offer-5" tabIndex={-1}><OfferLettersCard candidate={c} /></div>
          </TabsContent>
          <TabsContent value="joining">
            <JoiningFormTab candidate={c} />
          </TabsContent>
          <TabsContent value="documents">
            <DocumentsTab candidate={c} />
          </TabsContent>
          <TabsContent value="medical">
            <MedicalTab key={c.updatedAt.getTime()} candidate={c} />
          </TabsContent>
          <TabsContent value="bgv">
            <BackgroundChecksTab candidate={c} openDocuments={() => openTab('documents')} />
          </TabsContent>
      </div>

      <OfferDialog open={approval.isSuccess && canChange && (editing || (!closed && searchParams.get('edit') === 'details'))}
        onOpenChange={open => {
          setEditing(open)
          if (!open && searchParams.has('edit')) {
            const next = new URLSearchParams(searchParams)
            next.delete('edit')
            setSearchParams(next, { replace: true })
          }
        }}
        candidate={c} review={approval.data && {
          ...approval.data.editor,
          hodName: approval.data.row?.hod.name,
          stageName: approval.data.row?.status === 'PENDING'
            ? ['Reporting Manager', 'HOD', ...approval.data.row.roles][approval.data.row.stage] : undefined,
        }} />
      {joining && <JoiningDialog candidate={c} onClose={() => setJoining(false)} />}
      {paperAccept && <PaperAcceptDialog candidate={c} loi={loiOut(c)} onClose={() => setPaperAccept(false)} />}
      {sending && (
        <SendOfferDialog
          candidate={c}
          kind={sending}
          onClose={() => setSending(null)}
          onSent={(result) => {
            setSending(null)
            setLinkResult({
              title: sending === 'LETTER_OF_INTENT' ? `Letter of Intent sent - ${result.candidate.loiNumber}` : `Offer sent - ${result.candidate.offerNumber}`,
              result,
            })
          }}
        />
      )}
      {askingNewLink && (
        <NewLinkDialog
          candidate={c}
          onClose={() => setAskingNewLink(false)}
          onSent={(result) => {
            setAskingNewLink(false)
            setLinkResult({ title: 'New link for the candidate', result })
          }}
        />
      )}
      {linkResult && <LinkDialog title={linkResult.title} result={linkResult.result} onClose={() => setLinkResult(null)} />}
      {skipping && (
        <ConfirmDialog
          title="Send the joining form without an offer?"
          description="The candidate accepted the Letter of Intent online. The formal offer is skipped and the joining form link is e-mailed now - no offer letter can be sent afterwards, and the terms are locked."
          confirm={skipOffer.isPending ? 'Sending…' : 'Send joining form'}
          cancel="Cancel"
          tone="gold"
          pending={skipOffer.isPending}
          feedback={<FormError error={skipOffer.error} />}
          onConfirm={() => skipOffer.mutate({ id: c.id })}
          onClose={() => { setSkipping(false); skipOffer.reset() }}
        />
      )}
      {closing && (
        <ReasonDialog
          open
          onOpenChange={(next) => !next && setClosing(null)}
          title={OUTCOMES[closing].title}
          description={OUTCOMES[closing].description}
          confirmLabel={`Close as ${OUTCOMES[closing].label.toLowerCase()}`}
          reasonRequired={closing === 'WITHDRAWN'}
          destructive
          pending={close.isPending}
          error={close.error}
          onConfirm={(reason) => close.mutate({ id: c.id, outcome: closing, reason })}
        />
      )}
    </Tabs>
  )
}

function StageBadge({ progress }: { progress: Progress }) {
  if (!progress) return null
  if (progress === 'done') {
    return (
      <span className="grid size-4 place-items-center rounded-full bg-positive text-white">
        <Check className="size-3" strokeWidth={3} />
      </span>
    )
  }
  return (
    <span className="shrink-0 whitespace-nowrap rounded-full bg-hero-foreground/10 px-1.5 py-px text-xs text-hero-foreground/80 tabular-nums" title={`${progress.done} of ${progress.total} done`}>
      {progress.done}/{progress.total}
    </span>
  )
}

const months = (n: number | null) => (n === null ? '—' : `${n} month${n === 1 ? '' : 's'}`)

// The offer's details in cards: label, value, whether it takes a whole line, and whether it applies to this offer (a
// row that does not is left out, not shown as a dash). The titles and labels are also the loading skeleton's
// (CandidatePageSkeleton gets OFFER_GROUPS, PAY_LABELS and TIMELINE_LABELS).
type OfferRow = readonly [label: string, value: (c: Candidate) => React.ReactNode, wide?: boolean, applies?: (c: Candidate) => boolean]
type OfferGroup = { title: string; icon: LucideIcon; columns: string; rows: OfferRow[] }
const OFFER_GROUPS: OfferGroup[] = [
  {
    title: 'Position',
    icon: BriefcaseBusiness,
    columns: 'sm:grid-cols-3',
    rows: [
      ['Approved vacancy', (c) => c.approvedPosition ? <Link to="/manage/approved-vacancies" className="underline underline-offset-4">{c.approvedPosition.title} · {c.approvedPosition.approvalReference}</Link> : 'Historical candidate — no approved vacancy'],
      ['Vacancy recorded by', (c) => c.approvedPosition ? formatDoneBy(c.approvedPosition.createdAt, c.approvedPosition.createdBy) : '—'],
      ['Hiring reason', (c) => c.hiringReason === 'REPLACEMENT' ? 'Replacement' : c.hiringReason === 'NEW_POSITION' ? 'New position' : 'Not recorded'],
      ['Replaced employee ID', (c) => c.replacementEmployee?.employeeCode ?? '—', false, (c) => c.hiringReason === 'REPLACEMENT' || !!c.replacementEmployee],
      ['Designation', (c) => c.designation.name],
      // the candidate's own (2026-12-18), else - a candidate from before - the approved vacancy's
      ['Position', (c) => (c.position ?? c.approvedPosition?.position)?.name ?? '—'],
      ['Department', (c) => c.department?.name ?? '—'],
      ['Grade', (c) => c.grade?.name ?? '—'],
      ['Company', (c) => `${c.company.name} (${c.company.code})`],
      ['Plant', (c) => plantLabel(c.plant)],
      ['Work location', (c) => (c.workLocation ? `${c.workLocation.name} (${c.workLocation.countryCode})` : '—')],
      ['Joining type', (c) => JOINING_TYPE[c.joiningType]],
      ['Employment type', (c) => EMPLOYMENT_TYPE[c.employmentType]],
      ['Workforce', (c) => WORKFORCE[c.workforceCategory]],
    ],
  },
  {
    title: 'Candidate',
    icon: UserRound,
    columns: 'grid-cols-2',
    rows: [
      ['Addressed to', (c) => `${c.salutation ? `${SALUTATION[c.salutation]} ` : ''}${fullName(c)}`],
      ['Created by', (c) => formatDoneBy(c.createdAt, c.createdBy)],
      ['Mobile', (c) => c.mobile],
      ['Personal email', (c) => c.personalEmail ?? '—', true],
      ['Address', (c) => c.address ?? '—', true],
    ],
  },
  {
    title: 'Dates and terms',
    icon: CalendarDays,
    columns: 'grid-cols-2',
    rows: [
      ['Joining date', (c) => formatDate(c.proposedJoiningDate)],
      ['Offer valid until', (c) => formatDate(c.offerValidUntil)],
      // where the offer form asks for it (OfferDialog: not Permanent, not Trainee), or a date was recorded anyway
      ['Contract end', (c) => formatDate(c.contractEndDate), false, (c) => !!c.contractEndDate || (c.employmentType !== 'PERMANENT' && c.employmentType !== 'TRAINEE')],
      // a trainee's offer: training first (employment stages, 2026-12-12)
      ['Training', (c) => (c.trainingMonths !== null ? `${months(c.trainingMonths)} · notice ${noticeText(c.noticeMonthsTraining)}` : '—'), false, (c) => c.employmentType === 'TRAINEE'],
      ['Probation', (c) => months(c.probationMonths)],
      ['Notice (probation / confirmed)', (c) => `${noticeText(c.noticeMonthsProbation)} / ${noticeText(c.noticeMonthsConfirmed)}`],
    ],
  },
]
const PAY_LABELS = ['Annual CTC (fixed)', 'Performance pay', 'Total CTC']

// The offer's history, oldest first: what happened, when and by whom; a step not reached yet is shown hollow
type Moment = { label: string; done: boolean; when: string; note?: string | null }
// `loi`: the newest Letter of Intent sent (offerLetters.list) - once the full offer is out, offerSentAt is the offer's
function momentsOf(c: Candidate, loi: { sentAt: Date; sentBy: { name: string } | null } | undefined): Moment[] {
  const at = (label: string, date: Date | null, by: { name: string } | null, note?: string | null): Moment => ({ label, done: !!date, when: formatDoneBy(date, by), note })
  const closed = CLOSED_STATUSES.includes(c.status)
  // the Letter of Intent and the full offer are two letters (2026-12-13 - the LOI showed as "Offer sent")
  const loiTime = loi ?? (c.offerNumber ? null : { sentAt: c.offerSentAt, sentBy: c.offerSentBy })
  const moments = [
    at('Candidate details created', c.createdAt, c.createdBy),
    ...(viaLoi(c) ? [
      { label: 'Letter of Intent sent', done: loiSent(c), when: loiSent(c) && loiTime?.sentAt ? formatDoneBy(loiTime.sentAt, loiTime.sentBy) : '', note: c.loiNumber },
      at('Letter of Intent accepted', c.loiAcceptedAt, c.loiAcceptedBy),
    ] : []),
    // the formal offer is optional (2026-12-13): skipped, one line - who sent the joining form instead
    ...(offerSkipped(c)
      ? [at('Formal offer skipped · joining form sent', c.acceptedAt, c.acceptedBy)]
      : [at('Offer sent', offerSent(c) ? c.offerSentAt : null, c.offerSentBy, c.offerNumber), at('Offer accepted', c.acceptedAt, c.acceptedBy)]),
    at('Joining confirmed', c.joiningConfirmedAt, c.joiningConfirmedBy),
    closed ? at('Closed', c.closedAt, c.closedBy, c.closeReason) : { label: 'Joined', done: !!c.employee, when: c.employee ? `as ${c.employee.employeeCode}` : '' },
  ]
  // a step a later one went past without (the pre-joining call is optional - joining never waits for it) was skipped,
  // not "not yet"
  return moments.map((m, i) => (!m.done && moments.slice(i + 1).some((later) => later.done) ? { ...m, when: 'Skipped' } : m))
}
// the timeline's labels as the skeleton shows them (an open candidate - Letter of Intent first); change with momentsOf
const TIMELINE_LABELS = ['Candidate details created', 'Letter of Intent sent', 'Letter of Intent accepted', 'Offer sent', 'Offer accepted', 'Joining confirmed', 'Joined']

function OfferDetails({ c }: { c: Candidate }) {
  const money = (n: number) => formatMoney(n, c.ctcCurrency)
  const gross = sumMoney(c.salaryLines.filter((l) => l.salaryComponent.kind === 'EARNING').map((l) => l.monthlyAmount))
  const total = sumMoney(c.salaryLines.map((l) => l.monthlyAmount))
  const final = c.stagePays.find((p) => p.stage === 'CONFIRMED') ?? c.stagePays.find((p) => p.stage === 'PROBATION') ?? c
  const figures = [money(c.annualCtc), c.performancePayAnnual ? money(c.performancePayAnnual) : '—', money(sumMoney([c.annualCtc, c.performancePayAnnual ?? 0]))]
  // the newest Letter of Intent's sending, for the timeline (the same query as the letters card)
  const letters = useQuery(orpc.candidates.offerLetters.list.queryOptions({ input: { id: c.id } }))
  const moments = momentsOf(c, letters.data?.find((l) => l.kind === 'LETTER_OF_INTENT'))
  const unset = unsetStages({ trainee: c.employmentType === 'TRAINEE', probationMonths: c.probationMonths, given: c.stagePays.map((s) => s.stage) })
  const confirmedMissing = missingConfirmedPay(c.stagePays.map((s) => s.stage))
  const group = ({ title, icon, columns, rows }: OfferGroup, index: number) => (
    <DetailCard id={`offer-${index}`} key={title} title={title} icon={icon}>
      {title === 'Candidate' && <CandidatePhotoField candidate={c} />}
      <dl className={cn('grid gap-x-6 gap-y-3', columns)}>
        {rows.filter(([, , , applies]) => !applies || applies(c)).map(([label, value, wide]) => {
          const shown = value(c)
          return (
            <div key={label} className={cn('flex min-w-0 flex-col gap-0.5', wide && 'col-span-full')}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className={cn('text-sm break-words whitespace-pre-line', shown === '—' ? 'text-muted-foreground' : 'font-medium')}>{shown}</dd>
            </div>
          )
        })}
      </dl>
    </DetailCard>
  )
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="space-y-4">
        {group(OFFER_GROUPS[0]!, 0)}
        {/* side by side, both cards as tall as the taller one */}
        <div className="grid gap-4 md:grid-cols-2">{OFFER_GROUPS.slice(1).map((item, i) => group(item, i + 1))}</div>

        {/* the background at the interview (2026-12-28), once HR filled any of it; the agreed pay is the one the offer
            finally reaches, as the hiring review and the "LOI pending" sheet compare it */}
        {[c.dateOfBirth, c.totalExperienceYears, c.lastCompany, c.existingAnnualCtc, c.finalInterviewer, c.recruiterName].some((v) => v !== null) && (
          <DetailCard id="offer-background" title="Current pay and background" icon={Scale}>
            <CandidateBackground existing={c.existingAnnualCtc} agreed={sumMoney([final.annualCtc, final.performancePayAnnual ?? 0])} currency={c.ctcCurrency} facts={[
              ['Last company', c.lastCompany],
              ['Total experience', c.totalExperienceYears === null ? null : `${c.totalExperienceYears} years`],
              ['Date of birth', c.dateOfBirth && formatDate(c.dateOfBirth)],
              ['Final interviewer', c.finalInterviewer],
              ['Recruiter', c.recruiterName ?? c.createdBy?.name ?? null],
            ]} />
          </DetailCard>
        )}

        <DetailCard id="offer-3" title="Pay" icon={Wallet}>
          {/* the figures the letter prints, big and light */}
          <dl className="grid grid-cols-3 gap-4">
            {PAY_LABELS.map((label, i) => (
              <div key={label} className="flex min-w-0 flex-col-reverse">
                <dt className="mt-0.5 text-xs text-muted-foreground">{label}</dt>
                <div className="min-w-0">
                  <dd className={cn('truncate text-2xl font-light tracking-tight tabular-nums sm:text-3xl', figures[i] === '—' && 'text-muted-foreground')}>{figures[i]}</dd>
                  {i === 0 && <InrEquivalent amount={c.annualCtc} currency={c.ctcCurrency} tip />}
                  {i === 1 && c.performancePayAnnual ? <InrEquivalent amount={c.performancePayAnnual} currency={c.ctcCurrency} /> : null}
                  {i === 2 && <InrEquivalent amount={sumMoney([c.annualCtc, c.performancePayAnnual ?? 0])} currency={c.ctcCurrency} />}
                </div>
              </div>
            ))}
          </dl>
          {c.salaryLines.length > 0 && (
            <table className="mt-4 w-full border-t border-dashed text-sm">
              <caption className="caption-top pt-3 pb-1 text-left text-xs text-muted-foreground">Salary breakup - Annexure-I of the letter</caption>
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 text-left font-medium">Component</th>
                  <th className="py-1 text-right font-medium">Monthly</th>
                  <th className="py-1 text-right font-medium">Annual</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {c.salaryLines.map((l, i) => (
                  <tr key={l.salaryComponent.id} className={i > 0 && l.salaryComponent.kind !== c.salaryLines[i - 1]!.salaryComponent.kind ? 'border-t' : ''}>
                    <td className="py-1">{l.salaryComponent.name}</td>
                    <td className="py-1 text-right">{money(l.monthlyAmount)}</td>
                    <td className="py-1 text-right">{money(sumMoney([l.monthlyAmount * 12]))}</td>
                  </tr>
                ))}
                <tr className="border-t text-muted-foreground">
                  <td className="py-1">Monthly gross</td>
                  <td className="py-1 text-right">{money(gross)}</td>
                  <td className="py-1 text-right">{money(sumMoney([gross * 12]))}</td>
                </tr>
                <tr className="border-t font-semibold">
                  <td className="py-1">Total (fixed CTC)</td>
                  <td className="py-1 text-right">{money(total)}</td>
                  {/* the agreed annual CTC: 12 x the monthly total can be a few paise off it (2026-11-24) */}
                  <td className="py-1 text-right">{money(c.annualCtc)}</td>
                </tr>
              </tbody>
            </table>
          )}
          {/* the planned pay of the later stages (2026-12-12): the figures above are the first stage's; a trainee's
              probation pay left unset is shown with a warning; confirmed pay is required (the user, 2026-12-27) */}
          {(c.stagePays.length > 0 || unset.length > 0 || confirmedMissing) && (
            <dl className="mt-4 grid gap-3 border-t border-dashed pt-3 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col">
                <dt className="text-xs text-muted-foreground">{c.employmentType === 'TRAINEE' ? 'During training' : 'During probation'}</dt>
                <dd className="text-sm font-medium tabular-nums">{money(c.annualCtc)} a year</dd>
              </div>
              {stagesAfterFirst(c.employmentType === 'TRAINEE').map((stage) => {
                const s = c.stagePays.find((p) => p.stage === stage)
                if (!s && !unset.includes(stage) && !(stage === 'CONFIRMED' && confirmedMissing)) return null
                return (
                  <div key={stage} className="flex min-w-0 flex-col">
                    <dt className="text-xs text-muted-foreground">{stage === 'PROBATION' ? 'During probation' : 'After confirmation'}</dt>
                    {s ? (
                      <dd className="text-sm font-medium tabular-nums">
                        {money(s.annualCtc)} a year{s.performancePayAnnual ? ` + ${money(s.performancePayAnnual)} performance pay` : ''}
                      </dd>
                    ) : (
                      <dd className={cn('text-sm', stage === 'CONFIRMED' ? 'text-negative-ink' : 'text-warning-ink')}>{stage === 'CONFIRMED' ? 'Required - enter it with Edit → Stage pay' : UNSET_STAGE[stage]}</dd>
                    )}
                  </div>
                )
              })}
            </dl>
          )}
        </DetailCard>
      </div>

      <DetailCard id="offer-4" title="Timeline" icon={History}>
        <ol>
          {moments.map((m, i) => (
            <li key={m.label} className="relative flex gap-3 pb-4 last:pb-0">
              {i < moments.length - 1 && <span aria-hidden className={cn('absolute top-5 bottom-0 left-[7px] w-px', m.done && moments[i + 1]!.done ? 'bg-hero' : 'bg-border')} />}
              <span aria-hidden className={cn('mt-0.5 size-[15px] shrink-0 rounded-full border-2', m.done ? 'border-hero bg-hero' : 'border-border bg-card')} />
              <div className="min-w-0">
                <p className={cn('text-sm', m.done ? 'font-medium' : 'text-muted-foreground')}>
                  {m.label}
                  {m.note && <span className="font-normal text-muted-foreground"> · {m.note}</span>}
                </p>
                {(m.done || m.when === 'Skipped') && <p className="text-xs text-muted-foreground">{m.when}</p>}
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 border-t border-dashed pt-3 text-xs text-muted-foreground">Last changed {formatDoneBy(c.updatedAt, c.updatedBy)}</p>
      </DetailCard>
    </div>
  )
}
