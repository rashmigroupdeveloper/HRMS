import { Mini } from './Shortcuts'
import { useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import {
  Animated,
  Easing,
  type ViewStyle,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { ArrowLeft, Palette, X } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import { followHinge, isHalfOpen } from './Hinge'
import { FOLD, isPaired, Pane, useGutter, useLeaf, useWide } from './layout'
import { Sky } from './Sky'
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
// The row whose record is open beside its list.
export const chosen = (color: string): ViewStyle => ({
  backgroundColor: color,
  borderColor: 'transparent',
  borderRadius: 18,
  marginHorizontal: -9,
  paddingHorizontal: 9,
  paddingBottom: 12,
})
// A page title in front of the landscape.
export const onStage: ViewStyle = { backgroundColor: 'rgba(255,255,255,.82)', borderRadius: 22, minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 }
const edgeStrip = { position: 'absolute' as const, top: 52, left: 0, bottom: 0, width: 22, zIndex: 4 }
type TabScroll = {
  offsets: Partial<Record<Section, number>>
  retap: number
}

// Retain positions without keeping hidden pages and their data subscriptions mounted.
function TabBody({
  follow,
  offsets,
  retap,
  section,
  space,
  children,
}: TabScroll & {
  follow: ReturnType<typeof useLeaf>['follow']
  section: Section
  space: ViewStyle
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
      onScroll={(e) => {
        follow(e)
        if (remember) offsets[section] = Math.max(0, e.nativeEvent.contentOffset.y)
      }}
      contentContainerStyle={[{ gap: 13 }, space]}
    >
      {children}
    </ScrollView>
  )
}

// The right half when nothing is open and the page has no view of its own for it.
const empty: Partial<Record<Section, [string, string]>> = {
  Team: ['Choose a person', 'Their attendance opens here.'],
  Inbox: ['No request open', 'One you choose opens here.'],
  More: ['Choose a service', 'It opens here, beside the list.'],
  Documents: ['Choose a document', 'It opens here, beside the list.'],
}

// One landscape behind the whole width of an open screen. Its middle is the fold, and the pages lie in front of it like
// the two leaves of a book. It stays in place while the pages change.
export function Stage({ tint, active, height }: { tint: Tint; active: boolean; height: number }) {
  const reduced = useReduced()
  const scroll = useRef(new Animated.Value(0)).current
  const fold = useRef(new Animated.Value(reduced ? 1 : 0)).current
  useEffect(() => {
    const rise = Animated.timing(fold, {
      toValue: 1,
      duration: reduced ? 0 : 1300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    })
    if (reduced || !isHalfOpen()) rise.start()
    const leave = reduced ? undefined : followHinge(fold, () => rise.start())
    return () => {
      leave?.()
      rise.stop()
    }
  }, [fold, reduced])
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, overflow: 'hidden' }}>
      <Sky tint={tint} active={active} scroll={scroll} fold={fold} />
    </View>
  )
}

export function Workspace({
  offsets,
  retap,
  section,
  live = false,
  active,
  tint,
  exit,
  appearance,
  motion,
  origin,
  coverKey,
  coverTitle,
  cover,
  onCoverClose,
  idle,
  locked = false,
  children,
}: TabScroll & {
  section: Section
  live?: boolean
  active: boolean
  tint: Tint
  exit: () => void
  appearance: () => void
  origin?: Origin
  motion: Push
  coverKey?: string | null
  coverTitle?: string
  cover?: ReactNode
  onCoverClose?: () => void
  idle?: ReactNode
  locked?: boolean
  children: ReactNode
}) {
  const { top, bottom } = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const reduced = useReduced()
  const depth = usePush()
  const inset = useSafeAreaInsets()
  const { wide, rail, room } = useWide()
  const split = wide && isPaired(section)
  const half = width / 2
  const outer = Math.max(18, (width - 1200) / 2)
  const column = useGutter(600, 12, 18)
  const full = useGutter(1110, 12, 18)
  // Both halves keep clear of the fold.
  const listSpace = split
    ? { paddingLeft: outer + inset.left, paddingRight: FOLD / 2 }
    : wide ? { paddingLeft: full.left, paddingRight: full.right } : { paddingLeft: column.left, paddingRight: column.right }
  const openSpace = split
    ? { paddingLeft: FOLD / 2, paddingRight: Math.max(outer, room) + inset.right }
    : { paddingLeft: column.left, paddingRight: column.right }
  const pad = Math.max(top, 16) + 4
  const { air, gain, leaf, lead, follow } = useLeaf(section)
  const seen = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!coverKey) {
      // Closed by its own action (an approval recorded) rather than Back: the list still has to come home.
      if (seen.current) depth.play(0)
      seen.current = null
      return
    }
    if (seen.current === coverKey) return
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
  const bodyEdge = useEdge(motion.progress, width, dismiss, motion)
  const coverEdge = useEdge(depth.progress, width, dismiss, depth)
  const bar = (title: string, onBack: () => void, space: ViewStyle, beside = false) => (
    <View style={[ui.row, space, { marginBottom: 12 }]}>
      <Tap label={beside ? 'Close ' + title : 'Go back'} onPress={onBack}>
        <View style={ui.round}>
          {beside ? <X size={20} color={ink} /> : <ArrowLeft size={20} color={ink} />}
        </View>
      </Tap>
      <View style={{ flex: 1, alignItems: 'center', marginHorizontal: 8 }}>
        <View style={!!air && (split || !beside) && onStage}>
          <Text numberOfLines={1} style={[ui.title, { textAlign: 'center' }]}>
            {title}
          </Text>
        </View>
      </View>
      {beside ? (
        <View style={{ width: 44 }} />
      ) : (
        <Tap label="Page appearance" onPress={appearance}>
          <View style={[ui.round, { backgroundColor: tints[tint][1] }]}>
            <Palette size={20} color={ink} />
          </View>
        </Tap>
      )}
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
        { transform: [{ translateX: pushX(motion.progress, origin || reduced ? 0 : width) }] },
      ]}
    >
      <Expansion
        origin={origin}
        progress={motion.progress}
        badge={origin?.shortcut ? <Mini name={origin.shortcut} tint={tint} size={42} /> : undefined}
      >
        <View style={[StyleSheet.absoluteFill, { backgroundColor: air ? '#DDD7CA' : paper }]} />
        {!!air && <Stage tint={tint} active={active} height={pad + 56 + air + 34} />}
        <Animated.View
          pointerEvents={(split ? locked : coverKey) ? 'none' : 'auto'}
          accessibilityElementsHidden={!split && !!coverKey}
          importantForAccessibility={!split && coverKey ? 'no-hide-descendants' : 'auto'}
          style={[
            { flex: 1, paddingTop: pad },
            split
              ? { width: half - 3 }
              : reduced
                ? null
                : recedeStyle(depth.progress),
          ]}
        >
          {/* PageSwap puts 13 between the header and the leaf; the right half has no such gap. */}
          <PageSwap fill page={['Team', 'Inbox', 'More'].indexOf(section)}>
            {bar(
              section === 'Inbox'
                ? 'Approvals'
                : section === 'Team'
                  ? 'My team'
                  : section === 'Payslips'
                    ? 'Salary & payslips'
                    : section,
              split ? exit : back,
              listSpace,
            )}
            <Animated.View style={[leaf, !!air && { marginTop: air - 13 }]}>
              <TabBody follow={follow} offsets={offsets} retap={retap} section={section} space={{ ...listSpace, paddingTop: lead, paddingBottom: bottom + gain + (rail ? 34 : 108) }}>
                {children}
                {footer}
              </TabBody>
            </Animated.View>
          </PageSwap>
          <View {...bodyEdge} style={edgeStrip} />
        </Animated.View>
        {split && !coverKey && (
          <View style={{ position: 'absolute', left: half + 3, right: 0, top: 0, bottom: 0, paddingTop: pad + 56 }}>
            <Animated.View style={leaf}>
              <ScrollView
                onScroll={follow}
                scrollEventThrottle={16}
                key={section}
                style={{ flex: 1 }}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ ...openSpace, gap: 13, paddingTop: lead, paddingBottom: bottom + gain + (rail ? 34 : 108) }}
              >
                <Pane.Provider value>
                  {idle ?? (
                    <View style={[ui.card, { gap: 4 }]}>
                      <Text style={ui.title}>{empty[section]?.[0]}</Text>
                      <Text style={ui.label}>{empty[section]?.[1]}</Text>
                    </View>
                  )}
                </Pane.Provider>
              </ScrollView>
            </Animated.View>
          </View>
        )}
        {!!coverKey && (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                left: split ? half + 3 : 0,
                backgroundColor: split ? undefined : paper,
                paddingTop: pad,
                opacity: reduced || split ? depth.progress : 1,
                transform: [{ translateX: pushX(depth.progress, reduced ? 0 : split ? 30 : width) }],
              },
            ]}
          >
            {bar(coverTitle ?? section, popCover, openSpace, split)}
            <Animated.View style={split ? leaf : { flex: 1 }}>
              <ScrollView
                onScroll={split ? follow : undefined}
                scrollEventThrottle={16}
                style={{ flex: 1 }}
                showsVerticalScrollIndicator={false}
                contentInsetAdjustmentBehavior="never"
                keyboardShouldPersistTaps="handled"
                automaticallyAdjustKeyboardInsets
                contentContainerStyle={{ ...openSpace, gap: 13, paddingTop: split ? lead : 0, paddingBottom: bottom + (split ? gain : 0) + (split && !rail ? 108 : 34) }}
              >
                <Pane.Provider value={split}>{cover}</Pane.Provider>
                {footer}
              </ScrollView>
            </Animated.View>
            {!split && <View {...(origin?.shortcut && section === 'More' ? bodyEdge : coverEdge)} style={edgeStrip} />}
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
            <View style={{ minHeight: 44, paddingVertical: 6, justifyContent: 'center', alignItems: 'center' }}>
              <Text
                style={[ui.label, { fontFamily: fonts.bold, color: ink, textAlign: 'center' }]}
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
