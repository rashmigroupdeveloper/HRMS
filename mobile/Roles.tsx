import { DeskArt, TaskLayout } from './HrControls'
import { Gateway } from './Portals'
import { Rules } from './Rules'
import { Batch } from './Approvals'
import { VacancyEditor, Vacancies, initialVacancies } from './Vacancies'
import { HiringBoard, bucket, startOfWeek } from './HiringBoard'
import { JoiningTasks, sampleTasks } from './JoiningTasks'
import { Action, Problem, verify, row, type Role, type Entry } from './RoleAccess'
import { useMemo, useState, useRef, useEffect, useLayoutEffect } from 'react'
import { Animated, BackHandler, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  ArrowLeft,
  BriefcaseBusiness,
  ArrowUpRight,
  ChevronsUpDown,
  ChevronRight,
  RefreshCw,
} from 'lucide-react-native'
import { Bar, dateText, useRead, words, type LiveData } from './Live'
import { roleClient } from './hrms'
import { PageSwap, Rise, Tap, type Push, useReduced, Roll, Turn, Unfold } from './Motion'
import { ink, muted, paper, tints, type Tint } from './theme'
import { Segments, Stage, chosen, onStage, ui } from './Workspace'
import { FOLD, useLeaf, useWide } from './layout'
import { Hiring } from './Hiring'
import { Candidate } from './Candidate'

const examples = [
  'Maya Roy',
  'Arjun Sen',
  'Neha Thomas',
  'Kabir Das',
  'Riya Bose',
  'Aria Paul',
  'Dev Roy',
  'Nora Khan',
].map((name, i) => ({
  id: i + 1,
  name,
  site: ['Kharagpur', 'Kolkata'][i % 2],
  company: 'Demo',
  job: [
    'Design engineer',
    'HR associate',
    'Analyst',
    'Plant manager',
    'Accountant',
    'Product designer',
    'HR executive',
    'Project engineer',
  ][i],
  date: new Date(Date.UTC(2026, 11, 15 + i)),
  status: ['ACCEPTED', 'ACCEPTED', 'OFFERED', 'LOI_ACCEPTED', 'JOINED', 'DRAFT', 'REVIEW', 'APPROVED'][i],
  createdBy: 'Ira Shah',
  vacancyBy: i % 4 === 0 ? null : 'Aaron Sen',
}))
export function RoleDesk({
  live,
  tint,
  motion,
  exit,
}: {
  live?: LiveData
  tint: Tint
  motion: Push
  exit: (visited: boolean, home: boolean) => void
}) {
  const roles = live ? live.me.availableRoles : [{ id: 1, name: 'People operations' }]
  const [role, choose] = useState<Role>()
  const { wide } = useWide()
  const { width } = useWindowDimensions()
  const { air, leaf, lead } = useLeaf()
  const [entry, select] = useState<Entry>()
  const [wanted, setWanted] = useState<Entry>()
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const topOfPage = () => scroll.current?.scrollTo({ y: 0, animated: false })
  const [rules, configure] = useState(false)
  const [register, showRegister] = useState(false),
    [positions, savePositions] = useState(initialVacancies),
    [vacancyId, prefill] = useState<number>()
  const [creating, create] = useState(false)
  const [sample, update] = useState<Entry[]>(examples)
  const [tasks, openTasks] = useState<'ALL' | 'MINE'>()
  const [sampleWork, setSampleWork] = useState(sampleTasks)
  const [joined, finish] = useState<number[]>([])
  const [rev, bump] = useState(0)
  const [loi, toggleLoi] = useState(true)
  const [tab, setTab] = useState(2)
  const now = new Date()
  const today = live
    ? (live.work?.overview.today.date.getTime() ?? Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    : Date.UTC(2026, 11, 15)
  const [week, moveWeek] = useState(() => startOfWeek(today))
  const [date, pickDate] = useState<number>()
  const [sorting, sortBy] = useState<'earliest' | 'latest' | 'name'>('earliest')
  const [tools, expand] = useState(false)
  const [site, chooseSite] = useState('')
  const [filter, filterBy] = useState('')
  const change = (i: number) => {
    pickDate(undefined)
    setTab(i)
    filterBy('')
  }
  const [query, search] = useState('')
  const [limit, show] = useState(20)
  const guard = useRef<null | (() => void)>(null)
  const [accent, soft, , , deep] = tints[tint]
  const { top, bottom, left, right } = useSafeAreaInsets()
  const maxWidth = !rules && (role || wide) ? 1160 : 710
  const visited = useRef(false)
  const leave = (home = false) => motion.play(0, () => exit(visited.current, home))
  const reduced = useReduced()
  useLayoutEffect(() => {
    motion.play(1)
  }, [motion])
  const back = () => {
    if (guard.current) {
      guard.current()
      return
    }
    if (rules) return configure(false)
    if (register) return showRegister(false)
    if (creating) {
      create(false)
      return
    }
    if (tasks) {
      openTasks(undefined)
      return
    }
    if (entry) {
      select(undefined)
      return
    }
    if (role) {
      choose(undefined)
      sortBy('earliest')
      expand(false)
      chooseSite('')
      moveWeek(startOfWeek(today))
      search('')
      toggleLoi(true)
      change(2)
      show(20)
      return
    }
    leave()
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => listener.remove()
  })
  const employee = live?.me.employeeCode
  const access = useMemo(
    () => (employee && role ? { client: roleClient(role.id), role, employee } : undefined),
    [employee, role],
  )
  const { data, error } = useRead(role ? role.id + '-' + rev : null, async () => {
    if (live && !access) throw Error('Select an assigned role.')
    if (!access)
      return {
        rules: true,
        permit: true,
        mine: false,
        write: true,
        rows: sample.map((c) => (joined.includes(c.id) ? { ...c, status: 'JOINED' } : c)),
      }
    const me = await verify(access)
    const rules = !!me.access.APPROVAL_CHAINS
    if (!me.access.ONBOARDING) return { rules, permit: false, mine: !!me.access.JOINING_TASKS, rows: [] }
    return {
      permit: true,
      rules,
      write: me.access.ONBOARDING === 'WRITE',
      mine: !!me.access.JOINING_TASKS,
      rows: (await access.client.candidates.list({})).map(row),
    }
  })
  const rows = loi
    ? data?.rows.filter(
        (c) =>
          ['DRAFT', 'REVIEW', 'APPROVED', 'LOI_SENT', 'LOI_ACCEPTED'].includes(c.status) ||
          (c.status === 'OFFERED' && c.letter === 'LOI'),
      )
    : data?.rows
  const sites = [...new Set(rows?.map((c) => c.company + ' · ' + c.site))].sort()
  const lookup = query.trim().toLowerCase()
  const activeSite = sites.includes(site) ? site : ''
  const matches = rows?.filter(
    (c) =>
      (!activeSite || activeSite === c.company + ' · ' + c.site) &&
      (!lookup ||
        [c.name, c.company, c.job, c.site, c.status, bucket(c), c.approval, c.createdBy, c.vacancyBy]
          .join(' ')
          .toLowerCase()
          .includes(lookup)),
  )
  const counts = new Map<string, number>()
  for (const c of matches ?? []) {
    const key = bucket(c)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const visible = matches?.filter((c) =>
    tab === 0
      ? bucket(c) === 'Accepted' && (date === undefined || +c.date === date)
      : tab === 1
        ? c.status === 'JOINED'
        : !filter || bucket(c) === filter,
  )
  visible?.sort((a, b) =>
    sorting === 'name'
      ? a.name.localeCompare(b.name)
      : (sorting === 'earliest' ? 1 : -1) * (+a.date - +b.date) || a.name.localeCompare(b.name),
  )
  const reset = () => {
    change(tab)
    chooseSite('')
    search('')
    show(20)
    moveWeek(startOfWeek(today))
  }
  const title =
    tab === 0
      ? date === undefined
        ? 'Accepted offers'
        : dateText(new Date(date))
      : tab === 1
        ? 'Joined employees'
        : filter || (loi ? 'LOI candidates' : 'All candidates')
  // An open tool or an unsaved edit answers first; if it closes by itself, the tapped candidate follows.
  const openEntry = (c: Entry) => {
    if (c.id === entry?.id) return
    if (guard.current) {
      setWanted(c)
      guard.current()
      return
    }
    select(c)
    topOfPage()
  }
  useEffect(() => {
    if (!wanted) return
    if (!guard.current) {
      select(wanted)
      topOfPage()
    }
    setWanted(undefined)
  }, [wanted])
  const page = rules ? 5 : entry ? 3 : register ? 4 : creating || tasks ? 2 : role ? 1 : 0
  // On a wide screen the candidate opens beside the list, which stays in reach.
  const beside = wide && page === 3
  const edge = Math.max(16, (width - left - right - maxWidth) / 2 + 16)
  const finder = (
    <>
                  <View style={[ui.inline, { gap: 8 }]}>
                    <TextInput
                      accessibilityLabel="Find a candidate"
                      style={[ui.field, { backgroundColor: 'white', flex: 1, minWidth: 0 }]}
                      placeholder="Name, plant or designation"
                      placeholderTextColor={muted}
                      value={query}
                      onChangeText={(v) => {
                        show(20)
                        search(v)
                      }}
                    />
                    <Tap label="Sort and filter" selected={tools} onPress={() => expand(!tools)}>
                      <View
                        style={[
                          ui.round,
                          { backgroundColor: tools || activeSite || sorting !== 'earliest' ? accent : 'white' },
                        ]}
                      >
                        <Turn open={tools} size={19} />
                      </View>
                    </Tap>
                  </View>
                  <Unfold open={tools}>
                      <View style={ui.card}>
                        <Text style={ui.body}>Sort by</Text>
                        <Segments
                          items={['Earliest', 'Latest', 'Name']}
                          tint={tint}
                          index={['earliest', 'latest', 'name'].indexOf(sorting)}
                          select={(i) => {
                            sortBy((['earliest', 'latest', 'name'] as const)[i])
                            show(20)
                          }}
                        />
                        {sites.length > 1 && (
                          <>
                            <Text style={ui.body}>Company and plant</Text>
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={{ gap: 6 }}
                            >
                              {['', ...sites].map((value) => (
                                <Tap
                                  label={value || 'All plants'}
                                  key={value}
                                  selected={activeSite === value}
                                  onPress={() => {
                                    chooseSite(value)
                                    show(20)
                                  }}
                                >
                                  <View
                                    style={[ui.button, { backgroundColor: value === activeSite ? accent : paper }]}
                                  >
                                    <Text style={ui.label}>{value || 'All plants'}</Text>
                                  </View>
                                </Tap>
                              ))}
                            </ScrollView>
                          </>
                        )}
                      </View>
                  </Unfold>
                  {!!activeSite && !tools && (
                    <Tap label="Clear plant" onPress={() => chooseSite('')}>
                      <View style={[ui.button, { backgroundColor: soft }]}>
                        <Text style={ui.body}>{activeSite} ×</Text>
                      </View>
                    </Tap>
                  )}
    </>
  )
  const results = (
                  <View style={ui.card}>
                    <View style={ui.row}>
                      <Text style={[ui.title, { flex: 1 }]}>{title}</Text>
                      <Text style={ui.label}>{visible?.length ?? '—'}</Text>
                    </View>
                    {!visible ? (
                      [1, 2, 3].map((n) => (
                        <View key={n} style={[ui.rule, ui.inline]}>
                          <Bar width={44} height={44} />
                          <View style={{ gap: 6 }}>
                            <Bar width={126} />
                            <Bar width={182} />
                            <Bar />
                          </View>
                        </View>
                      ))
                    ) : visible.length === 0 ? (
                      <>
                        <Text style={ui.body}>
                          {date !== undefined
                            ? 'No proposed arrivals on this date.'
                            : query
                              ? 'No matches for this search.'
                              : 'No candidates in this view.'}
                        </Text>
                        {(!!query || !!filter || !!activeSite || date !== undefined) && (
                          <Action label="Clear filters" color={soft} run={reset} />
                        )}
                      </>
                    ) : (
                      visible.slice(0, limit).map((c, i) => (
                        <Rise key={c.id} delay={Math.min(i, 7) * 40}>
                        <Tap label={c.name} selected={beside && c.id === entry?.id} onPress={() => openEntry(c)}>
                          <View style={[ui.rule, ui.inline, beside && c.id === entry?.id && chosen(soft)]}>
                            <View style={[ui.round, { backgroundColor: beside && c.id === entry?.id ? accent : soft }]}>
                              <Text style={[ui.body, { color: deep }]}>
                                {c.name
                                  .split(' ')
                                  .map((n) => n[0])
                                  .slice(0, 2)
                                  .join('')}
                              </Text>
                            </View>
                            <View style={{ flex: 1, gap: 4 }}>
                              <Text style={ui.body}>{c.name}</Text>
                              <Text style={ui.label}>
                                {c.job} · {c.site}
                              </Text>
                              <Text style={[ui.label, { color: deep }]}>
                                {c.status === 'DRAFT' && c.approval
                                  ? 'Approval · ' + c.approval
                                  : c.status === 'OFFERED'
                                    ? (c.letter ?? 'Offer') + ' sent'
                                    : bucket(c)}{' '}
                                · {dateText(c.date)}
                              </Text>
                              {!beside && <Text style={ui.label}>
                                Details by {c.createdBy ?? '—'}
                                {c.vacancyBy ? ' · Vacancy by ' + c.vacancyBy : ' · No approved vacancy'}
                              </Text>}
                            </View>
                            <ChevronRight size={18} color={muted} />
                          </View>
                        </Tap>
                        </Rise>
                      ))
                    )}
                    {!!visible && visible.length > limit && (
                      <Action label="Show more" run={() => show(limit + 20)} />
                    )}
                  </View>
  )
  return (
    <Animated.View
      accessibilityViewIsModal
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: air ? '#DDD7CA' : paper,
          paddingLeft: left,
          paddingRight: right,
          paddingTop: Math.max(20, top + 4),
          opacity: motion.progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
          borderRadius: motion.progress.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }),
          overflow: 'hidden',
          transform: [
            {
              translateY: reduced ? 0 : motion.progress.interpolate({ inputRange: [0, 1], outputRange: [135, 0] }),
            },
          ],
        },
      ]}
    >
      {!!air && <Stage tint={tint} active height={Math.max(20, top + 4) + 56 + air + 34} />}
      <View style={[ui.row, { paddingHorizontal: 18, marginBottom: 12, width: '100%', alignSelf: 'center', maxWidth }]}>
        <Tap label="Workspace back" onPress={back}>
          <View style={ui.round}>
            <ArrowLeft size={20} color={ink} />
          </View>
        </Tap>
        <View style={{ flex: 1, alignItems: 'center' }}><View style={!!air && onStage}><Text accessibilityRole="header" style={[ui.title, { textAlign: 'center' }]}>
          {rules
            ? 'Approval rules'
            : register
              ? 'Approved vacancies'
              : creating
                ? 'Add candidate'
                : tasks
                  ? 'Joining tasks'
                  : entry
                    ? 'Candidate details'
                    : role
                      ? 'Role workspace'
                      : 'Switch workspace'}
        </Text></View></View>
        {role && !rules && !register && !creating && !entry && !tasks ? (
          <Tap label="Refresh workspace" onPress={() => bump((v) => v + 1)}>
            <View style={[ui.round, { backgroundColor: soft }]}>
              <RefreshCw size={18} color={ink} />
            </View>
          </Tap>
        ) : (
          <View style={{ width: 44 }} />
        )}
      </View>
      <PageSwap page={page} fill>
        <View style={{ flex: 1, flexDirection: 'row', gap: beside && air ? 6 : 0 }}>
        {beside && (
          <View style={leaf}>
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingLeft: edge, paddingRight: FOLD / 2, paddingTop: lead, paddingBottom: bottom + 32, gap: 14 }}
          >
            {finder}
            {results}
          </ScrollView>
          </View>
        )}
        <View style={leaf}>
        <ScrollView
          key={page}
          style={{ flex: 1 }}
          ref={scroll}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ width: '100%', maxWidth: beside ? undefined : maxWidth, alignSelf: 'center', paddingLeft: beside ? FOLD / 2 : 16, paddingRight: beside ? edge : 16, paddingTop: lead, paddingBottom: bottom + 32, gap: 14 }}
        >
          {!live && (
            <Text style={[ui.label, { textAlign: 'center' }]}>Sample workspace · No live HRMS changes</Text>
          )}
          {!role ? (
            <WorkspaceCards
              tint={tint}
              name={live?.me.name ?? 'Anoop Pratap Singh'}
              roles={roles}
              select={(r) => {
                if (!r) return leave(true)
                visited.current = true
                choose(r)
              }}
            />
          ) : rules ? (
            <Rules
              live={live}
              access={access}
              guard={guard}
              tint={tint}
              top={topOfPage}
              close={() => configure(false)}
            />
          ) : tasks ? (
            <JoiningTasks
              access={access}
              scope={tasks}
              tint={tint}
              guard={guard}
              demo={sampleWork}
              setDemo={setSampleWork}
            />
          ) : register ? (
            <Vacancies
              access={access}
              live={live}
              tint={tint}
              top={topOfPage}
              guard={guard}
              sample={positions}
              update={savePositions}
              close={() => showRegister(false)}
              start={(id) => {
                prefill(id)
                showRegister(false)
                create(true)
                topOfPage()
              }}
            />
          ) : creating ? (
            <Candidate
              recordVacancy={(done) => (
                <VacancyEditor
                  row={null}
                  done={done}
                  access={access}
                  live={live}
                  tint={tint}
                  guard={guard}
                  top={topOfPage}
                  close={() => done()}
                  sample={positions}
                  update={savePositions}
                />
              )}
              vacancyId={vacancyId}
              samplePositions={positions.filter((r) => !r.closedAt && r.available > 0)}
              access={access}
              live={live}
              guard={guard}
              tint={tint}
              close={() => create(false)}
              top={topOfPage}
              created={(c) => {
                if (!access) update((rows) => [c, ...rows])
                create(false)
                select(c)
                bump((n) => n + 1)
                chooseSite('')
                change(2)
                search('')
              }}
            />
          ) : entry ? (
            <Hiring
              key={entry.id}
              top={topOfPage}
              advance={(status) => {
                if (access) return
                const next = { ...entry, status }
                select(next)
                update((rows) => rows.map((c) => (c.id === next.id ? next : c)))
                bump((n) => n + 1)
                topOfPage()
              }}
              live={live}
              access={access}
              entry={entry}
              tint={tint}
              guard={guard}
              close={() => select(undefined)}
              saved={() => {
                if (!access) finish((ids) => [...ids, entry.id])
                bump((v) => v + 1)
              }}
            />
          ) : (
            <TaskLayout context={<>
              <Tap label={"Change active workspace · " + role.name} onPress={back}>
                <View style={[ui.row, { backgroundColor: 'white', borderRadius: 24, padding: 10 }]}>
                  <View style={[ui.round, { backgroundColor: accent }]}>
                    <BriefcaseBusiness color={ink} size={20} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={ui.label}>Working as</Text>
                    <Text style={ui.title}>{role.name}</Text>
                  </View>
                  <View style={ui.round}>
                    <ChevronsUpDown color={deep} size={20} />
                  </View>
                </View>
              </Tap>
              <Tap label="Return to employee self-service" onPress={() => leave(true)}>
                <View
                  style={[
                    ui.row,
                    { paddingHorizontal: 14, minHeight: 44, borderRadius: 22, backgroundColor: soft },
                  ]}
                >
                  <ArrowLeft size={16} color={deep} />
                  <Text style={[ui.body, { color: deep, flex: 1 }]}>Employee self-service</Text>
                </View>
              </Tap>
              {(!live || access) && (
                <View style={[ui.inline, { flexWrap: 'wrap' }]}>
                  <Batch
                    key={role.id}
                    access={access}
                    live={live}
                    tint={tint}
                    changed={() => bump((n) => n + 1)}
                  />
                  {data?.rules && (
                    <Action
                      label="Approval rules"
                      color={soft}
                      run={() => {
                        configure(true)
                        topOfPage()
                      }}
                    />
                  )}
                </View>
              )}
              {data?.permit && (
                <View style={[ui.card, { gap: 0, paddingVertical: 5 }]}>
                  {(['vacancy', 'checks'] as const).map(kind => {
                    const vacancy = kind === 'vacancy'
                    const label = vacancy ? 'Approved vacancies' : 'All joining tasks'
                    return (
                      <Tap key={kind} label={label} onPress={() => {
                        if (vacancy) showRegister(true)
                        else openTasks('ALL')
                        topOfPage()
                      }}>
                        <View style={[ui.inline, { paddingVertical: 10 }, !vacancy && ui.rule]}>
                          <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: 58, height: 56 }}>
                            <DeskArt kind={kind} tint={tint} />
                          </View>
                          <View style={{ flex: 1, gap: 3 }}>
                            <Text style={ui.body}>{label}</Text>
                            <Text style={ui.label}>{vacancy ? 'Approvals and open seats' : 'Owners and due dates'}</Text>
                          </View>
                          <ChevronRight size={18} color={deep} />
                        </View>
                      </Tap>
                    )
                  })}
                </View>
              )}
              {data?.mine && <Action label="My joining tasks" run={() => openTasks('MINE')} color={soft} />}
            </>}>
              {error ? (
                <Problem message={error} retry={() => bump((v) => v + 1)} />
              ) : data && !data.permit ? (
                <View style={ui.card}>
                  <Text style={ui.body}>This role has no Onboarding access.</Text>
                </View>
              ) : (
                <>
                  <Segments
                    items={['Letters of intent', 'All hiring']}
                    tint={tint}
                    index={loi ? 0 : 1}
                    select={(i) => {
                      toggleLoi(i === 0)
                      change(i === 0 ? 2 : 0)
                      search('')
                      chooseSite('')
                    }}
                  />
                  {loi ? (
                    <Rise>
                      <View style={[ui.card, { backgroundColor: ink }]}>
                        <View style={[ui.row, { flexWrap: 'wrap' }]}>
                          <Text style={[ui.title, { color: paper }]}>Letter of intent</Text>
                          <Text style={[ui.body, { color: accent }]}>{matches?.length ?? '—'} candidates</Text>
                        </View>
                        <Text style={[ui.label, { color: paper }]}>
                          Start from an approved vacancy. Open a candidate to continue from the last saved step.
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                          {[
                            'Drafts',
                            'Needs attention',
                            'In review',
                            'Approved',
                            'Awaiting reply',
                            'LOI accepted',
                          ].map((key, i) => (
                            <View key={key} style={{ width: '48%', flexGrow: 1 }}>
                            <Rise delay={i * 45}>
                            <Tap
                              label={key + ', ' + (counts.get(key) ?? 0) + ' candidates'}
                              selected={filter === key}
                              onPress={() => {
                                filterBy(filter === key ? '' : key)
                                show(20)
                              }}
                            >
                              <View
                                style={{
                                  padding: 12,
                                  borderRadius: 17,
                                  gap: 4,
                                  backgroundColor: filter === key ? accent : '#363734',
                                }}
                              >
                                <Roll value={counts.get(key) ?? 0} style={[ui.title, { color: filter === key ? ink : accent }]} />
                                <Text style={[ui.label, { color: filter === key ? ink : paper }]}>{key}</Text>
                              </View>
                            </Tap>
                            </Rise>
                            </View>
                          ))}
                        </View>
                      </View>
                    </Rise>
                  ) : (
                    <HiringBoard
                      rows={matches}
                      tint={tint}
                      tab={tab}
                      today={today}
                      week={week}
                      selected={date}
                      filter={filter}
                      pick={(next, stage = '') => {
                        change(next)
                        filterBy(stage)
                        show(20)
                      }}
                      move={(next, day) => {
                        moveWeek(next)
                        pickDate(day)
                        show(20)
                      }}
                    />
                  )}
                  {data?.write && (
                    <Action
                      label="Add candidate"
                      color={accent}
                      run={() => {
                        prefill(undefined)
                        create(true)
                      }}
                    />
                  )}
                  {finder}
                  {!loi && (
                    <Segments
                      items={['Joining', 'Joined', 'All']}
                      index={tab}
                      select={(i) => {
                        change(i)
                        show(20)
                      }}
                      tint={tint}
                    />
                  )}
                  {!loi && tab === 2 && !!rows && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 7 }}
                    >
                      {['', ...counts.keys()].map((label) => (
                        <Tap
                          key={label}
                          label={label || 'Every stage'}
                          selected={label === filter}
                          onPress={() => {
                            filterBy(label)
                            show(20)
                          }}
                        >
                          <View style={[ui.button, { backgroundColor: label === filter ? accent : 'white' }]}>
                            <Text style={ui.label}>
                              {label || 'Every stage'} · {label ? counts.get(label) : matches?.length}
                            </Text>
                          </View>
                        </Tap>
                      ))}
                    </ScrollView>
                  )}
                  {results}

                </>
              )}
            </TaskLayout>
          )}
        </ScrollView>
        </View>
        </View>
      </PageSwap>
    </Animated.View>
  )
}

function WorkspaceCards({
  roles,
  tint,
  name,
  select,
}: {
  roles: Role[]
  tint: Tint
  name: string
  select: (r?: Role) => void
}) {
  const [accent, soft, , , deep, shadow] = tints[tint]
  const [query, find] = useState('')
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
  const list = roles.filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <TaskLayout context={<>
      <View style={[ui.inline, { padding: 4, gap: 12 }]}>
        <View style={[ui.round, { backgroundColor: shadow }]}>
          <Text style={[ui.body, { color: accent }]}>{initials}</Text>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={ui.title}>{name}</Text>
          <Text style={ui.label}>Choose where to work</Text>
        </View>
      </View>
      <Tap label="Employee self-service" onPress={() => select()}>
        <View
          style={[
            ui.card,
            {
              backgroundColor: ink,
              overflow: 'hidden',
              minHeight: 157,
              justifyContent: 'space-between',
              padding: 20,
            },
          ]}
        >
          <Gateway tint={tint} personal />
          <View style={[ui.row, { width: '58%' }]}>
            <Text style={[ui.label, { color: accent }]}>PERSONAL</Text>
            <ArrowUpRight color={paper} size={20} />
          </View>
          <Text style={[ui.title, { color: paper, width: '60%', fontSize: 22 }]}>Employee self-service</Text>
          <Text style={[ui.label, { color: paper, width: '60%' }]}>Your time, pay and requests</Text>
        </View>
      </Tap>
      </>}>
      <Text style={[ui.label, { marginLeft: 5 }]}>Assigned roles · {roles.length}</Text>
      {roles.length > 4 && (
        <TextInput
          accessibilityLabel="Find role"
          value={query}
          onChangeText={find}
          placeholder="Find a workspace"
          style={[ui.field, { backgroundColor: 'white' }]}
        />
      )}
      {!list.length && (
        <Text style={ui.body}>{roles.length ? 'No matching workspaces.' : 'No additional roles assigned.'}</Text>
      )}
      {list.map((r, i) => (
        <Rise delay={Math.min(180, 45 * i)} key={r.id}>
          <Tap label={r.name} onPress={() => select(r)}>
            <View
              style={[
                ui.card,
                {
                  overflow: 'hidden',
                  padding: 20,
                  minHeight: 157,
                  backgroundColor: roles.indexOf(r) % 2 ? 'white' : soft,
                  justifyContent: 'space-between',
                },
              ]}
            >
              <Gateway tint={tint} variant={r.id} />
              <Text style={[ui.label, { color: deep }]}>
                WORKSPACE {String(roles.indexOf(r) + 1).padStart(2, '0')}
              </Text>
              <Text style={[ui.title, { fontSize: 23, width: '61%' }]}>{r.name}</Text>
              <View
                style={[
                  ui.inline,
                  {
                    alignSelf: 'flex-start',
                    backgroundColor: accent,
                    paddingHorizontal: 15,
                    minHeight: 38,
                    borderRadius: 19,
                  },
                ]}
              >
                <Text style={ui.body}>Enter</Text>
                <ArrowUpRight color={ink} size={17} />
              </View>
            </View>
          </Tap>
        </Rise>
      ))}
    </TaskLayout>
  )
}
