import { View, Text } from 'react-native'
import Svg, { Path, Circle, Rect, G } from 'react-native-svg'
import { Tap, Rise } from './Motion'
import { fonts, tints, ink, type Tint } from './theme'
export const groups = [
  ['People', ['Directory', 'My department', 'Team leave']],
  ['Time off', ['Holidays', 'Overtime', 'Encashment']],
  ['Money', ['Loans', 'Deposits']],
  ['Work', ['Equipment', 'Sessions']],
] as const
export type Service = (typeof groups)[number][1][number]

export const defaults = ['Leave', 'Payslips', 'Attendance', 'Documents'] as const
export type MainAction = (typeof defaults)[number]
export type Shortcut = MainAction | Service
export function isMain(name: Shortcut): name is MainAction {
  return defaults.some((n) => n === name)
}

// Small illustrations share the selected landscape's ink, highlights and shadows.
export function Mini({
  name,
  tint,
  size = 46,
}: {
  name: Shortcut | 'Sick' | 'Casual'
  tint: Tint
  size?: number
}) {
  const [a, s, l, m, d, k] = tints[tint]
  const art = () => {
    switch (name) {
      case 'Leave':
        return (
          <>
            <Circle cx="38" cy="19" r="13" fill={a} />
            <Path d="M4 49Q26 31 58 44L48 52H8Z" fill={l} />
            <Path d="M21 46Q32 30 27 18" stroke={k} strokeWidth="4" fill="none" />
            <Path
              d="M28 20Q12 20 6 31Q6 14 22 15Q14 10 8 11Q20 2 28 14Q35 3 48 10Q36 11 33 16Q47 14 53 29Q38 19 32 21Q43 29 35 39Z"
              fill={d}
            />
            <Path d="M15 52H51M24 56H40" stroke={k} strokeWidth="2" />
          </>
        )
      case 'Payslips':
        return (
          <>
            <Rect x="7" y="13" width="45" height="38" rx="7" fill={k} />
            <G transform="rotate(-14 26 22)">
              <Rect x="14" y="9" width="33" height="23" rx="3" fill={l} />
              <Circle cx="31" cy="19" r="7" fill={d} />
            </G>
            <Path d="M7 20Q10 24 16 24H54V50Q54 55 47 55H14Q7 55 7 48Z" fill={d} />
            <Rect x="35" y="31" width="23" height="15" rx="7" fill={a} />
            <Circle cx="43" cy="38" r="3" fill={k} />
          </>
        )
      case 'Attendance':
      case 'Holidays':
        return (
          <>
            <Rect x="7" y="11" width="47" height="43" rx="9" fill={k} />
            <Rect x="7" y="8" width="47" height="42" rx="8" fill={a} />
            <Path d="M7 23H54V43Q54 50 47 50H14Q7 50 7 43Z" fill={s} />
            <Path d="M18 6V15M43 6V15" stroke={d} strokeWidth="5" strokeLinecap="round" />
            {name === 'Attendance' ? (
              <Path d="M20 36L27 42L41 29" stroke={k} strokeWidth="4" fill="none" strokeLinecap="round" />
            ) : (
              <Circle cx="31" cy="36" r="9" fill={m} />
            )}
          </>
        )
      case 'Documents':
        return (
          <>
            <Path d="M5 48V12H24L30 18H55V49Z" fill={k} />
            <G transform="rotate(7 33 28)">
              <Rect x="19" y="8" width="29" height="36" rx="3" fill={s} />
              <Path d="M25 15H42M25 21H38" stroke={m} strokeWidth="2" />
            </G>
            <Path d="M5 52L10 26H59L54 52Z" fill={l} />
            <Path d="M12 46H31" stroke={k} strokeWidth="3" />
          </>
        )
      case 'Equipment':
        return (
          <>
            <Rect x="8" y="10" width="48" height="36" rx="5" fill={k} />
            <Rect x="12" y="14" width="40" height="28" rx="2" fill={a} />
            <Circle cx="39" cy="23" r="6" fill="white" />
            <Path d="M12 38L25 22L38 36L45 30L52 39V42H12Z" fill={d} />
            <Path d="M1 47H63L56 54H8Z" fill={m} />
          </>
        )
      case 'Directory':
        return (
          <>
            {[44, 19].map((x, i) => (
              <G key={x}>
                <Circle cx={x} cy={i ? 22 : 18} r="11" fill={i ? m : a} />
                <Path d={i ? 'M2 55Q2 35 20 35T38 55Z' : 'M26 50Q26 31 44 31T62 50Z'} fill={i ? k : d} />
              </G>
            ))}
          </>
        )
      case 'My department':
        return (
          <>
            <Path d="M6 54V19H23V8H44V32H57V54Z" fill={d} />
            <Path d="M23 8H44V54H23Z" fill={l} />
            {[15, 25, 35].map((y) => (
              <Path key={y} d={'M29 ' + y + 'h9'} stroke={k} strokeWidth="4" />
            ))}
            <Path d="M2 55H62" stroke={k} strokeWidth="4" />
          </>
        )
      case 'Loans':
        return (
          <>
            <Path d="M12 24H51V54H12Z" fill={a} />
            <Path d="M3 26L31 4L60 26L55 31L31 13L8 31Z" fill={d} />
            <Path d="M20 54V35H32V54Z" fill={k} />
            <Circle cx="48" cy="46" r="12" fill={m} />
            <Circle cx="48" cy="46" r="7" stroke={s} strokeWidth="2" fill="none" />
          </>
        )
      case 'Encashment':
        return (
          <>
            {[48, 39, 30].map((y) => (
              <Rect key={y} x={6} y={y} width="33" height="8" rx="4" fill={d} />
            ))}
            <Circle cx="41" cy="25" r="18" fill={a} />
            <Path d="M34 16H49M34 22H49M37 16C49 16 47 28 35 28L44 36" stroke={k} strokeWidth="3" fill="none" />
          </>
        )
      case 'Team leave':
        return (
          <>
            <Circle cx="21" cy="20" r="12" fill={m} />
            <Path d="M3 55Q3 35 21 35T39 55Z" fill={k} />
            <Path d="M42 54V22" stroke={d} strokeWidth="4" />
            <Path d="M24 24Q42 -9 61 24Z" fill={a} />
            <Path d="M33 54H55" stroke={m} strokeWidth="4" />
          </>
        )
      case 'Sessions':
        return (
          <>
            <Rect x="11" y="4" width="32" height="55" rx="7" fill={k} />
            <Rect x="15" y="10" width="24" height="40" rx="4" fill={a} />
            <Path d="M29 28L44 23L59 28V39Q58 50 44 57Q29 50 29 39Z" fill={d} />
            <Path d="M36 38L42 44L52 33" stroke="white" strokeWidth="3" fill="none" />
          </>
        )
      case 'Deposits':
        return (
          <>
            <Path d="M5 22L32 5L59 22Z M6 48H58V55H6Z" fill={k} />
            <Path d="M14 24V46M32 24V46M50 24V46" stroke={m} strokeWidth="8" />
            <Circle cx="32" cy="16" r="4" fill={a} />
          </>
        )
      case 'Sick':
        return (
          <>
            <Rect x="17" y="7" width="30" height="20" rx="6" fill={k} />
            <Rect x="5" y="15" width="54" height="38" rx="9" fill={m} />
            <Path d="M32 23V45M21 34H43" stroke={s} strokeWidth="7" />
          </>
        )
      case 'Casual':
        return (
          <>
            <Circle cx="44" cy="15" r="11" fill={a} />
            <Path d="M3 50L22 11L43 50Z" fill={d} />
            <Path d="M22 11L45 20L60 50H43Z" fill={l} />
            <Path d="M11 50L22 29L33 50Z" fill={k} />
          </>
        )
      case 'Overtime':
        return (
          <>
            <Circle cx="32" cy="32" r="25" fill={k} />
            <Circle cx="32" cy="32" r="21" fill={a} />
            <Path d="M32 15V33L44 39" stroke={d} strokeWidth="4" fill="none" />
          </>
        )
    }
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {art()}
    </Svg>
  )
}
export function Shortcuts({
  names,
  tint,
  open,
  slot,
  measure,
}: {
  names: readonly Shortcut[]
  tint: Tint
  open: (name: Shortcut, i: number) => void
  slot?: number
  measure?: (name: string, v: React.ComponentRef<typeof View> | null) => void
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {names.map((name, i) => (
        <Tap
          key={i}
          label={slot === undefined ? name : 'Change shortcut ' + (i + 1) + ' ' + name}
          selected={slot === undefined ? undefined : slot === i}
          onPress={() => open(name, i)}
          style={{ flex: 1 }}
        >
          <Rise key={name}>
            <View style={{ alignItems: 'center', gap: 5 }}>
              <View
                ref={(v) => measure?.(name, v)}
                collapsable={false}
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 20,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: slot === i ? tints[tint][0] : 'white',
                  boxShadow: '0 3px 10px rgba(51,41,22,.075)',
                }}
              >
                <Mini name={name} tint={tint} size={42} />
              </View>
              <Text
                numberOfLines={2}
                adjustsFontSizeToFit
                style={{
                  fontFamily: fonts.bold,
                  fontSize: 12,
                  textAlign: 'center',
                  color: ink,
                  letterSpacing: -0.25,
                }}
              >
                {name}
              </Text>
            </View>
          </Rise>
        </Tap>
      ))}
    </View>
  )
}
