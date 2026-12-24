import { useRef, useState, type ReactNode } from 'react'
import Svg, { Circle, Path } from 'react-native-svg'
import { Animated, View, Text, TextInput, Keyboard } from 'react-native'
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react-native'
import { Tap, Rise, PageSwap, feedback, useFloat, Done } from './Motion'
import { Segments, ui as s } from './Workspace'
import { type LiveData, dateText, words } from './Live'
import { rpc } from './hrms'
import { Mini } from './Shortcuts'
import { Columns, useColumns } from './layout'
import { type Tint, tints, ink, paper } from './theme'

function Shore({ tint, active }: { tint: Tint; active: boolean }) {
  const [accent, soft, light, mid, deep, dark] = tints[tint]
  const wind = useFloat(5300, active)
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', right: 0, top: 0, width: '44%', bottom: 0, overflow: 'hidden' }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 150 120" preserveAspectRatio="xMaxYMax slice">
        <Circle cx={115} cy={53} r={40} fill={accent} />
        <Circle cx={115} cy={53} r={31} fill={light} />
        <Path d="M20 79L100 68 115 70 150 46V120H20Z" fill={mid} />
        <Path d="M0 80H150V120H0Z" fill={light} />
        <Path d="M0 80L150 80 124 83 145 85 42 89 104 85Z" fill={soft} />
        <Path
          d="M72 27q5 -3 9 1 2 -6 8 -6M49 39q6 -3 10 1 3 -5 8 -5"
          stroke={deep}
          strokeWidth={1.6}
          fill="none"
        />
      </Svg>
      <Animated.View
        style={{
          position: 'absolute',
          bottom: 13,
          right: 32,
          transform: [
            { translateX: Animated.multiply(wind, -34) },
            { translateY: Animated.multiply(wind, -3) },
            { rotate: wind.interpolate({ inputRange: [0, 1], outputRange: ['-3deg', '3deg'] }) },
          ],
        }}
      >
        <Svg width={70} height={68} viewBox="0 0 70 68">
          <Path d="M39 2V55" stroke={dark} strokeWidth={2} />
          <Path d="M36 6L7 47Q19 43 36 49Z" fill="white" />
          <Path d="M42 14Q61 29 62 49L42 46Z" fill={deep} />
          <Path d="M3 51H66L55 60H16Z" fill={dark} />
          <Path d="M5 64H47M52 64H61" stroke="white" strokeWidth={2} />
        </Svg>
      </Animated.View>
      <Svg
        width="100%"
        height={23}
        style={{ position: 'absolute', bottom: 0 }}
        viewBox="0 0 150 23"
        preserveAspectRatio="none"
      >
        <Path d="M0 23Q26 5 70 11T150 0V23Z" fill={deep} />
        <Path d="M56 23Q126 18 150 8V23Z" fill={dark} />
      </Svg>
    </View>
  )
}

const day = 86400000
const sample = ['Earned leave', 'Casual leave', 'Sick leave'].map((name, i) => ({
  leaveType: { name, id: i + 1, allowHalfDay: true },
  available: [8, 3, 4][i],
}))
const label = (time: number) =>
  new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const amount = (n: number) => n + (n === 1 ? ' day' : ' days')
export type ExampleLeave = { name: string; period: string; status: string }
export function LeaveRequest({
  range,
  live,
  tint,
  active,
  examples,
  add,
  ideas,
}: {
  live?: LiveData
  tint: Tint
  active: boolean
  range?: { start?: number; end?: number }
  examples: ExampleLeave[]
  add: (row: ExampleLeave) => void
  // break ideas for the free space beside the balances; `use` keeps the dates until a balance is chosen
  ideas?: (use: (dates: { start?: number; end?: number }) => void) => ReactNode
}) {
  const balances = live ? live.balances : sample
  const history = live
    ? live.applications?.map((a) => ({
        name: a.leaveType.name,
        period:
          dateText(a.fromDate) + (a.fromDate.getTime() === a.toDate.getTime() ? '' : ' – ' + dateText(a.toDate)),
        status: words(a.status),
      }))
    : examples
  const [accent, soft, , , deep] = tints[tint]
  const beside = useColumns()
  const [tab, change] = useState(0)
  const [preset, usePreset] = useState(range?.start === undefined ? undefined : range)
  const [id, open] = useState<number>()
  const balance = balances?.find((b) => b.leaveType.id === id)
  const [busy, wait] = useState(false)
  const [start, from] = useState<number>()
  const [end, to] = useState<number>()
  const [last, editEnd] = useState(false)
  const [part, choose] = useState(0)
  const [reason, why] = useState('')
  const [note, notify] = useState('')
  const [days, review] = useState(0)
  const [sent, receipt] = useState('')
  const lock = useRef(false)
  const now = new Date()
  const today = live
    ? (live.work?.overview.today.date.getTime() ?? Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    : Date.UTC(2026, 11, 15)
  const monthOf = (n: number) => new Date(n).getUTCFullYear() * 12 + new Date(n).getUTCMonth()
  const [month, move] = useState(() => monthOf(today))
  const first = Date.UTC(Math.floor(month / 12), month % 12, 1)
  const lead = (new Date(first).getUTCDay() + 6) % 7
  const length = new Date(Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0)).getUTCDate()
  const half = balance?.leaveType.allowHalfDay && start === end ? part : 0
  const period = start === undefined ? '' : label(start) + (end && end !== start ? ' – ' + label(end) : '')
  function setDates(a: number, b: number, editing = false) {
    from(a)
    to(b)
    editEnd(editing)
    choose(0)
    notify('')
    move(monthOf(b))
  }
  function pick(n: number) {
    if (last && start !== undefined) setDates(Math.min(start, n), Math.max(start, n))
    else setDates(n, n, true)
  }
  function plan(value?: number) {
    if (lock.current) return
    if (value !== undefined && preset !== undefined) {
      setDates(preset.start!, preset.end ?? preset.start!)
      usePreset(undefined)
      open(value)
      return
    }
    open(value)
    from(undefined)
    to(undefined)
    editEnd(false)
    move(monthOf(today))
    choose(0)
    review(0)
    why('')
    notify('')
    receipt('')
  }
  async function send() {
    if (lock.current || !balance) return
    if (start === undefined || end === undefined) return notify('Choose your leave dates.')
    if (reason.trim().length < 3) return notify('Add a reason of at least three characters.')
    Keyboard.dismiss()
    const type = balance.leaveType
    const input = {
      leaveTypeId: type.id,
      fromDate: new Date(start),
      toDate: new Date(end),
      fromSecondHalf: half === 2,
      toFirstHalf: half === 1,
    }
    lock.current = true
    wait(true)
    notify('')
    try {
      if (!days) {
        if (!live) {
          const n = half ? 0.5 : 1 + (end - start) / day
          if (balance.available !== null && n > balance.available)
            return notify('Choose fewer days for this sample balance.')
          review(n)
        } else {
          const check = await rpc.leave.applications.preview(input)
          if (check.problems.length || !check.days)
            return notify(check.problems.join(' · ') || 'No working days in this period.')
          review(check.days)
        }
      } else {
        if (live) await rpc.leave.applications.apply({ ...input, reason: reason.trim() })
        else add({ name: type.name, period: period + ' · ' + amount(days), status: 'Pending' })
        feedback(true)
        receipt(type.name + ' · ' + amount(days))
        open(undefined)
        change(1)
        if (live) live.refresh()
      }
    } catch (e) {
      review(0)
      notify(e instanceof Error ? e.message : 'Check your requests before trying again.')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  const illustration = (name: string) =>
    /sick|medical/i.test(name) ? 'Sick' : /casual/i.test(name) ? 'Casual' : 'Leave'
  const total = live ? live.leave : 15
  const summary = (
        <View style={[s.card, { backgroundColor: soft, overflow: 'hidden', gap: 3 }]}>
          <Shore tint={tint} active={active} />
          <Text style={[s.label, { color: deep }]}>Available paid leave</Text>
          <Text style={[s.big, { width: '66%' }]} numberOfLines={1} adjustsFontSizeToFit>
            {total == null ? '—' : amount(total)}
          </Text>
          <Tap label="View leave applications" onPress={() => {
            change(1)
            plan()
          }} style={{ alignSelf: 'flex-start' }}>
            <View
              style={[s.inline, { height: 36, backgroundColor: ink, borderRadius: 20, paddingHorizontal: 13 }]}
            >
              <Text style={[s.label, { color: accent }]}>
                {history?.filter((a) => a.status === 'Pending').length ?? '—'} pending
              </Text>
              <ArrowUpRight size={15} color={accent} />
            </View>
          </Tap>
        </View>
  )
  const choices = (
            <View style={{ gap: 10 }}>
              <Text style={preset ? [s.body, { color: deep }] : s.label}>
                {preset
                  ? 'Choose a balance for ' +
                    label(preset.start!) +
                    (preset.end && preset.end !== preset.start ? ' – ' + label(preset.end) : '')
                  : 'Choose a balance to plan your time off.'}
              </Text>
              {!balances?.length && (
                <Text style={s.body}>
                  {balances ? 'No balances yet.' : 'Balances unavailable. Refresh from More.'}
                </Text>
              )}
              {balances?.map(({ leaveType: b, available }, i) => (
                <Rise key={b.id} delay={Math.min(i, 5) * 42}>
                  <Tap label={'Plan ' + b.name} onPress={() => plan(b.id)}>
                    <View style={[s.card, s.row, { padding: 13, overflow: 'hidden' }, b.id === id && { backgroundColor: soft }]}>
                      <View style={[s.round, { width: 58, height: 58, borderRadius: 20, backgroundColor: soft }]}>
                        <Mini name={illustration(b.name)} tint={tint} />
                      </View>
                      <View style={{ flex: 1, gap: 4, marginHorizontal: 5 }}>
                        <Text style={s.body}>{b.name}</Text>
                        <Text style={s.label}>{b.allowHalfDay ? 'Full or half day' : 'Full days'}</Text>
                      </View>
                      <View style={{ alignItems: 'center', width: 90, gap: 3 }}>
                        <Text
                          style={[s.title, { color: deep, fontSize: available === null ? 16 : 23 }]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {available === null ? 'Unpaid' : available}
                        </Text>
                        <Text style={s.label}>
                          {available === null ? 'Plan leave' : available === 1 ? 'day left' : 'days left'}
                        </Text>
                      </View>
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          right: 100,
                          top: -10,
                          bottom: -10,
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: paper }} />
                        {Array.from({ length: 7 }, (_, j) => (
                          <View
                            key={j}
                            style={{ width: 2, height: 4, borderRadius: 1, backgroundColor: '#DFDBD2' }}
                          />
                        ))}
                        <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: paper }} />
                      </View>
                    </View>
                  </Tap>
                </Rise>
              ))}
            </View>
  )
  const applications = (
            <View style={{ gap: 9 }}>
              {!!sent && (
                <Done text={(live ? 'Submitted' : 'Sample saved') + ' · ' + sent} tint={tint} />
              )}
              {!history?.length && (
                <Text style={s.body}>
                  {history ? 'No applications yet.' : 'History unavailable. Refresh from More.'}
                </Text>
              )}
              {history?.map((entry, i) => (
                <Rise key={i} delay={Math.min(i, 6) * 45}>
                <View style={[s.card, { gap: 6 }]}>
                  <View style={s.row}>
                    <Text style={[s.body, { flex: 1 }]}>{entry.name}</Text>
                    <Text
                      style={[
                        s.label,
                        {
                          backgroundColor: entry.status === 'Pending' ? soft : paper,
                          padding: 8,
                          borderRadius: 14,
                          color: ink,
                        },
                      ]}
                    >
                      {entry.status}
                    </Text>
                  </View>
                  <Text style={s.label}>{entry.period}</Text>
                </View>
                </Rise>
              ))}
            </View>
  )
  const form = balance && (
    <>
      <View style={[s.row, { paddingHorizontal: 4 }]}>
        <Mini name={illustration(balance.leaveType.name)} tint={tint} />
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{balance.leaveType.name}</Text>
          <Text style={s.label}>
            {balance.available === null ? 'Unpaid' : amount(balance.available) + ' available'}
          </Text>
        </View>
        <Tap label="Change leave type" onPress={() => plan()}>
          <View style={[s.button, { backgroundColor: 'white' }]}>
            <Text style={s.body}>Change</Text>
          </View>
        </Tap>
      </View>
      <View pointerEvents={busy ? 'none' : 'auto'} style={{ gap: 10 }}>
        {days ? (
          <Rise>
            <View style={[s.card, { gap: 12 }]}>
              <Text style={s.title}>Review leave</Text>
              <View style={[s.card, { backgroundColor: soft, gap: 5 }]}>
                <Text style={[s.label, { color: deep }]}>{live ? 'HRMS deduction' : 'Sample calendar days'}</Text>
                <Text style={s.big}>{amount(days)}</Text>
                <Text style={s.body}>{period}</Text>
                <Text style={s.label}>{half ? ['', 'First half', 'Second half'][half] : 'Full days'}</Text>
              </View>
              <Text style={s.body}>{reason.trim()}</Text>
              <Text style={s.label}>
                {live ? 'Submitting sends a real request for approval.' : 'Sample only. No request will be sent.'}
              </Text>
              <Tap label="Edit leave" onPress={() => review(0)}>
                <View style={[s.button, { backgroundColor: paper }]}>
                  <Text style={s.body}>Edit</Text>
                </View>
              </Tap>
            </View>
          </Rise>
        ) : (
          <>
            <View style={s.row}>
              {[start, end].map((n, i) => (
                <Tap
                  key={i}
                  style={{ flex: 1 }}
                  label={i ? 'Until' : 'From'}
                  onPress={() => {
                    editEnd(!!i)
                    move(monthOf(n ?? today))
                  }}
                >
                  <View
                    style={{
                      backgroundColor: !!i === last ? accent : 'white',
                      padding: 12,
                      borderRadius: 18,
                      gap: 3,
                    }}
                  >
                    <Text style={[s.label, { color: ink }]}>{i ? 'Until' : 'From'}</Text>
                    <Text style={s.body}>{n === undefined ? 'Choose date' : label(n)}</Text>
                  </View>
                </Tap>
              ))}
            </View>
            <View style={[s.card, { padding: 10, gap: 6 }]}>
              <View style={s.row}>
                <Tap label="Previous month" onPress={() => move(month - 1)}>
                  <View style={s.round}>
                    <ChevronLeft color={ink} size={18} />
                  </View>
                </Tap>
                <Text style={s.title}>
                  {new Date(first).toLocaleDateString('en-GB', {
                    timeZone: 'UTC',
                    month: 'long',
                    year: 'numeric',
                  })}
                </Text>
                <Tap label="Next month" onPress={() => move(month + 1)}>
                  <View style={s.round}>
                    <ChevronRight color={ink} size={18} />
                  </View>
                </Tap>
              </View>
              <View style={{ flexDirection: 'row' }}>
                {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
                  <Text style={[s.label, { flex: 1, textAlign: 'center' }]} key={d}>
                    {d}
                  </Text>
                ))}
              </View>
              <PageSwap page={month}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {Array.from({ length: lead + length }, (_, i) => {
                    const n = first + (i - lead) * day,
                      edge = n === start || n === end,
                      inside = start !== undefined && end !== undefined && n >= start && n <= end
                    return (
                      <View key={i} style={{ width: '14.285%', paddingVertical: 2 }}>
                        {i >= lead && (
                          <Tap label={label(n)} selected={inside} onPress={() => pick(n)}>
                            <View
                              style={{
                                height: 37,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: inside ? soft : 'white',
                                borderTopLeftRadius: start === n ? 18 : 0,
                                borderBottomLeftRadius: start === n ? 18 : 0,
                                borderTopRightRadius: end === n ? 18 : 0,
                                borderBottomRightRadius: end === n ? 18 : 0,
                              }}
                            >
                              <View
                                style={{
                                  backgroundColor: edge ? ink : 'transparent',
                                  borderRadius: 18,
                                  width: 36,
                                  height: 36,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Text style={[s.body, { color: edge ? accent : ink }]}>{i - lead + 1}</Text>
                                {today === n && (
                                  <View
                                    style={{
                                      height: 4,
                                      width: 4,
                                      backgroundColor: edge ? accent : deep,
                                      borderRadius: 3,
                                      position: 'absolute',
                                      bottom: 3,
                                    }}
                                  />
                                )}
                              </View>
                            </View>
                          </Tap>
                        )}
                      </View>
                    )
                  })}
                </View>
              </PageSwap>
              <View style={s.row}>
                {['Today', 'Tomorrow', 'Next 3 days'].map((title, i) => (
                  <Tap
                    key={title}
                    label={title}
                    onPress={() => setDates(today + (i ? day : 0), today + (i === 2 ? 3 : i) * day)}
                    style={{ flex: 1 }}
                  >
                    <View style={[s.button, { backgroundColor: paper, paddingHorizontal: 2, minHeight: 38 }]}>
                      <Text style={[s.label, { color: ink }]}>{title}</Text>
                    </View>
                  </Tap>
                ))}
              </View>
            </View>
            {balance.leaveType.allowHalfDay && start !== undefined && start === end && (
              <Segments
                items={['Full day', 'First half', 'Second half']}
                index={half}
                select={choose}
                tint={tint}
              />
            )}
            <TextInput
              accessibilityLabel="Reason for leave"
              placeholder="Reason for leave"
              multiline
              maxLength={500}
              value={reason}
              onChangeText={why}
              style={[s.field, { backgroundColor: 'white', borderRadius: 18, minHeight: 54 }]}
            />
          </>
        )}
        {!!note && (
          <Text accessibilityLiveRegion="polite" style={[s.body, { color: '#963221' }]}>
            {note}
          </Text>
        )}
        <Tap label={days ? 'Submit leave request' : 'Preview leave'} onPress={send}>
          <View style={[s.button, { backgroundColor: ink }]}>
            <Text style={[s.body, { color: accent }]}>
              {busy ? 'Please wait…' : days ? 'Submit leave request' : 'Preview leave'}
            </Text>
          </View>
        </Tap>
      </View>
    </>
  )
  // With room beside the balances, the form or the applications stay in view next to them.
  if (beside)
    return (
      <Columns
        left={
          <>
            {summary}
            {choices}
          </>
        }
        right={
          form || (
            <>
              <Text style={[s.title, { paddingHorizontal: 4 }]}>Applications</Text>
              {applications}
              {ideas?.(usePreset)}
            </>
          )
        }
      />
    )
  if (form) return form
  return (
    <>
      {summary}
      <Segments items={['Balances', 'Applications']} index={tab} select={change} tint={tint} />
      <PageSwap page={tab}>{tab === 0 ? choices : applications}</PageSwap>
    </>
  )
}
