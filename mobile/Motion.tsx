import { useMemo, useLayoutEffect, useState, useEffect, useRef, type ReactNode } from 'react'
import { View, Animated, Easing, PanResponder, Platform, Pressable, type StyleProp, type ViewStyle } from 'react-native'
import * as Haptics from 'expo-haptics'

// Home → Profile is the screen push everything else follows.
const pushEase = Easing.bezier(0.2, 0.8, 0.22, 1)

export type Push = {
  progress: Animated.Value
  play: (to: 0 | 1, done?: () => void) => void
  stop: () => void
  claim: (anim: Animated.CompositeAnimation) => void
}

export function usePush(): Push {
  const progress = useRef(new Animated.Value(0)).current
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
      play(to, done) {
        stop()
        const anim = Animated.timing(progress, {
          toValue: to,
          duration: to ? 440 : 300,
          easing: to ? pushEase : Easing.out(Easing.cubic),
          useNativeDriver: true,
        })
        run.current = anim
        anim.start(({ finished }) => {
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
            if (gesture.dx) progress.setValue(Math.max(0, Math.min(1, value - gesture.dx / (distanceRef.current || 1))))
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
          if (g.dx > width * 0.28 || g.vx > 0.65) commitRef.current()
          else
            controlRef.current.claim(
              Animated.spring(progress, {
                toValue: 1,
                damping: 24,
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
  const previous = useRef({ page, children })
  const [outgoing, setOutgoing] = useState<typeof previous.current>()
  const progress = useRef(new Animated.Value(1)).current
  useLayoutEffect(() => {
    if (previous.current.page !== page) {
      setOutgoing(previous.current)
      progress.setValue(0)
    }
    previous.current = { page, children }
  }, [page, children, progress])
  useLayoutEffect(() => {
    if (!outgoing) return
    const slide = Animated.timing(progress, { toValue: 1, duration: 410, easing: pushEase, useNativeDriver: true })
    slide.start(({ finished }) => {
      if (finished) setOutgoing(undefined)
    })
    return () => slide.stop()
  }, [outgoing, progress])
  const delta = page - (outgoing?.page ?? page)
  const direction = wrap && Math.abs(delta) > wrap / 2 ? -Math.sign(delta) : Math.sign(delta)
  const distance = (fill ? width : width + 14) * direction
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ overflow: 'hidden', flex: fill ? 1 : undefined }}
    >
      {outgoing && (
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
  if (Platform.OS === 'web') return
  const response = confirm
    ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : Haptics.selectionAsync()
  void response.catch(() => {})
}

export function Tap({
  label,
  onPress,
  children,
  style,
  selected,
}: {
  label: string
  onPress: () => void
  children: ReactNode
  style?: StyleProp<ViewStyle>
  selected?: boolean
}) {
  const scale = useRef(new Animated.Value(1)).current
  const press = () =>
    Animated.timing(scale, {
      toValue: 0.93,
      duration: 92,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start()
  const release = () =>
    Animated.spring(scale, { toValue: 1, stiffness: 460, damping: 19, mass: 0.68, useNativeDriver: true }).start()
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={selected === undefined ? {} : { selected }}
        onPressIn={press}
        onPressOut={release}
        onPress={() => {
          feedback(label.startsWith('Confirm demo Punch'))
          onPress()
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  )
}

export function Rise({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const y = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const motion = Animated.timing(y, {
      toValue: 1,
      duration: 480,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [y, delay])
  return (
    <Animated.View
      style={{
        opacity: y,
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  )
}

// Animate a handful of composited layers, never redraw the landscape on each frame.
export function useFloat(ms: number, active: boolean) {
  const phase = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!active) return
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
  }, [ms, active, phase])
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
  const display = visible ? value : "•••• ••••"
  const progress = useRef(new Animated.Value(0)).current
  useEffect(() => {
    progress.setValue(0)
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: visible ? 630 : 170,
      easing: Easing.linear,
      useNativeDriver: true,
    })
    anim.start()
    return () => anim.stop()
  }, [visible, display, progress])
  const characters = Array.from(display)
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
        {characters.map((letter, i) => {
          const begin = visible ? (i / characters.length) * 0.48 : 0
          const phase = progress.interpolate({
            inputRange: [begin, begin + (visible ? 0.52 : 1)],
            outputRange: [0, 1],
            extrapolate: 'clamp',
          })
          return (
            <Animated.Text
              key={i}
              style={[
                style,
                {
                  opacity: phase.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1] }),
                  transform: [
                    {
                      translateY: phase.interpolate({
                        inputRange: [0, 0.7, 1],
                        outputRange: [visible ? 19 : -6, -1, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              {letter}
            </Animated.Text>
          )
        })}
      </Animated.View>
    </Animated.View>
  )
}
