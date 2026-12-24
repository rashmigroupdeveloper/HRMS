import { Segments, Panorama } from './Workspace'
import { useReduced } from './Motion'
import { useEffect, useRef, useState } from 'react'
import {
  Animated,
  BackHandler,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import Svg, { Defs, Ellipse, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useFloat } from './Motion'
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Landmark,
  Mail,
  MapPin,
  Palette,
  RotateCw,
  ShieldCheck,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import { Columns, useGutter } from './layout'
import { feedback, PageSwap, PrivateText, pushX, Rise, Tap, useEdge } from './Motion'

const tabs = ['Overview', 'Career', 'Records'] as const
const sampleEmployee = {
  name: 'Anoop Pratap Singh',
  role: 'Team Lead · Technology',
  code: 'DEMO-0214',
  company: 'Rashmi Group',
  location: 'Kolkata office',
  email: 'anoop@example.com',
  joined: '15 Jun 2025',
  type: 'Full-time',
  manager: 'Riya Sen',
  team: 'Digital Transformation',
}
const sampleHistory = [
  ['Oct 2026', 'Team Lead', 'Digital Transformation'],
  ['Apr 2026', 'Senior Software Developer', 'Technology'],
  ['Jun 2025', 'Software Developer', 'Technology'],
]
type LinkTarget = 'Appearance' | 'Team' | 'Documents' | 'Payslips'
type Props = {
  career?: boolean
  live?: import('./Live').LiveData
  tint: Tint
  active: boolean
  progress: Animated.Value
  back: () => void
  go: (name: LinkTarget) => void
  covered?: boolean
  stop: () => void
  claim: (anim: Animated.CompositeAnimation) => void
}

export function Etching({ tint, active }: { tint: Tint; active: boolean }) {
  const [accent, soft, , , deep, dark] = tints[tint]
  const phase = useFloat(6800, active)
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius: 29, backgroundColor: dark }]}
    >
      <Animated.View
        style={{
          position: 'absolute',
          top: -113,
          right: -116,
          width: 410,
          height: 410,
          transform: [{ rotate: phase.interpolate({ inputRange: [0, 1], outputRange: ['-6deg', '6deg'] }) }],
        }}
      >
        <Svg width="410" height="410" viewBox="0 0 410 410">
          <Defs>
            <LinearGradient id="filament" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={deep} />
              <Stop offset="40%" stopColor={accent} />
              <Stop offset="60%" stopColor={soft} />
              <Stop offset="100%" stopColor={deep} />
            </LinearGradient>
          </Defs>
          {Array.from({ length: 64 }, (_, i) => (
            <Ellipse
              key={i}
              cx="205"
              cy="205"
              rx={154 + 29 * Math.cos((i * Math.PI) / 4)}
              ry={51 + 10 * Math.sin((i * Math.PI) / 8)}
              transform={`rotate(${(i * 180) / 64} 205 205)`}
              stroke="url(#filament)"
              strokeWidth={i % 4 === 0 ? 1.6 : 0.85}
              fill="none"
            />
          ))}
        </Svg>
      </Animated.View>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="passShade" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={ink} stopOpacity={0} />
            <Stop offset="23%" stopColor={ink} stopOpacity={0.07} />
            <Stop offset="54%" stopColor={ink} stopOpacity={0.79} />
            <Stop offset="100%" stopColor={ink} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#passShade)" />
      </Svg>
    </View>
  )
}

function PrivateRow({ title, value, active }: { title: string; value: string; active: boolean }) {
  const [shown, show] = useState(false)
  useEffect(() => {
    if (!active) {
      show(false)
      return
    }
    if (shown) {
      const timer = setTimeout(() => show(false), 12000)
      return () => clearTimeout(timer)
    }
  }, [shown, active])
  const visible = shown && active
  const Icon = visible ? EyeOff : Eye
  return (
    <View style={s.row}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={s.caption}>{title}</Text>
        <PrivateText visible={visible} value={value} style={s.body} />
      </View>
      <Tap label={(visible ? 'Hide ' : 'Show ') + title} onPress={() => show(!shown)}>
        <View style={[s.round, { backgroundColor: paper }]}>
          <Icon size={18} color={ink} />
        </View>
      </Tap>
    </View>
  )
}

export function Profile({ career, live, tint, active, progress, back, go, covered, stop, claim }: Props) {
  const e = live?.profile
  const pan = e?.identityDocuments.find((doc) => doc.type === 'PAN')?.numberLast4
  const bank = e?.bankAccounts.find((account) => account.isSalaryAccount) ?? e?.bankAccounts[0]
  const employee = live
    ? {
        name: live.me.name,
        code: live.me.employeeCode,
        role: e?.designation?.name ?? '—',
        company: e?.company.name ?? '—',
        team: e?.department?.name ?? '—',
        joined: e?.dateOfJoining?.toLocaleDateString('en-GB', { timeZone: 'UTC' }) ?? '—',
        manager: e?.reportingManager?.name ?? '—',
        location: e?.workLocation?.name ?? '—',
        email: e?.workEmail ?? '—',
      }
    : sampleEmployee
  const current = live?.work?.overview.today.date ?? new Date()
  const history = live
    ? (live.history
        ?.filter((row) => row.effectiveFrom <= current)
        .map((row) => [
          row.effectiveFrom.toLocaleDateString('en-GB', { timeZone: 'UTC' }),
          row.details.designationId ?? '—',
          row.details.departmentId ?? row.company.name,
        ]) ?? [])
    : sampleHistory
  const months = e
    ? Math.max(
        0,
        (current.getUTCFullYear() - e.dateOfJoining.getUTCFullYear()) * 12 +
          current.getUTCMonth() -
          e.dateOfJoining.getUTCMonth() -
          Number(current.getUTCDate() < e.dateOfJoining.getUTCDate()),
      )
    : 0
  const { width } = useWindowDimensions()
  const edge = useGutter(1110)
  const insets = useSafeAreaInsets()
  const top = Math.max(insets.top, 16)
  const [accent, soft, , , deep] = tints[tint]
  const [index, select] = useState(career ? 1 : 0)
  const [event, focus] = useState(0)
  const reduced = useReduced()
  const [flipped, flip] = useState(false)
  const turn = useRef(new Animated.Value(0)).current
  const scroll = useRef(new Animated.Value(0)).current
  const travel = pushX(progress, reduced ? 0 : width)
  const swipe = useEdge(
    progress,
    width,
    () => {
      feedback()
      back()
    },
    { stop, claim },
  )
  useEffect(() => {
    if (covered) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      feedback()
      back()
      return true
    })
    return () => handler.remove()
  }, [covered, back])
  const turnCard = () => {
    flip(!flipped)
    Animated.timing(turn, {
      toValue: flipped ? 0 : 1,
      duration: reduced ? 0 : 410,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }
  const front = turn.interpolate({ inputRange: [0, 0.495, 0.5, 1], outputRange: [1, 1, 0, 0] })
  const avatarX = progress.interpolate({ inputRange: [0, 1], outputRange: [width - edge * 2 - 22 - 51, 0] })
  const avatarY = progress.interpolate({ inputRange: [0, 1], outputRange: [-88, 0] })
  return (
    <Animated.View
      accessibilityViewIsModal
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: paper, opacity: reduced ? progress : 1, transform: [{ translateX: travel }] },
      ]}
    >
      <View style={[s.line, { marginTop: top + 5, paddingHorizontal: edge }]}>
        <Tap label="Back to Home" onPress={back}>
          <View style={s.round}>
            <ArrowLeft size={20} color={ink} />
          </View>
        </Tap>
        <Text style={s.title}>My profile</Text>
        <Tap label="Change profile appearance" onPress={() => go('Appearance')}>
          <View style={s.round}>
            <Palette size={20} color={ink} />
          </View>
        </Tap>
      </View>
      <Animated.ScrollView
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scroll } } }], {
          useNativeDriver: Platform.OS !== 'web',
        })}
        contentContainerStyle={{ paddingHorizontal: edge, paddingBottom: insets.bottom + 30, paddingTop: 15 }}
      >
        <Columns left={<>
        <Animated.View
          style={{
            transform: [
              {
                scale: scroll.interpolate({
                  inputRange: [-100, 0, 170],
                  outputRange: [1.06, 1, 0.968],
                  extrapolate: 'clamp',
                }),
              },
            ],
          }}
        >
          <Tap label={flipped ? 'Show profile front' : 'Show employment card'} onPress={turnCard}>
            <View style={{ height: 222 }}>
              <Animated.View
                accessibilityElementsHidden={flipped}
                importantForAccessibility={flipped ? 'no-hide-descendants' : 'auto'}
                style={[
                  s.pass,
                  {
                    opacity: front,
                    transform: [
                      { perspective: 950 },
                      { rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) },
                    ],
                  },
                ]}
              >
                <Etching tint={tint} active={active && !flipped} />
                <View style={{ height: 79, alignItems: 'flex-end' }}>
                  <View
                    style={{ backgroundColor: ink, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16 }}
                  >
                    <Text style={[s.code, { color: accent }]}>R · Employee pass</Text>
                  </View>
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[s.name, width < 365 && { fontSize: 22 }]}>
                  {employee.name}
                </Text>
                <Text style={s.role}>{employee.role}</Text>
                <View style={[s.line, s.foot]}>
                  <View style={s.inline}>
                    <BadgeCheck color={accent} size={18} />
                    <Text style={s.code}>{employee.code}</Text>
                  </View>
                  <View style={s.inline}>
                    <Text style={[s.code, { color: accent }]}>Work details</Text>
                    <RotateCw size={14} color={accent} />
                  </View>
                </View>
              </Animated.View>
              <Animated.View
                accessibilityElementsHidden={!flipped}
                importantForAccessibility={!flipped ? 'no-hide-descendants' : 'auto'}
                style={[
                  s.pass,
                  {
                    backgroundColor: soft,
                    opacity: Animated.subtract(1, front),
                    transform: [
                      { perspective: 950 },
                      { rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: ['-180deg', '0deg'] }) },
                    ],
                  },
                ]}
              >
                <View style={s.line}>
                  <Text style={s.title}>{employee.company}</Text>
                  <RotateCw color={ink} size={18} />
                </View>
                {[
                  ['Employee ID', employee.code],
                  ['Team', employee.team],
                  ['Employed since', employee.joined],
                  ['Work location', employee.location],
                ].map(([label, value]) => (
                  <View key={label} style={[s.line, { gap: 12, marginTop: 15 }]}>
                    <Text style={s.caption}>{label}</Text>
                    <Text style={[s.body, { flexShrink: 1, textAlign: 'right' }]}>{value}</Text>
                  </View>
                ))}
              </Animated.View>
            </View>
          </Tap>
          <Animated.View
            pointerEvents="none"
            style={[
              s.initials,
              {
                backgroundColor: accent,
                opacity: Animated.multiply(
                  front,
                  progress.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0, 1, 1] }),
                ),
                transform: [
                  { translateX: reduced ? 0 : Animated.subtract(avatarX, travel) },
                  { translateY: reduced ? 0 : avatarY },
                  { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.71, 1] }) },
                ],
              },
            ]}
          >
            <Text style={s.monogram}>
              {employee.name
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((v) => v[0])
                .join('')}
            </Text>
          </Animated.View>
        </Animated.View>
        <Segments tint={tint} items={[...tabs]} index={index} select={select} />
        </>} right={<>
        <PageSwap page={index}>
          {index === 0 && (
            <>
              <View style={{ flexDirection: 'row', gap: 11 }}>
                <Tap label="Employment history" style={{ flex: 1 }} onPress={() => select(1)}>
                  <View style={[s.tile, { backgroundColor: soft }]}>
                    <View style={s.line}>
                      <CalendarDays size={18} color={deep} />
                      <ArrowUpRight size={16} color={ink} />
                    </View>
                    <Text style={s.metric}>
                      {live ? (e ? Math.floor(months / 12) + ' yr ' + (months % 12) + ' mo' : '—') : '1 yr 6 mo'}
                    </Text>
                    <Text style={s.caption}>Since {employee.joined}</Text>
                  </View>
                </Tap>
                {(!live || !!live.work?.overview.teamSize) && (
                  <Tap label="Open team summary" style={{ flex: 1 }} onPress={() => go('Team')}>
                    <View style={s.tile}>
                      <View style={s.line}>
                        <Users size={18} color={ink} />
                        <ArrowUpRight size={16} color={ink} />
                      </View>
                      <Text style={s.metric}>{live ? live.work?.overview.teamSize : 11} people</Text>
                      <Text style={s.caption}>{live ? live.work?.overview.directReports : 4} direct reports</Text>
                    </View>
                  </Tap>
                )}
              </View>
              <View style={s.group}>
                <Text style={s.heading}>At work</Text>
                {(
                  [
                    [Building2, 'Company', employee.company],
                    [BriefcaseBusiness, 'Team', employee.team],
                    [UserRound, 'Reporting manager', employee.manager],
                    [MapPin, 'Work location', employee.location],
                    [Mail, 'Work email', employee.email],
                  ] as const
                ).map(([Icon, label, value]) => (
                  <View key={label} style={s.row}>
                    <Icon size={19} color={muted} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.caption}>{label}</Text>
                      <Text selectable style={s.body}>
                        {value}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}
          {index === 1 && (
            <>
              <View style={[s.group, { paddingBottom: 18 }]}>
                <View style={s.line}>
                  <Text style={s.heading}>My journey</Text>
                  <Text style={s.caption}>{history.length} records</Text>
                </View>
                {!history.length && (
                  <Text style={s.caption}>
                    {live?.history ? 'No job changes recorded' : 'History unavailable'}
                  </Text>
                )}
                {!!history.length && (
                  <>
                    <PageSwap page={event}>
                      <View
                        style={{
                          backgroundColor: soft,
                          padding: 18,
                          overflow: 'hidden',
                          borderRadius: 21,
                          gap: 6,
                        }}
                      >
                        <Panorama subject="city" tint={tint} active={active} />
                        <Text style={[s.caption, { color: deep }]}>{history[event]?.[0]}</Text>
                        <Text style={[s.heading, { width: '65%' }]}>{history[event]?.[1]}</Text>
                        <Text style={[s.body, { width: '65%' }]}>{history[event]?.[2]}</Text>
                        <Text style={[s.caption, { color: deep }]}>
                          {event === history.length - 1
                            ? 'First record'
                            : event === 0
                              ? 'Latest role'
                              : 'Career milestone'}
                        </Text>
                      </View>
                    </PageSwap>
                    {history.map(([date, title, team], i) => (
                      <Rise key={date + i} delay={Math.min(i, 5) * 65}>
                        <Tap
                          label={'Explore ' + title + ' ' + date}
                          selected={i === event}
                          onPress={() => focus(i)}
                        >
                          <View style={{ flexDirection: 'row', gap: 15, minHeight: 79 }}>
                            <View style={{ alignItems: 'center', width: 20 }}>
                              {i < history.length - 1 && (
                                <View
                                  style={{
                                    position: 'absolute',
                                    top: 18,
                                    bottom: -14,
                                    width: 2,
                                    backgroundColor: soft,
                                  }}
                                />
                              )}
                              <View
                                style={{
                                  borderRadius: 12,
                                  marginTop: 14,
                                  width: 19,
                                  height: 19,
                                  backgroundColor: i === event ? accent : soft,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {i === event && <Check size={12} color={ink} />}
                              </View>
                            </View>
                            <View style={{ flex: 1, gap: 3, marginTop: 10 }}>
                              <Text style={s.caption}>
                                {date}
                                {!i ? ' · Latest' : ''}
                              </Text>
                              <Text style={s.body}>{title}</Text>
                              <Text style={s.caption}>{team}</Text>
                              {i === event && !!history[i + 1] && (
                                <Text style={[s.caption, { color: deep }]}>
                                  Previously · {history[i + 1][1]} · {history[i + 1][2]}
                                </Text>
                              )}
                            </View>
                          </View>
                        </Tap>
                      </Rise>
                    ))}
                  </>
                )}
              </View>
            </>
          )}
          {index === 2 && (
            <>
              <View style={s.group}>
                <View style={s.inline}>
                  <ShieldCheck size={20} color={deep} />
                  <Text style={s.heading}>IDs &amp; bank</Text>
                </View>
                <PrivateRow
                  title="PAN"
                  value={live ? (pan ? '•••• ' + pan : 'Unavailable') : 'SAMPLE PAN'}
                  active={active}
                />
                <PrivateRow
                  title="UAN"
                  value={live ? e?.statutory?.uan || 'Unavailable' : '0000 0000 0000'}
                  active={active}
                />
                <View style={s.row}>
                  <Landmark size={19} color={ink} />
                  <Text style={s.body}>
                    {live
                      ? bank
                        ? bank.bankName + (bank.branch ? ' · ' + bank.branch : '')
                        : 'Unavailable'
                      : 'Sample Bank · Kolkata'}
                  </Text>
                </View>
                <PrivateRow
                  title="Account number"
                  value={
                    live
                      ? bank?.accountNumberLast4
                        ? '•••• ' + bank.accountNumberLast4
                        : 'Unavailable'
                      : '0000 0000 1234'
                  }
                  active={active}
                />
              </View>
              <Tap label="Open documents" onPress={() => go('Documents')}>
                <View style={[s.group, s.line, { flexDirection: 'row', gap: 12, paddingVertical: 18 }]}>
                  <FileText size={20} color={ink} />
                  <Text style={[s.body, { flex: 1 }]}>My documents</Text>
                  <ArrowUpRight size={18} color={ink} />
                </View>
              </Tap>
            </>
          )}
        </PageSwap>
        </>} />
        <Text style={[s.caption, { textAlign: 'center', marginTop: 18 }]}>
          {live ? employee.code : 'Sample profile · No live employee records'}
        </Text>
      </Animated.ScrollView>
      <View {...swipe} style={{ position: 'absolute', top: top + 55, left: 0, bottom: 0, width: 22, zIndex: 2 }} />
    </Animated.View>
  )
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  round: {
    width: 44,
    height: 44,
    borderRadius: 23,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: { fontFamily: fonts.bold, fontSize: 19, color: ink, letterSpacing: -0.65 },
  pass: {
    position: 'absolute',
    inset: 0,
    borderRadius: 29,
    padding: 20,
    backgroundColor: ink,
    backfaceVisibility: 'hidden',
  },
  initials: {
    position: 'absolute',
    left: 20,
    top: 20,
    width: 62,
    height: 62,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF99',
  },
  monogram: { fontSize: 21, letterSpacing: -1, fontFamily: fonts.heavy, color: ink },
  name: { fontFamily: fonts.bold, fontSize: 26, letterSpacing: -1, color: 'white', marginTop: 10 },
  role: { fontFamily: fonts.regular, fontSize: 14, color: '#EAE8E3', marginTop: 2 },
  foot: { marginTop: 'auto', borderTopWidth: 1, borderColor: '#FFFFFF26', paddingTop: 13 },
  code: { fontFamily: fonts.bold, fontSize: 12, color: 'white' },
  switch: { flexDirection: 'row', padding: 4, borderRadius: 32, backgroundColor: '#EAE8E1', marginVertical: 15 },
  thumb: { position: 'absolute', top: 4, bottom: 4, left: 4, borderRadius: 28, backgroundColor: ink },
  tab: { alignItems: 'center', justifyContent: 'center', height: 44 },
  tabText: { fontFamily: fonts.bold, fontSize: 13 },
  group: {
    backgroundColor: 'white',
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 15,
    paddingBottom: 4,
    marginBottom: 12,
  },
  heading: { fontFamily: fonts.bold, fontSize: 19, color: ink, letterSpacing: -0.7, marginBottom: 5 },
  tile: { padding: 16, borderRadius: 23, backgroundColor: 'white', marginBottom: 12 },
  metric: {
    fontFamily: fonts.bold,
    color: ink,
    fontSize: 22,
    marginTop: 14,
    letterSpacing: -0.9,
    marginBottom: 3,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#E8E7E1',
  },
  caption: { fontFamily: fonts.regular, fontSize: 12, color: muted },
  body: { fontFamily: fonts.bold, fontSize: 15, color: ink, letterSpacing: -0.25 },
})
