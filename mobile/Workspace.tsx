import { useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Animated, BackHandler, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { ArrowLeft, Palette } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import { PageSwap, feedback, pushX, recedeStyle, Tap, useEdge, useFloat, usePush, type Push } from './Motion'
import { Swatch } from './Landscapes'

export type Section = 'More' | 'Attendance' | 'Payslips' | 'Team' | 'Inbox' | 'Leave' | 'Documents'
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
const edgeStrip = { position: 'absolute' as const, top: 52, left: 0, bottom: 0, width: 22, zIndex: 4 }
export function Workspace({
  section,
  live = false,
  tint,
  exit,
  appearance,
  motion,
  coverKey,
  coverTitle,
  cover,
  onCoverClose,
  children,
}: {
  section: Section
  live?: boolean
  tint: Tint
  exit: () => void
  appearance: () => void
  motion: Push
  coverKey?: string | null
  coverTitle?: string
  cover?: ReactNode
  onCoverClose?: () => void
  children: ReactNode
}) {
  const { top, bottom } = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const depth = usePush()
  const w = Math.min(540, width)
  const edge = w < 360 ? 12 : 18
  const pad = Math.max(top, 16) + 4
  const seen = useRef<string | null>(null)
  if (!coverKey) seen.current = null
  useLayoutEffect(() => {
    if (!coverKey || seen.current === coverKey) return
    seen.current = coverKey
    depth.progress.setValue(0)
    depth.play(1)
  }, [coverKey, depth])
  const popCover = () => depth.play(0, () => onCoverClose?.())
  const back = () => (coverKey ? popCover() : exit())
  const dismiss = () => {
    feedback()
    back()
  }
  const dismissRef = useRef(dismiss)
  dismissRef.current = dismiss
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismissRef.current()
      return true
    })
    return () => sub.remove()
  }, [])
  const bodyEdge = useEdge(motion.progress, w, dismiss, motion)
  const coverEdge = useEdge(depth.progress, w, dismiss, depth)
  const bar = (title: string, onBack: () => void) => (
    <View style={[ui.row, { marginHorizontal: edge, marginBottom: 12 }]}>
      <Tap label="Go back" onPress={onBack}>
        <View style={ui.round}>
          <ArrowLeft size={20} color={ink} />
        </View>
      </Tap>
      <Text numberOfLines={1} style={[ui.title, { flex: 1, textAlign: 'center', marginHorizontal: 8 }]}>
        {title}
      </Text>
      <Tap label="Page appearance" onPress={appearance}>
        <View style={[ui.round, { backgroundColor: tints[tint][1] }]}>
          <Palette size={20} color={ink} />
        </View>
      </Tap>
    </View>
  )
  const footer = (
    <Text style={[ui.label, { textAlign: 'center' }]}>
      {live ? 'Employee self-service' : 'Sample records · No live HRMS changes'}
    </Text>
  )
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: paper, transform: [{ translateX: pushX(motion.progress, w) }] }]}>
      <Animated.View
        pointerEvents={coverKey ? 'none' : 'auto'}
        accessibilityElementsHidden={!!coverKey}
        importantForAccessibility={coverKey ? 'no-hide-descendants' : 'auto'}
        style={[{ flex: 1, paddingTop: pad }, recedeStyle(depth.progress)]}
      >
        <PageSwap fill page={['Team','Inbox','More'].indexOf(section)}>
        {bar(section === 'Inbox' ? 'Approvals' : section === 'Team' ? 'My team' : section === 'Payslips' ? 'Salary & payslips' : section, back)}
        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: edge, gap: 13, paddingBottom: bottom + 108 }}
        >
          {children}
          {footer}
        </ScrollView>
        </PageSwap>
        <View {...bodyEdge} style={edgeStrip} />
      </Animated.View>
      {!!coverKey && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: paper, paddingTop: pad, transform: [{ translateX: pushX(depth.progress, w) }] },
          ]}
        >
          {bar(coverTitle ?? section, popCover)}
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentInsetAdjustmentBehavior="never"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: edge, gap: 13, paddingBottom: bottom + 34 }}
          >
            {cover}
            {footer}
          </ScrollView>
          <View {...coverEdge} style={edgeStrip} />
        </Animated.View>
      )}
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
          marginTop: 42,
          transform: [{ scaleY: 2.12 }, { scaleX: 1.09 }, { translateX: Animated.multiply(drift, -10) }],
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
