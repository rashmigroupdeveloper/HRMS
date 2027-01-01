import Svg, { Circle, Path } from 'react-native-svg'
import { useState, useEffect, useRef } from 'react'
import { useHomeLayout } from './layout'
import { Easing, Animated, useWindowDimensions, StyleSheet, Text, View } from 'react-native'
import { ArrowUpRight, LogIn, LogOut } from 'lucide-react-native'
import { fonts, ink } from './theme'
import { useFloat, Rise, touchSize, Tap, useReduced } from './Motion'
import { action, time, span, scheduledStart, scheduledEnd, sampleNow, type Day } from './attendance'

type Schedule = { from: number; to: number; start: string; end: string }
function ShiftTrack({ plan, accent, active }: { plan: Schedule; accent: string; active: boolean }) {
  const reduced = useReduced()
  const [remaining, toggle] = useState(false)
  const [now, tick] = useState(Date.now)
  const position = useRef(new Animated.Value(0)).current
  const [width, size] = useState(0)
  const fraction = Math.max(0, Math.min(1, (now - plan.from) / (plan.to - plan.from)))
  useEffect(() => {
    if (!active) return
    tick(Date.now())
    const timer = setInterval(() => tick(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [active])
  useEffect(() => {
    if (reduced || !active) return position.setValue(fraction)
    const motion = Animated.timing(position, {
      toValue: fraction,
      duration: 610,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [fraction, active, reduced, position])
  const countdown =
    now < plan.from
      ? span((plan.from - now) / 1000) + ' until start'
      : now < plan.to
        ? span((plan.to - now) / 1000) + ' until end'
        : 'Schedule ended'
  return (
    <Tap label={remaining ? 'Show scheduled hours' : 'Show shift countdown'} onPress={() => toggle(!remaining)}>
      <View style={{ gap: 6, minHeight: touchSize, justifyContent: 'center' }}>
        <View style={s.line}>
          <Text style={[s.small, { fontSize: 12 }]}>Scheduled shift</Text>
          <Rise key={String(remaining)}>
            <Animated.Text style={[s.small, { fontSize: 12, color: accent }]}>
              {remaining ? countdown : plan.start + ' – ' + plan.end}
            </Animated.Text>
          </Rise>
        </View>
        <View
          style={{ height: 12, justifyContent: 'center', marginHorizontal: 5 }}
          onLayout={(e) => size(e.nativeEvent.layout.width)}
        >
          <View style={{ height: 4, borderRadius: 3, overflow: 'hidden', backgroundColor: '#4A4B47' }}>
            <Animated.View
              style={{
                height: 4,
                borderRadius: 3,
                backgroundColor: accent,
                transform: [
                  { translateX: position.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) },
                ],
              }}
            />
          </View>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}
          >
            {Array.from({ length: 13 }, (_, i) => (
              <View key={i} style={{ width: 1, height: i % 3 ? 4 : 6, backgroundColor: ink }} />
            ))}
          </View>
          <Animated.View
            style={{
              position: 'absolute',
              left: -5,
              height: 10,
              width: 10,
              borderRadius: 6,
              backgroundColor: accent,
              borderWidth: 2,
              borderColor: 'white',
              transform: [{ translateX: Animated.multiply(position, width) }],
            }}
          />
        </View>
      </View>
    </Tap>
  )
}

type Props = {
  origin: number
  accent: string
  active: boolean
  day: Day
  details: () => void
  punch: () => void
}

export function Shift({ origin, accent, active, day, details, punch }: Props) {
  const { first, last, mobileSite, locked } = day
  return (
    <PunchTimes
      plan={{
        from: origin + 1000 * (scheduledStart - sampleNow),
        to: origin + 1000 * (scheduledEnd - sampleNow),
        start: time(scheduledStart),
        end: time(scheduledEnd),
      }}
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

function ClockFace({ value, accent }: { value: string | null; accent: string }) {
  const match = value?.match(/^(\d{1,2}):(\d\d)/)
  const hour = Number(match?.[1]),
    minute = Number(match?.[2])
  return (
    <Svg width={37} height={37} viewBox="0 0 40 40">
      <Circle cx="20" cy="20" r="18" fill={match ? accent : '#393A38'} />
      {Array.from({ length: 12 }, (_, n) => (
        <Path
          key={n}
          d={n % 3 ? 'M20 4V5' : 'M20 4V7'}
          stroke={match ? ink : '#92958F'}
          strokeWidth={n % 3 ? 1 : 1.8}
          transform={'rotate(' + 30 * n + ' 20 20)'}
        />
      ))}
      {match && (
        <>
          <Path
            d="M20 20V11"
            stroke={ink}
            strokeWidth="3"
            strokeLinecap="round"
            transform={'rotate(' + (hour * 30 + minute / 2) + ' 20 20)'}
          />
          <Path
            d="M20 20V7"
            stroke={ink}
            strokeWidth="1.8"
            strokeLinecap="round"
            transform={'rotate(' + minute * 6 + ' 20 20)'}
          />
        </>
      )}
      <Circle cx="20" cy="20" r="2" fill={match ? ink : '#92958F'} />
    </Svg>
  )
}

export function PunchTimes({
  plan,
  accent,
  active,
  start,
  end,
  title,
  details,
  button,
  punch,
}: {
  plan?: Schedule
  accent: string
  active: boolean
  start: string | null
  end: string | null
  title: string
  details: () => void
  button: string | null
  punch: () => void
}) {
  const { fontScale } = useWindowDimensions()
  const { columns } = useHomeLayout()
  const wide = columns[0] >= 325 && fontScale <= 1.18
  const pulse = useFloat(1650, active && !!start && !end)
  const Icon = button === 'Punch In' ? LogIn : LogOut
  return (
    <View style={s.surface}>
      <Tap label="Today’s attendance details" onPress={details}>
        <View style={[s.line, { minHeight: touchSize }]}>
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
      <View style={[s.line, { paddingVertical: 7, marginTop: 0 }]}>
        {[start, end].map((v, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              alignItems: 'center',
              flexDirection: 'row',
              justifyContent: 'center',
              gap: 8,
              borderLeftWidth: i ? 1 : 0,
              borderColor: '#464744',
            }}
          >
            {wide && (
              <Rise key={i + String(v)}>
                <ClockFace value={v} accent={accent} />
              </Rise>
            )}
            <View style={{ alignItems: wide ? 'flex-start' : 'center', flexShrink: 1 }}>
              <Text style={s.small}>{i ? 'Punch Out' : 'Punch In'}</Text>
              <Rise key={v ?? 'none'}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    s.clock,
                    {
                      color: v ? 'white' : '#AAAAA4',
                      fontSize: 29,
                      textAlign: 'center',
                      letterSpacing: v ? -1 : 1,
                    },
                  ]}
                >
                  {v ?? '--:--'}
                </Text>
              </Rise>
            </View>
          </View>
        ))}
      </View>
      {plan && plan.to > plan.from && <ShiftTrack plan={plan} active={active} accent={accent} />}
      {button && (
        <Tap label={button} onPress={punch}>
          <Animated.View style={[s.button, { backgroundColor: accent, justifyContent: 'center', marginTop: 8 }]}>
            <Icon color={ink} size={17} />
            <Text style={s.statusBlack}>{button}</Text>
          </Animated.View>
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
    paddingBottom: 12,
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
    lineHeight: 40,
    fontVariant: ['tabular-nums'],
  },
  button: { borderRadius: 28, flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: Math.max(46, touchSize) },
})
