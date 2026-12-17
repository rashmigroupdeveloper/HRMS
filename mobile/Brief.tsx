import { useState } from 'react'
import { View, Text, TextInput } from 'react-native'
import { ArrowUpRight, Search, SlidersHorizontal, Sun, ChevronDown, ChevronUp } from 'lucide-react-native'
import type { LiveData } from './Live'
import { ui } from './Workspace'
import { usePersonal, type useDay } from './Personal'
import { Rise, Tap } from './Motion'
import { Emblem } from './Festival'
import { ink, tints, type Tint } from './theme'
import type { Service } from './Services'

export type Task = {
  page:
    | 'Payslips'
    | 'Profile'
    | 'Documents'
    | 'Leave'
    | 'Attendance'
    | 'Inbox'
    | 'More'
    | 'Appearance'
    | 'Preferences'
    | 'Help centre'
    | 'Plan a break'
    | 'Search'
  month?: number
  device?: string
  service?: Service
  start?: number
  end?: number
  review?: boolean
  career?: boolean
}
type Props = { live?: LiveData; tint: Tint; run: (task: Task) => void; day: ReturnType<typeof useDay> }
const one = 86400000
const fmt = (n: number) =>
  new Date(n).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export function breaks(live?: LiveData) {
  const today = live ? live.work?.overview.today.date.getTime() : Date.UTC(2026, 11, 15)
  if (!today || (live && !live.applications)) return []
  const dates = live
    ? live.work!.cycle.days.map((d) => ({
        n: +d.date,
        off: d.employed && !d.holidayHalf && (d.planned === 'WEEKLY_OFF' || d.planned === 'HOLIDAY'),
        free:
          d.employed &&
          d.planned === 'WORK' &&
          !d.halfDay &&
          !d.holidayHalf &&
          !d.covers.length &&
          !d.punchCount &&
          !live.applications?.some(
            (a) => ['PENDING', 'APPROVED'].includes(a.status) && +a.fromDate <= +d.date && +a.toDate >= +d.date,
          ),
      }))
    : Array.from({ length: 17 }, (_, i) => {
        const off = [20, 25, 27].includes(i + 15)
        return { n: today + one * i, off, free: !off && i !== 3 }
      })
  const result: { start: number; end: number; total: number; first: number; away: string }[] = []
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i]
    if (d.n <= today || !d.free) continue
    for (let count = 1; count <= 2; count++) {
      const last = i + count - 1
      if (!dates[last]?.free || dates[last].n !== d.n + (count - 1) * one) break
      let l = i,
        r = last
      while (dates[l - 1]?.off && dates[l - 1].n >= today && dates[l - 1].n === dates[l].n - one) l--
      while (dates[r + 1]?.off && dates[r + 1].n === dates[r].n + one) r++
      if (r - l + 1 >= 3 && r - l + 1 > count)
        result.push({
          start: d.n,
          end: dates[last].n,
          total: r - l + 1,
          first: dates[l].n,
          away: fmt(dates[l].n) + ' – ' + fmt(dates[r].n),
        })
    }
  }
  return result.sort((a, b) => b.total - a.total || a.end - a.start - (b.end - b.start)).slice(0, 4)
}
export function Brief({ day, run, live, tint }: Props) {
  const { info, requests, date } = day
  const [expanded, toggle] = useState(false)
  const { choices } = usePersonal()
  const same = (v?: Date | null) =>
    v && v.getUTCDate() === date.getUTCDate() && v.getUTCMonth() === date.getUTCMonth()
  const joined = live?.profile?.dateOfJoining
  const birthday = live?.profile?.dateOfBirth
  const occasion = same(birthday)
    ? 'Happy birthday!'
    : joined && same(joined) && date.getUTCFullYear() > joined.getUTCFullYear()
      ? 'Happy work anniversary!'
      : day.holiday && +day.holiday.date === +date
        ? day.holiday.holiday
        : ''
  const hindi = choices.hindi
  const label = hindi ? 'मेरा दिन' : 'My Day'
  return (
    <View
      style={{
        marginTop: 12,
        marginBottom: 2,
        backgroundColor: 'white',
        borderRadius: 23,
        paddingHorizontal: 12,
        paddingVertical: 7,
        gap: 6,
      }}
    >
      <View style={ui.row}>
        <Tap label="My Day" style={{ flex: 1 }} onPress={() => toggle(!expanded)}>
          <View style={[ui.inline, { minHeight: 44 }]}>
            <View style={[ui.round, { backgroundColor: tints[tint][1], width: 38, height: 38 }]}>
              <Sun size={20} color={tints[tint][4]} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={ui.body}>{label}</Text>
              <Text numberOfLines={1} style={ui.label}>
                {choices.private ? (hindi ? 'विवरण देखें' : 'Open briefing') : info.shift}
              </Text>
            </View>
            {expanded ? <ChevronUp size={15} color={ink} /> : <ChevronDown size={15} color={ink} />}
          </View>
        </Tap>
        <Tap label="Search RashmiOne" onPress={() => run({ page: 'Search' })}>
          <View style={[ui.round, { backgroundColor: ink }]}>
            <Search size={20} color={tints[tint][0]} />
          </View>
        </Tap>
        <Tap label="Preferences" onPress={() => run({ page: 'Preferences' })}>
          <View style={[ui.round, { backgroundColor: tints[tint][1] }]}>
            <SlidersHorizontal size={18} color={tints[tint][4]} />
          </View>
        </Tap>
      </View>
      {!!occasion && !choices.private && (
        <View style={ui.inline}>
          <Emblem name={occasion} tint={tint} />
          <Text style={ui.body}>{occasion}</Text>
        </View>
      )}
      {expanded && (
        <Rise>
          <View style={{ paddingBottom: 6 }}>
            {(
              [
                [hindi ? 'आज की पाली' : 'Today’s shift', info.shift, { page: 'Attendance' }],
                [
                  hindi ? 'समीक्षा' : 'Awaiting review',
                  requests == null ? '—' : String(requests),
                  { page: 'Inbox' },
                ],
                [
                  hindi ? 'अगली छुट्टी' : 'Next holiday',
                  info.holiday || 'View calendar',
                  { page: 'More', service: 'Holidays' },
                ],
                [
                  hindi ? 'छुट्टी की योजना' : 'Plan a break',
                  hindi ? 'विकल्प' : 'See options',
                  { page: 'Plan a break' },
                ],
                [hindi ? 'सहायता' : 'Help centre', '', { page: 'Help centre' }],
              ] as const
            ).map(([title, text, to]) => (
              <Tap key={title} label={title} onPress={() => run(to)}>
                <View style={[ui.row, { minHeight: 45 }]}>
                  <Text style={ui.body}>{title}</Text>
                  <Text style={[ui.label, { flex: 1, textAlign: 'right' }]}>{text}</Text>
                  <ArrowUpRight size={15} color={tints[tint][4]} />
                </View>
              </Tap>
            ))}
          </View>
        </Rise>
      )}
    </View>
  )
}
export function Toolbox({ day, live, tint, run, mode }: Props & { mode: string }) {
  const [query, search] = useState(''),
    [topic, pick] = useState(-1)
  const q = query.trim().toLowerCase()
  const [accent, soft, , , deep] = tints[tint]
  const tomorrow = +day.date + one
  const links: [string, string, Task][] = [
    ['Payslips', 'pay salary wallet overtime deductions change', { page: 'Payslips' }],
    ['Outstanding loans', 'loan balance advance', { page: 'More', service: 'Loans' }],
    ['Apply leave tomorrow', 'apply leave tomorrow time off', { page: 'Leave', start: tomorrow, end: tomorrow }],
    [
      'My missing punches',
      'attendance missing punch punches correction regularise',
      { page: 'Attendance', review: true },
    ],
    [
      'Laptop serial number',
      'equipment laptop serial number asset',
      { page: 'More', device: 'laptop', service: 'Equipment' },
    ],
    ['Upcoming holidays', 'holiday holidays festival upcoming', { page: 'More', service: 'Holidays' }],
    ['Plan a break', 'holiday long weekend planner', { page: 'Plan a break' }],
    ['Document vault', 'documents letters bank proof pan', { page: 'Documents' }],
    ['Employee journey', 'career profile employee journey', { page: 'Profile', career: true }],
    ['Pending requests', 'inbox approvals leave requests', { page: 'Inbox' }],
    ['Help centre', 'help support policies', { page: 'Help centre' }],
    ['Preferences', 'preferences language widget notifications haptic motion', { page: 'Preferences' }],
    ['Appearance', 'theme colour accent', { page: 'Appearance' }],
  ]
  const help: [string, string, Task][] = [
    [
      'Payroll',
      'Compare released payslips in Changes, then check the individual deductions. If a line is missing, give payroll the month and component name.',
      { page: 'Payslips' },
    ],
    [
      'Attendance',
      'Open Review and choose the affected date. Check the punches and request a correction if the window is open.',
      { page: 'Attendance', review: true },
    ],
    [
      'Documents',
      'Check Needs review. Open the file to see the status and any reason recorded by HR.',
      { page: 'Documents' },
    ],
    [
      'Equipment',
      'Check the asset tag and issue receipt. Contact your equipment team with the tag if the record is wrong.',
      { page: 'More', service: 'Equipment' },
    ],
    [
      'Leave policy',
      'Use the leave preview to check your dates before submitting. For exceptions or policy documents, contact your HR team.',
      { page: 'Leave' },
    ],
  ]
  if (mode === 'Help centre')
    return (
      <View style={{ gap: 9 }}>
        {help.map(([name, copy, to], i) => (
          <View key={name} style={ui.card}>
            <Tap label={name} onPress={() => pick(topic === i ? -1 : i)}>
              <View style={[ui.row, { minHeight: 40 }]}>
                <Text style={ui.body}>{name}</Text>
                <ChevronDown size={18} color={ink} />
              </View>
            </Tap>
            {topic === i && (
              <Rise>
                <Text style={[ui.label, { lineHeight: 21 }]}>{copy}</Text>
                <Tap label={'Open ' + name} onPress={() => run(to)}>
                  <View style={[ui.button, { marginTop: 10, backgroundColor: soft }]}>
                    <Text style={ui.body}>Open {name}</Text>
                  </View>
                </Tap>
              </Rise>
            )}
          </View>
        ))}
      </View>
    )
  if (mode === 'Plan a break') {
    const plans = breaks(live)
    return (
      <View style={{ gap: 11 }}>
        <Text style={ui.body}>Ideas from this attendance cycle</Text>
        <Text style={ui.label}>Dark dates need leave. HRMS confirms the deduction at preview.</Text>
        {plans.map(({ start, end, total, first, away }, i) => (
          <Rise key={i} delay={40 * i}>
            <Tap label={'Plan ' + away} onPress={() => run({ page: 'Leave', start, end })}>
              <View style={[ui.card, { backgroundColor: i ? 'white' : soft }]}>
                <View style={ui.row}>
                  <Text style={ui.title}>{total} days away</Text>
                  <ArrowUpRight color={ink} size={20} />
                </View>
                <Text style={ui.body}>{away}</Text>
                <View
                  style={{ flexDirection: 'row', gap: 4 }}
                  accessible
                  accessibilityLabel={away + ', ' + ((end - start) / one + 1) + ' requested days'}
                >
                  {Array.from({ length: Math.min(7, total) }, (_, j) => {
                    const stamp = first + j * one
                    const request = stamp >= start && stamp <= end
                    const date = new Date(stamp)
                    return (
                      <View
                        key={stamp}
                        style={{
                          flex: 1,
                          maxWidth: 54,
                          alignItems: 'center',
                          backgroundColor: request ? ink : i ? soft : 'white',
                          paddingVertical: 7,
                          borderRadius: 13,
                        }}
                      >
                        <Text style={[ui.label, { color: request ? accent : deep }]}>
                          {total > 7 && j === 6
                            ? '…'
                            : date.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}
                        </Text>
                        <Text style={[ui.body, { color: request ? 'white' : ink }]}>
                          {total > 7 && j === 6 ? '+' + (total - 6) : date.getUTCDate()}
                        </Text>
                      </View>
                    )
                  })}
                </View>
                <Text style={[ui.label, { color: deep }]}>
                  Request {fmt(start)}
                  {start === end ? '' : ' – ' + fmt(end)}
                </Text>
              </View>
            </Tap>
          </Rise>
        ))}
        {!plans.length && <Text style={ui.body}>No suitable breaks in the available schedule.</Text>}
        <Tap label="View holidays" onPress={() => run({ page: 'More', service: 'Holidays' })}>
          <View style={[ui.button, { backgroundColor: accent }]}>
            <Text style={ui.body}>View holidays</Text>
          </View>
        </Tap>
      </View>
    )
  }
  const terms = q
    .split(/\s+/)
    .filter(
      (w) =>
        !['my', 'the', 'find', 'show', 'me', 'for', 'a', 'to', 'i', 'want', 'how', 'much', 'on', 'is'].includes(w),
    )
  const months = live
    ? (live.slips?.map((p) => p.payMonth) ?? [])
    : [10, 9, 8].map((n) => new Date(Date.UTC(2026, n, 1)))
  const options: [string, string, Task][] = months.map((m, i) => {
    const name = m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    return [name + ' payslip', name.toLowerCase() + ' pay payslip salary', { page: 'Payslips', month: i }]
  })
  const hits = (q ? [...links, ...options] : links)
    .filter(
      ([, tags, to]) =>
        !(live && !live.work && (to.page === 'Attendance' || to.start)) &&
        terms.every((term) => tags.includes(term)),
    )
    .slice(0, 16)
  return (
    <View style={{ gap: 9 }}>
      <TextInput
        autoFocus
        value={query}
        onChangeText={search}
        placeholder="Try “My October payslip”"
        accessibilityLabel="Command search"
        style={[ui.field, { backgroundColor: 'white' }]}
      />
      {hits.map(([title, , task], i) => (
        <Rise key={title + i} delay={i * 20}>
          <Tap label={title} onPress={() => run(task)}>
            <View style={[ui.row, { backgroundColor: 'white', padding: 15, borderRadius: 18 }]}>
              <Text style={ui.body}>{title}</Text>
              <ArrowUpRight size={18} color={deep} />
            </View>
          </Tap>
        </Rise>
      ))}
      {!hits.length && (
        <Text style={ui.label}>No matching records. Try a month, leave, holidays, documents or equipment.</Text>
      )}
    </View>
  )
}
