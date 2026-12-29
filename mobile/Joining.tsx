import { BackgroundOf } from './CandidateBackground'
import { DayField } from './Journey'
import { Picker, Progress, TaskLayout } from './HrControls'
import { IntakeDraftAction, useIntakeDraft } from './IntakeDraft'
import { useState, useRef, useLayoutEffect, type RefObject } from 'react'
import { Modal, Text, TextInput, View, ScrollView } from 'react-native'
import { Check, Clock3 } from 'lucide-react-native'
import { Bar, dateText, useRead, words, type LiveData } from './Live'
import { Action, Problem, editable, verify, type Access, type Entry } from './RoleAccess'
import { feedback, Rise, Tap, Pop, Roll, Tick } from './Motion'

import { Panorama, ui } from './Workspace'
import { useDialogSide } from './layout'
import { paper, ink, tints, type Tint } from './theme'

const iso = (d: Date) => d.toISOString().slice(0, 10)
function valid(date: string) {
  const value = new Date(date + 'T00:00:00Z')
  return Number.isFinite(value.getTime()) && iso(value) === date
}
function endOfTerm(start: string, months: number | null) {
  if (!months || !valid(start)) return ''
  const day = new Date(start + 'T00:00:00Z')
  const y = day.getUTCFullYear(),
    m = day.getUTCMonth() + months
  return iso(
    new Date(Date.UTC(y, m, Math.min(day.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()) - 1)),
  )
}
async function load(access: Access, id: number) {
  const me = await verify(access)
  const api = access.client
  const c = await api.candidates.get({ id })
  const edit = editable(me, c)
  const check = c.status === 'ACCEPTED' ? await api.candidates.joining.checklist({ candidateId: id }) : null
  const placement = { companyId: c.company.id, plantId: c.plant.id, departmentId: c.department?.id ?? null }
  const options =
    edit && c.status === 'ACCEPTED'
      ? await Promise.all([
          api.attendance.holidayLists.list({}),
          api.candidates.offerLetters.templates({ id, kind: 'APPOINTMENT_LETTER' }),
          api.joiningTasks.types.list(),
          api.joiningTasks.assignees({ placement }),
          api.candidates.recruitment.view({ id }),
        ])
      : null
  const lists = options?.[0].filter((l) => l.companyId === null || l.companyId === c.company.id) ?? []
  const tasks = (options?.[2] ?? [])
    .filter((t) => !t.joiningTypes.length || t.joiningTypes.includes(c.joiningType))
    .map((t) => {
      const people = options?.[3].find((team) => team.id === t.role.id)?.people
        .filter(person => t.kind !== 'ASSET' || person.issuesAssets) ?? []
      return {
        id: t.id,
        name: t.name,
        people,
        owner: people.find((p) => p.employeeCode === t.defaultAssignee?.employeeCode)?.employeeCode ?? '',
      }
    })
  const manager = c.approvedPosition?.manager.employeeCode
  const review = options?.[4].row
  return {
    c,
    edit,
    check,
    lists,
    holiday: lists.find((l) => l.defaultPlants.some((p) => p.id === placement.plantId))?.id ?? 0,
    templates: options?.[1].templates.filter((t) => t.ready) ?? [],
    template: options?.[1].suggestedId ?? 0,
    tasks,
    manager,
    managerCode: manager ?? (review?.status === 'APPROVED' ? review.manager?.code : undefined) ?? '',
  }
}
type Props = {
  live?: LiveData
  entry: Entry
  access?: Access
  tint: Tint
  guard: RefObject<null | (() => void)>
  close: () => void
  resolve?: (key: string) => void
  saved: () => void
}
export function Joining(props: Props) {
  const { entry, access } = props
  const [rev, bump] = useState(0)
  const { data, error } = useRead(access ? entry.id + '-' + rev : null, () => load(access!, entry.id))
  if (error) return <Problem message={error} retry={() => bump((v) => v + 1)} />
  if (access && !data)
    return (
      <>
        <View style={[ui.card, { backgroundColor: tints[props.tint][1] }]}>
          <Bar width={155} height={26} />
          <Bar width={192} />
          <Bar width={150} />
        </View>
        {entry.status === 'ACCEPTED' && (
          <View style={ui.card}>
            <Text style={ui.title}>Joining checklist</Text>
            {[1, 2, 3, 4, 5].map((i) => (
              <View key={i} style={[ui.inline, ui.rule]}>
                <Bar width={22} height={22} />
                <Bar width={165} />
              </View>
            ))}
          </View>
        )}
      </>
    )
  return <Form {...props} data={data} reload={() => bump((v) => v + 1)} />
}
function Form({
  live,
  entry,
  access,
  tint,
  guard,
  close,
  saved,
  resolve,
  data,
  reload,
}: Props & { data?: Awaited<ReturnType<typeof load>>; reload: () => void }) {
  const side = useDialogSide(16)
  const [accent, soft, , , deep] = tints[tint]
  const c = data?.c
  const name = c ? [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ') : entry.name
  const accepted = (c?.status ?? entry.status) === 'ACCEPTED'
  const proposed = iso(c?.proposedJoiningDate ?? entry.date)
  const today = data?.check?.localToday ?? (access ? '' : '2026-12-15')
  const [date, setDate] = useState(proposed > today ? today : proposed)
  const [sales, classify] = useState<'SALES' | 'NON_SALES'>()
  const [email, setEmail] = useState('')
  const [manager, setManager] = useState(data?.managerCode ?? '')
  const [holiday, setHoliday] = useState(data?.holiday ?? 0)
  const [letter, setLetter] = useState(data?.templates.find((t) => t.id === data.template)?.id ?? 0)
  const [owners, assign] = useState<Record<number, string>>({})
  const [none, mark] = useState(false)
  const [dialog, show] = useState<'discard' | 'review' | 'call'>()
  const [receipt, setReceipt] = useState('')
  const [failure, fail] = useState('')
  const [busy, wait] = useState(false)
  const pending = useRef(false)
  const [dirty, edit] = useState(false)
  const [expanded, expand] = useState(false)
  const [called, record] = useState(false)
  const tasks = data?.tasks ?? []
  const owner = (t: (typeof tasks)[number]) => {
    const code = owners[t.id] ?? t.owner
    return code === '-' || t.people.some(person => person.employeeCode === code) ? code : ''
  }
  const writable = data?.edit ?? !access
  const ready = data?.check?.ready ?? !access
  const draft = useIntakeDraft(writable && accepted && !receipt ? access : undefined, { kind: 'JOINING', candidateId: entry.id }, close, fail)
  const [customTraining, train] = useState<string>(),
    [customProbation, probate] = useState<string>()
  const trainee = c?.employmentType === 'TRAINEE' && !!c.trainingMonths
  const training = trainee ? (customTraining ?? endOfTerm(date, c.trainingMonths)) : ''
  const probation =
    customProbation ??
    endOfTerm(valid(training) ? iso(new Date(Date.parse(training) + 86400000)) : date, c?.probationMonths ?? null)
  const invalidSelection = (holiday && !data?.lists.some(l => l.id === holiday)) ||
    (letter && !data?.templates.some(t => t.id === letter))
  const issue = invalidSelection ? 'Choose an available holiday list and appointment letter, or explicitly select the alternatives.' :
    email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? 'Enter a valid work email or leave it blank.' :
    !valid(date) || date > today
      ? 'Enter a valid joining date on or before ' + today
      : trainee && (!valid(training) || training <= date)
        ? 'Training must end after joining. Use YYYY-MM-DD.'
        : probation && (!valid(probation) || probation <= (training || date))
          ? 'Probation must end after ' + (training ? 'training' : 'joining') + '. Use YYYY-MM-DD.'
          : !sales
            ? 'Choose Sales or Non-sales.'
            : !tasks.length && !none
              ? 'Confirm that there are no joining tasks.'
              : tasks.some((t) => !owner(t))
                ? 'Choose an owner or skip each task.'
                : ''
  useLayoutEffect(() => {
    guard.current = busy || draft.busy ? () => {} : dirty && !receipt ? () => show('discard') : null
    return () => {
      guard.current = null
    }
  }, [busy, draft.busy, dirty, receipt, guard])
  useLayoutEffect(() => {
    if (!live || !access || !c || (!dirty && !busy && !draft.busy) || receipt) return
    live.resumeJoining.current = async () => {
      const me = await verify(access)
      const fresh = await access.client.candidates.get({ id: entry.id })
      return editable(me, fresh) && fresh.updatedAt.getTime() === c.updatedAt.getTime()
    }
    return () => {
      live.resumeJoining.current = null
    }
  }, [live, access, c, entry.id, dirty, busy, draft.busy, receipt])
  async function submit() {
    if (pending.current || draft.busy || !dialog || dialog === 'discard' || !writable || !accepted) return
    pending.current = true
    wait(true)
    fail('')
    try {
      if (access && data) {
        const me = await verify(access)
        const fresh = await access.client.candidates.get({ id: entry.id })
        if (
          !editable(me, fresh) ||
          fresh.status !== 'ACCEPTED' ||
          fresh.updatedAt.getTime() !== data.c.updatedAt.getTime()
        )
          throw Error('This record changed. Return to the list and open it again.')
      }
      if (dialog === 'call') {
        if (access) await access.client.candidates.confirmJoining({ id: entry.id })
        record(true)
        if (access) {
          edit(false)
          reload()
        }
      } else if (!issue && sales && ready && !draft.pendingResume && !draft.loading && !draft.error) {
        if (access) {
          const result = await access.client.candidates.joining.complete({
            candidateId: entry.id,
            draftRevision: draft.revision,
            salesClassification: sales,
            dateOfJoining: new Date(date + 'T00:00:00Z'),
            workEmail: email.trim() || undefined,
            reportingManagerCode: manager.trim() || undefined,
            holidayListId: holiday || undefined,
            appointmentTemplateId: letter || null,
            trainingEndDate: training ? new Date(training) : undefined,
            probationEndDate: probation ? new Date(probation) : undefined,
            noJoiningTasks: tasks.length ? undefined : none,
            skipTaskTypeIds: tasks.filter((t) => owner(t) === '-').map((t) => t.id),
            taskAssignees: tasks
              .filter((t) => owner(t) !== '-')
              .map((t) => ({ taskTypeId: t.id, assigneeCode: owner(t) })),
          })
          const a = result.appointmentLetter
          setReceipt(
            result.employeeCode +
              ' · ' +
              result.joiningTasks +
              ' tasks. ' +
              (a.issued
                ? 'Letter ' +
                  a.letterNumber +
                  (a.emailedTo ? ' emailed to ' + a.emailedTo : ' issued without email.')
                : 'Appointment letter not issued. Check the employee profile.') +
              (result.attendancePending ? ' Attendance is pending recalculation.' : ''),
          )
        } else setReceipt('Sample employee created · No live HRMS changes')
        saved()
      }
      feedback(true)
      show(undefined)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Check the candidate record before retrying.')
    } finally {
      pending.current = false
      wait(false)
    }
  }
  const input = (label: string, value: string, set: (v: string) => void) => (
    <View style={{ gap: 5 }}>
      <Text style={ui.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={(v) => {
          edit(true)
          set(v)
        }}
        style={ui.field}
      />
    </View>
  )
  const pick = (label: string, on: boolean, run: () => void) => (
    <Tap
      key={label}
      label={label}
      selected={on}
      onPress={() => {
        edit(true)
        run()
      }}
    >
      <View style={[ui.button, { backgroundColor: on ? accent : paper }]}>
        {on && <Check size={16} color={ink} />}
        <Text style={[ui.body, { flexShrink: 1 }]}>{label}</Text>
      </View>
    </Tap>
  )
  const items =
    data?.check?.items ??
    (access ? [] : ['Offer accepted', 'Joining form signed', 'Placement confirmed']).map((label) => ({
      label,
      ok: true,
      detail: '',
      required: true,
    }))
  const required = items.filter((i) => i.required)
  const passed = required.filter((i) => i.ok).length
  const visible = expanded || items.length <= 4 ? items : items.filter((i) => !i.ok)
  const next = data?.check?.items.find((i) => i.required && !i.ok)
  const route =
    next &&
    ([
      'addresses',
      'personal',
      'emergency',
      'education',
      'family',
      'nominees',
      'gratuity',
      'identity',
      'bank',
      'statutory',
      'medicalInfo',
    ].includes(next.key)
      ? 'Joining form'
      : ['signed', 'medical'].includes(next.key)
        ? 'Documents & fitness'
        : null)
  if (receipt)
    return (
      <Rise>
        <View style={[ui.card, { backgroundColor: soft, overflow: 'hidden' }]}>
          <Panorama subject="join" tint={tint} active />
          <Tick tint={tint} size={48} />
          <Text style={[ui.title, { width: '53%' }]}>{name} joined</Text>
          <Text style={[ui.body, { marginTop: 22 }]}>{receipt}</Text>
          <Action label="Back to candidates" run={close} />
        </View>
      </Rise>
    )
  return (
    <>
      <TaskLayout context={<>
      <View style={[ui.card, { backgroundColor: soft }]}>
        <Text accessibilityRole="header" style={ui.title}>{name}</Text>
        <Text style={ui.body}>
          {c?.designation?.name ?? entry.job} · {c?.company.code ?? entry.company} · {c?.plant.name ?? entry.site}
        </Text>
        <Text style={ui.label}>
          {words(c?.status ?? entry.status)} · Proposed {dateText(c?.proposedJoiningDate ?? entry.date)}
        </Text>
        {c?.possibleDuplicates.map((d) => (
          <Text style={ui.body} key={d.employeeCode}>
            Possible match · {d.name} ({d.employeeCode})
          </Text>
        ))}
        {accepted &&
          (called || c?.joiningConfirmedAt ? (
            <Text style={ui.body}>Joining call confirmed</Text>
          ) : (
            writable &&
            proposed > today &&
            !dirty && <Action label="Record confirmation call" run={() => show('call')} />
          ))}
      </View>
      {c && <BackgroundOf c={c} tint={tint} />}
      {accepted && (
        <View style={ui.card}>
          <View style={[ui.row, { flexWrap: 'wrap' }]}>
            <Text accessibilityRole="header" style={ui.title}>Joining checklist</Text>
            <Roll value={passed + ' / ' + required.length} style={[ui.body, { color: deep }]} />
          </View>
          <Progress tint={tint} value={passed / Math.max(1, required.length)} />
          {next ? (
            <Rise>
              <View style={[ui.card, { backgroundColor: soft }]}>
                <Text style={[ui.label, { color: deep }]}>
                  Next required · {next.who === 'HR' ? 'HR' : 'Candidate'}
                </Text>
                <Text style={ui.body}>{next.label}</Text>
                {!!next.detail && <Text style={ui.label}>{next.detail}</Text>}
                {route && resolve && <Action label={'Open ' + route} run={() => resolve(next.key)} />}
              </View>
            </Rise>
          ) : (
            ready && (
              <Text style={[ui.body, { color: deep }]}>
                Required checks complete. Review the joining details.
              </Text>
            )
          )}
          {items.length > 4 && (
            <Action
              label={expanded ? 'Show required items left' : 'Show all checks · ' + items.length}
              color={soft}
              run={() => expand(!expanded)}
            />
          )}
          {visible
            .filter((item) => item !== next && (expanded || item.required || items.length <= 4))
            .map((item, i) => (
              <Rise key={item.label} delay={Math.min(i, 7) * 45}>
              <View style={[ui.inline, ui.rule]}>
                {item.ok ? <Pop delay={160 + i * 60}><Check color={deep} size={19} /></Pop> : <Clock3 color={ink} size={19} />}
                <View style={{ flex: 1 }}>
                  <Text style={ui.body}>{item.label}</Text>
                  {item.ok && <Text style={ui.label}>Complete</Text>}
                  {!item.ok && (
                    <Text style={ui.label}>
                      {item.required ? 'Required' : 'Reminder'}
                      {item.detail ? ' · ' + item.detail : ''}
                    </Text>
                  )}
                </View>
              </View>
              </Rise>
            ))}
          {!writable && <Text style={ui.body}>View only · Onboarding Edit required</Text>}
        </View>
      )}
      </>}>
      {accepted && writable && (
        <>
          <View style={ui.card}>
            <Text accessibilityRole="header" style={ui.title}>Complete joining</Text>
            <Text style={ui.label}>
              {data?.check?.siteName ?? entry.site} · Today {today}
            </Text>
            {
              <DayField
                label="Joining date (YYYY-MM-DD)"
                tint={tint}
                value={date}
                maximum={today}
                change={(v) => {
                  edit(true)
                  setDate(v)
                }}
              />
            }
            {trainee && (
              <DayField
                label="Training ends (YYYY-MM-DD)"
                tint={tint}
                value={training}
                change={(v) => {
                  edit(true)
                  train(v)
                }}
              />
            )}
            {
              <DayField
                label="Probation ends (YYYY-MM-DD)"
                tint={tint}
                value={probation}
                change={(v) => {
                  edit(true)
                  probate(v)
                }}
              />
            }
            {(customTraining !== undefined || customProbation !== undefined) && (
              <Action
                label="Restore offer dates"
                color={soft}
                run={() => {
                  edit(true)
                  train(undefined)
                  probate(undefined)
                }}
              />
            )}
            <Text style={ui.label}>Sales classification</Text>
            <View style={[ui.inline, { flexWrap: 'wrap' }]}>
              {pick('Sales', sales === 'SALES', () => classify('SALES'))}
              {pick('Non-sales', sales === 'NON_SALES', () => classify('NON_SALES'))}
            </View>
            {input('Work email (optional)', email, setEmail)}
            {data?.manager ? (
              <Text style={ui.body}>Reporting manager · {manager}</Text>
            ) : (
              input('Reporting manager code', manager, setManager)
            )}
            {/* who the new employee's HOD will be: the HOD named in hiring, else their department's head (2026-12-23) */}
            <Text style={ui.body}>
              HOD · {data?.check?.hod ? `${data.check.hod.name} · ${data.check.hod.employeeCode}${data.check.hod.fromHiring ? ' (named in hiring)' : ''}` : 'None - nobody heads the department'}
            </Text>
          </View>
          <View style={ui.card}>
            <Text style={ui.title}>Calendar & letter</Text>
            <Picker label="Holiday list" tint={tint} id={holiday}
              items={[{ id: 0, name: 'No holiday list' }, ...(data?.lists ?? [])]}
              choose={item => { if (item) { setHoliday(item.id); edit(true) } }} />
            <Picker label="Appointment letter" tint={tint} id={letter}
              items={[{ id: 0, name: 'Issue later' }, ...(data?.templates ?? [])]}
              choose={item => { if (item) { setLetter(item.id); edit(true) } }} />
            <Text style={ui.label}>{letter ? 'Joining will issue this letter and may email it to the employee.' :
              'You can issue the appointment letter after joining.'}</Text>
          </View>
          <View style={ui.card}>
            <Text style={ui.title}>Joining tasks</Text>
            {tasks.length
              ? tasks.map((t) => (
                  <View key={t.id} style={{ gap: 6 }}>
                    <Picker
                      label={t.name + ' · Owner'}
                      tint={tint}
                      items={[
                        ...t.people.map((person, index) => ({ id: index + 1, name: person.name + ' · ' + person.employeeCode })),
                        { id: -1, name: 'Skip this task' },
                      ]}
                      id={owner(t) === '-' ? -1 : t.people.findIndex(person => person.employeeCode === owner(t)) + 1}
                      choose={item => {
                        if (!item) return
                        const code = item.id === -1 ? '-' : t.people[item.id - 1]?.employeeCode
                        if (code) {
                          assign({ ...owners, [t.id]: code })
                          edit(true)
                        }
                      }}
                    />
                    {!t.people.length && <Text style={ui.label}>No eligible owner for this placement. Check the team before skipping.</Text>}
                  </View>
                ))
              : pick('No joining tasks', none, () => mark(!none))}
            {access && !busy && <IntakeDraftAction draft={draft} dirty={dirty}
              read={() => ({
                section: 'joining',
                values: {
                  salesClassification: sales ?? '', workEmail: email, dateOfJoining: date, reportingManagerCode: manager,
                  holidayListId: holiday ? String(holiday) : '', appointmentTemplateId: letter ? String(letter) : 'later',
                  noJoiningTasks: none ? 'yes' : 'no',
                  ...(customTraining !== undefined && { trainingEndDate: customTraining }),
                  ...(customProbation !== undefined && { probationEndDate: customProbation }),
                  ...Object.fromEntries(Object.entries(owners).map(([id, code]) => ['task:' + id, code])),
                },
              })}
              restore={({ values }) => {
                if (values.dateOfJoining !== undefined) setDate(values.dateOfJoining)
                classify(values.salesClassification === 'SALES' || values.salesClassification === 'NON_SALES' ? values.salesClassification : undefined)
                setEmail(values.workEmail ?? '')
                setManager(data?.manager ?? values.reportingManagerCode ?? data?.managerCode ?? '')
                setHoliday(values.holidayListId === undefined ? data?.holiday ?? 0 : Number(values.holidayListId) || 0)
                setLetter(values.appointmentTemplateId === undefined ? data?.template ?? 0 : Number(values.appointmentTemplateId) || 0)
                train(values.trainingEndDate)
                probate(values.probationEndDate)
                mark(values.noJoiningTasks === 'yes')
                assign(Object.fromEntries(Object.entries(values).filter(([key]) => /^task:[1-9]\d*$/.test(key)).map(([key, code]) => [key.slice(5), code])))
                edit(false)
              }} />}
            {!ready ? (
              <Text style={ui.body}>Complete the required checks before creating the employee.</Text>
            ) : issue ? (
              <Text accessibilityLiveRegion="polite" style={ui.body}>{issue}</Text>
            ) : !draft.pendingResume && !draft.loading && !draft.error && !draft.busy && (
              <Action label="Review joining" run={() => show('review')} />
            )}
          </View>
        </>
      )}
      </TaskLayout>
      {!!dialog && (!live || live.foreground) && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!busy) show(undefined)
          }}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: '#15161388',
              justifyContent: 'center',
              alignItems: 'center',
              paddingVertical: 16,
              ...side,
            }}
          >
            <Pop calm style={[ui.card, { width: '100%', maxWidth: 480, maxHeight: '90%' }]}>
              <ScrollView contentContainerStyle={{ gap: 12 }}>
              <Text accessibilityRole="header" style={ui.title}>
                {dialog === 'discard'
                  ? 'Discard changes?'
                  : dialog === 'call'
                    ? 'Candidate confirmed by phone?'
                    : 'Create employee?'}
              </Text>
              <View style={{ gap: 9 }}>
                <Text style={ui.body}>
                  {name} · {c?.company.code ?? entry.company}
                </Text>
                {dialog === 'review' && (
                  <>
                    <Text style={ui.body}>
                      {c?.plant.name ?? entry.site} · {c?.designation?.name ?? entry.job}
                    </Text>
                    {!!training && <Text style={ui.body}>Training ends {training}</Text>}
                    {!!probation && <Text style={ui.body}>Probation ends {probation}</Text>}
                    <Text style={ui.body}>
                      {date} · {words(sales ?? '')} · {email || 'No work email'}
                    </Text>
                    <Text style={ui.body}>Manager · {manager || 'Unassigned'}</Text>
                    <Text style={ui.body}>
                      {data?.lists.find((l) => l.id === holiday)?.name ?? 'No holiday list'}
                    </Text>
                    <Text style={ui.body}>
                      {data?.templates.find((t) => t.id === letter)?.name ?? 'Issue letter later'}
                    </Text>
                    {tasks.map((t) => (
                      <Text key={t.id} style={ui.body}>
                        {t.name} · {owner(t) === '-' ? 'Skipped' : t.people.find(person => person.employeeCode === owner(t))?.name + ' · ' + owner(t)}
                      </Text>
                    ))}
                    {!tasks.length && <Text style={ui.body}>No joining tasks</Text>}
                    {access && (
                      <Text style={ui.label}>
                        This creates a live employee record and may send an appointment letter.
                      </Text>
                    )}
                  </>
                )}
                {!!failure && (
                  <Text accessibilityRole="alert" style={{ color: '#992A20' }}>
                    {failure}
                  </Text>
                )}
              </View>
              {busy ? (
                <Text style={ui.body}>Saving…</Text>
              ) : (
                <>
                  <Action
                    label={
                      dialog === 'discard'
                        ? 'Discard'
                        : dialog === 'call'
                          ? 'Confirm call'
                          : access
                            ? 'Create employee'
                            : 'Complete sample joining'
                    }
                    run={dialog === 'discard' ? close : submit}
                  />
                  <Action
                    label="Cancel"
                    color={paper}
                    run={() => {
                      show(undefined)
                      fail('')
                    }}
                  />
                </>
              )}
              </ScrollView>
            </Pop>
          </View>
        </Modal>
      )}
    </>
  )
}
