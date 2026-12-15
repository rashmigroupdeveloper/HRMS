import { Animated, View } from 'react-native'
import Svg, { Circle, G, Path, Rect } from 'react-native-svg'
import { useFloat } from './Motion'
import { tints, type Tint } from './theme'

function festival(name: string) {
  if (/christmas|x.?mas/i.test(name)) return 'tree'
  if (/diwali|deepavali|deepawali|kali puja|dhanteras/i.test(name)) return 'lamp'
  if (/eid|id.ul|ramzan|muharram|milad|bakri/i.test(name)) return 'moon'
  if (/independence|republic day|gandhi jayanti/i.test(name)) return 'flag'
  if (/holi\b|dol jatra/i.test(name)) return 'colour'
  if (/sankranti|uttarayan|pongal|bihu/i.test(name)) return 'kite'
  if (/puja|pujo|navrat|dussehra|dashami|ashtami|saptami|navami|janmashtami|chaturthi|buddha|onam/i.test(name))
    return 'lotus'
  if (/new year|poila|baishakh|baisakhi/i.test(name)) return 'fireworks'
  return 'rosette'
}
const star = 'M0 -14L3 -3L14 0L3 3L0 14L-3 3L-14 0L-3 -3Z'
export function Emblem({ name, tint, size = 42 }: { name: string; tint: Tint; size?: number }) {
  const [a, b, , c, d, e] = tints[tint]
  const kind = festival(name)
  return (
    <Svg width={size} height={size} viewBox="0 0 160 160">
      <Circle cx="80" cy="80" r="72" fill={b} />
      <Circle cx="80" cy="80" r="64" stroke={a} strokeWidth="2" strokeDasharray="3 5" fill="none" />
      {kind === 'tree' ? (
        <>
          <Rect x="73" y="111" width="14" height="24" rx="3" fill={d} />
          {[0, 1, 2].map((i) => (
            <Path
              key={i}
              d={
                'M80 ' +
                (75 - i * 23) +
                ' L' +
                (28 + i * 10) +
                ' ' +
                (120 - i * 23) +
                ' Q80 ' +
                (135 - i * 23) +
                ' ' +
                (132 - i * 10) +
                ' ' +
                (120 - i * 23) +
                'Z'
              }
              fill={['#12534B', '#277965', '#45A184'][i]}
            />
          ))}
          <Path d="M54 67Q75 88 108 76M45 96Q78 119 116 94" stroke="#FFE8A0" strokeWidth={3} fill="none" />
          {[
            [68, 76],
            [92, 79],
            [60, 103],
            [84, 107],
            [106, 100],
          ].map(([x, y]) => (
            <Circle key={x} cx={x} cy={y} r="5" fill={x % 3 ? '#F36A48' : '#FFCB43'} />
          ))}
          <Path d={star} transform="translate(80 30) scale(1.4)" fill="#FFB120" />
        </>
      ) : kind === 'lamp' ? (
        <>
          <Circle cx="80" cy="60" r="33" fill="#FFE497" />
          <Path d="M80 86Q46 71 88 20Q84 40 96 55Q108 78 80 86" fill="#FF8417" />
          <Path d="M80 85Q65 75 83 51Q100 80 80 85" fill="white" />
          <Path d="M22 80Q80 95 138 80Q83 174 22 80" fill={d} />
          <Path d="M38 92Q80 108 122 92" stroke={a} fill="none" strokeWidth="6" />
        </>
      ) : kind === 'moon' ? (
        <>
          <Circle cx="78" cy="82" r="49" fill={d} />
          <Circle cx="97" cy="64" r="44" fill={b} />
          <Path d={star} transform="translate(98 62) scale(1.4)" fill={c} />
          <Path d="M111 24V86M101 97L111 84L121 97V115H101Z" stroke={d} strokeWidth="3" fill={a} />
        </>
      ) : kind === 'flag' ? (
        <>
          <Path d="M37 132V34" stroke={e} strokeWidth="5" />
          {['#FF9933', '#fff', '#138808'].map((f, i) => (
            <Path
              key={f}
              transform={'translate(0 ' + i * 19 + ')'}
              d="M39 37C62 21 98 52 128 37V56C98 71 62 40 39 56Z"
              fill={f}
            />
          ))}
          <Circle cx="83" cy="65" r="8" fill="none" stroke="#182F89" strokeWidth="3" />
        </>
      ) : kind === 'kite' ? (
        <>
          <Path d="M80 106C80 140 110 114 123 134" stroke={d} strokeWidth="3" fill="none" />
          <Path d="M80 22L131 66L80 116L29 66Z" fill={a} />
          <Path d="M80 22V116L29 66Z" fill={c} />
          <Path d="M29 66Q80 39 131 66M80 22V116" stroke={d} strokeWidth="3" fill="none" />
        </>
      ) : kind === 'colour' ? (
        <>
          {['#E14B85', '#FFB424', '#159A96', '#9256DF', '#EB543B'].map((f, i) => (
            <G key={f} transform={'rotate(' + i * 72 + ' 80 80)'}>
              <Circle cx="80" cy="54" r="29" fill={f} opacity={0.88} />
              <Circle cx="51" cy="31" r="6" fill={f} />
            </G>
          ))}
        </>
      ) : kind === 'fireworks' ? (
        <>
          {[
            [64, 65, 1, d],
            [109, 103, 0.65, c],
          ].map(([x, y, k, color]) => (
            <G key={x} transform={'translate(' + x + ' ' + y + ') scale(' + k + ')'}>
              {Array.from({ length: 12 }, (_, i) => (
                <Path
                  key={i}
                  transform={'rotate(' + 30 * i + ')'}
                  d="M0 -13V-32M0 -42V-43"
                  stroke={String(color)}
                  strokeLinecap="round"
                  strokeWidth="5"
                />
              ))}
            </G>
          ))}
        </>
      ) : (
        <>
          {Array.from({ length: kind === 'lotus' ? 5 : 10 }, (_, i) => (
            <Path
              key={i}
              d="M80 80Q44 53 80 22Q116 53 80 80"
              transform={
                kind === 'lotus'
                  ? 'translate(0 32) rotate(' + (i - 2) * 34 + ' 80 80)'
                  : 'rotate(' + i * 36 + ' 80 80)'
              }
              fill={[c, a, d, a, c][i % 5]}
              stroke={b}
              strokeWidth="2"
            />
          ))}
          <Circle cx="80" cy={kind === 'lotus' ? 109 : 80} r="12" fill={e} />
        </>
      )}
    </Svg>
  )
}
export function Celebration({ name, tint, active }: { name: string; tint: Tint; active: boolean }) {
  const phase = useFloat(2400, active)
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        right: 0,
        top: 0,
        width: '52%',
        height: 175,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Animated.View
        style={{
          transform: [
            { translateY: Animated.multiply(phase, -6) },
            { rotate: phase.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] }) },
          ],
        }}
      >
        <Emblem name={name} tint={tint} size={147} />
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute',
          opacity: phase.interpolate({ inputRange: [0, 1], outputRange: [0.32, 1] }),
        }}
      >
        <Svg width={174} height={164}>
          {[
            [23, 35],
            [143, 137],
            [153, 25],
            [20, 121],
          ].map(([x, y]) => (
            <Path key={x} d={star} transform={'translate(' + x + ' ' + y + ') scale(.72)'} fill="white" />
          ))}
        </Svg>
      </Animated.View>
    </View>
  )
}
