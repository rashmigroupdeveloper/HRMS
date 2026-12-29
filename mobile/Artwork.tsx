import { Animated } from 'react-native'
import Svg, {
  Path,
  Circle,
  Rect,
  G,
  Ellipse,
  Defs,
  LinearGradient,
  Stop,
  ClipPath,
  RadialGradient,
} from 'react-native-svg'
import { useId } from 'react'
import { tints, paper, ink, type Tint } from './theme'
import { useFloat } from './Motion'

type Subject =
  | 'time'
  | 'leave'
  | 'team'
  | 'people'
  | 'mail'
  | 'papers'
  | 'desk'
  | 'city'
  | 'join'
  | 'account'
  | 'records'
function AccentDetail({ tint }: { tint: Tint }) {
  const [a, s, l, m, d] = tints[tint]
  switch (tint) {
    case 'Apricot':
      return (
        <G>
          <Path d="M44 35C42 30 34 26 34 18a13 13 0 1 1 26 0c0 8-8 12-10 17Z" fill={m} />
          <Path d="M47 5Q33 15 47 35Q61 15 47 5" fill={a} />
          <Rect x={44} y={36} width={6} height={4} rx={1} fill={d} />
        </G>
      )
    case 'Iris':
      return (
        <G transform="rotate(-25 46 24)">
          <Circle cx={46} cy={24} r={13} fill={m} />
          <Path d="M34 19q10 6 24 0M35 29q9 6 22 0" stroke={a} strokeWidth={2} fill="none" />
          <Path d="M33 19C0 32 92 33 59 19" stroke={d} strokeWidth={2} fill="none" />
          <Circle cx={69} cy={16} r={2} fill={m} />
        </G>
      )
    case 'Sky':
      return (
        <G>
          <Path d="M28 57Q55 48 39 38T48 32" fill="none" stroke={m} strokeWidth={1.3} />
          <Path d="M48 35L34 15 54 6 65 24Z" fill={m} />
          <Path d="M54 6L51 21 34 15M51 21L48 35 65 24" fill={a} />
          <Path d="M36 36l8 6 1-8-9 9Z" fill={d} />
        </G>
      )
    case 'Rose':
      return (
        <G fill={m}>
          {[0, 72, 144, 216, 288].map((r) => (
            <Ellipse key={r} cx={49} cy={16} rx={6} ry={10} transform={'rotate(' + r + ' 49 25)'} />
          ))}
          <Circle cx={49} cy={25} r={5} fill={s} />
        </G>
      )
    case 'Jade':
      return (
        <G>
          <Path d="M44 39Q30 12 65 8Q66 35 44 39" fill={m} />
          <Path d="M42 39Q24 38 23 20Q44 21 42 39" fill={a} />
          <Path d="M40 42L59 15M43 37L29 26M48 30L58 27M51 26V17" stroke={d} strokeWidth={1.4} fill="none" />
        </G>
      )
    case 'Lagoon':
      return (
        <G>
          <Path d="M20 30Q43 39 49 17Q57 3 70 18Q53 14 58 30Q63 44 20 30" fill={m} />
          <Path d="M24 36Q46 42 52 24M44 40Q54 41 61 34" stroke={d} fill="none" strokeWidth={1.7} />
          <Circle cx={38} cy={19} r={4} fill={a} />
          <Circle cx={44} cy={11} r={2} fill={m} />
        </G>
      )
    case 'Lime':
      return (
        <G transform="rotate(27 48 24)">
          <Path d="M48 24C12-9 26 42 48 24C68 42 86-9 48 24" fill={m} />
          <Path d="M48 24C18 29 42 48 48 24C55 48 78 29 48 24" fill={a} />
          <Path d="M48 16V39" stroke={d} strokeWidth={3} strokeLinecap="round" />
          <Circle cx={48} cy={16} r={3} fill={d} />
        </G>
      )
    case 'Rashmi':
      return (
        <G>
          {Array.from({ length: 12 }, (_, i) => (
            <Path key={i} d="M44 13L48 3 52 13Z" fill={l} transform={'rotate(' + i * 30 + ' 48 24)'} />
          ))}
          <Circle cx={48} cy={24} r={11} fill={s} />
          <Circle cx={48} cy={24} r={9} fill={m} />
        </G>
      )
    default:
      return (
        <G>
          <Circle cx={48} cy={24} r={11} fill={a} />
          {Array.from({ length: 12 }, (_, i) => (
            <Path key={i} d="M48 7v3" stroke={m} strokeWidth={1.4} transform={'rotate(' + i * 30 + ' 48 24)'} />
          ))}
        </G>
      )
  }
}
export function Panorama({ tint, active, subject }: { tint: Tint; active: boolean; subject: Subject }) {
  const [a, s, l, m, d, b] = tints[tint],
    drift = useFloat(3900, active)
  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      style={{
        position: 'absolute',
        right: 0,
        top: 0,
        width: '40%',
        maxWidth: 182,
        height: 108,
        transform: [{ translateY: Animated.multiply(drift, -5) }],
      }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 150 110">
        <Circle cx={108} cy={54} r={45} fill={a} opacity={0.45} />
        <AccentDetail tint={tint} />
        <Path
          d="M13 49h42q-2-7-11-6c-4-15-20-12-22 0q-6-1-9 6M109 24h45q-5-7-11-5q-12-20-22 0q-8-1-12 5"
          fill="white"
        />
        {subject === 'time' ? (
          <G>
            <Path d="M21 96V76h25V59h27v37M111 96V53h23v16h25v27" fill={l} />
            <Path d="M62 96V40h52v56" fill={m} />
            <Path d="M58 40L88 9l30 31M68 96V47h38v49" fill={d} />
            <Path d="M88 8V0h21l-6 4 6 4Z" fill={m} />
            <Circle cx={87} cy={61} r={23} stroke={b} strokeWidth={3} fill={s} />
            {Array.from({ length: 12 }, (_, i) => (
              <Circle key={i} cx={87} cy={43} r={1.4} transform={'rotate(' + i * 30 + ' 87 61)'} fill={m} />
            ))}
            <Path d="M77 55l10 6 9-11" stroke={b} strokeWidth={3} strokeLinecap="round" fill="none" />
            <Circle cx={87} cy={61} r={2.5} fill={m} />
          </G>
        ) : subject === 'leave' ? (
          <G>
            <Path d="M12 89Q75 57 151 74V92Q57 110 12 89" fill={a} />
            <Path d="M104 83Q113 43 85 25Q108 47 94 83" fill={b} />
            <Path
              d="M85 26Q97 4 132 28L98 29Q123 31 126 57L88 32Q93 52 68 63L80 33 42 49Q44 29 78 26L54 11Q75 5 85 26"
              fill={d}
            />
            <Path d="M41 78l17-29M30 46q27-22 48 15Z" fill={m} stroke={d} strokeWidth={2} />
            <Path d="M39 48l19-14-4 20" fill={paper} />
            <Path d="M18 92q36 5 74-2t65-1M49 99h38" fill="none" stroke={m} strokeWidth={3} />
          </G>
        ) : subject === 'city' || subject === 'records' ? (
          <G>
            {[35, 55, 80, 43, 67].map((h, i) => (
              <G key={i} transform={'translate(' + (23 + i * 26) + ' ' + (95 - h) + ')'}>
                <Rect width={28} height={h} fill={[a, m, d, b, m][i]} />
                {Array.from({ length: Math.floor(h / 12) }, (_, k) => (
                  <Path key={k} d={'M5 ' + (7 + 12 * k) + 'h5m5 0h6'} stroke={k % 2 ? s : l} strokeWidth={4} />
                ))}
              </G>
            ))}
            {subject === 'records' && (
              <Path d="M15 73L61 54 85 67 132 21h-18m18 0v18" fill="none" stroke="white" strokeWidth={5} />
            )}
          </G>
        ) : subject === 'team' || subject === 'people' ? (
          <G>
            {[40, 112, 76].map((x, i) => (
              <G key={i} transform={'translate(' + x + ' ' + [52, 47, 37][i] + ')'}>
                <Path d="M-25 38q4-41 50 0v4h-50" fill={[m, d, b][i]} />
                <Circle r={16} fill={i === 1 ? b : d} />
                <Circle cy={4} cx={3} r={11} fill={s} />
                <Path d="M-12 5Q3 2 5-9L15 2q-9-30-27 3" fill={b} />
              </G>
            ))}
            {subject === 'people' && (
              <G stroke={m} strokeWidth={6} fill="none">
                <Circle cx={76} cy={44} r={31} />
                <Path d="M99 63l27 26" strokeWidth={10} />
              </G>
            )}
          </G>
        ) : subject === 'mail' ? (
          <G>
            <Path
              d="M4 85C60 23 75 100 35 92Q14 87 86 46"
              stroke={m}
              strokeWidth={2}
              strokeDasharray="5 4"
              fill="none"
            />
            <Path d="M33 42L143 8 104 85 78 60 64 77 62 52Z" fill={d} />
            <Path d="M33 42L143 8 62 52Z" fill="white" />
            <Path d="M64 77L72 53 143 8" fill={m} />
            <Path d="M72 53L143 8 104 85" fill={a} />
          </G>
        ) : (
          <G transform={'rotate(' + (subject === 'desk' ? -10 : 12) + ' 87 58)'}>
            {subject === 'desk' ? (
              <G>
                <Rect x={61} y={22} width={43} height={36} rx={9} fill="none" stroke={b} strokeWidth={6} />
                <Rect x={28} y={35} width={111} height={60} rx={9} fill={d} />
                <Rect x={28} y={35} width={111} height={32} rx={8} fill={m} />
                <Rect x={76} y={58} width={15} height={18} rx={4} fill={a} />
              </G>
            ) : (
              <>
                <Rect x={39} y={22} width={76} height={71} rx={8} fill={d} />
                <Rect x={51} y={12} width={75} height={77} rx={7} fill="white" />
                {subject === 'account' || subject === 'join' ? (
                  <G>
                    <Circle cx={88} cy={41} r={14} fill={m} />
                    <Path d="M65 68q22-30 46 0M81 10h14v8H81" fill={d} />
                  </G>
                ) : (
                  <Path d="M63 30h26M63 42h48M63 54h34M63 66h37" stroke={m} strokeWidth={4} />
                )}
                <Circle cx={118} cy={74} r={18} fill={b} />
                <Path d="M108 74l7 7 12-14" stroke={a} strokeWidth={4} fill="none" />
              </>
            )}
          </G>
        )}
        <Path d="M136 25l3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="white" />
      </Svg>
    </Animated.View>
  )
}

export function Hardware({ tint, kind }: { tint: Tint; kind: 'phone' | 'monitor' | 'laptop' | 'audio' | 'box' }) {
  const [a, s, l, m, d, b] = tints[tint],
    id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const url = (k: string) => 'url(#' + id + k + ')',
    metal = url('metal')
  const phone = kind === 'phone',
    screen = phone || kind === 'monitor' || kind === 'laptop'
  const x = phone ? 118 : 50,
    y = phone ? 12 : 19,
    w = phone ? 79 : 220,
    h = phone ? 165 : 132,
    r = phone ? 16 : 6
  const variant = Object.keys(tints).indexOf(tint)
  return (
    <Svg width="100%" height="100%" viewBox="0 0 320 204">
      <Defs>
        <LinearGradient id={id + 'metal'} x1="0%" y1="0%" x2="100%" y2="0%">
          {['#898885', '#fff', '#bcbfc1', '#fafaf9', '#a6a7ac', '#e3e4e5', '#787978'].map((v, i) => (
            <Stop key={i} offset={i / 6} stopColor={v} />
          ))}
        </LinearGradient>
        <LinearGradient id={id + 'sky'} x1="0%" y1="100%" x2="80%" y2="0%">
          {[b, d, m, l, s].map((v, i) => (
            <Stop key={i} offset={i / 4} stopColor={v} />
          ))}
        </LinearGradient>
        <RadialGradient id={id + 'halo'}>
          <Stop offset={0} stopColor={a} stopOpacity={0.65} />
          <Stop offset={1} stopColor={a} stopOpacity={0} />
        </RadialGradient>
        <ClipPath id={id + 'glass'}>
          <Rect x={x} y={y} width={w} height={h} rx={r} />
        </ClipPath>
      </Defs>
      <Ellipse cx={160} cy={110} rx={159} ry={93} fill={url('halo')} />
      <Ellipse cx={160} cy={194} rx={115} ry={6} fill="#000" opacity={0.3} />
      {screen ? (
        <G>
          {kind === 'monitor' && <Path d="M143 148h34l5 38 21 3v3h-86v-3l21-3" fill={metal} />}
          <Rect
            x={x - 6}
            y={y - 6}
            width={w + 12}
            height={h + 12}
            rx={r + 5}
            fill="#0d0e11"
            stroke={metal}
            strokeWidth={2}
          />
          <G clipPath={url('glass')}>
            <Rect x={x} y={y} width={w} height={h} fill={url('sky')} />
            {tint === 'Iris' || tint === 'Sky' ? (
              <G>
                <Rect x={40} y={5} width={244} height={188} fill={b} />
                {Array.from({ length: 46 }, (_, i) => (
                  <Circle
                    key={i}
                    cx={48 + ((i * 37) % 218)}
                    cy={12 + ((i * 43) % 142)}
                    r={i % 7 === 0 ? 1.3 : 0.65}
                    fill={s}
                  />
                ))}
                <G transform={phone ? 'rotate(-36 157 90)' : 'rotate(-18 160 90)'}>
                  <Ellipse cx={160} cy={88} rx={105} ry={11} fill="none" stroke={m} strokeWidth={5} />
                  <Circle cx={160} cy={88} r={phone ? 32 : 49} fill={url('sky')} />
                  <Path d="M55 88C55 106 265 106 265 88" stroke={a} strokeWidth={4} fill="none" />
                  <Circle cx={222} cy={62} r={6} fill={s} />
                </G>
              </G>
            ) : tint === 'Rose' || tint === 'Lime' || tint === 'Jade' ? (
              <G>
                {Array.from({ length: 16 }, (_, i) => (
                  <Ellipse
                    key={i}
                    cx={160}
                    cy={56}
                    rx={25}
                    ry={76}
                    transform={'rotate(' + i * 22.5 + ' 160 122)'}
                    fill={url('sky')}
                    fillOpacity={0.62}
                    stroke={s}
                    strokeWidth={0.6}
                  />
                ))}
                <Circle cx={160} cy={122} r={11} fill={s} />
              </G>
            ) : tint === 'Lagoon' ? (
              <G>
                {Array.from({ length: 20 }, (_, i) => (
                  <Path
                    key={i}
                    d={'M30 ' + (25 + i * 8) + 'q50 -38 120 2t145 -10v160H30Z'}
                    fill={i % 4 === 0 ? url('sky') : b}
                    fillOpacity={0.48}
                    stroke={s}
                    strokeOpacity={0.65}
                    strokeWidth={1}
                  />
                ))}
              </G>
            ) : (
              <>
                <Circle cx={phone ? 163 : 192 + variant * 5} cy={60} r={30} fill={s} />
                {Array.from({ length: 16 }, (_, i) => (
                  <Path
                    key={i}
                    d={
                      'M28 ' +
                      (48 + i * 6) +
                      'Q' +
                      (100 + variant * 6) +
                      ' ' +
                      (200 - i * 5) +
                      ' 170 ' +
                      (93 + i * 4) +
                      'T300 ' +
                      (50 + i * 11) +
                      'V190H28Z'
                    }
                    fill={i % 5 === 0 ? url('sky') : b}
                    fillOpacity={0.62}
                    stroke={i % 4 === 0 ? s : a}
                    strokeWidth={0.7}
                    strokeOpacity={0.8}
                  />
                ))}
              </>
            )}
            <Path d="M40 12h130L74 160H40" fill="white" opacity={0.1} />
          </G>
          {phone ? (
            <Rect x={141} y={16} width={33} height={9} rx={5} fill="#111" />
          ) : (
            <Circle cx={160} cy={16} r={1.6} fill="#54565f" />
          )}
          {kind === 'laptop' && (
            <G>
              <Path d="M44 156h232l29 26q-3 8-17 8H32q-15 0-17-8Z" fill={metal} />
              <Path d="M44 157h232l29 25H15" fill="#d6d8dc" />
              {[0, 1, 2, 3].map((i) => (
                <Path
                  key={i}
                  d={'M' + (54 - i * 5) + ' ' + (159 + i * 3.4) + 'h' + (212 + i * 10)}
                  stroke={ink}
                  strokeWidth={2.6}
                  strokeDasharray="13 1.4"
                />
              ))}
              <Path d="M129 172H191l4 9h-70Z" fill="#babdc2" />
              <Path d="M136 182h48l-4 3h-40" fill="#86878b" />
            </G>
          )}
        </G>
      ) : kind === 'audio' ? (
        <G>
          <Path d="M80 120C53-18 267-18 240 120" stroke={metal} strokeWidth={16} fill="none" />
          {[88, 232].map((n) => (
            <G key={n} transform={'rotate(' + (n === 88 ? -15 : 15) + ' ' + n + ' 130)'}>
              <Rect x={n - 31} y={92} width={62} height={86} rx={27} fill={metal} />
              <Rect x={n - 23} y={95} width={46} height={80} rx={21} fill={url('sky')} />
            </G>
          ))}
        </G>
      ) : (
        <G>
          <Path d="M70 62l90-41 90 41v81l-90 44-90-44" fill={m} />
          <Path d="M70 62l90-41 90 41-90 42" fill={s} />
          <Path d="M160 104l90-42v81l-90 44" fill={d} />
          <Path d="M112 43l90 42v33" stroke={a} strokeWidth={19} fill="none" />
        </G>
      )}
    </Svg>
  )
}
