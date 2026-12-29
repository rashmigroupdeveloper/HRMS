import { createContext, useContext, useEffect, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react'
import {
  AccessibilityInfo,
  Animated,
  Easing,
  ScrollView,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { usePosture } from './Hinge'
import { paper } from './theme'

// Space on each side of a centred column that is never wider than `limit`, clear of notches in landscape. The two sides
// differ on iPhone Duo, where the system keeps a strip on one edge only.
export function useGutter(limit: number, compact = 13, regular = 19) {
  const { width } = useWindowDimensions()
  const { left, right } = useSafeAreaInsets()
  const side = (inset: number) => Math.max((width < 360 ? compact : regular) + inset, (width - limit) / 2)
  return { left: side(left), right: side(right) }
}

// iPhone Duo keeps 84 points on one edge for its camera, clock and controls: the right when closed or open on its side,
// the left for the left app in Split View. The tab bar stands there, below the clock.
export function useStrip() {
  const { left, right } = useSafeAreaInsets()
  const edge = right >= 70 && left < 20 ? ('right' as const) : left >= 70 && right < 20 ? ('left' as const) : undefined
  return { edge, space: { paddingLeft: edge === 'left' ? left : 0, paddingRight: edge === 'right' ? right : 0 } }
}

// The hinge of a foldable runs through the middle of the open screen, so two-column pages meet there and
// leave this much clear around it.
export const FOLD = 24
// Room for the tab bar when it stands on the right edge.
export const RAIL = 98

// Two columns start where an unfolded phone does: iPhone Duo's inner screen is 669 points wide, its outer 466.
// Larger text needs more room. A phone on its side has its tab bar on the right edge, to save height, and iPhone Duo in the
// strip its system keeps clear; everywhere else the bar is at the bottom, so both halves are equally wide.
export function useWide() {
  const { width, height, fontScale } = useWindowDimensions()
  const { left, right } = useSafeAreaInsets()
  const { edge } = useStrip()
  const wide = width - left - right >= 600 * Math.max(1, fontScale)
  const rail = edge ?? (wide && width > height && height < 500 ? ('right' as const) : undefined)
  // The strip already keeps its own space clear.
  return { wide, rail, room: rail && !edge ? RAIL : 0 }
}

// A dialog on a wide screen sits in the right half, beside the page it asks about: in the middle, the fold would run
// through its text and buttons.
export function useDialogSide(edge: number) {
  const { width, height } = useWindowDimensions()
  const { left, right } = useSafeAreaInsets()
  const { wide } = useWide()
  const { laptop } = usePosture()
  return {
    paddingLeft: wide ? (width + FOLD) / 2 : edge + left,
    paddingRight: edge + right,
    // Half open on a table, the questions are answered on the half that lies flat.
    ...(laptop && { paddingTop: height / 2 + FOLD }),
  }
}

// A sheet that rises from the bottom: beside the strip of an iPhone Duo, and on one side of the fold when the phone has one.
export function useSheet(limit: number) {
  const { width, height } = useWindowDimensions()
  const { right } = useSafeAreaInsets()
  const { wide } = useWide()
  const { space } = useStrip()
  const { hinged, laptop } = usePosture()
  const beside = wide && hinged && width > height
  const side = beside ? { paddingLeft: (width + FOLD) / 2, paddingRight: right } : space
  return {
    side,
    width: Math.min(width - side.paddingLeft - side.paddingRight, limit),
    tallest: laptop ? height / 2 - FOLD : height,
  }
}

// On a wide screen a page lies in front of the landscape. `air` is how much of it shows between the header and the page,
// `lead` the space above the first card. A phone on its side has no height to spare.
//
// Scrolling either page raises both over the landscape, so they stay level and the content gets the height; back at the
// top, the landscape returns. Each page is `gain` taller than the screen below it, and needs that much more end padding.
export function useLeaf(page: unknown) {
  const { height } = useWindowDimensions()
  const { top } = useSafeAreaInsets()
  const { wide } = useWide()
  const { laptop } = usePosture()
  // Half open on a table: the landscape stands on the upper half, and the page keeps to the lower one.
  const air = laptop
    ? Math.round(height / 2 + FOLD) - Math.max(top, 16) - 60
    : !wide || height < 500 ? 0 : height < 720 ? 58 : 104
  const gain = air && !laptop ? air - 14 : 0
  const raised = useRef(false)
  const lift = useRef(new Animated.Value(0)).current
  const still = useRef(false)
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((on) => (still.current = on)).catch(() => {})
    const change = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => (still.current = on))
    return () => change.remove()
  }, [])
  const raise = useRef((up: boolean) => {
    if (raised.current === up) return
    raised.current = up
    Animated.timing(lift, {
      toValue: up ? 1 : 0,
      duration: still.current ? 0 : 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    }).start()
  }).current
  useEffect(() => raise(false), [page, raise])
  const follow = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { y } = e.nativeEvent.contentOffset
    if (y > 28) raise(true)
    else if (y < 6) raise(false)
  }
  const leaf = air
    ? {
        flex: 1,
        marginTop: air,
        marginBottom: -gain,
        backgroundColor: paper,
        borderTopLeftRadius: 30,
        borderTopRightRadius: 30,
        overflow: 'hidden' as const,
        transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -gain] }) }],
      }
    : { flex: 1 }
  return { air, gain, leaf, lead: air ? 18 : 0, follow }
}

// What a page needs to lay out its own leaves: `edge` is the outer margin, `end` the space below the last card.
export type Spread = ReturnType<typeof useLeaf> & {
  edge: { left: number; right: number }
  end: number
  main?: RefObject<ComponentRef<typeof ScrollView> | null>
  note?: ReactNode
}

// One page, or a list on the left half with what was opened from it on the right. Each half scrolls by itself.
// A new `turn` starts the left half from its top again.
export function Leaves({ spread, left, turn, children }: { spread: Spread; left?: ReactNode; turn?: string | number; children: ReactNode }) {
  const { air, gain, leaf, lead, follow, edge, end, main, note } = spread
  const two = left !== undefined
  const space = { paddingTop: lead, paddingBottom: end + gain, gap: 14 }
  const shared = {
    style: { flex: 1 },
    showsVerticalScrollIndicator: false,
    contentInsetAdjustmentBehavior: 'never',
    keyboardShouldPersistTaps: 'handled',
    automaticallyAdjustKeyboardInsets: true,
    scrollEventThrottle: 16,
    onScroll: follow,
  } as const
  return (
    <View style={{ flex: 1, flexDirection: 'row', gap: two && air ? 6 : 0 }}>
      {two && (
        <Animated.View style={leaf}>
          <ScrollView key={turn} {...shared} contentContainerStyle={{ ...space, paddingLeft: edge.left, paddingRight: FOLD / 2 }}>
            {left}
          </ScrollView>
        </Animated.View>
      )}
      <Animated.View style={leaf}>
        <ScrollView
          {...shared}
          ref={main}
          contentContainerStyle={
            two
              ? { ...space, paddingLeft: FOLD / 2, paddingRight: edge.right }
              : { ...space, paddingLeft: edge.left, paddingRight: edge.right }
          }
        >
          {note}
          {children}
        </ScrollView>
      </Animated.View>
    </View>
  )
}

// Pages that show a list and, beside it, whatever was opened from it.
const paired = ['Team', 'Inbox', 'More', 'Documents']
export function isPaired(section: string | null) {
  return !!section && paired.includes(section)
}

// A page shown inside one half of the screen stays a single column.
export const Pane = createContext(false)
export function useColumns() {
  const { wide } = useWide()
  return !useContext(Pane) && wide
}
export function Columns({ left, right, single = false }: { left: ReactNode; right: ReactNode; single?: boolean }) {
  const row = useColumns() && !single
  const column = [{ gap: 13 }, row && { flex: 1, minWidth: 0 }]
  return (
    <View
      style={
        row
          ? { flexDirection: 'row', alignItems: 'flex-start', gap: FOLD }
          : { gap: 13, width: '100%', maxWidth: 600, alignSelf: 'center' }
      }
    >
      <View style={column}>{left}</View>
      <View style={column}>{right}</View>
    </View>
  )
}

// Home and its loading skeleton share these measurements.
export function useHomeLayout() {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const top = Math.max(insets.top, 16)
  const gutter = useGutter(1110)
  const { wide, rail, room } = useWide()
  const { laptop } = usePosture()
  // A phone on its side: the greeting moves up beside the logo and the horizon is low.
  const short = wide && height < 500
  const hero = laptop
    ? // The landscape stands on the upper half; the first cards start below the fold.
      Math.round(height / 2) + FOLD + 64
    : short
    ? top + 134
    : wide
      ? top + Math.round(Math.min(410, Math.max(300, Math.min(width * 0.36, height * 0.45))))
      : // The cover of a flip phone is nearly square: less sky, so the punch times clear the tab bar.
        top + (height < 500 ? 246 : 296)
  const end = Math.max(gutter.right, room ? room + insets.right : 0)
  const half = (width - FOLD) / 2
  const columns = wide ? [half - gutter.left, half - end] : [width - gutter.left - gutter.right, 0]
  return { wide, short, rail, laptop, top, gutter, end, hero, overlap: short ? 26 : 64, columns }
}
