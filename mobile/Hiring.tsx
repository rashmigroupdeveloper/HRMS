import { Field, Picker, type PickItem, useEditor, current, type Desk, type Person } from './HrControls'
import { Checks, type Case } from './Checks'
import { CloseCandidate, isClosed } from './CloseCandidate'
import { JoiningEditor, type SampleForm } from './JoiningEditor'
import { useState, useEffect, useLayoutEffect, useRef, type ComponentProps } from 'react'
import { Text, TextInput, View } from 'react-native'
import { Check, FilePenLine, ShieldCheck, FolderOpen, Stethoscope } from 'lucide-react-native'
import { Action, editable, verify, Problem, type Access } from './RoleAccess'
import { Joining } from './Joining'
import { BackgroundOf } from './CandidateBackground'
import { Options, Candidate } from './Candidate'
import { Confirm } from './HrControls'
import { FileReview, pickDocument } from './FileReview'
import { Facts } from './Approvals'
import { Bar, dateText, useRead, words } from './Live'
import { InrLine } from './InrRate'
import { Rise, Tap, feedback, Done, Fill, Unfold } from './Motion'
import { ui, Panorama } from './Workspace'
import { tints, ink, paper } from './theme'

type Props = ComponentProps<typeof Joining> & { write?: boolean; advance: (status: string) => void; top: () => void }
async function load(access: Access, id: number) {
  const me = await verify(access),
    api = access.client.candidates
  const c = await api.get({ id }),
    edit = editable(me, c)
  const master = me.canMasterControl
  const view = await api.recruitment.view({ id })
  if (c.status === 'ACCEPTED') {
    const [files, pack, check] = await Promise.all([
      api.documents.list({ candidateId: id }),
      api.documents.requirements(),
      api.joining.checklist({ candidateId: id }),
    ])
    return { c, edit, master, view, files: files.filter((f) => !f.isDeleted), pack, check }
  }
  const r = view.row
  const needs = !r || !!r.heldReason || view.changed || ['SENT_BACK', 'REJECTED', 'CANCELLED'].includes(r.status)
  const formal = view.ready && view.loiConfirmed && (c.status === 'LOI_ACCEPTED' || c.status === 'DRAFT')
  const loi = c.status === 'DRAFT' && !c.loiAcceptedAt && !c.offerNumber
  const templates =
    edit && (formal || loi) && (view.ready || (needs && view.canSubmit))
      ? await api.offerLetters.templates({ id, kind: formal ? 'OFFER_LETTER' : 'LETTER_OF_INTENT' })
      : null
  const setupTemplates = edit && view.canSubmit
    ? formal || !templates ? await api.offerLetters.templates({ id, kind: 'LETTER_OF_INTENT' }) : templates
    : null
  return { c, edit, master, view, needs, formal, loi, templates, setupTemplates }
}
type Details = Awaited<ReturnType<typeof load>>
type Command = { title: string; detail: string; run: (api: Access['client']['candidates']) => Promise<string> }
// Saved, but the letter did not go out: HR must read this, so it never gets the success tick.
const unsent = 'Saved. '
function sent(result: { emailedTo: string | null; emailError: string | null }) {
  return result.emailedTo
    ? 'Email sent to ' + result.emailedTo
    : unsent +
        (result.emailError || 'No email was sent. Check the candidate email before issuing another link.')
}
export function Hiring(props: Props) {
  const { entry, access, tint, guard, top } = props
  const [target, aim] = useState<string>()
  const [hint, explain] = useState<number>()
  const [tool, showTool] = useState<'form' | 'checks' | 'report' | 'close'>(),
    [cases, setCases] = useState<Case[]>([]),
    [sample, setSample] = useState<SampleForm>({})
  const [editing, editDraft] = useState(false)
  const [complete, finish] = useState(false)
  const [review, open] = useState(entry.status !== 'ACCEPTED' || entry.id < 0)
  const [rev, bump] = useState(0),
    [notice, say] = useState('')
  const [accent, soft, , , deep] = tints[tint]
  const { data, error } = useRead(access && review ? entry.id + ':' + rev : null, () => load(access!, entry.id))
  const refresh = (message = '') => {
    say(message)
    bump((n) => n + 1)
    top()
    props.saved()
  }
  const status = review ? (data?.c.status ?? entry.status) : 'ACCEPTED'
  const ended = isClosed(status)
  const joining =
    !review ||
    !ended && !['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED', 'REVIEW', 'APPROVED', 'LOI_SENT', 'VERIFIED'].includes(
      status,
    )
  const stage = joining
    ? 4
    : ['ACCEPTED', 'VERIFIED'].includes(status)
      ? 3
      : status === 'LOI_SENT' ||
          status === 'APPROVED' ||
          (status === 'OFFERED' && !!data && !data.c.offerNumber) ||
          (data?.view?.ready && !data.formal && status === 'DRAFT')
        ? 1
        : ['LOI_ACCEPTED', 'OFFERED'].includes(status) || data?.formal
          ? 2
          : 0
  const tracking = data
    ? status === 'LOI_ACCEPTED' || (status === 'OFFERED' && !data.c.offerNumber) || (data.loi && !data.formal)
    : ['DRAFT', 'REVIEW', 'APPROVED', 'LOI_SENT', 'LOI_ACCEPTED'].includes(status) || entry.letter === 'LOI'
  const pending = data ? !data.needs && data.view?.row?.status === 'PENDING' : entry.approval === 'Pending'
  const loiStep =
    status === 'LOI_ACCEPTED'
      ? 4
      : status === 'LOI_SENT' || (status === 'OFFERED' && tracking)
        ? 3
        : status === 'APPROVED' || stage === 1
          ? 2
          : status === 'REVIEW' || pending
            ? 1
            : 0
  const change = (next: boolean) => {
    if (guard.current) return guard.current()
    open(next)
    say('')
    bump((n) => n + 1)
    top()
  }
  function launch(next?: 'form' | 'checks' | 'report' | 'close', key?: string) {
    if (next && guard.current) return guard.current()
    aim(key)
    showTool(next)
    say('')
    top()
    if (!next) bump((v) => v + 1)
  }
  const desk = { ...props, candidateId: entry.id, name: entry.name, close: () => launch() }
  if (tool === 'report' && data && access)
    return (
      <Report
        {...desk}
        access={access}
        person={data.c}
        saved={() => {
          showTool(undefined)
          refresh('Doctor’s report saved.')
        }}
      />
    )
  if (tool === 'close')
    return (
      <CloseCandidate
        {...desk}
        status={entry.status}
        date={entry.date}
        closed={(outcome) => {
          showTool(undefined)
          open(true)
          if (access) return refresh('Closed as ' + words(outcome).toLowerCase())
          props.advance(outcome)
          say('Sample · Closed as ' + words(outcome).toLowerCase())
        }}
      />
    )
  if (tool === 'checks') return <Checks {...desk} cases={cases} update={setCases} />
  if (tool === 'form') return <JoiningEditor target={target} {...desk} sample={sample} update={setSample} />
  if (editing && data && access)
    return (
      <Candidate
        access={access}
        live={props.live}
        draft={data.c}
        approved={data.view.editor.approved}
        tint={tint}
        guard={guard}
        top={top}
        close={() => {
          editDraft(false)
          top()
        }}
        created={() => {
          editDraft(false)
          refresh('Candidate details saved.')
        }}
      />
    )
  return (
    <>
      {ended || (tracking && data && access) ? null : tracking ? (
        <Rise>
          <View style={[ui.card, { backgroundColor: ink }]}>
            <Rise key={loiStep}>
            <Text style={[ui.title, { color: paper }]}>
              {
                ['Review LOI', 'Approval in progress', 'Ready to send', 'Awaiting acceptance', 'LOI accepted'][
                  loiStep
                ]
              }
            </Text>
            </Rise>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['Review', 'Approval', 'Send', 'Reply'].map((n, i) => (
                <View style={{ flex: 1, gap: 7 }} key={n}>
                  <Fill on={i <= loiStep} color={accent} back="#555652" />
                  <Text style={[ui.label, { color: i <= loiStep ? accent : paper }]}>{n}</Text>
                </View>
              ))}
            </View>
          </View>
        </Rise>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          {['Approval', 'LOI', 'Offer', 'Files', 'Joining'].map((title, i) => (
            <Tap
              key={title}
              label={'About ' + title + (i === stage ? ', current stage' : '')}
              expanded={hint === i}
              style={{ flexBasis: 54, flexGrow: 1 }}
              onPress={() => explain(hint === i ? undefined : i)}
            >
              <View style={{ minHeight: 44, gap: 6, alignItems: 'center' }}>
                <Fill on={i === stage} color={accent} back="#DDDAD2" />
                <Text style={[ui.label, { textAlign: 'center', color: i <= stage ? ink : undefined }]}>{title}</Text>
              </View>
            </Tap>
          ))}
        </View>
      )}
      <Unfold open={!ended && !tracking && hint !== undefined}>
          <View style={[ui.card, { backgroundColor: soft }]}>
            <Text style={[ui.body, { color: deep }]}>
              {['Hiring approval', 'Letter of intent', 'Formal offer', 'Documents & fitness', 'Joining day'][hint ?? 0]}
            </Text>
            <Text style={ui.body}>
              {
                [
                  'HR submits terms and an LOI template. Assigned approvers review the request in Inbox.',
                  'Send the approved letter. The candidate accepts using the code sent to their email.',
                  'After LOI acceptance, send an offer or go straight to the joining form if HRMS allows it.',
                  'Inspect originals, request corrections and review fitness where required. The candidate signs the joining form.',
                  'Check required items, assign tasks and confirm employee creation.',
                ][hint ?? 0]
              }
            </Text>
          </View>
      </Unfold>
      {notice.startsWith(unsent) ? (
        <Rise key={notice}>
          <Text accessibilityRole="alert" style={ui.body}>
            {notice}
          </Text>
        </Rise>
      ) : (
        !!notice && <Done text={notice} tint={tint} />
      )}
      {!complete && ['ACCEPTED', 'VERIFIED', 'JOINED'].includes(status) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
          {[
            {
              label: 'Joining form',
              text: 'Form',
              icon: FilePenLine,
              run: () => launch('form'),
              show: status !== 'JOINED',
            },
            {
              label: 'Documents & fitness',
              text: 'Files',
              icon: FolderOpen,
              run: () => change(true),
              show: joining && status === 'ACCEPTED',
            },
            {
              label: 'Background checks',
              text: 'Checks',
              icon: ShieldCheck,
              run: () => launch('checks'),
              show: true,
            },
            {
              label: 'Doctor’s report',
              text: 'Report',
              icon: Stethoscope,
              run: () => launch('report'),
              show: data?.edit && data.c.status === 'ACCEPTED',
            },
          ]
            .filter((t) => t.show)
            .map(({ label, text, icon: Icon, run }) => (
              <Tap key={label} label={text + ' · ' + label} style={{ flexGrow: 1, flexBasis: 86 }} onPress={run}>
                <View
                  style={{
                    paddingVertical: 11,
                    borderRadius: 20,
                    backgroundColor: 'white',
                    gap: 6,
                    alignItems: 'center',
                  }}
                >
                  <Icon color={deep} size={21} />
                  <Text style={[ui.body, { textAlign: 'center' }]}>{text}</Text>
                </View>
              </Tap>
            ))}
        </View>
      )}
      {joining ? (
        <>
          <Joining
            {...props}
            entry={{ ...entry, status }}
            resolve={(key) => (['signed', 'medical'].includes(key) ? change(true) : launch('form', key))}
            saved={() => {
              finish(true)
              props.saved()
              top()
            }}
          />
        </>
      ) : error ? (
        <Problem message={error} retry={() => bump(rev + 1)} />
      ) : access && !data ? (
        <View style={ui.card}>
          <Bar width={172} height={26} />
          <Bar width={218} />
          <Bar width={153} />
          <Bar height={46} width={245} />
        </View>
      ) : (
        <Rise>
          <View style={{ gap: 12 }}>
            <View style={[ui.card, { backgroundColor: access ? paper : soft, overflow: 'hidden' }]}>
              {!access && <Panorama tint={tint} active subject={stage === 0 ? 'city' : stage === 3 ? 'papers' : 'mail'} />}
              {!access && <Text style={[ui.label, { color: deep }]}>
                {ended ? 'Hiring ended' : ['Hiring review', 'Letter of intent', 'Formal offer', 'Pre-joining'][stage]}
              </Text>}
              {/* the sample artwork takes the right third: a long surname gets smaller, never broken inside the word */}
              <Text style={[ui.title, { fontSize: 25 }, !access && {
                width: '63%',
                fontSize: Math.min(25, Math.max(16, 255 / Math.max(...entry.name.split(' ').map((part) => part.length)))),
              }]}>
                {data
                  ? [data.c.firstName, data.c.middleName, data.c.lastName].filter(Boolean).join(' ')
                  : entry.name}
              </Text>
              <Text style={[ui.body, !access && { width: '64%' }]}>
                {data?.c.designation?.name ?? entry.job} · {data?.c.plant.name ?? entry.site}
              </Text>
              <Text style={ui.label}>
                Proposed joining · {dateText(data?.c.proposedJoiningDate ?? entry.date)}
              </Text>
              {data && (
                <Text style={ui.label}>
                  Details by {data.c.createdBy?.name ?? '—'}
                  {data.c.approvedPosition
                    ? ' · Vacancy by ' + (data.c.approvedPosition.createdBy?.name ?? '—')
                    : ' · No approved vacancy'}
                </Text>
              )}
            </View>
            {data && <BackgroundOf c={data.c} tint={tint} />}
            {data && access ? (
              <Rise key={status + rev}>
              <Work
                {...props}
                revise={() => {
                  editDraft(true)
                  top()
                }}
                access={access}
                data={data}
                refresh={refresh}
                join={() => change(false)}
              />
              </Rise>
            ) : !access ? (
              <Rise key={status}>
                <Sample
                  {...props}
                  advance={(next) => {
                    props.advance(next)
                    say('Sample · ' + progress[next])
                  }}
                  join={() => change(false)}
                />
              </Rise>
            ) : null}
          </View>
        </Rise>
      )}
      {!complete && !ended && status !== 'JOINED' && (!access || props.write) && (!!data || !access || joining) && (
        <Action label="Close candidate" color={soft} run={() => launch('close')} />
      )}
    </>
  )
}
const progress: Record<string, string> = {
  REVIEW: 'Submitted for approval',
  APPROVED: 'All approvals recorded',
  LOI_SENT: 'LOI sent',
  LOI_ACCEPTED: 'LOI accepted',
  OFFERED: 'Offer sent',
  ACCEPTED: 'Offer accepted',
  VERIFIED: 'Documents verified',
}
function Sample({ entry, advance, join, tint }: Props & { join: () => void }) {
  const steps: Record<string, string[]> = {
    DRAFT: ['Check the LOI', 'Ira Shah → Aaron Sen → HR Head → CEO', 'Submit for approval', 'REVIEW'],
    REVIEW: [
      'Approval in progress',
      'In HRMS, each assigned approver decides from their Inbox.',
      'Simulate approvals',
      'APPROVED',
    ],
    APPROVED: ['LOI approved', 'The signed letter is ready for the candidate.', 'Send sample LOI', 'LOI_SENT'],
    LOI_SENT: [
      'Awaiting LOI acceptance',
      'The candidate signs online.',
      'Simulate LOI acceptance',
      'LOI_ACCEPTED',
    ],
    LOI_ACCEPTED: [
      'LOI accepted',
      'The candidate can now receive the full offer.',
      'Send sample offer',
      'OFFERED',
    ],
    OFFERED: [
      'Awaiting offer acceptance',
      'The candidate accepts and completes the joining form.',
      'Simulate acceptance',
      'ACCEPTED',
    ],
    ACCEPTED: [
      'Document review',
      'Sample identity document · Name matches ' + entry.name + ' · Joining form signed · Fitness recorded',
      'Verify sample document',
      'VERIFIED',
    ],
    VERIFIED: ['Documents verified', 'Ready for the joining checklist.', 'Continue to joining', ''],
  }
  if (isClosed(entry.status))
    return (
      <View style={ui.card}>
        <Text style={ui.title}>{words(entry.status)}</Text>
        <Text style={ui.body}>The hiring process has ended. The record stays as history.</Text>
      </View>
    )
  const [title, body, action, next] = steps[entry.status]
  return (
    <View style={ui.card}>
      <Text style={ui.title}>{title}</Text>
      <Text style={ui.body}>{body}</Text>
      <Action label={action} color={tints[tint][0]} run={() => (next ? advance(next) : join())} />
    </View>
  )
}
function Work({
  access,
  live,
  guard,
  tint,
  data,
  refresh,
  join,
  revise,
  close,
}: Props & {
  access: Access
  data: Details
  revise: () => void
  refresh: (message?: string) => void
  join: () => void
}) {
  const { c, edit, view, templates, needs, formal, loi, files, check, pack } = data
  const ended = isClosed(c.status)
  // closing a vacancy is allowed while drafts are linked to it: the server then refuses their review and letter
  const vacancyClosed = c.status === 'DRAFT' && !!c.approvedPosition?.closedAt
  const id = c.id,
    api = access.client.candidates,
    r = view?.row
  const [accent, soft, , , deep] = tints[tint]
  const [choice, choose] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    lock = useRef(false)
  const [preview, show] = useState<{ title: string; load: () => Promise<File>; doc?: number; confirm?: { label: string; detail?: string; run: () => void } }>()
  const [seen, mark] = useState<number[]>([]),
    [command, ask] = useState<Command>(),
    [discard, confirm] = useState(false)
  const [mode, selectMode] = useState(''),
    [note, write] = useState(''),
    [fit, declare] = useState<'FIT' | 'FIT_WITH_RESTRICTIONS' | 'UNFIT'>()
  function set(next: string) {
    if (mode === next) return
    if (note.trim() || (fit && next !== 'medical')) {
      fail('Finish or cancel your current review first.')
      return
    }
    write('')
    selectMode(next)
  }
  const [history, toggleHistory] = useState(false)
  const letters = useRead(history ? 'letters' + id : null, () => api.offerLetters.list({ id }))
  const [inspect, read] = useState(false)
  const form = useRead(inspect ? 'form' + id : null, () => api.joiningForm.get({ candidateId: id }))
  const [editSetup, showSetup] = useState(false)
  const [editDate, showDate] = useState(false)
  const [joiningDate, setJoiningDate] = useState(c.proposedJoiningDate.toISOString().slice(0, 10))
  // after the CEO's approval HR still corrects the designation and position, until the offer is accepted (2027-01-02)
  const [editRole, showRole] = useState(false)
  const [role, setRole] = useState<{ job?: PickItem; post?: PickItem }>({})
  const roleLists = useRead(editRole ? 'role' + id : null, () =>
    Promise.all([access.client.organization.designations.list(), access.client.organization.positions.list()]))
  const job = role.job ?? c.designation, post = role.post ?? c.position ?? undefined
  const roleChanged = job.id !== c.designation.id || post?.id !== c.position?.id
  const [attachmentType, chooseAttachment] = useState<'PREVIOUS_PAYSLIP' | 'EDUCATION_CERTIFICATE' | 'OTHER_DOCUMENT'>('PREVIOUS_PAYSLIP')
  const [attachmentLabel, nameAttachment] = useState('')
  const [reviewFileList, listReviewFiles] = useState(false)
  const evidence = useRead(reviewFileList ? 'review-files' + id : null, () => api.documents.list({ candidateId: id }))
  const reviewEvidence = evidence.data?.filter(file => !file.isDeleted && ['PREVIOUS_PAYSLIP','EDUCATION_CERTIFICATE','CLASS_X_MARKSHEET','CLASS_XII_MARKSHEET','GRADUATION_CERTIFICATE','POST_GRADUATION_CERTIFICATE','OTHER_DOCUMENT'].includes(file.type))
  const activeSetup = needs || editSetup
  const [chosenHod, setChosenHod] = useState<PickItem>()
  const [hodQuery, setHodQuery] = useState('')
  const [hodTerm, setHodTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setHodTerm(hodQuery.trim()), 250)
    return () => clearTimeout(timer)
  }, [hodQuery])
  const hodOptions = useRead(activeSetup && view?.canSubmit && data.setupTemplates && hodTerm ? JSON.stringify([id, hodTerm]) : null,
    () => api.recruitment.people({ id, kind: 'hod', q: hodTerm }))
  // the HR Head and CEO are named when the review is sent (2026-12-18): a role's one holder is taken, several are chosen from
  const roleOptions = useRead(activeSetup && view?.canSubmit && data.setupTemplates ? 'roles' + id : null,
    () => Promise.all([api.recruitment.people({ id, kind: 'hrHead', q: '' }), api.recruitment.people({ id, kind: 'ceo', q: '' })]))
  const [chosenHrHead, setChosenHrHead] = useState<PickItem>()
  const [chosenCeo, setChosenCeo] = useState<PickItem>()
  const [hrHeadQuery, setHrHeadQuery] = useState('')
  const [ceoQuery, setCeoQuery] = useState('')
  const roleItems = (n: 0 | 1, q: string) => roleOptions.data?.[n].people.filter(p => !q.trim() || (p.name + ' ' + p.code).toLowerCase().includes(q.trim().toLowerCase())).map(p => ({ id: p.id, name: p.name + ' · ' + p.code }))
  const onlyOne = (n: 0 | 1) => { const one = roleOptions.data?.[n].suggested; return one ? { id: one.id, name: one.name + ' · ' + one.code } : undefined }
  const existingReviewer = (index: number) => {
    const person = editSetup ? r?.approvers[index] : null
    const id = index === 0 ? r?.hrHeadId : r?.ceoId
    return person && id ? { id, name: person.name } : undefined
  }
  const hrHead = chosenHrHead ?? existingReviewer(0) ?? onlyOne(0), ceo = chosenCeo ?? existingReviewer(1) ?? onlyOne(1)
  const dirty = !!(note || fit || role.job || role.post || choice || chosenHod || chosenHrHead || chosenCeo)
  const [afterDiscard, after] = useState<'refresh' | 'leave'>('leave')
  const cancelReview = (
    <Action
      color={paper}
      label="Cancel review"
      run={() => {
        write('')
        declare(undefined)
        selectMode('')
        fail('')
      }}
    />
  )
  useLayoutEffect(() => {
    guard.current = busy
      ? () => {}
      : preview
        ? () => show(undefined)
        : command
          ? () => ask(undefined)
          : dirty
            ? () => {
                after('leave')
                confirm(true)
              }
            : null
    return () => {
      guard.current = null
    }
  })
  useLayoutEffect(() => {
    if (!live) return
    live.resumeJoining.current = async () => {
      const me = await verify(access),
        fresh = await api.get({ id })
      return (!edit || editable(me, fresh)) && fresh.updatedAt.getTime() === c.updatedAt.getTime()
    }
    return () => {
      live.resumeJoining.current = null
    }
  }, [live, access, c, api, edit, id])
  async function execute(cmd: Command) {
    if (lock.current || !edit) return
    lock.current = true
    wait(true)
    ask(undefined)
    fail('')
    try {
      const me = await verify(access),
        fresh = await api.get({ id })
      if (!editable(me, fresh) || fresh.updatedAt.getTime() !== c.updatedAt.getTime())
        throw Error('The record or your access changed. Refresh before continuing.')
      const message = await cmd.run(api)
      if (message) {
        feedback(true)
        refresh(message)
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to save. Check the current status before retrying.')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  const action = (title: string, detail: string, run: Command['run'], color: string = accent) => (
    <Action
      label={title}
      color={color}
      run={() => {
        if ((note || fit) && !['Record declaration', 'Return to candidate', 'Confirm rejection'].includes(title)) {
          fail('Finish or cancel your current review first.')
          return
        }
        ask({ title, detail, run })
      }}
    />
  )
  // sending the hiring review (the user, 2026-12-22): the LOI as it will be written first, then "Yes, submit" under it - a
  // letter that cannot be made shows why and offers no submit (the server refuses it too)
  const checkLoiThen = (title: string, detail: string, loiTemplateId: number, run: Command['run']) => (
    <Action
      label={title}
      color={accent}
      run={() => {
        if (note || fit) {
          fail('Finish or cancel your current review first.')
          return
        }
        show({
          title: 'Check the Letter of Intent',
          load: () => api.offerLetters.preview({ id, templateId: loiTemplateId }),
          confirm: { label: 'Yes, submit for approval', detail, run: () => { show(undefined); void execute({ title, detail, run }) } },
        })
      }}
    />
  )
  const locked = activeSetup || formal ? null : templates?.approvedTemplateId
  const pickTemplates = activeSetup ? data.setupTemplates : templates
  const options = pickTemplates?.templates.filter(t => t.ready && (!locked || locked === t.id)) ?? []
  const templateId =
    options.find((t) => t.id === (choice || locked || (activeSetup ? r?.loi?.templateId : null) || pickTemplates?.suggestedId))?.id ??
    (options.length === 1 ? options[0].id : 0)
  const manager = view?.proposed.manager ?? r?.manager,
    defaultHod = view?.proposed.hod,
    vacancyHod = defaultHod ? { id: defaultHod.id, name: defaultHod.name + ' · ' + defaultHod.code } : undefined,
    hod = chosenHod ?? (editSetup && r?.hod ? { id: r.hod.id, name: r.hod.name } : vacancyHod)
  const hodItems = !hodQuery.trim() ? (vacancyHod ? [vacancyHod] : [])
    : hodTerm === hodQuery.trim() ? hodOptions.data?.people.map(p => ({ id: p.id, name: p.name + ' · ' + p.code })) : undefined
  const reason = (
    <>
      <TextInput
        accessibilityLabel="Reason"
        multiline
        maxLength={500}
        style={ui.field}
        value={note}
        placeholder="Explain what needs to change"
        onChangeText={write}
      />
      {cancelReview}
    </>
  )
  const resend = action(
    'Issue new link',
    'This replaces the existing link for ' + (c.personalEmail ?? 'the candidate') + '.',
    async (a) => sent(await a.offerLetters.newLink({ id })),
    paper,
  )
  // Only for a candidate with no hiring review: a managed hire answers online (the server refuses paper for them)
  const acceptPaper = (
    <Action
      label="Accepted on paper"
      color={paper}
      run={() =>
        void execute({
          title: 'Accepted on paper',
          detail: '',
          run: async () => {
            const file = await pickDocument()
            if (!file) return ''
            ask({
              title: 'Record paper acceptance?',
              detail: 'Uploads the signed letter ' + file.name + ' and marks the ' + (c.offerNumber ? 'offer' : 'LOI') + ' accepted.',
              run: async (client) => {
                await client.documents.upload({ candidateId: id, type: 'SIGNED_OFFER_LETTER', file })
                await client.accept({ id })
                return 'Acceptance recorded.'
              },
            })
            return ''
          },
        })
      }
    />
  )
  const uploadTypes = pack
    ? [
        ...new Set([
          ...pack.compulsory[c.joiningType],
          ...pack.requestable.map((p) => p.type),
          'SIGNED_FORMS_PACK' as const,
          ...c.extraRequiredDocuments,
        ]),
      ].filter((t) => t !== 'ESIC_FORM_1' || check?.items.some((i) => i.key === 'document:' + t))
    : []
  return (
    <>
      <View style={{ gap: 12 }} pointerEvents={busy ? 'none' : 'auto'}>
        {!edit && <Text style={ui.label}>View only · Onboarding Edit required for changes</Text>}
        {view && (
          <View style={ui.card}>
            <Text style={ui.title}>
              {ended ? words(c.status) : c.status === 'ACCEPTED' ? 'Joining details' : c.status === 'OFFERED'
                ? 'Awaiting candidate'
                : view.ready
                  ? 'Hiring approved'
                  : needs
                    ? 'Prepare approval'
                    : `With ${['Reporting Manager', 'HOD', ...(r?.roles ?? [])][r?.stage ?? 0] ?? 'reviewer'}`}
            </Text>
            <Text style={ui.body}>
              {c.ctcCurrency} {c.annualCtc.toLocaleString('en-IN')} fixed per year · {words(c.employmentType)}
            </Text>
            <InrLine amount={c.annualCtc} currency={c.ctcCurrency} color={ink} />
            <Text style={ui.label}>{c.personalEmail ?? 'No email on file'}</Text>
            {ended && (
              <Text style={ui.body}>
                Closed{c.closedAt ? ' · ' + dateText(c.closedAt) : ''}
                {c.closeReason ? '\n' + c.closeReason : ''}
              </Text>
            )}
            {vacancyClosed && (
              <Text accessibilityRole="alert" style={[ui.body, { color: '#9C3929' }]}>
                This vacancy is closed. Reopen it under Approved vacancies before submitting or sending a letter.
              </Text>
            )}
            {edit && (view.editor.master || !view.editor.approved) && ['DRAFT','OFFERED','LOI_ACCEPTED','ACCEPTED'].includes(c.status) &&
              (c.status !== 'ACCEPTED' || view.editor.master) && <Action label="Edit candidate details" color={soft} run={revise} />}
            {edit && view.editor.approved && !view.editor.master && ['DRAFT','OFFERED','LOI_ACCEPTED'].includes(c.status) && (
              <>
                <Action label={editRole ? 'Cancel role change' : 'Change designation or position'} color={paper} run={() => { setRole({}); showRole(!editRole) }} />
                {editRole && (roleLists.error ? <Text accessibilityRole="alert" style={ui.body}>{roleLists.error}</Text> : <>
                  <Picker label="Designation" tint={tint} id={job.id} selectedItem={job} items={roleLists.data?.[0]} choose={item => setRole(old => ({ ...old, job: item }))} />
                  <Picker label="Position" tint={tint} id={post?.id} selectedItem={post} items={roleLists.data?.[1]} choose={item => setRole(old => ({ ...old, post: item }))} />
                  {roleChanged && action('Save designation and position',
                    job.name + (post ? ' · ' + post.name : '') + '\nThe approval stays.' + (c.status === 'DRAFT' ? '' : ' The letter must be sent again for the candidate to accept.'),
                    async client => {
                      await client.update({
                        id, expectedUpdatedAt: c.updatedAt,
                        ...(job.id !== c.designation.id && { designationId: job.id }),
                        ...(post && post.id !== c.position?.id && { positionId: post.id }),
                      })
                      return 'Designation and position saved.'
                    })}
                </>)}
              </>
            )}
            {edit && (view.editor.approved || c.status === 'ACCEPTED') && c.status !== 'JOINED' && !ended && (
              <>
                <Action label={editDate ? 'Cancel date change' : 'Change joining date'} color={paper} run={() => showDate(!editDate)} />
                {editDate && <>
                  <Field label="Joining date" value={joiningDate} change={setJoiningDate} hint="YYYY-MM-DD" />
                  {/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(joiningDate) && action('Save joining date', joiningDate, async client => {
                    await client.update({ id, expectedUpdatedAt: c.updatedAt, proposedJoiningDate: new Date(joiningDate + 'T00:00:00Z') })
                    return 'Joining date saved.'
                  })}
                </>}
              </>
            )}
            {edit && r && view.canSubmit && !needs && <Action label={editSetup ? 'Close approval setup' : 'Edit approval setup'} color={paper} run={() => showSetup(!editSetup)} />}
            {edit && !ended && !c.personalEmail && <Text accessibilityRole="alert" style={ui.body}>Add a personal email for online LOI acceptance.</Text>}
            {r?.replacementComparison && <Facts value={r.replacementComparison} />}
            {!!r?.heldReason && <Text style={ui.body}>{r.heldReason}</Text>}
            {view.changed && <Text style={ui.body}>Terms changed. Confirm the approval route again.</Text>}
            {!!view.vacancyMismatch.length && <Text accessibilityRole="alert" style={ui.body}>Vacancy differs · {view.vacancyMismatch.join(', ')}</Text>}
            {r && (
              <Text style={ui.label}>
                Revision {r.revision} · {words(r.status)}
              </Text>
            )}
            {!(ended && needs) && ['Reporting manager', 'HOD', ...(needs ? view.route.roles : (r?.roles ?? []))].map((role, i) => {
              const done = !needs && r?.signed[i]
              const person =
                i === 0
                  ? needs
                    ? manager
                    : r?.manager
                  : i === 1
                    ? needs
                      ? hod
                      : r?.hod
                    : (needs ? view.route.approvers : r?.approvers)?.[i - 2]
              return (
                <View key={i} style={[ui.inline, ui.rule]}>
                  <View
                    style={[
                      ui.round,
                      { backgroundColor: done ? deep : i === (needs ? 0 : r?.stage) ? accent : paper },
                    ]}
                  >
                    {done ? <Check size={18} color={paper} /> : <Text style={ui.body}>{i + 1}</Text>}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={ui.body}>{role}</Text>
                    <Text style={ui.label}>{person?.name ?? (i < 2 ? 'Unassigned' : 'Eligible role holder')}</Text>
                  </View>
                </View>
              )
            })}
            {!!r?.decisions.length && <Facts value={r.decisions} />}
            {r?.loi && !needs && (
              <Action
                label="Review submitted LOI"
                color={soft}
                run={() =>
                  show({
                    title: 'Letter of intent',
                    load: () => api.recruitment.loiPreview({ requestId: r.requestId }),
                  })
                }
              />
            )}
            {!needs && !view.ready && !ended && (
              <Text style={ui.body}>The assigned approver can review and decide in Inbox.</Text>
            )}
            {c.status === 'OFFERED' && (
              <>
                <Text style={ui.body}>
                  Waiting for online acceptance of the {c.offerNumber ? 'offer' : 'LOI'}.
                </Text>
                {edit && resend}
                {edit && !r && acceptPaper}
              </>
            )}
            {pickTemplates && (
              <>
                <Text style={ui.title}>{formal && !activeSetup ? 'Offer letter' : 'Letter of intent'}</Text>
                {!options.length && <Text style={ui.body}>No signed template is ready for this placement.</Text>}
                {options.map((t) => (
                  <Tap key={t.id} selected={templateId === t.id} label={t.name} onPress={() => choose(t.id)}>
                    <View style={[ui.button, { backgroundColor: t.id === templateId ? soft : paper }]}>
                      <Text style={ui.body}>{t.name}</Text>
                      {templateId === t.id && <Check color={deep} size={18} />}
                    </View>
                  </Tap>
                ))}
                {!!templateId && (
                  <Action
                    label="Preview letter"
                    color={soft}
                    run={() =>
                      show({ title: 'Letter preview', load: () => api.offerLetters.preview({ id, templateId }) })
                    }
                  />
                )}
                {activeSetup && view.canSubmit && (
                  <>
                    <Picker
                      label="Candidate HOD · any company"
                      tint={tint}
                      id={hod?.id}
                      selectedItem={hod}
                      items={hodItems}
                      query={hodQuery}
                      search={setHodQuery}
                      choose={person => {
                        setChosenHod(person?.id === vacancyHod?.id ? undefined : person)
                        setHodQuery('')
                      }}
                    />
                    {!!hodOptions.error && <Text style={ui.body}>{hodOptions.error}</Text>}
                    {(roleOptions.data?.[0].people.length ?? 0) > 1 && (
                      <Picker label={view.route.roles[0] ?? 'HR Head'} tint={tint} id={hrHead?.id} selectedItem={hrHead} items={roleItems(0, hrHeadQuery)}
                        query={hrHeadQuery} search={setHrHeadQuery} choose={person => { setChosenHrHead(person); setHrHeadQuery('') }} />
                    )}
                    {(roleOptions.data?.[1].people.length ?? 0) > 1 && (
                      <Picker label={view.route.roles[1] ?? 'CEO'} tint={tint} id={ceo?.id} selectedItem={ceo} items={roleItems(1, ceoQuery)}
                        query={ceoQuery} search={setCeoQuery} choose={person => { setChosenCeo(person); setCeoQuery('') }} />
                    )}
                    {!!roleOptions.error && <Text style={ui.body}>{roleOptions.error}</Text>}
                    {!!view.documentsMissing && <Text style={ui.body}>{view.documentsMissing}.</Text>}
                  </>
                )}
                {activeSetup &&
                  view.canSubmit && !vacancyClosed &&
                  (!view.route.usable || !manager || !hod || !hrHead || !ceo || !!view.documentsMissing || !c.personalEmail ? (
                    <Text style={ui.body}>A manager, HOD, {view.route.roles[0] ?? 'HR Head'}, {view.route.roles[1] ?? 'CEO'}, the review documents and an active approval chain are required.</Text>
                  ) : (
                    !!templateId &&
                    checkLoiThen(
                      'Submit for approval',
                      editSetup ? 'Confirm the new route and letter. Any previous decision on this review will be kept in history.' : 'This sends the case for internal approval.',
                      templateId,
                      async (a) => {
                        await a.recruitment.submit({
                          id,
                          managerId: manager.id,
                          hodId: hod.id,
                          hrHeadId: hrHead.id,
                          ceoId: ceo.id,
                          loiTemplateId: templateId,
                          expected: r?.id ?? null,
                          expectedCandidate: view.candidateUpdatedAt,
                        })
                        return 'Submitted for approval.'
                      },
                    )
                  ))}
                {view.ready && !editSetup && !vacancyClosed &&
                  !!templateId &&
                  (formal || loi) &&
                  action(
                    formal ? 'Send offer' : 'Send LOI',
                    'Issue this letter to ' + (c.personalEmail ?? 'the candidate') + ' for online acceptance?',
                    async (a) => sent(await a.send({ id, templateId })),
                  )}
                {formal &&
                  view.ready &&
                  c.status === 'LOI_ACCEPTED' &&
                  !c.offerNumber &&
                  action(
                    'Skip formal offer',
                    'Proceed directly to the joining form and issue its link?',
                    async (a) => sent(await a.offerLetters.skipOffer({ id })),
                    paper,
                  )}
              </>
            )}
          </View>
        )}
        {edit && ['DRAFT','OFFERED','LOI_ACCEPTED'].includes(c.status) && (
          <View style={ui.card}>
            <Text style={ui.title}>Hiring review documents</Text>
            {!!view?.documentsMissing && <Text style={ui.body}>{view.documentsMissing}</Text>}
            <Action label={reviewFileList ? 'Hide attachments' : 'Manage attachments'} color={paper} run={() => listReviewFiles(!reviewFileList)} />
            {reviewFileList && (
              <>
                {evidence.error && <Text accessibilityRole="alert" style={ui.body}>{evidence.error}</Text>}
                {reviewEvidence?.map(file => (
                  <View key={file.id} style={ui.rule}>
                    <Text style={ui.body}>{file.label || file.fileName}</Text>
                    <Text style={ui.label}>{words(file.verificationStatus)}</Text>
                    <Action label="Open attachment" color={paper} run={() => show({ title: file.fileName, load: () => api.documents.download({ id: file.id }) })} />
                    {file.verificationStatus !== 'VERIFIED' && action('Remove attachment', file.fileName, async client => {
                      await client.documents.delete({ id: file.id, reason: 'Replaced or removed from the hiring review' })
                      return 'Attachment removed.'
                    }, paper)}
                  </View>
                ))}
                <Options items={['PREVIOUS_PAYSLIP','EDUCATION_CERTIFICATE','OTHER_DOCUMENT'] as const}
                  value={attachmentType} set={value => chooseAttachment(value as typeof attachmentType)} tint={tint} />
                {attachmentType !== 'PREVIOUS_PAYSLIP' && <Field label="Document label" value={attachmentLabel} change={nameAttachment} hint="Qualification or document name" />}
                {(attachmentType === 'PREVIOUS_PAYSLIP' || !!attachmentLabel.trim()) && (
                  <Action label="Attach a file" color={accent} run={() => void pickDocument().then(file => {
                    if (!file) return
                    const type = attachmentType
                    const label = attachmentLabel.trim() || undefined
                    return execute({
                      title: 'Attach a file', detail: file.name,
                      run: async client => {
                        await client.documents.upload({ candidateId: id, type, file, label })
                        return 'Attachment saved.'
                      },
                    })
                  }).catch(error => fail(error instanceof Error ? error.message : 'Could not open the file picker.'))} />
                )}
              </>
            )}
          </View>
        )}
        {files && check && (
          <>
            <View style={ui.card}>
              <Text style={ui.title}>Joining form</Text>
              <Text style={ui.body}>
                {c.joiningFormSubmittedAt
                  ? 'Submitted · ' + dateText(c.joiningFormSubmittedAt)
                  : 'Waiting for the candidate to sign online'}
              </Text>
              <Action
                label="Preview joining pack"
                color={soft}
                run={() =>
                  show({ title: 'Joining pack', load: () => api.printedForms.print({ candidateId: id }) })
                }
              />
              {edit &&
                (c.joiningFormSubmittedAt ? (
                  <>
                    {mode === 'return' ? (
                      <>
                        {reason}
                        {!!note.trim() &&
                          action('Return to candidate', 'Reopen the signed form for corrections?', async (a) => {
                            await a.joiningForm.sendBack({ candidateId: id, reason: note.trim() })
                            return 'Form returned for corrections.'
                          })}
                      </>
                    ) : (
                      <Action label="Send form back" color={paper} run={() => set('return')} />
                    )}
                  </>
                ) : (
                  resend
                ))}
            </View>
            <View style={ui.card}>
              <Text style={ui.title}>Document verification</Text>
              <Text style={ui.label}>
                {files.filter((f) => f.verificationStatus === 'VERIFIED').length} of {files.length} uploaded files
                verified · Review each original first
              </Text>
              {check.items
                .filter((i) => i.key.startsWith('document:') && !i.ok)
                .map((i) => (
                  <Text key={i.key} style={ui.label}>
                    {i.label.replace(/ verified$/, '')} · {i.detail || 'Pending'}
                  </Text>
                ))}
              {files.map((f) => (
                <View key={f.id} style={[ui.rule, { gap: 8 }]}>
                  <Text style={ui.body}>
                    {words(f.type)} · {words(f.verificationStatus)}
                  </Text>
                  <Text style={ui.label}>{f.fileName}</Text>
                  {!!f.rejectionReason && <Text style={ui.label}>{f.rejectionReason}</Text>}
                  <Action
                    label={'Inspect ' + words(f.type)}
                    color={soft}
                    run={() =>
                      show({ title: f.fileName, load: () => api.documents.download({ id: f.id }), doc: f.id })
                    }
                  />
                  {edit && seen.includes(f.id) && (
                    <>
                      {f.verificationStatus !== 'VERIFIED' &&
                        action('Verify document', f.fileName, async (a) => {
                          await a.documents.review({ id: f.id, status: 'VERIFIED' })
                          return 'Document verified.'
                        })}
                      {mode === String(f.id) ? (
                        <>
                          {reason}
                          {!!note.trim() &&
                            action('Confirm rejection', f.fileName, async (a) => {
                              await a.documents.review({
                                id: f.id,
                                status: 'REJECTED',
                                rejectionReason: note.trim(),
                              })
                              return 'Rejection recorded.'
                            })}
                        </>
                      ) : (
                        <Action label="Reject with reason" color={paper} run={() => set(String(f.id))} />
                      )}
                    </>
                  )}
                </View>
              ))}
              {edit && (
                <>
                  <Action
                    label={mode === 'upload' ? 'Hide upload types' : 'Upload a document'}
                    run={() => set(mode === 'upload' ? '' : 'upload')}
                  />
                  {mode === 'upload' && (
                    <>
                      <Text style={ui.label}>PDF, JPEG or PNG · Up to 5 MB · Images only for photos</Text>
                      {uploadTypes.map((type) => (
                        <Action
                          key={type}
                          color={paper}
                          label={words(type)}
                          run={() =>
                            void execute({
                              title: 'Upload',
                              detail: type,
                              run: async () => {
                                const file = await pickDocument()
                                if (!file) return ''
                                if (type === 'PHOTO' && !file.type.startsWith('image/'))
                                  throw Error('Choose a JPEG or PNG photo.')
                                ask({
                                  title: 'Upload ' + words(type) + '?',
                                  detail: file.name + ' · ' + c.firstName + ' ' + (c.lastName ?? ''),
                                  run: async (client) => {
                                    await client.documents.upload({ candidateId: id, type, file })
                                    return 'Uploaded ' + file.name
                                  },
                                })
                                return ''
                              },
                            })
                          }
                        />
                      ))}
                    </>
                  )}
                </>
              )}
            </View>
            {c.joiningType !== 'OVERSEAS' && (
              <View style={ui.card}>
                <Text style={ui.title}>Fitness declaration</Text>
                <Text style={ui.label}>
                  {c.medicalDeclaration ? words(c.medicalDeclaration) : 'Declaration required'} · Medical access
                  required
                </Text>
                {!inspect ? (
                  <Action label="Review medical answers" color={soft} run={() => read(true)} />
                ) : form.error ? (
                  <Text style={ui.body}>{form.error}</Text>
                ) : !form.data ? (
                  <Bar width={185} />
                ) : !form.data.form.medical ? (
                  <Text style={ui.body}>Answers unavailable or outside your access.</Text>
                ) : (
                  <>
                    <Facts value={form.data.form.medical} />
                    {edit && (
                      <>
                        <Options
                          tint={tint}
                          items={['FIT', 'FIT_WITH_RESTRICTIONS', 'UNFIT']}
                          value={fit ?? ''}
                          set={(v) => {
                            if (mode !== 'medical' && note.trim()) {
                              fail('Finish or cancel your current review first.')
                              return
                            }
                            declare(v as typeof fit)
                            set('medical')
                          }}
                        />
                        {mode === 'medical' && fit && (
                          <>
                            {fit !== 'FIT' ? reason : cancelReview}
                            {(fit === 'FIT' || !!note.trim()) &&
                              action(
                                'Record declaration',
                                'Confirm your assessment · ' + words(fit),
                                async (a) => {
                                  await a.declareMedical({
                                    id,
                                    declaration: fit,
                                    note: fit === 'FIT' ? undefined : note.trim(),
                                  })
                                  return 'Fitness declaration saved.'
                                },
                              )}
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
              </View>
            )}
            <Action label="Continue to joining" color={accent} run={join} />
          </>
        )}
        <View style={ui.card}>
          <Action
            label={history ? 'Hide letter history' : 'Letter history'}
            run={() => toggleHistory(!history)}
            color={soft}
          />
          <Unfold open={history}>
              <View style={{ gap: 8 }}>
                {letters.error ? (
                  <Text style={ui.body}>{letters.error}</Text>
                ) : !letters.data ? (
                  <Bar width={150} />
                ) : !letters.data.length ? (
                  <Text style={ui.label}>No letters issued yet.</Text>
                ) : (
                  letters.data.map((l) => (
                    <View key={l.id} style={[ui.rule, { gap: 6 }]}>
                      <Text style={ui.body}>
                        {words(l.kind)} · Revision {l.revision}
                      </Text>
                      <Text style={ui.label}>
                        {dateText(l.sentAt)} ·{' '}
                        {l.response ? words(l.response) : l.isCurrent ? 'Awaiting response' : 'Superseded'}
                      </Text>
                      {!!l.declineReason && <Text style={ui.label}>{l.declineReason}</Text>}
                      <Action
                        label={l.signed ? 'Inspect signed letter' : 'Inspect issued letter'}
                        color={paper}
                        run={() =>
                          show({ title: words(l.kind), load: () => api.offerLetters.download({ id: l.id }) })
                        }
                      />
                    </View>
                  ))
                )}
              </View>
          </Unfold>
        </View>
        <Action
          label="Refresh candidate"
          color={paper}
          run={() => {
            if (dirty) {
              after('refresh')
              confirm(true)
            } else refresh()
          }}
        />
      </View>
      {busy && <Text style={ui.body}>Working…</Text>}
      {!!error && (
        <Text accessibilityRole="alert" style={ui.body}>
          {error}
        </Text>
      )}
      {command && live?.foreground && (
        <Confirm
          title={command.title}
          detail={command.detail}
          no={() => ask(undefined)}
          yes={() => execute(command)}
        />
      )}
      {discard && (
        <Confirm
          title="Discard changes?"
          detail="Unsaved selections or notes will be lost."
          no={() => confirm(false)}
          yes={afterDiscard === 'refresh' ? () => refresh() : close}
        />
      )}
      {preview && live?.foreground && (
        <FileReview
          {...preview}
          close={() => show(undefined)}
          seen={() => {
            if (preview.doc) mark((old) => (old.includes(preview.doc!) ? old : [...old, preview.doc!]))
          }}
        />
      )}
    </>
  )
}
function Report(props: Desk & { person: Person; access: Access; saved: () => void }) {
  const { person: c, tint, access } = props,
    [accent, soft] = tints[tint]
  const [result, select] = useState(c.medicalResult),
    [examiner, name] = useState(c.medicalExaminer ?? ''),
    [date, day] = useState(c.medicalExamDate?.toISOString().slice(0, 10) ?? ''),
    [restrictions, note] = useState(c.medicalRestrictions ?? ''),
    [dirty, mark] = useState(false)
  const editor = useEditor(props, dirty, undefined, async () => {
    await current(access, c)
    return true
  })
  const restricted = result === 'FIT_WITH_RESTRICTIONS'
  function save() {
    const examDate = new Date(date + 'T00:00:00Z')
    if (
      !result ||
      !examiner.trim() ||
      !Number.isFinite(+examDate) ||
      examDate.toISOString().slice(0, 10) !== date ||
      +examDate > Date.now()
    )
      return editor.fail('Enter the result, examiner and a valid exam date through today.')
    if (restricted && !restrictions.trim()) return editor.fail('Describe the restrictions listed on the report.')
    editor.confirm(
      c.medicalResult ? 'Replace doctor’s report?' : 'Record doctor’s report?',
      c.firstName + ' · ' + words(result) + ' · ' + date + (result === 'UNFIT' ? ' · This blocks joining.' : ''),
      async () => {
        await current(access, c)
        await access.client.candidates.recordMedical({
          id: c.id,
          result,
          examDate,
          examiner: examiner.trim(),
          restrictions: restricted ? restrictions.trim() : undefined,
        })
        props.saved()
      },
    )
  }
  return (
    <Rise>
      <View style={ui.card} pointerEvents={editor.busy ? 'none' : 'auto'}>
        <Text style={ui.label}>
          {c.firstName} · {c.plant.name}
        </Text>
        <Text style={ui.title}>Doctor’s report</Text>
        <Text style={ui.body}>
          Optional before joining. An unfit result blocks joining. Record the separate fitness declaration under
          Documents & fitness.
        </Text>
        {c.medicalResult && (
          <Text style={ui.label}>
            On file · {words(c.medicalResult)} · {c.medicalExaminer}
          </Text>
        )}
        <Options
          items={['FIT', 'FIT_WITH_RESTRICTIONS', 'UNFIT']}
          value={result ?? ''}
          tint={tint}
          set={(v) => {
            mark(true)
            select(v as typeof result)
          }}
        />
        <Field
          label="Exam date"
          hint="YYYY-MM-DD"
          value={date}
          change={(v) => {
            mark(true)
            day(v)
          }}
        />
        <Field
          label="Examiner"
          limit={200}
          value={examiner}
          change={(v) => {
            mark(true)
            name(v)
          }}
        />
        <Unfold open={!!restricted}>
            <Field
              label="Restrictions"
              long
              value={restrictions}
              change={(v) => {
                mark(true)
                note(v)
              }}
            />
        </Unfold>
        {editor.alerts}
        <Action label="Review report" color={accent} run={save} />
        <Action label="Cancel" color={soft} run={editor.exit} />
      </View>
    </Rise>
  )
}
