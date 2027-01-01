import { Animated, View, Text } from 'react-native'
import { ArrowUpRight, ChevronsUpDown, Palette, Search, SlidersHorizontal, LifeBuoy } from 'lucide-react-native'
import Svg, { Circle, Path, Rect, G } from 'react-native-svg'
import { touchSize, Tap, useFloat } from './Motion'
import { ui } from './Workspace'
import { ink, paper, tints, type Tint } from './theme'

type ArtProps = { tint: Tint; active: boolean }

// A small desk in evening light. The lamp and pendulum move independently of the controls.
function DeskLight({ tint, active }: ArtProps) {
  const [a, s, l, m, d, k] = tints[tint]
  const beat = useFloat(2200, active)
  return (
    <View pointerEvents="none" style={{ position: 'absolute', right: -6, top: 0, width: '44%', height: 146 }}>
      <Svg width="100%" height="100%" viewBox="0 0 158 146" preserveAspectRatio="xMaxYMax meet">
        <Path d="M44 120V61A51 51 0 0 1 146 61V120Z" fill={d} />
        <Circle cx={105} cy={49} r={22} fill={a} />
        <Path d="M44 86L72 71 97 85 146 54V119H44Z" fill={m} />
        <Path d="M44 92Q90 60 146 91V120H44Z" fill={k} />
        <Path d="M44 66H146M88 10V120" stroke={ink} strokeWidth={4} />
        <Path d="M5 120H158" stroke={s} strokeWidth={4} strokeLinecap="round" />
        <Rect x={33} y={72} rx={5} width={73} height={44} fill={s} />
        <Rect x={37} y={76} rx={3} width={65} height={36} fill={k} />
        <Path d="M25 114H113L110 119H29Z" fill={l} />
        <Path d="M42 83H61M42 89H54M42 95H66M42 101H60" stroke={a} strokeWidth={2.5} strokeLinecap="round" />
        <Path d="M117 98Q94 80 113 78L123 96Q118 63 134 68L127 96Q140 72 148 85L129 103" fill={a} />
        <Path d="M114 96H139L135 118H118Z" fill={m} />
        <Path d="M116 98H138" stroke={s} strokeWidth={3} />
        <G fill={paper}>
          <Circle cx={67} cy={43} r={2} />
          <Circle cx={72} cy={26} r={1.5} />
          <Circle cx={58} cy={54} r={1} />
        </G>
      </Svg>
      <Animated.View
        style={{
          position: 'absolute',
          right: '37%',
          bottom: 39,
          width: 27,
          height: 27,
          borderRadius: 15,
          borderWidth: 4,
          borderColor: a,
          opacity: beat.interpolate({ inputRange: [0, 1], outputRange: [0.56, 1] }),
          transform: [{ rotate: beat.interpolate({ inputRange: [0, 1], outputRange: ['-70deg', '190deg'] }) }],
        }}
      >
        <View style={{ width: 8, height: 8, backgroundColor: s, borderRadius: 4 }} />
      </Animated.View>
    </View>
  )
}
export function MorePass({
  tint,
  active,
  name,
  code,
  former,
  roles,
  open,
  switchRole,
}: ArtProps & {
  name: string
  code: string
  former: boolean
  roles: number
  switchRole: () => void
  open: (task: 'Profile' | 'Appearance' | 'Search' | 'Help centre' | 'Preferences') => void
}) {
  const [a, s, , , d] = tints[tint]
  return (
    <>
      <View style={[ui.card, { padding: 0, overflow: 'hidden', backgroundColor: ink, gap: 0 }]}>
        <DeskLight active={active} tint={tint} />
        <View style={{ width: '62%', padding: 18, paddingRight: 0, gap: 8, minHeight: 141 }}>
          <Text style={[ui.label, { color: a }]}>{code}</Text>
          <Text style={[ui.title, { color: paper, fontSize: 21 }]} numberOfLines={2} adjustsFontSizeToFit>
            {name}
          </Text>
          <View style={ui.inline}>
            {!former && (
              <Tap label="Profile" onPress={() => open('Profile')}>
                <View
                  style={[ui.inline, { backgroundColor: a, paddingHorizontal: 13, height: touchSize, borderRadius: 22 }]}
                >
                  <Text style={ui.body}>Profile</Text>
                  <ArrowUpRight size={16} color={ink} />
                </View>
              </Tap>
            )}
            <Tap label="Appearance" onPress={() => open('Appearance')}>
              <View style={[ui.round, { height: touchSize, width: touchSize, backgroundColor: '#FFFFFF24' }]}>
                <Palette size={18} color={a} />
              </View>
            </Tap>
          </View>
        </View>
        {roles > 0 && (
          <Tap label="Switch workspace" onPress={switchRole}>
            <View style={[ui.row, { backgroundColor: a, paddingHorizontal: 17, minHeight: 52 }]}>
              <ChevronsUpDown size={19} color={ink} />
              <Text style={[ui.body, { flex: 1, marginLeft: 3 }]}>Switch workspace</Text>
              <Text style={[ui.label, { color: ink }]}>
                {roles} {roles === 1 ? 'role' : 'roles'}
              </Text>
              <ArrowUpRight size={17} color={ink} />
            </View>
          </Tap>
        )}
      </View>
      {!former && (
        <View style={[ui.row, { gap: 7 }]}>
          {(
            [
              ['Search', Search],
              ['Help centre', LifeBuoy],
              ['Preferences', SlidersHorizontal],
            ] as const
          ).map(([name, Icon]) => (
            <Tap key={name} label={name} onPress={() => open(name)} style={{ flex: 1 }}>
              <View
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  paddingVertical: 9,
                  borderRadius: 19,
                  backgroundColor: s,
                }}
              >
                <Icon size={18} color={d} />
                <Text style={[ui.label, { color: ink }]}>{name}</Text>
              </View>
            </Tap>
          ))}
        </View>
      )}
    </>
  )
}

export function BalanceArt({ tint, active, pay, compact }: ArtProps & { pay: boolean; compact: boolean }) {
  const [a, s, l, m, d, k] = tints[tint]
  const wind = useFloat(pay ? 3500 : 4300, active)
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        bottom: compact ? 3 : 6,
        right: compact ? 9 : 12,
        transform: [{ translateY: Animated.multiply(wind, -5) }],
      }}
    >
      <Svg width={compact ? 48 : 72} height={compact ? 37 : 55} viewBox="0 0 72 55">
        {pay ? (
          <G transform="rotate(-14 40 30)">
            {[m, l, s].map((c, i) => (
              <G key={i} transform={`translate(${i * 5} ${i * 9})`}>
                <Rect x={10} y={5} width={52} height={32} rx={7} fill={c} />
                <Circle cx={19} cy={13} r={3} fill={d} />
                <Path d="M25 13H40" stroke={d} strokeWidth={2} strokeLinecap="round" />
              </G>
            ))}
          </G>
        ) : (
          <>
            <Circle cx={48} cy={32} r={21} fill={a} />
            <Path d="M0 50Q22 36 48 43T80 30V55H0Z" fill={m} />
            <Path d="M34 51Q53 30 42 17" stroke={k} strokeWidth={3} fill="none" />
            <Path
              d="M42 17Q30 8 17 23Q25 7 38 11Q32 2 25 2Q40 0 44 12Q52 2 67 8L51 14Q66 14 68 28Q54 18 46 19Q58 24 55 34Z"
              fill={d}
            />
          </>
        )}
      </Svg>
    </Animated.View>
  )
}

// Layered cut-paper portals. Their identities stay fixed when the role search changes order.
export function Gateway({ tint, personal, variant = 0 }: { tint: Tint; personal?: boolean; variant?: number }) {
  const [a, s, l, m, d, k] = tints[tint]
  const glide = useFloat(5500, true)
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', right: 0, bottom: 0, height: 156, width: '43%', overflow: 'hidden' }}
    >
      <Svg width="100%" height="100%" viewBox="0 0 160 156" preserveAspectRatio="xMaxYMax meet">
        {[0, 1, 2, 3].map((i) => (
          <Path
            key={i}
            d={`M${4 + 9 * i} 156V85a${80 - 9 * i} ${80 - 9 * i} 0 0 1 ${160 - 18 * i} 0V156Z`}
            fill={(personal ? [k, d, m, a] : [l, m, d, k])[i]}
          />
        ))}
        <Circle cx={87} cy={78} r={22} fill={personal ? s : a} />
        {personal ? (
          <G>
            <Path d="M31 108L59 76 91 102 116 81 137 102V150H31Z" fill={m} />
            <Path d="M31 116L62 99 94 110 137 94V156H31Z" fill={d} />
            <Path d="M32 120H137V156H31Z" fill={k} />
            <Path d="M67 120H112L94 125H115L83 130 106 134 70 131 92 126 77 124Z" fill={a} />
            <Path d="M03 156Q36 122 67 136T160 119V156" fill={ink} />
          </G>
        ) : (
          <G>
            {[0, 1, 2, 3, 4].map((i) => {
              const h = 22 + ((i * 17 + variant * 11) % 47),
                x = 32 + 21 * i
              return (
                <G key={i}>
                  <Rect x={x} y={145 - h} width={20} height={h} fill={i % 2 ? m : d} />
                  {Array.from({ length: Math.floor((h - 7) / 8) }, (_, j) => (
                    <Path
                      key={j}
                      d={`M${x + 4} ${151 - h + j * 8}h4m3 0h4`}
                      stroke={j % 3 ? a : s}
                      strokeWidth={3}
                    />
                  ))}
                </G>
              )
            })}
            <Path d="M0 156L44 135H115L160 156Z" fill={k} />
            <Path d="M34 156L67 135H95L131 156Z" fill={m} />
            <Path d="M55 145H111M44 151H120M62 140H102" stroke={a} strokeWidth={2} />
          </G>
        )}
      </Svg>
      <Animated.View
        style={{
          position: 'absolute',
          left: '26%',
          top: '28%',
          transform: [{ translateX: Animated.multiply(glide, 23) }],
        }}
      >
        <Svg width={44} height={24}>
          <Path
            d="M1 14Q8 9 14 15Q18 8 26 10M24 4Q30 1 33 5Q36 0 43 1"
            stroke={personal ? k : s}
            strokeWidth={2}
            fill="none"
          />
        </Svg>
      </Animated.View>
    </View>
  )
}
