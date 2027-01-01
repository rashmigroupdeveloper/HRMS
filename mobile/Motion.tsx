import { usePersonal, canBuzz } from './Choices'
import {
  createContext,
  useContext,
  useMemo,
  useLayoutEffect,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
import {
  AccessibilityInfo,
  LayoutAnimation,
  StyleSheet,
  Text,
  View,
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { Check, ChevronDown } from 'lucide-react-native'
import { fonts, ink, paper, tints, type Tint } from './theme'
import * as Haptics from 'expo-haptics'

export const touchSize = Platform.OS === 'android' ? 48 : 44

const Reduced = createContext(false)
export function useReduced() {
  const system = useContext(Reduced)
  const { choices } = usePersonal()
  return system || choices.quiet
}

export function MotionProvider({ children }: { children: ReactNode }) {
  const [reduced, set] = useState(false)
  useEffect(() => {
    let current = true
    const media =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.matchMedia?.('(prefers-reduced-motion: reduce)')
        : undefined
    if (media) {
      const update = () => set(media.matches)
      update()
      media.addEventListener('change', update)
      return () => media.removeEventListener('change', update)
    }
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (current) set(v)
    })
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', set)
    return () => {
      current = false
      subscription.remove()
    }
  }, [])
  return <Reduced.Provider value={reduced}>{children}</Reduced.Provider>
}

// The expanding paper and its contents share the same interruptible progress.
// Scale only the paper on two axes, so letters and icons retain their proportions.
export type Origin = {
  shortcut?: import('./Shortcuts').Shortcut
  x: number
  y: number
  width: number
  height: number
}
export function Expansion({
  badge,
  origin,
  progress,
  children,
}: {
  badge?: ReactNode
  origin?: Origin
  progress: Animated.Value
  children: ReactNode
}) {
  const reduced = useReduced()
  const range = (from: number, to: number) =>
    progress.interpolate({
      inputRange: [0, 1],
      outputRange: [from, to],
      extrapolate: 'clamp',
    })
  if (reduced) return <Animated.View style={{ flex: 1, opacity: progress }}>{children}</Animated.View>
  if (!origin) return <View style={{ flex: 1 }}>{children}</View>
  const { x, y, width, height } = origin
  const sx = range(width, 1),
    sy = range(height, 1)
  // Inverse scale on the content clips it to the moving card without stretching type.
  const zoom = range(0.92, 1)
  return (
    <Animated.View style={{ flex: 1, transform: [{ translateX: range(x, 0) }, { translateY: range(y, 0) }] }}>
      <Animated.View
        style={{
          flex: 1,
          backgroundColor: paper,
          overflow: 'hidden',
          borderRadius: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [38, 26, 0] }),
          opacity: progress.interpolate({ inputRange: [0, 0.12, 1], outputRange: [badge ? 1 : 0, 1, 1] }),
          transform: [{ scaleX: sx }, { scaleY: sy }],
        }}
      >
        <Animated.View
          style={{
            flex: 1,
            opacity: progress.interpolate({ inputRange: [0, 0.28, 0.88, 1], outputRange: [0, 0, 1, 1] }),
            transform: [{ scaleX: Animated.divide(zoom, sx) }, { scaleY: Animated.divide(zoom, sy) }],
          }}
        >
          {children}
        </Animated.View>
        {!!badge && (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              inset: 0,
              justifyContent: 'center',
              alignItems: 'center',
              opacity: progress.interpolate({ inputRange: [0, 0.19, 0.54, 1], outputRange: [1, 1, 0, 0] }),
              transform: [
                { scaleX: Animated.divide(range(1, 1.85), sx) },
                { scaleY: Animated.divide(range(1, 1.85), sy) },
              ],
            }}
          >
            {badge}
          </Animated.View>
        )}
      </Animated.View>
    </Animated.View>
  )
}

const pushEase = Easing.bezier(0.2, 0.8, 0.22, 1)

export const tabTiming = { duration: 245, easing: pushEase, useNativeDriver: true }

export type Push = {
  progress: Animated.Value
  play: (to: 0 | 1, done?: () => void, tab?: boolean) => void
  stop: () => void
  claim: (anim: Animated.CompositeAnimation) => void
}

export function usePush(): Push {
  const progress = useRef(new Animated.Value(0)).current
  const reduced = useRef(false)
  reduced.current = useReduced()
  const run = useRef<Animated.CompositeAnimation | null>(null)
  const api = useRef<Push>(null!)
  if (!api.current) {
    const stop = () => {
      const current = run.current
      run.current = null
      current?.stop()
    }
    api.current = {
      progress,
      stop,
      play(to, done, tab) {
        stop()
        const anim = Animated.timing(progress, {
          toValue: to,
          duration: reduced.current ? 0 : tab ? tabTiming.duration : to ? 390 : 295,
          easing: tab ? pushEase : to ? Easing.bezier(0.24, 0.76, 0.18, 1) : Easing.bezier(0.32, 0.05, 0.22, 1),
          useNativeDriver: true,
        })
        run.current = anim
        anim.start(({ finished }) => {
          if (run.current !== anim) return
          run.current = null
          if (finished) done?.()
        })
      },
      claim(anim) {
        stop()
        run.current = anim
        anim.start(() => {
          if (run.current === anim) run.current = null
        })
      },
    }
  }
  return api.current
}

export function recedeStyle(progress: Animated.Value) {
  return {
    transform: [{ translateX: Animated.multiply(progress, -70) }],
  }
}

export function pushX(progress: Animated.Value, distance: number) {
  return progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] })
}

// Edge drag starts from the on-screen progress, so a push can be caught and reversed.
export function useEdge(
  progress: Animated.Value,
  distance: number,
  commit: () => void,
  control: { stop: () => void; claim: (anim: Animated.CompositeAnimation) => void },
) {
  const distanceRef = useRef(distance)
  const commitRef = useRef(commit)
  const controlRef = useRef(control)
  const drag = useRef<{ origin?: number; dx: number } | null>(null)
  distanceRef.current = distance
  commitRef.current = commit
  controlRef.current = control
  // Read the native position once when a finger takes over, never on every frame of a push.
  const handlers = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => g.dx > 7 && g.dx > Math.abs(g.dy) * 2,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const gesture: { origin?: number; dx: number } = { dx: 0 }
          drag.current = gesture
          controlRef.current.stop()
          progress.stopAnimation((value) => {
            if (drag.current !== gesture) return
            gesture.origin = value
            if (gesture.dx)
              progress.setValue(Math.max(0, Math.min(1, value - gesture.dx / (distanceRef.current || 1))))
          })
        },
        onPanResponderMove: (_, g) => {
          const gesture = drag.current
          if (!gesture) return
          gesture.dx = g.dx
          if (gesture.origin !== undefined)
            progress.setValue(Math.max(0, Math.min(1, gesture.origin - g.dx / (distanceRef.current || 1))))
        },
        onPanResponderRelease: (_, g) => {
          drag.current = null
          const width = distanceRef.current || 1
          if (g.dx + g.vx * 120 > width * 0.32 && g.vx > -0.25) commitRef.current()
          else
            controlRef.current.claim(
              Animated.spring(progress, {
                toValue: 1,
                velocity: (-g.vx * 1000) / width,
                damping: 29,
                stiffness: 270,
                overshootClamping: true,
                useNativeDriver: true,
              }),
            )
        },
        onPanResponderTerminate: () => {
          drag.current = null
          controlRef.current.claim(
            Animated.timing(progress, {
              toValue: 1,
              duration: 180,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          )
        },
      }),
    [progress],
  )
  return handlers.panHandlers
}

// Keep the outgoing pane mounted, including its scroll position, until the slide ends.
export function PageSwap({
  page,
  children,
  fill = false,
  wrap,
}: {
  fill?: boolean
  wrap?: number
  page: number
  children: ReactNode
}) {
  const [width, measure] = useState(0)
  const reduced = useReduced()
  const previous = useRef({ page, children })
  const [outgoing, setOutgoing] = useState<typeof previous.current>()
  const progress = useRef(new Animated.Value(1)).current
  useLayoutEffect(() => {
    if (previous.current.page !== page) {
      setOutgoing(reduced ? undefined : previous.current)
      progress.setValue(reduced ? 1 : 0)
    }
    previous.current = { page, children }
  }, [page, children, progress, reduced])
  useLayoutEffect(() => {
    if (!outgoing) return
    if (reduced) {
      progress.setValue(1)
      setOutgoing(undefined)
      return
    }
    const slide = Animated.timing(progress, {
      toValue: 1,
      duration: fill ? tabTiming.duration : 255,
      easing: pushEase,
      useNativeDriver: true,
    })
    slide.start(({ finished }) => {
      if (finished) setOutgoing(undefined)
    })
    return () => slide.stop()
  }, [outgoing, progress, reduced, fill])
  const delta = page - (outgoing?.page ?? page)
  const direction = wrap && Math.abs(delta) > wrap / 2 ? -Math.sign(delta) : Math.sign(delta)
  const distance = (fill ? width : width + 14) * direction
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ overflow: 'hidden', flex: fill ? 1 : undefined }}
    >
      {/* A quick reversal can make the departing page current again in the same frame. */}
      {outgoing && outgoing.page !== page && (
        <Animated.View
          key={outgoing.page}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: 'absolute',
            width: '100%',
            height: fill ? '100%' : undefined,
            gap: 13,
            transform: [{ translateX: Animated.multiply(progress, -distance) }],
          }}
        >
          {outgoing.children}
        </Animated.View>
      )}
      <Animated.View
        key={page}
        style={{ flex: fill ? 1 : undefined, gap: 13, transform: [{ translateX: pushX(progress, distance) }] }}
      >
        {children}
      </Animated.View>
    </View>
  )
}

export function feedback(confirm = false) {
  if (Platform.OS === 'web' || !canBuzz()) return
  const response = confirm
    ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : Haptics.selectionAsync()
  void response.catch(() => {})
}

export function Spin({ on, children }: { on: boolean; children: ReactNode }) {
  const reduced = useReduced()
  const turn = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!on || reduced) {
      turn.setValue(0)
      return
    }
    const loop = Animated.loop(
      Animated.timing(turn, {
        toValue: 1,
        duration: 720,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      }),
    )
    loop.start()
    return () => loop.stop()
  }, [on, turn, reduced])
  return (
    <Animated.View
      style={{
        transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
      }}
    >
      {children}
    </Animated.View>
  )
}

export function Tap({
  haptic = true,
  label,
  onPress,
  children,
  style,
  selected,
  expanded,
  disabled = false,
}: {
  label: string
  onPress: () => void
  children: ReactNode
  style?: StyleProp<ViewStyle>
  selected?: boolean
  expanded?: boolean
  disabled?: boolean
  haptic?: boolean
}) {
  const reduced = useReduced()
  const scale = useRef(new Animated.Value(1)).current
  const press = () =>
    Animated.timing(scale, {
      toValue: 0.966,
      duration: 76,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start()
  const release = () =>
    Animated.spring(scale, { toValue: 1, stiffness: 460, damping: 25, mass: 0.68, useNativeDriver: true }).start()
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        accessibilityState={{ selected, expanded, disabled }}
        style={({ pressed }) => ({ opacity: reduced && pressed ? 0.7 : 1 })}
        onPressIn={reduced ? undefined : press}
        onPressOut={reduced ? undefined : release}
        onPress={() => {
          if (haptic) feedback(label.startsWith('Confirm demo Punch'))
          onPress()
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  )
}

export function Rise({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const reduced = useReduced()
  const y = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced) {
      y.setValue(1)
      return
    }
    const motion = Animated.timing(y, {
      toValue: 1,
      duration: 340,
      delay: Math.min(240, delay * 0.8),
      easing: pushEase,
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [y, delay, reduced])
  return (
    <Animated.View
      style={{
        opacity: y,
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  )
}

// Opens and closes by height, so what sits below travels instead of jumping. At rest the height is the
// content's own, and a second tap turns round from wherever the panel has got to.
// `gap` is the space the parent leaves above it, which opens and closes with it.
export function Unfold({
  open,
  children,
  gap = 12,
  closed,
}: {
  open: boolean
  children: ReactNode
  gap?: number
  closed?: () => void
}) {
  const reduced = useReduced()
  const [rest, settle] = useState<boolean | undefined>(open)
  const [height, measure] = useState(0)
  const [expanded, expand] = useState(open)
  const native = Platform.OS !== 'web'
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current
  const shown = useRef(children)
  if (open) shown.current = children
  const finish = useRef(closed)
  finish.current = closed
  const measured = height > 0
  useLayoutEffect(() => {
    if (rest === open || (open && !measured && !reduced)) return
    const done = () => {
      expand(open)
      settle(open)
      if (!open) {
        measure(0)
        finish.current?.()
      }
    }
    if (reduced) {
      progress.setValue(open ? 1 : 0)
      done()
      return
    }
    const duration = open ? 310 : 230
    // The standard native Animated driver cannot interpolate height. Let Fabric move
    // the surrounding rows in one layout commit and use the fade to track completion.
    if (native) {
      LayoutAnimation.configureNext({ duration, update: { type: 'easeInEaseOut' } })
      expand(open)
    }
    settle(undefined)
    const motion = Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration,
      easing: pushEase,
      isInteraction: false,
      useNativeDriver: native,
    })
    motion.start(({ finished }) => finished && done())
    return () => motion.stop()
  }, [open, measured, reduced, progress])
  if (!open && rest === false) return null
  const moving = rest !== open
  return (
    <Animated.View
      pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      style={
        moving && {
          overflow: 'hidden',
          height: native ? (expanded ? height : 0) : Animated.multiply(progress, height),
          marginTop: native ? (expanded ? 0 : -gap) : progress.interpolate({ inputRange: [0, 1], outputRange: [-gap, 0] }),
          opacity: progress,
        }
      }
    >
      {/* Out of the flow while moving: a phone lays out a child of a zero-height box at zero height (a browser does
          not), so the panel would never learn its height and never open. */}
      <View
        style={moving && { position: 'absolute', top: 0, left: 0, right: 0 }}
        onLayout={(e) => measure(e.nativeEvent.layout.height)}
      >
        {shown.current}
      </View>
    </Animated.View>
  )
}

// One spring for small parts that follow a value: a chevron turning, a bar filling, a step arriving.
export function useSettle(value: number) {
  const reduced = useReduced()
  const position = useRef(new Animated.Value(value)).current
  useEffect(() => {
    if (reduced) return position.setValue(value)
    const motion = Animated.spring(position, {
      toValue: value,
      stiffness: 230,
      damping: 28,
      mass: 0.85,
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [value, reduced, position])
  return position
}

export function Turn({ open, size = 18, color = ink }: { open: boolean; size?: number; color?: string }) {
  const turn = useSettle(open ? 1 : 0)
  return (
    <Animated.View
      style={{
        transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }],
      }}
    >
      <ChevronDown size={size} color={color} />
    </Animated.View>
  )
}

export function Fill({ on, color, back, height = 5 }: { on: boolean; color: string; back: string; height?: number }) {
  const amount = useSettle(on ? 1 : 0)
  return (
    <View style={{ height, width: '100%', borderRadius: height, backgroundColor: back, overflow: 'hidden' }}>
      <Animated.View
        style={{
          flex: 1,
          borderRadius: height,
          backgroundColor: color,
          transformOrigin: 'left',
          opacity: amount.interpolate({ inputRange: [0, 0.04], outputRange: [0, 1], extrapolate: 'clamp' }),
          transform: [{ scaleX: amount }],
        }}
      />
    </View>
  )
}

// A small object lands with one light bounce. `calm` arrives without it, for a panel.
export function Pop({
  children,
  delay = 0,
  calm = false,
  style,
}: {
  children: ReactNode
  delay?: number
  calm?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const reduced = useReduced()
  const scale = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced) return scale.setValue(1)
    const motion = Animated.spring(scale, {
      toValue: 1,
      delay: Math.min(520, delay),
      stiffness: 300,
      damping: calm ? 32 : 17,
      mass: 0.8,
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [scale, delay, calm, reduced])
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: scale.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
          transform: [{ scale: scale.interpolate({ inputRange: [0, 1], outputRange: [calm ? 0.93 : 0.3, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  )
}

// A changed figure rolls: up when it grows, down when it falls.
export function Roll({ value, style, header }: { value: string | number; style: StyleProp<TextStyle>; header?: boolean }) {
  const reduced = useReduced()
  const text = String(value)
  const last = useRef(text)
  const [leaving, leave] = useState<{ text: string; way: number }>()
  const progress = useRef(new Animated.Value(1)).current
  useLayoutEffect(() => {
    if (last.current === text) return
    const way = parseFloat(text) < parseFloat(last.current) ? -1 : 1
    const old = last.current
    last.current = text
    // Only figures roll. A heading being typed simply changes.
    if (reduced || !/^\d/.test(old) || !/^\d/.test(text)) return leave(undefined)
    leave({ text: old, way })
    progress.setValue(0)
    const motion = Animated.timing(progress, { toValue: 1, duration: 330, easing: pushEase, useNativeDriver: true })
    motion.start(({ finished }) => finished && leave(undefined))
    return () => motion.stop()
  }, [text, reduced, progress])
  const travel = (StyleSheet.flatten(style)?.fontSize ?? 14) * 0.95 * (leaving?.way ?? 1)
  return (
    <View style={leaving && { overflow: 'hidden' }}>
      <Animated.Text
        accessibilityRole={header ? 'header' : undefined}
        style={[
          style,
          !!leaving && {
            opacity: progress,
            transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }) }],
          },
        ]}
      >
        {text}
      </Animated.Text>
      {leaving && (
        <Animated.Text
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          style={[
            style,
            {
              position: 'absolute',
              left: 0,
              right: 0,
              opacity: progress.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
              transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -travel] }) }],
            },
          ]}
        >
          {leaving.text}
        </Animated.Text>
      )}
    </View>
  )
}

// Something was finished: the tick lands and a ring leaves it once.
export function Tick({ tint, size = 34 }: { tint: Tint; size?: number }) {
  const reduced = useReduced()
  const ring = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced) return
    const motion = Animated.timing(ring, {
      toValue: 1,
      delay: 130,
      duration: 620,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [ring, reduced])
  const [accent, , , mid] = tints[tint]
  const round = { width: size, height: size, borderRadius: size / 2 }
  return (
    <View style={round}>
      {!reduced && (
        <Animated.View
          pointerEvents="none"
          style={[
            round,
            {
              position: 'absolute',
              borderWidth: 2,
              borderColor: mid,
              opacity: ring.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.8, 0] }),
              transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.1] }) }],
            },
          ]}
        />
      )}
      <Pop style={[round, { backgroundColor: accent, alignItems: 'center', justifyContent: 'center' }]}>
        <Pop delay={110}>
          <Check color={ink} size={size * 0.56} strokeWidth={2.8} />
        </Pop>
      </Pop>
    </View>
  )
}

export function Done({ text, tint }: { text: string; tint: Tint }) {
  return (
    <Rise key={text}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          padding: 12,
          borderRadius: 24,
          overflow: 'hidden',
          backgroundColor: tints[tint][1],
        }}
      >
        <Tick tint={tint} />
        <Text accessibilityLiveRegion="polite" style={{ flex: 1, fontFamily: fonts.bold, fontSize: 14, color: ink }}>
          {text}
        </Text>
      </View>
    </Rise>
  )
}

// Animate a handful of composited layers, never redraw the landscape on each frame.
export function useFloat(ms: number, active: boolean) {
  const reduced = useReduced()
  const phase = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!active || reduced) return
    // One complete cycle on the native driver. A sequence would ask JS to start every return trip.
    const ease = Easing.inOut(Easing.sin)
    phase.setValue(0)
    const loop = Animated.loop(
      Animated.timing(phase, {
        toValue: 1,
        duration: ms * 2,
        easing: (t) => (t < 0.5 ? ease(t * 2) / 2 : (1 + ease(t * 2 - 1)) / 2),
        useNativeDriver: true,
        isInteraction: false,
      }),
    )
    loop.start()
    return () => loop.stop()
  }, [ms, active, phase, reduced])
  return useMemo(() => phase.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] }), [phase])
}

// Remove concealed values from the tree immediately, including accessibility text.
export function PrivateText({
  visible,
  value,
  style,
}: {
  visible: boolean
  value: string
  style: import('react-native').StyleProp<import('react-native').TextStyle>
}) {
  const reduced = useReduced()
  const display = visible ? value : '•••• ••••'
  // A single animated line for ledger rows. Only the large amount needs individual glyphs.
  const size = StyleSheet.flatten(style)?.fontSize ?? 14
  const hero = size >= 26 && display.length <= 11
  const progress = useRef(new Animated.Value(1)).current
  const previous = useRef(visible)
  useLayoutEffect(() => {
    if (previous.current === visible || reduced) {
      previous.current = visible
      progress.setValue(1)
      return
    }
    previous.current = visible
    progress.setValue(0)
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: visible ? (hero ? 465 : 285) : hero ? 315 : 210,
      easing: Easing.linear,
      useNativeDriver: true,
      isInteraction: false,
    })
    animation.start()
    return () => animation.stop()
  }, [visible, reduced, progress, hero])
  const glyphs = hero ? Array.from(display) : [display]
  return (
    <Animated.View
      accessible
      accessibilityLabel={visible ? value : 'Hidden'}
      style={{ flexShrink: 1, maxWidth: '100%', overflow: 'hidden' }}
    >
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ flexDirection: 'row', alignItems: 'baseline' }}
      >
        {glyphs.map((glyph, i) => {
          const lane = visible ? i : glyphs.length - 1 - i
          const delay = glyphs.length === 1 ? 0 : (lane / (glyphs.length - 1)) * 0.36
          const phase = progress.interpolate({
            inputRange: [delay, delay + 0.64, 1.01],
            outputRange: [0, 1, 1],
            extrapolate: 'clamp',
          })
          return (
            <Animated.Text
              key={i}
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                style,
                {
                  flexShrink: hero ? 0 : 1,
                  fontVariant: ['tabular-nums'],
                  opacity: phase.interpolate({
                    inputRange: [0, 0.55, 1],
                    outputRange: [visible ? 0 : 0.42, 1, 1],
                  }),
                  transform: [
                    {
                      translateY: phase.interpolate({
                        inputRange: [0, 0.45, 0.78, 1],
                        outputRange: [size * (visible ? 0.62 : -0.22), size * 0.09, -size * 0.026, 0],
                      }),
                    },
                    {
                      scale: phase.interpolate({
                        inputRange: [0, 0.72, 1],
                        outputRange: [visible ? 0.87 : 0.54, 1.04, 1],
                      }),
                    },
                  ],
                },
              ]}
            >
              {glyph}
            </Animated.Text>
          )
        })}
      </Animated.View>
    </Animated.View>
  )
}

// Track a horizontal selection without taking vertical scrolling away from its parent.
export function useScrub(count: number, index: number, select: (i: number) => void) {
  const reduced = useReduced()
  const position = useRef(new Animated.Value(index)).current
  const [width, measure] = useState(0)
  const ref = useRef<React.ComponentRef<typeof View>>(null)
  const left = useRef(0)
  const active = useRef<number | null>(null)
  const [dragging, drag] = useState(false)
  const settle = () => {
    if (reduced) position.setValue(index)
    else Animated.timing(position, { ...tabTiming, duration: 190, toValue: index }).start()
  }
  useLayoutEffect(() => {
    active.current = null
    drag(false)
    settle()
  }, [index, width, reduced, count])
  function track(x: number) {
    const next = Math.max(0, Math.min(count - 1, ((x - left.current) * count) / width - 0.5))
    const i = Math.round(next)
    if (i !== active.current) feedback()
    active.current = i
    position.setValue(reduced ? i : next)
  }
  function end(cancel = false) {
    const value = active.current
    active.current = null
    drag(false)
    if (cancel || value === null || value === index) settle()
    else select(value)
  }
  const handlers = useRef({ track, end, width, index })
  handlers.current = { track, end, width, index }
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        handlers.current.width > 0 &&
        g.numberActiveTouches === 1 &&
        Math.abs(g.dx) > 6 &&
        Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: (_, g) => {
        drag(true)
        active.current = handlers.current.index
        handlers.current.track(g.moveX)
      },
      onPanResponderMove: (_, g) => {
        if (g.numberActiveTouches !== 1) handlers.current.end(true)
        else if (active.current !== null) handlers.current.track(g.moveX)
      },
      onPanResponderRelease: () => handlers.current.end(),
      onPanResponderTerminate: () => handlers.current.end(true),
    }),
  )
  const locate = () =>
    ref.current?.measureInWindow((x) => {
      left.current = x
    })
  return {
    position,
    dragging,
    width,
    bind: {
      ...pan.panHandlers,
      ref,
      collapsable: false,
      onTouchStart: locate,
      onLayout: (e: { nativeEvent: { layout: { width: number } } }) => {
        measure(e.nativeEvent.layout.width)
        locate()
      },
    },
  }
}
