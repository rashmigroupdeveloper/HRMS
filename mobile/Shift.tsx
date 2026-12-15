import { Animated, StyleSheet, Text, View } from 'react-native'
import { ArrowUpRight, LogIn, LogOut } from 'lucide-react-native'
import { fonts, ink } from './theme'
import { useFloat, Rise, Tap } from './Motion'
import { action, time, type Day } from './attendance'

type Props = {
  accent: string
  active: boolean
  day: Day
  details: () => void
  punch: () => void
}

export function Shift({ accent, active, day, details, punch }: Props) {
  const { first, last, mobileSite, locked } = day
  return (
    <PunchTimes
      accent={accent}
      active={active}
      start={first ? time(first.at) : null}
      end={last ? time(last.at) : null}
      title={locked ? 'Day locked' : (mobileSite?.name ?? 'Attendance')}
      details={details}
      button={action(day)}
      punch={punch}
    />
  )
}

export function PunchTimes({
  accent,
  active,
  start,
  end,
  title,
  details,
  button,
  punch,
}: {
  accent: string
  active: boolean
  start: string | null
  end: string | null
  title: string
  details: () => void
  button: string | null
  punch: () => void
}) {
  const pulse = useFloat(1650, active && !!start && !end)
  const Icon = button === 'Punch In' ? LogIn : LogOut
  return (
    <View style={s.surface}>
      <Tap label="Today’s attendance details" onPress={details}>
        <View style={[s.line, { minHeight: 42 }]}>
          <View style={[s.live, { flex: 1 }]}>
            <Animated.View
              style={{
                height: 8,
                width: 8,
                borderRadius: 5,
                backgroundColor: accent,
                transform: [{ scale: Animated.add(1, Animated.multiply(0.34, pulse)) }],
              }}
            />
            <Text numberOfLines={1} style={[s.status, { flexShrink: 1 }]}>
              {title}
            </Text>
          </View>
          <ArrowUpRight size={18} color={accent} />
        </View>
      </Tap>
      <View style={[s.line, { paddingVertical: 7, borderTopWidth: 1, borderColor: '#383936', marginTop: 3 }]}>
        {[start, end].map((v, i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center', borderLeftWidth: i ? 1 : 0, borderColor: '#464744' }}>
            <Text style={s.small}>{i ? 'Punch Out' : 'Punch In'}</Text>
            <Rise key={v ?? 'none'}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  s.clock,
                  { color: v ? 'white' : '#AAAAA4', fontSize: 32, textAlign: 'center', letterSpacing: v ? -1 : 1 },
                ]}
              >
                {v ?? '--:--'}
              </Text>
            </Rise>
          </View>
        ))}
      </View>
      {button && (
        <Tap label={button} onPress={punch}>
          <View style={[s.button, { backgroundColor: accent, justifyContent: 'center', marginTop: 8 }]}>
            <Icon color={ink} size={17} />
            <Text style={s.statusBlack}>{button}</Text>
          </View>
        </Tap>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  statusBlack: { fontSize: 14, color: ink, fontFamily: fonts.bold },
  surface: {
    backgroundColor: '#212220',
    borderRadius: 29,
    paddingHorizontal: 20,
    paddingBottom: 17,
    paddingTop: 7,
    boxShadow: '0px 10px 18px rgba(61,43,20,0.13)',
  },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  status: { color: 'white', fontSize: 14, fontFamily: fonts.bold },
  small: { color: '#C1C2BE', fontFamily: fonts.medium, fontSize: 13 },
  clock: {
    fontSize: 39,
    color: 'white',
    fontFamily: fonts.medium,
    letterSpacing: -2,
    lineHeight: 46,
    fontVariant: ['tabular-nums'],
  },
  button: { borderRadius: 28, flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 46 },
})
