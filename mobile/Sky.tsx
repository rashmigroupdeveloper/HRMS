import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getHinge } from 'expo-hinge'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg'
import { type Tint } from './theme'
import { followHinge, isHalfOpen } from './Hinge'
import { useReduced } from './Motion'
import { WORLD, worldOf, type Actor, type Plane, type World } from './Scenery'

// The landscape is a pop-up book. `fold` is the only control:
//   0    closed, every plane lying flat
//   0.5  the book standing half open
//   1    fully open, the planes settled into a panorama
// The hinge of a foldable drives it while the phone is being opened or closed; a tap or a growing window moves it elsewhere.
const still = new Animated.Value(1)
const none = new Animated.Value(0)
const BLEED = 44

type View2D = { left: number; top: number; width: number; height: number; unit: number }
// The part of the world this screen looks at. Extra width shows more scenery, never a stretched one.
function windowOf(width: number, height: number): View2D {
  const wide = width + BLEED * 2
  const unit = Math.max(wide / (WORLD.width + 100), height / WORLD.height)
  // A very low screen keeps the horizon and gives up the foreground instead.
  const seen = height / unit
  return { left: (WORLD.width - wide / unit) / 2, top: seen < 340 ? Math.min(70, WORLD.height - seen) : WORLD.height - seen, width: wide, height, unit }
}
const boxOf = (v: View2D) => `${v.left} ${v.top} ${v.width / v.unit} ${v.height / v.unit}`

const wave = Array.from({ length: 17 }, (_, i) => i / 16)
// Three beats of the wings, then a glide for the rest of the loop.
const beats = Array.from({ length: 25 }, (_, i) => i / 24)
const swing = (size: number) => wave.map((v) => Math.sin(v * Math.PI * 2) * size)

// A loop that pauses where it is and carries on from there.
function useLoop(ms: number, active: boolean, rest: number) {
  const phase = useRef(new Animated.Value(rest)).current
  const last = useRef(rest)
  useEffect(() => {
    if (!active) return
    let on = true
    const turn = (duration: number) =>
      Animated.timing(phase, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true, isInteraction: false })
    turn(ms * (1 - last.current)).start(({ finished }) => {
      if (!finished || !on) return
      phase.setValue(0)
      Animated.loop(turn(ms)).start()
    })
    return () => {
      on = false
      phase.stopAnimation((v) => {
        last.current = v % 1
      })
    }
  }, [active, ms, phase])
  return phase
}

function Moving({ actor, view, active }: { actor: Actor; view: View2D; active: boolean }) {
  const { x, y, w, h, move, art } = actor
  const phase = useLoop(actor.ms, active, actor.rest ?? 0)
  const { unit } = view
  const place = {
    position: 'absolute' as const,
    left: (x - view.left) * unit,
    top: (y - view.top) * unit,
    width: w * unit,
    height: h * unit,
  }
  const along = (outputRange: number[] | string[], inputRange = wave) =>
    phase.interpolate({ inputRange, outputRange: outputRange as number[], extrapolate: 'clamp' })
  if (move.kind === 'pour')
    return (
      <View style={[place, { overflow: 'hidden' }]}>
        <Animated.View style={{ transform: [{ translateY: Animated.multiply(phase, h * unit) }] }}>
          <Svg width={w * unit} height={h * unit * 2} viewBox={`0 0 ${w} ${h * 2}`} style={{ marginTop: -h * unit }}>
            {art}
          </Svg>
        </Animated.View>
      </View>
    )
  const style = (() => {
    switch (move.kind) {
      case 'spin':
        return { transform: [{ rotate: along(['0deg', '360deg'], [0, 1]) }] }
      case 'glow':
        return { opacity: along(wave.map((v) => move.low + ((1 - move.low) * (1 + Math.sin(v * Math.PI * 2))) / 2)) }
      case 'flap':
        return { transform: [{ scaleY: along(beats.map((v) => (v < 0.5 ? 0.35 + 0.65 * Math.cos(v * Math.PI * 12) : 1)), beats) }] }
      case 'rise':
        return {
          opacity: along([0, 1, 0], [0, 0.2, 1]),
          transform: [
            { translateX: Animated.multiply(phase, move.dx * unit) },
            { translateY: Animated.multiply(phase, move.dy * unit) },
            { scale: along([0.45, move.grow], [0, 1]) },
          ],
        }
      case 'sweep':
        return {
          opacity: along(wave.map((v) => Math.abs(Math.cos(v * Math.PI * 2)))),
          transform: [{ scaleX: along(wave.map((v) => Math.cos(v * Math.PI * 2))) }],
        }
      case 'travel': {
        const { dx, dy = 0, sway = 0, within = 1 } = move
        const steps = wave.map((v) => v * within)
        return {
          opacity: move.fade ? along([0, 1, 1, 0], [0, 0.12 * within, 0.8 * within, within]) : 1,
          transform: [
            { translateX: along(wave.map((v) => (v * dx + Math.sin(v * Math.PI * 4) * sway) * unit), steps) },
            { translateY: along([0, dy * unit], [0, within]) },
          ],
        }
      }
      case 'bob':
        return {
          transform: [
            { translateX: along(swing((move.dx ?? 0) * unit)) },
            { translateY: along(wave.map((v) => Math.sin(v * Math.PI * 4) * (move.dy ?? 0) * unit * 0.5)) },
            { rotate: along(swing(move.turn ?? 0).map((v) => v + 'deg')) },
          ],
        }
    }
  })()
  return (
    <Animated.View style={[place, { transformOrigin: actor.origin ?? '50% 50%' }, style]}>
      {!!art && (
        <Svg width={w * unit} height={h * unit} viewBox={`0 0 ${w} ${h}`}>
          {art}
        </Svg>
      )}
      {actor.riders?.map((rider, i) => (
        <Moving key={i} actor={rider} view={{ ...view, left: 0, top: 0 }} active={active} />
      ))}
    </Animated.View>
  )
}

type Lift = {
  up: Animated.AnimatedMultiplication
  book: Animated.AnimatedInterpolation<number>
  scroll: Animated.Value
  drag: Animated.Value
}
const PlaneView = memo(function PlaneView({
  plane,
  depth,
  view,
  active,
  flat,
  up,
  book,
  scroll,
  drag,
}: Lift & { plane: Plane; depth: number; view: View2D; active: boolean; flat: boolean }) {
  // The horizon stands first and folds away last.
  const begin = depth * 0.42
  const away = 1 - depth
  const style = useMemo(() => {
    const parallax = scroll.interpolate({ inputRange: [0, 300], outputRange: [0, 62 * away], extrapolate: 'clamp' })
    if (flat) return { opacity: up }
    return {
      opacity: up.interpolate({ inputRange: [0, begin + 0.02, begin + 0.1, 1.01], outputRange: [0, 0, 1, 1], extrapolate: 'clamp' }),
      transform: [
        { perspective: 1100 },
        { translateX: Animated.multiply(drag, 0.35 + depth * 1.5) },
        { translateY: Animated.multiply(parallax, Animated.subtract(1, book)) },
        { scale: Animated.subtract(1, Animated.multiply(book, 0.12 + away * 0.085)) },
        {
          rotateX: up.interpolate({
            inputRange: [begin, begin + 0.58],
            outputRange: ['87deg', '0deg'],
            extrapolate: 'clamp',
          }),
        },
      ],
    }
  }, [up, book, scroll, drag, begin, away, depth, flat, view.height])
  return (
    <Animated.View
      style={[
        { position: 'absolute', left: -BLEED, bottom: 0, width: view.width, height: view.height, overflow: 'hidden', transformOrigin: '50% 100%' },
        style,
      ]}
    >
      <Svg width={view.width} height={view.height} viewBox={boxOf(view)}>
        {plane.art}
      </Svg>
      {plane.actors?.map((actor, i) => (
        <Moving key={i} actor={actor} view={view} active={active} />
      ))}
    </Animated.View>
  )
})

// Perspective shortens the page on wide, shallow windows. Keep the point
// where the landscape meets the paper fixed at 60% of the sheet depth.
const pageDepth = (width: number, height: number) => Math.min(width * 0.305, height * 0.45)
const leaf = 'M600 40C500 14 330 18 176 34L44 246C250 222 470 232 600 276Z'
// The open book lies on the table. Each half turns on the spine.
function Pages({ width, height, up, book, world, tint }: { width: number; height: number; world: World; tint: Tint } & Pick<Lift, 'up' | 'book'>) {
  const wide = width * 1.22,
    tall = wide * (300 / 1200)
  const [shore, deep] = world.ground
  const [left, right] = useMemo(() => {
    if (!world.banks) return [440, 760]
    const view = windowOf(width, height)
    const banks = world.banks(view.top + height / view.unit)
    // The near shore is the penultimate plane. Project its edges into the page viewBox.
    const scale = 1 - 0.12 - 0.085 / (world.planes.length - 1)
    return banks.map((x) => 600 + ((x - WORLD.width / 2) * view.unit * scale * 1200) / wide)
  }, [world, width, height, wide])
  return (
    <Animated.View
      style={{ position: 'absolute', left: (width - wide) / 2, top: height - tall * 0.6, width: wide, height: tall, transformOrigin: '50% 60%', transform: [{ scaleY: pageDepth(width, height) / tall }], opacity: book.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }) }}
    >
      {[1, -1].map((side) => (
        <Animated.View
          key={side}
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [
                { perspective: 1400 },
                {
                  rotateY: up.interpolate({
                    inputRange: [0, 0.7],
                    outputRange: [side * 84 + 'deg', '0deg'],
                    extrapolate: 'clamp',
                  }),
                },
              ],
            },
          ]}
        >
          <Svg width={wide} height={tall} viewBox="0 0 1200 300">
            <Defs>
              <LinearGradient id="leafPaper" x1="0%" x2="100%" y1="0%" y2="0%">
                <Stop offset={0} stopColor="#F6D9A4" />
                <Stop offset={0.3} stopColor="#FFF9E8" />
                <Stop offset={0.78} stopColor="#FFF1D0" />
                <Stop offset={1} stopColor="#C2905A" />
              </LinearGradient>
            </Defs>
            <G transform={side < 0 ? 'translate(1200 0) scale(-1 1)' : undefined}>
              <Path d="M604 34L160 26L20 262Q18 278 34 278L604 296Z" fill="#4A2415" />
              <Path d="M604 40L166 34L30 258L604 288Z" fill="#8A4A2E" />
              {[14, 10.5, 7, 3.5].map((v, i) => (
                <Path key={v} d={leaf} transform={`translate(${-v * 0.5} ${v})`} fill={i % 2 ? '#FFEBC4' : '#DDB077'} />
              ))}
              <Path d={leaf} fill="url(#leafPaper)" />
              <Path d="M584 52C490 32 340 34 192 48L74 228C250 208 460 218 584 256Z" fill="none" stroke="#C39455" strokeOpacity={0.55} strokeWidth={1.6} />
            </G>
          </Svg>
        </Animated.View>
      ))}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: up.interpolate({ inputRange: [0.55, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
        <Svg width={wide} height={tall} viewBox="0 0 1200 300">
          <Defs>
            <LinearGradient id={'spill' + tint} x1="0%" x2="0%" y1="0%" y2="100%">
              <Stop offset={0.3} stopColor={tint === 'Marigold' ? deep : shore} />
              <Stop offset={1} stopColor={deep} />
            </LinearGradient>
          </Defs>
          <Ellipse cx={600} cy={184} rx={492} ry={54} fill="#4A2A12" opacity={0.2} />
          <Ellipse cx={600} cy={180} rx={440} ry={34} fill="#3A1F0C" opacity={0.2} />
          {world.water ? (
            <>
              <Path d={`M${left} 176C${left} 195 455 202 487 220Q600 268 713 220C745 202 ${right} 195 ${right} 176Z`} fill={`url(#spill${tint})`} stroke="#FFFDF0" strokeWidth={3} />
              <Path d="M512 192h80M628 203h54M547 217h98M590 232h42M450 188h40" stroke="#FFF" strokeOpacity={0.8} strokeWidth={2.4} strokeLinecap="round" />
            </>
          ) : (
            <Path d="M190 100C230 180 330 196 420 206C520 216 560 224 620 222C740 218 800 206 890 198C960 190 990 160 1010 100Z" fill={`url(#spill${tint})`} stroke="#FFFDF0" strokeOpacity={0.8} strokeWidth={2} />
          )}
        </Svg>
      </Animated.View>
    </Animated.View>
  )
}

function Backdrop({ tint, view }: { tint: Tint; view: View2D }) {
  return (
    <Svg style={{ position: 'absolute', left: -BLEED, bottom: 0 }} width={view.width} height={view.height} viewBox={boxOf(view)}>
      {worldOf(tint).back}
    </Svg>
  )
}

type Props = {
  tint: Tint
  active: boolean
  scroll: Animated.Value
  // The finger's horizontal travel. Nearer planes follow it further.
  drag?: Animated.Value
  fold?: Animated.Value
}
export const Sky = memo(function Sky({ tint, active, scroll, drag = none, fold = still }: Props) {
  const reduced = useReduced()
  const [size, measure] = useState<{ width: number; height: number }>()
  const [shown, show] = useState(tint)
  const stand = useRef(new Animated.Value(1)).current
  // Changing the landscape turns a page: the old scene folds flat, then the new one stands up.
  useLayoutEffect(() => {
    if (reduced) {
      stand.setValue(1)
      show(tint)
      return
    }
    const motion =
      tint === shown
        ? Animated.spring(stand, { toValue: 1, stiffness: 92, damping: 17, mass: 1, useNativeDriver: true, isInteraction: false })
        : Animated.timing(stand, { toValue: 0, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true, isInteraction: false })
    motion.start(({ finished }) => {
      if (finished && tint !== shown) show(tint)
    })
    return () => motion.stop()
  }, [tint, shown, reduced, stand])
  const lift = useMemo(() => {
    const rise = fold.interpolate({ inputRange: [0, 0.46], outputRange: [0, 1], extrapolate: 'clamp' })
    return {
      up: Animated.multiply(stand, rise),
      book: fold.interpolate({ inputRange: [0, 0.52, 0.64, 0.88, 1], outputRange: [1, 1, 0.84, 0.16, 0], extrapolate: 'clamp' }),
    }
  }, [fold, stand])
  const view = useMemo(() => size && windowOf(size.width, size.height), [size])
  const world = worldOf(shown)
  const { book, up } = lift
  // How far the standing book shrinks and rises so its pages stay clear of the cards below.
  const pose = useMemo(() => {
    const { width = 0, height = 0 } = size ?? {}
    const wide = width >= 600
    // The spine stays at the window centre throughout the gesture. Leave the
    // greeting clear by sizing the spread, without translating the hinge.
    const scale = wide ? Math.min(0.56, 660 / width) : 0.66
    return { shrink: 1 - scale, lift: (wide ? 78 : 72) + pageDepth(width, height) * 0.4 * scale }
  }, [size])
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout
        if (width && height && (size?.width !== width || size.height !== height)) measure({ width, height })
      }}
    >
      {size && view && (
        <>
          <Backdrop tint={shown} view={view} />
          {tint !== shown && (
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: Animated.subtract(1, stand) }]}>
              <Backdrop tint={tint} view={view} />
            </Animated.View>
          )}
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              {
                transformOrigin: '50% 100%',
                transform: [
                  { translateY: Animated.multiply(book, -pose.lift) },
                  { scale: Animated.subtract(1, Animated.multiply(book, pose.shrink)) },
                  // Pulling the page down leans into the scene.
                  { scale: scroll.interpolate({ inputRange: [-180, 0], outputRange: [1.3, 1], extrapolate: 'clamp' }) },
                ],
              },
            ]}
          >
            {fold !== still && <Pages width={size.width} height={size.height} up={up} book={book} world={world} tint={shown} />}
            {world.planes.map((plane, i) => (
              <PlaneView
                key={shown + i}
                plane={plane}
                depth={i / (world.planes.length - 1)}
                view={view}
                active={active && !reduced && tint === shown}
                flat={reduced}
                up={up}
                book={book}
                scroll={scroll}
                drag={drag}
              />
            ))}
          </Animated.View>
        </>
      )}
    </View>
  )
})

// Remember the opening for the session. Coming back to the app must not replay it.
let opened = false
export function useFold(wide: boolean) {
  const reduced = useReduced()
  const [fold] = useState(() => new Animated.Value(!opened && wide && !reduced ? 0 : 1))
  const [held, hold] = useState(false)
  const before = useRef(opened ? wide : false)
  useEffect(() => {
    const unfolded = wide && !before.current
    const closed = !wide && before.current && !!getHinge()
    before.current = wide
    opened = true
    hold(false)
    if (reduced) return fold.setValue(1)
    const settle = Animated.timing(fold, { toValue: 1, duration: 620, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false })
    const leave = followHinge(fold, () => settle.start())
    // The person's hands are moving it.
    if (isHalfOpen()) return leave
    if (!unfolded) {
      // Closed: the scene that folded down inside stands up again on the outer screen.
      if (closed) {
        fold.setValue(0.6)
        settle.start()
      } else fold.setValue(1)
      return () => {
        leave()
        settle.stop()
      }
    }
    // The screen has just grown: stand the book up, then let it settle into the panorama.
    fold.setValue(0)
    const motion = Animated.sequence([
      Animated.timing(fold, { toValue: 0.5, duration: 1050, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false }),
      Animated.delay(420),
      Animated.timing(fold, { toValue: 1, duration: 1050, easing: Easing.inOut(Easing.cubic), useNativeDriver: true, isInteraction: false }),
    ])
    motion.start()
    return () => {
      leave()
      motion.stop()
    }
  }, [wide, reduced, fold])
  const toggle = () => {
    const next = !held
    hold(next)
    if (reduced) return fold.setValue(next ? 0.5 : 1)
    Animated.spring(fold, { toValue: next ? 0.5 : 1, stiffness: 62, damping: 16, mass: 1, overshootClamping: true, useNativeDriver: true, isInteraction: false }).start()
  }
  return { fold, held, toggle }
}
