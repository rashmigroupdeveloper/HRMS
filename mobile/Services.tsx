import { People, Holidays, Equipment, TeamLeave } from './Showcase'
import { useEffect, useRef, useState } from 'react'
import { Mini, Shortcuts, defaults, type Shortcut } from './Shortcuts'
import { AppState, ScrollView, Text, TextInput, View } from 'react-native'
import { ArrowUpRight, Eye, EyeOff, Search, X } from 'lucide-react-native'
import { rpc, openWeb } from './hrms'
import { type LiveData, dateText, words, useRead } from './Live'
import { ui as s, Panorama } from './Workspace'
import { type Tint, tints, ink, paper } from './theme'
import { Rise, touchSize, Tap, PrivateText, Unfold } from './Motion'
import { loadOrg, orgOf } from './Reporting'

import { groups, type Service } from './Shortcuts'
export type { Service } from './Shortcuts'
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
export function available(name: Shortcut, live?: LiveData) {
  if (!live) return true
  if (live.me.isFormerEmployee) return name === 'Payslips' || name === 'Documents'
  if (name === 'Team leave') return !!live.work?.overview.teamSize
  if (name === 'My department') return !!live.work?.overview.departmentSize
  return name !== 'Attendance' || !!live.work
}

export function Services({
  live,
  tint,
  open,
  pins,
  save,
  initialEdit,
}: {
  live?: LiveData
  tint: Tint
  open: (name: Shortcut) => void
  pins: Shortcut[]
  save: (next: Shortcut[]) => void
  initialEdit: boolean
}) {
  const [query, search] = useState('')
  const [draft, edit] = useState<Shortcut[] | null>(initialEdit ? pins : null)
  const [slot, choose] = useState(0)
  const [filter, filterBy] = useState('All')
  const [accent, soft, , , deep] = tints[tint]
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase())
  const web = links.filter(([name]) => matches(name))
  const all = [['Daily', defaults] as const, ...groups.map(([label, names]) => [label, names] as const)]
  const list = all
    .flatMap(([group, names]) => Array.from<Shortcut>(names).map((name) => ({ group, name })))
    .filter(({ name }) => available(name, live))
  const visible = list.filter(({ group, name }) => {
    if (!draft && !query && filter === 'All' && pins.includes(name)) return false
    return (filter === 'All' || group === filter) && matches(name)
  })
  const pick = (name: Shortcut) => {
    if (!draft) return open(name)
    const next = [...draft]
    const old = next.indexOf(name)
    if (old >= 0) next[old] = draft[slot]
    next[slot] = name
    edit(next)
  }
  const finish = () => {
    edit(null)
    choose(0)
    search('')
    filterBy('All')
  }
  return (
    <>
      <View style={[s.inline, { backgroundColor: 'white', borderRadius: 20, paddingHorizontal: 14 }]}>
        <Search size={18} color={ink} />
        <TextInput
          accessibilityLabel="Find a service"
          style={[s.body, { flex: 1, height: 46 }]}
          value={query}
          onChangeText={(v) => {
            search(v)
            filterBy('All')
          }}
          placeholder="Find a service"
        />
        {!!query && (
          <Tap label="Clear search" onPress={() => search('')}>
            <View style={s.round}>
              <X size={17} color={ink} />
            </View>
          </Tap>
        )}
      </View>
      {(draft || !query) && (
        <View style={{ gap: 10 }}>
          <View style={s.row}>
            <Text style={s.title}>{draft ? 'Edit Home' : 'Home shortcuts'}</Text>
            <Tap
              label={draft ? 'Cancel editing' : 'Edit shortcuts'}
              onPress={() => (draft ? finish() : edit(pins))}
            >
              <View
                style={[
                  s.inline,
                  { minHeight: touchSize, paddingHorizontal: 14, borderRadius: 22, backgroundColor: soft },
                ]}
              >
                <Text style={[s.body, { color: deep }]}>{draft ? 'Cancel' : 'Edit'}</Text>
              </View>
            </Tap>
          </View>
          <Shortcuts
            names={draft ?? pins}
            tint={tint}
            slot={draft ? slot : undefined}
            open={(n, i) => (draft ? choose(i) : open(n))}
          />
          <Unfold open={!!draft}>
              <View style={{ gap: 8 }}>
                <Text style={s.label}>
                  Select a spot, then pick a service below.{' '}
                  {live ? 'Saved on this device.' : 'Sample changes last for this session.'}
                </Text>
                <View style={s.row}>
                  <Tap
                    label="Reset shortcuts"
                    onPress={() =>
                      edit([...defaults, 'Holidays' as const].filter((n) => available(n, live)).slice(0, 4))
                    }
                  >
                    <View style={[s.button, { paddingHorizontal: 8 }]}>
                      <Text style={s.body}>Reset</Text>
                    </View>
                  </Tap>
                  <Tap
                    label="Save shortcuts"
                    style={{ flex: 1 }}
                    onPress={() => {
                      if (draft) save(draft)
                      finish()
                    }}
                  >
                    <View style={[s.button, { backgroundColor: ink }]}>
                      <Text style={[s.body, { color: accent }]}>Save shortcuts</Text>
                    </View>
                  </Tap>
                </View>
              </View>
          </Unfold>
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {['All', ...all.map(([g]) => g)]
          .filter((g) => g === 'All' || list.some((item) => item.group === g))
          .map((g) => (
            <Tap key={g} label={g} selected={filter === g} onPress={() => filterBy(g)}>
              <View style={[s.button, { minHeight: 40, backgroundColor: g === filter ? accent : 'white' }]}>
                <Text style={s.body}>{g}</Text>
              </View>
            </Tap>
          ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
        {visible.map(({ name, group }, i) => (
          <View key={name} style={{ width: '48.4%', flexGrow: 1, maxWidth: '50%' }}>
            <Rise delay={i * 22}>
              <Tap label={draft ? 'Place ' + name : name} onPress={() => pick(name)}>
                <View
                  style={{
                    backgroundColor: draft?.[slot] === name ? soft : 'white',
                    borderRadius: 22,
                    gap: 3,
                    paddingHorizontal: 13,
                    paddingVertical: 11,
                  }}
                >
                  <View style={s.row}>
                    <Mini name={name} tint={tint} size={39} />
                    {draft?.includes(name) ? (
                      <Text style={[s.body, { color: deep }]}>#{draft.indexOf(name) + 1}</Text>
                    ) : (
                      <ArrowUpRight color={ink} size={15} />
                    )}
                  </View>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={s.body}>
                    {name}
                  </Text>
                  <Text style={s.label}>{group}</Text>
                </View>
              </Tap>
            </Rise>
          </View>
        ))}
      </View>
      {!!live && !draft && filter === 'All' && web.length > 0 && (
        <View style={s.card}>
          <Text style={s.title}>On the HRMS website</Text>
          <Text style={s.label}>Opens your browser. You may need to sign in.</Text>
          {web.map(([name, path]) => (
            <Tap key={name} label={name} onPress={() => openWeb(path)}>
              <View style={[s.row, { minHeight: 44 }]}>
                <Text style={s.body}>{name}</Text>
                <ArrowUpRight size={16} color={ink} />
              </View>
            </Tap>
          ))}
        </View>
      )}
      {!visible.length && (!live || draft || filter !== 'All' || !web.length) && (
        <Text style={s.label}>No matching services</Text>
      )}
    </>
  )
}
export type Item = {
  code?: string
  joined?: string
  reports?: number
  serial?: string | null
  condition?: string
  warranty?: string
  issued?: string
  tag?: string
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
          code: p.employeeCode,
          site: p.workLocation ?? p.plant.name,
          joined: p.dateOfJoining ? dateText(p.dateOfJoining) : undefined,
          reports: p.directReports,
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
          code: p.employeeCode,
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
          serial: a.asset.serialNumber,
          condition: a.asset.condition ? words(a.asset.condition) : undefined,
          warranty: a.asset.warrantyUntil ? dateText(a.asset.warrantyUntil) : undefined,
          issued: dateText(a.issuedAt),
          tag: a.asset.assetTag,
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
  code: 'DEMO-10' + i,
  joined: 1 + i * 3 + ' Jun 2025',
  reports: i === 1 ? 5 : 0,
  detail: 'DEMO-10' + i + ' · ' + (i < 4 ? 'Kolkata' : i < 7 ? 'Kharagpur' : 'Noida'),
}))
const sampleOrg = orgOf([
  { code: 'DEMO-001', name: 'Anoop Pratap Singh', role: 'Head of technology', unit: 'Digital Transformation', company: 'DEMO', parent: null },
  ...colleagues.map((p, i) => ({
    code: p.code,
    name: p.title,
    role: p.role ?? null,
    unit: p.unit,
    company: 'DEMO',
    parent: i < 3 ? 'DEMO-001' : 'DEMO-101',
  })),
])
const examples: Record<Service, Item[]> = {
  Directory: colleagues,
  'My department': colleagues,
  Loans: [{ title: 'Salary advance', detail: 'Active · 6 instalments', amount: '₹12,000 outstanding' }],
  Deposits: [{ title: 'Provident fund · Nov 2026', detail: 'Deposited', amount: '₹1,800' }],
  Equipment: [
    {
      title: 'Laptop · DEMO-01',
      tag: 'DEMO-01',
      serial: 'DEMO-LT-4402',
      condition: 'Good',
      warranty: '15 Jun 2028',
      issued: '15 Jun 2025',
      state: 'With you',
      detail: '14″ business notebook · Issued 15 Jun 2025 · Receipt acknowledged',
    },
    {
      title: 'Monitor · DEMO-17',
      tag: 'DEMO-17',
      serial: 'DEMO-MO-3150',
      condition: 'Good',
      issued: '28 Jul 2025',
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
    { title: 'Lohri', date: new Date('2026-01-13'), detail: 'Full day' },
    { title: 'Republic Day', date: new Date('2026-01-26'), detail: 'Full day' },
    { title: 'Holi', date: new Date('2026-03-04'), detail: 'Full day' },
    { title: 'Raksha Bandhan', date: new Date('2026-08-28'), detail: 'Optional', optional: true },
    { title: 'Diwali', date: new Date('2026-11-08'), detail: 'Full day' },
    { title: 'Christmas', date: new Date('2026-12-25'), detail: 'Full day' },
    { title: 'New Year’s Eve', date: new Date('2026-12-31'), detail: 'Optional', optional: true },
  ],
  Overtime: [{ title: '8 Dec 2026 · 60 min', detail: 'Comp-off · Approved' }],
  Encashment: [{ title: 'EL · 2 days', detail: '10 Dec 2026 · Pending' }],
}
export function ServicePage({
  device,
  name,
  live,
  tint,
  active,
}: {
  name: Service
  device?: string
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
  const [asked, ask] = useState(0)
  const structure = useRead(live && asked ? 'structure' + asked : null, loadOrg)
  const org = {
    data: live ? structure.data : sampleOrg,
    error: structure.error,
    ask: () => ask((n) => n || 1),
    retry: () => ask((n) => n + 1),
  }
  const result: Result | undefined = live
    ? request.data
    : {
        items: offset
          ? []
          : examples[name].filter((v) => [v.title, v.detail].join(' ').toLowerCase().includes(term.toLowerCase())),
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
        <Tap label={pending === i ? 'Confirm' : r.action} onPress={() => (pending === i ? submit(r) : confirm(i))}>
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
          <Panorama subject="records" tint={tint} active={active} />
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
            [1, 2, 3].map((n) => <View key={n} style={{ height: 47, borderRadius: 14, backgroundColor: paper }} />)
          )}
        </View>
      ) : people ? (
        <People
          key={key}
          items={result.items}
          total={result.total ?? result.items.length}
          department={name === 'My department'}
          org={org}
          tint={tint}
          active={active}
        />
      ) : name === 'Team leave' ? (
        <TeamLeave key={key} items={result.items} period={period} today={now} tint={tint} active={active} />
      ) : name === 'Equipment' ? (
        <Equipment
          initial={device}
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
