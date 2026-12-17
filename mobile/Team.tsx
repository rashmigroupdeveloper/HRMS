import { rpc } from './hrms'
import { useRead, Loading, words, type LiveData } from './Live'
import { useState, useEffect, useRef } from 'react'
import { Animated, Text, TextInput, View } from 'react-native'
import { ChevronRight, Search, X } from 'lucide-react-native'
import { PageSwap, Rise, Tap, useReduced } from './Motion'
import { Segments, ui as s } from './Workspace'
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
}: {
  tint: Tint
  live?: LiveData
  active: boolean
  inspect: (p?: Person) => void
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
  const initials = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((v) => v[0])
      .join('')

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
    ? (board?.items.map((r) => ({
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
      })) ?? [])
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
              {list.map((p) => {
                const i = statuses.indexOf(p.status)
                return (
                  <Tap key={p.code ?? p.name} label={p.name} onPress={() => inspect(p)}>
                    <View style={[s.row, s.rule, { paddingBottom: 4 }]}>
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
