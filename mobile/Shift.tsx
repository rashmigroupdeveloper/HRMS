import { useEffect, useRef, useState } from 'react'
import { Animated, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { ArrowUpRight, Fingerprint, LogIn, LogOut, MapPin, Repeat2 } from 'lucide-react-native'
import { fonts, ink } from './theme'
import { useFloat, Rise, Tap } from './Motion'
import { action, pad, scheduledEnd, scheduledStart, span, time, type Day } from './attendance'

type Props = {
  accent: string
  active: boolean
  now: () => number
  day: Day
  details: () => void
  punch: () => void
}

export function Shift({ accent, active, now, day, details, punch }: Props) {
  const [seconds, setSeconds] = useState(now)
  const [remaining, toggle] = useState(false)
  const { first, last, mobileSite, locked } = day
  const { width } = useWindowDimensions()
  const running = !!first && !last
  const fill = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const intro = Animated.timing(fill, { toValue: 1, duration: 860, delay: 120, useNativeDriver: true })
    intro.start()
    return () => intro.stop()
  }, [fill])
  const pulse = useFloat(1050, active && running)
  useEffect(() => {
    if (!active || last) return
    setSeconds(now())
    const timer = setInterval(() => setSeconds(now()), 1000)
    return () => clearInterval(timer)
  }, [now, active, last])
  const at = last?.at ?? seconds
  const duration = first ? Math.max(0, at - first.at) : 0
  const countdown = running && remaining && seconds < scheduledEnd
  const value = countdown ? scheduledEnd - seconds : duration
  const label = !first ? 'Shift starts' : countdown ? 'Until shift end' : last ? 'Punch span' : 'Since punch in'
  const progress = Math.max(0, Math.min(1, (at - scheduledStart) / (scheduledEnd - scheduledStart)))
  const ticks = width < 370 ? 39 : 51
  const current = Math.round(progress * (ticks - 1))
  const button = action(day)
  const color = running ? '#9EE3AD' : accent
  const Icon = button === 'Punch In' ? LogIn : button === 'Punch Out' ? LogOut : ArrowUpRight
  const Source = mobileSite ? MapPin : Fingerprint
  const readout = (
    <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
      <Text style={[s.clock, width < 375 && { fontSize: 31 }]}>{time(first ? value : scheduledStart)}</Text>
      {first && <Text style={s.seconds}>:{pad(value % 60)}</Text>}
    </View>
  )
  return (
    <View style={[s.surface, width < 360 && { paddingHorizontal: 14 }]}>
      <View style={s.line}>
        <View style={s.live}>
          <View style={s.dot}>
            <Animated.View
              style={{
                width: 15,
                height: 15,
                borderRadius: 8,
                backgroundColor: color,
                opacity: 0.19,
                transform: [{ scale: Animated.add(0.8, Animated.multiply(pulse, 0.43)) }],
              }}
            />
            <View style={{ position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
          </View>
          <Text style={s.status}>
            {locked ? 'Day locked' : last ? 'Punched out' : first ? 'Punched in' : 'Not punched in'}
          </Text>
        </View>
        <Tap label="Today’s attendance details" onPress={details}>
          <View style={s.arrow}>
            <Source size={14} color={accent} />
            <Text style={s.small}>{mobileSite?.name ?? 'Biometric'}</Text>
            <ArrowUpRight size={15} color="#E7E6DE" />
          </View>
        </Tap>
      </View>
      <View style={s.line}>
        {last && first ? (
          <Rise>
            <View style={[s.live, { gap: width < 370 ? 9 : 15 }]}>
              {[first, last].map((p, i) => (
                <View key={i}>
                  <Text style={s.small}>{i ? 'Punch Out' : 'Punch In'}</Text>
                  <Text style={[s.clock, { fontSize: width < 370 ? 23 : 29, letterSpacing: -1, lineHeight: 39 }]}>
                    {time(p.at)}
                  </Text>
                </View>
              ))}
            </View>
          </Rise>
        ) : (
          <Tap
            label={
              running && at < scheduledEnd
                ? countdown
                  ? 'Show elapsed time'
                  : 'Show time until shift ends'
                : 'Show punch details'
            }
            onPress={() => (running && at < scheduledEnd ? toggle(!remaining) : details)}
          >
            <Rise key={label}>
              <View>
                {readout}
                <View style={s.live}>
                  <Text style={s.small}>{label}</Text>
                  {running && at < scheduledEnd && <Repeat2 size={13} color={accent} />}
                </View>
              </View>
            </Rise>
          </Tap>
        )}
        <Tap onPress={button ? punch : details} label={button ?? 'View Attendance'}>
          <View style={[s.button, { backgroundColor: accent, paddingHorizontal: width < 365 ? 11 : 16 }]}>
            <Icon color={ink} size={16} strokeWidth={2.2} />
            <Text style={{ fontSize: 13, fontFamily: fonts.heavy, color: ink }}>{button ?? 'Details'}</Text>
          </View>
        </Tap>
      </View>
      <View
        style={s.rail}
        accessible
        accessibilityLabel={Math.round(progress * 100) + '% through scheduled shift'}
      >
        {Array.from({ length: ticks }, (_, i) => {
          const lit =
            !!first &&
            i <= current &&
            scheduledStart + (i / (ticks - 1)) * (scheduledEnd - scheduledStart) >= first.at
          return (
            <Animated.View
              key={i}
              style={{
                width: i === current ? 4 : 3,
                borderRadius: 3,
                backgroundColor: i === current ? '#fff' : lit ? accent : '#52534F',
                transform: [
                  {
                    scaleY: fill.interpolate({
                      inputRange: [
                        0,
                        (0.56 * i) / ticks + 0.01,
                        (0.56 * i) / ticks + 0.24,
                        (0.56 * i) / ticks + 0.43,
                      ],
                      outputRange: [0.18, 0.18, 1.22, 1],
                      extrapolate: 'clamp',
                    }),
                  },
                ],
                height: i === current ? 25 : i % 5 === 0 ? 17 : 10,
                opacity: i === current && running ? Animated.add(0.58, Animated.multiply(pulse, 0.42)) : 1,
              }}
            />
          )
        })}
      </View>
      <View style={s.line}>
        {last ? (
          <>
            <Text style={s.small}>
              Punch span <Text style={s.stamp}>{time(duration)}</Text>
            </Text>
            <Text style={[s.stamp, { color: accent }]}>Awaiting calculation</Text>
          </>
        ) : (
          <>
            <Text style={s.small}>
              {first ? 'Punch In  ' : 'Shift  '}
              <Text style={s.stamp}>{time(first?.at ?? scheduledStart)}</Text>
            </Text>
            <Text style={s.small}>
              Ends <Text style={s.stamp}>{time(scheduledEnd)}</Text>
            </Text>
            <Text style={[s.stamp, { color: accent }]}>
              {countdown
                ? span(duration - (duration % 60)) + ' elapsed'
                : at < scheduledEnd
                  ? span(scheduledEnd - at) + ' left'
                  : 'Shift ended'}
            </Text>
          </>
        )}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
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
  dot: { width: 15, height: 15, alignItems: 'center', justifyContent: 'center' },
  status: { color: 'white', fontSize: 14, fontFamily: fonts.bold },
  arrow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  small: { color: '#C1C2BE', fontFamily: fonts.regular, fontSize: 12 },
  stamp: { fontFamily: fonts.bold, color: 'white', fontSize: 12 },
  clock: {
    fontSize: 39,
    color: 'white',
    fontFamily: fonts.medium,
    letterSpacing: -2,
    lineHeight: 46,
    fontVariant: ['tabular-nums'],
  },
  seconds: {
    fontSize: 22,
    color: '#BABCB7',
    fontFamily: fonts.medium,
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  button: { borderRadius: 28, flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 46 },
  rail: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 30,
    marginTop: 9,
    marginBottom: 7,
  },
})
