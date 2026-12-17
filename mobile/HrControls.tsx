import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Animated, Modal, ScrollView, Text, TextInput, View } from 'react-native'
import Svg, { Circle, G, Path, Rect } from 'react-native-svg'
import { Check, ChevronDown, Eye, EyeOff } from 'lucide-react-native'
import { type Me } from './hrms'
import { type Access, Action, editable, verify } from './RoleAccess'
import { type LiveData, Bar } from './Live'
import { Tap, Rise, feedback, useFloat, useReduced } from './Motion'
import { tints, ink, paper, muted, type Tint } from './theme'
import { ui } from './Workspace'

export type Desk = {
  access?: Access
  live?: LiveData
  tint: Tint
  guard: RefObject<null | (() => void)>
  top: () => void
  close: () => void
}
export type Person = Awaited<ReturnType<Access['client']['candidates']['get']>>
export function covers(
  me: Me,
  area: 'ONBOARDING' | 'MEDICAL',
  level: 'READ' | 'WRITE',
  place: { companyId: number; plantId?: number; departmentId?: number | null },
) {
  const grants = me.dataAccess[area]?.[level]
  return (
    grants === 'ALL' ||
    !!grants?.some(
      (g) =>
        (g.companyId === null || g.companyId === place.companyId) &&
        (place.plantId === undefined || g.plantId === null || g.plantId === place.plantId) &&
        (place.departmentId === undefined || g.departmentId === null || g.departmentId === place.departmentId),
    )
  )
}
export const medical = (me: Me, c: Person, level: 'READ' | 'WRITE') =>
  covers(me, 'MEDICAL', level, {
    companyId: c.company.id,
    plantId: c.plant.id,
    departmentId: c.department?.id ?? null,
  })
export async function current(access: Access, c: Person, health = false) {
  const me = await verify(access)
  const fresh = await access.client.candidates.get({ id: c.id })
  if (
    !editable(me, fresh) ||
    fresh.status !== c.status ||
    +fresh.updatedAt !== +c.updatedAt ||
    (health && !medical(me, fresh, 'WRITE'))
  )
    throw Error('This record or your access changed. Reopen the candidate.')
}
type Question = { title: string; detail: string; save: () => Promise<void> }
export function useEditor(
  { access, live, guard, close }: Desk,
  dirty: boolean,
  back?: () => void,
  resume?: () => Promise<boolean>,
  draftBusy = false,
) {
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [question, ask] = useState<Question>()
  const lock = useRef(false)
  function exit() {
    if (lock.current || draftBusy) return
    if (question) return ask(undefined)
    if (!dirty) return (back ?? close)()
    ask({
      title: 'Discard changes?',
      detail: 'Your unsaved edits will be lost.',
      save: async () => {
        ;(back ?? close)()
      },
    })
  }
  useLayoutEffect(() => {
    guard.current = exit
    return () => {
      if (guard.current === exit) guard.current = null
    }
  })
  useLayoutEffect(() => {
    if (!live || !access || (!dirty && !busy && !draftBusy)) return
    live.resumeJoining.current = resume ?? (async () => (await verify(access)).access.ONBOARDING === 'WRITE')
    return () => {
      live.resumeJoining.current = null
    }
  })
  async function run(task: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    wait(true)
    fail('')
    ask(undefined)
    try {
      await task()
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save. Check the record before retrying.')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  const confirm = (title: string, detail: string, save: Question['save']) =>
    ask({
      title,
      detail,
      save: async () => {
        await save()
        feedback(true)
      },
    })
  const alerts = (
    <>
      {busy && (
        <Text accessibilityLiveRegion="polite" style={ui.body}>
          Working…
        </Text>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={[ui.body, { color: '#9C3929' }]}>
          {error}
        </Text>
      )}
      {question && (!live || live.foreground) && (
        <Confirm
          title={question.title}
          detail={question.detail}
          yes={() => run(question.save)}
          no={() => ask(undefined)}
        />
      )}
    </>
  )
  return { busy, fail, exit, confirm, alerts, run }
}
export function Field({
  label,
  value,
  change,
  hint,
  secret = false,
  number = false,
  long = false,
  limit = 500,
  readOnly = false,
}: {
  readOnly?: boolean
  label: string
  value: string
  change: (v: string) => void
  hint?: string
  secret?: boolean
  number?: boolean
  long?: boolean
  limit?: number
}) {
  const [shown, reveal] = useState(false)
  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.label}>{label}</Text>
      <View style={ui.inline}>
        <TextInput
          editable={!readOnly}
          accessibilityLabel={label}
          autoCorrect={false}
          autoCapitalize="none"
          secureTextEntry={secret && !shown}
          style={[ui.field, { flex: 1, minWidth: 0 }, long && { minHeight: 80, textAlignVertical: 'top' }]}
          placeholder={hint}
          multiline={long}
          keyboardType={number ? 'decimal-pad' : 'default'}
          maxLength={limit}
          placeholderTextColor={muted}
          value={value}
          onChangeText={change}
        />
        {secret && (
          <Tap label={(shown ? 'Hide ' : 'Reveal ') + label} onPress={() => reveal(!shown)}>
            <View style={ui.round}>
              {shown ? <EyeOff size={18} color={ink} /> : <Eye size={18} color={ink} />}
            </View>
          </Tap>
        )}
      </View>
    </View>
  )
}
export type PickItem = { id: number; name: string }
export function Picker({
  label,
  items,
  id,
  choose,
  tint,
  optional,
  search,
  query,
  selectedItem,
}: {
  label: string
  items?: PickItem[]
  id?: number
  choose: (v?: PickItem) => void
  tint: Tint
  optional?: boolean
  search?: (q: string) => void
  query?: string
  selectedItem?: PickItem
}) {
  const [open, toggle] = useState(false),
    [local, find] = useState(''),
    [limit, more] = useState(12)
  const current = items?.find((x) => x.id === id) ?? selectedItem,
    [accent, soft] = tints[tint]
  const list = search ? items : items?.filter((i) => i.name.toLowerCase().includes(local.trim().toLowerCase()))
  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.label}>
        {label}
        {optional ? ' · Optional' : ''}
      </Text>
      <Tap label={'Choose ' + label} selected={open} onPress={() => toggle(!open)}>
        <View style={[ui.row, { padding: 13, borderRadius: 15, backgroundColor: current ? soft : paper }]}>
          <Text style={[ui.body, { flex: 1 }]}>
            {current?.name ?? (items ? 'Choose ' + label : 'Fetching choices…')}
          </Text>
          <ChevronDown color={ink} size={18} />
        </View>
      </Tap>
      {open && (
        <Rise>
          <View style={{ gap: 5 }}>
            {(search || (items?.length ?? 0) > 6) && (
              <TextInput
                accessibilityLabel={'Search ' + label}
                style={ui.field}
                placeholder="Search"
                placeholderTextColor={muted}
                value={query ?? local}
                onChangeText={(q) => {
                  more(12)
                  ;(search ?? find)(q)
                }}
              />
            )}
            {optional && (
              <Action
                label="Clear selection"
                color={paper}
                run={() => {
                  choose()
                  toggle(false)
                }}
              />
            )}
            {!list ? (
              <Bar width={140} height={38} />
            ) : !list.length ? (
              <Text style={ui.label}>No matching choices</Text>
            ) : (
              list.slice(0, limit).map((item) => (
                <Tap
                  key={item.id}
                  label={item.name}
                  selected={id === item.id}
                  onPress={() => {
                    choose(item)
                    toggle(false)
                    find('')
                  }}
                >
                  <View
                    style={[
                      ui.row,
                      { padding: 12, borderRadius: 13, backgroundColor: id === item.id ? accent : paper },
                    ]}
                  >
                    <Text style={[ui.body, { flex: 1 }]}>{item.name}</Text>
                    {id === item.id && <Check size={17} color={ink} />}
                  </View>
                </Tap>
              ))
            )}
            {list && list.length > limit && <Action label="More choices" run={() => more(limit + 12)} />}
          </View>
        </Rise>
      )}
    </View>
  )
}
export function Placeholder() {
  return (
    <>
      <View style={[ui.card, { backgroundColor: ink }]}>
        <Bar width={114} dark />
        <Bar width={178} height={27} dark />
        <Bar width={150} dark />
      </View>
      <View style={ui.card}>
        {[0, 1, 2, 3].map((i) => (
          <View style={[ui.rule, ui.inline]} key={i}>
            <Bar width={42} height={42} />
            <View style={{ gap: 6 }}>
              <Bar width={129} />
              <Bar width={168} />
            </View>
          </View>
        ))}
      </View>
    </>
  )
}
export function Banner({
  kind,
  label,
  title,
  caption,
  tint,
}: {
  kind: 'checks' | 'form' | 'vacancy'
  label: string
  title: string
  caption: string
  tint: Tint
}) {
  const [accent, soft, , mid, deep] = tints[tint],
    drift = useFloat(3100, true)
  return (
    <View
      style={[
        ui.card,
        { backgroundColor: ink, overflow: 'hidden', minHeight: 128, justifyContent: 'center', gap: 6 },
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          right: 3,
          top: 12,
          width: '34%',
          height: 110,
          transform: [{ translateY: Animated.multiply(drift, -5) }],
        }}
      >
        <Svg viewBox="0 0 120 110" width="100%" height="100%">
          {kind === 'vacancy' ? (
            <G>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Path
                  key={i}
                  d={'M10 ' + (44 + i * 9) + 'l48-25 51 24-48 25Z'}
                  stroke={mid}
                  fill={deep}
                  fillOpacity={0.28}
                />
              ))}
              <Path d="M10 41l48-25 51 24-48 25Z" fill={accent} />
              <Path
                d="M27 39l30-15 33 16-30 15Z M43 31l33 16M74 32L44 47"
                stroke={deep}
                strokeWidth={2}
                fill="none"
              />
              <Path d="M10 41v45m51-21v42m48-67v44" stroke={accent} strokeWidth={2} />
            </G>
          ) : kind === 'checks' ? (
            <G>
              {[48, 37, 26].map((r) => (
                <Circle
                  key={r}
                  cx={60}
                  cy={55}
                  r={r}
                  stroke={mid}
                  strokeOpacity={0.65}
                  fill="none"
                  strokeDasharray={r === 37 ? '3 4' : undefined}
                />
              ))}
              <Path d="M60 55L96 23a48 48 0 0 1 8 51Z" fill={accent} opacity={0.29} />
              <Circle cx={97} cy={32} r={4} fill={accent} />
              <Path d="M60 24l24 10v20q0 19-24 31Q36 73 36 54V34Z" fill={accent} />
              <Path d="M48 52l9 9 15-17" fill="none" stroke={ink} strokeWidth={5} strokeLinecap="round" />
            </G>
          ) : (
            <G>
              {[-15, 0, 14].map((a, i) => (
                <G key={a} transform={'rotate(' + a + ' 58 92)'}>
                  <Rect x={29} y={15} width={62} height={81} rx={8} fill={[deep, mid, soft][i]} />
                  <Path d="M39 35h22M39 48h41M39 59h32M39 70h35" stroke={deep} strokeWidth={3} />
                </G>
              ))}
              <Circle cx={84} cy={80} r={17} fill={accent} />
              <Path d="M77 86l3-7 11-11 5 5-12 11Z" fill={ink} />
            </G>
          )}
        </Svg>
      </Animated.View>
      <View style={{ width: '66%', gap: 6 }}>
        <Text style={[ui.label, { color: accent }]}>{label}</Text>
        <Text style={[ui.title, { color: paper }]}>{title}</Text>
        <Text style={[ui.label, { color: paper }]}>{caption}</Text>
      </View>
    </View>
  )
}

// Keep the reveal on the native driver. The final width belongs to layout.
export function Progress({ value, tint }: { value: number; tint: Tint }) {
  const reduced = useReduced(),
    offset = useRef(new Animated.Value(reduced ? value : 0)).current
  const [width, measure] = useState(0)
  useEffect(() => {
    if (reduced) {
      offset.setValue(value)
      return
    }
    const run = Animated.spring(offset, {
      toValue: value,
      stiffness: 200,
      damping: 27,
      mass: 1,
      useNativeDriver: true,
      overshootClamping: true,
    })
    run.start()
    return () => run.stop()
  }, [value, reduced, offset])
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Progress"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ overflow: 'hidden', height: 6, borderRadius: 6, backgroundColor: tints[tint][1] }}
    >
      {!!width && (
        <Animated.View
          style={{
            flex: 1,
            backgroundColor: tints[tint][0],
            borderRadius: 6,
            transform: [
              {
                translateX: offset.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-width, 0],
                  extrapolate: 'clamp',
                }),
              },
            ],
          }}
        />
      )}
    </View>
  )
}

export function Confirm({
  title,
  detail,
  yes,
  no,
}: {
  title: string
  detail: string
  yes: () => void
  no: () => void
}) {
  return (
    <Modal transparent visible animationType="fade" onRequestClose={no}>
      <View style={{ flex: 1, backgroundColor: '#10101070', justifyContent: 'center', padding: 20 }}>
        <View style={[ui.card, { maxWidth: 460, width: '100%', alignSelf: 'center' }]}>
          <Text style={ui.title}>{title}</Text>
          <ScrollView style={{ maxHeight: 280 }}>
            <Text style={ui.body}>{detail}</Text>
          </ScrollView>
          <Action label="Confirm" run={yes} />
          <Action label="Cancel" run={no} color={paper} />
        </View>
      </View>
    </Modal>
  )
}
