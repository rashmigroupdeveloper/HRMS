import { useEffect, useState } from 'react'
import { dateText,type LiveData } from './Live'
import { ScrollView,Animated, Text, View } from 'react-native'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react-native'
import Svg, { Path } from 'react-native-svg'
import { PageSwap, PrivateText, Tap, useFloat } from './Motion'
import { Segments, ui as s } from './Workspace'
import { ink, paper, tints, type Tint } from './theme'

const sampleSlips = [
  { month: 'November', period: '26 Oct – 25 Nov', variable: 2400, tax: 2800 },
  { month: 'October', period: '26 Sep – 25 Oct', variable: 4800, tax: 3000 },
  { month: 'September', period: '26 Aug – 25 Sep', variable: 1200, tax: 2600 },
]
const sum=(lines:{amount:number}[])=>lines.reduce((total,line)=>total+Math.round(line.amount*100),0)/100
const samplePay=sampleSlips.map(slip=>({
  month:slip.month+' 2026',period:slip.period,
  earnings:[{name:'Basic salary',amount:40000},{name:'House rent allowance',amount:16000},{name:'Special allowance',amount:16000},{name:'Incentive',amount:slip.variable}],
  deductions:[{name:'Provident fund',amount:1800},{name:'Professional tax',amount:200},{name:'Income tax',amount:slip.tax},{name:'Canteen',amount:1200}],
  ready:true,verified:true
}))
export function Pay({ tint, active,live }: { tint: Tint; active: boolean; live?:LiveData }) {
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
  const salary=live?.profile?.salary
  const money=(v:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:tab&&salary?salary.currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2}).format(v)
  const slips=live?live.slips?.map(item=>({
    month:item.payMonth.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}),
    period:dateText(item.payFrom)+' – '+dateText(item.payTo),
    earnings:item.breakdown?.filter(line=>line.kind==='EARNING')??[],
    deductions:item.breakdown?.filter(line=>line.kind==='DEDUCTION')??[],
    ready:!!item.id,verified:!!item.breakdown?.length
  }))??[]:samplePay
  const slip=slips[index]
  const earnings=slip?.earnings??[], deductions=slip?.deductions??[]
  const structure=live?salary?.lines.map(l=>({name:l.salaryComponent.name,amount:l.monthlyAmount}))??[]:
    [{name:'Fixed gross',amount:864000},{name:'Target variable pay',amount:144000},{name:'Employer contributions',amount:72000}]
  const available=tab?!live||!!salary:slip?.verified
  const gross = sum(earnings),
    cut = sum(deductions),
    net = gross - cut
  const Icon = visible ? EyeOff : Eye
  return (
    <>
      {!live?.me.isFormerEmployee&&<Segments
        items={['Payslip', 'Salary structure']}
        tint={tint}
        index={tab}
        select={(v) => {
          reveal(false)
          setTab(v)
        }}
      />}
      <PageSwap page={tab}>
      {!available?<View style={[s.card, !tab && slips.length ? {minHeight:230,justifyContent:'center'} : null]}><Text style={s.body}>{tab?'Salary structure unavailable':!live?.slips?'Payslips unavailable':!slip?'No released payslips':!slip.ready?'Payslip being prepared':'Breakdown unavailable'}</Text></View>:tab === 1 ? (
        <View style={[s.card, { backgroundColor: ink, padding: 22 }]}>
          <View style={s.row}>
            <Text style={[s.body, { color: accent }]}>Annual CTC</Text>
            <Tap label={visible ? 'Hide salary' : 'Reveal salary'} onPress={() => reveal(!visible)}>
              <View style={[s.round, { backgroundColor: accent }]}>
                <Icon size={20} color={ink} />
              </View>
            </Tap>
          </View>
          <PrivateText style={[s.big, { color: 'white' }]} visible={visible} value={money(live?salary!.annualCtc:1080000)} />
          <Text style={[s.label, { color: 'white' }]}>{live?'Effective '+dateText(salary!.effectiveFrom):'Effective 1 Oct 2026 · Includes target variable pay'}</Text>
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
                <Text style={[s.body, { color: accent }]}>{slip.month}</Text>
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
        </>
      )}
      {tab===0&&slips.length>0&&(
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[s.row,{flexGrow:1}]}>
            {slips.map((item, i) => (
              <Tap
                key={item.month}
                style={{ flex: 1,minWidth:80 }}
                label={live?item.month:item.month.split(' ')[0]}
                selected={index === i}
                onPress={() => {
                  if (i === index) return
                  select(i)
                  reveal(false)
                }}
              >
                <View
                  style={[s.button, { paddingHorizontal: 3, backgroundColor: index === i ? accent : 'white' }]}
                >
                  <Text style={s.body}>{item.month.slice(0, 3)}{live?' '+item.month.slice(-4):''}</Text>
                </View>
              </Tap>
            ))}
          </ScrollView>
      )}
      {available&&<>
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
            <Text style={s.title}>{live?'Monthly components':'Annual compensation'}</Text>
          )}
          {(tab === 0
            ? [earnings, deductions]
            : [structure]
          ).map((group, i) => (
            <View key={i} style={{ gap: 13 }}>
              <View style={[s.row, { backgroundColor: soft, padding: 12, borderRadius: 16 }]}>
                <Text style={s.body}>{tab ? live?'Monthly total':'Annual CTC' : i ? 'Deductions' : 'Earnings'}</Text>
                <PrivateText visible={visible} value={money(sum(group))} style={s.body} />
              </View>
              {group.map(({name,amount:value},line) => (
                <View key={line} style={s.row}>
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
          ) : live?null:(
            <Text style={s.label}>
              Target variable pay is not guaranteed. Monthly payslips show the incentive actually paid.
            </Text>
          )}
        </View>

      <Tap label={visible ? 'Conceal breakdown' : 'Reveal breakdown'} onPress={() => reveal(!visible)}>
        <View style={[s.button, { backgroundColor: soft }]}>
          <Icon size={17} color={ink} />
          <Text style={s.body}>{visible ? 'Hide amounts' : 'Reveal amounts'}</Text>
        </View>
      </Tap>
      <View style={[s.inline, { justifyContent: 'center' }]}>
        <ShieldCheck size={16} color={ink} />
        <Text style={s.label}>Amounts hide automatically after 15 seconds</Text>
      </View></>}
      </PageSwap>
    </>
  )
}
