import { useId, useMemo, useLayoutEffect, useEffect, useState, useRef } from 'react'
import { dateText, type LiveData } from './Live'
import { InrLine } from './InrRate'
import { useWalletSound } from './WalletSound'
import { Easing, ScrollView, PanResponder, Platform, Animated, Text, View } from 'react-native'
import { usePersonal } from './Choices'
import { ChevronDown, Volume2, VolumeX, ArrowUpRight, Eye, EyeOff, ShieldCheck } from 'lucide-react-native'
import Svg, { Circle, G, Path, Defs, Stop, LinearGradient, Rect } from 'react-native-svg'
import { feedback, useReduced, Rise, PrivateText, Tap, useFloat } from './Motion'
import { Segments, ui as s } from './Workspace'
import { ink, paper, tints, type Tint } from './theme'

const sampleSlips = [
  { month: 'November', period: '26 Oct – 25 Nov', variable: 2400, tax: 2800 },
  { month: 'October', period: '26 Sep – 25 Oct', variable: 4800, tax: 3000 },
  { month: 'September', period: '26 Aug – 25 Sep', variable: 1200, tax: 2600 },
]
const sum = (lines: { amount: number }[]) =>
  lines.reduce((total, line) => total + Math.round(line.amount * 100), 0) / 100
const samplePay = sampleSlips.map((slip, i) => ({
  design: 10 - i,
  month: slip.month + ' 2026',
  period: slip.period,
  earnings: [
    { name: 'Basic salary', amount: 40000 },
    { name: 'House rent allowance', amount: 16000 },
    { name: 'Special allowance', amount: 16000 },
    { name: 'Incentive', amount: slip.variable },
  ],
  deductions: [
    { name: 'Provident fund', amount: 1800 },
    { name: 'Professional tax', amount: 200 },
    { name: 'Income tax', amount: slip.tax },
    { name: 'Canteen', amount: 1200 },
  ],
  ready: true,
  verified: true,
}))
type Line = { name: string; amount: number }
type Slip = {
  design: number
  month: string
  period: string
  earnings: Line[]
  deductions: Line[]
  verified: boolean
  ready: boolean
}
function changes(now: Slip, prior: Slip) {
  const rows = new Map<string, number>()
  for (const [slip, sign] of [
    [now, 1],
    [prior, -1],
  ] as const)
    for (const [lines, kind] of [
      [slip.earnings, 1],
      [slip.deductions, -1],
    ] as const)
      for (const l of lines) {
        const key = (kind === -1 ? 'Deduction · ' : '') + l.name
        rows.set(key, (rows.get(key) ?? 0) + sign * kind * Math.round(l.amount * 100))
      }
  return [...rows].filter(([, v]) => v !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
}

// The finish belongs to the pay month, so a newly released slip never recolours older ones.
const finishes = [
  ['#203555', '#A9DCFF'],
  ['#502942', '#FFC3CA'],
  ['#163F39', '#8AE6C6'],
  ['#392755', '#DDC7FF'],
  ['#553420', '#FFCD87'],
  ['#173E51', '#90E6EB'],
  ['#3F4021', '#DFEA8A'],
  ['#512634', '#FFB0AD'],
  ['#35295E', '#D6C4FF'],
  ['#0E4544', '#95EDCF'],
  [ink, ''],
  ['#5B3024', '#FFD0A1'],
]
function finish(slip: Slip, tint: Tint) {
  const [base, foil] = finishes[slip.design]
  return [base, foil || tints[tint][0]]
}
function CardArt({ slip, tint, active }: { slip: Slip; tint: Tint; active: boolean }) {
  const [base, foil] = finish(slip, tint)
  const phase = useFloat(5200, active)
  const id = 'print' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const scene = slip.design % 3
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 29, backgroundColor: base }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 354 246" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0%" y1="100%" x2="96%" y2="0%">
            <Stop offset="0%" stopColor="#080C14" stopOpacity={0.56} />
            <Stop offset="59%" stopColor={base} stopOpacity={0.1} />
            <Stop offset="100%" stopColor={foil} stopOpacity={0.37} />
          </LinearGradient>
        </Defs>
        <Rect width={354} height={246} fill={'url(#' + id + ')'} />
      </Svg>
      <Animated.View
        style={{
          position: 'absolute',
          right: 0,
          top: 24,
          width: '60%',
          height: 188,
          transform: [{ translateY: Animated.multiply(phase, 4) }],
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 211 188" preserveAspectRatio="xMaxYMid slice">
          <Circle cx={143} cy={75} r={37} fill={foil} opacity={0.17} />
          {[43, 51, 62, 77, 95, 117, 145].map((r) => (
            <Circle
              key={r}
              cx={143}
              cy={75}
              r={r}
              stroke={foil}
              strokeOpacity={0.19}
              strokeWidth={0.7}
              fill="none"
            />
          ))}
          {Array.from({ length: 18 }, (_, j) => (
            <Path
              key={j}
              d={`M${143 - Math.sqrt(900 - (j * 3.25 - 28) ** 2)} ${47 + j * 3.25}H${143 + Math.sqrt(900 - (j * 3.25 - 28) ** 2)}`}
              stroke={foil}
              strokeWidth={j < 9 ? 3.1 : 1.8}
            />
          ))}
          {scene === 0 ? (
            <G>
              <Path d="M28 145L123 94 150 108 192 67 224 80V188H28Z" fill={base} />
              {Array.from({ length: 25 }, (_, i) => (
                <Path
                  key={i}
                  d={`M10 ${154 + i * 3}L121 ${94 + i * 4}l27 12 45 -38L230 ${88 + i * 3}`}
                  stroke={foil}
                  opacity={0.7 - i * 0.024}
                  strokeWidth={0.9}
                  fill="none"
                />
              ))}
            </G>
          ) : scene === 1 ? (
            <G>
              <Path d="M0 157Q105 155 150 94T242 87V189H0" fill={base} />
              {Array.from({ length: 28 }, (_, i) => (
                <Path
                  key={i}
                  d={`M-2 ${159 + i * 2}C100 ${167 - i * 3} 146 ${76 + i * 5} 222 ${63 + i * 3}`}
                  stroke={foil}
                  opacity={0.74 - i * 0.019}
                  strokeWidth={1}
                  fill="none"
                />
              ))}
            </G>
          ) : (
            <G>
              <Path d="M40 149Q117 109 142 113T225 104V188H40Z" fill={base} />
              {Array.from({ length: 17 }, (_, i) => (
                <Path
                  key={i}
                  d={`M${62 + i * 3} ${120 + i * 4}q50 -10 88 -5t65 -10`}
                  stroke={foil}
                  opacity={0.58 - i * 0.028}
                  fill="none"
                />
              ))}
              <Path d="M133 117L149 87V117ZM152 90L164 117H152ZM129 120H167L160 125H136Z" fill={foil} />
            </G>
          )}
        </Svg>
      </Animated.View>
      <Svg width="100%" height="100%" style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id={id + 'v'} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="43%" stopColor={base} stopOpacity={0} />
            <Stop offset="78%" stopColor={base} />
            <Stop offset="100%" stopColor="#050914" stopOpacity={0.53} />
          </LinearGradient>
          <LinearGradient id={id + 'h'} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="27%" stopColor={base} />
            <Stop offset="66%" stopColor={base} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#' + id + 'h)'} />
        <Rect width="100%" height="100%" fill={'url(#' + id + 'v)'} />
      </Svg>
    </View>
  )
}

// The lock masks immediately. Only the decorative cover and the newly revealed digits animate.
function PrivacySeal({ visible, accent, toggle }: { visible: boolean; accent: string; toggle: () => void }) {
  const reduced = useReduced()
  const open = useRef(new Animated.Value(visible ? 1 : 0)).current
  const time = useRef(new Animated.Value(0)).current
  useLayoutEffect(() => {
    time.setValue(0)
    if (reduced) {
      open.setValue(visible ? 1 : 0)
      return
    }
    const flip = Animated.spring(open, {
      toValue: visible ? 1 : 0,
      stiffness: 350,
      damping: 23,
      mass: 0.72,
      useNativeDriver: true,
    })
    const timer = Animated.timing(time, {
      toValue: 1,
      duration: 15000,
      easing: Easing.linear,
      useNativeDriver: true,
      isInteraction: false,
    })
    flip.start()
    if (visible) timer.start()
    return () => {
      flip.stop()
      timer.stop()
    }
  }, [visible, reduced, open, time])
  return (
    <Tap label={visible ? 'Hide salary' : 'Reveal salary'} onPress={toggle}>
      <View
        style={{
          width: 46,
          height: 46,
          borderRadius: 24,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#12151CD9',
          borderWidth: 1,
          borderColor: '#FFFFFF46',
        }}
      >
        {visible && !reduced && (
          <Animated.View
            style={{
              position: 'absolute',
              width: 44,
              height: 44,
              alignItems: 'center',
              transform: [{ rotate: time.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
            }}
          >
            <View style={{ width: 6, height: 6, marginTop: -2, borderRadius: 3, backgroundColor: accent }} />
          </Animated.View>
        )}
        <Animated.View
          style={{
            transform: [
              { rotate: open.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) },
              { scale: open.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.6, 1] }) },
            ],
          }}
        >
          {visible ? <EyeOff color={accent} size={20} /> : <Eye color="white" size={20} />}
        </Animated.View>
      </View>
    </Tap>
  )
}

function Wallet({
  slips,
  index,
  set,
  tint,
  active,
  hide,
  request,
  rail,
  render,
}: {
  slips: Slip[]
  index: number
  set: (i: number) => void
  tint: Tint
  active: boolean
  hide: () => void
  rail: Animated.Value
  request: React.RefObject<((next: number) => void) | null>
  render: (position: number, front: boolean) => React.ReactNode
}) {
  const reduced = useReduced()
  // Retire the outgoing transform with its card. Rewinding it in place flashes
  // the old card on top of the incoming one for a native frame.
  const drag = useMemo(() => new Animated.Value(0), [index])
  const [target, preview] = useState<number>()
  const width = useRef(350)
  const moving = useRef(false)
  const ticket = useRef(0)
  const stack = (at: number) =>
    [at + 1, at - 1, at + 2, at - 2]
      .filter((i) => slips[i])
      .slice(0, 2)
      .reverse()
  const behind = stack(index)
  const reset = () => {
    ticket.current++
    moving.current = false
    drag.setValue(0)
    rail.setValue(index)
    preview(undefined)
  }
  useLayoutEffect(() => {
    reset()
    return () => {
      ticket.current++
      drag.stopAnimation()
      rail.stopAnimation()
    }
  }, [index, active, reduced, drag, rail])
  const restore = () => {
    const id = ++ticket.current
    if (reduced) return reset()
    const spring = { damping: 32, stiffness: 315, mass: 0.83, useNativeDriver: true }
    Animated.parallel([
      Animated.spring(drag, { ...spring, toValue: 0 }),
      Animated.spring(rail, { ...spring, toValue: index }),
    ]).start(({ finished }) => {
      if (finished && ticket.current === id) preview(undefined)
    })
  }
  function travel(next: number, distance = 0) {
    if (!active || next === index || !slips[next] || moving.current) return
    hide()
    if (reduced) {
      feedback()
      set(next)
      return
    }
    const id = ++ticket.current
    moving.current = true
    preview(next)
    const timing = {
      duration: Math.round(260 - Math.min(1, distance) * 135),
      easing: Easing.bezier(0.26, 0.61, 0.32, 1),
      useNativeDriver: true,
    }
    Animated.parallel([
      Animated.timing(drag, { ...timing, toValue: next > index ? -1 : 1 }),
      Animated.timing(rail, { ...timing, toValue: next }),
    ]).start(({ finished }) => {
      if (ticket.current !== id) return
      moving.current = false
      if (finished) {
        set(next)
        feedback()
      } else reset()
    })
  }
  useLayoutEffect(() => {
    request.current = travel
    return () => {
      request.current = null
    }
  })
  const pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) =>
      !moving.current && slips.length > 1 && Math.abs(g.dx) > 7 && Math.abs(g.dx) > Math.abs(g.dy) * 1.45,
    onPanResponderGrant: () => {
      ticket.current++
      drag.stopAnimation()
      rail.stopAnimation()
      hide()
    },
    onPanResponderMove: (_, g) => {
      if (reduced) return
      const next = index + (g.dx < 0 ? 1 : -1)
      const valid = !!slips[next]
      preview(valid ? next : undefined)
      const offset = g.dx / width.current
      const position = valid ? Math.max(-0.98, Math.min(0.98, offset)) : 0.06 * Math.tanh(offset * 5)
      drag.setValue(position)
      rail.setValue(valid ? index - position : index)
    },
    onPanResponderRelease: (_, g) => {
      const next = index + (g.dx < 0 ? 1 : -1)
      if (
        slips[next] &&
        (Math.abs(g.dx) > width.current * 0.17 || (Math.abs(g.dx) > 16 && g.vx * g.dx > 0 && Math.abs(g.vx) > 0.5))
      ) {
        travel(next, Math.abs(g.dx) / width.current)
      } else restore()
    },
    onPanResponderTerminate: restore,
  })
  const phase = drag.interpolate({ inputRange: [-1, 0, 1], outputRange: [1, 0, 1], extrapolate: 'clamp' })
  const shadow = {
    shadowColor: '#1D1923',
    shadowOpacity: 0.2,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 2 },
  }
  const next = target !== undefined && target !== index && slips[target] ? target : undefined
  const incoming = next === undefined ? behind : stack(next)
  return (
    <View
      {...pan.panHandlers}
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width || 350
      }}
      style={{ width: '100%', ...(Platform.OS === 'web' && { touchAction: 'pan-y' as const }) }}
    >
      {behind.map((i, n) => {
        const depth = behind.length - n
        const [base, foil] = finish(slips[i], tint)
        const [newBase, newFoil] = finish(slips[incoming[n]], tint)
        return (
          <View key={n} pointerEvents="none" style={{ height: 11, marginHorizontal: depth * 14 }}>
            <View style={{ height: 70, borderRadius: 30, backgroundColor: base, overflow: 'hidden' }}>
              <View style={{ position: 'absolute', inset: 0, backgroundColor: foil, opacity: 0.36 }} />
              {i !== incoming[n] && (
                <Animated.View
                  style={{ position: 'absolute', inset: 0, backgroundColor: newBase, opacity: phase }}
                >
                  <View style={{ position: 'absolute', inset: 0, backgroundColor: newFoil, opacity: 0.36 }} />
                </Animated.View>
              )}
            </View>
          </View>
        )
      })}
      <View>
        {/* A single keyed list lets React promote the actual preview, including
            its SVG gradients, text and shadow, without painting a replacement. */}
        {(next === undefined ? [index] : [next, index]).map((position) => {
          const front = position === index
          return (
            <Animated.View
              key={position}
              pointerEvents={front ? 'auto' : 'none'}
              accessibilityElementsHidden={!front}
              importantForAccessibility={front ? 'auto' : 'no-hide-descendants'}
              aria-hidden={!front}
              style={[
                shadow,
                { borderRadius: 29, backgroundColor: finish(slips[position], tint)[0] },
                front
                  ? {
                      transform: [
                        { translateX: Animated.multiply(drag, width.current + 42) },
                        { translateY: Animated.multiply(phase, 12) },
                        { rotate: drag.interpolate({ inputRange: [-1, 1], outputRange: ['-7deg', '7deg'] }) },
                      ],
                    }
                  : {
                      position: 'absolute',
                      inset: 0,
                      shadowOpacity: Animated.multiply(phase, shadow.shadowOpacity),
                      transform: [
                        { translateY: phase.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) },
                        { scale: phase.interpolate({ inputRange: [0, 1], outputRange: [0.91, 1] }) },
                      ],
                    },
              ]}
            >
              {render(position, front)}
            </Animated.View>
          )
        })}
      </View>
    </View>
  )
}

function PrivacyClock() {
  const [seconds, set] = useState(15)
  useEffect(() => {
    const end = Date.now() + 15000
    const timer = setInterval(() => set(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [])
  return <Text style={[s.label, { fontVariant: ['tabular-nums'] }]}>Hides in {seconds}s</Text>
}

function Explain({
  toggle,
  slip,
  prior,
  visible,
  money,
  tint,
  loans,
}: {
  toggle: () => void
  slip: Slip
  prior?: Slip
  visible: boolean
  money: (v: number) => string
  tint: Tint
  loans?: () => void
}) {
  const [q, pick] = useState(0)
  const [accent, soft, , , deep] = tints[tint]
  const lines = q === 1 ? slip.deductions : slip.earnings.filter((l) => /\bo\.?t\b|over[ -]?time/i.test(l.name))
  const diff = prior?.verified ? changes(slip, prior) : undefined
  const signed = (v: number) => (v > 0 ? '+' : '') + money(v / 100)
  return (
    <View style={[s.card, { gap: 10 }]}>
      <Text style={s.title}>Pay insights</Text>
      <Segments tint={tint} items={['Changes', 'Deductions', 'Overtime']} index={q} select={pick} />
      <Rise key={q}>
        <View style={{ gap: 10 }}>
          {!visible ? (
            <Tap label="Reveal pay insights" onPress={toggle}>
              <View style={[s.inline, { minHeight: 44, gap: 10 }]}>
                <View style={[s.round, { backgroundColor: soft }]}>
                  <Eye size={17} color={deep} />
                </View>
                <Text style={[s.body, { flex: 1 }]}>
                  {['Reveal pay changes', 'Reveal deductions', 'Reveal overtime'][q]}
                </Text>
                <Text style={s.label}>15 sec</Text>
              </View>
            </Tap>
          ) : q === 0 ? (
            diff && prior ? (
              <>
                <View style={[s.row, { backgroundColor: soft, padding: 12, borderRadius: 17 }]}>
                  <Text style={[s.body, { flex: 1 }]}>Since {prior.month}</Text>
                  <Text style={[s.title, { color: deep }]}>{signed(diff.reduce((a, [, v]) => a + v, 0))}</Text>
                </View>
                {diff.map(([name, v]) => (
                  <View key={name} style={s.row}>
                    <Text style={[s.label, { flex: 1 }]}>{name}</Text>
                    <Text style={s.body}>{signed(v)}</Text>
                  </View>
                ))}
                <Text style={s.label}>
                  {diff.length
                    ? 'Impact on take-home pay. Lower deductions add to your net pay.'
                    : 'No change in recorded components.'}
                </Text>
              </>
            ) : (
              <Text style={s.label}>No earlier comparable breakdown available.</Text>
            )
          ) : lines.length ? (
            <>
              {lines.map((l, i) => (
                <View key={i} style={s.row}>
                  <Text style={[s.label, { flex: 1 }]}>{l.name}</Text>
                  <Text style={s.body}>{money(l.amount)}</Text>
                </View>
              ))}
              <Text style={s.body}>Total · {money(sum(lines))}</Text>
            </>
          ) : (
            <Text style={s.label}>
              {q === 2 ? 'No separate overtime line on this payslip.' : 'No recorded deductions.'}
            </Text>
          )}
        </View>
      </Rise>
      {loans && (
        <Tap label="Loan balances" onPress={loans}>
          <View style={[s.row, { minHeight: 44 }]}>
            <Text style={s.body}>Outstanding loans</Text>
            <View style={{ backgroundColor: accent, borderRadius: 16, padding: 7 }}>
              <ArrowUpRight size={17} color={ink} />
            </View>
          </View>
        </Tap>
      )}
    </View>
  )
}

function SalaryGroup({
  title,
  color,
  selected,
  onPress,
  amount,
  children,
}: {
  title: string
  color: string
  selected: boolean
  onPress: () => void
  amount: React.ReactNode
  children: React.ReactNode
}) {
  const reduced = useReduced()
  const [height, measure] = useState(0)
  const progress = useRef(new Animated.Value(0)).current
  useLayoutEffect(() => {
    const toValue = selected ? 1 : 0
    if (reduced) return progress.setValue(toValue)
    // Measure wrapped labels once per layout and reverse from the current height.
    const animation = Animated.timing(progress, {
      toValue,
      duration: selected ? 265 : 210,
      easing: Easing.bezier(0.22, 0.72, 0.24, 1),
      useNativeDriver: false,
    })
    animation.start()
    return () => animation.stop()
  }, [selected, reduced, progress])
  return (
    <View>
      <Tap label={title} selected={selected} onPress={onPress}>
        <View style={[s.row, { minHeight: 44, gap: 8 }]}>
          <View style={{ height: 10, width: 10, borderRadius: 5, backgroundColor: color }} />
          <Text style={[s.body, { flex: 1 }]}>{title}</Text>
          {amount}
          <Animated.View
            style={{
              transform: [
                { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) },
              ],
            }}
          >
            <ChevronDown size={16} color={ink} />
          </Animated.View>
        </View>
      </Tap>
      <Animated.View
        aria-hidden={!selected}
        accessibilityElementsHidden={!selected}
        importantForAccessibility={selected ? 'auto' : 'no-hide-descendants'}
        style={{ height: Animated.multiply(progress, height), opacity: progress, overflow: 'hidden' }}
      >
        <View
          onLayout={(e) => measure(e.nativeEvent.layout.height)}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, paddingTop: 4 }}
        >
          {children}
        </View>
      </Animated.View>
    </View>
  )
}

// The agreed fixed CTC is authoritative. Annualising individual monthly lines
// can differ by a few paise. Performance pay belongs only in the annual package.
function SalaryStructure({
  live,
  tint,
  money,
  visible,
  toggle,
}: {
  live?: LiveData
  tint: Tint
  money: (v: number) => string
  visible: boolean
  toggle: () => void
}) {
  const [period, choose] = useState(0)
  const [expanded, expand] = useState<string>()
  const [accent, soft, , , deep, shade] = tints[tint]
  const salary = live?.profile?.salary
  const id = 'salary' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const reduced = useReduced()
  const turn = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const toValue = period + (visible ? 1 : 0)
    if (reduced) return turn.setValue(toValue)
    const motion = Animated.spring(turn, {
      toValue,
      stiffness: 140,
      damping: 19,
      mass: 0.85,
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [visible, period, reduced, turn])
  if (live && !salary)
    return (
      <View style={s.card}>
        <Text style={s.title}>Salary structure unavailable</Text>
        <Text style={s.label}>
          {live.profile
            ? 'No current salary structure is available for this profile.'
            : 'Your profile could not be loaded. Refresh records in More to try again.'}
        </Text>
      </View>
    )
  const fixed = salary ? salary.annualCtc : 936000
  const performance = salary ? salary.performancePayAnnual : 144000
  const total = (Math.round(fixed * 100) + Math.round((performance ?? 0) * 100)) / 100
  const monthly = period === 1
  const lines = salary
    ? salary.lines.map((line) => ({
        name: line.salaryComponent.name,
        amount: line.monthlyAmount,
        kind: line.salaryComponent.kind,
      }))
    : [
        ...samplePay[0].earnings.slice(0, 3).map((line) => ({ ...line, kind: 'EARNING' })),
        { name: 'Employer contributions', amount: 6000, kind: 'EMPLOYER_CONTRIBUTION' },
      ]
  const groups = [
    {
      title: 'Fixed gross',
      color: accent,
      description: 'Earnings before tax, employee contributions and other deductions.',
      items: lines.filter((l) => l.kind === 'EARNING'),
    },
    {
      title: 'Employer contributions',
      color: '#79CEC1',
      description: 'Paid by your employer as part of fixed CTC. These amounts do not go into your take-home pay.',
      items: lines.filter((l) => l.kind === 'EMPLOYER_CONTRIBUTION'),
    },
    {
      title: 'Other components',
      color: '#BCB0E9',
      description: 'Other components recorded in your salary structure.',
      items: lines.filter((l) => l.kind !== 'EARNING' && l.kind !== 'EMPLOYER_CONTRIBUTION'),
    },
  ].filter((group) => group.items.length)
  const cost = sum(lines)
  const amount = (v: number) => (monthly ? v : (Math.round(v * 100) * 12) / 100)
  return (
    <>
      <View style={[s.card, { backgroundColor: '#171C29', overflow: 'hidden', padding: 19, gap: 12 }]}>
        <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={id} x1="0%" y1="100%" x2="100%" y2="0%">
                <Stop offset="0" stopColor="#111826" />
                <Stop offset="0.54" stopColor="#202437" />
                <Stop offset="1" stopColor={shade} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
          </Svg>
          <Animated.View
            style={{
              position: 'absolute',
              right: -74,
              top: -25,
              width: 230,
              height: 230,
              transform: [{ rotate: turn.interpolate({ inputRange: [0, 2], outputRange: ['0deg', '51deg'] }) }],
            }}
          >
            <Svg width={230} height={230} viewBox="-115 -115 230 230">
              {Array.from({ length: 42 }, (_, i) => (
                <Path
                  key={i}
                  d="M0 -109 C55 -92 64 -35 0 -13 C-64 -35 -55 -92 0 -109Z"
                  transform={'rotate(' + (i * 360) / 42 + ')'}
                  stroke={accent}
                  strokeWidth={0.72}
                  opacity={0.33}
                  fill="none"
                />
              ))}
              {[22, 54, 92, 112].map((r) => (
                <Circle key={r} r={r} stroke={accent} opacity={0.5} strokeWidth={0.6} fill="none" />
              ))}
            </Svg>
          </Animated.View>
        </View>
        <View style={s.row}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[s.body, { color: accent }]}>Total annual CTC</Text>
            <Text style={[s.label, { color: '#E1E4EC' }]}>
              Effective {salary ? dateText(salary.effectiveFrom) : '1 Oct 2026'}
            </Text>
          </View>
          <PrivacySeal visible={visible} accent={accent} toggle={toggle} />
        </View>
        <View style={{ minHeight: 44, justifyContent: 'center' }}>
          <PrivateText
            visible={visible}
            value={money(total)}
            style={[s.big, { color: paper, fontSize: visible && money(total).length > 10 ? 23 : 34 }]}
          />
          {visible && salary && <InrLine amount={total} currency={salary.currency} color="#E1E4EC" />}
        </View>
        <View
          style={[
            s.row,
            { backgroundColor: '#101522E8', borderRadius: 18, padding: 14, gap: 12, alignItems: 'flex-start' },
          ]}
        >
          {['Fixed CTC', 'Performance pay'].map((title, i) => (
            <View key={title} style={{ flex: 1, gap: 6 }}>
              <Text style={[s.label, { color: '#DBDFEB' }]}>{title}</Text>
              {visible && i === 1 && performance == null ? (
                <Text style={[s.body, { color: paper }]}>—</Text>
              ) : (
                <PrivateText
                  visible={visible}
                  value={money(i ? (performance ?? 0) : fixed)}
                  style={[s.body, { color: i ? paper : accent, fontSize: 16 }]}
                />
              )}
            </View>
          ))}
        </View>
      </View>
      <View style={s.card}>
        <View style={s.row}>
          <Text style={s.title}>Fixed pay</Text>
          <View style={s.inline}>
            <ShieldCheck size={15} color={deep} />
            {visible ? <PrivacyClock /> : <Text style={s.label}>Private</Text>}
          </View>
        </View>
        {lines.length ? (
          <>
            <Segments items={['Annual', 'Monthly']} index={period} select={choose} tint={tint} />
            <View style={{ height: 9, overflow: 'hidden', borderRadius: 6, backgroundColor: paper }}>
              {visible && cost > 0 && (
                <Rise>
                  <View style={{ height: 9, flexDirection: 'row', gap: 3 }}>
                    {groups.map((g) => (
                      <View
                        key={g.title}
                        style={{ flex: Math.max(0, sum(g.items)), backgroundColor: g.color, borderRadius: 5 }}
                      />
                    ))}
                  </View>
                </Rise>
              )}
            </View>
            {groups.map(({ title, items, color, description }) => {
              const selected = expanded === title
              return (
                <SalaryGroup
                  key={title}
                  title={title}
                  color={color}
                  selected={selected}
                  onPress={() => expand(selected ? undefined : title)}
                  amount={
                    <Rise key={visible ? period : 'hidden'}>
                      <PrivateText visible={visible} value={money(amount(sum(items)))} style={s.body} />
                    </Rise>
                  }
                >
                  <View style={{ gap: 12, backgroundColor: paper, padding: 14, borderRadius: 15 }}>
                    <Text style={[s.label, { lineHeight: 18 }]}>{description}</Text>
                    {items.map((line, i) => (
                      <View key={i} style={s.row}>
                        <Text style={[s.label, { flex: 1 }]}>{line.name}</Text>
                        <PrivateText visible={visible} value={money(amount(line.amount))} style={s.body} />
                      </View>
                    ))}
                  </View>
                </SalaryGroup>
              )
            })}
            <View style={[s.row, { padding: 14, borderRadius: 16, backgroundColor: soft }]}>
              <Text style={[s.body, { color: deep, flex: 1 }]}>
                {monthly ? 'Monthly fixed CTC' : 'Annual fixed CTC'}
              </Text>
              <Rise key={visible ? period : 'hidden'}>
                <PrivateText visible={visible} value={money(monthly ? cost : fixed)} style={s.body} />
              </Rise>
            </View>
            {visible && !monthly && amount(cost) !== fixed && (
              <Text style={s.label}>
                Annual components use monthly amounts × 12. The total shows your recorded annual fixed CTC.
              </Text>
            )}
          </>
        ) : (
          <Text style={s.label}>No component breakdown is available for this salary.</Text>
        )}
        <Text style={[s.label, { lineHeight: 18 }]}>
          Performance pay is separate from fixed pay. Your payslip shows actual payments and deductions.
        </Text>
        {visible && salary?.note ? <Text style={[s.body, s.rule]}>{salary.note}</Text> : null}
      </View>
    </>
  )
}

export function Pay({
  tint,
  active,
  live,
  initial = 0,
  loans,
}: {
  initial?: number
  loans?: () => void
  tint: Tint
  active: boolean
  live?: LiveData
}) {
  const [tab, setTab] = useState(0)
  const { choices, change } = usePersonal()
  const [requested, select] = useState(initial)
  const index = Math.min(requested, Math.max(0, (live ? (live.slips?.length ?? 0) : samplePay.length) - 1))
  const months = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const [width, measure] = useState(0)
  const reduced = useReduced()
  const slot = Math.max(
    live ? 91 : 70,
    width / Math.min(4, Math.max(1, live ? (live.slips?.length ?? 0) : samplePay.length)),
  )
  useLayoutEffect(() => {
    if (tab === 0 && width)
      months.current?.scrollTo({ x: Math.max(0, (index + 0.5) * slot - width / 2), animated: !reduced })
  }, [index, width, slot, tab, reduced])
  const [open, reveal] = useState(false)
  const cue = useWalletSound(active)
  const toggle = () => {
    cue(open ? 'hide' : 'reveal')
    reveal(!open)
  }
  const rail = useRef(new Animated.Value(index)).current
  const [accent, soft, , mid, deep] = tints[tint]
  const visible = active && open
  const request = useRef<((next: number) => void) | null>(null)
  useEffect(() => {
    if (!active) {
      reveal(false)
      return
    }
    if (open) {
      const id = setTimeout(() => reveal(false), 15000)
      return () => clearTimeout(id)
    }
  }, [open, active])
  const salary = live?.profile?.salary
  const money = (v: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: tab && salary ? salary.currency : 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(v)
  const slips = live
    ? (live.slips?.map((item) => ({
        design: item.payMonth.getUTCMonth(),
        month: item.payMonth.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
        period: dateText(item.payFrom) + ' – ' + dateText(item.payTo),
        earnings: item.breakdown?.filter((line) => line.kind === 'EARNING') ?? [],
        deductions: item.breakdown?.filter((line) => line.kind === 'DEDUCTION') ?? [],
        ready: !!item.id,
        verified: !!item.breakdown?.length,
      })) ?? [])
    : samplePay
  const slip = slips[index]
  const prior = slips[index + 1]
  const comparable = !live || live.slips?.[index]?.company.code === live.slips?.[index + 1]?.company.code
  const switchMonth = (i: number) => {
    cue('land')
    select(i)
    reveal(false)
  }
  const earnings = slip?.earnings ?? [],
    deductions = slip?.deductions ?? []
  const available = tab ? !live || !!salary : slip?.verified
  const gross = sum(earnings),
    cut = sum(deductions),
    net = gross - cut
  const Icon = visible ? EyeOff : Eye
  return (
    <>
      {!live?.me.isFormerEmployee && (
        <Segments
          items={['Payslip', 'Salary structure']}
          tint={tint}
          index={tab}
          select={(v) => {
            reveal(false)
            setTab(v)
          }}
        />
      )}
      <Rise key={tab}>
        <View style={{ gap: 14 }}>
          {tab === 1 ? (
            <SalaryStructure live={live} tint={tint} money={money} visible={visible} toggle={toggle} />
          ) : !slip ? (
            <View style={s.card}>
              <Text style={s.body}>{!live?.slips ? 'Payslips unavailable' : 'No released payslips'}</Text>
            </View>
          ) : (
            <>
              <Wallet
                slips={slips}
                index={index}
                set={switchMonth}
                tint={tint}
                active={active}
                rail={rail}
                request={request}
                hide={() => reveal(false)}
                render={(position, front) => {
                  const slip = slips[position]
                  const [base, accent] = finish(slip, tint)
                  const visible = front && active && open
                  return !slip.verified ? (
                    <View style={[s.card, { minHeight: 246, backgroundColor: base, justifyContent: 'center' }]}>
                      <CardArt tint={tint} slip={slip} active={false} />
                      <Text style={[s.title, { color: accent }]}>{slip.month}</Text>
                      <Text style={[s.body, { color: paper }]}>
                        {slip.ready ? 'Breakdown unavailable' : 'Payslip being prepared'}
                      </Text>
                    </View>
                  ) : (
                    <View
                      style={[
                        s.card,
                        { backgroundColor: base, minHeight: 246, borderRadius: 29, padding: 21, gap: 18 },
                      ]}
                    >
                      <CardArt tint={tint} slip={slip} active={front && active} />
                      <View style={s.row}>
                        <View style={{ gap: 5 }}>
                          <Text style={[s.title, { fontSize: 23, color: paper }]}>{slip.month}</Text>
                          <Text style={[s.label, { color: '#ECEAE6' }]}>{slip.period}</Text>
                        </View>
                        <PrivacySeal visible={visible} accent={accent} toggle={toggle} />
                      </View>
                      <View style={{ gap: 4 }}>
                        <Text style={[s.label, { color: accent }]}>Take-home pay</Text>
                        <View style={{ height: 50, justifyContent: 'center' }}>
                          <PrivateText
                            visible={visible}
                            value={front ? money(net) : ''}
                            style={[s.big, { fontSize: visible ? 37 : 26, color: paper }]}
                          />
                        </View>
                      </View>
                      <View style={[s.row, { paddingTop: 3 }]}>
                        {['Gross pay', 'Deductions'].map((v, i) => (
                          <View key={v} style={{ flex: 1, gap: 4, alignItems: i ? 'flex-end' : 'flex-start' }}>
                            <Text style={[s.label, { color: '#E1E1DC' }]}>{v}</Text>
                            <PrivateText
                              visible={visible}
                              value={front ? money(i ? cut : gross) : ''}
                              style={[s.body, { color: 'white', fontSize: 17 }]}
                            />
                          </View>
                        ))}
                      </View>
                    </View>
                  )
                }}
              />
            </>
          )}
          {tab === 0 && slips.length > 0 && (
            <View style={{ gap: 7 }}>
              <ScrollView
                style={{ backgroundColor: '#ECEAE3', borderRadius: 23 }}
                horizontal
                showsHorizontalScrollIndicator={false}
                ref={months}
                onLayout={(e) => measure(e.nativeEvent.layout.width)}
                contentContainerStyle={{ flexDirection: 'row' }}
              >
                {slips.map((item, i) => (
                  <Tap
                    key={item.month + i}
                    style={{ width: slot, paddingHorizontal: 3 }}
                    label={'Open ' + item.month}
                    haptic={false}
                    selected={index === i}
                    onPress={() => {
                      if (i === index) return
                      request.current?.(i)
                    }}
                  >
                    <View style={[s.button, { paddingHorizontal: 3 }]}>
                      <Text style={s.body}>
                        {item.month.slice(0, 3)}
                        {live ? ' ' + item.month.slice(-4) : ''}
                      </Text>
                    </View>
                  </Tap>
                ))}
                <Animated.View
                  pointerEvents="none"
                  aria-hidden
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{
                    position: 'absolute',
                    top: 3,
                    left: 3,
                    bottom: 3,
                    width: slot - 6,
                    borderRadius: 20,
                    backgroundColor: ink,
                    overflow: 'hidden',
                    transform: [{ translateX: Animated.multiply(rail, slot) }],
                  }}
                >
                  {/* Clip the gold lettering to the moving pill, so neither label
                      changes contrast a frame before the selection reaches it. */}
                  <Animated.View
                    style={{
                      position: 'absolute',
                      left: -3,
                      top: 0,
                      bottom: 0,
                      flexDirection: 'row',
                      alignItems: 'center',
                      width: slot * slips.length,
                      transform: [{ translateX: Animated.multiply(rail, -slot) }],
                    }}
                  >
                    {slips.map((item, i) => (
                      <Text key={i} style={[s.body, { width: slot, textAlign: 'center', color: accent }]}>
                        {item.month.slice(0, 3)}
                        {live ? ' ' + item.month.slice(-4) : ''}
                      </Text>
                    ))}
                  </Animated.View>
                </Animated.View>
              </ScrollView>
              <View style={[s.row, { paddingHorizontal: 5 }]}>
                <View style={[s.inline, { flex: 1 }]}>
                  <ShieldCheck size={15} color={deep} />
                  <Text style={[s.label, { flexShrink: 1 }]}>
                    {visible ? (
                      <PrivacyClock />
                    ) : slips.length > 1 ? (
                      'Swipe cards · ' + (index + 1) + ' of ' + slips.length
                    ) : (
                      'Private payslip'
                    )}
                  </Text>
                </View>
                <Tap
                  label={choices.sound ? 'Mute wallet' : 'Enable wallet sound'}
                  onPress={() => change('sound', !choices.sound)}
                >
                  <View style={[s.inline, { gap: 5, minHeight: 38, paddingHorizontal: 8 }]}>
                    {choices.sound ? <Volume2 size={16} color={ink} /> : <VolumeX size={16} color={ink} />}
                    <Text style={s.label}>{choices.sound ? 'Sound on' : 'Muted'}</Text>
                  </View>
                </Tap>
              </View>
            </View>
          )}
          {available && !tab && (
            <>
              <Explain
                toggle={toggle}
                slip={slip}
                prior={comparable ? prior : undefined}
                visible={visible}
                tint={tint}
                money={money}
                loans={loans}
              />
              <View style={s.card}>
                <View style={s.row}>
                  <Text style={s.title}>Pay breakdown</Text>
                  <Text style={[s.label, { color: deep }]}>Released</Text>
                </View>
                <View style={{ overflow: 'hidden', borderRadius: 8, backgroundColor: paper }}>
                  <Rise key={visible ? slip.month : 'locked'}>
                    <View
                      style={{ height: 12, borderRadius: 8, overflow: 'hidden', flexDirection: 'row', gap: 3 }}
                    >
                      {visible ? (
                        <>
                          <View style={{ backgroundColor: accent, flex: Math.max(net, 0) }} />
                          <View style={{ backgroundColor: mid, flex: Math.max(cut, 0) }} />
                        </>
                      ) : (
                        <View style={{ flex: 1, backgroundColor: paper }} />
                      )}
                    </View>
                  </Rise>
                </View>
                {[earnings, deductions].map((group, i) => (
                  <View key={i} style={{ gap: 13 }}>
                    <View style={[s.row, { backgroundColor: soft, padding: 12, borderRadius: 16 }]}>
                      <Text style={s.body}>{i ? 'Deductions' : 'Earnings'}</Text>
                      <PrivateText visible={visible} value={money(sum(group))} style={s.body} />
                    </View>
                    {group.map(({ name, amount: value }, line) => (
                      <View key={line} style={s.row}>
                        <Text style={[s.label, { flex: 1, fontSize: 13 }]}>{name}</Text>
                        <PrivateText visible={visible} value={money(value)} style={s.body} />
                      </View>
                    ))}
                  </View>
                ))}
                <View style={[s.row, s.rule]}>
                  <Text style={s.body}>Net pay</Text>
                  <PrivateText visible={visible} value={money(net)} style={s.title} />
                </View>
              </View>
            </>
          )}
          {available && (
            <>
              <Tap label={visible ? 'Conceal breakdown' : 'Reveal breakdown'} onPress={toggle}>
                <View style={[s.button, { backgroundColor: soft }]}>
                  <Icon size={17} color={ink} />
                  <Text style={s.body}>{visible ? 'Hide amounts' : 'Reveal amounts'}</Text>
                </View>
              </Tap>
              <View style={[s.inline, { justifyContent: 'center' }]}>
                <ShieldCheck size={16} color={ink} />
                <Text style={s.label}>Amounts hide automatically after 15 seconds</Text>
              </View>
            </>
          )}
        </View>
      </Rise>
    </>
  )
}
