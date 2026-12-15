import { useRef, useState } from 'react'
import { Modal, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowUpRight, Check, RefreshCw, X } from 'lucide-react-native'
import { approvalClient, rpc } from './hrms'
import { dateText, useRead, words, type LiveData } from './Live'
import { feedback, PageSwap, Tap } from './Motion'
import { ink, paper, tints, type Tint } from './theme'
import { Panorama, Segments, ui } from './Workspace'

type Request = Awaited<ReturnType<typeof rpc.approvals.get>>
type Choice = 'Approve' | 'Reject' | 'Send back'
type Context = { live?: LiveData; tint: Tint }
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
      return { comparison: result.comparison, counts: result.counts, items: result.items, page, total: result.total }
    }
  }
}

async function review(live: LiveData, id: number, page: number, role?: number) {
  const client = role ? approvalClient(role) : rpc
  await verify(client, live, role)
  const request = await client.approvals.get({ id })
  if (request.id !== id) throw new Error('Please reload this request.')
  const ready = !request.decideWith.length && !request.decideInSelfService
  const hiring =
    ready && request.feature === 'HIRING' && request.canDecide
      ? (await client.candidates.recruitment.inbox()).find((x) => x.requestId === id)
      : undefined
  if (ready && request.feature === 'HIRING' && request.canDecide && !hiring)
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
function Facts({ value }: { value: unknown }) {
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
          const label = Array.isArray(value) ? '#' + (Number(key) + 1) : words(key.replace(/([a-z])([A-Z])/g, '$1 $2'))
          if (v instanceof Date)
            return <Field key={key} label={label} text={key.endsWith('At') ? v.toLocaleString('en-GB') : dateText(v)} />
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
export function InboxPage({
  live,
  tint,
  active,
  done,
  finish,
}: Context & { active: boolean; done: boolean; finish: () => void }) {
  const [tab, select] = useState(0)
  const [id, open] = useState<number>()
  const [revision, reload] = useState(0)
  const [receipt, report] = useState('')
  const [accent, soft, , , deep] = tints[tint]
  const { data, error } = useRead(live ? tab + '-' + revision : null, async () => {
    await verify(rpc, live!)
    return tab ? rpc.approvals.listMine() : rpc.approvals.listToDecide()
  })
  const rows = live ? data : tab ? [{ ...demo, id: 2, employee: { name: 'You' } }] : done ? [] : [demo]
  return (
    <>
      <View style={[ui.card, { backgroundColor: soft, overflow: 'hidden', gap: 6 }]}>
        <Panorama tint={tint} active={active && !id} />
        <Text style={[ui.label, { color: deep }]}>{tab ? 'Submitted by you' : 'Awaiting your review'}</Text>
        <Text style={ui.big}>{rows ? rows.length + (rows.length === 1 ? ' request' : ' requests') : '—'}</Text>
      </View>
      <Segments items={['For review', 'My requests']} index={tab} select={select} tint={tint} />
      {!!receipt && (
        <View style={[ui.inline, { paddingHorizontal: 8 }]}>
          <Check color={deep} size={17} />
          <Text style={ui.body}>{receipt}</Text>
        </View>
      )}
      <PageSwap page={tab}>
        <View style={ui.card}>
          <View style={ui.row}>
            <Text style={ui.title}>{tab ? 'Request history' : 'Review queue'}</Text>
            <Tap label="Refresh inbox" onPress={() => reload((n) => n + 1)}>
              <View style={[ui.round, { backgroundColor: paper }]}>
                <RefreshCw size={16} color={ink} />
              </View>
            </Tap>
          </View>
          {!rows?.length && (
            <Text style={ui.body}>
              {error ?? (!rows ? 'Loading requests…' : tab ? 'No requests yet.' : 'You’re all caught up.')}
            </Text>
          )}
          {rows?.map((r) => {
            const name =
              r.employee?.name ??
              ('candidate' in r ? (r.candidate?.name ?? r.company?.name ?? r.requestedBy?.name) : null)
            const step = r.step
            return (
              <Tap
                key={r.id}
                label={'Open ' + r.label + ' ' + (name ?? r.id)}
                onPress={() => {
                  report('')
                  open(r.id)
                }}
              >
                <View style={[ui.rule, { gap: 8, paddingBottom: 7 }]}>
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
                            backgroundColor: i + 1 < step.stepNo ? deep : i + 1 === step.stepNo ? accent : '#EDEAE3',
                          }}
                        />
                      ))}
                    </View>
                  )}
                </View>
              </Tap>
            )
          })}
        </View>
      </PageSwap>
      {!!id && (
        <Review
          id={id}
          live={live}
          tint={tint}
          close={() => open(undefined)}
          saved={(action) => {
            if (!live) finish()
            report(
              (live ? '' : 'Sample · ') +
                { Approve: 'Approval recorded', Reject: 'Request rejected', 'Send back': 'Sent back for changes' }[
                  action
                ],
            )
            open(undefined)
            reload((v) => v + 1)
          }}
        />
      )}
    </>
  )
}

function Review({
  id,
  live,
  tint,
  close,
  saved,
}: Context & { id: number; close: () => void; saved: (action: Choice) => void }) {
  const { top, bottom } = useSafeAreaInsets()
  const [accent, soft, , , deep] = tints[tint]
  const [page, turn] = useState(1)
  const [role, choose] = useState<{ id: number; name: string }>()
  const [revision, reload] = useState(0)
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const [choice, pick] = useState<Choice>()
  const [note, write] = useState('')
  const [failure, fail] = useState('')
  const submitting = useRef(false)
  const [busy, wait] = useState(false)
  const { data, error } = useRead(live ? [id, role?.id, revision, page].join(':') : null, () =>
    review(live!, id, page, role?.id),
  )
  const r = data?.request
  const allowed = live ? r?.canDecide && !!r.expectedStepId && !r.decideWith.length && !r.decideInSelfService : id === 1
  const reason = note.trim()
  const min = choice === 'Approve' ? 0 : choice === 'Send back' || data?.hiring ? 3 : 1
  const exit = () => {
    if (!submitting.current) close()
  }
  async function submit() {
    if (!allowed || !choice || submitting.current || reason.length < min || failure) return
    submitting.current = true
    wait(true)
    try {
      if (live) {
        if (!data || !r?.expectedStepId) throw new Error('Reload the request.')
        const { client, hiring } = data
        await verify(client, live, role?.id)
        const expectedStepId = r.expectedStepId
        if (hiring)
          await client.candidates.recruitment.decide({
            id: hiring.id,
            stage: hiring.stage,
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
  return (
    <Modal visible animationType="slide" onRequestClose={exit}>
      <View style={{ flex: 1, backgroundColor: paper, paddingTop: top + 10 }}>
        <View style={[ui.row, { marginHorizontal: 18, marginBottom: 12 }]}>
          <Text style={ui.title}>Request #{id}</Text>
          <Tap label="Close request" onPress={exit}>
            <View style={ui.round}>
              <X color={ink} size={19} />
            </View>
          </Tap>
        </View>
        <ScrollView
          ref={scroll}
          onContentSizeChange={() => {
            if (choice) scroll.current?.scrollToEnd({ animated: true })
          }}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, gap: 13, paddingBottom: bottom + 32 }}
        >
          {!live || r ? (
            <>
              <View style={[ui.card, { backgroundColor: ink }]}>
                <Text style={[ui.label, { color: accent }]}>
                  {r ? words(r.status) : 'Sample · Pending'} · {dateText(r ? r.raisedAt : demo.raisedAt)}
                </Text>
                <Text style={[ui.title, { color: 'white' }]}>{r ? r.label : demo.label}</Text>
                <Text style={[ui.body, { color: 'white' }]}>{r ? r.summary : demo.summary}</Text>
              </View>
              {r && (
                <View style={ui.card}>
                  <Facts
                    value={{
                      employee: r.employee,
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
              {(!live || !!data?.facts) && (
                <View style={ui.card}>
                  <Text style={ui.title}>Request details</Text>
                  <Facts
                    value={
                      live
                        ? data?.facts
                        : {
                            employee: id === 1 ? 'Maya Roy' : 'You',
                            date: '18 Dec 2026',
                            reason: 'Family event',
                            balance: '3 days',
                          }
                    }
                  />
                </View>
              )}
              {!!data && data.pages > 1 && (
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
                    Page {page} of {data.pages}
                  </Text>
                  {page < data.pages && (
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
              {allowed && !failure && (
                <View style={ui.card}>
                  {!choice ? (
                    <>
                      <Text style={ui.title}>Your decision</Text>
                      <Button label="Approve" run={() => pick('Approve')} color={accent} />
                      {(!live || r?.canSendBack || data?.hiring) && (
                        <Button label="Send back" run={() => pick('Send back')} color={soft} />
                      )}
                      <Button label="Reject" run={() => pick('Reject')} />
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
              )}
            </>
          ) : (
            !error && <Text style={ui.body}>Loading request…</Text>
          )}
          {!!(failure || error) && (
            <View style={ui.card}>
              <Text style={ui.body}>{failure || error}</Text>
              <Button
                label="Reload request"
                run={() => {
                  pick(undefined)
                  write('')
                  fail('')
                  reload((v) => v + 1)
                }}
              />
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  )
}
