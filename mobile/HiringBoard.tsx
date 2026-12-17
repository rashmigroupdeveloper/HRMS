import { useEffect, useRef } from 'react'
import { Animated, Text, View } from 'react-native'
import { CalendarDays, ChevronLeft, ChevronRight, Route, Users } from 'lucide-react-native'
import type { Entry } from './RoleAccess'
import { dateText, words, Bar } from './Live'
import { PageSwap, Rise, Tap, useReduced } from './Motion'
import { ui } from './Workspace'
import { ink, paper, tints, type Tint } from './theme'

export function bucket(item: Entry) {
  if (item.status === 'DRAFT') {
    if (item.approval === 'Pending') return 'In review'
    if (item.approval === 'Approved') return 'Approved'
    if (item.approval === 'Sent back' || item.approval === 'Held' || item.approval === 'Rejected')
      return 'Needs attention'
    return 'Drafts'
  }
  if (item.status === 'OFFERED' || item.status === 'LOI_SENT') return 'Awaiting reply'
  if (item.status === 'LOI_ACCEPTED') return 'LOI accepted'
  if (item.status === 'REVIEW') return 'In review'
  if (item.status === 'APPROVED') return 'Approved'
  if (item.status === 'VERIFIED') return 'Accepted'
  return words(item.status)
}
const stages = [
  ['Drafts', 'Draft', 'Review terms and submit the LOI.'],
  ['Needs attention', 'Fix', 'Open the review to see what needs attention.'],
  ['In review', 'Check', 'Waiting for the assigned approvers.'],
  ['Approved', 'Ready', 'Check the signed template before sending.'],
  ['Awaiting reply', 'Sent', 'Waiting for the candidate to respond.'],
  ['LOI accepted', 'Offer', 'Issue the offer or continue to the joining form.'],
  ['Accepted', 'Join', 'Review documents and joining checks.'],
]
const day = 86400000
export function startOfWeek(time: number) {
  const d = new Date(time)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
}
function Column({ height, color }: { height: number; color: string }) {
  const reduced = useReduced()
  const progress = useRef(new Animated.Value(reduced ? height : 0)).current
  useEffect(() => {
    if (reduced) {
      progress.setValue(height)
      return
    }
    const spring = Animated.spring(progress, {
      toValue: height,
      stiffness: 275,
      damping: 26,
      mass: 0.85,
      useNativeDriver: true,
    })
    spring.start()
    return () => spring.stop()
  }, [height, reduced, progress])
  return (
    <View style={{ width: 13, height: 36, borderRadius: 7, overflow: 'hidden', backgroundColor: '#41413E' }}>
      <Animated.View
        style={{
          height: 36,
          borderRadius: 7,
          backgroundColor: color,
          transform: [
            {
              translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [36, 0], extrapolate: 'clamp' }),
            },
          ],
        }}
      />
    </View>
  )
}

type Props = {
  tint: Tint
  rows?: Entry[]
  tab: number
  filter: string
  today: number
  week: number
  selected?: number
  pick: (tab: number, filter?: string) => void
  move: (week: number, date?: number) => void
}
export function HiringBoard({ tint, rows, tab, filter, today, week, selected, pick, move }: Props) {
  const [accent, soft, , , deep] = tints[tint]
  const arrivals = tab === 0
  const counts = new Map<string, number>(),
    dates = new Map<number, number>()
  for (const item of rows ?? []) {
    const stage = bucket(item)
    counts.set(stage, (counts.get(stage) ?? 0) + 1)
    if (stage === 'Accepted') dates.set(+item.date, (dates.get(+item.date) ?? 0) + 1)
  }
  const days = Array.from({ length: 7 }, (_, i) => week + i * day)
  const start = new Date(week),
    end = new Date(week + 6 * day)
  const period =
    start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ' – ' + dateText(end)
  const values = arrivals ? days.map((t) => dates.get(t) ?? 0) : stages.map(([name]) => counts.get(name) ?? 0)
  const peak = Math.max(1, ...values)
  const active = arrivals ? days.findIndex((t) => t === selected) : stages.findIndex(([name]) => name === filter)
  const total = values.reduce((a, b) => a + b, 0)
  const summary = arrivals
    ? selected !== undefined
      ? dateText(new Date(selected)) + ' · ' + (dates.get(selected) ?? 0) + ' proposed'
      : total + (week === startOfWeek(today) ? ' proposed this week' : ' proposed in view')
    : active >= 0
      ? stages[active][0] + ' · ' + stages[active][2]
      : total + ' open · ' + (counts.get('Joined') ?? 0) + ' joined'
  const nearest = [...dates.keys()].filter((t) => t >= today).sort((a, b) => a - b)[0]
  const goDate = (time: number) => move(startOfWeek(time), time)
  return (
    <View style={[ui.card, { backgroundColor: ink, gap: 12, paddingHorizontal: 13, overflow: 'hidden' }]}>
      <View style={ui.row}>
        <View style={[ui.inline, { gap: 6, flex: 1 }]}>
          {arrivals ? <CalendarDays color={accent} size={17} /> : <Route color={accent} size={17} />}
          <Text style={[ui.body, { color: paper, flexShrink: 1 }]}>
            {arrivals ? 'Joining calendar' : 'Hiring stages'}
          </Text>
        </View>
        <Tap label={arrivals ? 'Show All candidates' : 'Show Accepted'} onPress={() => pick(arrivals ? 2 : 0)}>
          <View
            style={[
              ui.inline,
              { minHeight: 38, paddingHorizontal: 10, borderRadius: 20, backgroundColor: '#393A36', gap: 5 },
            ]}
          >
            {arrivals ? <Users size={14} color={accent} /> : <CalendarDays size={14} color={accent} />}
            <Text style={[ui.label, { color: paper }]}>{arrivals ? 'All candidates' : 'Joining'}</Text>
          </View>
        </Tap>
      </View>
      {arrivals && (
        <View style={ui.row}>
          <Tap label="Previous joining week" onPress={() => move(week - 7 * day)}>
            <View style={{ padding: 10 }}>
              <ChevronLeft color={paper} size={17} />
            </View>
          </Tap>
          <Tap label="Return to this week" onPress={() => move(startOfWeek(today))}>
            <Text style={[ui.body, { color: paper, paddingVertical: 9 }]}>{period}</Text>
          </Tap>
          <Tap label="Next joining week" onPress={() => move(week + 7 * day)}>
            <View style={{ padding: 10 }}>
              <ChevronRight color={paper} size={17} />
            </View>
          </Tap>
        </View>
      )}
      <PageSwap page={arrivals ? Math.floor(week / (day * 7)) : 0}>
        <View style={{ flexDirection: 'row', gap: 2 }}>
          {values.map((value, i) => {
            const on = active === i
            const date = days[i]
            const title = arrivals ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i] : stages[i][1]
            return (
              <Tap
                key={i}
                style={{ flex: 1 }}
                selected={on}
                label={(arrivals ? dateText(new Date(date)) : stages[i][0]) + ' · ' + value + ' candidates'}
                onPress={() => {
                  if (arrivals) move(week, on ? undefined : date)
                  else pick(2, on ? '' : stages[i][0])
                }}
              >
                <View
                  style={{
                    gap: 5,
                    paddingVertical: 8,
                    alignItems: 'center',
                    borderRadius: 18,
                    backgroundColor: on ? accent : '#2C2D2A',
                  }}
                >
                  <Text style={[ui.label, { color: on ? ink : paper }]} numberOfLines={1} adjustsFontSizeToFit>
                    {title}
                  </Text>
                  {rows ? (
                    <Column height={value === 0 ? 0 : 0.2 + (0.8 * value) / peak} color={on ? deep : accent} />
                  ) : (
                    <Bar width={13} height={36} dark />
                  )}
                  <Text style={[ui.body, { color: on ? ink : arrivals && date === today ? accent : paper }]}>
                    {arrivals ? new Date(date).getUTCDate() : value}
                  </Text>
                </View>
              </Tap>
            )
          })}
        </View>
      </PageSwap>
      <View style={[ui.row, { minHeight: 38, gap: 6 }]}>
        <View style={{ flex: 1 }}>
          {rows ? (
            <Rise key={summary}>
              <Text accessibilityLiveRegion="polite" style={[ui.label, { color: soft }]}>
                {summary}
              </Text>
            </Rise>
          ) : (
            <Bar width={142} dark />
          )}
        </View>
        {arrivals && selected === undefined && nearest !== undefined ? (
          <Tap label="Next proposed joining" onPress={() => goDate(nearest)}>
            <Text style={[ui.label, { color: accent, padding: 9 }]}>Next arrival →</Text>
          </Tap>
        ) : (arrivals && selected !== undefined) || (!arrivals && !!filter) ? (
          <Tap label="Clear stage or date" onPress={() => (arrivals ? move(week) : pick(2))}>
            <Text style={[ui.label, { color: accent, padding: 9 }]}>Clear</Text>
          </Tap>
        ) : null}
      </View>
    </View>
  )
}
