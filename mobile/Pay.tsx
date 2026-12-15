import { useEffect, useState } from 'react'
import { Animated, Text, View } from 'react-native'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react-native'
import Svg, { Path } from 'react-native-svg'
import { PrivateText, Rise, Tap, useFloat } from './Motion'
import { Segments, ui as s } from './Workspace'
import { ink, paper, tints, type Tint } from './theme'

const slips = [
  { month: 'November', period: '26 Oct – 25 Nov', variable: 2400, tax: 2800 },
  { month: 'October', period: '26 Sep – 25 Oct', variable: 4800, tax: 3000 },
  { month: 'September', period: '26 Aug – 25 Sep', variable: 1200, tax: 2600 },
]
const money = (v: number) => '₹' + v.toLocaleString('en-IN')
const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0)
export function Pay({ tint, active }: { tint: Tint; active: boolean }) {
  const [index, select] = useState(0)
  const [tab, setTab] = useState(0)
  const [open, reveal] = useState(false)
  const [accent, soft, , mid, deep] = tints[tint]
  const visible = active && open
  const drift = useFloat(7100, active)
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
  const slip = slips[index]
  const earnings = {
    'Basic salary': 40000,
    'House rent allowance': 16000,
    'Special allowance': 16000,
    Incentive: slip.variable,
  }
  const deductions = { 'Provident fund': 1800, 'Professional tax': 200, 'Income tax': slip.tax, Canteen: 1200 }
  const gross = sum(earnings),
    cut = sum(deductions),
    net = gross - cut
  const Icon = visible ? EyeOff : Eye
  return (
    <>
      <Segments
        items={['Payslip', 'Salary structure']}
        tint={tint}
        index={tab}
        select={(v) => {
          reveal(false)
          setTab(v)
        }}
      />
      {tab === 1 ? (
        <View style={[s.card, { backgroundColor: ink, padding: 22 }]}>
          <View style={s.row}>
            <Text style={[s.body, { color: accent }]}>Annual CTC</Text>
            <Tap label={visible ? 'Hide salary' : 'Reveal salary'} onPress={() => reveal(!visible)}>
              <View style={[s.round, { backgroundColor: accent }]}>
                <Icon size={20} color={ink} />
              </View>
            </Tap>
          </View>
          <PrivateText style={[s.big, { color: 'white' }]} visible={visible} value={money(1080000)} />
          <Text style={[s.label, { color: 'white' }]}>Effective 1 Oct 2026 · Includes target variable pay</Text>
        </View>
      ) : (
        <>
          <View style={[s.card, { backgroundColor: ink, overflow: 'hidden', padding: 20, gap: 13 }]}>
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                right: -60,
                top: -42,
                transform: [{ translateY: Animated.multiply(drift, 18) }],
              }}
            >
              <Svg width={255} height={240}>
                {Array.from({ length: 39 }, (_, i) => (
                  <Path
                    key={i}
                    d={`M0 ${200 + i * 3}Q90 ${201 - i * 2} 110 ${111 + i}T250 ${15 + i * 4}`}
                    stroke={accent}
                    strokeOpacity={0.52 - i * 0.011}
                    strokeWidth=".9"
                    fill="none"
                  />
                ))}
              </Svg>
            </Animated.View>
            <View style={s.row}>
              <View style={{ gap: 5 }}>
                <Text style={[s.body, { color: accent }]}>{slip.month} 2026</Text>
                <Text style={[s.label, { color: '#E1E1DC' }]}>{slip.period}</Text>
              </View>
              <Tap label={visible ? 'Hide salary' : 'Reveal salary'} onPress={() => reveal(!open)}>
                <View style={[s.round, { backgroundColor: accent }]}>
                  <Icon color={ink} size={20} />
                </View>
              </Tap>
            </View>
            <View>
              <Text style={[s.label, { color: '#E1E1DC' }]}>Take-home pay</Text>
              <PrivateText
                visible={visible}
                value={money(net)}
                style={[s.big, { color: 'white', fontSize: 38 }]}
              />
            </View>
            <View style={[s.row, { borderTopWidth: 1, borderColor: '#FFFFFF30', paddingTop: 14 }]}>
              {['Gross pay', 'Deductions'].map((v, i) => (
                <View key={v} style={{ flex: 1, gap: 4 }}>
                  <Text style={[s.label, { color: '#E1E1DC' }]}>{v}</Text>
                  <PrivateText
                    visible={visible}
                    value={money(i ? cut : gross)}
                    style={[s.body, { color: 'white', fontSize: 17 }]}
                  />
                </View>
              ))}
            </View>
          </View>
          <View style={s.row}>
            {slips.map((item, i) => (
              <Tap
                key={item.month}
                style={{ flex: 1 }}
                label={item.month}
                selected={index === i}
                onPress={() => {
                  select(i)
                  reveal(false)
                }}
              >
                <View
                  style={[s.button, { paddingHorizontal: 3, backgroundColor: index === i ? accent : 'white' }]}
                >
                  <Text style={s.body}>{item.month.slice(0, 3)}</Text>
                </View>
              </Tap>
            ))}
          </View>
        </>
      )}
      <Rise key={index + ':' + tab}>
        <View style={s.card}>
          {tab === 0 ? (
            <>
              <View style={s.row}>
                <Text style={s.title}>Pay breakdown</Text>
                <Text style={[s.label, { color: deep }]}>Released</Text>
              </View>
              <View style={{ height: 12, borderRadius: 8, overflow: 'hidden', flexDirection: 'row', gap: 3 }}>
                {visible ? (
                  <>
                    <View style={{ backgroundColor: accent, flex: net }} />
                    <View style={{ backgroundColor: mid, flex: cut }} />
                  </>
                ) : (
                  <View style={{ flex: 1, backgroundColor: paper }} />
                )}
              </View>
            </>
          ) : (
            <Text style={s.title}>Annual compensation</Text>
          )}
          {(tab === 0
            ? [earnings, deductions]
            : [{ 'Fixed gross': 864000, 'Target variable pay': 144000, 'Employer contributions': 72000 }]
          ).map((group, i) => (
            <View key={i} style={{ gap: 13 }}>
              <View style={[s.row, { backgroundColor: soft, padding: 12, borderRadius: 16 }]}>
                <Text style={s.body}>{tab ? 'Annual CTC' : i ? 'Deductions' : 'Earnings'}</Text>
                <PrivateText visible={visible} value={money(sum(group))} style={s.body} />
              </View>
              {Object.entries(group).map(([name, value]) => (
                <View key={name} style={s.row}>
                  <Text style={[s.label, { flex: 1, fontSize: 13 }]}>{name}</Text>
                  <PrivateText visible={visible} value={money(value)} style={s.body} />
                </View>
              ))}
            </View>
          ))}
          {tab === 0 ? (
            <View style={[s.row, s.rule]}>
              <Text style={s.body}>Net pay</Text>
              <PrivateText visible={visible} value={money(net)} style={s.title} />
            </View>
          ) : (
            <Text style={s.label}>
              Target variable pay is not guaranteed. Monthly payslips show the incentive actually paid.
            </Text>
          )}
        </View>
      </Rise>
      <Tap label={visible ? 'Conceal breakdown' : 'Reveal breakdown'} onPress={() => reveal(!visible)}>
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
  )
}
