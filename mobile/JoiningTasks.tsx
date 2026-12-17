import { Field, Picker, type PickItem } from './HrControls'
import { Rise } from './Motion'
import { useState, useRef, useLayoutEffect, type RefObject } from 'react'
import { Text, TextInput, View } from 'react-native'
import { Check, Clock3 } from 'lucide-react-native'
import { Bar, dateText, useRead } from './Live'
import { Action, Problem, verify, type Access } from './RoleAccess'
import { feedback } from './Motion'
import { Segments, ui } from './Workspace'
import { tints, type Tint, ink, muted } from './theme'

type Scope = 'ALL' | 'MINE'
const sampleTasks = ['Issue access card', 'Prepare laptop', 'Set up work email'].map((name, i) => ({
  id: i + 1,
  name,
  team: ['Administration', 'IT', 'IT'][i],
  employee: { name: 'Riya Bose', employeeCode: 'DEMO8' },
  assignedTo: { name: 'Anita Saha', employeeCode: 'DEMO1' },
  roleId: null,
  note: '',
  dueDate: new Date(Date.UTC(2026, 11, 15 + i)),
  overdue: false,
  doneAt: null,
}))
export function JoiningTasks({
  access,
  tint,
  scope,
  guard,
  completed,
  mark,
  undo,
}: {
  access?: Access
  tint: Tint
  scope: Scope
  guard: RefObject<null | (() => void)>
  completed: number[]
  mark: (id: number) => void
  undo: (id: number) => void
}) {
  const [status, setStatus] = useState(0)
  const [query, setQuery] = useState('')
  const [search, apply] = useState('')
  const [limit, show] = useState(20)
  const [revision, bump] = useState(0)
  const [selected, choose] = useState<number>()
  const [reassign, assign] = useState(false),
    [person, pick] = useState<PickItem>(),
    [note, writeNote] = useState('')
  const [demo, setDemo] = useState(sampleTasks)
  const [busy, wait] = useState(false)
  const sending = useRef(false)
  const [error, fail] = useState('')
  const [notice, announce] = useState('')
  const [, soft, , , deep] = tints[tint]
  const reset = () => {
    choose(undefined)
    assign(false)
    pick(undefined)
    writeNote('')
    fail('')
    show(20)
  }
  const refresh = () => bump((v) => v + 1)
  useLayoutEffect(() => {
    guard.current = busy ? () => {} : null
    return () => {
      guard.current = null
    }
  }, [busy, guard])
  const { data, error: problem } = useRead(JSON.stringify([scope, status, revision, search]), async () => {
    if (!access)
      return {
        write: true,
        items: demo.filter(
          (t) =>
            completed.includes(t.id) === !!status &&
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
    return { write, items: result.items }
  })
  const teams = useRead(access && scope === 'ALL' && reassign ? 'teams' + revision : null, () =>
    access!.client.joiningTasks.assignees({}),
  )
  const taskRole = data?.items.find((t) => t.id === selected)?.roleId
  const pool = access
    ? teams.data?.filter((t) => taskRole == null || t.id === taskRole).flatMap((t) => t.people)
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
  const complete = async (id: number) => {
    if (sending.current || !data?.write || (reassign && !owner) || selected !== id) return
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
        else await api.complete({ id, note: note.trim() || undefined })
      } else if (reassign && owner)
        setDemo((old) => old.map((t) => (t.id === id ? { ...t, assignedTo: owner } : t)))
      else if (status) undo(id)
      else {
        mark(id)
        setDemo((old) => old.map((t) => (t.id === id ? { ...t, note: note.trim() } : t)))
      }
      reset()
      announce(
        (access ? '' : 'Sample · ') + (reassign ? 'Task reassigned' : status ? 'Task reopened' : 'Task completed'),
      )
      feedback(true)
      refresh()
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Check the latest task status and try again.')
    } finally {
      sending.current = false
      wait(false)
    }
  }
  return (
    <View style={{ gap: 13 }} pointerEvents={busy ? 'none' : 'auto'}>
      <View style={[ui.card, { backgroundColor: soft }]}>
        <Text style={ui.title}>{scope === 'ALL' ? 'All joining tasks' : 'My joining tasks'}</Text>
        <View style={ui.row}>
          <TextInput
            accessibilityLabel="Task employee"
            value={query}
            maxLength={100}
            onChangeText={setQuery}
            placeholder="Employee name or code"
            placeholderTextColor={muted}
            style={[ui.field, { flex: 1, backgroundColor: 'white' }]}
          />
          <Action
            label="Search"
            run={() => {
              reset()
              apply(query.trim())
              refresh()
            }}
          />
        </View>
      </View>
      <Segments
        index={status}
        select={(i) => {
          reset()
          setStatus(i)
          announce('')
        }}
        items={['Open', 'Done']}
        tint={tint}
      />
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={ui.body}>
          {notice}
        </Text>
      )}
      {problem ? (
        <Problem message={problem} retry={refresh} />
      ) : (
        <View style={ui.card}>
          <Text style={ui.title}>{status ? 'Recently completed' : 'Due first'}</Text>
          {!data ? (
            [1, 2, 3].map((n) => (
              <View key={n} style={[ui.rule, { gap: 7 }]}>
                <Bar width={145} />
                <Bar width={195} />
                <Bar />
              </View>
            ))
          ) : !data.items.length ? (
            <Text style={ui.body}>No matching tasks.</Text>
          ) : (
            data.items.slice(0, limit).map((task) => (
              <View key={task.id} style={[ui.rule, { gap: 6 }]}>
                <View style={ui.inline}>
                  {status ? <Check color={deep} size={18} /> : <Clock3 size={18} color={ink} />}
                  <Text style={[ui.body, { flex: 1 }]}>{task.name}</Text>
                </View>
                <Text style={ui.body}>
                  {task.employee.name} · {task.employee.employeeCode}
                </Text>
                <Text style={ui.label}>
                  {task.team} · {task.assignedTo?.name ?? 'Unassigned'}
                </Text>
                <Text style={[ui.label, { color: task.overdue ? '#9B3C23' : deep }]}>
                  {status && !access
                    ? 'Completed in sample'
                    : task.doneAt
                      ? 'Completed ' + dateText(task.doneAt)
                      : (task.overdue ? 'Overdue · ' : 'Due ') + dateText(task.dueDate)}
                </Text>
                {!!task.note && <Text style={ui.body}>{task.note}</Text>}
                {data.write &&
                  (selected === task.id ? (
                    <Rise>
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
                          <Text style={ui.body}>Reopen this task and keep the note?</Text>
                        ) : (
                          <Field label="Completion note (optional)" value={note} change={writeNote} />
                        )}
                        {!!error && (
                          <Text accessibilityRole="alert" style={ui.body}>
                            {error}
                          </Text>
                        )}
                        {(!reassign || owner) && (
                          <Action
                            label={
                              busy
                                ? 'Saving…'
                                : reassign
                                  ? 'Confirm reassignment'
                                  : status
                                    ? 'Confirm reopening'
                                    : 'Confirm completion'
                            }
                            run={() => complete(task.id)}
                          />
                        )}
                        <Action label="Cancel" color={soft} run={reset} />
                      </View>
                    </Rise>
                  ) : (
                    <View style={[ui.inline, { flexWrap: 'wrap' }]}>
                      <Action
                        label={status ? 'Reopen ' + task.name : 'Complete ' + task.name}
                        color={soft}
                        run={() => {
                          reset()
                          choose(task.id)
                          writeNote(task.note ?? '')
                          announce('')
                        }}
                      />
                      {!status && scope === 'ALL' && (
                        <Action
                          label="Reassign"
                          run={() => {
                            reset()
                            choose(task.id)
                            assign(true)
                            announce('')
                          }}
                        />
                      )}
                    </View>
                  ))}
              </View>
            ))
          )}
          {!!data && data.items.length > limit && <Action label="Show more" run={() => show(limit + 20)} />}
        </View>
      )}
    </View>
  )
}
