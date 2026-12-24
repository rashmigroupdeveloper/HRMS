import { rpc } from './hrms'
import { Bar, useRead, Loading, words, type LiveData } from './Live'
import { useState, useEffect, useRef } from 'react'
import { Animated, Text, TextInput, View } from 'react-native'
import { ChevronRight, Search, X } from 'lucide-react-native'
import { PageSwap, Pop, Rise, Tap, useReduced } from './Motion'
import { Segments, chosen, ui as s } from './Workspace'
import { Calendar, type Member } from './Calendar'
import { ink, tints, type Tint } from './theme'
import type { Day } from './attendance'

const samplePeople: (Member & { role: string; manager?: string })[] = [
  { name: 'Maya Roy', role: 'Product design', status: 'At work', start: '08:54' },
  { name: 'Kabir Sen', role: 'Engineering', status: 'At work', start: '09:06' },
  { name: 'Isha Jain', role: 'Quality assurance', status: 'On duty' },
  { name: 'Arun Das', role: 'IT support', status: 'At work', start: '09:01' },
  { name: 'Tara Ghosh', manager: 'Maya Roy', role: 'UI designer', status: 'At work', start: '09:03' },
  { name: 'Dev Rao', manager: 'Kabir Sen', role: 'Mobile developer', status: 'At work', start: '08:49' },
  { name: 'Meera Shah', manager: 'Kabir Sen', role: 'Web developer', status: 'On leave' },
  { name: 'Anil Dey', manager: 'Isha Jain', role: 'QA analyst', status: 'At work', start: '09:04' },
  { name: 'Pari Bose', manager: 'Maya Roy', role: 'UX researcher', status: 'At work', start: '09:02' },
  { name: 'Ravi Saha', manager: 'Arun Das', role: 'IT support', status: 'At work', start: '08:57' },
  { name: 'Neel Ray', manager: 'Dev Rao', role: 'Developer', status: 'At work', start: '09:05' },
]
const sampleStatuses = ['At work', 'On leave', 'On duty'] as const
const colors = ['#317355', '#96567C', '#386792']
export type Person = (typeof samplePeople)[number]
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
type BoardRow = Awaited<ReturnType<typeof rpc.attendance.days.board>>['items'][number]
const personOf = (r: BoardRow): Person => ({
  name: r.name,
  code: r.employeeCode,
  role: [r.employeeCode, r.designation].filter(Boolean).join(' · '),
  start: r.inAt ?? undefined,
  status:
    r.state === 'IN'
      ? 'Punched in'
      : r.state === 'LEAVE'
        ? 'On leave'
        : r.state === 'ON_DUTY'
          ? 'On duty'
          : r.state === 'MISSED_PUNCH'
            ? 'Missing punch'
            : words(r.state),
})
const clock = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
const away = ['not in', 'absent', 'missing punch', 'on leave', 'on duty']
// Beside the team list on a wide screen: when people came in, and who is not here.
export function TeamToday({ live, tint, inspect }: { live?: LiveData; tint: Tint; inspect: (p: Person) => void }) {
  const [accent, soft, , , deep] = tints[tint]
  const today = live?.work?.overview.today.date
  const { data, error } = useRead(today ? 'today' + today.getTime() : null, () =>
    rpc.attendance.days.board({ scope: 'TEAM', date: today!, page: 1, pageSize: 200 }),
  )
  const people = live ? data?.items.map(personOf) : samplePeople
  if (error) return <Text style={s.label}>{error}</Text>
  const came = (people ?? [])
    .flatMap((p) => (p.start && /^\d\d:\d\d/.test(p.start) ? [{ p, at: +p.start.slice(0, 2) * 60 + +p.start.slice(3, 5) }] : []))
    .sort((a, b) => a.at - b.at)
  const first = came[0]?.at ?? 0,
    last = came[came.length - 1]?.at ?? 0
  const step = [5, 10, 15, 30, 60, 120, 240].find((n) => Math.floor(last / n) - Math.floor(first / n) < 6) ?? 240
  const from = Math.floor(first / step)
  const slots = came.length
    ? Array.from({ length: Math.floor(last / step) - from + 1 }, (_, i) => came.filter((c) => Math.floor(c.at / step) === from + i))
    : []
  const missing = (people ?? [])
    .filter((p) => away.includes(p.status.toLowerCase()))
    .sort((a, b) => away.indexOf(a.status.toLowerCase()) - away.indexOf(b.status.toLowerCase()))
  return (
    <>
      <View style={s.card}>
        <View style={s.row}>
          <Text accessibilityRole="header" style={s.title}>Arrivals today</Text>
          {people ? <Text style={s.label}>{came.length} in</Text> : <Bar width={40} />}
        </View>
        {!people ? (
          <View style={[s.row, { alignItems: 'flex-end' }]}>
            {[54, 82, 110, 82, 54].map((height, i) => <Bar key={i} width={26} height={height} />)}
          </View>
        ) : !came.length ? (
          <Text style={s.label}>No punches yet.</Text>
        ) : (
          <>
            <View
              accessible
              accessibilityLabel={slots.map((list, i) => clock((from + i) * step) + ', ' + list.length).join('. ')}
              style={{ flexDirection: 'row', alignItems: 'flex-end' }}
            >
              {slots.map((list, i) => (
                <View key={i} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
                  {list.length > 4 && <Text style={s.label}>+{list.length - 4}</Text>}
                  {list.slice(0, 4).reverse().map(({ p }, n, shown) => (
                    <Pop key={p.code ?? p.name} delay={120 + i * 60 + (shown.length - n) * 45}>
                      <View style={[s.round, { width: 28, height: 28, backgroundColor: n % 2 ? accent : soft }]}>
                        <Text style={[s.label, { color: ink, letterSpacing: -0.4 }]}>{initials(p.name)}</Text>
                      </View>
                    </Pop>
                  ))}
                  <View style={{ height: 2, alignSelf: 'stretch', backgroundColor: '#EEEDE8', marginTop: 4 }} />
                  <Text style={s.label}>{clock((from + i) * step)}</Text>
                </View>
              ))}
            </View>
            <Text style={[s.label, { color: deep }]}>
              First in {clock(first)} · Latest {clock(last)}
            </Text>
          </>
        )}
      </View>
      <View style={[s.card, { gap: 8 }]}>
        <View style={s.row}>
          <Text accessibilityRole="header" style={s.title}>Away or not in</Text>
          {people ? <Text style={s.label}>{missing.length}</Text> : <Bar width={20} />}
        </View>
        {!people && [1, 2].map((n) => <Bar key={n} width={180} height={34} />)}
        {!!people && !missing.length && <Text style={s.label}>Everyone expected is in.</Text>}
        {missing.slice(0, 6).map((p, i) => (
          <Rise key={p.code ?? p.name} delay={i * 45}>
            <Tap label={p.name + ', ' + p.status} onPress={() => inspect(p)}>
              <View style={[s.row, s.rule, { minHeight: 52 }]}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={s.body}>{p.name}</Text>
                  <Text style={s.label}>{p.role}</Text>
                </View>
                <Text style={[s.label, { color: colors[['', 'on leave', 'on duty'].indexOf(p.status.toLowerCase())] ?? '#9B3C23' }]}>{p.status}</Text>
                <ChevronRight size={15} color={ink} />
              </View>
            </Tap>
          </Rise>
        ))}
        {missing.length > 6 && <Text style={s.label}>{missing.length - 6} more in the list</Text>}
      </View>
    </>
  )
}
export function Member({
  person,
  live,
  day,
  active,
  tint,
}: {
  person: Person
  live?: LiveData
  day?: Day
  active: boolean
  tint: Tint
}) {
  const [accent] = tints[tint]
  return (
    <>
      <Rise>
        <View style={[s.card, { backgroundColor: ink }]}>
          <Text style={[s.title, { color: 'white' }]}>{person.name}</Text>
          <Text style={[s.label, { color: accent }]}>
            {person.role}
            {!live ? ' · Reports to ' + (person.manager ?? 'you') : ''}
          </Text>
        </View>
      </Rise>
      <Calendar
        live={live}
        day={day}
        active={active}
        tint={tint}
        person={person}
        requests={{}}
        update={() => {}}
        settings={() => {}}
        punch={() => {}}
      />
    </>
  )
}
export function Team({
  tint,
  live,
  active,
  inspect,
  selected,
}: {
  tint: Tint
  live?: LiveData
  active: boolean
  inspect: (p?: Person) => void
  selected?: Person
}) {
  const [scope, setScope] = useState(0)
  const [query, search] = useState('')
  const [status, filter] = useState(-1)
  const [track, measure] = useState(0)
  const cursor = useRef(new Animated.Value(0)).current
  const emphasis = useRef(new Animated.Value(0)).current
  const reduced = useReduced()
  useEffect(() => {
    if (reduced || !active) {
      cursor.setValue(Math.max(0, status))
      emphasis.setValue(status < 0 ? 0 : 1)
      return
    }
    const animation = Animated.parallel([
      ...(status < 0
        ? []
        : [
            Animated.spring(cursor, {
              toValue: status,
              damping: 25,
              stiffness: 290,
              mass: 0.8,
              useNativeDriver: true,
            }),
          ]),
      Animated.timing(emphasis, { toValue: status < 0 ? 0 : 1, duration: 165, useNativeDriver: true }),
    ])
    animation.start()
    return () => animation.stop()
  }, [status, reduced, active, cursor, emphasis])

  const [accent, soft] = tints[tint]
  const [page, turn] = useState(1)
  const [term, apply] = useState('')
  const [rev, retry] = useState(0)
  useEffect(() => {
    const id = setTimeout(() => {
      turn(1)
      apply(query.trim())
    }, 250)
    return () => clearTimeout(id)
  }, [query])
  const today = live?.work?.overview.today.date
  const statuses: readonly string[] = live ? ['Punched in', 'On leave', 'On duty'] : sampleStatuses
  const { data: board, error } = useRead(live ? JSON.stringify([scope, page, status, term, rev]) : null, () =>
    rpc.attendance.days.board({
      scope: scope ? 'DIRECT' : 'TEAM',
      date: today!,
      search: term || undefined,
      page,
      pageSize: 40,
      state: status < 0 ? undefined : (['IN', 'LEAVE', 'ON_DUTY'] as const)[status],
    }),
  )
  const group: Person[] = live
    ? (board?.items.map(personOf) ?? [])
    : samplePeople.filter((p) => !scope || !p.manager)
  const list = live
    ? group
    : group.filter(
        (p) =>
          (status < 0 || p.status === statuses[status]) &&
          [p.name, p.role, p.manager].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
      )
  const count = live ? board?.summary.total : group.length
  return (
    <>
      <View style={[s.card, { backgroundColor: ink, gap: 13, padding: 14 }]}>
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={[s.label, { color: accent }]}>
              {scope ? 'Direct reports' : 'Full team'} ·{' '}
              {today
                ? today.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
                : '15 Dec'}
            </Text>
            <Text style={[s.big, { color: 'white', fontSize: 30 }]}>
              {count ?? '—'} {count === 1 ? 'person' : 'people'}
            </Text>
          </View>
          <View style={{ width: 132, height: 77 }}>
            {list.slice(0, 3).map((member, i) => (
              <View
                key={member.code ?? member.name}
                style={{ position: 'absolute', left: i * 43, top: [22, 0, 23][i] }}
              >
                <Rise delay={i * 45}>
                  <Tap label={'Calendar for ' + member.name} onPress={() => inspect(member)}>
                    <View
                      style={[s.round, { height: 46, width: 46, backgroundColor: [soft, accent, 'white'][i] }]}
                    >
                      <Text style={s.body}>{initials(member.name)}</Text>
                      <View
                        style={{
                          position: 'absolute',
                          right: 0,
                          bottom: 0,
                          width: 14,
                          height: 14,
                          borderRadius: 8,
                          backgroundColor: colors[statuses.indexOf(member.status)] ?? '#ACAFA7',
                          borderColor: ink,
                          borderWidth: 2,
                        }}
                      />
                    </View>
                  </Tap>
                </Rise>
              </View>
            ))}
          </View>
        </View>
        <View
          style={[s.row, { backgroundColor: '#353634', borderRadius: 18, padding: 4, gap: 0 }]}
          onLayout={(e) => measure(e.nativeEvent.layout.width - 8)}
        >
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 4,
              bottom: 4,
              left: 4,
              width: track / 3,
              borderRadius: 15,
              backgroundColor: accent,
              transform: [{ translateX: Animated.multiply(cursor, track / 3) }, { scale: emphasis }],
              opacity: emphasis,
            }}
          />
          {statuses.map((name, i) => (
            <Tap
              key={name}
              style={{ flex: 1 }}
              selected={status === i}
              label={name}
              onPress={() => {
                turn(1)
                filter(status === i ? -1 : i)
              }}
            >
              <View style={{ alignItems: 'center', gap: 2, paddingVertical: 8 }}>
                <Text style={[s.title, { fontSize: 22, color: status === i ? ink : accent }]}>
                  {live
                    ? board
                      ? [board.summary.in, board.summary.leave, board.summary.onDuty][i]
                      : '—'
                    : group.filter((p) => p.status === name).length}
                </Text>
                <Text style={[s.label, { color: status === i ? ink : 'white' }]}>{name}</Text>
              </View>
            </Tap>
          ))}
        </View>
      </View>
      <Segments
        items={['Full team', 'Direct reports']}
        index={scope}
        select={(i) => {
          setScope(i)
          turn(1)
          filter(-1)
        }}
        tint={tint}
      />
      <View style={[s.inline, { backgroundColor: 'white', borderRadius: 22, paddingHorizontal: 14 }]}>
        <Search size={18} color={ink} />
        <TextInput
          value={query}
          onChangeText={search}
          style={[s.body, { height: 48, flex: 1 }]}
          placeholder={live ? 'Name or employee code' : 'Name, role or manager'}
          placeholderTextColor="#74746E"
          accessibilityLabel="Search team"
        />
        {!!query && (
          <Tap label="Clear search" onPress={() => search('')}>
            <View style={s.round}>
              <X size={18} color={ink} />
            </View>
          </Tap>
        )}
      </View>
      <PageSwap page={scope * 100000 + page}>
        {live && !board ? (
          <Loading screen="Team" tint={tint} error={error} retry={() => retry((v) => v + 1)} />
        ) : (
          <Rise key={scope + ':' + status}>
            <View style={s.card}>
              <View style={s.row}>
                <Text style={s.title}>{status < 0 ? 'Attendance' : statuses[status]}</Text>
                <Text style={s.label}>
                  {board ? (page - 1) * 40 + list.length : list.length} of {board?.total ?? group.length}
                </Text>
              </View>
              {!list.length && <Text style={s.label}>No matching members. Try another name or filter.</Text>}
              {list.map((p, n) => {
                const i = statuses.indexOf(p.status)
                return (
                  <Rise key={p.code ?? p.name} delay={Math.min(n, 7) * 40}>
                  <Tap label={p.name} onPress={() => inspect(p)}>
                    <View style={[s.row, s.rule, { paddingBottom: 4 }, !!selected && (selected.code ?? selected.name) === (p.code ?? p.name) && chosen(soft)]}>
                      <View
                        style={[
                          s.round,
                          { backgroundColor: [soft, '#EFE7F9', '#DDF0EA', '#FCE2D4'][group.indexOf(p) % 4] },
                        ]}
                      >
                        <Text style={s.body}>{initials(p.name)}</Text>
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={s.body}>{p.name}</Text>
                        <Text style={s.label}>{p.manager ? 'Via ' + p.manager : p.role}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        {p.start && <Text style={s.body}>{p.start}</Text>}
                        <Text style={[s.label, { color: colors[i] ?? ink }]}>{p.status}</Text>
                      </View>
                      <ChevronRight size={15} color={ink} />
                    </View>
                  </Tap>
                  </Rise>
                )
              })}
            </View>
          </Rise>
        )}
      </PageSwap>
      {board && board.total > 40 && (
        <View style={s.row}>
          {page > 1 && (
            <Tap label="Previous page" onPress={() => turn(page - 1)}>
              <View style={s.button}>
                <Text style={s.body}>Previous</Text>
              </View>
            </Tap>
          )}
          <Text style={s.label}>Page {page}</Text>
          {page * 40 < board.total && (
            <Tap label="Next page" onPress={() => turn(page + 1)}>
              <View style={s.button}>
                <Text style={s.body}>Next</Text>
              </View>
            </Tap>
          )}
        </View>
      )}
    </>
  )
}
