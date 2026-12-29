import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Animated, PanResponder, Linking, ScrollView, Text, View } from 'react-native'
import { ArrowUpRight, Headphones, Laptop, Mail, MapPin, Monitor, Network, Package, Smartphone, Users, Sun, TrainFront, Flower2, MoonStar, Plane, Sailboat, Trees, Wind, Factory } from 'lucide-react-native'
import { Rise, Tap, useFloat, PageSwap, useReduced, Turn, Unfold } from './Motion'
import { ui as s } from './Workspace'
import { Celebration, Emblem } from './Festival'

import { Hardware, Panorama } from './Artwork'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import type { Item } from './Services'
import { Reporting, type OrgRead } from './Reporting'

const marks = {
  Marigold: Sun,
  Apricot: TrainFront,
  Rose: Flower2,
  Iris: MoonStar,
  Sky: Plane,
  Lagoon: Sailboat,
  Jade: Trees,
  Lime: Wind,
  Rashmi: Factory,
}
const backgrounds = ['#ffe6cf', '#e3def9', '#d9efdf', '#ffdfdf', '#d8ebff']
const initials = (v: string) =>
  v
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0])
    .join('')
type Props = { items: Item[]; tint: Tint; active: boolean }
function Badge({ item, tint }: { item: Item; tint: Tint }) {
  const seed = Array.from(item.title).reduce((n, c) => n + c.charCodeAt(0), 0)
  const Mark = marks[tint]
  return (
    <View
      style={{
        width: 49,
        height: 49,
        borderRadius: seed % 2 ? 25 : 17,
        backgroundColor: seed % 3 ? backgrounds[seed % 5] : tints[tint][1],
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <Text style={[s.title, { fontSize: 17 }]}>{initials(item.title)}</Text>
      <View
        style={{
          position: 'absolute',
          bottom: -2,
          right: -3,
          padding: 3,
          borderRadius: 12,
          backgroundColor: ink,
        }}
      >
        <Mark size={11} color={tints[tint][0]} />
      </View>
    </View>
  )
}
export function People({
  items,
  tint,
  active,
  department,
  total,
  org,
}: { department: boolean; total: number; org: OrgRead } & Props) {
  const [selected, choose] = useState(-1)
  const [structure, show] = useState(false)
  const pick = (i: number) => {
    choose(i)
    show(false)
  }
  const [place, filter] = useState('')
  const [accent, soft, , , deep] = tints[tint]
  const sites = new Map<string, number>()
  items.forEach((i) => {
    if (i.site) sites.set(i.site, 1 + (sites.get(i.site) ?? 0))
  })
  const shown = place ? items.filter((i) => i.site === place) : items
  const pulse = useFloat(2300, active)
  const positions = Array.from(sites.entries()).sort((a, b) => b[1] - a[1])
  const heading = department ? Array.from(new Set(items.map((i) => i.unit).filter(Boolean))).join(' · ') : ''
  const Mark = marks[tint]
  return (
    <>
      {department ? (
        <View style={[s.card, { backgroundColor: ink, overflow: 'hidden', gap: 17 }]}>
          <View style={s.row}>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={[s.body, { color: accent }]} numberOfLines={2}>
                {heading || 'My department'}
              </Text>
              <Text style={[s.big, { color: 'white' }]}>
                {total} {total === 1 ? 'person' : 'people'}
              </Text>
              <Text style={[s.label, { color: '#D4D5CD' }]}>
                {sites.size} {sites.size === 1 ? 'work location' : 'work locations'}
              </Text>
            </View>
            <View style={{ width: 111, flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
              {Array.from({ length: 48 }, (_, i) => {
                const lit = i < Math.round((48 * shown.length) / Math.max(1, total))
                return (
                  <Animated.View
                    key={i}
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: 5,
                      backgroundColor: lit ? accent : '#434440',
                      opacity: lit
                        ? pulse.interpolate({ inputRange: [0, 1], outputRange: i % 3 ? [0.65, 1] : [1, 0.55] })
                        : 1,
                    }}
                  />
                )
              })}
            </View>
          </View>
          {positions.length > 0 && (
            <View style={{ gap: 9 }}>
              {positions.slice(0, 4).map(([site, n]) => (
                <Tap
                  key={site}
                  label={'Filter ' + site}
                  onPress={() => {
                    filter(place === site ? '' : site)
                    pick(-1)
                  }}
                >
                  <View style={{ gap: 6, paddingVertical: 4 }}>
                    <View style={s.row}>
                      <Text style={[s.label, { color: 'white', flex: 1 }]}>{site}</Text>
                      <Text style={[s.body, { color: accent }]}>{n}</Text>
                    </View>
                    <View style={{ backgroundColor: '#424340', height: 7, borderRadius: 5 }}>
                      <View
                        style={{
                          width: `${(100 * n) / total}%`,
                          height: 7,
                          borderRadius: 5,
                          backgroundColor: !place || place === site ? accent : muted,
                        }}
                      />
                    </View>
                  </View>
                </Tap>
              ))}
            </View>
          )}
        </View>
      ) : (
        <View style={[s.card, { backgroundColor: soft, overflow: 'hidden' }]}>
          <Panorama tint={tint} active={active} subject="people" />
          <View style={[s.inline, { maxWidth: '61%' }]}>
            <Mark size={18} color={deep} />
            <Text style={[s.body, { color: deep }]}>People finder</Text>
          </View>
          <Text style={[s.big, { width: '60%' }]} numberOfLines={1} adjustsFontSizeToFit>
            {total} {total === 1 ? 'colleague' : 'colleagues'}
          </Text>
        </View>
      )}
      {department && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
          {['', ...positions.map(([site]) => site)].map((site) => (
            <Tap
              key={site}
              label={site || 'All locations'}
              selected={place === site}
              onPress={() => {
                filter(site)
                pick(-1)
              }}
            >
              <View style={[s.button, { backgroundColor: place === site ? accent : 'white' }]}>
                <MapPin size={15} color={ink} />
                <Text style={s.body}>{site || 'All locations'}</Text>
              </View>
            </Tap>
          ))}
        </ScrollView>
      )}
      {!shown.length && <Text style={s.body}>No matching people.</Text>}
      <Rise key={place || 'all'}>
        <View style={{ gap: 13 }}>
          {shown.map((r, i) => {
            const expanded = selected === i
            return (
              <Rise key={r.detail + i} delay={Math.min(i, 5) * 45}>
                <View style={[s.card, { padding: 14, backgroundColor: expanded ? soft : 'white' }]}>
                  <Tap label={r.title} expanded={expanded} onPress={() => pick(expanded ? -1 : i)}>
                    <View style={[s.inline, { gap: 13 }]}>
                      <Badge item={r} tint={tint} />
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={[s.title, { fontSize: 16 }]}>{r.title}</Text>
                        <Text style={s.label}>{[r.role, r.unit].filter(Boolean).join(' · ') || r.detail}</Text>
                      </View>
                      <Turn open={expanded} size={16} />
                    </View>
                  </Tap>
                  <Unfold open={expanded}>
                      <View style={{ gap: 10, paddingTop: 10, borderTopWidth: 1, borderColor: '#00000014' }}>
                        <Text selectable style={s.body}>
                          {r.detail}
                        </Text>
                        {r.manager && (
                          <View style={s.inline}>
                            <Users size={16} color={ink} />
                            <Text style={[s.label, { flex: 1 }]}>Reports to {r.manager}</Text>
                          </View>
                        )}
                        {!department && r.site && (
                          <View style={s.inline}>
                            <MapPin size={16} color={ink} />
                            <Text style={[s.label, { flex: 1 }]}>Works at {r.site}</Text>
                          </View>
                        )}
                        {(r.joined || !!r.reports) && (
                          <Text style={s.label}>
                            {[r.joined && 'Joined ' + r.joined, r.reports && r.reports + (r.reports === 1 ? ' direct report' : ' direct reports')]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        )}
                        {r.email && (
                          <Tap
                            label={'Email ' + r.title}
                            onPress={() =>
                              Linking.openURL('mailto:' + encodeURIComponent(r.email!)).catch(() =>
                                Alert.alert('Mail app unavailable'),
                              )
                            }
                          >
                            <View style={[s.button, { backgroundColor: ink }]}>
                              <Mail size={15} color={accent} />
                              <Text numberOfLines={1} style={[s.label, { color: 'white', flexShrink: 1 }]}>
                                {r.email}
                              </Text>
                              <ArrowUpRight size={15} color={accent} />
                            </View>
                          </Tap>
                        )}
                        {r.code &&
                          (structure && expanded ? (
                            <Reporting start={r.code} org={org} tint={tint} />
                          ) : (
                            <Tap
                              label={'Reporting structure of ' + r.title}
                              onPress={() => {
                                org.ask()
                                show(true)
                              }}
                            >
                              <View style={[s.button, { backgroundColor: 'white' }]}>
                                <Network size={16} color={ink} />
                                <Text style={s.body}>Reporting structure</Text>
                              </View>
                            </Tap>
                          ))}
                      </View>
                  </Unfold>
                </View>
              </Rise>
            )
          })}
        </View>
      </Rise>
    </>
  )
}

export function Holidays({ items, tint, active, today }: Props & { today: Date }) {
  const [mode, select] = useState(0)
  const [chosen, choose] = useState<Item>()
  const [accent, soft] = tints[tint]
  const sorted = [...items].sort((a, b) => a.date!.getTime() - b.date!.getTime())
  const upcoming = sorted.filter((i) => i.date! >= today)
  const shown = mode === 1 ? upcoming : mode === 2 ? sorted.filter((v) => v.optional) : sorted
  const next =
    chosen && shown.includes(chosen) ? chosen : (shown.find((v) => v.date! >= today) ?? shown[shown.length - 1])
  const days = next ? Math.round((+next.date! - +today) / 86400000) : 0
  const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' })
  return (
    <>
      <View style={{ overflow: 'hidden', borderRadius: 28, backgroundColor: ink }}>
        <View style={{ height: 175, backgroundColor: tints[tint][5], justifyContent: 'center', paddingLeft: 18 }}>
          <Rise key={next?.title}>
            <View style={{ width: '47%', gap: 6 }}>
              <Text style={[s.label, { color: accent }]}>
                {!next
                  ? 'Holiday calendar'
                  : days < 0
                    ? 'Past holiday'
                    : next === upcoming[0]
                      ? 'Next holiday'
                      : 'Selected holiday'}
              </Text>
              <Text style={[s.big, { color: 'white' }]} adjustsFontSizeToFit numberOfLines={1}>
                {!next
                  ? '—'
                  : days < 0
                    ? fmt(next.date!, { day: 'numeric', month: 'short' })
                    : days === 0
                      ? 'Today'
                      : days === 1
                        ? 'Tomorrow'
                        : days + ' days'}
              </Text>
            </View>
          </Rise>
          <Celebration name={next?.title ?? ''} tint={tint} active={active} />
        </View>
        <View
          style={{ borderTopWidth: 1, borderStyle: 'dashed', borderColor: '#FFFFFF88', marginHorizontal: 16 }}
        />
        {[-1, 1].map((side) => (
          <View
            key={side}
            style={{
              position: 'absolute',
              top: 166,
              ...(side < 0 ? { left: -9 } : { right: -9 }),
              width: 18,
              height: 18,
              borderRadius: 10,
              backgroundColor: paper,
            }}
          />
        ))}
        <View style={{ padding: 19, gap: 6 }}>
          <Text style={[s.title, { color: 'white' }]}>{next?.title ?? 'No holidays in this view'}</Text>
          {next && (
            <Text style={[s.body, { color: accent }]}>
              {fmt(next.date!, { weekday: 'long', day: 'numeric', month: 'long' })} · {next.detail}
            </Text>
          )}
        </View>
      </View>
      <View style={s.row}>
        {['All', 'Upcoming', 'Optional'].map((v, i) => (
          <Tap
            key={v}
            label={v}
            selected={i === mode}
            style={{ flex: 1 }}
            onPress={() => {
              choose(undefined)
              select(i)
            }}
          >
            <View style={[s.button, { paddingHorizontal: 2, backgroundColor: i === mode ? accent : 'white' }]}>
              <Text style={s.label}>{v}</Text>
            </View>
          </Tap>
        ))}
      </View>
      <Rise key={mode}>
        <View style={s.card}>
          {!shown.length && <Text style={s.label}>No holidays in this view.</Text>}
          {shown.map((v, i) => (
            <Tap key={i} label={v.title} selected={v === next} onPress={() => choose(v)}>
              <View style={[s.inline, { gap: 14, opacity: v.date! < today && v !== next ? 0.72 : 1 }]}>
                <View
                  style={{
                    width: 56,
                    borderRadius: 17,
                    paddingVertical: 8,
                    alignItems: 'center',
                    backgroundColor: v === next ? accent : soft,
                  }}
                >
                  <Text style={s.label}>{fmt(v.date!, { month: 'short' }).toUpperCase()}</Text>
                  <Text style={s.title}>{v.date!.getUTCDate()}</Text>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.body}>{v.title}</Text>
                  <Text style={s.label}>
                    {fmt(v.date!, { weekday: 'long' })} · {v.detail}
                  </Text>
                </View>
                <Emblem tint={tint} name={v.title} />
              </View>
            </Tap>
          ))}
        </View>
      </Rise>
    </>
  )
}

function device(v: string) {
  return /laptop|notebook|macbook/i.test(v)
    ? Laptop
    : /phone|mobile/i.test(v)
      ? Smartphone
      : /monitor|display/i.test(v)
        ? Monitor
        : /headset|headphone/i.test(v)
          ? Headphones
          : Package
}
export function Equipment({
  initial,
  items,
  tint,
  active,
  action,
  onSwitch,
}: Props & { initial?: string; onSwitch: () => void; action: (r: Item, i: number) => ReactNode }) {
  const match = items.findIndex((v) =>
    initial === 'laptop'
      ? device(v.title) === Laptop && v.state === 'With you'
      : v.title.toLowerCase().includes(initial ?? ''),
  )
  const [selected, select] = useState(() => Math.max(0, match))
  const [serial, reveal] = useState(false)
  const [inspect, zoom] = useState(false)
  useEffect(() => {
    if (!active) reveal(false)
    if (serial) {
      const id = setTimeout(() => reveal(false), 12000)
      return () => clearTimeout(id)
    }
  }, [serial, active])

  const index = items[selected] ? selected : 0

  const [accent, soft, , , deep] = tints[tint]
  const lift = useFloat(2550, active)
  const reduced = useReduced()
  const drag = useRef(new Animated.Value(0)).current
  const detail = useRef(new Animated.Value(1)).current
  useEffect(() => {
    const toValue = inspect ? 1.25 : 1
    if (reduced) return detail.setValue(toValue)
    const motion = Animated.spring(detail, {
      toValue,
      stiffness: 225,
      damping: 24,
      mass: 1,
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [detail, inspect, reduced])
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const positions = useRef<number[]>([])
  function switchTo(i: number) {
    if (i < 0 || i >= items.length || i === index) return
    onSwitch()
    reveal(false)
    zoom(false)
    select(i)
    strip.current?.scrollTo({ x: Math.max(0, (positions.current[i] ?? 0) - 36), animated: !reduced })
  }
  function settle() {
    if (reduced) drag.setValue(0)
    else
      Animated.spring(drag, { toValue: 0, damping: 24, stiffness: 300, mass: 0.9, useNativeDriver: true }).start()
  }
  const gesture = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) =>
      items.length > 1 && Math.abs(g.dx) > 10 && Math.abs(g.dx) > 2 * Math.abs(g.dy),
    onPanResponderMove: (_, g) => {
      if (!reduced) drag.setValue(Math.max(-64, Math.min(64, g.dx * 0.4)))
    },
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) > 48 || Math.abs(g.vx) > 0.45) switchTo(index + (g.dx < 0 ? 1 : -1))
      settle()
    },
    onPanResponderTerminate: settle,
  })
  const item = items[index] ?? items[0]
  if (!item)
    return (
      <View style={s.card}>
        <Package color={deep} size={40} />
        <Text style={s.title}>No equipment issued</Text>
      </View>
    )
  const Icon = device(item.title)
  return (
    <>
      {initial && match < 0 && (
        <Text style={s.body}>No current laptop found. Showing your equipment history.</Text>
      )}
      <View style={[s.card, { backgroundColor: ink, overflow: 'hidden', padding: 20 }]}>
        <View style={s.row}>
          <Text style={[s.body, { color: accent }]}>{item.state}</Text>
          <Text style={[s.label, { color: 'white' }]}>
            {index + 1} / {items.length}
          </Text>
        </View>
        <Animated.View {...gesture.panHandlers} style={{ overflow: 'hidden', transform: [{ translateX: drag }] }}>
          <PageSwap page={index}>
            <Tap label={inspect ? 'Close device detail' : 'Inspect device'} onPress={() => zoom(!inspect)}>
              <Animated.View
                style={{
                  height: 204,
                  transform: [{ translateY: Animated.multiply(lift, -5) }, { scale: detail }],
                }}
              >
                <Hardware
                  tint={tint}
                  kind={
                    Icon === Laptop
                      ? 'laptop'
                      : Icon === Smartphone
                        ? 'phone'
                        : Icon === Monitor
                          ? 'monitor'
                          : Icon === Headphones
                            ? 'audio'
                            : 'box'
                  }
                />
              </Animated.View>
            </Tap>
            <Text style={[s.title, { color: 'white', textAlign: 'center' }]}>{item.title}</Text>
            <Text style={[s.label, { color: accent, textAlign: 'center' }]}>
              {inspect ? 'Tap to zoom out' : 'Tap to inspect'}
              {items.length > 1 ? ' · Swipe to change' : ''}
            </Text>
          </PageSwap>
        </Animated.View>
        {items.length > 1 && (
          <View style={{ flexDirection: 'row', alignSelf: 'center', gap: 5 }}>
            {items.slice(Math.max(0, index - 4), index + 5).map((v, i) => (
              <View
                key={i}
                style={{
                  height: 4,
                  borderRadius: 4,
                  width: v === item ? 22 : 6,
                  backgroundColor: v === item ? accent : '#777871',
                }}
              />
            ))}
          </View>
        )}
      </View>
      <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 9 }}>
        {items.map((v, i) => {
          const Glyph = device(v.title)
          return (
            <View
              key={i}
              onLayout={(e) => {
                positions.current[i] = e.nativeEvent.layout.x
              }}
            >
              <Tap label={v.title} selected={i === index} onPress={() => switchTo(i)}>
                <View style={[s.button, { backgroundColor: index === i ? accent : 'white' }]}>
                  <Glyph size={18} color={ink} />
                  <Text style={s.label}>{v.title.split(' · ')[0]}</Text>
                </View>
              </Tap>
            </View>
          )
        })}
      </ScrollView>
      <Rise key={item.title}>
        <View style={s.card}>
          <View style={s.row}>
            <Text style={s.title}>Issue receipt</Text>
            <Text style={[s.body, { color: deep }]}>{item.condition}</Text>
          </View>
          {!!item.serial && (
            <Tap label={serial ? 'Hide serial number' : 'Reveal serial number'} onPress={() => reveal(!serial)}>
              <View style={[s.row, { backgroundColor: paper, padding: 13, borderRadius: 15 }]}>
                <Text style={s.label}>Serial number</Text>
                <Text style={[s.body, { flexShrink: 1 }]}>{serial && active ? item.serial : 'Tap to reveal'}</Text>
              </View>
            </Tap>
          )}
          {!!item.warranty && (
            <View style={s.row}>
              <Text style={s.label}>Warranty until</Text>
              <Text style={s.body}>{item.warranty}</Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {Array.from({ length: 28 }, (_, i) => (
              <View key={i} style={{ height: 1, flex: 1, backgroundColor: '#DEDAD2' }} />
            ))}
          </View>
          {item.detail.split(' · ').map((line, i) => (
            <Text
              key={i}
              style={[
                s.body,
                { backgroundColor: i === 0 ? soft : 'white', padding: i === 0 ? 11 : 0, borderRadius: 14 },
              ]}
            >
              {line}
            </Text>
          ))}
          {action(item, index)}
        </View>
      </Rise>
    </>
  )
}

export function TeamLeave({ items, period, today, tint }: Props & { period: Date; today: Date }) {
  const [day, pick] = useState(0)
  const [status, filter] = useState('All')
  const [accent, soft, , , deep, dark] = tints[tint]
  const count = new Date(Date.UTC(period.getUTCFullYear(), period.getUTCMonth() + 1, 0)).getUTCDate()
  const offset = (period.getUTCDay() + 6) % 7
  const month = period.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
  const rows = items.filter((v) => status === 'All' || status === v.state).sort((a, b) => +a.date! - +b.date!)
  const dates = Array.from({ length: count }, (_, i) => {
    const time = +period + i * 86400000
    const entries = rows.filter((v) => +v.date! <= time && +v.end! >= time)
    return {
      entries,
      approved: entries.some((v) => v.state === 'Approved'),
      pending: entries.some((v) => v.state === 'Pending'),
      isToday: time === +today,
    }
  })
  const shown = day ? dates[day - 1].entries : rows
  return (
    <>
      <View style={[s.card, { backgroundColor: dark, padding: 13, gap: 9 }]}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {'MTWTFSS'.split('').map((v, i) => (
            <Text
              key={i}
              style={[s.label, { width: '14.285%', textAlign: 'center', color: accent, paddingVertical: 8 }]}
            >
              {v}
            </Text>
          ))}
          {Array.from({ length: offset }, (_, i) => (
            <View key={'blank' + i} style={{ width: '14.285%' }} />
          ))}
          {dates.map(({ entries, approved, pending, isToday }, i) => {
            const selected = day === i + 1
            return (
              <Tap
                key={i}
                label={i + 1 + ' ' + month + ', ' + entries.length + ' requests'}
                selected={selected}
                style={{ width: '14.285%' }}
                onPress={() => pick(selected ? 0 : i + 1)}
              >
                <View
                  style={{
                    height: 44,
                    margin: 1,
                    borderRadius: 14,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: selected ? accent : approved ? '#FFFFFF22' : 'transparent',
                    borderWidth: 1,
                    borderColor: isToday ? accent : 'transparent',
                  }}
                >
                  <Text style={[s.body, { color: selected ? ink : 'white' }]}>{i + 1}</Text>
                  <View style={{ height: 7, flexDirection: 'row', gap: 3, alignItems: 'center' }}>
                    {approved && (
                      <View
                        style={{
                          width: 12,
                          height: 4,
                          borderRadius: 3,
                          backgroundColor: selected ? ink : accent,
                        }}
                      />
                    )}
                    {pending && (
                      <View
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 4,
                          borderWidth: 1,
                          borderColor: selected ? ink : 'white',
                        }}
                      />
                    )}
                  </View>
                </View>
              </Tap>
            )
          })}
        </View>
        <View style={[s.inline, { justifyContent: 'center', gap: 16, paddingBottom: 5 }]}>
          <Text style={[s.label, { color: accent }]}>━ Approved</Text>
          <Text style={[s.label, { color: 'white' }]}>○ Pending</Text>
        </View>
      </View>
      <View style={s.row}>
        {['All', 'Approved', 'Pending'].map((v) => (
          <Tap key={v} label={v} selected={status === v} onPress={() => filter(v)} style={{ flex: 1 }}>
            <View style={[s.button, { paddingHorizontal: 1, backgroundColor: status === v ? accent : 'white' }]}>
              <Text style={s.body}>{v}</Text>
            </View>
          </Tap>
        ))}
      </View>
      <View style={s.row}>
        <Text style={s.title}>
          {day ? day + ' ' + month : 'All dates'} · {shown.length} {shown.length === 1 ? 'request' : 'requests'}
        </Text>
        {!!day && (
          <Tap label="Show all dates" onPress={() => pick(0)}>
            <View style={[s.button, { backgroundColor: soft }]}>
              <Text style={[s.body, { color: deep }]}>All dates</Text>
            </View>
          </Tap>
        )}
      </View>
      <Rise key={day + status}>
        <View style={s.card}>
          {!shown.length && <Text style={s.body}>No matching leave requests.</Text>}
          {shown.map((v, i) => (
            <View key={i} style={[s.inline, i > 0 && s.rule]}>
              <Badge item={v} tint={tint} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.body}>{v.title}</Text>
                <Text style={s.label}>{v.detail}</Text>
                <Text style={[s.label, { color: deep }]}>
                  {v.state === 'Pending' ? '○  Pending approval' : '✓  Approved'}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </Rise>
    </>
  )
}
