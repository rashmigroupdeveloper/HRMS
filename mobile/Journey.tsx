import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react-native'
import { Rise, Tap } from './Motion'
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
  const [accent, soft, , , deep] = tints[tint]
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      {steps.map((label, i) => {
        const content = (
          <View style={{ alignItems: 'center', gap: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%' }}>
              <View
                style={{
                  height: 3,
                  flex: 1,
                  backgroundColor: i === 0 ? 'transparent' : i <= at ? deep : '#DEDDD7',
                }}
              />
              <View
                style={{
                  borderRadius: 19,
                  width: 35,
                  height: 35,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: i < at ? deep : i === at ? accent : 'white',
                }}
              >
                {i < at ? (
                  <Check color={soft} size={17} />
                ) : (
                  <Text style={[ui.body, { color: i === at ? ink : muted }]}>{i + 1}</Text>
                )}
              </View>
              <View
                style={{
                  height: 3,
                  flex: 1,
                  backgroundColor: i === steps.length - 1 ? 'transparent' : i < at ? deep : '#DEDDD7',
                }}
              />
            </View>
            <Text style={[ui.label, { color: i <= at ? ink : muted }]} numberOfLines={1} adjustsFontSizeToFit>
              {label}
            </Text>
          </View>
        )
        return i < at ? (
          <Tap key={label} style={{ flex: 1 }} label={'Return to ' + label} onPress={() => back(i)}>
            {content}
          </Tap>
        ) : (
          <View style={{ flex: 1 }} key={label}>
            {content}
          </View>
        )
      })}
    </View>
  )
}
type Props = { label: string; value: string; change: (v: string) => void; tint: Tint }
export function Counter({ label, value, change, tint, max, min = 0 }: { max: number; min?: number } & Props) {
  const button = (amount: number) => (
    <Tap
      label={(amount < 0 ? 'Decrease ' : 'Increase ') + label}
      onPress={() => change(String(Math.max(min, Math.min(max, (Number(value) || 0) + amount))))}
    >
      <View style={[ui.round, { width: 38, height: 38, backgroundColor: amount < 0 ? paper : tints[tint][0] }]}>
        {amount < 0 ? <Minus size={16} color={ink} /> : <Plus size={16} color={ink} />}
      </View>
    </Tap>
  )
  return (
    <View style={ui.row}>
      <Text style={[ui.body, { flex: 1 }]}>{label}</Text>
      {button(-1)}
      <TextInput
        accessibilityLabel={label}
        style={[ui.body, { width: 52, textAlign: 'center', height: 44 }]}
        maxLength={String(max).length}
        keyboardType="number-pad"
        value={value}
        placeholder="—"
        onChangeText={(v) => {
          if (/^\d*$/.test(v)) change(v)
        }}
      />
      {button(1)}
    </View>
  )
}
const iso = (d: Date) => d.toISOString().slice(0, 10)
const asDate = (s: string) => new Date(s + 'T00:00:00Z')
export function DayField({ label, value, change, tint, maximum }: { maximum?: string } & Props) {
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
          style={[ui.field, { flex: 1, backgroundColor: 'transparent' }]}
          onChangeText={change}
        />
        {valid && (
          <Text style={[ui.label, { color: deep }]}>
            {asDate(value).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}
          </Text>
        )}
        <Tap
          label={'Calendar for ' + label}
          selected={open}
          onPress={() => {
            if (valid) show(asDate(value))
            expand(!open)
          }}
        >
          <View style={[ui.round, { width: 38, height: 38, backgroundColor: open ? accent : 'white' }]}>
            <CalendarDays size={18} color={ink} />
          </View>
        </Tap>
      </View>
      {open && (
        <Rise>
          <View style={{ gap: 8 }}>
            <View style={ui.row}>
              <Tap label="Previous month" onPress={() => move(-1)}>
                <View style={ui.round}>
                  <ChevronLeft color={ink} size={18} />
                </View>
              </Tap>
              <Text style={ui.body}>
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
                        minHeight: 41,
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
                      label={v}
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
            <View style={ui.inline}>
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
        </Rise>
      )}
    </View>
  )
}
