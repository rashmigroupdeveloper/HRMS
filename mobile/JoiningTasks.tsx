import { Confirm, Banner, Field, Picker, type PickItem } from './HrControls'
import { feedback, Rise, Done, Tap, Unfold } from './Motion'
import { useState, useEffect, useRef, useLayoutEffect, type RefObject } from 'react'
import { Text, TextInput, View } from 'react-native'
import { Check, ChevronRight, Clock3 } from 'lucide-react-native'
import { Bar, dateText, useRead } from './Live'
import { Action, Problem, verify, type Access } from './RoleAccess'
import { chosen, Segments, ui } from './Workspace'
import { Leaves, type Spread } from './layout'
import { tints, type Tint, ink, muted } from './theme'

type Scope = 'ALL' | 'MINE'
type Task = Awaited<ReturnType<Access['client']['joiningTasks']['list']>>['items'][number]
type TaskRow = Pick<
  Task,
  | 'id'
  | 'name'
  | 'team'
  | 'assignedTo'
  | 'roleId'
  | 'note'
  | 'dueDate'
  | 'overdue'
  | 'doneAt'
  | 'notNeededAt'
  | 'workEmail'
  | 'kind'
  | 'assetCategories'
  | 'description'
> & {
  employee: Pick<Task['employee'], 'employeeCode' | 'name'>
  asset: Pick<NonNullable<Task['asset']>, 'assetTag' | 'returnedAt' | 'writtenOffAt'> | null
}

function actionName(task: TaskRow, closed: boolean) {
  return closed
    ? 'Reopen'
    : task.kind === 'ASSET'
      ? 'Choose unit'
      : task.kind === 'WORK_EMAIL'
        ? 'Review email'
        : 'Mark done'
}

export const sampleTasks: TaskRow[] = ['Issue access card', 'Prepare laptop', 'Set up work email'].map(
  (name, i) => ({
    id: i + 1,
    name,
    team: ['Administration', 'IT', 'IT'][i],
    employee: { name: 'Riya Bose', employeeCode: 'DEMO8' },
    assignedTo: { name: 'Anita Saha', employeeCode: 'DEMO1' },
    roleId: null,
    note: '',
    dueDate: new Date(Date.UTC(2026, 11, 15 + i)),
    overdue: false,
    kind: i === 1 ? ('ASSET' as const) : i === 2 ? ('WORK_EMAIL' as const) : ('GENERAL' as const),
    assetCategories: null,
    asset: null,
    description: null,
    workEmail: null,
    notNeededAt: null,
    doneAt: null,
  }),
)
export function JoiningTasks({
  spread,
  wide,
  access,
  tint,
  scope,
  guard,
  demo,
  setDemo,
}: {
  spread: Spread
  wide: boolean
  access?: Access
  tint: Tint
  scope: Scope
  guard: RefObject<null | (() => void)>
  demo: TaskRow[]
  setDemo: React.Dispatch<React.SetStateAction<TaskRow[]>>
}) {
  const [status, setStatus] = useState(0)
  const [query, setQuery] = useState('')
  const [search, apply] = useState('')
  const [limit, show] = useState(20)
  const [revision, bump] = useState(0)
  const [selected, choose] = useState<number>()
  const [viewing, look] = useState<number>()
  const [reassign, assign] = useState(false),
    [person, pick] = useState<PickItem>(),
    [note, writeNote] = useState('')
  const [closing, setClosing] = useState(false)
  const [email, setEmail] = useState('')
  const [asset, setAsset] = useState<PickItem>()
  const [unitQuery, findUnit] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setTerm(unitQuery.trim()), 300)
    return () => clearTimeout(timer)
  }, [unitQuery])
  const [busy, wait] = useState(false)
  const sending = useRef(false)
  const [error, fail] = useState('')
  const [notice, announce] = useState('')
  const [, soft, , , deep] = tints[tint]
  const reset = () => {
    choose(undefined)
    assign(false)
    pick(undefined)
    setAsset(undefined)
    findUnit('')
    setTerm('')
    setClosing(false)
    setEmail('')
    writeNote('')
    fail('')
  }
  const [pending, defer] = useState<() => void>()
  const switchTask = (next: () => void) => {
    if (sending.current) return
    const dirty =
      selected &&
      (asset ||
        person ||
        (closing
          ? note
          : !status && !reassign && (note !== (current?.note ?? '') || email !== (current?.workEmail ?? ''))))
    const proceed = () => {
      reset()
      next()
    }
    if (dirty) defer(() => proceed)
    else proceed()
  }
  const refresh = () => bump((v) => v + 1)
  useLayoutEffect(() => {
    guard.current = busy ? () => {} : selected ? () => switchTask(() => {}) : null
    return () => {
      guard.current = null
    }
  })
  const { data: fresh, error: problem } = useRead(JSON.stringify([scope, status, revision, search]), async () => {
    if (!access)
      return {
        write: true,
        canIssue: true,
        items: demo.filter(
          (t) =>
            !!(t.doneAt || t.notNeededAt) === !!status &&
            (t.employee.name + ' ' + t.employee.employeeCode).toLowerCase().includes(search.toLowerCase()),
        ),
      }
    const me = await verify(access)
    const write = (scope === 'ALL' ? me.access.ONBOARDING : me.access.JOINING_TASKS) === 'WRITE'
    const result = await access.client.joiningTasks.list({
      scope,
      status: status ? 'DONE' : 'OPEN',
      search: search || undefined,
    })
    const items: TaskRow[] = result.items
    return { write, canIssue: me.access.ASSETS === 'WRITE', items }
  })
  // Keep the list on screen while the same view reloads, so a finished card can fold away instead of flashing.
  const view = JSON.stringify([scope, status, search])
  const kept = useRef<{ view: string; data: NonNullable<typeof fresh> }>(null)
  if (fresh) kept.current = { view, data: fresh }
  const data = fresh ?? (kept.current?.view === view ? kept.current.data : undefined)
  const [gone, fold] = useState('')
  const teams = useRead(access && scope === 'ALL' && reassign ? 'teams' + revision : null, () =>
    access!.client.joiningTasks.assignees({}),
  )
  const current = data?.items.find((t) => t.id === selected)
  const taskRole = current?.roleId
  const codes = current?.assetCategories?.map((c) => c.code) ?? []
  const issuing = current?.kind === 'ASSET' && !status && !closing && !reassign
  const recording = current?.kind === 'WORK_EMAIL' && !status && !closing && !reassign
  const units = useRead(
    access && issuing && data?.canIssue && codes.length ? JSON.stringify([selected, codes, term, revision]) : null,
    () => access!.client.assets.list({ view: 'STOCK', categoryCodes: codes, search: term || undefined, page: 1 }),
  )
  const choices = access
    ? units.data?.items.map((u) => ({
        id: u.id,
        name: [u.assetTag, u.category.name, u.brand, u.model, u.serialNumber, u.plant.name]
          .filter(Boolean)
          .join(' · '),
      }))
    : [
        { id: 1, name: 'DEMO-LT-01 · Laptop' },
        { id: 2, name: 'DEMO-LT-02 · Laptop' },
      ]
  const unit = choices?.find((u) => u.id === asset?.id && u.name === asset.name)
  const held = current?.asset && !current.asset.returnedAt && !current.asset.writtenOffAt
  const address = current?.workEmail || email.trim()
  const pool = access
    ? teams.data
        ?.filter((t) => taskRole == null || t.id === taskRole)
        .flatMap((t) => t.people.filter((p) => current?.kind !== 'ASSET' || p.issuesAssets))
    : [
        { name: 'Anita Saha', employeeCode: 'DEMO1' },
        { name: 'Ira Shah', employeeCode: 'DEMO2' },
      ]
  const people =
    pool &&
    Array.from(new Map(pool.map((p) => [p.employeeCode, p])).values()).map((p, i) => ({
      ...p,
      id: i + 1,
      label: p.name + ' · ' + p.employeeCode,
    }))
  const owner = people?.find((p) => p.id === person?.id && p.label === person.name)
  const validEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)
  const ready =
    current &&
    (reassign
      ? !!owner
      : status
        ? !held
        : closing
          ? note.trim().length >= 3
          : issuing
            ? !!unit && data?.canIssue && term === unitQuery.trim()
            : recording
              ? !!current.workEmail || validEmail
              : true)
  const complete = async (id: number) => {
    if (sending.current || !ready || !data?.write || selected !== id) return
    sending.current = true
    wait(true)
    fail('')
    try {
      if (access) {
        const me = await verify(access)
        if ((scope === 'ALL' ? me.access.ONBOARDING : me.access.JOINING_TASKS) !== 'WRITE')
          throw Error('Task access changed. Reopen your workspace.')
        const api = access.client.joiningTasks
        if (reassign && owner && scope === 'ALL') await api.assign({ id, assigneeCode: owner.employeeCode })
        else if (status) await api.reopen({ id })
        else if (closing) await api.markNotNeeded({ id, reason: note.trim() })
        else
          await api.complete({
            id,
            note: note.trim() || null,
            ...(issuing && unit ? { assetId: unit.id } : {}),
            ...(recording ? { workEmail: address } : {}),
          })
      } else {
        setDemo((old) =>
          old.map((t) => {
            if (t.id !== id) return t
            if (reassign && owner) return { ...t, assignedTo: owner }
            if (status) return { ...t, doneAt: null, notNeededAt: null, note: t.notNeededAt ? null : t.note }
            if (closing) return { ...t, notNeededAt: new Date(), note: note.trim() }
            return {
              ...t,
              doneAt: new Date(),
              note: note.trim(),
              workEmail: recording ? address : null,
              asset: issuing && unit ? { assetTag: unit.name, returnedAt: null, writtenOffAt: null } : null,
            }
          }),
        )
      }
      // On a wide screen the next task opens beside the list while the finished one folds away.
      const at = data.items.findIndex((t) => t.id === id)
      if (!reassign) look((data.items[at + 1] ?? data.items[at - 1])?.id)
      reset()
      announce(
        (access ? '' : 'Sample · ') +
          (reassign
            ? 'Task reassigned'
            : status
              ? 'Task reopened'
              : closing
                ? 'Closed as not needed'
                : 'Task completed'),
      )
      feedback(true)
      if (reassign) refresh()
      else fold(view + id)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Check the latest task status and try again.')
    } finally {
      sending.current = false
      wait(false)
    }
  }
  const context = (
    <>
            <Banner
              kind="checks"
              tint={tint}
              label={scope === 'ALL' ? 'All joining tasks' : 'My joining tasks'}
              title={data ? data.items.length + (status ? ' closed' : ' open') : 'Joining tasks'}
              caption={
                search
                  ? 'Results for ' + search
                  : status
                    ? 'Completed or marked not needed'
                    : 'Earliest due dates first'
              }
            />
            <View style={[ui.card, { padding: 12 }]}>
              <View style={[ui.row, { flexWrap: 'wrap' }]}>
                <TextInput
                  accessibilityLabel="Employee name or code"
                  value={query}
                  maxLength={100}
                  onChangeText={setQuery}
                  placeholder="Name or code"
                  placeholderTextColor={muted}
                  style={[ui.field, { flexGrow: 1, flexBasis: 175, minWidth: 0 }]}
                />
                <Action
                  label="Search"
                  run={() =>
                    switchTask(() => {
                      show(20)
                      announce('')
                      apply(query.trim())
                      refresh()
                    })
                  }
                />
              </View>
            </View>
            <Segments
              index={status}
              select={(i) =>
                i !== status &&
                switchTask(() => {
                  show(20)
                  setStatus(i)
                  announce('')
                })
              }
              items={['Open', 'Closed']}
              tint={tint}
            />
            {!!notice && <Done text={notice} tint={tint} />}
    </>
  )
  const card = (task: TaskRow) => (
                <View style={[ui.card, { gap: 8 }]}>
                  <View style={ui.inline}>
                    {status ? <Check color={deep} size={18} /> : <Clock3 size={18} color={ink} />}
                    <Text accessibilityRole="header" style={[ui.title, { flex: 1 }]}>
                      {task.name}
                    </Text>
                  </View>
                  <Text style={ui.body}>
                    {task.employee.name} · {task.employee.employeeCode}
                  </Text>
                  <Text style={ui.label}>
                    {task.team} · {task.assignedTo ? 'Assigned to ' + task.assignedTo.name : 'Unassigned'}
                  </Text>
                  <Text style={[ui.label, { color: task.overdue ? '#9B3C23' : deep }]}>
                    {task.notNeededAt
                      ? 'Not needed · ' + dateText(task.notNeededAt)
                      : task.doneAt
                        ? 'Completed · ' + dateText(task.doneAt)
                        : (task.overdue ? 'Overdue · ' : 'Due ') + dateText(task.dueDate)}
                  </Text>
                  {!!task.description && <Text style={ui.label}>{task.description}</Text>}
                  {!!task.asset && <Text style={ui.body}>Issued · {task.asset.assetTag}</Text>}
                  {!!task.workEmail && <Text style={ui.body}>Work email · {task.workEmail}</Text>}
                  {!!task.note && (
                    <Text style={ui.body}>
                      {task.notNeededAt ? 'Reason · ' : 'Note · '}
                      {task.note}
                    </Text>
                  )}
                  {data?.write && (
                      <>
                      <Unfold open={selected === task.id} gap={8}>
                        <View style={{ gap: 9 }}>
                          {reassign ? (
                            <>
                              {teams.error ? (
                                <Text style={ui.body}>{teams.error}</Text>
                              ) : people?.length === 0 ? (
                                <Text style={ui.body}>No available team members.</Text>
                              ) : (
                                <Picker
                                  label="Task owner"
                                  items={people?.map((p) => ({ id: p.id, name: p.label }))}
                                  id={person?.id}
                                  choose={pick}
                                  tint={tint}
                                />
                              )}
                            </>
                          ) : status ? (
                            <Text style={ui.body}>
                              {held
                                ? 'Receive the unit back in Assets before reopening this task.'
                                : task.notNeededAt
                                  ? 'Reopening clears the reason this task was not needed.'
                                  : task.workEmail
                                    ? 'Reopening keeps the employee’s existing work email.'
                                    : 'Reopen this task and keep its note?'}
                            </Text>
                          ) : closing ? (
                            <Field
                              label="Why is this task not needed? (at least 3 characters)"
                              value={note}
                              change={writeNote}
                              long
                            />
                          ) : (
                            <>
                              {issuing &&
                                (!data?.canIssue ? (
                                  <Text style={ui.body}>
                                    Issuing equipment requires Assets Edit for this team and employee.
                                  </Text>
                                ) : access && !codes.length ? (
                                  <Text style={ui.body}>No asset category is configured for this task.</Text>
                                ) : units.error ? (
                                  <Text accessibilityRole="alert" style={ui.body}>
                                    {units.error}
                                  </Text>
                                ) : (
                                  <>
                                    <Picker
                                      label="Unit handed over"
                                      tint={tint}
                                      items={unitQuery.trim() === term ? choices : undefined}
                                      id={unit?.id}
                                      choose={setAsset}
                                      query={unitQuery}
                                      search={
                                        access
                                          ? (value) => {
                                              findUnit(value)
                                              setAsset(undefined)
                                            }
                                          : undefined
                                      }
                                    />
                                    <Text style={ui.label}>
                                      {unit
                                        ? 'Confirming issues this unit to ' + task.employee.name + '.'
                                        : 'Choose an available unit from stock.'}
                                    </Text>
                                  </>
                                ))}
                              {recording &&
                                (task.workEmail ? (
                                  <Text style={ui.body}>
                                    Confirm the existing work email above. It will not be replaced.
                                  </Text>
                                ) : (
                                  <Field
                                    label="Work email"
                                    value={email}
                                    change={setEmail}
                                    hint="name@company.com"
                                  />
                                ))}
                              {recording && !task.workEmail && !validEmail && (
                                <Text style={ui.label}>
                                  Enter the address created for {task.employee.name}, including the domain.
                                </Text>
                              )}
                              <Field label="Completion note (optional)" value={note} change={writeNote} />
                            </>
                          )}
                          {!!error && (
                            <Text accessibilityRole="alert" style={ui.body}>
                              {error}
                            </Text>
                          )}
                          {ready && (
                            <Action
                              label={
                                busy
                                  ? 'Saving…'
                                  : reassign
                                    ? 'Confirm reassignment'
                                    : status
                                      ? 'Confirm reopening'
                                      : closing
                                        ? 'Confirm not needed'
                                        : issuing
                                          ? 'Issue unit and complete'
                                          : recording
                                            ? 'Confirm work email'
                                            : 'Confirm completion'
                              }
                              run={() => complete(task.id)}
                            />
                          )}
                          <Action label="Cancel" color={soft} run={() => switchTask(() => {})} />
                        </View>
                      </Unfold>
                      {selected !== task.id && (
                      <View style={[ui.inline, { flexWrap: 'wrap' }]}>
                        <Action
                          label={actionName(task, !!status)}
                          description={
                            actionName(task, !!status) + ' · ' + task.name + ' for ' + task.employee.name
                          }
                          color={tints[tint][0]}
                          run={() =>
                            switchTask(() => {
                              choose(task.id)
                              writeNote(task.note ?? '')
                              setEmail(task.workEmail ?? '')
                              announce('')
                            })
                          }
                        />
                        {!status && (
                          <Action
                            label="Not needed"
                            color={soft}
                            description={'Not needed · ' + task.name + ' for ' + task.employee.name}
                            run={() =>
                              switchTask(() => {
                                choose(task.id)
                                setClosing(true)
                                announce('')
                              })
                            }
                          />
                        )}
                        {!status && scope === 'ALL' && (
                          <Action
                            color={soft}
                            label="Reassign"
                            description={'Reassign ' + task.name + ' for ' + task.employee.name}
                            run={() =>
                              switchTask(() => {
                                choose(task.id)
                                assign(true)
                                announce('')
                              })
                            }
                          />
                        )}
                      </View>
                      )}
                      </>
                    )}
                </View>
  )
  const waiting = [1, 2, 3].map((n) => (
    <View key={n} style={[ui.rule, { gap: 7 }]}>
      <Bar width={145} />
      <Bar width={195} />
      <Bar />
    </View>
  ))
  const further = !!data && data.items.length > limit && <Action label="Show more" run={() => show(limit + 20)} />
  const discard = pending && (
        <Confirm
          title="Discard task changes?"
          detail="Your edits to this task have not been saved."
          no={() => defer(undefined)}
          yes={() => {
            defer(undefined)
            pending()
          }}
        />
  )
  if (wide) {
    // The list stays in reach on the left; the earliest task is open until another is chosen.
    const rest = data?.items.filter((t) => gone !== view + t.id)
    const shown = data?.items.find((t) => t.id === (selected ?? viewing) && gone !== view + t.id) ?? rest?.[0]
    const others = shown ? rest!.filter((t) => t.id !== shown.id && t.employee.employeeCode === shown.employee.employeeCode) : []
    const open = (id: number) =>
      id !== shown?.id &&
      switchTask(() => {
        look(id)
        announce('')
        spread.main?.current?.scrollTo({ y: 0, animated: false })
      })
    const line = (task: TaskRow, title: string, detail: string) => {
      const on = task.id === shown?.id
      return (
        <Tap label={task.name + ' for ' + task.employee.name} selected={on} onPress={() => open(task.id)}>
          <View style={[ui.rule, ui.inline, on && chosen(soft)]}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={ui.body}>{title}</Text>
              <Text style={ui.label}>{detail}</Text>
              <Text style={[ui.label, { color: task.overdue && !status ? '#9B3C23' : deep }]}>
                {task.notNeededAt
                  ? 'Not needed · ' + dateText(task.notNeededAt)
                  : task.doneAt
                    ? 'Completed · ' + dateText(task.doneAt)
                    : (task.overdue ? 'Overdue · ' : 'Due ') + dateText(task.dueDate)}
              </Text>
            </View>
            <ChevronRight size={18} color={muted} />
          </View>
        </Tap>
      )
    }
    return (
      <View style={{ flex: 1 }} pointerEvents={busy ? 'none' : 'auto'}>
        <Leaves
          spread={spread}
          turn={view}
          left={
            <>
              {context}
              {!problem && (
                <View style={ui.card}>
                  {!data
                    ? waiting
                    : data.items.slice(0, limit).map((task) => (
                        <Unfold key={view + task.id} open={gone !== view + task.id} closed={refresh}>
                          {line(task, task.name, task.employee.name + ' · ' + task.team)}
                        </Unfold>
                      ))}
                  {!!data && !data.items.length && <Text style={ui.body}>No matching tasks.</Text>}
                  {further}
                </View>
              )}
            </>
          }
        >
          {problem ? (
            <Problem message={problem} retry={refresh} />
          ) : !data ? (
            <View style={ui.card}>{waiting}</View>
          ) : (
            !!shown && (
              <Rise key={shown.id}>
                <View style={{ gap: 14 }}>
                  {card(shown)}
                  {others.length > 0 && (
                    <View style={ui.card}>
                      <Text accessibilityRole="header" style={ui.title}>
                        Also for {shown.employee.name}
                      </Text>
                      {others.map((task) => (
                        <View key={task.id}>
                          {line(task, task.name, task.team + (task.assignedTo ? ' · ' + task.assignedTo.name : ' · Unassigned'))}
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </Rise>
            )
          )}
        </Leaves>
        {discard}
      </View>
    )
  }
  return (
    <View style={{ flex: 1 }} pointerEvents={busy ? 'none' : 'auto'}>
      <Leaves spread={spread}>
        {context}
        {problem ? (
          <Problem message={problem} retry={refresh} />
        ) : (
          <View style={{ gap: 12 }}>
            {!data ? (
              waiting
            ) : !data.items.length ? (
              <Text style={ui.body}>No matching tasks.</Text>
            ) : (
              data.items.slice(0, limit).map((task, i) => (
                <Unfold key={view + task.id} open={gone !== view + task.id} closed={refresh}>
                  <Rise delay={Math.min(i, 6) * 50}>{card(task)}</Rise>
                </Unfold>
              ))
            )}
            {further}
          </View>
        )}
      </Leaves>
      {discard}
    </View>
  )
}
