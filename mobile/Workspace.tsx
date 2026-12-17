import { Mini } from './Shortcuts'
import { useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import {
  Animated,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { ArrowLeft, Palette } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import {
  Expansion,
  type Origin,
  useReduced,
  PageSwap,
  feedback,
  pushX,
  recedeStyle,
  Tap,
  useEdge,
  useScrub,
  usePush,
  type Push,
} from './Motion'
export { Panorama } from './Artwork'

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
type TabScroll = {
  offsets: Partial<Record<Section, number>>
  retap: number
}

// Retain positions without keeping hidden pages and their data subscriptions mounted.
function TabBody({
  offsets,
  retap,
  section,
  edge,
  bottom,
  children,
}: TabScroll & {
  section: Section
  edge: number
  bottom: number
  children: ReactNode
}) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const restore = useRef(offsets[section] ?? 0)
  const lastTap = useRef(retap)
  const reduced = useReduced()
  useLayoutEffect(() => {
    if (lastTap.current === retap) return
    lastTap.current = retap
    restore.current = 0
    ref.current?.scrollTo({ y: 0, animated: !reduced })
  }, [retap, reduced])
  const remember = section === 'Team' || section === 'Inbox' || section === 'More'
  return (
    <ScrollView
      ref={ref}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      contentInsetAdjustmentBehavior="never"
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={32}
      onContentSizeChange={() => {
        if (restore.current > 0) {
          ref.current?.scrollTo({ y: restore.current, animated: false })
          restore.current = 0
        }
      }}
      onScroll={
        remember
          ? (e) => {
              offsets[section] = Math.max(0, e.nativeEvent.contentOffset.y)
            }
          : undefined
      }
      contentContainerStyle={{ paddingHorizontal: edge, gap: 13, paddingBottom: bottom + 108 }}
    >
      {children}
    </ScrollView>
  )
}

export function Workspace({
  offsets,
  retap,
  section,
  live = false,
  tint,
  exit,
  appearance,
  motion,
  origin,
  coverKey,
  coverTitle,
  cover,
  onCoverClose,
  locked = false,
  children,
}: TabScroll & {
  section: Section
  live?: boolean
  tint: Tint
  exit: () => void
  appearance: () => void
  origin?: Origin
  motion: Push
  coverKey?: string | null
  coverTitle?: string
  cover?: ReactNode
  onCoverClose?: () => void
  locked?: boolean
  children: ReactNode
}) {
  const { top, bottom } = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const reduced = useReduced()
  const depth = usePush()
  const w = Math.min(540, width)
  const edge = w < 360 ? 12 : 18
  const pad = Math.max(top, 16) + 4
  const seen = useRef<string | null>(null)
  if (!coverKey) seen.current = null
  useLayoutEffect(() => {
    if (!coverKey || seen.current === coverKey) return
    seen.current = coverKey
    if (origin?.shortcut && section === 'More') {
      depth.progress.setValue(1)
      return
    }
    depth.progress.setValue(0)
    depth.play(1)
  }, [coverKey, depth])
  const lockedRef = useRef(false)
  lockedRef.current = locked
  const popCover = () =>
    lockedRef.current
      ? settle()
      : origin?.shortcut && section === 'More'
        ? onCoverClose?.()
        : depth.play(0, () => onCoverClose?.())
  const back = () => (coverKey ? popCover() : exit())
  const settle = () =>
    depth.claim(
      Animated.spring(depth.progress, {
        toValue: 1,
        damping: 24,
        stiffness: 270,
        overshootClamping: true,
        useNativeDriver: true,
      }),
    )
  const dismiss = () => {
    if (lockedRef.current) {
      settle()
      return
    }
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
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { transform: [{ translateX: pushX(motion.progress, origin || reduced ? 0 : w) }] },
      ]}
    >
      <Expansion
        origin={origin}
        progress={motion.progress}
        badge={origin?.shortcut ? <Mini name={origin.shortcut} tint={tint} size={42} /> : undefined}
      >
        <Animated.View
          pointerEvents={coverKey ? 'none' : 'auto'}
          accessibilityElementsHidden={!!coverKey}
          importantForAccessibility={coverKey ? 'no-hide-descendants' : 'auto'}
          style={[
            { flex: 1, paddingTop: pad, backgroundColor: paper },
            reduced ? null : recedeStyle(depth.progress),
          ]}
        >
          <PageSwap fill page={['Team', 'Inbox', 'More'].indexOf(section)}>
            {bar(
              section === 'Inbox'
                ? 'Approvals'
                : section === 'Team'
                  ? 'My team'
                  : section === 'Payslips'
                    ? 'Salary & payslips'
                    : section,
              back,
            )}
            <TabBody offsets={offsets} retap={retap} section={section} edge={edge} bottom={bottom}>
              {children}
              {footer}
            </TabBody>
          </PageSwap>
          <View {...bodyEdge} style={edgeStrip} />
        </Animated.View>
        {!!coverKey && (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: paper,
                paddingTop: pad,
                opacity: reduced ? depth.progress : 1,
                transform: [{ translateX: pushX(depth.progress, reduced ? 0 : w) }],
              },
            ]}
          >
            {bar(coverTitle ?? section, popCover)}
            <ScrollView
              style={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              contentInsetAdjustmentBehavior="never"
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={{ paddingHorizontal: edge, gap: 13, paddingBottom: bottom + 34 }}
            >
              {cover}
              {footer}
            </ScrollView>
            <View {...(origin?.shortcut && section === 'More' ? bodyEdge : coverEdge)} style={edgeStrip} />
          </Animated.View>
        )}
      </Expansion>
    </Animated.View>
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
  const { position, width, bind } = useScrub(items.length, index, select)
  return (
    <View style={{ backgroundColor: '#EDEAE3', padding: 4, borderRadius: 25 }}>
      <View
        {...bind}
        style={{ flexDirection: 'row', ...(Platform.OS === 'web' && { touchAction: 'pan-y' as const }) }}
      >
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: width / items.length,
            borderRadius: 24,
            backgroundColor: tints[tint][0],
            transform: [{ translateX: Animated.multiply(position, width / items.length) }],
          }}
        />
        {items.map((name, i) => (
          <Tap key={name} label={name} selected={index === i} onPress={() => select(i)} style={{ flex: 1 }}>
            <View style={{ height: 42, justifyContent: 'center', alignItems: 'center' }}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[ui.label, { fontFamily: fonts.bold, color: ink }]}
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
