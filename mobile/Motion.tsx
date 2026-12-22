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
  StyleSheet,
  View,
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { paper } from './theme'
import * as Haptics from 'expo-haptics'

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
        onPressOut={release}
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
      duration: 285,
      delay: Math.min(105, delay * 0.44),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [y, delay, reduced])
  return (
    <Animated.View
      style={{
        opacity: y,
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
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
  const settle = () => {
    if (reduced) position.setValue(index)
    else Animated.timing(position, { ...tabTiming, duration: 190, toValue: index }).start()
  }
  useLayoutEffect(() => {
    active.current = null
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
        active.current = handlers.current.index
        handlers.current.track(g.moveX)
      },
      onPanResponderMove: (_, g) => {
        if (active.current !== null) handlers.current.track(g.moveX)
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
