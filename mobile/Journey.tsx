import { useRef, useState } from 'react'
import { Animated, Text, TextInput, View, useWindowDimensions } from 'react-native'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react-native'
import { Rise, Tap, Unfold, useReduced, useSettle } from './Motion'
import { ui } from './Workspace'
import { ink, muted, paper, tints, type Tint } from './theme'

export function Journey({
  steps,
  at,
  back,
  tint,
}: {
  steps: string[]
  at: number
  back: (i: number) => void
  tint: Tint
}) {
  const { fontScale } = useWindowDimensions()
  const [width, measure] = useState(0)
  // One row for as long as the longest label fits its share (about 7.6 a letter), else two by two
  const share = Math.max(56, ...steps.map((s) => s.length * 7.6)) + 3
  const large = width > 0 && width < steps.length * share * fontScale
  const [accent, soft, , , deep] = tints[tint]
  // One position drives every line and circle, so going back plays the same way in reverse.
  const position = useSettle(at)
  const between = (from: number, to: number) =>
    position.interpolate({ inputRange: [from, to], outputRange: [0, 1], extrapolate: 'clamp' })
  const line = (from: number, hidden: boolean) => (
    <View style={{ height: 3, flex: 1, backgroundColor: hidden ? 'transparent' : '#DEDDD7' }}>
      {!hidden && (
        <Animated.View
          style={{ flex: 1, backgroundColor: deep, transformOrigin: 'left', transform: [{ scaleX: between(from, from + 0.5) }] }}
        />
      )}
    </View>
  )
  const face = { position: 'absolute' as const, inset: 0, borderRadius: 19, alignItems: 'center' as const, justifyContent: 'center' as const }
  return (
    <View onLayout={e => measure(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', alignItems: 'flex-start', flexWrap: 'wrap', gap: 3 }}>
      {steps.map((label, i) => {
        const size = large ? { width: '49%' as const } : { flex: 1 }
        const context = 'Step ' + (i + 1) + ' of ' + steps.length + ', ' + label
        const content = (
          <View style={{ alignItems: 'center', gap: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%' }}>
              {line(i - 0.5, i === 0 || (large && i % 2 === 0))}
              <Animated.View
                style={{
                  borderRadius: 19,
                  width: 36,
                  height: 36,
                  backgroundColor: 'white',
                  transform: [
                    {
                      scale: position.interpolate({
                        inputRange: [i - 0.5, i, i + 0.5],
                        outputRange: [0.92, 1.08, 1],
                        extrapolate: 'clamp',
                      }),
                    },
                  ],
                }}
              >
                <View style={face}>
                  <Text style={[ui.body, { color: muted }]}>{i + 1}</Text>
                </View>
                <Animated.View style={[face, { backgroundColor: accent, opacity: between(i - 0.45, i - 0.05) }]}>
                  <Text style={ui.body}>{i + 1}</Text>
                </Animated.View>
                <Animated.View style={[face, { backgroundColor: deep, opacity: between(i + 0.05, i + 0.45) }]}>
                  <Animated.View style={{ transform: [{ scale: between(i + 0.1, i + 0.9) }] }}>
                    <Check color={soft} size={17} />
                  </Animated.View>
                </Animated.View>
              </Animated.View>
              {line(i, i === steps.length - 1 || (large && i % 2 === 1))}
            </View>
            <Text style={[ui.label, { color: i <= at ? ink : muted, textAlign: 'center' }]}>
              {label}
            </Text>
          </View>
        )
        return i < at ? (
          <Tap key={label} style={size} label={'Return to ' + context} onPress={() => back(i)}>
            {content}
          </Tap>
        ) : (
          <View style={size} key={label} accessible accessibilityLabel={context + (i === at ? ', current step' : ', upcoming')}>
            {content}
          </View>
        )
      })}
    </View>
  )
}
type Props = { label: string; value: string; change: (v: string) => void; tint: Tint }
export function Counter({ label, value, change, tint, max, min = 0 }: { max: number; min?: number } & Props) {
  const { fontScale } = useWindowDimensions()
  const reduced = useReduced()
  // The figure stays a field people can type in, so a step nudges it from the side it came from.
  const step = useRef(new Animated.Value(0)).current
  const button = (amount: number) => (
    <Tap
      disabled={!!value && (amount < 0 ? Number(value) <= min : Number(value) >= max)}
      label={(amount < 0 ? 'Decrease ' : 'Increase ') + label}
      onPress={() => {
        change(String(Math.max(min, Math.min(max, (Number(value) || 0) + amount))))
        if (reduced) return
        step.setValue(amount)
        Animated.spring(step, { toValue: 0, stiffness: 340, damping: 26, mass: 0.7, useNativeDriver: true }).start()
      }}
    >
      <View style={[ui.round, { width: 44, height: 44, backgroundColor: amount < 0 ? paper : tints[tint][0] }]}>
        {amount < 0 ? <Minus size={16} color={ink} /> : <Plus size={16} color={ink} />}
      </View>
    </Tap>
  )
  return (
    <View style={fontScale > 1.24 ? { gap: 5 } : ui.row}>
      <Text style={[ui.body, { flexShrink: 1 }]}>{label}</Text>
      <View style={ui.inline}>
      {button(-1)}
      <Animated.View
        style={{
          opacity: step.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
          transform: [{ translateY: Animated.multiply(step, 16) }],
        }}
      >
      <TextInput
        accessibilityLabel={label}
        style={[ui.body, { width: 52 * fontScale, textAlign: 'center', minHeight: 44, flexShrink: 1 }]}
        maxLength={String(max).length}
        keyboardType="number-pad"
        value={value}
        placeholder="—"
        onChangeText={(v) => {
          if (/^\d*$/.test(v)) change(v)
        }}
      />
      </Animated.View>
      {button(1)}
      </View>
    </View>
  )
}
const iso = (d: Date) => d.toISOString().slice(0, 10)
const asDate = (s: string) => new Date(s + 'T00:00:00Z')
export function DayField({ label, value, change, tint, maximum }: { maximum?: string } & Props) {
  const { fontScale } = useWindowDimensions()
  const [open, expand] = useState(false)
  const [accent, soft, , , deep] = tints[tint]
  const today = iso(new Date(Date.now() + 330 * 60000))
  const valid = Number.isFinite(+asDate(value)) && iso(asDate(value)) === value
  const [anchor, show] = useState(asDate(valid ? value : (maximum ?? today)))
  const y = anchor.getUTCFullYear(),
    m = anchor.getUTCMonth(),
    start = new Date(Date.UTC(y, m, 1)),
    days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(),
    leading = (start.getUTCDay() + 6) % 7
  const move = (by: number) => show(new Date(Date.UTC(y, m + by, 1)))
  function pick(v: string) {
    change(v)
    expand(false)
  }
  return (
    <View style={{ gap: 5 }}>
      <Text style={ui.label}>{label}</Text>
      <View style={[ui.inline, { borderRadius: 17, backgroundColor: open ? soft : paper, paddingRight: 6 }]}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          maxLength={10}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={muted}
          style={[ui.field, { flex: 1, minWidth: 0, backgroundColor: 'transparent' }]}
          onChangeText={change}
        />
        {valid && fontScale <= 1.2 && (
          <Text style={[ui.label, { color: deep }]}>
            {asDate(value).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}
          </Text>
        )}
        <Tap
          label={'Calendar for ' + label}
          expanded={open}
          onPress={() => {
            if (valid) show(asDate(value))
            expand(!open)
          }}
        >
          <View style={[ui.round, { width: 44, height: 44, backgroundColor: open ? accent : 'white' }]}>
            <CalendarDays size={18} color={ink} />
          </View>
        </Tap>
      </View>
      <Unfold open={open} gap={5}>
          <View style={{ gap: 8 }}>
            <View style={ui.row}>
              <Tap label="Previous month" onPress={() => move(-1)}>
                <View style={ui.round}>
                  <ChevronLeft color={ink} size={18} />
                </View>
              </Tap>
              <Text accessibilityLiveRegion="polite" style={[ui.body, { flexShrink: 1, textAlign: 'center' }]}>
                {start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
              </Text>
              <Tap label="Next month" onPress={() => move(1)}>
                <View style={ui.round}>
                  <ChevronRight color={ink} size={18} />
                </View>
              </Tap>
            </View>
            <Rise key={y + '-' + m}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {'MTWTFSS'.split('').map((d, i) => (
                  <Text key={i} style={[ui.label, { width: '14.285%', textAlign: 'center' }]}>
                    {d}
                  </Text>
                ))}
                {Array.from({ length: leading + days }, (_, i) => {
                  const day = i - leading + 1,
                    v = iso(new Date(Date.UTC(y, m, day)))
                  const cell = (
                    <View
                      style={{
                        minHeight: 44,
                        borderRadius: 19,
                        justifyContent: 'center',
                        alignItems: 'center',
                        backgroundColor: v === value ? accent : v === today ? soft : 'transparent',
                      }}
                    >
                      <Text style={[ui.body, { opacity: maximum && v > maximum ? 0.3 : 1 }]}>{day}</Text>
                    </View>
                  )
                  return day < 1 || (maximum && v > maximum) ? (
                    <View key={i} style={{ width: '14.285%' }}>
                      {day > 0 && cell}
                    </View>
                  ) : (
                    <Tap
                      key={i}
                      label={asDate(v).toLocaleDateString('en-GB', { dateStyle: 'full', timeZone: 'UTC' })}
                      selected={v === value}
                      style={{ width: '14.285%' }}
                      onPress={() => pick(v)}
                    >
                      {cell}
                    </Tap>
                  )
                })}
              </View>
            </Rise>
            <View style={[ui.inline, { flexWrap: 'wrap' }]}>
              {[0, 7, 14, 30].map((d) => {
                const v = iso(new Date(+asDate(today) + d * 86400000))
                return maximum && v > maximum ? null : (
                  <Tap key={d} label={d ? 'In ' + d + ' days' : 'Today'} onPress={() => pick(v)}>
                    <View style={[ui.button, { backgroundColor: paper, paddingHorizontal: 10 }]}>
                      <Text style={ui.body}>{d ? '+' + d + 'd' : 'Today'}</Text>
                    </View>
                  </Tap>
                )
              })}
            </View>
          </View>
      </Unfold>
    </View>
  )
}
