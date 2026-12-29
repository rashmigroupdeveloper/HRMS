import { useLayoutEffect, useRef, useState } from 'react'
import {
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, X } from 'lucide-react-native'
import { Sky } from './Sky'
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg'
import { SoftScene } from './Scenery'
import { Rise, feedback, useReduced, useScrub, Tap } from './Motion'
import { ink, paper, tints, type Tint } from './theme'
import { useSheet } from './layout'
import { ui } from './Workspace'

export const palette = Object.keys(tints) as Tint[]
const scenes: Record<Tint, string> = {
  Marigold: 'Sunrise lake',
  Apricot: 'Canyon rail',
  Rose: 'Blossom hill',
  Iris: 'Moonrise',
  Sky: 'Alpine flight',
  Lagoon: 'Sailing cove',
  Jade: 'Hidden falls',
  Lime: 'Windmill fields',
  Rashmi: 'Steelworks sunrise',
}

export function Appearance({ tint, apply, close }: { tint: Tint; apply: (t: Tint) => void; close: () => void }) {
  const reduced = useReduced()
  const preview = useRef(tint)
  const { height } = useWindowDimensions()
  const { side, width, tallest } = useSheet(540)
  const { top, bottom } = useSafeAreaInsets()
  const offset = useRef(new Animated.Value(height)).current
  const rise = () =>
    Animated.spring(offset, { toValue: 0, damping: 32, stiffness: 270, mass: 1, useNativeDriver: true }).start()
  useLayoutEffect(() => {
    if (reduced) offset.setValue(0)
    else rise()
  }, [offset, reduced])
  const dismiss = (name?: Tint) => {
    Animated.timing(offset, { toValue: height, duration: reduced ? 0 : 215, useNativeDriver: true }).start(
      ({ finished }) => {
        if (finished) name ? apply(name) : close()
      },
    )
  }
  const [drag] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 5 && g.dy > Math.abs(g.dx),
      onPanResponderGrant: () => offset.stopAnimation(),
      onPanResponderMove: (_, g) => offset.setValue(Math.max(g.dy, 0)),
      onPanResponderRelease: (_, g) => (g.dy > 95 || g.vy > 1 ? dismiss() : rise()),
      onPanResponderTerminate: rise,
    }),
  )
  return (
    <Modal visible transparent statusBarTranslucent onRequestClose={() => dismiss()}>
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', ...side }}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: ink,
              opacity: offset.interpolate({ inputRange: [0, height], outputRange: [0.42, 0] }),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            style={StyleSheet.absoluteFill}
            onPress={() => dismiss()}
          />
        </Animated.View>
        <Animated.View
          style={{
            width: '100%',
            maxWidth: 540,
            maxHeight: Math.min(height - top - 10, tallest),
            backgroundColor: paper,
            borderTopLeftRadius: 34,
            borderTopRightRadius: 34,
            overflow: 'hidden',
            transform: [{ translateY: offset }],
          }}
        >
          <View {...drag.panHandlers} style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
            <View
              style={{
                width: 38,
                height: 4,
                borderRadius: 4,
                backgroundColor: '#29292140',
                alignSelf: 'center',
                marginTop: 10,
              }}
            />
            <View style={[ui.row, { marginTop: 8 }]}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={ui.title}>Appearance</Text>
                <Text style={ui.label}>Swipe the scenes or slide across the colours.</Text>
              </View>
              <Tap label="Close appearance" onPress={() => dismiss()}>
                <View style={ui.round}>
                  <X size={19} color={ink} />
                </View>
              </Tap>
            </View>
          </View>
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: Math.max(16, bottom) }}
          >
            <Gallery
              preview={preview}
              key={width}
              width={width}
              height={height}
              tint={tint}
              choose={dismiss}
            />
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  )
}

const reel = [palette[palette.length - 1], ...palette, palette[0]]
function Gallery({
  preview,
  width,
  height,
  tint,
  choose,
}: {
  preview: React.RefObject<Tint>
  width: number
  height: number
  tint: Tint
  choose: (t: Tint) => void
}) {
  const reduced = useReduced(),
    start = useRef(palette.indexOf(preview.current) + 1).current
  const [page, set] = useState(start),
    current = useRef(start)
  const size = Math.round(width * 0.74),
    inset = (width - size) / 2
  const frame = Math.min(420, Math.max(286, height * 0.44))
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const offset = useRef(new Animated.Value(size * start)).current,
    sky = useRef(new Animated.Value(0)).current
  const name = reel[page]
  const position = (i: number, animated = false) => ref.current?.scrollTo({ x: size * i, animated })
  // The scene that was picked, until the reel gets there: a long scroll may pause on the web while scenes are drawn.
  const aim = useRef<number | undefined>(undefined)
  const go = (i: number) => {
    aim.current = i
    position(i, !reduced)
  }
  const strip = useScrub(palette.length, palette.indexOf(name), (i) => go(i + 1))
  const scrollEnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useLayoutEffect(() => {
    position(start)
    return () => clearTimeout(scrollEnd.current)
  }, [])
  const settle = (x: number) => {
    const n = Math.max(0, Math.min(reel.length - 1, Math.round(x / size)))
    if (current.current !== n) {
      if (!reduced) feedback()
      preview.current = reel[n]
      current.current = n
      set(n)
    }
  }
  function wrap(x: number) {
    settle(x)
    const n = Math.round(x / size)
    if (n !== 0 && n !== reel.length - 1) return
    const target = n === 0 ? palette.length : 1
    current.current = target
    set(target)
    position(target)
  }
  function track(event: { nativeEvent: { contentOffset: { x: number } } }) {
    const x = event.nativeEvent.contentOffset.x
    settle(x)
    // React Native Web omits interval snapping and momentum-end events.
    if (Platform.OS === 'web') {
      clearTimeout(scrollEnd.current)
      scrollEnd.current = setTimeout(() => {
        const to = aim.current ?? current.current
        if (Math.abs(x - to * size) > 0.5) return position(to, !reduced)
        aim.current = undefined
        wrap(x)
      }, 110)
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <View style={{ height: frame }}>
        <Animated.ScrollView
          ref={ref}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={size}
          decelerationRate="fast"
          disableIntervalMomentum
          bounces={false}
          scrollEventThrottle={16}
          contentOffset={{ x: size * start, y: 0 }}
          contentContainerStyle={{ paddingHorizontal: inset }}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], {
            useNativeDriver: true,
            listener: track,
          })}
          onScrollBeginDrag={() => (aim.current = undefined)}
          onMomentumScrollEnd={(e) => wrap(e.nativeEvent.contentOffset.x)}
        >
          {reel.map((n, i) => {
            const [accent, , light, mid, deep, shadow] = tints[n]
            const inputRange = [(i - 1) * size, i * size, (i + 1) * size]
            const effect = (side: number, center: number) =>
              offset.interpolate({ inputRange, outputRange: [side, center, side], extrapolate: 'clamp' })
            const active = page === i
            return (
              <Animated.View
                key={i}
                style={{
                  width: size,
                  height: frame,
                  paddingHorizontal: 5,
                  opacity: reduced ? 1 : effect(0.66, 1),
                  transform: reduced
                    ? []
                    : [
                        { perspective: 950 },
                        { scale: effect(0.89, 1) },
                        {
                          rotateY: offset.interpolate({
                            inputRange,
                            outputRange: ['-12deg', '0deg', '12deg'],
                            extrapolate: 'clamp',
                          }),
                        },
                      ],
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Preview ' + n}
                  accessibilityState={{ selected: active }}
                  onPress={() => go(i)}
                  style={{ height: frame, overflow: 'hidden', borderRadius: 32, backgroundColor: tints[n][1] }}
                >
                  {Math.abs(page - i) <= 2 && (
                    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                      <Sky tint={n} active={active} scroll={sky} />
                      <Animated.View style={[StyleSheet.absoluteFill, { opacity: reduced ? 0 : effect(0.95, 0) }]}>
                        <SoftScene tint={n} />
                      </Animated.View>
                    </View>
                  )}
                  <Animated.View
                    style={{
                      padding: 21,
                      gap: 3,
                      opacity: effect(0, 1),
                      transform: reduced
                        ? []
                        : [
                            {
                              translateX: offset.interpolate({
                                inputRange,
                                outputRange: [36, 0, -36],
                                extrapolate: 'clamp',
                              }),
                            },
                          ],
                    }}
                  >
                    <Text style={[ui.label, { color: shadow, letterSpacing: 1.5 }]}>
                      {String(palette.indexOf(n) + 1).padStart(2, '0')} / {String(palette.length).padStart(2, '0')}
                    </Text>
                    <Text style={[ui.big, { color: shadow }]}>{n}</Text>
                    <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
                      <View style={{ height: 7, width: 7, borderRadius: 4, backgroundColor: deep }} />
                      <Text style={[ui.label, { color: deep }]}>{n === tint ? 'On Home' : 'Preview'}</Text>
                    </View>
                  </Animated.View>
                  <View
                    style={{
                      position: 'absolute',
                      bottom: 15,
                      left: 16,
                      right: 16,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <View style={{ flexDirection: 'row', padding: 5, borderRadius: 18, backgroundColor: paper }}>
                      {[accent, light, mid, deep, shadow].map((color, j) => (
                        <View
                          key={j}
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: 10,
                            marginLeft: j ? -3 : 0,
                            backgroundColor: color,
                          }}
                        />
                      ))}
                    </View>
                    {n === tint && (
                      <View
                        style={[
                          ui.inline,
                          { backgroundColor: paper, paddingHorizontal: 12, height: 30, borderRadius: 16 },
                        ]}
                      >
                        <Check size={14} color={ink} />
                        <Text style={ui.label}>Current</Text>
                      </View>
                    )}
                  </View>
                </Pressable>
              </Animated.View>
            )
          })}
        </Animated.ScrollView>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="galleryVeil" x1="0%" x2="100%" y1="0%" y2="0%">
                {[0, 0.115, 0.885, 1].map((v, i) => (
                  <Stop key={i} offset={v} stopColor={paper} stopOpacity={i === 0 || i === 3 ? 0.84 : 0} />
                ))}
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#galleryVeil)" />
          </Svg>
        </View>
      </View>
      <View style={{ marginHorizontal: 15, gap: 10 }}>
        <View style={[ui.row, { paddingHorizontal: 6 }]}>
          <Text style={ui.body}>{scenes[name]}</Text>
          <Text style={ui.label}>
            {palette.indexOf(name) + 1} of {palette.length}
          </Text>
        </View>
        <View
          {...strip.bind}
          style={{
            flexDirection: 'row',
            height: 57,
            borderRadius: 26,
            backgroundColor: '#EDEBE3',
            alignItems: 'center',
            ...(Platform.OS === 'web' && { touchAction: 'pan-y' as const }),
          }}
        >
          {strip.width > 0 && (
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                height: 49,
                left: 2,
                width: strip.width / palette.length - 4,
                borderRadius: 21,
                backgroundColor: ink,
                transform: [{ translateX: Animated.multiply(strip.position, strip.width / palette.length) }],
              }}
            />
          )}
          {palette.map((n, i) => {
            const [a, , c, d, k] = tints[n]
            const scale = strip.position.interpolate({
              inputRange: [i - 1, i, i + 1],
              outputRange: [0.87, 1.07, 0.87],
              extrapolate: 'clamp',
            })
            return (
              <Tap
                key={n}
                label={n}
                style={{ flex: 1 }}
                selected={n === name}
                onPress={() => go(i + 1)}
              >
                <View style={{ height: 55, alignItems: 'center', justifyContent: 'center' }}>
                  <Animated.View
                    style={{
                      width: 26,
                      height: 32,
                      overflow: 'hidden',
                      borderRadius: 13,
                      backgroundColor: a,
                      transform: reduced ? [] : [{ scale }],
                    }}
                  >
                    {[a, c, d, k].map((color) => (
                      <View key={color} style={{ flex: 1, backgroundColor: color }} />
                    ))}
                    {n === name && (
                      <View
                        style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Check size={17} strokeWidth={3} color={paper} />
                      </View>
                    )}
                  </Animated.View>
                </View>
              </Tap>
            )
          })}
        </View>
      </View>
      <View style={{ paddingHorizontal: 19 }}>
        <Tap label={'Apply ' + name} onPress={() => choose(name)}>
          <View style={[ui.button, { height: 52, backgroundColor: ink }]}>
            <Rise key={name}>
              <Text style={[ui.body, { color: tints[name][0] }]}>
                {name === tint ? 'Keep ' + name : 'Apply ' + name}
              </Text>
            </Rise>
          </View>
        </Tap>
      </View>
    </View>
  )
}
