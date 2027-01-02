import { type Access, Problem } from './RoleAccess'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduced } from './Motion'
import Svg, { Path } from 'react-native-svg'
import { Animated, Modal, ScrollView } from 'react-native'
import { ArrowLeft } from 'lucide-react-native'
import { FileReview } from './FileReview'
import { Candidate } from './Candidate'
import { CandidateBackground } from './CandidateBackground'
import { useEffect, useRef, useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import { ArrowUpRight, Check, RefreshCw } from 'lucide-react-native'
import { roleClient, rpc } from './hrms'
import { Bar, dateText, useRead, words, type LiveData } from './Live'
import { InrLine } from './InrRate'
import { feedback, PageSwap, Rise, Spin, Tap, Done, Unfold } from './Motion'
import { ink, paper, tints, type Tint } from './theme'
import { Segments, chosen, ui } from './Workspace'
import { useWide } from './layout'

type Request = Awaited<ReturnType<typeof rpc.approvals.get>>
type Choice = 'Approve' | 'Reject' | 'Send back'
type Context = { live?: LiveData; tint: Tint }
const isRevision = (r: Request) => r.kinds.some((k) => k.kind === 'CANDIDATE_SALARY_REVISION')
const STAGE_PAY = { TRAINEE: 'Pay during training', PROBATION: 'Pay during probation', CONFIRMED: 'Pay after confirmation' }
async function verify(client: typeof rpc, live: LiveData, role?: number) {
  const me = await client.accounts.me()
  if (
    !me ||
    me.employeeCode !== live.me.employeeCode ||
    me.isFormerEmployee ||
    me.mustChangePassword ||
    (me.activeRoleId ?? null) !== (role ?? null)
  )
    throw new Error('Your session or role changed. Sign in again.')
}
async function details(c: typeof rpc, r: Request, page: number): Promise<unknown> {
  const input = { approvalRequestId: r.id }
  switch (r.feature) {
    case 'LEAVE':
      return c.leave.applications.forApproval(input)
    case 'REGULARIZATION':
      return c.attendance.regularizations.forApproval(input)
    case 'SHIFT_CHANGE':
      return c.attendance.shiftChanges.forApproval(input)
    case 'COMP_OFF':
      return c.leave.compOff.forApproval(input)
    case 'TRAVEL_BUDGET': {
      const row = await c.travelBudgets.forApproval(input)
      const { reviewDraft } = row
      const budget = reviewDraft?.revised ?? row.budget
      return {
        reference: row.reference, travelType: budget.travelType, from: budget.fromLocation, to: budget.toLocation,
        starts: budget.travelStart, ends: budget.travelEnd, purpose: budget.purposeOfTravel, currency: budget.currency,
        costBreakdown: reviewDraft?.totals ?? row.totals, advanceRequested: budget.costs.advanceRequired,
        savedReview: reviewDraft ? 'Saved edits will apply when you approve or return this budget.' : undefined,
        attachment: row.attachment?.name,
      }
    }
    // a candidate's salary revision (2027-01-02) - a hiring review never comes here, it has its own screen
    case 'HIRING': {
      if (!isRevision(r)) return undefined
      const row = await c.candidates.salaryRevisions.get({ requestId: r.id })
      const money = (n: number | null | undefined) => (n == null ? 'Not set' : row.currency + ' ' + n.toLocaleString('en-IN'))
      const change = (now: number | null | undefined, next: number | null | undefined) =>
        (now ?? 0) === (next ?? 0) ? money(next) : money(now) + ' → ' + money(next)
      const range = row.pay?.range
      return {
        why: row.reason,
        designation: row.designation,
        company: row.company,
        ...(row.outsideRange && {
          warning: 'The new pay is outside the pay range approved for this vacancy' +
            (range ? ' (' + range.currency + ' ' + range.min.toLocaleString('en-IN') + ' – ' + range.max.toLocaleString('en-IN') + ' a year)' : ''),
        }),
        ...(!row.pay && { amounts: 'Shown to HR and to whoever is deciding this request now' }),
        ...Object.fromEntries((row.pay?.after ?? []).map((next) => {
          const now = row.pay!.before.find((b) => b.stage === next.stage)
          const lines = [...new Set([...next.lines, ...(now?.lines ?? [])].map((l) => l.name))]
          const monthly = (from: typeof next | undefined, name: string) => from?.lines.find((l) => l.name === name)?.monthlyAmount
          return [STAGE_PAY[next.stage], {
            'Fixed CTC a year': change(now?.annualCtc, next.annualCtc),
            ...((now?.performancePayAnnual || next.performancePayAnnual) && { 'Performance pay a year': change(now?.performancePayAnnual, next.performancePayAnnual) }),
            ...Object.fromEntries(lines.map((name) => [name + ' a month', change(monthly(now, name), monthly(next, name))])),
          }]
        })),
      }
    }
    case 'LOANS':
      return c.loans.forApproval(input)
    case 'LEAVE_ENCASHMENT':
      return c.leave.benefits.get(input)
    case 'JOB_CHANGE':
      return c.jobChanges.get(input)
    case 'FAMILY_NOMINEE_CHANGE':
      return c.employees.profileRequests.get(input)
    case 'OVERTIME':
      return c.overtime.get(input)
    case 'PROBATION_REVIEW':
      return c.probationReviews.get(input)
    case 'SEPARATION':
      return c.separations.get(input)
    case 'EXIT_CLEARANCE': {
      const record = await c.separations.get(input)
      return { record, equipment: await c.separations.clearance({ id: record.id }) }
    }
    case 'PAYROLL': {
      const id = Number(r.link?.match(/\/payroll\/(\d+)/)?.[1])
      if (!id) throw new Error('The payroll record is unavailable.')
      if (!r.link?.includes('tab=compare')) return c.payroll.get({ id })
      const saved = await c.payroll.comparison.saved({ runId: id, page, pageSize: 10 })
      const target = [saved.comparison, ...saved.others].find((x) => x?.approvalRequestId === r.id)
      if (!target) throw new Error('The comparison for this request is unavailable.')
      const result =
        target.id === saved.comparison?.id
          ? saved
          : await c.payroll.comparison.saved({ runId: id, page, pageSize: 10, comparisonId: target.id })
      return {
        comparison: result.comparison,
        counts: result.counts,
        items: result.items,
        page,
        total: result.total,
      }
    }
  }
}

async function review(live: LiveData, id: number, page: number, role?: number) {
  const client = role ? roleClient(role) : rpc
  await verify(client, live, role)
  const request = await client.approvals.get({ id })
  if (request.id !== id) throw new Error('Please reload this request.')
  const ready = !request.decideWith.length && !request.decideInSelfService
  const hiring =
    ready && request.feature === 'HIRING' && request.canDecide && !isRevision(request)
      ? (await client.candidates.recruitment.inbox()).find((x) => x.requestId === id)
      : undefined
  if (ready && request.feature === 'HIRING' && request.canDecide && !isRevision(request) && !hiring)
    throw new Error('This hiring review has changed. Refresh your inbox.')
  const facts = ready ? (hiring ?? (await details(client, request, page))) : undefined
  const pages =
    request.feature === 'PAYROLL' &&
    request.link?.includes('tab=compare') &&
    facts &&
    typeof facts === 'object' &&
    'total' in facts
      ? Math.ceil(Number(facts.total) / 10)
      : 1
  return { client, request, hiring, facts, pages }
}

// Keep the service's redacted field groups together, including old and proposed values.
export function Facts({ value }: { value: unknown }) {
  const [limit, expand] = useState(8)
  if (!value || typeof value !== 'object') return null
  return (
    <>
      {Object.entries(value)
        .slice(0, Array.isArray(value) ? limit : undefined)
        .map(([key, v]) => {
          if (
            v == null ||
            v === '' ||
            /^(id|approval)$|^can[A-Z]|Ids?$/.test(key) ||
            /hash|cipher|token|password|storageKey|base64|url$|path$|encrypted/i.test(key)
          )
            return null
          const label = Array.isArray(value)
            ? '#' + (Number(key) + 1)
            : key.includes(' ')
              ? key // already a label (a salary component's name keeps its capitals)
              : words(key.replace(/([a-z])([A-Z])/g, '$1 $2'))
          if (v instanceof Date)
            return (
              <Field key={key} label={label} text={key.endsWith('At') ? v.toLocaleString('en-GB') : dateText(v)} />
            )
          if (typeof v === 'object')
            return Object.keys(v).length ? (
              <View key={key} style={[ui.rule, { gap: 8 }]}>
                <Text style={ui.body}>{label}</Text>
                <Facts value={v} />
              </View>
            ) : null
          return (
            <Field
              key={key}
              label={label}
              text={
                typeof v === 'boolean'
                  ? v
                    ? 'Yes'
                    : 'No'
                  : /^[A-Z]+_[A-Z_]+$/.test(String(v))
                    ? words(String(v))
                    : String(v)
              }
            />
          )
        })}
      {Array.isArray(value) && value.length > limit && (
        <Button label={'Show more (' + (value.length - limit) + ' left)'} run={() => expand((n) => n + 8)} />
      )}
    </>
  )
}
// The record behind a request, without what the page already says above it.
function extra(facts?: Record<string, unknown>) {
  if (!facts) return
  const { employee, status, createdAt, reason, teamOff, isCancelRequest, fromSecondHalf, toFirstHalf, leaveType, ...rest } = facts
  return {
    ...(isCancelRequest ? { cancelsAnApprovedLeave: true } : {}),
    ...(leaveType && typeof leaveType === 'object' && 'name' in leaveType ? { leaveType: leaveType.name } : { leaveType }),
    ...rest,
    ...(fromSecondHalf ? { firstDay: 'Second half only' } : {}),
    ...(toFirstHalf ? { lastDay: 'First half only' } : {}),
  }
}
type Away = { employee: { name: string; employeeCode: string }; fromDate: Date; toDate: Date; waiting?: boolean }
function TeamAway({ rows }: { rows: Away[] }) {
  const [limit, expand] = useState(6)
  return (
    <View style={ui.card}>
      <View style={ui.row}>
        <Text accessibilityRole="header" style={ui.title}>Also away</Text>
        <Text style={ui.label}>{rows.length}</Text>
      </View>
      {rows.slice(0, limit).map((row, i) => (
        <View key={i} style={[ui.rule, ui.row]}>
          <Text style={[ui.body, { flex: 1 }]}>{row.employee.name}</Text>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <Text style={ui.label}>
              {+row.fromDate === +row.toDate ? dateText(row.fromDate) : dateText(row.fromDate) + ' – ' + dateText(row.toDate)}
            </Text>
            <Text style={ui.label}>{row.waiting ? 'Asked' : 'Approved'}</Text>
          </View>
        </View>
      ))}
      {rows.length > limit && <Button label={'Show more (' + (rows.length - limit) + ' left)'} run={() => expand(limit + 8)} />}
    </View>
  )
}
function Field({ label, text }: { label: string; text: string }) {
  return (
    <View style={[ui.row, { alignItems: 'flex-start' }]}>
      <Text style={[ui.label, { flex: 2 }]}>{label}</Text>
      <Text selectable style={[ui.body, { flex: 3, textAlign: 'right' }]}>
        {text}
      </Text>
    </View>
  )
}
function Button({ label, run, color = paper }: { label: string; run: () => void; color?: string }) {
  return (
    <Tap label={label} onPress={run}>
      <View style={[ui.button, { backgroundColor: color }]}>
        <Text style={[ui.body, { color: label === 'Reject' ? '#A5392F' : ink }]}>{label}</Text>
      </View>
    </Tap>
  )
}
const demo = {
  id: 1,
  label: 'Casual leave',
  employee: { name: 'Maya Roy' },
  summary: '18 Dec · 1 day',
  status: 'PENDING',
  step: { stepNo: 1, of: 2 },
  raisedAt: new Date('2026-12-15'),
}
function Post({ sent, tint, active }: { sent: boolean; tint: Tint; active: boolean }) {
  const [accent, soft, light, mid, deep, dark] = tints[tint]
  const reduced = useReduced()
  const travel = useRef(new Animated.Value(sent ? 1 : 0)).current
  useEffect(() => {
    const toValue = sent ? 1 : 0
    if (reduced || !active) return travel.setValue(toValue)
    const motion = Animated.spring(travel, {
      toValue,
      damping: 19,
      stiffness: 165,
      mass: 0.8,
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [sent, reduced, active, travel])
  return (
    <View pointerEvents="none" style={{ width: 100, height: 84, transform: [{ rotate: '9deg' }] }}>
      <Svg width={100} height={84} style={{ position: 'absolute' }}>
        <Path d="M4 31L44 4Q50 0 56 4L96 31V74Q96 81 89 81H11Q4 81 4 74Z" fill={deep} />
        <Path d="M4 31L50 60 96 31" fill={dark} />
      </Svg>
      <Animated.View
        style={{
          position: 'absolute',
          left: 12,
          top: 10,
          width: 76,
          height: 53,
          borderRadius: 8,
          backgroundColor: 'white',
          padding: 10,
          gap: 6,
          transform: [
            { translateY: travel.interpolate({ inputRange: [0, 1], outputRange: [0, 22] }) },
            { rotate: travel.interpolate({ inputRange: [0, 1], outputRange: ['-9deg', '0deg'] }) },
          ],
        }}
      >
        {[25, 49, 41].map((width, i) => (
          <View key={i} style={{ width, height: 4, backgroundColor: i ? light : deep, borderRadius: 2 }} />
        ))}
      </Animated.View>
      <Svg width={100} height={84} style={{ position: 'absolute' }}>
        <Path d="M4 31L82 81H11Q4 81 4 74Z" fill={mid} />
        <Path d="M96 31L18 81H89Q96 81 96 74Z" fill={light} />
        <Path d="M5 78L44 53Q50 49 56 53L95 78Q93 81 89 81H11Q6 81 5 78Z" fill={accent} />
      </Svg>
      <Animated.View
        style={{ position: 'absolute', top: 41, right: 9, opacity: travel, transform: [{ scale: travel }] }}
      >
        <View style={[ui.round, { backgroundColor: ink, width: 29, height: 29 }]}>
          <ArrowUpRight size={18} color={soft} />
        </View>
      </Animated.View>
    </View>
  )
}
// Beside a finished review queue: what you are waiting for from others.
export function Waiting({ live, tint, open }: Context & { open: (id: number, label: string) => void }) {
  const [accent, soft, , , deep] = tints[tint]
  const { data, error } = useRead(live ? 'waiting' : null, async () => {
    await verify(rpc, live!)
    return rpc.approvals.listMine()
  })
  const rows = live ? data : [{ ...demo, id: 2, employee: { name: 'You' } }]
  const pending = rows?.filter((r) => r.status === 'PENDING')
  return (
    <View style={ui.card}>
      <View style={ui.row}>
        <Text accessibilityRole="header" style={ui.title}>Waiting on others</Text>
        {!!pending && <Text style={ui.label}>{pending.length}</Text>}
      </View>
      {!!error && !rows && <Text style={ui.body}>{error}</Text>}
      {!rows && !error && [1, 2].map((n) => <View key={n} style={{ height: 72, borderRadius: 16, backgroundColor: paper }} />)}
      {!!pending && !pending.length && <Text style={ui.label}>None of your requests is waiting.</Text>}
      {pending?.slice(0, 6).map((r, i) => (
        <Rise key={r.id} delay={i * 45}>
          <Tap label={'Open your ' + r.label} onPress={() => open(r.id, r.label)}>
            <View style={[ui.rule, { gap: 9 }]}>
              <View style={ui.row}>
                <Text style={[ui.body, { flex: 1 }]}>{r.label}</Text>
                <ArrowUpRight size={17} color={ink} />
              </View>
              {!!r.summary && <Text style={ui.label}>{r.summary}</Text>}
              {!!r.step && (
                <>
                  <View style={ui.inline}>
                    {Array.from({ length: r.step.of }, (_, n) => (
                      <View key={n} style={{ flex: 1, height: 6, borderRadius: 4, backgroundColor: n + 1 < r.step!.stepNo ? deep : n + 1 === r.step!.stepNo ? accent : soft }} />
                    ))}
                  </View>
                  <Text style={[ui.label, { color: deep }]}>
                    With step {r.step.stepNo} of {r.step.of} · sent {dateText(r.raisedAt)}
                  </Text>
                </>
              )}
            </View>
          </Tap>
        </Rise>
      ))}
      {!!pending && pending.length > 6 && <Text style={ui.label}>{pending.length - 6} more in My requests</Text>}
    </View>
  )
}
export function InboxPage({
  live,
  tint,
  active,
  done,
  stamp,
  notice,
  selected,
  onOpen,
}: Context & {
  active: boolean
  done: boolean
  stamp: number
  notice: string
  selected?: number
  // `next`: opened by the page itself, not by a tap
  onOpen: (id: number, label: string, next?: boolean) => void
}) {
  const [tab, select] = useState(0)
  const [revision, reload] = useState(0)
  const [accent, soft, , , deep] = tints[tint]
  const { data, error } = useRead(live ? tab + '-' + revision + '-' + stamp : null, async () => {
    await verify(rpc, live!)
    return tab ? rpc.approvals.listMine() : rpc.approvals.listToDecide()
  })
  const rows = live
    ? data
    : tab
      ? [{ ...demo, id: 2, employee: { name: 'You' } }]
      : done
        ? []
        : [demo]
  const loading = !!live && !rows && !error
  const [query, search] = useState('')
  const [lateOnly, filter] = useState(false)
  const overdue = (step: unknown) => !!step && typeof step === 'object' && 'late' in step && !!step.late
  const late = rows?.filter((r) => overdue(r.step)).length ?? 0
  const term = query.trim().toLowerCase()
  const matches = rows?.filter(
    (r) =>
      (!lateOnly || overdue(r.step)) &&
      [r.label, r.summary, r.employee?.name, words(r.status), 'candidate' in r ? r.candidate?.name : '']
        .join(' ')
        .toLowerCase()
        .includes(term),
  )
  // With room beside the list, the first request to review is already open, and the next one follows a decision. Once per
  // round, so closing it leaves it closed.
  const { wide } = useWide()
  const offered = useRef<number | undefined>(undefined)
  const first = rows?.[0]
  useEffect(() => {
    if (!wide || !active || tab || offered.current === stamp) return
    if (selected !== undefined) offered.current = stamp
    else if (first) {
      offered.current = stamp
      onOpen(first.id, first.label, true)
    }
  })
  function switchTab(next: number) {
    search('')
    filter(false)
    select(next)
  }
  return (
    <>
      <View style={[ui.card, ui.row, { backgroundColor: soft, overflow: 'hidden', paddingVertical: 11 }]}>
        <View style={{ gap: 4, flex: 1 }}>
          <Text style={[ui.label, { color: deep }]}>{tab ? 'Submitted by you' : 'Awaiting your review'}</Text>
          <Text style={[ui.big, { fontSize: 30 }]}>
            {rows ? rows.length + (rows.length === 1 ? ' request' : ' requests') : '—'}
          </Text>
          {(late > 0 || lateOnly) && (
            <Tap label="Filter overdue" selected={lateOnly} onPress={() => filter(!lateOnly)}>
              <View
                style={[
                  ui.button,
                  { alignSelf: 'flex-start', minHeight: 36, backgroundColor: lateOnly ? ink : 'white' },
                ]}
              >
                <Text style={[ui.label, { color: lateOnly ? accent : deep }]}>
                  {lateOnly ? 'Show all' : late + ' overdue'}
                </Text>
              </View>
            </Tap>
          )}
        </View>
        <Tap label={tab ? 'Open review queue' : 'Open submitted requests'} onPress={() => switchTab(tab ? 0 : 1)}>
          <Post sent={!!tab} tint={tint} active={active} />
        </Tap>
      </View>
      <Segments items={['For review', 'My requests']} index={tab} select={switchTab} tint={tint} />
      {!!notice && (
        <Done text={notice} tint={tint} />
      )}
      {!tab && <Batch live={live} tint={tint} changed={() => reload((n) => n + 1)} />}
      <PageSwap page={tab}>
        <View style={ui.card}>
          <View style={ui.row}>
            <Text style={ui.title}>{tab ? 'Request history' : 'Review queue'}</Text>
            <Tap label="Refresh inbox" onPress={() => reload((n) => n + 1)}>
              <View style={[ui.button, { backgroundColor: paper, minHeight: 40, paddingHorizontal: 12 }]}>
                <Spin on={!!live && !data && !error}>
                  <RefreshCw size={15} color={ink} />
                </Spin>
                <Text style={ui.label}>Refresh</Text>
              </View>
            </Tap>
          </View>
          {!!error && !rows && <Text style={ui.body}>{error}</Text>}
          {loading &&
            [1, 2, 3].map((n) => (
              <View key={n} style={{ height: 72, borderRadius: 16, backgroundColor: paper }} />
            ))}
          {!!rows && !rows.length && (
            <Text style={ui.body}>{tab ? 'No requests yet.' : 'You’re all caught up.'}</Text>
          )}
          {!!error && !!rows && <Text style={ui.body}>{error}</Text>}
          {((rows?.length ?? 0) > 3 || !!query) && (
            <TextInput
              style={[ui.field, { backgroundColor: paper }]}
              accessibilityLabel="Search requests"
              placeholder="Name, request or status"
              value={query}
              onChangeText={search}
            />
          )}
          {!!rows?.length && !matches?.length && (
            <Tap
              label="Clear request filters"
              onPress={() => {
                filter(false)
                search('')
              }}
            >
              <View style={ui.button}>
                <Text style={ui.body}>No matches · Clear filters</Text>
              </View>
            </Tap>
          )}
          {matches?.map((r, i) => {
            const name =
              r.employee?.name ??
              ('candidate' in r ? (r.candidate?.name ?? r.company?.name ?? r.requestedBy?.name) : null)
            const step = r.step
            return (
              <Rise key={r.id} delay={Math.min(i, 6) * 40}>
                <Tap label={'Open ' + r.label + ' ' + (name ?? r.id)} onPress={() => onOpen(r.id, r.label)}>
                  <View style={[ui.rule, { gap: 8, paddingBottom: 7 }, r.id === selected && chosen(soft)]}>
                    <View style={ui.row}>
                      <Text style={[ui.body, { flex: 1 }]}>{name ?? r.label}</Text>
                      <Text
                        style={[
                          ui.label,
                          {
                            color: deep,
                            backgroundColor: soft,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 14,
                          },
                        ]}
                      >
                        {words(r.status)}
                      </Text>
                      <ArrowUpRight size={17} color={ink} />
                    </View>
                    <Text style={ui.body}>{[name && r.label, r.summary].filter(Boolean).join(' · ')}</Text>
                    <View style={ui.row}>
                      <Text style={ui.label}>{dateText(r.raisedAt)}</Text>
                      {step && (
                        <Text style={ui.label}>
                          {'late' in step && step.late ? 'Overdue · ' : ''}Step {step.stepNo} of {step.of}
                        </Text>
                      )}
                    </View>
                    {step && (
                      <View style={ui.inline}>
                        {Array.from({ length: step.of }, (_, i) => (
                          <View
                            key={i}
                            style={{
                              flex: 1,
                              height: 4,
                              borderRadius: 4,
                              backgroundColor:
                                i + 1 < step.stepNo ? deep : i + 1 === step.stepNo ? accent : '#EDEAE3',
                            }}
                          />
                        ))}
                      </View>
                    )}
                  </View>
                </Tap>
              </Rise>
            )
          })}
        </View>
      </PageSwap>
    </>
  )
}

type HiringReview = Awaited<ReturnType<typeof rpc.candidates.recruitment.inbox>>[number]
function HiringTerms({ item, tint }: { item: HiringReview; tint: Tint }) {
  const [index, select] = useState(0),
    [expanded, expand] = useState(false)
  const [accent, soft, , , deep] = tints[tint]
  const { pay } = item
  const stages = [{ ...pay, stage: 'Initial' }, ...pay.stages]
  const current = stages[index] ?? stages[0]
  const figure = (value: number) =>
    pay.currency + ' ' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return (
    <>
      <View style={{ gap: 6 }}>
        <Text style={[ui.label, { color: deep }]}>
          {item.stageLabel} · Revision {item.revision}
        </Text>
        <Text style={ui.title}>{item.name}</Text>
        <Text style={ui.body}>
          {item.designation} · {item.site}
        </Text>
        <Text style={ui.label}>
          Joining {dateText(item.joiningDate)} · {words(item.employmentType)}
        </Text>
      </View>
      {stages.length > 1 && (
        <Segments tint={tint} items={stages.map((s) => words(s.stage))} index={index} select={select} />
      )}
      <PageSwap page={index}>
        <View style={[ui.card, { backgroundColor: ink }]}>
          <Text style={[ui.label, { color: paper }]}>Annual fixed CTC</Text>
          <Text adjustsFontSizeToFit numberOfLines={1} style={[ui.big, { color: accent }]}>
            {figure(current.annual)}
          </Text>
          <InrLine amount={current.annual} currency={pay.currency} color={paper} />
          {!!current.performance && (
            <Text style={[ui.body, { color: paper }]}>Performance · {figure(current.performance)}</Text>
          )}
          {!!current.lines.length && (
            <>
              <Button
                label={expanded ? 'Hide monthly amounts' : 'Monthly amounts'}
                color={soft}
                run={() => expand(!expanded)}
              />
              <Unfold open={expanded}>
                  <View style={{ gap: 9 }}>
                    {current.lines.map((l, i) => (
                      <View style={ui.row} key={i}>
                        <Text style={[ui.label, { flex: 1, color: paper }]}>{l.name}</Text>
                        <Text style={[ui.body, { color: paper }]}>{figure(l.monthly)}</Text>
                      </View>
                    ))}
                  </View>
              </Unfold>
            </>
          )}
        </View>
      </PageSwap>
      <CandidateBackground
        tint={tint}
        existing={item.background.existingAnnual}
        agreed={item.background.agreedAnnual}
        currency={pay.currency}
        facts={[
          ['Last company', item.background.lastCompany],
          ['Total experience', item.background.experienceYears === null ? null : item.background.experienceYears + ' years'],
          ['Age', item.background.age === null ? null : item.background.age + ' years'],
          ['Final interviewer', item.background.finalInterviewer],
          ['Recruiter', item.background.recruiter],
        ]}
      />
      <Facts
        value={{
          company: item.company,
          department: item.department,
          grade: item.grade,
          vacancy: item.approvedPosition,
          hiringReason: item.hiringReason,
          replacementComparison: item.replacementComparison,
          terms: item.terms,
          decisions: item.decisions,
        }}
      />
      <Text style={ui.label}>Approval records your decision. HR issues the letter separately.</Text>
    </>
  )
}
type HiringFile = Awaited<ReturnType<typeof rpc.candidates.recruitment.documents>>['documents'][number]
function HiringEvidence({ client, requestId, tint }: { client: typeof rpc; requestId: number; tint: Tint }) {
  const [revision, reload] = useState(0)
  const [opened, open] = useState<HiringFile>()
  const [inspected, inspect] = useState<number[]>([])
  const [rejecting, reject] = useState<number>()
  const [reason, setReason] = useState('')
  const [error, fail] = useState('')
  const lock = useRef(false)
  const [busy, wait] = useState(false)
  const { data, error: readError } = useRead(`evidence:${requestId}:${revision}`, () =>
    client.candidates.recruitment.documents({ requestId }),
  )
  async function decide(file: HiringFile, approve: boolean) {
    if (lock.current || !data?.canDecide || !inspected.includes(file.id)) return
    if (!approve && !reason.trim()) return
    lock.current = true
    wait(true)
    fail('')
    try {
      await client.candidates.recruitment.decideDocument({
        requestId, documentId: file.id, approve, ...(!approve && { reason: reason.trim() }),
      })
      reject(undefined)
      setReason('')
      reload(n => n + 1)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to save the document decision.')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <View style={[ui.rule, { gap: 10 }]}>
      <Text style={ui.title}>Review documents</Text>
      {readError ? <Problem message={readError} retry={() => reload(n => n + 1)} /> : !data ? <Bar width={210} /> : (
        <>
          {!data.documents.length && <Text style={ui.body}>No review documents are attached.</Text>}
          {data.documents.map(file => (
            <View key={file.id} style={[ui.rule, { gap: 7 }]}>
              <Text style={ui.body}>{file.label || file.fileName}</Text>
              <Text style={ui.label}>{words(file.verificationStatus)}{file.rejectionReason ? ' · ' + file.rejectionReason : ''}</Text>
              {file.available && <Button label="Open document" run={() => open(file)} />}
              {data.canDecide && inspected.includes(file.id) && !busy && (
                <>
                  {file.verificationStatus !== 'VERIFIED' && <Button label="Approve document" color={tints[tint][0]} run={() => void decide(file, true)} />}
                  {file.verificationStatus !== 'REJECTED' && <Button label="Reject document" run={() => { reject(file.id); setReason('') }} />}
                  {rejecting === file.id && <>
                    <TextInput accessibilityLabel="Rejection reason" placeholder="Give the reason for rejection" value={reason} onChangeText={setReason} style={ui.field} maxLength={500} />
                    {!!reason.trim() && <Button label="Confirm document rejection" run={() => void decide(file, false)} />}
                    <Button label="Cancel rejection" run={() => reject(undefined)} />
                  </>}
                </>
              )}
            </View>
          ))}
        </>
      )}
      {!!error && <Text accessibilityRole="alert" style={ui.body}>{error}</Text>}
      {opened && <FileReview title={opened.fileName}
        load={() => client.candidates.recruitment.documentFile({ requestId, documentId: opened.id })}
        seen={() => inspect(previous => [...new Set([...previous, opened.id])])}
        close={() => open(undefined)} />}
    </View>
  )
}

export function Review({
  id,
  live,
  tint,
  saved,
  onLock,
}: Context & { id: number; saved: (action: Choice) => void; onLock: (held: boolean) => void }) {
  const [accent, soft, , , deep] = tints[tint]
  const [page, turn] = useState(1)
  const [editor, setEditor] = useState<{ access: Access; candidate: Awaited<ReturnType<typeof rpc.candidates.get>> }>()
  const editorGuard = useRef<(() => void) | null>(null)
  const editorScroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const insets = useSafeAreaInsets()
  const [role, choose] = useState<{ id: number; name: string }>()
  const [revision, reload] = useState(0)
  const [preview, showPreview] = useState(false)
  const [choice, pick] = useState<Choice>()
  const [note, write] = useState('')
  const [failure, fail] = useState('')
  const submitting = useRef(false)
  const [busy, wait] = useState(false)
  const { data, error } = useRead(live ? [id, role?.id, revision, page].join(':') : null, () =>
    review(live!, id, page, role?.id),
  )
  const place = [id, role?.id, page].join(':')
  const seen = useRef<{ place: string; data: NonNullable<typeof data> } | undefined>(undefined)
  if (data) seen.current = { place, data }
  if (error) seen.current = undefined
  const view = !error && seen.current?.place === place ? (data ?? seen.current.data) : data
  const r = view?.request
  const allowed = live
    ? !!data && r?.canDecide && !!r.expectedStepId && !r.decideWith.length && !r.decideInSelfService
    : id === 1
  const reason = note.trim()
  const min = choice === 'Approve' ? 0 : choice === 'Send back' || view?.hiring ? 3 : 1
  const loading = !!live && !data && !error
  useEffect(() => {
    onLock(busy || !!editor)
    return () => onLock(false)
  }, [busy, editor, onLock])
  async function submit() {
    if (!allowed || !choice || submitting.current || reason.length < min || failure) return
    submitting.current = true
    wait(true)
    try {
      if (live) {
        if (!view || !r?.expectedStepId) throw new Error('Reload the request.')
        const { client, hiring } = view
        await verify(client, live, role?.id)
        const expectedStepId = r.expectedStepId
        if (hiring)
          await client.candidates.recruitment.decide({
            id: hiring.id,
            stage: hiring.stage,
            expectedStepId: hiring.expectedStepId,
            action: choice === 'Approve' ? 'APPROVE' : choice === 'Reject' ? 'REJECT' : 'RETURN',
            reason: reason || undefined,
          })
        else if (choice === 'Send back') {
          if (!r.canSendBack) throw new Error('Cannot send this request back.')
          await client.approvals.sendBack({ id, expectedStepId, reason })
        } else
          await client.approvals.decide({
            id,
            expectedStepId,
            approve: choice === 'Approve',
            comment: reason || undefined,
          })
      }
      feedback(true)
      saved(choice)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Check the request before trying again.')
      submitting.current = false
      wait(false)
    }
  }
  // What the approver needs first: who asks, for what, why, and who else is away then.
  const facts = (view?.facts && !view.hiring ? view.facts : undefined) as Record<string, unknown> | undefined
  const why = live ? facts?.reason : 'Family event'
  const away = Array.isArray(facts?.teamOff) ? (facts.teamOff as Away[]) : []
  const who = live ? (r?.employee?.name ?? r?.candidate?.name ?? r?.company?.name) : id === 1 ? demo.employee.name : 'You'
  // Hiring evidence and a company's figures are read before they are decided; anything else can be decided at once.
  const readFirst = !!view?.hiring || !!r?.company || (!!r && isRevision(r))
  const decision = allowed && !failure && (
    <View style={ui.card}>
      {!choice ? (
        <>
          <Text style={ui.title}>Your decision</Text>
          <Button label="Approve" run={() => pick('Approve')} color={accent} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(!live || r?.canSendBack || view?.hiring) && (
              <View style={{ flex: 1 }}>
                <Button label="Send back" run={() => pick('Send back')} color={soft} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Button label="Reject" run={() => pick('Reject')} />
            </View>
          </View>
        </>
      ) : (
        <>
          <Text style={ui.title}>{choice} this request?</Text>
          <Text style={ui.label}>
            {live ? (role?.name ?? 'Employee self-service') : 'Sample only'} ·{' '}
            {min ? 'Reason required (' + min + '–500 characters)' : 'Optional comment'}
          </Text>
          <TextInput
            accessibilityLabel="Decision note"
            style={[ui.field, { minHeight: 86 }]}
            multiline
            maxLength={500}
            placeholder="Add a note"
            value={note}
            onChangeText={write}
            editable={!busy}
          />
          {busy ? (
            <Text style={ui.body}>Saving…</Text>
          ) : (
            <>
              {reason.length >= min && (
                <Button label={'Confirm ' + choice.toLowerCase()} run={submit} color={accent} />
              )}
              <Button
                label="Cancel"
                run={() => {
                  pick(undefined)
                  write('')
                }}
              />
            </>
          )}
        </>
      )}
    </View>
  )
  return (
    <>
      {editor && (
        <Modal visible animationType="slide" onRequestClose={() => editorGuard.current ? editorGuard.current() : setEditor(undefined)}>
          <ScrollView ref={editorScroll} style={{ backgroundColor: paper }} contentContainerStyle={{ padding: 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }}>
            <Candidate access={editor.access} live={live} draft={editor.candidate} tint={tint}
              guard={editorGuard} top={() => editorScroll.current?.scrollTo({ y: 0 })}
              close={() => setEditor(undefined)}
              created={() => { setEditor(undefined); pick(undefined); write(''); reload(n => n + 1) }} />
          </ScrollView>
        </Modal>
      )}
      {!!live && (
        <Tap label="Refresh request" onPress={() => reload((v) => v + 1)}>
          <View style={[ui.button, { backgroundColor: 'white', alignSelf: 'flex-start', paddingHorizontal: 14 }]}>
            <Spin on={loading}>
              <RefreshCw size={15} color={ink} />
            </Spin>
            <Text style={ui.label}>Refresh</Text>
          </View>
        </Tap>
      )}
      {!live || r ? (
        <>
          <View style={[ui.card, { backgroundColor: ink }]}>
            <Text style={[ui.label, { color: accent }]}>
              {r ? words(r.status) : 'Sample · Pending'} · {dateText(r ? r.raisedAt : demo.raisedAt)}
            </Text>
            {!!who && (
              <View style={{ gap: 2 }}>
                <Text style={[ui.title, { color: 'white' }]}>{who}</Text>
                {!!r?.employee && <Text style={[ui.label, { color: '#EAE8E3' }]}>{r.employee.employeeCode}</Text>}
              </View>
            )}
            <Text style={[ui.body, { color: 'white' }]}>{r ? r.summary || r.label : demo.label + ' · ' + demo.summary}</Text>
            {typeof why === 'string' && !!why && <Text style={[ui.label, { color: '#EAE8E3' }]}>“{why}”</Text>}
            {away.length > 0 && (
              <Text style={[ui.label, { color: accent }]}>
                {away.length} {away.length === 1 ? 'other' : 'others'} in the team away or asking for these days
              </Text>
            )}
          </View>
          {!readFirst && decision}
          {r && (!!r.candidate || !!r.company || !!r.held || !!r.closedAt || !!r.cancelReason || !!r.decideWith.length || !!role || r.requestedBy?.name !== r.employee?.name) && (
            <View style={ui.card}>
              <Facts
                value={{
                  candidate: r.candidate,
                  company: r.company,
                  requestedBy: r.requestedBy?.name,
                  held: r.held,
                  closedBy: r.closedBy?.name,
                  closedAt: r.closedAt,
                  cancelReason: r.cancelReason,
                }}
              />
              {r.decideWith.map((item) => (
                <Button
                  key={item.id}
                  label={'Review as ' + item.name}
                  color={accent}
                  run={() => {
                    turn(1)
                    choose(item)
                  }}
                />
              ))}
              {role && (
                <Button
                  label={role.name + ' · Return to self-service'}
                  run={() => {
                    if (!busy) {
                      turn(1)
                      choose(undefined)
                      pick(undefined)
                      write('')
                      fail('')
                    }
                  }}
                />
              )}
            </View>
          )}
          {(!live || !!view?.facts) && (
            <View style={ui.card}>
              <Text style={ui.title}>{view?.hiring ? 'Terms and evidence' : 'Request details'}</Text>
              {live && view?.hiring?.canEditCandidate && (
                <Button label="Edit candidate details" run={() => void (async () => {
                  try {
                    const me = await view.client.accounts.me()
                    const active = me?.availableRoles.find(item => item.id === me.activeRoleId)
                    if (!me || !active || me.employeeCode !== live.me.employeeCode) throw Error('Open the role with Onboarding Edit.')
                    const candidate = await view.client.candidates.get({ id: view.hiring!.candidateId })
                    setEditor({ access: { client: view.client, role: active, employee: me.employeeCode }, candidate })
                  } catch (e) { fail(e instanceof Error ? e.message : 'Unable to open the editor.') }
                })()} />
              )}
              {view?.hiring?.loi && <Button label="Preview LOI" run={() => showPreview(true)} />}
              {preview && live?.foreground && view?.hiring?.loi && (
                <FileReview
                  title="Letter of intent"
                  load={() => view.client.candidates.recruitment.loiPreview({ requestId: id })}
                  close={() => showPreview(false)}
                />
              )}
              {view?.hiring ? (
                <>
                  <HiringTerms key={view.hiring.expectedStepId} item={view.hiring} tint={tint} />
                  <HiringEvidence client={view.client} requestId={id} tint={tint} />
                </>
              ) : (
                <Facts
                  value={
                    live
                      ? extra(facts)
                      : {
                          date: '18 Dec 2026',
                          reason: 'Family event',
                          balance: '3 days',
                        }
                  }
                />
              )}
            </View>
          )}
          {away.length > 0 && <TeamAway rows={away} />}
          {!!view && view.pages > 1 && (
            <View style={ui.row}>
              {page > 1 && (
                <Button
                  label="Previous"
                  run={() => {
                    pick(undefined)
                    turn(page - 1)
                  }}
                />
              )}
              <Text style={ui.label}>
                Page {page} of {view.pages}
              </Text>
              {page < view.pages && (
                <Button
                  label="Next"
                  run={() => {
                    pick(undefined)
                    turn(page + 1)
                  }}
                />
              )}
            </View>
          )}
          <View style={ui.card}>
            <Text style={ui.title}>Approval history</Text>
            {r?.submissions.map((item) => (
              <Text key={item.roundNo} style={ui.body}>
                Submission {item.roundNo} · {item.summary}
              </Text>
            ))}
            {r ? (
              r.steps.map((s, i) => (
                <View key={i} style={[ui.rule, { gap: 6 }]}>
                  <Text style={[ui.label, { color: deep }]}>
                    Round {s.roundNo} · Step {s.stepNo} · {words(s.status)}
                    {s.late ? ' · Overdue' : ''}
                  </Text>
                  <Text style={ui.body}>{s.who}</Text>
                  <Facts
                    value={{
                      approver: s.approver?.name,
                      delegatedFrom: s.delegatedFrom?.name,
                      openedAt: s.openedAt,
                      dueAt: s.dueAt,
                      decidedBy: s.decidedBy?.name,
                      decidedAt: s.decidedAt,
                      comment: s.comment,
                      note: s.note,
                      override: s.isOverride || undefined,
                      automatic: s.autoDecided || undefined,
                    }}
                  />
                </View>
              ))
            ) : (
              <Text style={ui.body}>Step 1 of 2 · Reporting manager</Text>
            )}
          </View>
          {readFirst && decision}
        </>
      ) : (
        !error &&
        [1, 2, 3].map((n) => (
          <View key={n} style={ui.card}>
            <Bar width={160} height={22} />
            <Bar width={210} />
            <Bar width={130} />
          </View>
        ))
      )}
      {!!(failure || error) && (
        <View style={ui.card}>
          <Text style={ui.body}>{failure || error}</Text>
          <Button
            label="Reload request"
            run={() => {
              fail('')
              reload((v) => v + 1)
            }}
          />
        </View>
      )}
    </>
  )
}

const demoReviews: HiringReview[] = ['Anaya Sen', 'Neel Roy', 'Tara Shah'].map((name, i) => {
  const annual = 600000 + i * 120000
  return {
    id: i + 1,
    requestId: i + 1,
    candidateId: i + 1,
    revision: 1,
    name,
    stage: 0,
    expectedStepId: i + 1,
    canEditCandidate: false,
    stageLabel: 'Reporting manager',
    createdAt: new Date(),
    loi: null,
    approvedPosition: null,
    hiringReason: 'NEW_POSITION',
    replacementComparison: null,
    company: 'Demo',
    site: 'Kharagpur',
    department: 'Design',
    designation: ['Engineer', 'Designer', 'Senior engineer'][i],
    joiningDate: new Date(Date.UTC(2027, 0, 4 + i)),
    employmentType: 'PERMANENT',
    grade: null,
    background: { existingAnnual: 500000 + i * 130000, agreedAnnual: annual, age: 27 + i, experienceYears: 3 + i, lastCompany: 'Sample Industries', finalInterviewer: 'Ira Shah', recruiter: 'Aaron Sen' },
    pay: {
      annual,
      performance: null,
      currency: 'INR',
      lines: [
        { name: 'Basic', monthly: annual / 24 },
        { name: 'Allowances', monthly: annual / 24 },
      ],
      stages: [],
    },
    terms: {
      location: null,
      position: null,
      validUntil: null,
      contractEnd: null,
      trainingMonths: null,
      noticeTraining: null,
      probationMonths: 6,
      noticeProbation: '1M',
      noticeConfirmed: '2M',
    },
    canViewCandidate: true,
    decisions: [],
  }
})
// Each batch belongs to a single authenticated context, including named steps in self-service.
export function Batch({ live, tint, access, changed }: Context & { access?: Access; changed: () => void }) {
  const [open, show] = useState(false),
    [revision, bump] = useState(0),
    [selected, pick] = useState<HiringReview[]>([]),
    [search, filter] = useState(''),
    [index, focus] = useState(-1),
    [preview, inspect] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [notice, say] = useState(''),
    [sample, update] = useState(demoReviews),
    [limit, more] = useState(20)
  const reduced = useReduced(),
    insets = useSafeAreaInsets()
  const locked = useRef(false),
    scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const [accent, soft, , , deep] = tints[tint],
    client = access?.client ?? rpc
  async function read() {
    if (!live) return sample
    await verify(client, live, access?.role.id)
    return client.candidates.recruitment.inbox()
  }
  const result = useRead(open ? String(revision) : null, read)
  const rows = result.data ?? [],
    visible = rows.filter((r) =>
      [r.name, r.company, r.designation, r.site, r.stageLabel]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
  const current = selected[index],
    hidden = selected.filter((r) => !visible.some((v) => v.id === r.id)).length
  const move = (n: number) => {
    focus(n)
    scroll.current?.scrollTo({ y: 0, animated: false })
  }
  function reset() {
    pick([])
    move(-1)
    filter('')
    fail('')
    more(20)
    bump((n) => n + 1)
  }
  function close() {
    if (locked.current) return
    if (preview) return inspect(false)
    if (index >= 0) return move(-1)
    show(false)
    reset()
  }
  async function approve() {
    if (locked.current || !selected.length || index !== selected.length || !result.data) return
    locked.current = true
    wait(true)
    fail('')
    try {
      const fresh = await read()
      if (selected.some((r) => !fresh.some((x) => x.id === r.id && JSON.stringify(x) === JSON.stringify(r))))
        throw Error('The queue or reviewed terms changed. Review the current requests again.')
      const { count } = live
        ? await client.candidates.recruitment.approveBatch({
            items: selected.map(({ id, stage, expectedStepId }) => ({ id, stage, expectedStepId })),
          })
        : { count: selected.length }
      if (!live) update(sample.filter((r) => !selected.some((s) => s.id === r.id)))
      reset()
      show(false)
      feedback(true)
      say((live ? '' : 'Sample · ') + count + ' approved at your step. No letters sent.')
      changed()
    } catch (e) {
      reset()
      fail(
        (e instanceof Error ? e.message : 'Could not confirm the decision.') +
          ' Check the refreshed queue before retrying.',
      )
    } finally {
      locked.current = false
      wait(false)
    }
  }
  return (
    <>
      <Button
        label="Hiring sign-off"
        color={soft}
        run={() => {
          reset()
          say('')
          show(true)
        }}
      />
      {!!notice && (
        <Done text={notice} tint={tint} />
      )}
      {open && (!live || live.foreground) && (
        <Modal visible animationType={reduced ? 'none' : 'slide'} onRequestClose={close}>
          <View
            style={{
              flex: 1,
              paddingTop: Math.max(18, insets.top),
              paddingLeft: insets.left,
              paddingRight: insets.right,
              paddingBottom: Math.max(12, insets.bottom),
              backgroundColor: paper,
            }}
          >
            <View style={[ui.row, { paddingHorizontal: 18, paddingBottom: 10 }]}>
              <Tap label={index >= 0 ? 'Previous view' : 'Close sign-off'} onPress={close}>
                <View style={ui.round}>
                  <ArrowLeft color={ink} size={19} />
                </View>
              </Tap>
              <Text style={ui.title}>Hiring sign-off</Text>
              <Text style={ui.body}>{selected.length} / 25</Text>
            </View>
            <ScrollView
              ref={scroll}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={{ padding: 16, gap: 12, maxWidth: 600, width: '100%', alignSelf: 'center' }}
            >
              <Rise key={index}>
                <View style={{ gap: 12 }}>
                  {index < 0 ? (
                    <>
                      <View style={[ui.card, { backgroundColor: ink }]}>
                        <Text style={[ui.label, { color: accent }]}>
                          {access?.role.name ?? (live ? 'Self-service' : 'Sample decisions')}
                        </Text>
                        <Text style={[ui.title, { color: paper }]}>
                          {result.data ? rows.length + ' awaiting review' : 'Hiring queue'}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 3 }}>
                          {Array.from({ length: 25 }, (_, i) => (
                            <View
                              key={i}
                              style={{
                                flex: 1,
                                borderRadius: 4,
                                height: i % 5 === 4 ? 18 : 12,
                                backgroundColor: i < selected.length ? accent : '#575751',
                              }}
                            />
                          ))}
                        </View>
                        <Text style={[ui.label, { color: paper }]}>
                          Choose up to 25. Review each offer before signing together.
                        </Text>
                      </View>
                      {!!error && (
                        <Text accessibilityRole="alert" style={ui.body}>
                          {error}
                        </Text>
                      )}
                      {result.error ? (
                        <Problem message={result.error} retry={reset} />
                      ) : !result.data ? (
                        <Bar width={160} />
                      ) : (
                        <>
                          <TextInput
                            style={[ui.field, { backgroundColor: 'white' }]}
                            accessibilityLabel="Search hiring queue"
                            placeholder="Name, role, site or company"
                            value={search}
                            onChangeText={filter}
                          />
                          {!visible.length && (
                            <Text style={ui.body}>
                              {rows.length ? 'No matches.' : 'No hiring decisions in this workspace.'}
                            </Text>
                          )}
                          {visible.slice(0, limit).map((r) => {
                            const on = selected.some((s) => s.id === r.id)
                            return (
                              <Tap
                                key={r.id}
                                label={'Select ' + r.name}
                                selected={on}
                                onPress={() => {
                                  if (!on && selected.length >= 25) return
                                  pick(on ? selected.filter((s) => s.id !== r.id) : [...selected, r])
                                  fail('')
                                }}
                              >
                                <View style={[ui.card, ui.row, { backgroundColor: on ? soft : 'white' }]}>
                                  <View style={{ flex: 1, gap: 5 }}>
                                    <Text style={ui.body}>{r.name}</Text>
                                    <Text style={ui.label}>
                                      {r.designation} · {r.site}
                                    </Text>
                                    <Text style={[ui.label, { color: deep }]}>
                                      {r.stageLabel} · Revision {r.revision}
                                    </Text>
                                  </View>
                                  <View style={[ui.round, { backgroundColor: on ? accent : paper }]}>
                                    {on ? <Check size={19} color={ink} /> : <Text style={ui.body}>+</Text>}
                                  </View>
                                </View>
                              </Tap>
                            )
                          })}
                          {visible.length > limit && <Button label="More requests" run={() => more(limit + 20)} />}
                        </>
                      )}
                    </>
                  ) : current ? (
                    <View style={ui.card}>
                      <Text style={ui.label}>
                        Review {index + 1} of {selected.length}
                      </Text>
                      {current.loi && <Button label="Preview LOI" color={soft} run={() => inspect(true)} />}
                      <HiringTerms item={current} tint={tint} />
                      <Button
                        label="Remove from batch"
                        run={() => {
                          pick(selected.filter((s) => s.id !== current.id))
                          move(-1)
                        }}
                      />
                    </View>
                  ) : (
                    <View style={ui.card}>
                      <Text style={ui.title}>Confirm {selected.length} decisions</Text>
                      <Text style={ui.body}>
                        This signs every listed step, including combined duties. HR issues letters separately.
                      </Text>
                      {selected.map((r, i) => (
                        <Tap key={r.id} label={'Revisit ' + r.name} onPress={() => move(i)}>
                          <View style={[ui.rule, { gap: 4 }]}>
                            <Text style={ui.body}>
                              {r.name} · {r.pay.currency} {r.pay.annual.toLocaleString('en-IN')}
                            </Text>
                            <Text style={ui.label}>
                              {r.stageLabel} · Revision {r.revision}
                            </Text>
                          </View>
                        </Tap>
                      ))}
                    </View>
                  )}
                </View>
              </Rise>
            </ScrollView>
            <View
              pointerEvents={busy ? 'none' : 'auto'}
              style={{ paddingHorizontal: 16, gap: 6, maxWidth: 600, width: '100%', alignSelf: 'center' }}
            >
              {index < 0 && hidden > 0 && <Text style={ui.label}>{hidden} selected outside this filter</Text>}
              {index < 0 ? (
                <View style={ui.row}>
                  <Button label="Refresh" run={reset} />
                  {!!selected.length && (
                    <Button
                      label={'Review selected (' + selected.length + ')'}
                      color={accent}
                      run={() => move(0)}
                    />
                  )}
                </View>
              ) : (
                <>
                  <Button
                    color={accent}
                    label={
                      busy
                        ? 'Confirming…'
                        : current
                          ? index + 1 === selected.length
                            ? 'Review decisions'
                            : 'Next offer'
                          : 'Confirm bulk approval'
                    }
                    run={() => (current ? move(index + 1) : void approve())}
                  />
                  <Button label={index ? 'Previous offer' : 'Edit selection'} run={() => move(index - 1)} />
                </>
              )}
            </View>
            {preview && current?.loi && (
              <FileReview
                title="Letter of intent"
                load={() => client.candidates.recruitment.loiPreview({ requestId: current.requestId })}
                close={() => inspect(false)}
              />
            )}
          </View>
        </Modal>
      )}
    </>
  )
}
