import { useState, useEffect, useRef, type ReactNode } from 'react'
import {
  Animated,
  BackHandler,
  Easing,
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { ArrowLeft, Palette } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import { Tap, useFloat } from './Motion'
import { Swatch } from './Landscapes'

export type Section = 'Attendance' | 'Payslips' | 'Team'
export const ui = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: {
    height: 44,
    width: 44,
    borderRadius: 24,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { backgroundColor: 'white', padding: 17, borderRadius: 26, gap: 12 },
  title: { fontFamily: fonts.heavy, fontSize: 19, letterSpacing: -0.65, color: ink },
  big: { fontFamily: fonts.bold, fontSize: 31, letterSpacing: -1.3, color: ink, fontVariant: ['tabular-nums'] },
  body: { fontFamily: fonts.bold, fontSize: 14, color: ink },
  label: { fontFamily: fonts.medium, fontSize: 12, color: muted },
  button: {
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: 13,
    flexDirection: 'row',
    gap: 7,
  },
  rule: { borderTopWidth: 1, borderColor: '#EEEDE8', paddingTop: 13 },
  field: {
    padding: 13,
    borderRadius: 17,
    backgroundColor: paper,
    color: ink,
    fontFamily: fonts.medium,
    fontSize: 15,
  },
})
export function Workspace({
  section,
  live=false,
  tint,
  exit,
  appearance,
  detailBack,
  children,
}: {
  section: Section|'My profile'|'Leave'|'Inbox'|'Documents'|'Appearance'
  live?:boolean
  tint: Tint
  exit: () => void
  appearance: () => void
  detailBack?: () => void
  children: ReactNode
}) {
  const { top, bottom } = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const progress = useRef(new Animated.Value(0)).current
  const w = Math.min(540, width)
  const edge = w < 360 ? 12 : 18
  const goBack = useRef(exit)
  goBack.current = exit
  useEffect(() => {
    const intro = Animated.timing(progress, {
      toValue: 1,
      duration: 395,
      easing: Easing.bezier(0.18, 0.82, 0.22, 1),
      useNativeDriver: true,
    })
    intro.start()
    return () => intro.stop()
  }, [progress])
  const feed = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const detail = useRef(detailBack)
  detail.current = detailBack
  const nested = !!detailBack
  useEffect(() => {
    feed.current?.scrollTo({ y: 0, animated: false })
  }, [nested])
  const back = () => {
    if (detail.current) {
      progress.setValue(1)
      detail.current()
      return
    }
    Animated.timing(progress, {
      toValue: 0,
      duration: 235,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) goBack.current()
    })
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back()
      return true
    })
    return () => sub.remove()
  }, [progress])
  const gesture = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (e, g) =>
      e.nativeEvent.pageX - g.dx < 32 && g.dx > 8 && g.dx > Math.abs(g.dy) * 2,
    onPanResponderMove: (_, g) => progress.setValue(Math.min(1, Math.max(0, 1 - g.dx / w))),
    onPanResponderRelease: (_, g) =>
      g.dx > w * 0.27 || g.vx > 0.55
        ? back()
        : Animated.spring(progress, { toValue: 1, useNativeDriver: true }).start(),
    onPanResponderTerminate: () => progress.setValue(1),
  })
  return (
    <Animated.View
      {...gesture.panHandlers}
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: paper,
          paddingTop: Math.max(top, 16) + 4,
          transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [w, 0] }) }],
        },
      ]}
    >
      <View style={[ui.row, { marginHorizontal: edge, marginBottom: 12 }]}>
        <Tap label="Go back" onPress={back}>
          <View style={ui.round}>
            <ArrowLeft size={20} color={ink} />
          </View>
        </Tap>
        <Text style={ui.title}>
          {section === 'Team' ? 'My team' : section === 'Payslips' ? 'Salary & payslips' : section}
        </Text>
        <Tap label="Page appearance" onPress={appearance}>
          <View style={[ui.round, { backgroundColor: tints[tint][1] }]}>
            <Palette size={20} color={ink} />
          </View>
        </Tap>
      </View>
      <ScrollView
        ref={feed}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: edge, gap: 13, paddingBottom: bottom + 34 }}
      >
        {children}
        <Text style={[ui.label, { textAlign: 'center' }]}>{live?'Employee self-service':'Sample records · No live HRMS changes'}</Text>
      </ScrollView>
    </Animated.View>
  )
}

export function Panorama({ tint, active }: { tint: Tint; active: boolean }) {
  const drift = useFloat(6000, active)
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        right: -12,
        top: -8,
        width: '48%',
        height: 135,
        overflow: 'hidden',
        borderBottomLeftRadius: 120,
      }}
    >
      <Animated.View
        key={tint}
        style={{
          marginTop: 34,
          transform: [{ scaleY: 2.45 }, { scaleX: 1.24 }, { translateX: Animated.multiply(drift, -10) }],
        }}
      >
        <Swatch tint={tint} />
      </Animated.View>
    </View>
  )
}

export function Segments({
  items,
  index,
  select,
  tint,
}: {
  items: string[]
  index: number
  select: (i: number) => void
  tint: Tint
}) {
  const position = useRef(new Animated.Value(index)).current
  useEffect(() => {
    Animated.spring(position, {
      toValue: index,
      stiffness: 310,
      damping: 27,
      mass: 0.85,
      useNativeDriver: true,
    }).start()
  }, [index, position])
  const [width, setWidth] = useState(0)
  return (
    <View style={{ backgroundColor: '#EDEAE3', padding: 4, borderRadius: 25 }}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row' }}>
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: width / items.length,
            borderRadius: 24,
            backgroundColor: ink,
            transform: [{ translateX: Animated.multiply(position, width / items.length) }],
          }}
        />
        {items.map((name, i) => (
          <Tap key={name} label={name} selected={index === i} onPress={() => select(i)} style={{ flex: 1 }}>
            <View style={{ height: 39, justifyContent: 'center', alignItems: 'center' }}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[ui.label, { fontFamily: fonts.bold, color: index === i ? tints[tint][1] : ink }]}
              >
                {name}
              </Text>
            </View>
          </Tap>
        ))}
      </View>
    </View>
  )
}
