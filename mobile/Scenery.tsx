import { type ReactNode } from 'react'
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  FeGaussianBlur,
  Filter,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg'
import { tints, type Tint } from './theme'

// Every landscape is one wide world, 1200 x 420 units, cut into paper planes from the horizon to the
// foreground. A phone looks through the middle of it. A wider screen shows more of the same world, so
// nothing is stretched. Greeting text sits top left: keep the middle-left of a scene below y = 250.
export const WORLD = { width: 1200, height: 420 }
const cream = '#FFFAE9'
const EDGE = 70

export type Actor = {
  x: number
  y: number
  w: number
  h: number
  ms: number
  // Where the loop rests when motion is reduced or the screen is idle.
  rest?: number
  move:
    | { kind: 'bob'; dx?: number; dy?: number; turn?: number }
    // `within` is the share of the loop the journey takes; the rest is a pause out of sight.
    | { kind: 'travel'; dx: number; dy?: number; fade?: boolean; sway?: number; within?: number }
    // Wings: a few beats, then a glide.
    | { kind: 'flap' }
    // Smoke and mist: grows, drifts and thins out.
    | { kind: 'rise'; dx: number; dy: number; grow: number }
    // A light turning on its post, seen from the side.
    | { kind: 'sweep' }
    | { kind: 'spin' }
    | { kind: 'pour' }
    | { kind: 'glow'; low: number }
  // The point it turns around, as a transform origin. The centre when left out.
  origin?: string
  // Moving parts carried along, placed from this actor's own top left corner.
  riders?: Actor[]
  art?: ReactNode
}
export type Plane = { art: ReactNode; actors?: Actor[] }
export type World = { back: ReactNode; planes: Plane[]; ground: [string, string]; water?: boolean; banks?: (y: number) => [number, number] }

type P = [number, number]
type Tones = (typeof tints)[Tint]

function dice(seed: number) {
  let v = seed
  return () => {
    v = (v * 16807) % 2147483647
    return v / 2147483647
  }
}
const r1 = (v: number) => Math.round(v * 10) / 10
const range = (n: number) => Array.from({ length: n }, (_, i) => i)
export function blend(a: string, b: string, t: number) {
  const part = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16)
  return (
    '#' +
    [0, 1, 2]
      .map((i) =>
        Math.round(part(a, i) + (part(b, i) - part(a, i)) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

// Torn, rocky outline between anchors.
function jag(anchors: P[], rough: number, seed: number, step = 13): P[] {
  const roll = dice(seed)
  return anchors.flatMap(([x, y], i) => {
    const next = anchors[i + 1]
    if (!next) return [[x, y] as P]
    const count = Math.max(1, Math.round((next[0] - x) / step))
    return range(count).map((j): P => {
      const t = j / count
      return [x + (next[0] - x) * t, y + (next[1] - y) * t + (j ? (roll() - 0.5) * rough : 0)]
    })
  })
}
// Rounded hills through the same kind of anchors.
function hills(anchors: P[], step = 14): P[] {
  return anchors.flatMap(([x, y], i) => {
    const next = anchors[i + 1]
    if (!next) return [[x, y] as P]
    const count = Math.max(1, Math.round((next[0] - x) / step))
    return range(count).map((j): P => {
      const t = j / count
      return [x + (next[0] - x) * t, y + ((next[1] - y) * (1 - Math.cos(Math.PI * t))) / 2]
    })
  })
}
const trace = (p: P[]) => 'M' + p.map(([x, y]) => r1(x) + ' ' + r1(y)).join('L')
const solid = (p: P[]) => trace(p) + `L${WORLD.width + EDGE} 440L${-EDGE} 440Z`
function heightAt(p: P[], x: number) {
  const i = p.findIndex((v) => v[0] >= x)
  if (i <= 0) return p[Math.max(0, i)][1]
  const [a, b] = [p[i - 1], p[i]]
  return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1)
}

// One sheet of card: a soft shadow on the sheet behind, a lit top edge and haze toward its foot.
function Sheet({ id, p, from, to, edge = 0.5, shade = true }: { shade?: boolean;  id: string; p: P[]; from: string; to: string; edge?: number }) {
  const top = Math.min(...p.map((v) => v[1]))
  const outline = trace(p)
  return (
    <>
      <Defs>
        <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={top} y2={385}>
          <Stop offset={0} stopColor={from} />
          <Stop offset={1} stopColor={to} />
        </LinearGradient>
      </Defs>
      {shade && [24, 14, 6].map((width) => (
        <Path
          key={width}
          d={outline}
          fill="none"
          stroke="#2A160A"
          strokeOpacity={0.04}
          strokeWidth={width}
          strokeLinejoin="round"
        />
      ))}
      <Path d={solid(p)} fill={`url(#${id})`} />
      <Path d={outline} fill="none" stroke={cream} strokeOpacity={edge} strokeWidth={1.3} strokeLinejoin="round" />
    </>
  )
}

// The faces of each summit that look at the sun, and its snow.
function Summits({
  anchors,
  p,
  sun,
  lit,
  snow,
  seed,
}: {
  anchors: P[]
  p: P[]
  sun: number
  lit: string
  snow?: string
  seed: number
}) {
  const roll = dice(seed)
  const peaks = anchors.flatMap((peak, i) => {
    const before = anchors[i - 1],
      after = anchors[i + 1]
    return before && after && peak[1] < before[1] && peak[1] < after[1] ? [{ peak, before, after }] : []
  })
  const between = (a: number, b: number) => p.filter(([x]) => x > Math.min(a, b) && x < Math.max(a, b))
  return (
    <>
      {peaks.map(({ peak, before, after }, i) => {
        const foot = peak[0] < sun ? after : before
        const dx = foot[0] - peak[0],
          drop = foot[1] - peak[1] + 34
        const crest = between(peak[0], foot[0])
        if (dx < 0) crest.reverse()
        const spine = [0.94, 0.72, 0.52, 0.34, 0.16].map(
          (t, j): P => [peak[0] + dx * ((j % 2 ? 0.02 : 0.2) + roll() * 0.08) * (0.4 + t), peak[1] + drop * t],
        )
        const face = trace([peak, ...crest, [foot[0], foot[1] + 6], ...spine]) + 'Z'
        const reach = 0.36
        const left = peak[0] + (before[0] - peak[0]) * reach,
          right = peak[0] + (after[0] - peak[0]) * reach
        const cap = [...between(left, peak[0]), peak, ...between(peak[0], right)]
        const [first, last] = [cap[0], cap[cap.length - 1]]
        const drip = range(7).map(
          (j): P => [
            last[0] + ((first[0] - last[0]) * (j + 0.5)) / 7,
            Math.max(first[1], last[1]) - (j % 2 ? 9 : -5) * (0.5 + roll()) - Math.abs(3 - j) * 1.4,
          ],
        )
        return (
          <G key={i}>
            <Path d={face} fill={lit} opacity={0.5} />
            {snow && <Path d={trace([...cap, ...drip]) + 'Z'} fill={snow} opacity={0.94} />}
          </G>
        )
      })}
    </>
  )
}

const fir: P[] = [[0, -50], [4, -35], [2, -36], [7, -24], [4, -25], [10, -13], [5, -15], [13, -4], [1.6, -7], [1.6, 2]]
const mirrored = [...fir].reverse().map(([x, y]): P => [-x, y])
type Stand = { from: number; to: number; count: number; size: [number, number]; seed: number }
// One path per wood keeps hundreds of trees cheap. The second path lights the side facing the sun.
function Firs({ p, stands, fill, lit, sun }: { p: P[]; stands: Stand[]; fill: string; lit: string; sun: number }) {
  let body = '',
    glow = ''
  for (const { from, to, count, size, seed } of stands) {
    const roll = dice(seed)
    for (const i of range(count)) {
      const x = from + ((to - from) * (i + roll())) / count
      const tall = (size[0] + (size[1] - size[0]) * roll() ** 1.6) / 50
      const wide = tall * (0.78 + roll() * 0.3)
      const y = heightAt(p, x) + 3
      const place = (list: P[]) => trace(list.map(([a, b]): P => [x + a * wide, y + b * tall])) + 'Z'
      body += place([...fir, ...mirrored])
      glow += place([...(x < sun ? fir : mirrored), [0, 0]])
    }
  }
  return (
    <>
      <Path d={body} fill={fill} />
      <Path d={glow} fill={lit} opacity={0.34} />
    </>
  )
}
// Foliage from the shaded underside up to the lit crown, one path per tone.
function Canopy({ x, y, wide, tall, seed, colors }: { x: number; y: number; wide: number; tall: number; seed: number; colors: string[] }) {
  const roll = dice(seed)
  return (
    <>
      {colors.map((fill, k) => {
        const t = k / (colors.length - 1)
        const d = range(9 + k * 4)
          .map(() => {
            const angle = roll() * Math.PI * 2, far = Math.sqrt(roll()), down = Math.sin(angle)
            const cx = x - wide * 0.1 * t + Math.cos(angle) * far * wide * (0.82 - 0.16 * t)
            const cy = y - tall * 0.36 * t + down * far * tall * (down > 0 ? 0.44 : 0.74)
            const size = tall * (0.42 - 0.3 * t) * (0.75 + roll() * 0.5)
            return `M${r1(cx - size)} ${r1(cy)}a${r1(size)} ${r1(size)} 0 1 0 ${r1(size * 2)} 0a${r1(size)} ${r1(size)} 0 1 0 ${r1(-size * 2)} 0Z`
          })
          .join('')
        return <Path key={k} d={d} fill={fill} />
      })}
    </>
  )
}

function Air({ id, tones, sun, night }: { id: string; tones: Tones; sun: P; night?: boolean }) {
  const [, pale, light, mid] = tones
  return (
    <>
      <Defs>
        <LinearGradient id={id + 'air'} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={0} y2={345}>
          <Stop offset={0} stopColor={night ? blend(pale, light, 0.35) : '#FFFCF5'} />
          <Stop offset={0.3} stopColor={night ? blend(pale, light, 0.62) : pale} />
          <Stop offset={0.62} stopColor={light} />
          <Stop offset={1} stopColor={blend(light, mid, 0.62)} />
        </LinearGradient>
        <RadialGradient id={id + 'halo'} gradientUnits="userSpaceOnUse" cx={sun[0]} cy={sun[1]} r={330} fx={sun[0]} fy={sun[1]}>
          <Stop offset={0} stopColor="#FFFDF0" stopOpacity={night ? 0.55 : 0.95} />
          <Stop offset={0.38} stopColor="#FFFBE6" stopOpacity={night ? 0.16 : 0.42} />
          <Stop offset={1} stopColor="#FFFBE6" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x={-400} y={-300} width={2000} height={760} fill={`url(#${id}air)`} />
      <Rect x={-400} y={-300} width={2000} height={760} fill={`url(#${id}halo)`} />
      {!night &&
        range(9).map((i) => {
          const a = (i / 9) * Math.PI * 0.9 + 0.2
          const at = (angle: number) => r1(sun[0] + Math.cos(angle) * 1500) + ' ' + r1(sun[1] + Math.sin(angle) * 1500)
          return (
            <Path key={i} d={`M${sun[0]} ${sun[1]}L${at(a)}L${at(a + 0.07 + (i % 3) * 0.03)}Z`} fill={cream} opacity={0.1} />
          )
        })}
    </>
  )
}
function Sun({ at, size = 45 }: { at: P; size?: number }) {
  return (
    <>
      {[2.3, 1.75, 1.32].map((v) => (
        <Circle key={v} cx={at[0]} cy={at[1]} r={size * v} fill="#FFF" fillOpacity={0.13} stroke="#FFF" strokeOpacity={0.5} strokeWidth={0.8} />
      ))}
      <Circle cx={at[0]} cy={at[1]} r={size} fill="#FFFDEB" />
    </>
  )
}
const cloud = 'M4 30Q12 21 27 23Q36 4 56 9Q66 -3 82 6Q98 3 103 17Q120 14 128 30Z'
function clouds(list: [number, number, number][], ms = 26000): Actor[] {
  return list.map(([x, y, size], i) => ({
    x,
    y,
    w: 132 * size,
    h: 32 * size,
    ms: ms + i * 5200,
    rest: 0.1 + i * 0.2,
    move: { kind: 'bob', dx: i % 2 ? 34 : -34 },
    art: <Path d={cloud} transform={`scale(${size})`} fill="#FFF" opacity={0.66} />,
  }))
}
const wings = 'M-20 -6Q-9 -9 0 0Q9 -11 21 -9Q8 -6 0 5Q-7 -3 -20 -6'
// Birds cross the sky together, each beating its own wings.
function flock(at: P, birds: [number, number, number][], fill: string, dx: number, ms: number, rest = 0.3): Actor {
  return {
    x: at[0] - dx * rest, y: at[1], w: 1, h: 1, ms, rest,
    move: { kind: 'travel', dx, dy: -16, fade: true, sway: 7 },
    riders: birds.map(([x, y, size], i) => ({
      x, y, w: 44 * size, h: 26 * size, ms: 2500 + i * 430, rest: 0.7, move: { kind: 'flap' },
      art: <Path transform={`scale(${size}) translate(22 14)`} fill={fill} d={wings} />,
    })),
  }
}
function Ripples({ x, y, wide, deep, count, seed, fill = cream }: { x: number; y: number; wide: number; deep: number; count: number; seed: number; fill?: string }) {
  const roll = dice(seed)
  return (
    <Path
      fill={fill}
      opacity={0.72}
      d={range(count)
        .map((i) => {
          const t = i / count,
            length = 8 + roll() * wide * (0.16 + t * 0.3),
            left = x + (roll() - 0.5) * wide * (0.7 + t) - length / 2
          return `M${r1(left)} ${r1(y + t * deep)}h${r1(length)}v${r1(1 + t * 1.5)}h${r1(-length)}Z`
        })
        .join('')}
    />
  )
}
// Sunlight on moving water: two sets of glints that take turns.
function glints(x: number, y: number, wide: number, deep: number, seed: number): Actor[] {
  return [0, 1].map((i) => ({
    x: x - wide * 1.1, y, w: wide * 2.2, h: deep + 4, ms: 2900 + i * 900, rest: i ? 0.75 : 0.25,
    move: { kind: 'glow', low: 0.08 },
    art: <Ripples x={wide * 1.1} y={0} wide={wide} deep={deep} count={20} seed={seed + i * 7} fill="#FFFFFF" />,
  }))
}
function balloon(x: number, y: number, size: number, [, , light, mid, deep, ink]: Tones, ms: number): Actor {
  return {
    x,
    y,
    w: 64 * size,
    h: 92 * size,
    ms,
    rest: 0.2,
    origin: '50% 0%',
    move: { kind: 'bob', dx: 15 * size, dy: -17 * size, turn: 4 },
    art: (
      <G transform={`scale(${size})`}>
        <Path d="M27 72L22 57H42L37 72Z" fill="none" stroke={deep} strokeWidth={1.2} />
        <Path d="M32 3C9 3 -4 23 9 42L24 62H40L55 42C68 23 55 3 32 3" fill={mid} />
        <Path d="M32 3C18 4 6 21 16 42L27 62H37L48 42C58 21 46 4 32 3" fill={cream} />
        <Path d="M32 3C24 4 20 23 25 42L30 62H34L39 42C44 23 40 4 32 3" fill={light} />
        <Path d="M32 3C55 3 68 23 55 42L40 62H26C47 39 51 18 32 3" fill={deep} opacity={0.2} />
        <Path d="M24 61H40L38 65H26ZM26 72H38L36 81H28Z" fill={ink} />
      </G>
    ),
  }
}

function marigold(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [762, 176]
  const far: P[] = [[-70, 254], [80, 222], [170, 252], [330, 262], [470, 268], [590, 250], [668, 226], [740, 248], [846, 182], [920, 232], [1004, 176], [1100, 236], [1270, 200]]
  const near: P[] = [[-70, 252], [46, 238], [170, 268], [320, 280], [470, 286], [620, 278], [742, 272], [858, 246], [950, 268], [1074, 214], [1170, 254], [1270, 222]]
  const a = jag(far, 9, 7),
    b = jag(near, 10, 23)
  const shore = hills([[-70, 262], [90, 282], [280, 312], [440, 344], [560, 440], [650, 440], [760, 348], [900, 304], [1060, 270], [1270, 240]])
  const front = hills([[-70, 322], [130, 336], [330, 362], [500, 440], [720, 440], [850, 384], [1010, 342], [1270, 292]])
  return {
    ground: [blend(light, pale, 0.45), light],
    water: true,
    // Continue the visible shoreline onto the paper at the actual crop, including shallow landscapes.
    banks: (y) => {
      const edge = (from: number, to: number) => {
        for (let i = 0; i < 12; i++) {
          const x = (from + to) / 2
          if (heightAt(shore, x) < y) from = x
          else to = x
        }
        return to
      }
      return [edge(-EDGE, 600), edge(1200 + EDGE, 600)]
    },
    back: <><Air id="Ma" tones={t} sun={sun} /><Sun at={sun} /></>,
    planes: [
      {
        art: (
          <>
            <Sheet id="Ma1" shade={false} p={a} from={blend(light, mid, 0.42)} to={blend(light, pale, 0.4)} />
            <Summits anchors={far} p={a} sun={sun[0]} lit={cream} seed={5} />
          </>
        ),
        actors: [...clouds([[640, 118, 0.7], [1010, 92, 1], [330, 76, 0.8]]), flock([590, 196], [[0, 8, 0.6], [30, 22, 0.42], [48, 2, 0.36]], deep, 330, 34000), flock([940, 126], [[0, 0, 0.8], [36, 16, 0.52]], deep, -300, 41000)],
      },
      {
        art: (
          <>
            <Sheet id="Ma2" p={b} from={blend(mid, deep, 0.12)} to={blend(light, mid, 0.5)} />
            <Summits anchors={near} p={b} sun={sun[0]} lit={light} seed={9} />
            <Firs p={b} sun={sun[0]} fill={blend(mid, deep, 0.55)} lit={light} stands={[{ from: 160, to: 640, count: 58, size: [9, 24], seed: 4 }, { from: 780, to: 1040, count: 34, size: [9, 22], seed: 8 }]} />
          </>
        ),
        actors: [balloon(676, 142, 0.94, t, 12000), balloon(1066, 132, 0.6, t, 15000), balloon(930, 136, 0.42, t, 10500)],
      },
      {
        art: (
          <>
            <Sheet id="Ma3" p={[[-EDGE, 294], [1270, 294]]} from={blend(light, pale, 0.72)} to={light} edge={0.8} />
            <Ripples x={sun[0]} y={297} wide={86} deep={92} count={16} seed={12} />
            <Ripples x={330} y={302} wide={330} deep={80} count={20} seed={31} />
          </>
        ),
        actors: [
          ...glints(sun[0], 297, 86, 88, 12),
          {
            x: 604, y: 268, w: 44, h: 54, ms: 21000, rest: 0.15, origin: '50% 90%', move: { kind: 'bob', dx: 52, dy: 2, turn: 3 },
            art: (
              <G>
                <Path d="M21 2V40H19V2Z M2 40H42L35 48H9Z" fill={ink} />
                <Path d="M18 5V37H2Q14 25 18 5Z" fill={cream} />
                <Path d="M23 12L39 37H23Z" fill={light} />
                <Path d="M8 51H37" stroke={cream} strokeWidth={1.4} />
              </G>
            ),
          },
        ],
      },
      {
        art: (
          <>
            <Firs p={shore} sun={sun[0]} fill={deep} lit={mid} stands={[{ from: -60, to: 430, count: 54, size: [18, 54], seed: 14 }, { from: 792, to: 1260, count: 52, size: [18, 62], seed: 6 }]} />
            <Sheet id="Ma4" p={shore} from={deep} to={blend(deep, ink, 0.6)} edge={0.32} />
          </>
        ),
      },
      {
        art: (
          <>
            <Firs p={front} sun={sun[0]} fill={ink} lit={deep} stands={[{ from: -60, to: 180, count: 15, size: [42, 86], seed: 3 }, { from: 200, to: 420, count: 13, size: [22, 50], seed: 21 }, { from: 822, to: 960, count: 9, size: [24, 58], seed: 18 }, { from: 985, to: 1260, count: 15, size: [60, 156], seed: 29 }]} />
            <Sheet id="Ma5" p={front} from={ink} to={ink} edge={0.24} />
          </>
        ),
      },
    ],
  }
}

function apricot(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [694, 158]
  // The middle of the world, which is all a phone sees, holds the tall butte, the arch and the train.
  const a = jag([[-70, 246], [60, 240], [74, 196], [214, 192], [232, 250], [420, 268], [540, 262], [566, 236], [580, 222], [636, 220], [650, 250], [742, 254], [764, 214], [774, 140], [784, 128], [838, 130], [848, 146], [858, 212], [884, 246], [960, 244], [976, 176], [990, 164], [1100, 162], [1114, 226], [1270, 226]], 4, 6, 9)
  const b = jag([[-70, 240], [30, 242], [48, 278], [250, 286], [440, 290], [560, 288], [720, 286], [790, 276], [806, 236], [818, 228], [888, 230], [904, 272], [990, 270], [1010, 210], [1022, 200], [1120, 202], [1136, 190], [1270, 186]], 5, 17, 9)
  const front = jag([[-70, 300], [100, 322], [260, 352], [440, 372], [600, 398], [760, 372], [900, 348], [1060, 316], [1270, 286]], 9, 26, 16)
  // Layers of rock, cut to the outline of the cliff.
  const strata = (id: string, p: P[], tones: [string, string]) => (
    <>
      <Defs><ClipPath id={id}><Path d={solid(p)} /></ClipPath></Defs>
      <G clipPath={`url(#${id})`}>
        {[[146, 5], [158, 11], [180, 4], [193, 13], [217, 5], [230, 9], [249, 4]].map(([y, h], i) => (
          <Path key={y} fill={tones[i % 2]} opacity={i % 2 ? 0.3 : 0.42} d={trace(jag([[-EDGE, y], [1270, y]], 3, 40 + i, 34)) + trace(jag([[-EDGE, y + h], [1270, y + h]], 4, 60 + i, 34).reverse()).replace('M', 'L') + 'Z'} />
        ))}
      </G>
    </>
  )
  const deck = 300
  return {
    ground: [blend(light, pale, 0.3), mid],
    back: <><Air id="Ap" tones={t} sun={sun} /><Sun at={sun} /></>,
    planes: [
      {
        art: (
          <>
            <Sheet id="Ap1" shade={false} p={a} from={blend(light, mid, 0.45)} to={blend(light, pale, 0.42)} />
            {strata('ApA', a, [cream, mid])}
          </>
        ),
        actors: [...clouds([[600, 104, 0.74], [930, 84, 1], [260, 92, 0.8]]), flock([650, 112], [[0, 0, 0.72], [34, 15, 0.48]], deep, 260, 36000), flock([1012, 104], [[0, 0, 0.85]], deep, -260, 43000)],
      },
      {
        art: (
          <>
            <Path d="M582 292Q590 250 604 232Q620 212 648 214Q676 216 684 238Q694 262 698 292H672Q674 258 658 246Q640 236 628 252Q618 266 618 292Z" fill={blend(mid, deep, 0.3)} />
            <Path d="M586 280Q592 250 606 232Q620 213 648 215Q674 217 682 236" fill="none" stroke={cream} strokeOpacity={0.6} strokeWidth={1.4} />
            <Path d="M597 262Q606 244 618 238M601 276Q604 262 612 254M670 226Q684 244 688 270" fill="none" stroke={light} strokeOpacity={0.6} strokeWidth={2.4} strokeLinecap="round" />
            <Sheet id="Ap2" p={b} from={blend(mid, deep, 0.16)} to={blend(light, mid, 0.6)} />
            {strata('ApB', b, [light, deep])}
          </>
        ),
      },
      {
        art: (
          <>
            <Path fill={ink} opacity={0.12} transform="translate(-7 9)" d={`M-70 ${deck}H1270V${deck + 12}H-70Z`} />
            <Path
              fill={deep}
              d={range(24).map((i) => `M${i * 58 - 80} ${deck + 8}h58v140h-8v-92c0 -34 -42 -34 -42 0v92h-8Z`).join('')}
            />
            <Path fill={mid} opacity={0.6} d={range(24).map((i) => `M${i * 58 - 78} ${deck + 13}h3v126h-3Z`).join('')} />
            <Path fill={ink} d={`M-70 ${deck}H1270V${deck + 9}H-70Z`} />
            <Path d={`M-70 ${deck}H1270`} stroke={cream} strokeOpacity={0.5} strokeWidth={1.3} />
            <Path stroke={ink} strokeWidth={1.4} fill="none" d={`M-70 ${deck - 8}H1270` + range(96).map((i) => `M${i * 14 - 68} ${deck}v-8`).join('')} />
          </>
        ),
        actors: [
          {
            x: -250, y: deck - 48, w: 250, h: 50, ms: 30000, rest: 0.53, move: { kind: 'travel', dx: 1560 },
            riders: range(5).map((i) => ({
              x: 194, y: -6, w: 22, h: 22, ms: 2600, rest: i / 5, move: { kind: 'rise', dx: -46, dy: -20, grow: 1.5 },
              art: <Path fill={cream} opacity={0.9} d="M4 14A5 5 0 0 1 6 6A6 6 0 0 1 17 7A5 5 0 0 1 17 17H7Q4 17 4 14Z" />,
            })),
            art: (
              <>
                {range(4).map((i) => (
                  <G key={i} transform={`translate(${i * 42} 24)`}>
                    <Rect width={39} height={19} rx={4} fill={ink} />
                    <Rect y={13} width={39} height={2.4} fill={mid} />
                    {range(4).map((j) => <Rect key={j} x={4 + j * 8.4} y={4} width={5.6} height={6.4} rx={1} fill="#FFE9B8" />)}
                    <Circle cx={8} cy={20} r={3.6} fill={ink} /><Circle cx={31} cy={20} r={3.6} fill={ink} />
                  </G>
                ))}
                <Path fill={ink} d="M170 43V20H187V29H203V18H210V28H217Q224 30 225 43Z" />
                <Rect x={174} y={24} width={8} height={8} fill="#FFE9B8" />
                {[177, 191, 204, 217].map((x) => <Circle key={x} cx={x} cy={44} r={4.2} fill={ink} />)}
              </>
            ),
          },
        ],
      },
      {
        art: (
          <>
            <Sheet id="Ap4" p={front} from={blend(deep, ink, 0.5)} to={ink} edge={0.3} />
            {([[70, 0.86], [176, 0.6], [392, 0.72], [838, 0.86], [1010, 1.1], [1108, 1.9]] as const).map(([x, s]) => (
              <Path key={x} transform={`translate(${x} ${heightAt(front, x) + 4}) scale(${s})`} fill={ink} stroke={light} strokeOpacity={0.35} strokeWidth={0.8} d="M-4 0V-20Q-15 -20 -15 -31V-38H-9V-31Q-9 -26 -4 -26V-52Q0 -58 4 -52V-17Q10 -17 10 -23V-31H16V-23Q16 -11 4 -11V0Z" />
            ))}
          </>
        ),
      },
    ],
  }
}

function pagoda(x: number, y: number, s: number, [, pale, light, , deep, ink]: Tones) {
  return (
    <G transform={`translate(${x} ${y}) scale(${s})`}>
      <Path d="M-1.5 -118H1.5V-96H-1.5ZM-4 -108H4V-106H-4Z" fill={ink} />
      {range(4).map((i) => {
        const w = 15 + i * 5,
          top = -96 + i * 24
        return (
          <G key={i}>
            <Rect x={-w * 0.62} y={top + 9} width={w * 1.24} height={15} fill={deep} />
            {[-0.42, -0.11, 0.2].map((v) => <Rect key={v} x={w * v} y={top + 12} width={w * 0.22} height={8} fill={pale} />)}
            <Path d={`M0 ${top - 5}Q${-w * 0.5} ${top + 6} ${-w - 7} ${top + 5}L${-w} ${top + 11}H${w}L${w + 7} ${top + 5}Q${w * 0.5} ${top + 6} 0 ${top - 5}`} fill={ink} stroke={light} strokeOpacity={0.5} strokeWidth={0.8} />
          </G>
        )
      })}
      <Rect x={-26} y={0} width={52} height={5} fill={ink} />
    </G>
  )
}
function rose(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [646, 146]
  const cone: P[] = [[-70, 270], [340, 268], [500, 262], [610, 238], [690, 198], [744, 144], [760, 138], [780, 138], [798, 146], [858, 202], [950, 246], [1270, 262]]
  const a = hills(cone, 9)
  const b = hills([[-70, 252], [90, 246], [280, 268], [470, 280], [640, 272], [790, 282], [960, 254], [1110, 216], [1270, 234]])
  const c = hills([[-70, 284], [150, 270], [340, 300], [520, 304], [680, 300], [830, 312], [1000, 286], [1270, 254]])
  const front = hills([[-70, 306], [140, 332], [360, 370], [580, 402], [760, 388], [930, 350], [1270, 296]])
  const bloom = [deep, mid, light, blend(light, pale, 0.6), pale]
  const tree = (x: number, y: number, s: number, seed: number) => (
    <G key={x}>
      <Path transform={`translate(${x} ${y}) scale(${s})`} d="M-4 2Q0 -22 -3 -36L-22 -56L-19 -58L-1 -43L3 -66H6L5 -42L24 -60L26 -57L7 -36Q5 -20 6 2Z" fill={ink} />
      <Canopy x={x} y={y - 66 * s} wide={46 * s} tall={32 * s} seed={seed} colors={bloom} />
    </G>
  )
  return {
    ground: [blend(light, pale, 0.55), mid],
    back: <><Air id="Ro" tones={t} sun={sun} /><Sun at={sun} /></>,
    planes: [
      {
        art: (
          <>
            <Sheet id="Ro1" shade={false} p={a} from={blend(light, mid, 0.55)} to={blend(light, pale, 0.5)} />
            <Path transform="translate(-82 2)" d="M786 184L826 142L842 136H862L880 144L926 188L910 184L902 198L888 180L874 194L862 176L848 200L834 180L818 192L808 178Z" fill={cream} />
          </>
        ),
        actors: [...clouds([[600, 112, 0.7], [940, 108, 1.05], [250, 88, 0.8]]), flock([570, 196], [[0, 8, 0.55], [28, 20, 0.4]], deep, 280, 34000), flock([1010, 124], [[0, 0, 0.8], [36, 16, 0.52]], deep, -300, 41000)],
      },
      {
        art: (
          <>
            <Sheet id="Ro2" p={b} from={mid} to={blend(light, mid, 0.5)} />
            {range(26).map((i) => {
              const x = (i * 97) % 1240 - 20
              return <Canopy key={i} x={x} y={heightAt(b, x) - 1} wide={14} tall={10} seed={40 + i} colors={[mid, light, pale]} />
            })}
          </>
        ),
      },
      {
        art: (
          <>
            {pagoda(646, 304, 0.92, t)}
            {pagoda(1098, 282, 1.12, t)}
            <Sheet id="Ro3" p={c} from={deep} to={blend(mid, deep, 0.4)} edge={0.4} />
            {[356, 430, 552, 596, 706, 764, 838, 900, 1022, 1180, 236, 120, 20].map((x, i) => (
              <Canopy key={x} x={x} y={heightAt(c, x) - 7} wide={25} tall={i % 3 ? 17 : 22} seed={90 + i} colors={bloom} />
            ))}
          </>
        ),
        // Three gusts at their own pace, so the petals never move as one sheet.
        actors: range(3).map((k) => ({
          x: 440, y: 96 + k * 12, w: 700, h: 190, ms: 11000 + k * 3700, rest: 0.2 + k * 0.24,
          move: { kind: 'travel', dx: -130 - k * 45, dy: 96 + k * 14, fade: true, sway: 12 + k * 6 },
          art: (
            <>
              {range(13).map((i) => (
                <Path key={i} fill={[cream, mid, pale][(i + k) % 3]} d="M0 0Q9 -9 10 -2Q6 4 0 0" transform={`translate(${10 + ((i * 131 + k * 57) % 680)} ${10 + ((i * 67 + k * 31) % 168)}) rotate(${i * 57 + k * 40}) scale(${0.6 + ((i + k) % 4) * 0.22})`} />
              ))}
            </>
          ),
        })),
      },
      {
        art: (
          <>
            <Sheet id="Ro4" p={front} from={blend(deep, ink, 0.62)} to={ink} edge={0.3} />
            {tree(60, heightAt(front, 60) + 6, 0.5, 7)}
            {tree(214, heightAt(front, 214) + 5, 0.6, 19)}
            {tree(850, heightAt(front, 850) + 5, 0.68, 33)}
            {tree(1000, heightAt(front, 1000) + 5, 1.15, 11)}
            {tree(1164, heightAt(front, 1164) + 6, 1.9, 23)}
            <Canopy x={376} y={heightAt(front, 376) - 4} wide={44} tall={20} seed={61} colors={bloom} />
          </>
        ),
      },
    ],
  }
}

function iris(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const moon: P = [768, 150]
  const far: P[] = [[-70, 240], [70, 206], [180, 246], [340, 264], [500, 268], [620, 246], [708, 214], [790, 244], [880, 190], [960, 230], [1062, 172], [1160, 226], [1270, 196]]
  const a = jag(far, 9, 31)
  const b = hills([[-70, 262], [90, 268], [300, 284], [500, 288], [660, 272], [780, 286], [950, 262], [1120, 226], [1270, 244]])
  const c = hills([[-70, 286], [160, 296], [380, 312], [560, 314], [694, 288], [840, 312], [1010, 296], [1270, 262]])
  const front = hills([[-70, 312], [150, 338], [380, 374], [600, 408], [800, 384], [980, 344], [1270, 298]])
  const roll = dice(77)
  const star = 'M0 -6L1 -1L5 0L1 1L0 6L-1 1L-5 0L-1 -1Z'
  const stars = (count: number, low: number, seed: number, ms: number): Actor => {
    const pick = dice(seed)
    return {
      x: 0, y: 0, w: 1200, h: 250, ms, rest: 0.25, move: { kind: 'glow', low },
      art: <>{range(count).map((i) => <Path key={i} fill="#FFF" d={star} transform={`translate(${r1(pick() * 1190)} ${r1(8 + pick() * 200)}) scale(${r1(0.3 + pick() * 0.75)})`} />)}</>,
    }
  }
  return {
    ground: [blend(light, mid, 0.35), deep],
    back: (
      <>
        <Air id="Ir" tones={t} sun={moon} night />
        <Path d="M744 108A46 46 0 1 0 812 168A50 50 0 0 1 744 108" fill={cream} />
        {range(26).map((i) => <Circle key={i} cx={r1(roll() * 1200)} cy={r1(roll() * 220)} r={r1(0.7 + roll())} fill="#FFF" opacity={0.7} />)}
      </>
    ),
    planes: [
      {
        art: (
          <>
            <Sheet id="Ir1" shade={false} p={a} from={blend(mid, light, 0.18)} to={blend(light, pale, 0.18)} edge={0.36} />
            <Summits anchors={far} p={a} sun={moon[0]} lit={pale} snow={blend(pale, light, 0.18)} seed={3} />
          </>
        ),
        actors: [
          stars(34, 0.25, 5, 5200),
          stars(26, 0.4, 19, 7400),
          {
            x: 860, y: 20, w: 90, h: 46, ms: 9500, rest: 0.5, move: { kind: 'travel', dx: -330, dy: 149, fade: true, within: 0.11 },
            art: <Path fill="#FFF" d="M2 44L88 2L6 45Z" />,
          },
        ],
      },
      {
        art: (
          <>
            <Firs p={b} sun={moon[0]} fill={blend(mid, deep, 0.6)} lit={light} stands={[{ from: -60, to: 620, count: 84, size: [9, 26], seed: 8 }, { from: 760, to: 1260, count: 62, size: [9, 28], seed: 15 }]} />
            <Sheet id="Ir2" p={b} from={blend(mid, deep, 0.5)} to={mid} edge={0.3} />
          </>
        ),
      },
      {
        art: (
          <>
            <G transform="translate(694 291)">
              <Path d="M-34 4V-24H34V4Z" fill={ink} /><Path d="M-31 -24A31 31 0 0 1 31 -24Z" fill={ink} />
              <Path d="M-4 -24Q-8 -48 6 -54L14 -51Q6 -44 8 -24Z" fill={light} />
              <Path d="M2 -44L34 -66L40 -57L8 -37Z" fill={ink} stroke={pale} strokeOpacity={0.6} />
              <Path d="M-31 -24A31 31 0 0 1 31 -24" fill="none" stroke={pale} strokeOpacity={0.6} strokeWidth={1.2} />
              {[-26, -11, 4, 19].map((x) => <Rect key={x} x={x} y={-16} width={8} height={11} rx={2} fill="#FFE7A6" />)}
              <Path d="M34 4V-12H62V4Z" fill={ink} /><Rect x={42} y={-7} width={7} height={7} fill="#FFE7A6" />
            </G>
            <Firs p={c} sun={moon[0]} fill={deep} lit={mid} stands={[{ from: -60, to: 600, count: 58, size: [18, 48], seed: 5 }, { from: 812, to: 1260, count: 48, size: [18, 56], seed: 25 }]} />
            <Sheet id="Ir3" p={c} from={deep} to={blend(deep, ink, 0.4)} edge={0.3} />
          </>
        ),
      },
      {
        art: (
          <>
            <Firs p={front} sun={moon[0]} fill={ink} lit={deep} stands={[{ from: -60, to: 210, count: 16, size: [42, 84], seed: 13 }, { from: 240, to: 440, count: 11, size: [22, 48], seed: 2 }, { from: 830, to: 960, count: 8, size: [28, 62], seed: 41 }, { from: 985, to: 1260, count: 15, size: [66, 160], seed: 9 }]} />
            <Sheet id="Ir4" p={front} from={ink} to={ink} edge={0.22} />
          </>
        ),
      },
    ],
  }
}

function alpine(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [706, 150]
  const far: P[] = [[-70, 226], [40, 170], [150, 232], [300, 258], [450, 266], [580, 244], [650, 222], [712, 238], [834, 118], [900, 176], [950, 150], [1040, 224], [1130, 144], [1270, 214]]
  const near: P[] = [[-70, 262], [110, 246], [230, 274], [400, 286], [560, 284], [690, 262], [760, 276], [860, 234], [970, 268], [1090, 212], [1200, 256], [1270, 240]]
  const a = jag(far, 11, 12),
    b = jag(near, 10, 44)
  const mist = hills([[-70, 296], [70, 282], [190, 300], [320, 290], [450, 304], [590, 290], [720, 304], [850, 288], [980, 302], [1110, 284], [1270, 298]], 9)
  const front = jag([[-70, 304], [130, 330], [340, 362], [560, 398], [760, 384], [930, 346], [1080, 310], [1270, 284]], 7, 8, 18)
  return {
    ground: ['#FDFEFF', light],
    back: <><Air id="Al" tones={t} sun={sun} /><Sun at={sun} size={40} /></>,
    planes: [
      {
        art: (
          <>
            <Sheet id="Al1" shade={false} p={a} from={mid} to={blend(light, pale, 0.4)} edge={0.8} />
            <Summits anchors={far} p={a} sun={sun[0]} lit="#FFFFFF" snow="#FFFFFF" seed={14} />
          </>
        ),
        actors: [
          ...clouds([[930, 74, 1], [290, 84, 0.8]]),
          {
            x: 420, y: 164, w: 190, h: 52, ms: 24000, rest: 0.28, move: { kind: 'travel', dx: 560, dy: -118, fade: true },
            art: (
              <G transform="translate(112 34) rotate(-12)">
                <Path fill="#FFF" d="M0 1L-108 0L0 -3Z" />
                <Path fill={ink} d="M0 0L-6 -11L-2 -11L7 -4H20L12 -22H18L34 -4Q56 -4 54 0Q53 4 34 4L18 21H12L20 4H6L-2 10H-6Z" />
              </G>
            ),
          },
        ],
      },
      {
        art: (
          <>
            <Sheet id="Al2" p={b} from={deep} to={blend(light, mid, 0.4)} edge={0.6} />
            <Summits anchors={near} p={b} sun={sun[0]} lit={light} snow="#F6FBFF" seed={8} />
          </>
        ),
      },
      {
        art: <Sheet id="Al3" p={mist} from="#FFFFFF" to={light} edge={0.9} />,
        actors: clouds([[430, 270, 1.05], [780, 262, 1.3], [120, 262, 1.2], [1040, 258, 1.2]], 30000),
      },
      {
        art: (
          <>
            <Firs p={front} sun={sun[0]} fill={ink} lit={mid} stands={[{ from: -60, to: 220, count: 19, size: [38, 84], seed: 13 }, { from: 230, to: 470, count: 18, size: [18, 48], seed: 2 }, { from: 780, to: 950, count: 13, size: [22, 60], seed: 41 }, { from: 970, to: 1260, count: 19, size: [50, 150], seed: 9 }]} />
            <Sheet id="Al4" p={front} from={blend(deep, ink, 0.6)} to={ink} edge={0.45} />
          </>
        ),
      },
    ],
  }
}

function lagoon(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [700, 172]
  const far: P[] = [[-70, 246], [60, 214], [190, 258], [330, 284], [460, 288], [590, 278], [676, 270], [770, 284], [900, 280], [980, 238], [1070, 262], [1160, 216], [1270, 244]]
  const a = jag(far, 7, 19)
  // A headland that ends in the sea, so the palms on the right stand against water and sky.
  const cliff = jag([[-70, 440], [640, 440], [700, 322], [736, 292], [770, 262], [812, 246], [880, 243], [932, 254], [968, 282], [1004, 312], [1040, 440], [1270, 440]], 6, 22, 12)
  const front = hills([[-70, 300], [90, 318], [260, 352], [430, 392], [560, 440], [780, 440], [900, 400], [1060, 356], [1270, 316]])
  const palm = (x: number, s: number, flip = 1): Actor => ({
    x: x - 58 * s, y: heightAt(front, x) + 8 - 128 * s, w: 116 * s, h: 130 * s, ms: 7000 + x * 2, rest: (x % 10) / 10,
    origin: '50% 98%', move: { kind: 'bob', turn: 1.7 },
    art: (
      <G transform={`translate(${58 * s} ${126 * s}) scale(${s * flip} ${s})`}>
        <Path d="M-5 2Q8 -44 2 -92L7 -93Q15 -44 5 2Z" fill={ink} />
        <Path fill={ink} d="M4 -92Q-24 -118 -50 -92Q-24 -104 0 -90Q-38 -92 -44 -60Q-26 -84 2 -88Q-16 -70 -12 -50Q-2 -74 6 -88Q16 -74 32 -58Q30 -82 8 -92Q36 -96 54 -70Q50 -104 8 -96Q24 -112 44 -108Q22 -124 4 -98Z" />
        <Path fill={mid} opacity={0.5} d="M4 -94Q-22 -112 -46 -94Q-22 -106 4 -92ZM8 -94Q36 -96 50 -76Q44 -98 8 -96Z" />
      </G>
    ),
  })
  return {
    ground: [light, mid],
    water: true,
    back: <><Air id="La" tones={t} sun={sun} /><Sun at={sun} size={42} /></>,
    planes: [
      {
        art: (
          <>
            <Sheet id="La1" shade={false} p={a} from={blend(light, mid, 0.6)} to={blend(light, pale, 0.5)} />
            <Summits anchors={far} p={a} sun={sun[0]} lit={cream} seed={6} />
          </>
        ),
        actors: [...clouds([[560, 116, 0.72], [960, 82, 1.05], [250, 84, 0.8]]), flock([600, 190], [[0, 8, 0.6], [30, 24, 0.42], [54, 4, 0.34]], deep, 260, 27000), flock([1010, 122], [[0, 0, 0.85], [38, 18, 0.55]], deep, -340, 36000)],
      },
      {
        art: (
          <>
            <Sheet id="La2" p={[[-EDGE, 290], [1270, 290]]} from={blend(light, pale, 0.5)} to={mid} edge={0.85} />
            <Ripples x={sun[0]} y={293} wide={76} deep={96} count={16} seed={9} />
            <Ripples x={300} y={298} wide={360} deep={90} count={26} seed={35} />
          </>
        ),
        actors: [
          ...glints(sun[0] - 20, 293, 80, 92, 9),
          {
            x: 540, y: 232, w: 82, h: 92, ms: 26000, rest: 0.2, origin: '50% 92%', move: { kind: 'bob', dx: 60, dy: 3, turn: 3.4 },
            art: (
              <>
                <Path d="M42 3V74H39V3Z M6 73H77L65 86H18Z" fill={ink} />
                <Path d="M37 8V70H5Q29 46 37 8Z" fill={cream} /><Path d="M37 8V70H26Q36 44 37 8Z" fill={light} opacity={0.5} />
                <Path d="M45 20L73 70H45Z" fill="#FFF" /><Path d="M42 3L56 8L42 13Z" fill="#F08040" />
                <Path d="M10 77H74" stroke={cream} strokeOpacity={0.7} strokeWidth={1.4} /><Path d="M8 90H76" stroke={cream} strokeWidth={1.6} />
              </>
            ),
          },
          {
            x: 226, y: 262, w: 40, h: 40, ms: 32000, rest: 0.4, origin: '50% 90%', move: { kind: 'bob', dx: -44, dy: 2, turn: 3 },
            art: <><Path d="M3 31H37L31 37H9Z" fill={deep} /><Path d="M19 3V29H4Q15 19 19 3Z" fill={cream} /><Path d="M22 9L35 29H22Z" fill={cream} /></>,
          },
        ],
      },
      {
        art: (
          <>
            <G transform="translate(826 249)">
              <Path d="M-16 0L-10 -92H10L16 0Z" fill={cream} />
              <Path d="M-13.8 -34L-12.2 -58H12.2L13.8 -34ZM-10.6 -82L-10 -92H10L10.6 -82ZM-16 0L-15.2 -13H15.2L16 0Z" fill="#E9603E" />
              <Path d="M3 0L2 -92H10L16 0Z" fill={ink} opacity={0.14} />
              <Path d="M-15 -92H15V-96H-15ZM-9 -96V-112H9V-96ZM-12 -112L0 -124L12 -112Z" fill={ink} />
              <Rect x={-5.5} y={-109} width={11} height={11} fill="#FFDB62" />
              <Path d="M18 0V-22H50V0Z" fill={cream} /><Path d="M14 -22L34 -38L54 -22Z" fill="#E9603E" /><Rect x={28} y={-14} width={9} height={14} fill={deep} />
            </G>
            <Sheet id="La3" p={cliff} from={deep} to={blend(deep, ink, 0.55)} edge={0.5} />
            <Path fill={ink} opacity={0.3} d="M812 262L838 254L828 300L800 330ZM868 256L892 262L884 312L858 344L862 296ZM930 268L950 282L954 330L932 352L928 304ZM762 286L784 276L776 318L754 344Z" />
            <Path fill={light} opacity={0.2} d="M790 262L812 262L800 330L782 350L784 300ZM842 256L866 256L860 296L838 322ZM906 262L928 268L926 304L904 336ZM736 304L758 288L752 344L728 370Z" />
            <Path d={trace(cliff.filter(([x]) => x > 720 && x < 996).map(([x, y]): P => [x, y + 7]))} fill="none" stroke={mid} strokeWidth={8} opacity={0.75} />
            <Firs p={cliff} sun={sun[0]} fill={ink} lit={mid} stands={[{ from: 884, to: 976, count: 11, size: [14, 34], seed: 17 }]} />
          </>
        ),
        actors: [
          {
            x: 826, y: 100, w: 330, h: 92, ms: 11000, rest: 0.46, origin: '0% 50%', move: { kind: 'sweep' },
            art: (
              <>
                <Defs><LinearGradient id="LaBeam" x1="0%" x2="100%" y1="0%" y2="0%"><Stop offset={0} stopColor="#FFF6C4" stopOpacity={0.62} /><Stop offset={1} stopColor="#FFF6C4" stopOpacity={0} /></LinearGradient></Defs>
                {[44, 33, 21].map((v) => <Path key={v} d={`M0 43L330 ${46 - v}V${46 + v}L0 49Z`} fill="url(#LaBeam)" opacity={0.6} />)}
              </>
            ),
          },
        ],
      },
      {
        art: (
          <>
            <Sheet id="La4" p={front} from={ink} to={ink} edge={0.3} />
            {range(18).map((i) => {
              const x = i < 9 ? i * 46 - 20 : 900 + (i - 9) * 40
              return <Path key={i} transform={`translate(${x} ${heightAt(front, x) + 3}) scale(${0.7 + (i % 3) * 0.3})`} d="M0 0Q-4 -14 -15 -19Q-3 -17 0 -7Q0 -20 6 -28Q3 -14 3 -6Q8 -15 18 -16Q7 -10 5 0Z" fill={ink} />
            })}
          </>
        ),
        actors: [palm(40, 0.5), palm(236, 0.56, -1), palm(1168, 1.7, -1), palm(1042, 0.96)],
      },
    ],
  }
}

function jade(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [748, 142]
  const far: P[] = [[-70, 226], [50, 186], [160, 238], [320, 260], [480, 264], [590, 236], [664, 192], [728, 224], [842, 148], [910, 204], [1000, 158], [1100, 214], [1270, 170]]
  const a = jag(far, 10, 9)
  const crag: P[] = [[-70, 270], [120, 272], [330, 284], [500, 282], [570, 262], [612, 226], [650, 198], [690, 168], [712, 166], [724, 188], [788, 188], [798, 164], [832, 158], [880, 184], [950, 184], [1070, 200], [1270, 178]]
  const b = jag(crag, 7, 27, 10)
  const banks = hills([[-70, 288], [150, 296], [400, 308], [560, 304], [636, 310], [680, 440], [830, 440], [866, 306], [950, 294], [1100, 262], [1270, 236]], 10)
  const front = hills([[-70, 308], [130, 334], [340, 364], [500, 440], [900, 440], [990, 364], [1120, 322], [1270, 286]])
  const roll = dice(63)
  const streaks = (count: number, wide: number, tall: number, seed: number, width: number) => {
    const pick = dice(seed)
    // Two identical halves, so the loop has no seam.
    const half = range(count).map(() => [2 + pick() * (wide - 4), pick() * tall, tall * (0.12 + pick() * 0.3)])
    return (
      <Path
        stroke="#FFF"
        strokeOpacity={0.85}
        strokeWidth={width}
        strokeLinecap="round"
        d={half.flatMap(([x, y, l]) => [`M${r1(x)} ${r1(y)}v${r1(l)}`, `M${r1(x)} ${r1(y + tall)}v${r1(l)}`]).join('')}
      />
    )
  }
  // The river drops to a ledge, then parts around a rock.
  const falls = [
    'M724 188Q756 181 788 188Q793 212 800 240H712Q721 212 724 188Z',
    'M688 246Q704 232 752 239Q750 280 746 320H664Q682 284 688 246Z',
    'M768 239Q806 234 820 248Q826 286 840 320H774Q770 280 768 239Z',
  ]
  const pour = (x: number, y: number, w: number, h: number, ms: number, seed: number): Actor => ({
    x, y, w, h, ms, rest: 0.2, move: { kind: 'pour' }, art: streaks(Math.round(w / 3.6), w, h, seed, 2.2),
  })
  return {
    ground: ['#C8F5E6', blend(light, mid, 0.35)],
    water: true,
    back: <><Air id="Ja" tones={t} sun={sun} /><Sun at={sun} /></>,
    planes: [
      {
        art: (
          <>
            <Sheet id="Ja1" shade={false} p={a} from={blend(light, mid, 0.55)} to={blend(light, pale, 0.55)} />
            <Summits anchors={far} p={a} sun={sun[0]} lit={cream} snow={cream} seed={11} />
          </>
        ),
        actors: [...clouds([[566, 110, 0.7], [990, 84, 1], [270, 84, 0.8]]), flock([586, 178], [[0, 8, 0.58], [30, 22, 0.42]], deep, 300, 33000), flock([938, 116], [[0, 0, 0.8], [36, 16, 0.52]], deep, -300, 40000)],
      },
      {
        art: (
          <>
            <Defs>
              <LinearGradient id="JaFall" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={184} y2={318}>
                <Stop offset={0} stopColor="#F4FFFA" /><Stop offset={0.45} stopColor="#9FE8DC" /><Stop offset={1} stopColor="#E9FFF8" />
              </LinearGradient>
            </Defs>
            <Firs p={b} sun={sun[0]} fill={blend(mid, deep, 0.55)} lit={light} stands={[{ from: -60, to: 690, count: 86, size: [11, 30], seed: 16 }, { from: 816, to: 1260, count: 56, size: [15, 44], seed: 28 }]} />
            <Sheet id="Ja2" p={b} from={blend(mid, deep, 0.35)} to={deep} edge={0.45} />
            <Path
              fill={ink}
              opacity={0.24}
              d={range(44).map(() => {
                const x = 560 + roll() * 400,
                  y = heightAt(b, x) + 10 + roll() * 84
                return `M${r1(x)} ${r1(y)}l${r1(8 + roll() * 16)} -5l-5 ${r1(16 + roll() * 24)}l-12 6Z`
              }).join('')}
            />
            <Path d="M714 180L724 190H788L800 176L812 236L834 246L856 322H650L676 246L706 234Z" fill={ink} opacity={0.32} />
            {falls.map((d) => <Path key={d} d={d} fill="url(#JaFall)" />)}
            <Path d="M724 188Q756 181 788 188M688 246Q704 233 752 239M768 239Q806 234 820 248" stroke="#FFF" strokeWidth={3} fill="none" strokeLinecap="round" />
            <Path d="M739 188Q734 214 728 238M757 186V236M773 188Q778 214 784 238M708 244Q702 284 690 318M732 242Q730 282 722 318M786 242Q792 282 800 318M806 244Q812 282 822 318" stroke={mid} strokeOpacity={0.34} strokeWidth={4} fill="none" />
            <Path d="M747 246Q752 232 760 234Q770 234 773 246L770 268L782 292L784 322H738L742 290L751 270Z" fill={blend(deep, ink, 0.45)} />
            <Path d="M748 245Q753 233 760 235Q769 235 772 245Q760 239 748 245Z" fill={light} opacity={0.8} />
            <Path d="M702 238L714 228L728 240L716 246ZM790 240L802 230L818 244L804 248Z" fill={blend(deep, ink, 0.35)} />
          </>
        ),
        actors: [
          pour(725, 191, 62, 48, 760, 4),
          pour(686, 248, 60, 66, 820, 14),
          pour(776, 248, 48, 66, 780, 24),
        ],
      },
      {
        art: (
          <>
            <Firs p={banks} sun={sun[0]} fill={deep} lit={mid} stands={[{ from: -60, to: 640, count: 74, size: [16, 42], seed: 5 }, { from: 846, to: 1260, count: 50, size: [24, 72], seed: 25 }]} />
            <Sheet id="Ja3" p={banks} from={deep} to={blend(deep, ink, 0.4)} edge={0.36} />
            <Path d="M548 326Q650 302 756 310Q860 302 964 326L1010 440H480Z" fill="#8FE3D2" />
            <Path d="M548 326Q650 302 756 310Q860 302 964 326" fill="none" stroke="#FFF" strokeOpacity={0.7} strokeWidth={2} />
            {([[590, 320, 1], [612, 324, 0.6], [884, 316, 0.8], [916, 322, 1.2]] as const).map(([x, y, k]) => <G key={x} transform={`translate(${x} ${y}) scale(${k})`}><Path d="M-17 6Q-15 -7 -3 -9Q12 -9 17 6Z" fill={ink} /><Path d="M-12 -2Q-8 -8 -2 -8Q8 -8 11 -3Q0 -6 -12 -2Z" fill={mid} opacity={0.8} /></G>)}
            <Ripples x={756} y={322} wide={210} deep={76} count={22} seed={52} fill="#FFFFFF" />
          </>
        ),
        actors: [
          // A rainbow comes and goes in the spray.
          {
            x: 592, y: 214, w: 180, h: 106, ms: 13000, rest: 0.25, move: { kind: 'glow', low: 0 },
            art: <>{['#FF9C8A', '#FFD978', '#A5EFB4', '#8FD2FF'].map((v, i) => <Path key={v} d={`M${6 + i * 5} 106A${84 - i * 5} ${84 - i * 5} 0 0 1 ${174 - i * 5} 106`} fill="none" stroke={v} strokeWidth={5.4} opacity={0.34} />)}</>,
          },
          ...glints(756, 320, 110, 70, 21),
          ...([[664, 0], [716, 0.4], [770, 0.2], [734, 0.7], [690, 0.85], [792, 0.6]] as const).map(([x, rest], i): Actor => ({
            x: x - 14, y: 284, w: 84, h: 46, ms: 3600 + i * 240, rest, move: { kind: 'rise', dx: i % 2 ? 12 : -12, dy: -24, grow: 1.35 },
            art: (
              <>
                <Defs><RadialGradient id="JaMist" cx="50%" cy="50%" r="50%" fx="50%" fy="50%"><Stop offset={0} stopColor="#FFF" stopOpacity={0.9} /><Stop offset={1} stopColor="#FFF" stopOpacity={0} /></RadialGradient></Defs>
                <Ellipse cx={42} cy={23} rx={42} ry={23} fill="url(#JaMist)" />
              </>
            ),
          })),
        ],
      },
      {
        art: (
          <>
            <Firs p={front} sun={sun[0]} fill={ink} lit={mid} stands={[{ from: -60, to: 220, count: 18, size: [42, 86], seed: 13 }, { from: 226, to: 440, count: 14, size: [24, 56], seed: 2 }, { from: 940, to: 1040, count: 6, size: [40, 82], seed: 41 }, { from: 1040, to: 1260, count: 14, size: [76, 172], seed: 9 }]} />
            <Sheet id="Ja4" p={front} from={ink} to={ink} edge={0.28} />
          </>
        ),
        actors: [
          {
            x: 200, y: 250, w: 860, h: 120, ms: 6400, rest: 0.25, move: { kind: 'glow', low: 0.15 },
            art: <>{range(22).map((i) => <Circle key={i} cx={(i * 151) % 850} cy={(i * 47) % 112} r={1.3 + (i % 3) * 0.6} fill="#FFF3B0" />)}</>,
          },
        ],
      },
    ],
  }
}

function lime(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [660, 158]
  const a = hills([[-70, 232], [120, 208], [330, 262], [520, 270], [690, 252], [860, 222], [1010, 240], [1150, 196], [1270, 220]])
  const b = hills([[-70, 262], [140, 250], [360, 284], [560, 290], [780, 262], [960, 274], [1120, 238], [1270, 256]])
  const c = hills([[-70, 280], [180, 300], [420, 312], [640, 318], [860, 300], [1060, 288], [1270, 262]])
  const front = hills([[-70, 322], [160, 338], [400, 370], [640, 396], [860, 374], [1060, 336], [1270, 306]])
  // Crop rows gather toward a point on the hill.
  const rows = (p: P[], x: number, from: number, to: number, color: string) => (
    <Path fill="none" stroke={color} strokeWidth={2.4} opacity={0.5} d={range(13).map((i) => {
      const end = from + ((to - from) * i) / 12, start = x + (end - x) * 0.22
      return `M${r1(start)} ${r1(heightAt(p, start) + 3)}Q${r1((start + end) / 2)} ${r1(heightAt(p, start) + 26)} ${r1(end)} 400`
    }).join('')} />
  )
  const mill = (x: number, y: number, s: number) => (
    <G key={x} transform={`translate(${x} ${y}) scale(${s})`}>
      <Path d="M-17 2L-10 -62H10L17 2Z" fill={cream} /><Path d="M2 2V-62H10L17 2Z" fill={deep} opacity={0.18} />
      <Path d="M-14 -61L0 -80L14 -61Z" fill={ink} /><Path d="M-5 2V-14Q0 -20 5 -14V2ZM-3 -44H3V-35H-3Z" fill={ink} />
    </G>
  )
  const sails = (x: number, y: number, s: number, ms: number): Actor => ({
    x: x - 56 * s, y: y - 64 * s - 56 * s, w: 112 * s, h: 112 * s, ms, rest: 0.06, move: { kind: 'spin' },
    art: (
      <G transform={`translate(${56 * s} ${56 * s}) scale(${s})`}>
        {[0, 90, 180, 270].map((v) => (
          <G key={v} transform={`rotate(${v})`}>
            <Path d="M0 0V-52" stroke={ink} strokeWidth={2.4} /><Path d="M0 -51H-11V-14H0Z" fill={cream} stroke={ink} strokeWidth={1.2} />
            <Path d="M-11 -42H0M-11 -33H0M-11 -24H0M-5.5 -51V-14" stroke={ink} strokeWidth={0.9} />
          </G>
        ))}
        <Circle r={4.4} fill={ink} />
      </G>
    ),
  })
  const spots: [number, number, number][] = [[784, heightAt(c, 784) + 2, 1.06], [1064, heightAt(b, 1064) + 2, 0.72]]
  // Fields fan out from a point on the hill, each its own crop.
  const fields = (p: P[], x: number, ends: number[], colors: string[]) =>
    ends.slice(1).map((end, i) => {
      const [from, to] = [ends[i], end].map((v) => x + (v - x) * 0.4)
      return <Path key={end} fill={colors[i % colors.length]} d={trace([[from, heightAt(p, from)], ...p.filter(([v]) => v > from && v < to), [to, heightAt(p, to)], [end, 420], [ends[i], 420]]) + 'Z'} />
    })
  const tree = (p: P[], x: number, s: number, seed: number) => (
    <G key={x}>
      <Path d={`M${x - 1.6 * s} ${heightAt(p, x) + 3}v${-16 * s}h${3.2 * s}v${16 * s}Z`} fill={ink} />
      <Canopy x={x} y={heightAt(p, x) - 17 * s} wide={12 * s} tall={15 * s} seed={seed} colors={[blend(deep, ink, 0.3), deep, mid, light]} />
    </G>
  )
  const gold = '#FFD34A'
  const farm: P = [612, heightAt(c, 612) + 3]
  const roll = dice(15)
  return {
    ground: [light, mid],
    back: <><Air id="Li" tones={t} sun={sun} /><Sun at={sun} size={42} /></>,
    planes: [
      {
        art: (
          <>
            <Sheet id="Li1" shade={false} p={a} from={blend(light, mid, 0.5)} to={blend(light, pale, 0.4)} />
          </>
        ),
        actors: [...clouds([[740, 104, 0.86], [1000, 76, 1.05], [270, 86, 0.8]]), flock([590, 190], [[0, 8, 0.56], [28, 20, 0.42]], deep, 300, 32000), flock([930, 136], [[0, 0, 0.8], [34, 15, 0.5]], deep, -300, 39000)],
      },
      {
        art: <><Sheet id="Li2" p={b} from={mid} to={blend(light, mid, 0.4)} />{fields(b, 420, [150, 260, 350, 440, 540, 640], [gold, blend(mid, deep, 0.3), blend(light, pale, 0.3), blend(mid, deep, 0.12), gold])}{fields(b, 900, [760, 850, 930, 1030], [blend(light, pale, 0.4), gold, blend(mid, deep, 0.25)])}{rows(b, 1120, 1040, 1270, light)}{[476, 494, 560, 700, 722, 846, 864, 990, 40, 64, 300].map((x, i) => tree(b, x, 0.62 + (i % 3) * 0.12, 50 + i))}{mill(...spots[1])}</>,
        actors: [
          sails(...spots[1], 17000),
          // The shadow of a cloud slides over the fields.
          { x: 330, y: 296, w: 280, h: 30, ms: 38000, rest: 0.4, move: { kind: 'travel', dx: 420, fade: true }, art: <Ellipse cx={140} cy={15} rx={138} ry={14} fill={ink} opacity={0.13} /> },
        ],
      },
      {
        art: (
          <>
            {mill(...spots[0])}
            <Sheet id="Li3" p={c} from={blend(light, mid, 0.42)} to={mid} edge={0.7} />
            {fields(c, 690, [560, 640, 720, 800], [blend(mid, deep, 0.22), gold, blend(light, pale, 0.35)])}
            {rows(c, 470, 330, 560, pale)}
            <Path d={`M${farm[0] + 8} ${farm[1]}Q600 334 560 350T470 420H540Q590 366 622 346T${farm[0] + 17} ${farm[1]}Z`} fill={cream} opacity={0.9} />
            <G transform={`translate(${farm[0]} ${farm[1]})`}>
              <Path d="M-24 0V-17H10V0Z" fill={cream} /><Path d="M10 0V-17L20 -28L30 -17V0Z" fill={cream} /><Path d="M10 0V-17L20 -28L30 -17V0Z" fill={deep} opacity={0.16} />
              <Path d="M-28 -16L-19 -30H20L9 -16Z" fill="#E07B4F" /><Path d="M20 -31L34 -15L31 -13L20 -26L9 -13L7 -16Z" fill="#B9552F" />
              <Path d="M-12 -29V-39H-5V-29Z" fill="#B9552F" /><Path d="M-18 -11H-12V-5H-18ZM-5 -11H1V-5H-5Z" fill={ink} /><Path d="M16 0V-11H24V0Z" fill={ink} />
            </G>
            {[560, 574, 654, 836].map((x, i) => tree(c, x, 1 + (i % 2) * 0.3, 70 + i))}
            {([[694, 14], [712, 20], [728, 12], [676, 22]] as const).map(([x, down]) => (
              <G key={x} transform={`translate(${x} ${heightAt(c, x) + down})`}>
                <Path d="M-3 2V7M3 2V7" stroke={ink} strokeWidth={1.4} /><Ellipse rx={6.4} ry={4.4} fill="#FFFEF6" /><Ellipse cx={-6.4} cy={-1.6} rx={2.6} ry={2.1} fill={ink} />
              </G>
            ))}
            <Firs p={c} sun={sun[0]} fill={deep} lit={light} stands={[{ from: 340, to: 470, count: 12, size: [14, 34], seed: 6 }, { from: 850, to: 990, count: 14, size: [16, 42], seed: 9 }]} />
          </>
        ),
        actors: [
          sails(...spots[0], 14000),
          ...range(4).map((i): Actor => ({
            x: farm[0] - 17, y: farm[1] - 52, w: 16, h: 16, ms: 4800, rest: i / 4, move: { kind: 'rise', dx: 20, dy: -34, grow: 1.7 },
            art: <Circle cx={8} cy={8} r={6} fill={cream} opacity={0.85} />,
          })),
        ],
      },
      {
        art: (
          <>
            <Firs p={front} sun={sun[0]} fill={ink} lit={mid} stands={[{ from: -60, to: 160, count: 14, size: [22, 50], seed: 13 }, { from: 1070, to: 1260, count: 10, size: [58, 146], seed: 9 }]} />
            <Sheet id="Li4" p={front} from={blend(deep, ink, 0.45)} to={ink} edge={0.4} />
            {range(74).map((i) => {
              const x = roll() * 1240 - 20,
                y = heightAt(front, x) + 1 + roll() ** 2 * 26
              return <G key={i}><Path d={`M${r1(x)} ${r1(y)}v9`} stroke={mid} strokeWidth={1.2} /><Circle cx={r1(x)} cy={r1(y)} r={r1(1.7 + roll() * 2.2)} fill={i % 4 ? cream : '#FFBE32'} /></G>
            })}
          </>
        ),
      },
    ],
  }
}

// The Rashmi Group logo as a place: its spiked sun over the steelworks, its black stripes as the railway bank.
function rashmi(t: Tones): World {
  const [, pale, light, mid, deep, ink] = t
  const sun: P = [734, 150]
  const base = 300, deck = 328
  const spikes = (count: number, inner: number, outer: number, cx: number, cy: number) =>
    trace(range(count * 2).map((i): P => {
      const r = i % 2 ? inner : outer, a = (i * Math.PI) / count - Math.PI / 2
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
    })) + 'Z'
  const stack = (x: number, top: number, w: number) => `M${x - w / 2} ${base}L${x - w * 0.32} ${top}H${x + w * 0.32}L${x + w / 2} ${base}Z`
  const cooling = (x: number, top: number, w: number) =>
    `M${x - w} ${base}Q${x - w * 0.42} ${top + 30} ${x - w * 0.6} ${top}H${x + w * 0.6}Q${x + w * 0.42} ${top + 30} ${x + w} ${base}Z`
  const saw = (x: number, y: number, count: number, w: number, h: number) =>
    `M${x} ${base}V${y}` + range(count).map(() => `v${-h}l${w} ${h}`).join('') + `V${base}Z`
  const chimney = (x: number, top: number, w: number) => (
    <G key={x}>
      <Path d={stack(x, top, w)} fill={deep} />
      {[4, 22, 40].map((y) => <Path key={y} d={`M${x - w * 0.33} ${top + y}h${w * 0.66}v9h${-w * 0.66}Z`} fill={cream} opacity={0.92} />)}
      <Path d={`M${x - w * 0.42} ${top - 3}h${w * 0.84}v5h${-w * 0.84}Z`} fill={ink} />
      <Path d={`M${x + (x < sun[0] ? 1 : -1) * w * 0.29} ${top + 3}L${x + (x < sun[0] ? 1 : -1) * w * 0.45} ${base}`} stroke={light} strokeWidth={1.5} strokeOpacity={0.85} />
    </G>
  )
  const smoke = (x: number, y: number, size: number, ms: number, wind = 1): Actor[] =>
    range(4).map((i) => ({
      x: x - 17 * size, y: y - 25 * size, w: 34 * size, h: 28 * size, ms, rest: i / 4,
      move: { kind: 'rise', dx: 44 * size * wind, dy: -58 * size, grow: 1.8 },
      art: <Path transform={`scale(${size})`} fill={cream} opacity={0.66} d="M7 23A7 7 0 0 1 7 10A9 9 0 0 1 23 7A8 8 0 0 1 27 23Z" />,
    }))
  const pipes = (x: number, y: number, r: number, rows: number) => (
    <G key={x}>
      {range(rows).flatMap((row) => range(rows - row).map((i) => {
        const cx = x + (i * 2 + row) * r, cy = y - r - row * r * 1.74
        return (
          <G key={row + '-' + i}>
            <Circle cx={cx} cy={cy} r={r - 0.5} fill={mid} />
            <Path d={`M${cx - r * 0.86} ${cy - r * 0.3}A${r * 0.92} ${r * 0.92} 0 0 1 ${cx + r * 0.5} ${cy - r * 0.76}`} fill="none" stroke={light} strokeWidth={r * 0.16} />
            <Circle cx={cx} cy={cy} r={r * 0.62} fill={ink} />
          </G>
        )
      }))}
    </G>
  )
  const far = hills([[-70, 266], [120, 250], [330, 276], [520, 280], [700, 274], [880, 262], [1060, 244], [1270, 256]])
  const yard = hills([[-70, 286], [160, 290], [420, 294], [700, 291], [960, 288], [1270, 280]])
  const front = hills([[-70, 330], [120, 350], [300, 380], [470, 412], [700, 420], [850, 400], [1000, 366], [1270, 340]])
  const brick = blend(mid, deep, 0.55)
  const lamp = '#FFD98A'
  const windows = (x: number, y: number, count: number, gap = 12) =>
    <Path key={x + '-' + y} fill={lamp} d={range(count).map((i) => `M${x + i * gap} ${y}h6v8h-6Z`).join('')} />
  return {
    ground: [blend(light, pale, 0.4), mid],
    water: true,
    back: <Air id="Rg" tones={t} sun={sun} />,
    planes: [
      {
        art: (
          <>
            {[104, 82].map((r) => <Circle key={r} cx={sun[0]} cy={sun[1]} r={r} fill="#FFF" fillOpacity={0.14} stroke="#FFF" strokeOpacity={0.5} strokeWidth={0.8} />)}
            <Path d={spikes(12, 40, 72, ...sun)} fill={light} />
            <Circle cx={sun[0]} cy={sun[1]} r={37} fill={cream} />
            <Circle cx={sun[0]} cy={sun[1]} r={31} fill={mid} />
          </>
        ),
        actors: [
          {
            x: sun[0] - 100, y: sun[1] - 100, w: 200, h: 200, ms: 90000, rest: 0, move: { kind: 'spin' },
            art: <><Path d={spikes(12, 46, 96, 100, 100)} transform="rotate(15 100 100)" fill={light} opacity={0.3} /><Path d={spikes(12, 40, 72, 100, 100)} fill={light} /><Circle cx={100} cy={100} r={37} fill={cream} /><Circle cx={100} cy={100} r={31} fill={mid} /></>,
          },
          ...clouds([[560, 112, 0.7], [960, 78, 1.05], [250, 86, 0.8]]),
        ],
      },
      {
        art: (
          <>
            <Path
              fill={blend(light, mid, 0.34)}
              d={[stack(462, 254, 9), stack(574, 236, 10), stack(598, 222, 10), saw(496, 270, 4, 18, 8), cooling(914, 192, 34), cooling(980, 204, 30), stack(1048, 150, 14), stack(1082, 172, 13), saw(1100, 242, 5, 24, 12)].join('')}
            />
            <Sheet id="Rg1" shade={false} p={far} from={blend(light, mid, 0.32)} to={blend(light, pale, 0.45)} />
          </>
        ),
        actors: [
          ...smoke(914, 194, 1.25, 12500),
          ...smoke(598, 222, 0.6, 9800, -1),
          flock([590, 190], [[0, 8, 0.58], [30, 22, 0.42], [50, 3, 0.35]], deep, 290, 34000),
          flock([1010, 112], [[0, 0, 0.8], [36, 16, 0.52]], deep, -300, 41000),
        ],
      },
      {
        art: (
          <>
            {chimney(642, 196, 17)}
            {chimney(872, 118, 21)}
            {chimney(906, 146, 19)}
            {chimney(1132, 124, 24)}
            <Path fill={brick} d={saw(520, 274, 5, 21, 12) + saw(930, 262, 5, 28, 17) + saw(20, 278, 5, 27, 11) + saw(230, 278, 6, 22, 10)} />
            <Path fill="none" stroke={light} strokeOpacity={0.75} strokeWidth={1.3} d={'M520 262' + range(5).map((i) => `${i ? 'v-12' : ''}l21 12`).join('') + 'M930 245' + range(5).map((i) => `${i ? 'v-17' : ''}l28 17`).join('')} />
            {/* hot stoves */}
            {[672, 695, 718].map((x) => (
              <G key={x}>
                <Path d={`M${x - 10} ${base}V226A10 12 0 0 1 ${x + 10} 226V${base}Z`} fill={brick} />
                <Path d={`M${x - 10} 240h20M${x - 10} 258h20M${x - 10} 276h20`} stroke={ink} strokeOpacity={0.5} strokeWidth={1.6} />
                <Path d={`M${x + 7} 228V296`} stroke={light} strokeOpacity={0.55} strokeWidth={1.6} />
              </G>
            ))}
            <Path d="M662 220H760M672 214V205H740V214" fill="none" stroke={ink} strokeWidth={3} />
            {/* the blast furnace: hoist, shell, platforms and gas main */}
            <Path d="M728 298L790 158M738 298L798 162" stroke={ink} strokeWidth={2.4} />
            <Path d={range(9).map((i) => `M${731 + i * 6.7} ${292 - i * 15}l8 1`).join('')} stroke={ink} strokeWidth={1.5} />
            <Path d={`M772 ${base}L768 250L777 200L789 174H815L827 200L836 250L832 ${base}Z`} fill={deep} />
            <Path d={`M772 ${base}L768 250L777 200L789 174H797L786 204L779 250L782 ${base}Z`} fill={mid} />
            <Path d="M768 250L777 200L789 174" fill="none" stroke={light} strokeWidth={1.8} />
            <Path d="M764 251H840M771 226H833M778 200H826M784 174H820M764 251v-7M840 251v-7M771 226v-7M833 226v-7M778 200v-7M826 200v-7" stroke={ink} strokeWidth={2.6} />
            <Path d="M795 174V146H809V174" fill="none" stroke={ink} strokeWidth={4} />
            <Path d="M802 146V138H822Q834 138 839 153L852 226" fill="none" stroke={ink} strokeWidth={7} strokeLinejoin="round" />
            <Path d="M803 135H822Q836 136 842 152" fill="none" stroke={light} strokeOpacity={0.8} strokeWidth={1.3} />
            <Path d={`M842 224H864V262L857 276V${base}H849V276L842 262Z`} fill={brick} />
            <Path d={`M786 ${base}V282Q802 266 818 282V${base}Z`} fill={ink} />
            <Path d={`M791 ${base}V286Q802 274 813 286V${base}Z`} fill="#FFB52E" />
            <Path d={`M797 ${base}V290Q802 284 807 290V${base}Z`} fill="#FFF3B8" />
            {windows(530, 282, 8)}{windows(944, 274, 10)}{windows(38, 285, 9)}{windows(246, 285, 9)}
            <Sheet id="Rg2" shade={false} p={yard} from={deep} to={ink} edge={0.3} />
          </>
        ),
        actors: [
          ...smoke(872, 116, 1.05, 10800),
          ...smoke(642, 194, 0.72, 8900, -1),
          ...smoke(1132, 122, 1.3, 12200),
          // Heat from the open furnace.
          {
            x: 742, y: 226, w: 120, h: 120, ms: 3400, rest: 0.2, move: { kind: 'glow', low: 0.4 },
            art: (
              <>
                <Defs><RadialGradient id="RgHeat" cx="50%" cy="50%" r="50%" fx="50%" fy="50%"><Stop offset={0} stopColor="#FFC24A" stopOpacity={0.85} /><Stop offset={0.4} stopColor="#FF7A2E" stopOpacity={0.36} /><Stop offset={1} stopColor="#FF5A2E" stopOpacity={0} /></RadialGradient></Defs>
                <Circle cx={60} cy={60} r={60} fill="url(#RgHeat)" />
              </>
            ),
          },
          ...range(5).map((i): Actor => ({
            x: 792 + i * 4, y: 278, w: 6, h: 6, ms: 2100 + i * 370, rest: i / 5,
            move: { kind: 'rise', dx: (i - 2) * 13, dy: -34 - (i % 3) * 9, grow: 0.7 },
            art: <Circle cx={3} cy={3} r={1.8} fill="#FFE27A" />,
          })),
        ],
      },
      {
        art: (
          <>
            <Sheet id="Rg3" p={[[-EDGE, 299], [1270, 299]]} from={blend(light, pale, 0.55)} to={light} edge={0.8} />
            <Path d="M768 301H836L824 330H780Z" fill={mid} opacity={0.3} />
            <Ripples x={sun[0]} y={302} wide={92} deep={28} count={16} seed={12} />
            <Ripples x={330} y={303} wide={330} deep={27} count={22} seed={31} />
            <Ripples x={802} y={302} wide={34} deep={27} count={12} seed={17} fill="#FF9838" />
          </>
        ),
        actors: glints(sun[0], 302, 92, 26, 12),
      },
      {
        art: (
          <>
            <Rect x={-EDGE} y={deck} width={1340} height={120} fill={blend(pale, light, 0.22)} />
            {range(8).map((i) => <Rect key={i} x={-EDGE} y={deck + i * 11} width={1340} height={5.4} fill={ink} />)}
            <Path d={`M${-EDGE} ${deck}H1270`} stroke={cream} strokeOpacity={0.6} strokeWidth={1.2} />
          </>
        ),
        actors: [
          {
            x: -290, y: deck - 42, w: 290, h: 43, ms: 32000, rest: 0.56, move: { kind: 'travel', dx: 1620 },
            art: (
              <>
                {/* wagons: pipes, molten metal, pipes, then the engine */}
                {[0, 142].map((x) => (
                  <G key={x} transform={`translate(${x} 0)`}>
                    <Rect y={29} width={66} height={5} rx={1} fill={ink} />
                    {[[8, 23], [20, 23], [32, 23], [44, 23], [56, 23], [14, 13], [26, 13], [38, 13], [50, 13]].map(([cx, cy]) => <G key={cx}><Circle cx={cx} cy={cy} r={5.7} fill={mid} /><Circle cx={cx} cy={cy} r={3.2} fill={ink} /></G>)}
                    <Path d="M1 8V30M65 8V30" stroke={ink} strokeWidth={2} />
                  </G>
                ))}
                <Rect x={71} y={29} width={66} height={5} rx={1} fill={ink} />
                <Path d="M78 11H130L123 30H85Z" fill={deep} /><Path d="M76 9H132V13H76Z" fill={ink} />
                <Ellipse cx={104} cy={9} rx={24} ry={3.6} fill="#FFB52E" /><Ellipse cx={104} cy={8.4} rx={15} ry={1.8} fill="#FFF3B8" />
                <Path d="M213 34V15H238V5H266V15H280Q286 17 287 34Z" fill={mid} /><Path d="M236 3H268V7H236ZM213 25H286V29H213Z" fill={ink} />
                <Path d="M242 9H250V17H242ZM254 9H262V17H254Z" fill={lamp} /><Circle cx={283} cy={21} r={2.4} fill={cream} />
                {[9, 57, 80, 128, 151, 199, 222, 238, 262, 278].map((x) => <Circle key={x} cx={x} cy={37.4} r={4.4} fill={ink} />)}
              </>
            ),
          },
        ],
      },
      {
        art: (
          <>
            {/* the yard's gantry crane, on the wide screens */}
            <Path d="M968 372L984 190M1000 372L984 190M1186 352L1202 190M1218 352L1202 190M940 190H1240M940 176H1240M962 176L984 160H1202L1226 176" fill="none" stroke={ink} strokeWidth={5} strokeLinejoin="round" />
            <Path d={range(20).map((i) => `M${940 + i * 15} 190l7.5 -14l7.5 14`).join('')} fill="none" stroke={ink} strokeWidth={2} />
            <Path d="M1066 190V262M1112 190V262" stroke={ink} strokeWidth={1.6} />
            <Rect x={1050} y={262} width={78} height={10} rx={5} fill={mid} /><Path d="M1056 265H1122" stroke={light} strokeWidth={1.6} />
            {pipes(806, heightAt(front, 822) + 4, 9, 4)}
            {pipes(1030, heightAt(front, 1050) + 6, 15, 4)}
            {pipes(364, heightAt(front, 380) + 5, 8, 3)}
            {pipes(56, heightAt(front, 90) + 6, 11, 3)}
            <Sheet id="Rg5" p={front} from={ink} to={ink} edge={0.3} />
          </>
        ),
      },
    ],
  }
}

const makers = { Marigold: marigold, Apricot: apricot, Rose: rose, Iris: iris, Sky: alpine, Lagoon: lagoon, Jade: jade, Lime: lime, Rashmi: rashmi }
const cache: Partial<Record<Tint, World>> = {}
// The outlines are worked out once, on first use.
export function worldOf(tint: Tint): World {
  return (cache[tint] ??= makers[tint](tints[tint]))
}

// An out-of-focus print of the same scene. Only its opacity changes as the live scene comes into focus.
export function SoftScene({ tint }: { tint: Tint }) {
  const { back, planes } = worldOf(tint)
  return (
    <Svg width="100%" height="100%" viewBox="337 0 526 420" preserveAspectRatio="xMidYMax slice">
      <Defs>
        <Filter id={'soft' + tint}>
          <FeGaussianBlur stdDeviation={6} />
        </Filter>
      </Defs>
      <G filter={`url(#soft${tint})`}>
        {back}
        {planes.map((plane, i) => (
          <G key={i}>{plane.art}</G>
        ))}
      </G>
    </Svg>
  )
}
