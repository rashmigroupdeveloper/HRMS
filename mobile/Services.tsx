import { People, Holidays, Equipment, TeamLeave } from './Showcase'
import { useEffect, useRef, useState } from 'react'
import { AppState, Text, TextInput, View } from 'react-native'
import {
  ArrowUpRight,
  ChevronRight,
  Eye,
  EyeOff,
  Search,
  Users,
  CalendarDays,
  BriefcaseBusiness,
  Wallet,
  ShieldCheck,
} from 'lucide-react-native'
import { rpc, openWeb } from './hrms'
import { type LiveData, dateText, words, useRead } from './Live'
import { ui as s, Panorama } from './Workspace'
import { type Tint, tints, ink, paper } from './theme'
import { Rise, Tap, PrivateText } from './Motion'

const groups = [
  ['People', Users, ['Directory', 'My department', 'Team leave']],
  ['Time off', CalendarDays, ['Holidays', 'Overtime', 'Encashment']],
  ['Money', Wallet, ['Loans', 'Deposits']],
  ['Work', BriefcaseBusiness, ['Equipment', 'Sessions']],
] as const
export type Service = (typeof groups)[number][2][number]
const links = [
  ['Org chart', 'employees?view=chart'],
  ['Attendance reports', 'attendance-reports'],
  ['Shift changes & comp-off', 'attendance'],
  ['Income tax', 'pay-career?view=tax'],
  ['Payslip PDFs', 'pay-career?view=payslips'],
  ['Profile & documents', 'me'],
  ['Probation reviews', 'probation-reviews'],
  ['Resignation', 'exits'],
  ['Organisation dashboard', 'organisation-dashboard'],
  ['Change password', '/change-password'],
] as const
const routes: Record<Service, string> = {
  Directory: 'employees',
  'My department': 'my-department',
  Holidays: 'holidays',
  'Team leave': 'team-leave',
  Loans: 'loans',
  Deposits: 'pay-career?view=deposits',
  Equipment: 'assets',
  Sessions: '/change-password',
  Overtime: 'overtime',
  Encashment: 'leave-encashments',
}
export function Services({ live, tint, open }: { live?: LiveData; tint: Tint; open: (name: Service) => void }) {
  const [query, search] = useState('')
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase())
  const available = (name: Service) =>
    !live ||
    (name === 'Team leave'
      ? !!live.work?.overview.teamSize
      : name === 'My department'
        ? !!live.work?.overview.departmentSize
        : true)
  const web = links.filter(([name]) => matches(name))
  const cards = groups
    .map(([label, Icon, names]) => ({ label, Icon, names: names.filter((n) => matches(n) && available(n)) }))
    .filter((g) => g.names.length)
  return (
    <>
      <View style={[s.inline, { backgroundColor: 'white', borderRadius: 22, paddingHorizontal: 15 }]}>
        <Search size={17} color={ink} />
        <TextInput
          accessibilityLabel="Find a service"
          style={[s.body, { flex: 1, height: 46 }]}
          value={query}
          onChangeText={search}
          placeholder="Find a service"
        />
      </View>
      {cards.map(({ label, Icon, names }) => (
        <View key={label} style={[s.card, { gap: 0, paddingBottom: 6 }]}>
          <View style={[s.inline, { marginBottom: 9 }]}>
            <View style={[s.round, { width: 34, height: 34, backgroundColor: tints[tint][1] }]}>
              <Icon size={17} color={ink} />
            </View>
            <Text style={s.title}>{label}</Text>
          </View>
          {names.map((name) => (
            <Tap key={name} label={name} onPress={() => open(name)}>
              <View style={[s.row, { minHeight: 47 }]}>
                <Text style={s.body}>{name}</Text>
                <ChevronRight size={16} color={ink} />
              </View>
            </Tap>
          ))}
        </View>
      ))}
      {!!live && web.length > 0 && (
        <View style={s.card}>
          <Text style={s.title}>On the HRMS website</Text>
          <Text style={s.label}>Opens your browser. You may need to sign in.</Text>
          {web.map(([name, path]) => (
            <Tap key={name} label={name} onPress={() => openWeb(path)}>
              <View style={[s.row, { minHeight: 40 }]}>
                <Text style={s.body}>{name}</Text>
                <ArrowUpRight size={16} color={ink} />
              </View>
            </Tap>
          ))}
        </View>
      )}
      {!cards.length && (!live || !web.length) && <Text style={s.label}>No matching services</Text>}
    </>
  )
}

export type Item = {
  role?: string | null
  unit?: string | null
  site?: string
  email?: string | null
  manager?: string
  date?: Date
  end?: Date
  optional?: boolean
  state?: string
  title: string
  detail: string
  amount?: string
  action?: string
  run?: () => Promise<unknown>
}
type Result = { items: Item[]; total?: number }
const money = (v: number) => '₹' + v.toLocaleString('en-IN')
async function load(name: Service, year: number, month: number, query: string, page: number): Promise<Result> {
  const range = { from: new Date(Date.UTC(year, month, 1)), to: new Date(Date.UTC(year, month + 1, 0)) }
  switch (name) {
    case 'Directory': {
      const r = await rpc.employees.directory({ search: query || undefined, page, pageSize: 20 })
      return {
        total: r.total,
        items: r.items.map((p) => ({
          title: p.name,
          role: p.designation,
          unit: p.department?.name,
          email: p.workEmail,
          manager: p.reportingManager?.name,
          detail: p.employeeCode + ' · ' + p.company.code,
        })),
      }
    }
    case 'My department':
      return {
        items: (await rpc.employees.hods.myDepartment()).employees.map((p) => ({
          title: p.name,
          role: p.designation,
          unit: p.department,
          site: p.plant.name,
          email: p.workEmail,
          manager: p.reportingManager?.name,
          detail: [p.employeeCode, p.plant.name, p.company].join(' · '),
        })),
      }
    case 'Holidays':
      return {
        items: (await rpc.attendance.holidays.mine({ year })).holidays.map((h) => ({
          title: h.name,
          date: h.date,
          optional: h.mode === 'ON_APPLICATION',
          detail: h.mode === 'ON_APPLICATION' ? 'Optional' : words(h.portion),
        })),
      }
    case 'Team leave':
      return {
        items: (await rpc.leave.applications.list({ ...range, scope: 'TEAM' })).map((a) => ({
          title: a.employee.name,
          date: a.fromDate,
          end: a.toDate,
          state: words(a.status),
          detail:
            dateText(a.fromDate) +
            (a.fromSecondHalf ? ' · Second half' : '') +
            (+a.toDate === +a.fromDate ? '' : ' – ' + dateText(a.toDate)) +
            (a.toFirstHalf ? ' · First half' : ''),
        })),
      }
    case 'Loans':
      return {
        items: (await rpc.loans.mine()).map((l) => ({
          title: l.type.name,
          detail: words(l.status) + ' · ' + l.instalments + ' instalments',
          amount: money(l.outstanding) + ' outstanding',
        })),
      }
    case 'Deposits':
      return {
        items: (await rpc.payroll.deposits.mine()).flatMap((p) =>
          p.schemes.map((v) => ({
            title: words(v.scheme) + ' · ' + dateText(p.payMonth).slice(3),
            detail: p.company.code + ' · ' + (v.deposited ? 'Deposited' : v.leftOut ? 'Left out' : 'Pending'),
            amount: money(v.amount),
          })),
        ),
      }
    case 'Equipment':
      return {
        items: (await rpc.assets.own()).map((a) => ({
          state: a.returnedAt
            ? 'Returned'
            : a.writtenOffAt
              ? 'Resolved'
              : a.asset.serviceState === 'LOST'
                ? 'Reported missing'
                : 'With you',
          title: a.asset.category.name + ' · ' + a.asset.assetTag,
          detail: [
            a.asset.brand,
            a.asset.model,
            'Issued ' + dateText(a.issuedAt),
            a.returnedAt ? 'Returned' : a.writtenOffAt ? 'Resolved' : a.acknowledgedAt ? 'Acknowledged' : '',
          ]
            .filter(Boolean)
            .join(' · '),
          ...(a.canAcknowledge && a.asset.category.acknowledgementRequired
            ? { action: 'Acknowledge receipt', run: () => rpc.assets.acknowledge({ id: a.id }) }
            : {}),
        })),
      }
    case 'Sessions':
      return {
        items: (await rpc.accounts.sessions.mine()).map((v) => ({
          title: v.browser,
          detail: (v.current ? 'Current session · ' : '') + 'Started ' + dateText(v.startedAt),
          ...(v.current
            ? {}
            : { action: 'Sign out device', run: () => rpc.accounts.sessions.end({ sessionId: v.id }) }),
        })),
      }
    case 'Overtime':
      return {
        items: (await rpc.overtime.list(range)).map((r) => ({
          title: dateText(r.workDate) + ' · ' + r.minutes + ' min',
          detail: words(r.outcome) + ' · ' + words(r.approvalRequest.status),
        })),
      }
    case 'Encashment':
      return {
        items: (await rpc.leave.benefits.list(range)).map((r) => ({
          title: r.leaveType.code + ' · ' + r.days + ' days',
          detail: dateText(r.effectiveDate) + ' · ' + words(r.approvalRequest.status),
        })),
      }
  }
}
const colleagues = [
  'Maya Roy',
  'Kabir Sen',
  'Isha Jain',
  'Tara Ghosh',
  'Arun Das',
  'Neel Ray',
  'Dev Rao',
  'Meera Shah',
].map((title, i) => ({
  title,
  role: [
    'Product designer',
    'Engineering lead',
    'QA analyst',
    'UI designer',
    'IT support',
    'Developer',
    'Mobile developer',
    'Web developer',
  ][i],
  unit: 'Digital Transformation',
  site: i < 4 ? 'Kolkata' : i < 7 ? 'Kharagpur' : 'Noida',
  manager: i < 3 ? 'Anoop Pratap Singh' : 'Kabir Sen',
  detail: 'DEMO-10' + i + ' · ' + (i < 4 ? 'Kolkata' : i < 7 ? 'Kharagpur' : 'Noida'),
}))
const examples: Record<Service, Item[]> = {
  Directory: colleagues,
  'My department': colleagues,
  Loans: [{ title: 'Salary advance', detail: 'Active · 6 instalments', amount: '₹12,000 outstanding' }],
  Deposits: [{ title: 'Provident fund · Nov 2026', detail: 'Deposited', amount: '₹1,800' }],
  Equipment: [
    {
      title: 'Laptop · DEMO-01',
      state: 'With you',
      detail: '14″ business notebook · Issued 15 Jun 2025 · Receipt acknowledged',
    },
    {
      title: 'Monitor · DEMO-17',
      state: 'With you',
      detail: '27″ desktop display · Issued 28 Jul 2025 · Receipt acknowledged',
    },
    {
      title: 'Phone · DEMO-42',
      state: 'Returned',
      detail: 'Work phone · Issued 15 Jun 2025 · Returned 11 Nov 2026',
    },
  ],
  Sessions: [{ title: 'Sample phone', detail: 'Current session' }],
  'Team leave': [
    {
      title: 'Meera Shah',
      date: new Date('2026-12-15'),
      end: new Date('2026-12-17'),
      state: 'Approved',
      detail: '15 – 17 Dec 2026',
    },
    {
      title: 'Kabir Sen',
      date: new Date('2026-12-16'),
      end: new Date('2026-12-16'),
      state: 'Pending',
      detail: '16 Dec 2026 · First half',
    },
    {
      title: 'Maya Roy',
      date: new Date('2026-12-22'),
      end: new Date('2026-12-24'),
      state: 'Approved',
      detail: '22 – 24 Dec 2026',
    },
  ],
  Holidays: [
    { title: 'Diwali', date: new Date('2026-11-08'), detail: 'Full day' },
    { title: 'Christmas', date: new Date('2026-12-25'), detail: 'Full day' },
    { title: 'New Year’s Eve', date: new Date('2026-12-31'), detail: 'Optional', optional: true },
  ],
  Overtime: [{ title: '8 Dec 2026 · 60 min', detail: 'Comp-off · Approved' }],
  Encashment: [{ title: 'EL · 2 days', detail: '10 Dec 2026 · Pending' }],
}
export function ServicePage({
  name,
  live,
  tint,
  active,
}: {
  name: Service
  live?: LiveData
  tint: Tint
  active: boolean
}) {
  const now = live ? (live.work?.overview.today.date ?? new Date()) : new Date(Date.UTC(2026, 11, 15))
  const [offset, move] = useState(0),
    [page, turn] = useState(1),
    [query, search] = useState(''),
    [term, setTerm] = useState(''),
    [rev, refresh] = useState(0)
  const [visible, reveal] = useState(false),
    [pending, confirm] = useState<number>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const lock = useRef(false)
  const period = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
  const year = period.getUTCFullYear(),
    month = period.getUTCMonth()
  const key = JSON.stringify([name, year, month, term, page, rev])
  const request = useRead(live ? key : null, () => load(name, year, month, term, page))
  const result: Result | undefined = live
    ? request.data
    : {
        items: offset
          ? []
          : examples[name].filter((v) =>
              [v.title, v.detail].join(' ').toLowerCase().includes(term.toLowerCase()),
            ),
      }
  const [accent, soft] = tints[tint]
  const dated = ['Overtime', 'Team leave', 'Encashment', 'Holidays'].includes(name)
  const step = name === 'Holidays' ? 12 : 1
  const Icon = visible ? EyeOff : Eye
  useEffect(() => {
    const id = setTimeout(() => {
      turn(1)
      setTerm(query.trim())
    }, 280)
    return () => clearTimeout(id)
  }, [query])
  useEffect(() => {
    reveal(false)
    confirm(undefined)
  }, [key, active])
  useEffect(() => {
    if (!visible) return
    const id = setTimeout(() => reveal(false), 12000)
    const sub = AppState.addEventListener('change', () => reveal(false))
    return () => {
      clearTimeout(id)
      sub.remove()
    }
  }, [visible])
  async function submit(item: Item) {
    if (!live || !item.run || lock.current) return
    lock.current = true
    wait(true)
    fail('')
    try {
      await item.run()
      refresh((n) => n + 1)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to update. Refresh and retry.')
    } finally {
      confirm(undefined)
      lock.current = false
      wait(false)
    }
  }
  const people = name === 'Directory' || name === 'My department'
  const special = people || name === 'Team leave' || name === 'Equipment' || name === 'Holidays'
  const action = (r: Item, i: number) =>
    r.action && (
      <>
        {pending === i && (
          <Text style={s.body}>
            {r.action} · {r.title}?
          </Text>
        )}
        <Tap
          label={pending === i ? 'Confirm' : r.action}
          onPress={() => (pending === i ? submit(r) : confirm(i))}
        >
          <View style={[s.button, { backgroundColor: accent }]}>
            <Text style={s.body}>{busy ? 'Please wait…' : pending === i ? 'Confirm' : r.action}</Text>
          </View>
        </Tap>
        {pending === i && (
          <Tap label="Cancel" onPress={() => confirm(undefined)}>
            <View style={s.button}>
              <Text style={s.body}>Cancel</Text>
            </View>
          </Tap>
        )}
      </>
    )
  return (
    <>
      {!special && (
        <View style={[s.card, { backgroundColor: soft, overflow: 'hidden' }]}>
          <Panorama tint={tint} active={active} />
          <Text style={s.label}>{live ? 'My records' : 'Sample records'}</Text>
          <Text style={s.big}>{result?.total ?? result?.items.length ?? '—'}</Text>
          <Text style={s.body}>{dated ? dateText(period).slice(3) : name}</Text>
        </View>
      )}
      {dated && name !== 'Team leave' && (
        <View style={s.row}>
          {(step === 12 ? [-1, 0, 1] : [-1, 1]).map((i) =>
            i === 0 ? (
              <Text key={i} style={s.title}>
                {year}
              </Text>
            ) : (
              <Tap key={i} label={i < 0 ? 'Previous' : 'Next'} onPress={() => move((n) => n + i * step)}>
                <View style={[s.button, { backgroundColor: 'white' }]}>
                  <Text style={s.body}>
                    {step === 12 ? (i < 0 ? '‹ Prev' : 'Next ›') : i < 0 ? 'Previous month' : 'Next month'}
                  </Text>
                </View>
              </Tap>
            ),
          )}
        </View>
      )}
      {name === 'Team leave' && (
        <View style={s.row}>
          {[-1, 0, 1].map((i) =>
            i === 0 ? (
              <Text key={i} style={s.title}>
                {period.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
              </Text>
            ) : (
              <Tap key={i} label={i < 0 ? 'Previous month' : 'Next month'} onPress={() => move((n) => n + i)}>
                <View style={[s.button, { backgroundColor: 'white' }]}>
                  <Text style={s.title}>{i < 0 ? '‹' : '›'}</Text>
                </View>
              </Tap>
            ),
          )}
        </View>
      )}
      {name === 'Directory' && (
        <TextInput
          style={[s.field, { backgroundColor: 'white' }]}
          accessibilityLabel="Search colleagues"
          placeholder="Name or employee code"
          value={query}
          maxLength={100}
          onChangeText={search}
        />
      )}
      {result?.items.some((r) => r.amount) && (
        <Tap label={visible ? 'Hide amounts' : 'Reveal amounts'} onPress={() => reveal(!visible)}>
          <View style={[s.button, { backgroundColor: accent }]}>
            <Icon color={ink} size={17} />
            <Text style={s.body}>{visible ? 'Hide amounts' : 'Reveal amounts'}</Text>
          </View>
        </Tap>
      )}
      {!!error && <Text style={s.body}>{error}</Text>}
      {!result ? (
        <View style={s.card}>
          {request.error ? (
            <>
              <Text style={s.body}>{request.error}</Text>
              <Tap label="Retry" onPress={() => refresh((n) => n + 1)}>
                <View style={s.button}>
                  <Text style={s.body}>Retry</Text>
                </View>
              </Tap>
            </>
          ) : (
            [1, 2, 3].map((n) => (
              <View key={n} style={{ height: 47, borderRadius: 14, backgroundColor: paper }} />
            ))
          )}
        </View>
      ) : people ? (
        <People
          key={key}
          items={result.items}
          total={result.total ?? result.items.length}
          department={name === 'My department'}
          tint={tint}
          active={active}
        />
      ) : name === 'Team leave' ? (
        <TeamLeave key={key} items={result.items} period={period} today={now} tint={tint} active={active} />
      ) : name === 'Equipment' ? (
        <Equipment
          items={result.items}
          tint={tint}
          active={active}
          action={action}
          onSwitch={() => confirm(undefined)}
        />
      ) : name === 'Holidays' ? (
        <Holidays items={result.items} today={now} tint={tint} active={active} />
      ) : (
        <Rise key={key}>
          <View style={s.card}>
            {!result.items.length && <Text style={s.body}>No matching records</Text>}
            {result.items.map((r, i) => (
              <View key={i} style={[i > 0 && s.rule, { gap: 6 }]}>
                <Text style={s.body}>{r.title}</Text>
                <Text style={s.label}>{r.detail}</Text>
                {r.amount && <PrivateText visible={visible && active} value={r.amount} style={s.title} />}
                {action(r, i)}
              </View>
            ))}
          </View>
        </Rise>
      )}
      {result?.total !== undefined && result.total > 20 && (
        <View style={s.row}>
          {(step === 12 ? [-1, 0, 1] : [-1, 1]).map((i) =>
            i === 0 ? (
              <Text key={i} style={s.title}>
                {year}
              </Text>
            ) : (
              <Tap
                key={i}
                label={i < 0 ? 'Previous page' : 'Next page'}
                onPress={() => turn((p) => Math.max(1, Math.min(Math.ceil(result.total! / 20), p + i)))}
              >
                <View style={s.button}>
                  <Text style={s.body}>{i < 0 ? 'Previous' : 'Next'}</Text>
                </View>
              </Tap>
            ),
          )}
        </View>
      )}
      {live && (
        <Tap label="Open website" onPress={() => openWeb(routes[name])}>
          <View style={s.button}>
            <Text style={s.body}>Open on HRMS website</Text>
            <ArrowUpRight size={16} color={ink} />
          </View>
        </Tap>
      )}
    </>
  )
}
