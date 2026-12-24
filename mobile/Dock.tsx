import { useLayoutEffect, useRef, useState } from 'react'
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { House, Inbox, LayoutGrid, Users } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { feedback, tabTiming, useReduced } from './Motion'
import { fonts, ink } from './theme'

const tabs = [
  ['Home', House],
  ['Team', Users],
  ['Inbox', Inbox],
  ['More', LayoutGrid],
] as const
export type Destination = (typeof tabs)[number][0]
const limited = [tabs[0], tabs[3]]

export function Dock({
  active,
  former,
  select,
  accent,
  bottom,
  gutter,
  rail,
}: {
  active: Destination
  former: boolean
  select: (tab: Destination) => void
  accent: string
  bottom: number
  gutter: number
  // On a low, wide screen the tabs stand on the right edge.
  rail: boolean
}) {
  const items = former ? limited : tabs
  const selected = items.findIndex(([name]) => name === active)
  const reduced = useReduced()
  const { width, height: screen, fontScale } = useWindowDimensions()
  const inset = useSafeAreaInsets().right
  const side = Math.max(gutter, (width - 480) / 2)
  const row = useRef<React.ComponentRef<typeof View>>(null)
  const start = useRef(0)
  const [span, measure] = useState(0)
  const slot = span / items.length
  const marker = useRef(new Animated.Value(selected)).current
  const drag = useRef<number | null>(null)
  const move = (to: number) => {
    if (reduced) marker.setValue(to)
    else Animated.timing(marker, { ...tabTiming, toValue: to }).start()
  }
  useLayoutEffect(() => {
    drag.current = null
    move(selected)
  }, [selected, reduced, items.length])
  useLayoutEffect(() => {
    row.current?.measureInWindow((x, y) => {
      start.current = rail ? y : x
    })
  }, [width, screen, span, rail])

  const track = (at: number) => {
    const position = Math.max(0, Math.min(items.length - 1, (at - start.current) / slot - 0.5))
    const next = Math.round(position)
    if (next !== drag.current) feedback()
    drag.current = next
    marker.setValue(reduced ? next : position)
  }
  const release = (cancel: boolean) => {
    const index = drag.current
    drag.current = null
    if (cancel || index === null || index === selected) move(selected)
    else select(items[index][0])
  }
  // Keep the responder stable while a finger moves, with the latest layout and permissions.
  const handlers = useRef({ track, release, selected, slot, rail })
  handlers.current = { track, release, selected, slot, rail }
  const [gesture] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        handlers.current.slot > 0 &&
        g.numberActiveTouches === 1 &&
        (handlers.current.rail
          ? Math.abs(g.dy) > 5 && Math.abs(g.dy) > Math.abs(g.dx)
          : Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy)),
      onPanResponderGrant: (_, g) => {
        drag.current = handlers.current.selected
        handlers.current.track(handlers.current.rail ? g.moveY : g.moveX)
      },
      onPanResponderMove: (_, g) => {
        if (g.numberActiveTouches !== 1) handlers.current.release(true)
        else if (drag.current !== null) handlers.current.track(handlers.current.rail ? g.moveY : g.moveX)
      },
      onPanResponderRelease: () => handlers.current.release(false),
      onPanResponderTerminate: () => handlers.current.release(true),
    }),
  )
  const offset = Animated.multiply(marker, slot)
  const shift = (value: Animated.AnimatedMultiplication) => [rail ? { translateY: value } : { translateX: value }]
  const height = Math.max(52, 34 + Math.ceil(15 * Math.min(1.45, fontScale)))
  // Two aligned ink layers. The moving rounded clip changes contrast at its physical edge.
  const art = (dark: boolean) =>
    items.map(([label, Icon], i) => {
      const emphasis = marker.interpolate({
        inputRange: [i - 1, i, i + 1],
        outputRange: [1, 1.12, 1],
        extrapolate: 'clamp',
      })
      // The four tiles turn together as More comes into focus.
      const turn =
        label === 'More'
          ? marker.interpolate({
              inputRange: [i - 1, i],
              outputRange: ['-90deg', '0deg'],
              extrapolate: 'clamp',
            })
          : '0deg'
      const color = dark ? ink : '#FFFDF7'
      return (
        <View key={label} style={styles.item}>
          <Animated.View style={reduced ? null : { transform: [{ scale: emphasis }, { rotate: turn }] }}>
            <Icon color={color} size={20} strokeWidth={dark ? 2.25 : 1.8} />
          </Animated.View>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.45}
            adjustsFontSizeToFit
            style={{ fontSize: 12, fontFamily: fonts.bold, color }}
          >
            {label}
          </Text>
        </View>
      )
    })
  const line = [styles.line, rail && { flexDirection: 'column' as const }]
  const length = height * items.length
  return (
    <View
      style={[
        styles.shell,
        rail
          ? { right: inset + 10, width: 76, top: (screen - length - 12) / 2 }
          : { bottom, left: side, right: side },
      ]}
    >
      <View
        ref={row}
        collapsable={false}
        {...gesture.panHandlers}
        style={{ height: rail ? length : height, ...(Platform.OS === 'web' && { touchAction: 'none' as const }) }}
        onLayout={(e) => {
          const { layout } = e.nativeEvent
          measure(rail ? layout.height : layout.width)
          row.current?.measureInWindow((x, y) => {
            start.current = rail ? y : x
          })
        }}
      >
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          style={StyleSheet.absoluteFill}
        >
          <View style={line}>{art(false)}</View>
          {slot > 0 && (
            <Animated.View
              style={{
                position: 'absolute',
                width: rail ? '100%' : slot,
                height: rail ? slot : height,
                backgroundColor: accent,
                borderRadius: height / 2,
                overflow: 'hidden',
                transform: shift(offset),
              }}
            >
              <Animated.View
                style={{
                  width: rail ? '100%' : span,
                  height: rail ? span : height,
                  flexDirection: rail ? 'column' : 'row',
                  transform: shift(Animated.multiply(offset, -1)),
                }}
              >
                {art(true)}
              </Animated.View>
            </Animated.View>
          )}
        </View>
        <View style={line}>
          {items.map(([label], i) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: i === selected }}
              {...(Platform.OS === 'web' && { 'aria-current': i === selected ? 'page' : undefined })}
              onPress={() => {
                feedback()
                select(label)
              }}
              style={({ pressed }) => ({
                flex: 1,
                borderRadius: height / 2,
                backgroundColor: pressed ? '#ffffff29' : 'transparent',
              })}
            />
          ))}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  shell: {
    position: 'absolute',
    backgroundColor: ink,
    borderRadius: 42,
    padding: 6,
    boxShadow: '0 6px 16px rgba(30,27,20,.20)',
  },
  line: { flex: 1, flexDirection: 'row' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
})
