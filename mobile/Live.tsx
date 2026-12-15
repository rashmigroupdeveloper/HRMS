import { useEffect, useRef, useState } from 'react'
import {
  Animated,
  AppState,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Location from 'expo-location'
import {
  CalendarDays,
  Users,
  Wallet,
  Palmtree,
  FileText,
  Inbox,
  Eye,
  EyeOff,
  ChevronRight,
  Palette,
  ChevronLeft,
} from 'lucide-react-native'
import { login, rpc, configured, type Me, type Overview, type Cycle } from './hrms'
import { ink, paper, tints, type Tint } from './theme'
import { Tap, PrivateText, Rise, feedback } from './Motion'
import { Segments, Workspace, ui as s, type Section } from './Workspace'
import { Sky } from './Sky'
import { Etching } from './Profile'
import { Swatch } from './Landscapes'
import { TimeRequest, type Correction } from './Calendar'
import { LeaveRequest } from './LeaveRequest'
import { PunchTimes } from './Shift'

type Screen = Section | 'My profile' | 'Leave' | 'Documents' | 'Inbox' | 'Appearance'
const modules = [
  ['Attendance', CalendarDays],
  ['Leave', Palmtree],
  ['Payslips', Wallet],
  ['Team', Users],
  ['Documents', FileText],
  ['Inbox', Inbox],
] as const
const date = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const words = (v: string) =>
  v
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^./, (x) => x.toUpperCase())
const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not connect. Please retry.')
function Button({ name, run, color = ink }: { name: string; run: () => void; color?: string }) {
  return (
    <Tap label={name} onPress={run}>
      <View style={[s.button, { backgroundColor: color }]}>
        <Text style={[s.body, { color: color === ink ? 'white' : ink }]}>{name}</Text>
      </View>
    </Tap>
  )
}
function Rows({ title, rows }: { title: string; rows: string[][] }) {
  return (
    <Rise>
      <View style={s.card}>
        <Text style={s.title}>{title}</Text>
        {!rows.length && <Text style={s.label}>No records available.</Text>}
        {rows.map(([label, value], i) => (
          <View key={i} style={[s.row, s.rule]}>
            <Text style={[s.body, { flex: 1 }]}>{label}</Text>
            <Text style={[s.label, { maxWidth: '48%', textAlign: 'right' }]}>{value}</Text>
          </View>
        ))}
      </View>
    </Rise>
  )
}

export function Portal({ preview }: { preview: () => void }) {
  const [me, setMe] = useState<Me>()
  const [name, identify] = useState('')
  const [password, secret] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [online, connect] = useState('Checking HRMS…')
  const { top, bottom } = useSafeAreaInsets()
  const scroll = useRef(new Animated.Value(0)).current
  useEffect(() => {
    let current = true
    if (configured)
      rpc.health
        .check()
        .then(() => {
          if (current) connect('HRMS connected')
        })
        .catch(() => {
          if (current) connect('HRMS unavailable')
        })
    else connect('Server URL required')
    return () => {
      current = false
    }
  }, [])
  async function enter() {
    if (busy) return
    if (!name.trim() || !password) return fail('Enter your employee code or work email and password.')
    wait(true)
    fail('')
    try {
      setMe(await login(name, password))
      identify('')
    } catch (e) {
      fail(message(e))
    } finally {
      secret('')
      wait(false)
    }
  }
  return (
    <View style={{ flex: 1, backgroundColor: paper, alignItems: 'center' }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 540, overflow: 'hidden' }}>
        {me ? (
          <Session me={me} exit={() => setMe(undefined)} />
        ) : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: bottom + 24 }}>
              <View style={{ height: top + 277, paddingTop: Math.max(top, 16) + 16, paddingHorizontal: 24 }}>
                <Sky active tint="Marigold" scroll={scroll} />
                <Text style={s.title}>RashmiOne</Text>
                <Text style={[s.big, { marginTop: 15 }]}>Welcome back</Text>
              </View>
              <View style={[s.card, { marginHorizontal: 18, marginTop: -45, padding: 21 }]}>
                <Text style={s.title}>Employee sign-in</Text>
                <Text style={s.label}>{online}</Text>
                <TextInput
                  editable={!busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Employee code"
                  autoComplete="username"
                  style={s.field}
                  placeholder="Employee code or work email"
                  value={name}
                  onChangeText={identify}
                />
                <TextInput
                  editable={!busy}
                  secureTextEntry
                  autoComplete="current-password"
                  accessibilityLabel="Password"
                  style={s.field}
                  value={password}
                  placeholder="Password"
                  onChangeText={secret}
                  onSubmitEditing={enter}
                />
                {!!error && <Text style={[s.body, { color: '#943B2B' }]}>{error}</Text>}
                <Button name={busy ? 'Signing in…' : 'Sign in'} run={enter} />
              </View>
              {!busy && (
                <View style={{ padding: 18 }}>
                  <Button name="Explore sample data" color={tints.Marigold[1]} run={preview} />
                </View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        )}
      </View>
    </View>
  )
}

function useRead<T>(key: string, load: () => Promise<T>) {
  const [state, set] = useState<{ key: string; data?: T; error?: string }>({ key: '' })
  useEffect(() => {
    let current = true
    set({ key })
    load()
      .then((data) => {
        if (current) set({ key, data })
      })
      .catch((e) => {
        if (current) set({ key, error: message(e) })
      })
    return () => {
      current = false
    }
  }, [key])
  return state.key === key ? state : { key }
}
function Loading({ error, retry }: { error?: string; retry: () => void }) {
  return (
    <View style={s.card}>
      {error ? (
        <>
          <Text style={s.body}>{error}</Text>
          <Button name="Retry" run={retry} />
        </>
      ) : (
        <Rise>
          <View accessibilityLabel="Loading" style={{ gap: 14 }}>
            {[1, 0.61, 0.85].map((n) => (
              <View
                key={n}
                style={{
                  height: 32,
                  width: (n * 100 + '%') as `${number}%`,
                  borderRadius: 14,
                  backgroundColor: paper,
                }}
              />
            ))}
          </View>
        </Rise>
      )}
    </View>
  )
}

function Session({ me, exit }: { me: Me; exit: () => void }) {
  const [tint, paint] = useState<Tint>('Marigold')
  const [accent, soft] = tints[tint]
  const [page, go] = useState<Screen>()
  const [member, inspect] = useState<string>()
  const [rev, bump] = useState(0)
  const [active, focus] = useState(true)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [confirm, ask] = useState(false)
  const [logout, signingOut] = useState(false)
  const { top, bottom } = useSafeAreaInsets()
  const scroll = useRef(new Animated.Value(0)).current
  const refresh = () => {
    bump((n) => n + 1)
    ask(false)
  }
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      focus(state === 'active')
      if (state === 'active' && !busy) refresh()
    })
    return () => sub.remove()
  }, [busy])
  const { data, error: problem } = useRead(String(rev), async () => {
    const account = await rpc.accounts.me()
    if (!account || account.employeeCode !== me.employeeCode) throw Error('Your session changed. Sign in again.')
    const overview = await rpc.attendance.overview()
    const cycle = await rpc.attendance.days.myMonth(overview.currentMonth)
    return { overview, cycle }
  })
  const o = data?.overview
  const d = o?.today
  const direction =
    o?.mobileSite && d?.employed && !d.notTracked && !data?.cycle.locked && !d.outAt && (!d.punchCount || d.inAt)
      ? d.inAt
        ? 'OUT'
        : 'IN'
      : null
  const button = direction === 'IN' ? 'Punch In' : direction === 'OUT' ? 'Punch Out' : null
  async function punch() {
    if (busy || !direction || !confirm) return
    wait(true)
    fail('')
    ask(false)
    try {
      const permission = await Location.requestForegroundPermissionsAsync()
      if (!permission.granted) throw Error('Location permission is required for a mobile punch.')
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      if (fix.mocked || !fix.coords.accuracy) throw Error('A reliable location could not be obtained.')
      const current = await rpc.attendance.overview()
      if (
        !current.mobileSite ||
        current.today.date.getTime() !== d?.date.getTime() ||
        current.today.punchCount !== d.punchCount ||
        current.today.notTracked
      )
        throw Error('Attendance changed. Check the updated times first.')
      await rpc.attendance.punches.mobile({
        direction,
        latitude: fix.coords.latitude,
        longitude: fix.coords.longitude,
        accuracyMeters: fix.coords.accuracy,
        capturedAt: new Date(fix.timestamp),
      })
      feedback(true)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
      refresh()
    }
  }
  async function leave() {
    if (busy) return
    signingOut(true)
    fail('')
    try {
      await rpc.accounts.logout()
      exit()
    } catch (e) {
      if (typeof e === 'object' && e && 'code' in e && e.code === 'UNAUTHORIZED') exit()
      else {
        fail('Sign-out not confirmed. Check your connection and retry.')
        signingOut(false)
      }
    }
  }
  const style = { paddingTop: Math.max(16, top) + 6, paddingHorizontal: 20 }
  const initials = me.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
  return (
    <>
      <ScrollView
        accessibilityElementsHidden={!!page}
        importantForAccessibility={page ? 'no-hide-descendants' : 'auto'}
        refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} />}
        contentContainerStyle={{ paddingBottom: bottom + 26 }}
      >
        <View style={[style, { height: Math.max(16, top) + 285 }]}>
          <Sky tint={tint} scroll={scroll} active={active && !page} />
          <View style={s.row}>
            <Text style={s.title}>RashmiOne</Text>
            <View style={s.inline}>
              <Tap label="Appearance" onPress={() => go('Appearance')}>
                <View style={s.round}>
                  <Palette size={19} color={ink} />
                </View>
              </Tap>
              <Tap label="My profile" onPress={() => go('My profile')}>
                <View style={[s.round, { backgroundColor: ink }]}>
                  <Text style={[s.body, { color: accent }]}>{initials}</Text>
                </View>
              </Tap>
            </View>
          </View>
          <Text style={[s.label, { marginTop: 15 }]}>{d ? date(d.date) : 'Employee self-service'}</Text>
          <Text style={[s.big, { maxWidth: '78%' }]} numberOfLines={1} adjustsFontSizeToFit>
            Hello, {me.name.trim().split(/\s+/)[0]}
          </Text>
        </View>
        <View style={{ marginTop: -54, paddingHorizontal: 18, gap: 14 }}>
          {!d || !o ? (
            <Loading error={problem} retry={refresh} />
          ) : (
            <>
              <PunchTimes
                active={active && !page}
                accent={accent}
                title={d.notTracked ? 'Not tracked' : (o.mobileSite?.name ?? 'Attendance')}
                start={d.inAt}
                end={d.outAt}
                button={busy || confirm ? null : button}
                punch={() => {
                  fail('')
                  ask(true)
                }}
                details={() => go('Attendance')}
              />
              {busy && <Text style={s.body}>Checking your location and attendance…</Text>}
              {confirm && button && (
                <View style={s.card}>
                  <Text style={s.title}>
                    {button} at {o.mobileSite?.name}?
                  </Text>
                  <Text style={s.body}>
                    This shares your current location with HRMS and records a real punch if accepted.
                  </Text>
                  <Button name={'Confirm ' + button} run={punch} color={accent} />
                  <Button name="Cancel" run={() => ask(false)} />
                </View>
              )}
              <View style={[s.row, { flexWrap: 'wrap' }]}>
                {modules
                  .filter(([name]) => name !== 'Team' || o.teamSize > 0)
                  .map(([name, Icon]) => (
                    <Tap
                      key={name}
                      style={{ width: '48.7%', marginBottom: 6 }}
                      label={name}
                      onPress={() => go(name)}
                    >
                      <View style={[s.card, { padding: 15 }]}>
                        <View style={s.row}>
                          <View style={[s.round, { backgroundColor: soft }]}>
                            <Icon size={21} color={ink} />
                          </View>
                          <ChevronRight size={17} color={ink} />
                        </View>
                        <Text style={s.body}>{name}</Text>
                      </View>
                    </Tap>
                  ))}
              </View>
            </>
          )}
          {!!error && <Text style={[s.body, { color: '#973816' }]}>{error}</Text>}
          <Button name={logout ? 'Signing out…' : 'Sign out'} run={leave} color={soft} />
        </View>
      </ScrollView>
      {page && (
        <Workspace
          live
          section={page}
          tint={tint}
          exit={() => {
            inspect(undefined)
            go(undefined)
          }}
          appearance={() => {
            const colors = Object.keys(tints) as Tint[]
            paint(colors[(colors.indexOf(tint) + 1) % colors.length])
          }}
          detailBack={member ? () => inspect(undefined) : undefined}
        >
          {page === 'Appearance' ? (
            (Object.keys(tints) as Tint[]).map((c) => (
              <Tap label={c} selected={c === tint} key={c} onPress={() => paint(c)}>
                <View style={[s.card, { backgroundColor: c === tint ? accent : 'white' }]}>
                  <Swatch tint={c} />
                  <Text style={s.body}>{c}</Text>
                </View>
              </Tap>
            ))
          ) : !data ? (
            <Loading error={problem} retry={refresh} />
          ) : (
            <DataScreen
              key={page + rev}
              section={page}
              me={me}
              tint={tint}
              active={active}
              {...data}
              member={member}
              inspect={inspect}
            />
          )}
        </Workspace>
      )}
      {(!active || logout) && (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: paper,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Text style={s.title}>RashmiOne</Text>
        </View>
      )}
    </>
  )
}

function DataScreen({
  section,
  me,
  overview,
  cycle,
  member,
  inspect,
  tint,
  active,
}: {
  section: Screen
  me: Me
  overview: Overview
  cycle: Cycle
  member?: string
  inspect: (v?: string) => void
  tint: Tint
  active: boolean
}) {
  const [scope, setScope] = useState(0)
  const [page, turn] = useState(1)
  const [query, search] = useState('')
  const [term, filter] = useState('')
  const [rev, bump] = useState(0)
  const [offset, move] = useState(0)
  const [drafts, store] = useState<Record<string, Correction>>({})
  const [visible, show] = useState(false)
  useEffect(() => {
    if (!active) {
      show(false)
      return
    }
    if (visible) {
      const timer = setTimeout(() => show(false), 15000)
      return () => clearTimeout(timer)
    }
  }, [active, visible])
  useEffect(() => {
    const id = setTimeout(() => {
      turn(1)
      filter(query.trim())
    }, 300)
    return () => clearTimeout(id)
  }, [query])
  const employeeCode = me.employeeCode
  const { data, error } = useRead(JSON.stringify([section, member, scope, page, rev, term, offset]), async () => {
    if (section === 'Attendance' || member) {
      const target = new Date(Date.UTC(cycle.year, cycle.month - 1 + offset, 1))
      const period = { year: target.getUTCFullYear(), month: target.getUTCMonth() + 1 }
      const result = member
        ? await rpc.attendance.days.employeeMonth({ employeeCode: member, ...period })
        : offset
          ? await rpc.attendance.days.myMonth(period)
          : cycle
      return {
        kind: 'calendar' as const,
        result,
        windows:
          member || result.locked
            ? []
            : await rpc.attendance.regularizations.windows({ from: result.from, to: result.to }),
      }
    }
    if (section === 'Team')
      return {
        kind: 'team' as const,
        board: await rpc.attendance.days.board({
          scope: scope ? 'DIRECT' : 'TEAM',
          date: overview.today.date,
          page,
          pageSize: 20,
          search: term || undefined,
        }),
      }
    if (section === 'My profile')
      return { kind: 'profile' as const, profile: await rpc.employees.getByCode({ employeeCode }) }
    if (section === 'Payslips') {
      const [person, slips] = await Promise.all([
        rpc.employees.getByCode({ employeeCode }),
        rpc.payroll.payslips.mine(),
      ])
      return { kind: 'pay' as const, salary: person.salary, slips }
    }
    if (section === 'Documents') {
      const docs = await rpc.employees.documents.list({ employeeCode })
      return {
        kind: 'lists' as const,
        lists: [
          {
            title: 'My documents',
            rows: docs
              .filter((r) => !r.isDeleted)
              .map((r) => [words(r.type), r.locked ? 'Restricted' : words(r.verificationStatus)]),
          },
        ],
      }
    }
    if (section === 'Leave') {
      const [balance, applications] = await Promise.all([rpc.leave.balances.get(), rpc.leave.applications.mine()])
      return {
        kind: 'leave' as const,
        balances: balance.balances,
        lists: [
          {
            title: 'Leave balance',
            rows: balance.balances.map((b) => [
              b.leaveType.name,
              b.available === null ? 'Unpaid' : b.available + ' days',
            ]),
          },
          {
            title: 'Applications',
            rows: applications.map((r) => [date(r.fromDate) + ' – ' + date(r.toDate), words(r.status)]),
          },
        ],
      }
    }
    const [mine, waiting] = await Promise.all([rpc.approvals.listMine(), rpc.approvals.listToDecide()])
    return {
      kind: 'lists' as const,
      lists: [
        { title: 'Awaiting my decision', rows: waiting.map((r) => [r.summary, words(r.status)]) },
        { title: 'My requests', rows: mine.map((r) => [r.summary, words(r.status)]) },
      ],
    }
  })
  const [accent] = tints[tint]
  const Icon = visible ? EyeOff : Eye
  const salary = data?.kind === 'pay' ? data.salary : null
  const amount = (v: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: salary?.currency || 'INR',
      maximumFractionDigits: 2,
    }).format(v)
  return (
    <>
      {section === 'Team' && !member && (
        <>
          <Segments
            tint={tint}
            items={['Full team', 'Direct reports']}
            index={scope}
            select={(v) => {
              turn(1)
              setScope(v)
            }}
          />
          <TextInput
            style={[s.field, { backgroundColor: 'white' }]}
            value={query}
            onChangeText={search}
            placeholder="Search team"
            maxLength={100}
          />
        </>
      )}
      {!data ? (
        <Loading error={error} retry={() => bump((n) => n + 1)} />
      ) : data.kind === 'calendar' ? (
        <LiveCalendar
          key={offset + ':' + member}
          cycle={data.result}
          windows={data.windows}
          drafts={drafts}
          store={store}
          today={overview.today.date}
          tint={tint}
          offset={offset}
          move={move}
        />
      ) : data.kind === 'team' ? (
        <View style={s.card}>
          <Text style={s.title}>
            {data.board.total} people · {date(data.board.date)}
          </Text>
          {data.board.items.map((r) => (
            <Tap
              key={r.employeeCode}
              label={r.name}
              onPress={() => {
                move(0)
                inspect(r.employeeCode)
              }}
            >
              <View style={[s.row, s.rule]}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.body}>{r.name}</Text>
                  <Text style={s.label}>
                    {r.employeeCode} · {words(r.state)}
                  </Text>
                </View>
                <Text style={s.body}>
                  {r.inAt ?? '—'} – {r.outAt ?? '—'}
                </Text>
                <ChevronRight color={ink} size={16} />
              </View>
            </Tap>
          ))}
          <View style={s.row}>
            {page > 1 && <Button name="Previous" run={() => turn(page - 1)} />}
            {page * 20 < data.board.total && <Button name="Next" run={() => turn(page + 1)} />}
          </View>
        </View>
      ) : data.kind === 'profile' ? (
        <>
          <View style={[s.card, { height: 222, justifyContent: 'flex-end' }]}>
            <Etching tint={tint} active={active} />
            <Text style={[s.title, { color: 'white' }]}>{me.name}</Text>
            <Text style={[s.body, { color: accent }]}>{employeeCode}</Text>
          </View>
          <Rows
            title="Employment"
            rows={[
              ['Company', data.profile.company.name],
              ['Designation', data.profile.designation?.name ?? '—'],
              ['Department', data.profile.department?.name ?? '—'],
              ['Joined', date(data.profile.dateOfJoining)],
            ]}
          />
        </>
      ) : data.kind === 'pay' ? (
        <>
          {salary && (
            <>
              <View style={[s.card, { backgroundColor: ink }]}>
                <View style={s.row}>
                  <Text style={[s.body, { color: accent }]}>Fixed CTC · annual</Text>
                  <Tap label={visible ? 'Hide salary' : 'Reveal salary'} onPress={() => show(!visible)}>
                    <View style={[s.round, { backgroundColor: accent }]}>
                      <Icon size={19} color={ink} />
                    </View>
                  </Tap>
                </View>
                <PrivateText
                  style={[s.big, { color: 'white' }]}
                  visible={active && visible}
                  value={amount(salary.annualCtc)}
                />
                <Text style={[s.label, { color: 'white' }]}>Effective {date(salary.effectiveFrom)}</Text>
              </View>
              <View style={s.card}>
                <Text style={s.title}>Monthly components</Text>
                {salary.lines.map((l) => (
                  <View style={[s.row, s.rule]} key={l.salaryComponent.id}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.body}>{l.salaryComponent.name}</Text>
                      <Text style={s.label}>{words(l.salaryComponent.kind)}</Text>
                    </View>
                    <PrivateText style={s.body} visible={active && visible} value={amount(l.monthlyAmount)} />
                  </View>
                ))}
              </View>
            </>
          )}
          <Rows
            title="Payslips"
            rows={data.slips.map((p) => [
              date(p.payFrom) + ' – ' + date(p.payTo),
              p.id ? 'Released' : 'Preparing',
            ])}
          />
        </>
      ) : (
        <>
          {data.kind === 'leave' && (
            <LeaveRequest balances={data.balances} tint={tint} done={() => bump((n) => n + 1)} />
          )}
          {data.lists.map((group) => (
            <Rows key={group.title} {...group} />
          ))}
        </>
      )}
    </>
  )
}
type Drafts = Record<string, Correction>
function LiveCalendar({
  cycle,
  windows,
  drafts,
  store,
  today,
  tint,
  offset,
  move,
}: {
  cycle: Cycle
  windows: Awaited<ReturnType<typeof rpc.attendance.regularizations.windows>>
  drafts: Drafts
  store: (v: Drafts) => void
  today: Date
  tint: Tint
  offset: number
  move: (v: number) => void
}) {
  const [day, select] = useState(cycle.days.find((d) => d.date.getTime() === today.getTime()) ?? cycle.days[0])
  const [accent, soft] = tints[tint]
  const [editing, edit] = useState(false)
  if (!day) return <Text style={s.body}>No records in this cycle.</Text>
  const key = day.date.toISOString()
  const window = windows.find((w) => w.date.getTime() === day.date.getTime())
  const canDraft = window && Date.now() >= window.opensAt.getTime() && Date.now() < window.closesAt.getTime()
  const draft = window ? drafts[key] : undefined
  return (
    <>
      <View style={[s.card, { backgroundColor: soft }]}>
        <Text style={s.title}>{cycle.employee.name}</Text>
        <Text style={s.body}>
          {date(cycle.from)} – {date(cycle.to)}
        </Text>
        <Text style={s.label}>
          {cycle.totals.present} present{cycle.locked ? ' · Locked' : ''}
        </Text>
      </View>
      <View style={s.card}>
        <View style={s.row}>
          <Tap label="Previous cycle" onPress={() => move(offset - 1)}>
            <View style={[s.round, { backgroundColor: paper }]}>
              <ChevronLeft size={18} color={ink} />
            </View>
          </Tap>
          <Text style={s.body}>
            {cycle.to.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
          </Text>
          {offset < 0 ? (
            <Tap label="Next cycle" onPress={() => move(offset + 1)}>
              <View style={[s.round, { backgroundColor: paper }]}>
                <ChevronRight size={18} color={ink} />
              </View>
            </Tap>
          ) : (
            <View style={s.round} />
          )}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((v, i) => (
            <Text key={i} style={[s.label, { width: '14.2857%', textAlign: 'center', marginBottom: 7 }]}>
              {v}
            </Text>
          ))}
          {Array.from({ length: (cycle.from.getUTCDay() + 6) % 7 }, (_, i) => (
            <View key={'blank' + i} style={{ width: '14.2857%' }} />
          ))}
          {cycle.days.map((r) => (
            <Tap
              key={r.date.toISOString()}
              label={date(r.date)}
              selected={day === r}
              onPress={() => select(r)}
              style={{ width: '14.2857%' }}
            >
              <View
                style={{
                  height: 43,
                  borderRadius: 21,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 3,
                  backgroundColor: day === r ? accent : 'transparent',
                }}
              >
                <Text style={s.body}>{r.date.getUTCDate()}</Text>
                <View
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: 4,
                    backgroundColor:
                      r.status === 'PRESENT'
                        ? '#277452'
                        : r.status === 'MISSED_PUNCH' || r.status === 'ABSENT'
                          ? '#BB5227'
                          : r.status
                            ? '#8E88A0'
                            : 'transparent',
                  }}
                />
              </View>
            </Tap>
          ))}
        </View>
      </View>
      <Rows
        key={day.date.toISOString()}
        title={date(day.date)}
        rows={[
          ['Status', words(day.status ?? day.planned ?? 'Pending')],
          ['Shift', day.shift?.name ?? '—'],
          ['Punch In', day.inAt ?? '—'],
          ['Punch Out', day.outAt ?? '—'],
          ['Late', day.lateMinutes + ' min'],
          ['Early departure', day.earlyMinutes + ' min'],
        ]}
      />
      {draft ? (
        <View style={s.card}>
          <Text style={s.title}>
            Local draft · {draft.start} – {draft.end}
          </Text>
          <Text style={s.body}>{draft.reason}</Text>
          <Text style={s.label}>Not sent. Drafts clear on leaving Attendance.</Text>
          <Button
            name="Discard draft"
            run={() => {
              const next = { ...drafts }
              delete next[key]
              store(next)
            }}
          />
        </View>
      ) : (
        canDraft && <Button name="Draft time regularisation" color={accent} run={() => edit(true)} />
      )}
      {editing && (
        <TimeRequest
          draft
          dateTitle={date(day.date)}
          original={{ start: day.inAt ?? undefined, end: day.outAt ?? undefined }}
          tint={tint}
          close={() => edit(false)}
          save={(v) => {
            store({ ...drafts, [key]: v })
            edit(false)
          }}
        />
      )}
    </>
  )
}
