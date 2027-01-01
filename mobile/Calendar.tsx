import { Loading, useRead, words, type LiveData } from './Live'
import { rpc, type Cycle } from './hrms'
import Svg, { Line } from 'react-native-svg'
import { useEffect, useState, useRef } from 'react'
import { Animated, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, View } from 'react-native'
import { ChevronLeft, ChevronRight, Clock3, ArrowRight, SlidersHorizontal, X } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduced, Rise, Tap, feedback, PageSwap } from './Motion'
import { ui as s, Segments } from './Workspace'
import { Columns, useColumns, useSheet } from './layout'
import { action, time, pad, type Day } from './attendance'
import { ink, paper, tints, fonts, type Tint } from './theme'

export type Correction = { start: string; end: string; reason: string; kind: string }
export type Requests = Record<number, Correction>
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const date = (offset: number) => new Date(2026, 11, offset, 12)

const today = 15
const statuses = {
  Absent: '#CF592C',
  Holiday: '#387AB4',
  'Half day': '#C08323',
  Unavailable: '#A29F96',
  Present: '#34745A',
  'Weekly off': '#A29F96',
  'On leave': '#8868B7',
  'Missing punch': '#CF592C',
  'On duty': '#387AB4',
  'In progress': '#34745A',
  Pending: '#C08323',
  Scheduled: 'transparent',
  'No punch': '#CF592C',
  'Not in yet': '#A29F96',
  Recorded: '#34745A',
  'Leave pending': '#C08323',
}
function duration(minutes: number) {
  return Math.floor(minutes / 60) + 'h ' + pad(minutes % 60) + 'm'
}
type Mark = keyof typeof statuses
type Entry = { halves?: [Mark, Mark]; status: keyof typeof statuses; start?: string; end?: string }
export type Member = { name: string; start?: string; status: string; code?: string }
export function calendarEntry(row: Cycle['days'][number] | undefined, n: number, today: number): Entry {
  if (!row?.employed) return { status: 'Unavailable' }
  function part(half: 'FIRST' | 'SECOND'): Mark {
    if (!row) return 'Unavailable'
    const cover = row.covers.find((c) => c.half === half)
    const calculated = half === 'FIRST' ? row.firstHalf : row.secondHalf
    const plan =
      row.holidayHalf === half ? 'HOLIDAY' : row.halfDay && half === 'SECOND' ? 'WEEKLY_OFF' : row.planned
    const state =
      calculated ??
      (cover && cover.status !== 'PRESENT'
        ? cover.status
        : !row.firstHalf && !row.secondHalf && !row.covers.length && row.status
          ? row.status
          : plan)
    const status =
      state === 'MISSED_PUNCH'
        ? 'Missing punch'
        : state === 'LEAVE'
          ? 'On leave'
          : state === 'WORK'
            ? n > today
              ? 'Scheduled'
              : row.inAt || row.outAt
                ? 'Recorded'
                : n === today
                  ? 'Not in yet'
                  : 'No punch'
            : words(state ?? 'Unavailable')
    return status in statuses ? (status as Mark) : 'Unavailable'
  }
  const first = part('FIRST'),
    second = part('SECOND')
  return {
    halves: [first, second],
    status: first === second ? first : 'Half day',
    start: row.inAt ?? undefined,
    end: row.outAt ?? undefined,
  }
}

export function attendanceMarks([a, b]: Mark[]) {
  return (
    <View style={{ flexDirection: 'row', gap: a === b ? 0 : 2 }}>
      {[a, b].map((v, i) => (
        <View
          key={i}
          style={{
            height: 5,
            width: 9,
            backgroundColor: statuses[v],
            borderTopLeftRadius: i ? 0 : 5,
            borderBottomLeftRadius: i ? 0 : 5,
            borderTopRightRadius: i ? 5 : 0,
            borderBottomRightRadius: i ? 5 : 0,
          }}
        />
      ))}
    </View>
  )
}
function entry(n: number, day: Day, person?: Member): Entry {
  if (date(n).getDay() === 0) return { status: 'Weekly off' }
  if (n > today) return { status: n === 18 && !person ? 'Leave pending' : 'Scheduled' }
  if (n === today) {
    if (person)
      return {
        status:
          person.status === 'At work' ? 'In progress' : person.status === 'On leave' ? 'On leave' : 'On duty',
        start: person.start,
      }
    return {
      status: day.last ? 'Recorded' : day.first ? 'In progress' : 'No punch',
      start: day.first ? time(day.first.at) : undefined,
      end: day.last ? time(day.last.at) : undefined,
    }
  }
  if (!person && n === 10) return { status: 'Present', start: '09:30', end: '18:05' }
  if (!person && n === 11) return { status: 'Missing punch', start: '09:04' }
  if (!person && n === 8)
    return { status: 'Half day', halves: ['Present', 'On leave'], start: '09:04', end: '13:04' }
  if (!person && n === 9)
    return { status: 'Half day', halves: ['Absent', 'Present'], start: '14:00', end: '18:05' }
  if (!person && n === 4) return { status: 'On leave' }
  const seed = Math.abs(n + (person?.name.length ?? 0))
  return { status: 'Present', start: '09:' + pad(seed % 12), end: '18:' + pad((seed * 3) % 15) }
}
type Props = {
  tint: Tint
  day?: Day
  live?: LiveData
  active: boolean
  requests: Requests
  update: (next: Requests) => void
  settings: () => void
  punch: () => void
  person?: Member
  review?: boolean
  initial?: number
}
async function readCycle(work: NonNullable<LiveData['work']>, offset: number, person?: Member) {
  const target = new Date(Date.UTC(work.cycle.year, work.cycle.month - 1 - offset, 1))
  const period = { year: target.getUTCFullYear(), month: target.getUTCMonth() + 1 }
  if (person && !person.code) throw Error('Team member unavailable')
  const result = person?.code
    ? await rpc.attendance.days.employeeMonth({ ...period, employeeCode: person.code })
    : offset
      ? await rpc.attendance.days.myMonth(period)
      : work.cycle
  const [windows, items] = person
    ? [[], []]
    : await Promise.all([
        result.locked ? [] : rpc.attendance.regularizations.windows({ from: result.from, to: result.to }),
        rpc.attendance.regularizations.mine(),
      ])
  return { result, windows, items }
}
// One tick per half day. The inner hand follows the selected day, including overnight payroll cycles.
function CycleDial({
  marks,
  index,
  accent,
  day,
}: {
  marks: string[][]
  index: number
  accent: string
  day: number
}) {
  const reduced = useReduced()
  const angle = useRef(new Animated.Value(index)).current
  useEffect(() => {
    if (reduced) return angle.setValue(index)
    const motion = Animated.spring(angle, {
      toValue: index,
      stiffness: 180,
      damping: 24,
      mass: 0.85,
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [index, reduced, angle])
  return (
    <View style={{ width: 92, height: 92, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={92} height={92} style={{ position: 'absolute' }}>
        {marks.flat().map((color, i) => (
          <Line
            key={i}
            x1={46}
            x2={46}
            y1={3}
            y2={Math.floor(i / 2) === index ? 15 : 10}
            stroke={Math.floor(i / 2) === index ? accent : color === 'transparent' ? '#555650' : color}
            strokeWidth={2.8}
            strokeLinecap="round"
            transform={`rotate(${((i - 0.5) * 180) / marks.length} 46 46)`}
          />
        ))}
      </Svg>
      <Animated.View
        style={{
          position: 'absolute',
          width: 64,
          height: 64,
          alignItems: 'center',
          transform: [
            { rotate: angle.interpolate({ inputRange: [0, marks.length], outputRange: ['0deg', '360deg'] }) },
          ],
        }}
      >
        <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: accent }} />
      </Animated.View>
      <Text style={[s.title, { color: paper }]}>{day}</Text>
    </View>
  )
}
export function Calendar(props: Props) {
  const { live, person, initial } = props
  const work = live?.work
  const [offset, move] = useState(() =>
    work && initial !== undefined
      ? initial < work.cycle.from.getTime()
        ? 1
        : initial > work.cycle.to.getTime()
          ? -1
          : 0
      : 0,
  )
  const [version, reload] = useState(0)
  const { data, error } = useRead(work ? [offset, person?.code, version].join(':') : null, () =>
    readCycle(work!, offset, person),
  )
  return (
    <PageSwap page={-offset}>
      {live && !data ? (
        <Loading screen="Attendance" tint={props.tint} error={error} retry={() => reload((n) => n + 1)} />
      ) : data && !data.result.days.length ? (
        <Text style={s.body}>No attendance records in this cycle.</Text>
      ) : (
        <CycleView {...props} key={offset} remote={data} cycle={offset} move={move} />
      )}
    </PageSwap>
  )
}
function CycleView({
  tint,
  day,
  requests,
  update,
  settings,
  punch,
  person,
  active,
  initial,
  review,
  live,
  remote,
  cycle,
  move,
}: Props & {
  remote?: Awaited<ReturnType<typeof readCycle>>
  cycle: number
  move: (n: number) => void
}) {
  const result = remote?.result
  const dates = result
    ? result.days.map((d) => d.date.getTime())
    : Array.from({ length: [30, 31, 30][cycle] }, (_, i) => [-4, -35, -65][cycle] + i)
  const start = dates[0],
    finish = dates[dates.length - 1]
  const today = live ? live.work!.overview.today.date.getTime() : 15
  const [selected, select] = useState(
    initial !== undefined && dates.includes(initial) ? initial : dates.includes(today) ? today : finish,
  )
  const [view, show] = useState(review ? 2 : 0)
  const beside = useColumns()
  const [filter, highlight] = useState<Mark>()
  const [editing, edit] = useState(false)
  const [failure, fail] = useState('')
  const [confirmCancel, confirm] = useState<number>()
  const [saving, wait] = useState(false)
  const [accent, soft, , , deep] = tints[tint]
  const date = (n: number) => (live ? new Date(n) : new Date(Date.UTC(2026, 11, n)))
  const label = (n: number) => date(n).getUTCDate() + ' ' + months[date(n).getUTCMonth()]
  const lead = (date(start).getUTCDay() + 6) % 7
  const byDate = new Map(result?.days.map((row) => [row.date.getTime(), row]))
  function read(n: number): Entry {
    if (!live) return entry(n, day!, person)
    const row = byDate.get(n)
    return calendarEntry(row, n, today)
  }
  function halves(n: number) {
    const item = read(n)
    return item.halves ?? [item.status, item.status]
  }
  function describe(n: number) {
    const [a, b] = halves(n)
    return a === b ? a : 'First half ' + a + ' · Second half ' + b
  }
  function marks(n: number) {
    return (
      <View style={{ alignItems: 'center' }}>
        {attendanceMarks(halves(n))}
        {statusOf(n) === 'Pending' && (
          <View
            style={{ position: 'absolute', top: 6, width: 12, height: 2, backgroundColor: statuses.Pending }}
          />
        )}
      </View>
    )
  }
  const row = byDate.get(selected)
  const d = read(selected)
  const parts = halves(selected)
  const split = parts[0] !== parts[1]
  const pending = !live && !person && requests[selected]
  const current =
    remote?.items.filter((item) => item.fromDate.getTime() <= selected && item.toDate.getTime() >= selected) ?? []
  const window = remote?.windows.find((w) => w.date.getTime() === selected)
  const count = (status: 'Present' | 'On leave' | 'Weekly off') =>
    result
      ? result.totals[status === 'Present' ? 'present' : status === 'On leave' ? 'leave' : 'weeklyOff']
      : dates.reduce((sum, n) => sum + halves(n).filter((v) => v === status).length / 2, 0)
  const isToday = selected === today
  const canEdit = live
    ? window && Date.now() >= window.opensAt.getTime() && Date.now() < window.closesAt.getTime()
    : !person && selected < today && selected >= 8 && d.status !== 'Weekly off' && d.status !== 'On leave'
  // Only sample records infer hours from punch pairs. HRMS accounts for breaks and night shifts.
  function worked(n: number) {
    if (live) {
      const day = byDate.get(n)
      return day?.employed ? day.workedMinutes : 0
    }
    const { start, end } = read(n)
    const minutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3))
    return start && end ? Math.max(0, minutes(end) - minutes(start)) : 0
  }
  const sum = (days: number[]) => days.reduce((total, n) => total + worked(n), 0)
  const cycleMinutes = result?.totals.workedMinutes ?? sum(dates)
  const hoursLabel = (n: number) => {
    const value = worked(n)
    if (value) return duration(value)
    const item = read(n)
    if (item.start && !item.end && n === today) return 'In progress'
    return statusOf(n)
  }
  const weekIndex = Math.floor((lead + dates.indexOf(selected)) / 7)
  const weekStart = weekIndex * 7 - lead
  const week = dates.slice(Math.max(weekStart, 0), weekStart + 7)
  const peak = Math.max(1, ...week.map(worked))
  const statusOf = (n: number) =>
    !person &&
    (live
      ? remote?.items.some(
          (item) => item.status === 'PENDING' && item.fromDate.getTime() <= n && item.toDate.getTime() >= n,
        )
      : requests[n])
      ? 'Pending'
      : read(n).status
  const concerns = dates.filter(
    (n) =>
      statusOf(n) === 'Pending' ||
      halves(n).some(
        (v) => ['Absent', 'Missing punch', 'Half day'].includes(v) || (n < today && v === 'No punch'),
      ) ||
      (byDate.get(n)?.lateMinutes ?? 0) > 0 ||
      (byDate.get(n)?.earlyMinutes ?? 0) > 0,
  )
  const matches = filter ? dates.filter((n) => halves(n).includes(filter)) : []
  const missing = concerns.find((n) => statusOf(n) !== 'Pending' && halves(n).includes('Missing punch'))
  function chooseDate(n: number) {
    select(n)
    confirm(undefined)
    fail('')
  }
  const valid = (step: number) =>
    live
      ? step >= (live.work!.cycle.year === 2100 && live.work!.cycle.month === 12 ? 0 : -1) &&
        step <= live.work!.cycle.year * 12 + live.work!.cycle.month - 2020 * 12 - 1
      : step >= 0 && step <= 2
  async function withdraw(id: number) {
    if (saving) return
    if (confirmCancel !== id) return confirm(id)
    wait(true)
    try {
      await rpc.attendance.regularizations.cancel({ id })
      live!.refresh()
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Withdrawal failed')
      wait(false)
    }
  }
  return (
    <>
      <Columns left={<>
      <View style={[s.card, { backgroundColor: ink, gap: 9, paddingTop: 9 }]}>
        <View style={s.row}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.label, { color: accent }]}>Worked this cycle{result?.locked ? ' · Locked' : ''}</Text>
            <Text
              style={[s.big, { fontFamily: fonts.medium, fontSize: 35, color: paper }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {duration(cycleMinutes)}
            </Text>
            <Text style={[s.label, { color: paper }]}>
              {label(start)} – {label(finish)} · {date(finish).getUTCFullYear()}
            </Text>
          </View>
          <Tap
            label={
              concerns.length ? 'Next day to review' : dates.includes(today) ? 'Select today' : 'Select last date'
            }
            onPress={() => {
              const target =
                concerns.find((n) => n > selected) ?? concerns[0] ?? (dates.includes(today) ? today : finish)
              chooseDate(target)
              show(0)
              highlight(undefined)
            }}
          >
            <CycleDial
              accent={accent}
              marks={dates.map((n) => halves(n).map((v) => statuses[v]))}
              index={dates.indexOf(selected)}
              day={date(selected).getUTCDate()}
            />
          </Tap>
        </View>
        <View style={[s.row, { gap: 5 }]}>
          {(['Present', 'On leave', 'Weekly off'] as const).map((key, i) => (
            <Tap
              key={key}
              style={{ flex: 1 }}
              label={'Highlight ' + key}
              selected={filter === key}
              onPress={() => {
                const next = filter === key ? undefined : key
                highlight(next)
                show(0)
                const first = dates.find((n) => halves(n).includes(key))
                if (next && first !== undefined) chooseDate(first)
              }}
            >
              <View
                style={{
                  borderRadius: 18,
                  paddingVertical: 8,
                  alignItems: 'center',
                  backgroundColor: filter === key ? accent : '#363734',
                  gap: 2,
                }}
              >
                <View style={s.inline}>
                  <View style={{ height: 8, width: 8, borderRadius: 4, backgroundColor: statuses[key] }} />
                  <Text style={[s.title, { color: filter === key ? ink : paper }]}>{count(key)}</Text>
                </View>
                <Text style={[s.label, { color: filter === key ? ink : paper }]}>{key}</Text>
              </View>
            </Tap>
          ))}
        </View>
      </View>
      <Segments
        items={['Calendar', 'Week', concerns.length ? 'Review (' + concerns.length + ')' : 'Review']}
        index={view}
        select={(i) => {
          highlight(undefined)
          show(i)
        }}
        tint={tint}
      />
      <PageSwap page={view}>
        {view === 0 ? (
          <View style={[s.card, { paddingHorizontal: 11, paddingTop: 9 }]}>
            <View style={s.row}>
              {[1, 0, -1].map((step) =>
                step === 0 ? (
                  <Text key="month" style={s.title}>
                    {result
                      ? new Date(Date.UTC(result.year, result.month - 1, 1)).toLocaleDateString('en-GB', {
                          month: 'long',
                          year: 'numeric',
                          timeZone: 'UTC',
                        })
                      : ['December', 'November', 'October'][cycle] + ' 2026'}
                  </Text>
                ) : (
                  <Tap
                    key={step}
                    label={step === 1 ? 'Previous cycle' : 'Next cycle'}
                    onPress={() => {
                      if (valid(cycle + step)) move(cycle + step)
                    }}
                  >
                    <View style={[s.round, { backgroundColor: paper, opacity: !valid(cycle + step) ? 0.25 : 1 }]}>
                      {step === 1 ? <ChevronLeft color={ink} size={18} /> : <ChevronRight color={ink} size={18} />}
                    </View>
                  </Tap>
                ),
              )}
            </View>
            {filter && (
              <Tap label="Clear attendance filter" onPress={() => highlight(undefined)}>
                <View style={[s.row, { padding: 11, borderRadius: 15, backgroundColor: soft }]}>
                  <Text style={s.body}>
                    {filter} · {matches.length} matching dates
                  </Text>
                  <X size={16} color={ink} />
                </View>
              </Tap>
            )}
            <View style={{ overflow: 'hidden' }}>
              <View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {weekday.map((w) => (
                    <Text key={w} style={[s.label, { width: '14.2857%', textAlign: 'center', marginBottom: 6 }]}>
                      {w}
                    </Text>
                  ))}
                  {lead > 0 && <View style={{ width: ((100 * lead) / 7 + '%') as `${number}%` }} />}
                  {dates.map((n) => {
                    const status = statusOf(n)
                    const chosen = selected === n
                    return (
                      <Tap
                        key={n}
                        style={{ width: '14.2857%' }}
                        label={
                          label(n) + ' · ' + describe(n) + (status === 'Pending' ? ' · Pending correction' : '')
                        }
                        selected={chosen}
                        onPress={() => {
                          if (filter && !matches.includes(n)) highlight(undefined)
                          chooseDate(n)
                        }}
                      >
                        <View style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
                          <View
                            style={{
                              width: '96%',
                              maxWidth: 48,
                              height: 41,
                              borderRadius: 14,
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 3,
                              backgroundColor: chosen
                                ? accent
                                : matches.includes(n)
                                  ? soft
                                  : n === today
                                    ? soft
                                    : status === 'Missing punch'
                                      ? '#FFF0E7'
                                      : status === 'On leave'
                                        ? '#F3EEF9'
                                        : status === 'Weekly off'
                                          ? paper
                                          : status === 'Pending'
                                            ? soft
                                            : '#FAF9F6',
                            }}
                          >
                            <Text
                              style={[
                                s.body,
                                {
                                  color: n > today ? '#96938C' : ink,
                                  fontFamily: chosen ? fonts.heavy : fonts.medium,
                                },
                              ]}
                            >
                              {date(n).getUTCDate()}
                            </Text>
                            {marks(n)}
                          </View>
                        </View>
                      </Tap>
                    )
                  })}
                </View>
              </View>
            </View>
            <Rise key={'summary' + selected}>
              <View style={{ backgroundColor: ink, borderRadius: 19, padding: 12, gap: 8 }}>
                <View style={s.row}>
                  <Text style={[s.body, { color: accent }]}>
                    {label(selected)}
                    {worked(selected) ? ' · ' + duration(worked(selected)) : ''}
                  </Text>
                  <Text style={[s.label, { color: paper }]}>{[d.start, d.end].filter(Boolean).join(' – ')}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 3 }}>
                  {(split ? parts : [parts[0]]).map((v, i) => (
                    <View key={i} style={{ flex: 1, gap: 5 }}>
                      <View
                        style={{
                          height: 5,
                          borderRadius: 4,
                          backgroundColor: v === 'Scheduled' ? '#656560' : statuses[v],
                        }}
                      />
                      <Text style={[s.label, { color: paper }]}>
                        {split
                          ? i
                            ? 'Second half · '
                            : 'First half · '
                          : ['Present', 'On leave', 'Absent', 'Weekly off', 'On duty', 'Holiday'].includes(v)
                            ? 'Full day · '
                            : ''}
                        {v}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </Rise>
            <View style={{ gap: 6, paddingHorizontal: 4 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
                {(['Present', 'On leave', 'Weekly off', 'Absent', 'Pending', 'Holiday'] as const).map((v) => (
                  <View key={v} style={[s.inline, { gap: 4 }]}>
                    <View style={{ height: 8, width: 8, borderRadius: 5, backgroundColor: statuses[v] }} />
                    <Text style={s.label}>
                      {v === 'Absent' ? 'Absent / punch issue' : v === 'Holiday' ? 'Holiday / duty' : v}
                    </Text>
                  </View>
                ))}
              </View>
              <Text style={s.label}>Full day ━ · Split bars read first half, then second</Text>
            </View>
            {missing !== undefined && selected !== missing && (
              <Tap label="Fix missing punch" onPress={() => chooseDate(missing)}>
                <View style={[s.row, { padding: 11, backgroundColor: '#FFF0E7', borderRadius: 16 }]}>
                  <Text style={[s.body, { color: '#943A16' }]}>{label(missing)} · Missing punch</Text>
                  <ChevronRight size={17} color="#943A16" />
                </View>
              </Tap>
            )}
          </View>
        ) : view === 1 ? (
          <View style={s.card}>
            <View style={s.row}>
              {[-1, 0, 1].map((step) => {
                if (!step)
                  return (
                    <Text key={0} style={s.body}>
                      {label(week[0])} – {label(week[week.length - 1])}
                    </Text>
                  )
                const next = dates[step < 0 ? weekStart - 1 : weekStart + 7]
                const Icon = step < 0 ? ChevronLeft : ChevronRight
                return next === undefined ? (
                  <View key={step} style={[s.round, { backgroundColor: paper }]}>
                    <Icon size={18} color="#BBB9B0" />
                  </View>
                ) : (
                  <Tap
                    key={step}
                    label={step < 0 ? 'Previous week' : 'Next week'}
                    onPress={() => chooseDate(next)}
                  >
                    <View style={[s.round, { backgroundColor: paper }]}>
                      <Icon size={18} color={ink} />
                    </View>
                  </Tap>
                )
              })}
            </View>
            <PageSwap page={weekIndex}>
              <View style={s.row}>
                <View>
                  <Text style={s.label}>Hours this week</Text>
                  <Text style={s.big}>{duration(sum(week))}</Text>
                </View>
                <View style={{ backgroundColor: soft, borderRadius: 20, padding: 10, flexShrink: 1 }}>
                  <Text style={[s.label, { color: deep }]}>
                    {label(selected)}
                    {worked(selected) ? ' · ' + duration(worked(selected)) : ''}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row' }}>
                {weekday.map((name, i) => {
                  const n = dates[weekStart + i]
                  if (n === undefined) return <View key={name} style={{ flex: 1 }} />
                  const value = worked(n)
                  return (
                    <Tap
                      key={name}
                      label={label(n) + ' · ' + describe(n) + ' · ' + hoursLabel(n)}
                      selected={selected === n}
                      style={{ flex: 1 }}
                      onPress={() => chooseDate(n)}
                    >
                      <View style={{ alignItems: 'center', gap: 5 }}>
                        <View
                          style={{
                            height: 82,
                            width: 11,
                            borderRadius: 9,
                            backgroundColor: '#F0EEE7',
                            justifyContent: 'flex-end',
                          }}
                        >
                          <View
                            style={{
                              height: value ? Math.max(4, (82 * value) / peak) : 0,
                              borderRadius: 9,
                              backgroundColor: n === selected ? accent : ink,
                            }}
                          />
                        </View>
                        <Text style={s.label}>{name}</Text>
                        {marks(n)}
                        <View
                          style={{
                            width: 30,
                            height: 30,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 16,
                            backgroundColor: n === selected ? accent : paper,
                          }}
                        >
                          <Text style={s.body}>{date(n).getUTCDate()}</Text>
                        </View>
                      </View>
                    </Tap>
                  )
                })}
              </View>
            </PageSwap>
          </View>
        ) : (
          <View style={s.card}>
            <Text style={s.title}>Days to review</Text>
            {!concerns.length && <Text style={s.label}>No exceptions or pending corrections this cycle.</Text>}
            {concerns.map((n) => {
              const item = byDate.get(n)
              const status = statusOf(n)
              return (
                <Tap
                  key={n}
                  label={'Review ' + label(n)}
                  onPress={() => {
                    chooseDate(n)
                    show(1)
                  }}
                >
                  <View style={[s.row, s.rule, { paddingBottom: 7 }]}>
                    <View style={[s.round, { backgroundColor: soft }]}>
                      <Text style={s.body}>{date(n).getUTCDate()}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 3, marginHorizontal: 5 }}>
                      <Text style={s.body}>
                        {status === 'Pending'
                          ? 'Pending correction'
                          : item?.lateMinutes
                            ? 'Late arrival'
                            : item?.earlyMinutes
                              ? 'Early departure'
                              : describe(n)}
                      </Text>
                      <Text style={s.label}>
                        {[
                          label(n),
                          item?.lateMinutes ? item.lateMinutes + 'm late' : '',
                          item?.earlyMinutes ? item.earlyMinutes + 'm early' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                    <ChevronRight color={ink} size={17} />
                  </View>
                </Tap>
              )
            })}
          </View>
        )}
      </PageSwap>
      </>} right={<>
      {(view !== 2 || beside) && (
        <Rise key={selected + ':' + !!pending}>
          <View style={s.card}>
            <View style={s.row}>
              <Text style={s.title}>
                {isToday ? 'Today' : weekday[(date(selected).getUTCDay() + 6) % 7]}, {label(selected)}
              </Text>
              <Text style={[s.label, { color: deep }]}>{pending ? 'Pending review' : d.status}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 7 }}>
              {(halves(selected)[0] === halves(selected)[1] && new Set(row?.covers.map((c) => c.label)).size <= 1
                ? [d.status]
                : halves(selected)
              ).map((value, i, list) => {
                const cover = row?.covers.find((c) => list.length === 1 || c.half === (i ? 'SECOND' : 'FIRST'))
                return (
                  <View key={i} style={{ flex: 1, gap: 4, padding: 12, borderRadius: 16, backgroundColor: paper }}>
                    <View style={[s.inline, { gap: 6 }]}>
                      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: statuses[value] }} />
                      <Text style={s.label}>
                        {list.length === 1
                          ? [
                              'In progress',
                              'Not in yet',
                              'No punch',
                              'Recorded',
                              'Leave pending',
                              'Unavailable',
                              'Half day',
                            ].includes(value)
                            ? 'Day status'
                            : 'Full day'
                          : i
                            ? 'Second half'
                            : 'First half'}
                      </Text>
                    </View>
                    <Text style={s.body}>{value}</Text>
                    {cover && cover.label !== value && <Text style={s.label}>{cover.label}</Text>}
                  </View>
                )
              })}
            </View>
            {d.status !== 'Weekly off' && (
              <>
                <View style={s.inline}>
                  <Clock3 size={15} color={ink} />
                  <Text style={s.label}>
                    {live
                      ? (row?.shift?.name ?? words(row?.planned ?? 'Unavailable'))
                      : 'General shift · 09:00 – 18:00'}
                  </Text>
                </View>
                {selected <= today && (
                  <View style={s.row}>
                    {[d.start, d.end].map((v, i) => (
                      <View
                        key={i}
                        style={{ backgroundColor: paper, borderRadius: 17, padding: 13, flex: 1, gap: 3 }}
                      >
                        <Text style={s.label}>{i ? 'Punch Out' : 'Punch In'}</Text>
                        <Text style={s.title}>{v ?? '—'}</Text>
                        {!live && v && (
                          <Text style={s.label}>
                            {isToday && !person ? (i ? day?.last : day?.first)?.source : 'Biometric'}
                          </Text>
                        )}
                      </View>
                    ))}
                  </View>
                )}
              </>
            )}
            {day && !person && isToday && (
              <>
                <Text style={s.label}>
                  {day.locked ? 'Attendance locked' : (day.mobileSite?.name ?? 'Biometric only')}
                  {day.last ? ' · Awaiting calculation' : ''}
                </Text>
                {action(day) && (
                  <Tap label={'Attendance ' + action(day)} onPress={punch}>
                    <View style={[s.button, { backgroundColor: accent }]}>
                      <Text style={s.body}>{action(day)}</Text>
                    </View>
                  </Tap>
                )}
              </>
            )}
            {day && !person && isToday && !day.locked && (
              <Text style={s.label}>Time corrections open after the shift ends.</Text>
            )}
            {selected <= today && (worked(selected) > 0 || !!row?.punchCount) && (
              <View style={[s.row, s.rule]}>
                <Text style={s.body}>Worked</Text>
                <Text style={s.body}>
                  {duration(worked(selected))}
                  {row ? ' · ' + row.punchCount + (row.punchCount === 1 ? ' punch' : ' punches') : ''}
                </Text>
              </View>
            )}
            {!!row?.lateMinutes && <Text style={s.label}>Late arrival · {duration(row.lateMinutes)}</Text>}
            {!!row?.earlyMinutes && <Text style={s.label}>Early departure · {duration(row.earlyMinutes)}</Text>}
            {row?.firstHalf && row.secondHalf && row.firstHalf !== row.secondHalf && (
              <Text style={s.body}>
                First half · {words(row.firstHalf)}
                {'\n'}Second half · {words(row.secondHalf)}
              </Text>
            )}

            {row?.correction && <Text style={s.body}>Correction · {row.correction.reason}</Text>}
            {canEdit && window && (
              <Text style={s.label}>Corrections close {window.closesAt.toLocaleString()}</Text>
            )}
            {!!row?.note && <Text style={s.label}>{row.note}</Text>}
            {live && !person && isToday && live.button && (
              <Tap label={'Attendance ' + live.button} onPress={live.ask}>
                <View style={[s.button, { backgroundColor: accent }]}>
                  <Text style={s.body}>{live.button}</Text>
                </View>
              </Tap>
            )}
            {current.map((item) => (
              <View key={item.id} style={s.rule}>
                <Text style={s.body}>
                  {item.kind === 'ON_DUTY' ? 'On duty' : 'Regularization'} ·{' '}
                  {item.fromTime && item.toTime
                    ? item.fromTime + ' – ' + item.toTime
                    : words(item.portion ?? 'FULL_DAY')}{' '}
                  · {words(item.status)}
                </Text>
                <Text style={s.label}>{item.reason}</Text>
                {item.status === 'PENDING' && (
                  <Tap label="Withdraw request" onPress={() => withdraw(item.id)}>
                    <View style={s.button}>
                      <Text style={s.body}>
                        {confirmCancel === item.id ? 'Confirm withdrawal' : 'Withdraw request'}
                      </Text>
                    </View>
                  </Tap>
                )}
              </View>
            ))}
            {!!failure && <Text style={s.label}>{failure}</Text>}
            {pending ? (
              <View style={[s.rule, { gap: 9 }]}>
                <Text style={s.body}>
                  {pending.kind} · {pending.start} – {pending.end}
                </Text>
                <Text style={s.label}>{pending.reason}</Text>
                <Tap
                  label="Withdraw request"
                  onPress={() => {
                    const next = { ...requests }
                    delete next[selected]
                    update(next)
                  }}
                >
                  <View style={[s.button, { backgroundColor: paper }]}>
                    <Text style={s.body}>Withdraw request</Text>
                  </View>
                </Tap>
              </View>
            ) : canEdit ? (
              <Tap label="Regularise time" onPress={() => edit(true)}>
                <View style={[s.button, { backgroundColor: accent }]}>
                  <Text style={s.body}>Regularise time</Text>
                  <ArrowRight size={17} color={ink} />
                </View>
              </Tap>
            ) : (
              !person &&
              (live ? !!window : selected < 8) &&
              d.status === 'Present' && (
                <Text style={s.label}>
                  {window && Date.now() < window.opensAt.getTime()
                    ? 'Opens ' + window.opensAt.toLocaleString()
                    : 'Correction window closed'}
                </Text>
              )
            )}
          </View>
        </Rise>
      )}
      {!live && !person && (
        <Tap label="Preview settings" onPress={settings}>
          <View style={s.button}>
            <SlidersHorizontal size={15} color={ink} />
            <Text style={s.label}>Try another attendance scenario</Text>
          </View>
        </Tap>
      )}
      </>} />
      {editing && (
        <TimeRequest
          liveDate={live ? date(selected) : undefined}
          onSent={live?.refresh}
          dateTitle={label(selected)}
          original={d}
          close={() => edit(false)}
          tint={tint}
          save={(r) => {
            update({ ...requests, [selected]: r })
            edit(false)
            feedback(true)
          }}
        />
      )}
    </>
  )
}

export function TimeRequest({
  liveDate,
  onSent,
  dateTitle,
  original,
  close,
  save,
  tint,
}: {
  liveDate?: Date
  onSent?: () => void
  dateTitle: string
  original: Pick<Entry, 'start' | 'end'>
  close: () => void
  save: (r: Correction) => void
  tint: Tint
}) {
  const late = !liveDate && original.start && original.start > '09:00' && original.start < '18:00'
  const [start, from] = useState(late ? '09:00' : '')
  const [end, to] = useState(
    late && original.start
      ? time(Math.min(1080, Number(original.start.slice(0, 2)) * 60 + Number(original.start.slice(3)) + 1) * 60)
      : '',
  )
  const [reason, why] = useState('')
  const [kind, choose] = useState('Time gap')
  const [error, warn] = useState('')
  const [accent, soft] = tints[tint]
  const { bottom, top } = useSafeAreaInsets()
  const { side, tallest } = useSheet(600)
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/
  const minutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3))
  const diff = minutes(end) - minutes(start)
  const ok = valid.test(start) && valid.test(end) && diff > 0
  const lock = useRef(false)
  const [busy, wait] = useState(false)
  // Signed in: a request is one day and the time asked to count (the user, 2026-12-16 - was the whole day or a half).
  // The server offers the time to start with (what the day lacks) and says what the day would become with the time typed.
  const [facts, know] = useState<Awaited<ReturnType<typeof rpc.attendance.regularizations.preview>> | null>(null)
  const [outcome, tell] = useState('')
  // the colleagues to copy on the first approver's e-mail (the user, 2026-12-17): their employee codes, at most 5
  const [copies, copy] = useState('')
  const cc = [...new Set(copies.toUpperCase().split(/[\s,;]+/).filter(Boolean))]
  const stamp = liveDate?.getTime()
  useEffect(() => {
    if (stamp === undefined) return
    let alive = true
    rpc.attendance.regularizations
      .preview({ date: new Date(stamp) })
      .then((found) => {
        if (!alive) return
        know(found)
        from((current) => current || found.suggested.fromTime)
        to((current) => current || found.suggested.toTime)
      })
      .catch((e) => {
        if (alive) warn(e instanceof Error ? e.message : 'This day cannot be regularized now.')
      })
    return () => {
      alive = false
    }
  }, [stamp])
  const live = kind === 'On duty' ? ('ON_DUTY' as const) : ('MISSED_PUNCH' as const)
  useEffect(() => {
    if (stamp === undefined || !valid.test(start) || !valid.test(end)) return
    let alive = true
    tell('')
    rpc.attendance.regularizations
      .preview({ date: new Date(stamp), kind: live, fromTime: start, toTime: end })
      .then((found) => {
        if (alive && found.result)
          tell(
            'With this time · first half ' +
              words(found.result.firstHalf).toLowerCase() +
              ', second half ' +
              words(found.result.secondHalf).toLowerCase(),
          )
      })
      .catch((e) => {
        if (alive) tell(e instanceof Error ? e.message : '')
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, start, end, live])
  async function submit() {
    if (liveDate) {
      if (lock.current) return
      if (reason.trim().length < 5) return warn('Please enter a reason of at least five characters.')
      lock.current = true
      wait(true)
      try {
        if (!valid.test(start) || !valid.test(end)) {
          lock.current = false
          wait(false)
          return warn('Enter both times as 24-hour HH:MM.')
        }
        if (cc.length > 5) {
          lock.current = false
          wait(false)
          return warn('At most 5 people can be copied.')
        }
        await rpc.attendance.regularizations.create({
          kind: live,
          date: liveDate,
          fromTime: start,
          toTime: end,
          reason: reason.trim(),
          ...(cc.length ? { cc } : {}),
        })
        feedback(true)
        close()
        onSent?.()
      } catch (e) {
        warn(e instanceof Error ? e.message : 'Check your requests before trying again.')
        lock.current = false
        wait(false)
      }
      return
    }
    if (!ok) return warn('Enter valid 24-hour times. Out must be later than In.')
    if (!liveDate && (start < '09:00' || end > '18:00'))
      return warn('Choose an interval inside the 09:00 – 18:00 shift.')
    if (kind === 'Time gap' && original.start && original.end && start >= original.start && end <= original.end)
      return warn('That interval is already covered by recorded punches.')
    if (reason.trim().length < 5) return warn('Please enter a reason of at least five characters.')
    save({ start, end, reason: reason.trim(), kind })
  }
  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={() => {
        if (!busy) close()
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#15161365', paddingTop: top + 12, ...side }}
      >
        <ScrollView
          style={{ maxHeight: tallest, flexGrow: 0, backgroundColor: 'white', borderTopLeftRadius: 28, borderTopRightRadius: 28 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 20, paddingBottom: bottom + 22, gap: 15 }}
        >
          <View style={s.row}>
            <Text style={s.title}>Regularise · {dateTitle}</Text>
            <Tap
              label="Cancel correction"
              onPress={() => {
                if (!busy) close()
              }}
            >
              <View style={[s.round, { backgroundColor: paper }]}>
                <X size={18} color={ink} />
              </View>
            </Tap>
          </View>
          <View style={s.row}>
            {['Time gap', 'On duty'].map((k) => (
              <Tap
                key={k}
                style={{ flex: 1 }}
                selected={kind === k}
                label={liveDate && k === 'Time gap' ? 'Regularization' : k}
                onPress={() => {
                  if (!busy) choose(k)
                }}
              >
                <View style={[s.button, { backgroundColor: kind === k ? accent : paper }]}>
                  <Text style={s.body}>{liveDate && k === 'Time gap' ? 'Regularization' : k}</Text>
                </View>
              </Tap>
            ))}
          </View>
          <Text style={s.label}>
            {!liveDate ? 'Shift 09:00 – 18:00 · ' : facts ? 'Shift '+facts.shift.start+' – '+facts.shift.end+' · ' : ''}Recorded {(liveDate&&facts ? facts.punched.inAt : original.start) ?? '—'} → {(liveDate&&facts ? facts.punched.outAt : original.end) ?? '—'} /
            Local time, 24h
          </Text>
          <View style={s.row}>
            {[start, end].map((value, i) => (
              <View key={i} style={{ flex: 1, gap: 6 }}>
                <Text style={s.body}>{i ? 'Until' : 'From'}</Text>
                <TextInput
                  style={[s.field, { fontSize: 25, backgroundColor: soft }]}
                  value={value}
                  selectTextOnFocus
                  maxLength={5}
                  keyboardType="number-pad"
                  placeholder="HH:MM"
                  placeholderTextColor="#797971"
                  accessibilityLabel={i ? 'Until' : 'From'}
                  onChangeText={(v) => {
                    const digits = v.replace(/\D/g, '').slice(0, 4)
                    const formatted = digits.length > 2 ? digits.slice(0, 2) + ':' + digits.slice(2) : digits
                    if (i) to(formatted)
                    else from(formatted)
                    warn('')
                  }}
                />
              </View>
            ))}
          </View>
          {ok && <Text style={s.body}>Requested interval · {diff} min</Text>}
          {!!liveDate && !!outcome && <Text style={s.label}>{outcome}</Text>}
          {!!liveDate && !!facts && (()=>{const route=facts.approvers[live];return <Text style={s.label}>{route===null?'These requests are switched off. Contact HR.':'Goes to '+route.map(r=>r.approver?r.approver.name:r.who).join(', then ')+' for approval.'}</Text>})()}
          {!!liveDate && <TextInput
            editable={!busy}
            autoCapitalize="characters"
            maxLength={80}
            style={s.field}
            placeholder="CC: employee codes, optional (e.g. RML012345, RML000123)"
            placeholderTextColor="#797971"
            accessibilityLabel="Employee codes to copy on the request e-mail, optional"
            value={copies}
            onChangeText={(v)=>{copy(v);warn('')}}
          />}
          <TextInput
            editable={!busy}
            multiline
            maxLength={500}
            style={[s.field, { minHeight: 84, textAlignVertical: 'top' }]}
            placeholder="Reason for the correction"
            accessibilityLabel="Reason"
            value={reason}
            onChangeText={(v) => {
              why(v)
              warn('')
            }}
          />
          {!!error && (
            <Text accessibilityRole="alert" style={[s.body, { color: '#A83F21' }]}>
              {error}
            </Text>
          )}
          <Text style={s.label}>
            {liveDate
              ? 'Once approved this time joins your punches and the day is judged again. Recorded punches stay unchanged.'
              : 'Only this interval is requested. Your punches stay unchanged.'}
          </Text>
          <Tap
            label={liveDate ? (busy ? 'Submitting…' : 'Submit request') : 'Submit demo request'}
            onPress={submit}
          >
            <View style={[s.button, { backgroundColor: ink }]}>
              <Text style={[s.body, { color: 'white' }]}>
                {liveDate ? (busy ? 'Submitting…' : 'Submit request') : 'Submit demo request'}
              </Text>
            </View>
          </Tap>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  )
}
