import { useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, View } from 'react-native'
import { ChevronLeft, ChevronRight, Clock3, ArrowRight, SlidersHorizontal, X } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Rise, Tap, feedback } from './Motion'
import { ui as s, Panorama } from './Workspace'
import { action, time, pad, type Day } from './attendance'
import { ink, paper, tints, fonts, type Tint } from './theme'

export type Correction = { start: string; end: string; reason: string; kind: string }
export type Requests = Record<number, Correction>
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const date = (offset: number) => new Date(2026, 11, offset, 12)
const label = (n: number) => date(n).getDate() + ' ' + months[date(n).getMonth()]
const today = 15
const statuses = {
  Present: '#34745A',
  'Weekly off': '#A29F96',
  'On leave': '#8868B7',
  'Missing punch': '#CF592C',
  'On duty': '#387AB4',
  'In progress': '#34745A',
  Pending: '#C08323',
  Scheduled: 'transparent',
  'No punch': '#CF592C',
  Recorded: '#34745A',
  'Leave pending': '#C08323',
}
type Entry = { status: keyof typeof statuses; start?: string; end?: string }
export type Member = { name: string; start?: string; status: 'At work' | 'On leave' | 'On duty' }
function entry(n: number, day: Day, person?: Member): Entry {
  if (date(n).getDay() === 0) return { status: 'Weekly off' }
  if (n > today) return { status: n === 18 && !person ? 'Leave pending' : 'Scheduled' }
  if (n === today) {
    if (person) return { status: person.status === 'At work' ? 'In progress' : person.status, start: person.start }
    return {
      status: day.last ? 'Recorded' : day.first ? 'In progress' : 'No punch',
      start: day.first ? time(day.first.at) : undefined,
      end: day.last ? time(day.last.at) : undefined,
    }
  }
  if (!person && n === 10) return { status: 'Present', start: '09:30', end: '18:05' }
  if (!person && n === 11) return { status: 'Missing punch', start: '09:04' }
  if (!person && n === 4) return { status: 'On leave' }
  const seed = Math.abs(n + (person?.name.length ?? 0))
  return { status: 'Present', start: '09:' + pad(seed % 12), end: '18:' + pad((seed * 3) % 15) }
}
type Props = {
  tint: Tint
  day: Day
  active: boolean
  requests: Requests
  update: (next: Requests) => void
  settings: () => void
  punch: () => void
  person?: Member
  initial?: number
}
export function Calendar({
  tint,
  day,
  requests,
  update,
  settings,
  punch,
  person,
  active,
  initial = today,
}: Props) {
  const [cycle, change] = useState(0)
  const [selected, select] = useState(initial)
  const [editing, edit] = useState(false)
  const [accent, soft, , , deep] = tints[tint]
  // Day offsets from December 1 keep month boundaries independent of device UTC offset.
  const start = cycle === 0 ? -4 : cycle === 1 ? -35 : -65
  const finish = cycle === 0 ? 25 : cycle === 1 ? -5 : -36
  const dates = Array.from({ length: finish - start + 1 }, (_, i) => start + i)
  const lead = (date(start).getDay() + 6) % 7
  const d = entry(selected, day, person)
  const pending = !person && requests[selected]
  const count = (status: Entry['status']) => dates.filter((n) => entry(n, day, person).status === status).length
  const isToday = selected === today
  // Demo policy: seven previous days, after shift close. Replace with per-day server windows.
  const canEdit =
    !person && selected < today && selected >= 8 && d.status !== 'Weekly off' && d.status !== 'On leave'
  const move = (step: number) => {
    change(step)
    select([15, -5, -36][step])
  }
  const missing = dates.find((n) => entry(n, day, person).status === 'Missing punch' && !requests[n])
  return (
    <>
      <View style={[s.card, { backgroundColor: soft, overflow: 'hidden' }]}>
        <Panorama active={active} tint={tint} />
        <View style={{ alignSelf: 'flex-start', gap: 4 }}>
          <Text style={[s.label, { color: deep }]}>Attendance cycle</Text>
          <Text style={[s.title, { fontSize: 21 }]}>
            {label(start)} – {label(finish)}
          </Text>
          <Text style={s.label}>2026 · Kolkata</Text>
        </View>
        <View style={[s.row, { borderRadius: 20, backgroundColor: ink, paddingVertical: 13 }]}>
          {(['Present', 'On leave', 'Weekly off'] as const).map((key, i) => (
            <View
              key={key}
              style={{ flex: 1, alignItems: 'center', borderLeftWidth: i ? 1 : 0, borderColor: '#454643' }}
            >
              <Text style={[s.title, { color: i ? 'white' : accent, fontSize: 23 }]}>{count(key)}</Text>
              <Text style={[s.label, { color: '#E1DFD8' }]}>{key}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={[s.card, { paddingHorizontal: 11, paddingTop: 9 }]}>
        <View style={s.row}>
          {[1, 0, -1].map((step) =>
            step === 0 ? (
              <Text key="month" style={s.title}>
                {['December', 'November', 'October'][cycle]} 2026
              </Text>
            ) : (
              <Tap
                key={step}
                label={step === 1 ? 'Previous cycle' : 'Next cycle'}
                onPress={() => {
                  if (cycle + step >= 0 && cycle + step <= 2) move(cycle + step)
                }}
              >
                <View
                  style={[
                    s.round,
                    { backgroundColor: paper, opacity: cycle + step < 0 || cycle + step > 2 ? 0.25 : 1 },
                  ]}
                >
                  {step === 1 ? <ChevronLeft color={ink} size={18} /> : <ChevronRight color={ink} size={18} />}
                </View>
              </Tap>
            ),
          )}
        </View>
        <Rise key={cycle}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {weekday.map((w) => (
              <Text key={w} style={[s.label, { width: '14.2857%', textAlign: 'center', marginBottom: 6 }]}>
                {w}
              </Text>
            ))}
            {lead > 0 && <View style={{ width: ((100 * lead) / 7 + '%') as `${number}%` }} />}
            {dates.map((n) => {
              const status = !person && requests[n] ? 'Pending' : entry(n, day, person).status
              const chosen = selected === n
              return (
                <Tap
                  key={n}
                  style={{ width: '14.2857%' }}
                  label={label(n) + ' · ' + status}
                  selected={chosen}
                  onPress={() => select(n)}
                >
                  <View style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
                    <View
                      style={{
                        width: '96%',
                        maxWidth: 41,
                        height: 41,
                        borderRadius: 19,
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 3,
                        backgroundColor: chosen
                          ? accent
                          : n === today
                            ? soft
                            : status === 'Missing punch'
                              ? '#FFF0E7'
                              : 'transparent',
                      }}
                    >
                      <Text
                        style={[
                          s.body,
                          { color: n > today ? '#96938C' : ink, fontFamily: chosen ? fonts.heavy : fonts.medium },
                        ]}
                      >
                        {date(n).getDate()}
                      </Text>
                      <View
                        style={{
                          height: 5,
                          width: n === today ? 13 : 5,
                          borderRadius: 4,
                          backgroundColor: statuses[status],
                        }}
                      />
                    </View>
                  </View>
                </Tap>
              )
            })}
          </View>
        </Rise>
        {missing !== undefined && selected !== missing && (
          <Tap label="Fix missing punch" onPress={() => select(missing)}>
            <View style={[s.row, { padding: 11, backgroundColor: '#FFF0E7', borderRadius: 16 }]}>
              <Text style={[s.body, { color: '#943A16' }]}>{label(missing)} · Missing punch</Text>
              <ChevronRight size={17} color="#943A16" />
            </View>
          </Tap>
        )}
      </View>
      <Rise key={selected + ':' + !!pending}>
        <View style={s.card}>
          <View style={s.row}>
            <Text style={s.title}>
              {isToday ? 'Today' : weekday[(date(selected).getDay() + 6) % 7]}, {label(selected)}
            </Text>
            <Text style={[s.label, { color: deep }]}>{pending ? 'Pending review' : d.status}</Text>
          </View>
          {d.status !== 'Weekly off' && (
            <>
              <View style={s.inline}>
                <Clock3 size={15} color={ink} />
                <Text style={s.label}>General shift · 09:00 – 18:00</Text>
              </View>
              {selected <= today && (
                <View style={s.row}>
                  {[d.start, d.end].map((v, i) => (
                    <View
                      key={i}
                      style={{ backgroundColor: paper, borderRadius: 17, padding: 13, flex: 1, gap: 3 }}
                    >
                      <Text style={s.label}>{i ? 'Punch Out' : 'Punch In'}</Text>
                      <Text style={s.title}>{v ?? '—'}</Text>
                      {v && (
                        <Text style={s.label}>
                          {isToday && !person ? (i ? day.last : day.first)?.source : 'Biometric'}
                        </Text>
                      )}
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
          {!person && isToday && (
            <>
              <Text style={s.label}>
                {day.locked ? 'Attendance locked' : (day.mobileSite?.name ?? 'Biometric only')}
                {day.last ? ' · Awaiting calculation' : ''}
              </Text>
              {action(day) && (
                <Tap label={'Attendance ' + action(day)} onPress={punch}>
                  <View style={[s.button, { backgroundColor: accent }]}>
                    <Text style={s.body}>{action(day)}</Text>
                  </View>
                </Tap>
              )}
            </>
          )}
          {!person && isToday && !day.locked && (
            <Text style={s.label}>Time corrections open after the shift ends.</Text>
          )}
          {pending ? (
            <View style={[s.rule, { gap: 9 }]}>
              <Text style={s.body}>
                {pending.kind} · {pending.start} – {pending.end}
              </Text>
              <Text style={s.label}>{pending.reason}</Text>
              <Tap
                label="Withdraw request"
                onPress={() => {
                  const next = { ...requests }
                  delete next[selected]
                  update(next)
                }}
              >
                <View style={[s.button, { backgroundColor: paper }]}>
                  <Text style={s.body}>Withdraw request</Text>
                </View>
              </Tap>
            </View>
          ) : canEdit ? (
            <Tap label="Regularise time" onPress={() => edit(true)}>
              <View style={[s.button, { backgroundColor: accent }]}>
                <Text style={s.body}>Regularise time</Text>
                <ArrowRight size={17} color={ink} />
              </View>
            </Tap>
          ) : (
            !person &&
            selected < 8 &&
            d.status === 'Present' && <Text style={s.label}>Correction window closed</Text>
          )}
        </View>
      </Rise>
      {!person && (
        <Tap label="Preview settings" onPress={settings}>
          <View style={s.button}>
            <SlidersHorizontal size={15} color={ink} />
            <Text style={s.label}>Try another attendance scenario</Text>
          </View>
        </Tap>
      )}
      {editing && (
        <TimeRequest
          dateTitle={label(selected)}
          original={d}
          close={() => edit(false)}
          tint={tint}
          save={(r) => {
            update({ ...requests, [selected]: r })
            edit(false)
            feedback(true)
          }}
        />
      )}
    </>
  )
}

export function TimeRequest({
  draft = false,
  dateTitle,
  original,
  close,
  save,
  tint,
}: {
  draft?: boolean
  dateTitle: string
  original: Pick<Entry, 'start' | 'end'>
  close: () => void
  save: (r: Correction) => void
  tint: Tint
}) {
  const late = !draft && original.start && original.start > '09:00' && original.start < '18:00'
  const [start, from] = useState(late ? '09:00' : '')
  const [end, to] = useState(
    late && original.start
      ? time(Math.min(1080, Number(original.start.slice(0, 2)) * 60 + Number(original.start.slice(3)) + 1) * 60)
      : '',
  )
  const [reason, why] = useState('')
  const [kind, choose] = useState('Time gap')
  const [error, warn] = useState('')
  const [accent, soft] = tints[tint]
  const { bottom, top } = useSafeAreaInsets()
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/
  const minutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3))
  const diff = minutes(end) - minutes(start)
  const ok = valid.test(start) && valid.test(end) && diff > 0
  function submit() {
    if (!ok) return warn('Enter valid 24-hour times. Out must be later than In.')
    if (!draft && (start < '09:00' || end > '18:00'))
      return warn('Choose an interval inside the 09:00 – 18:00 shift.')
    if (kind === 'Time gap' && original.start && original.end && start >= original.start && end <= original.end)
      return warn('That interval is already covered by recorded punches.')
    if (reason.trim().length < 5) return warn('Please enter a reason of at least five characters.')
    save({ start, end, reason: reason.trim(), kind })
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#15161365', paddingTop: top + 12 }}
      >
        <ScrollView
          style={{ flexGrow: 0, backgroundColor: 'white', borderTopLeftRadius: 28, borderTopRightRadius: 28 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 20, paddingBottom: bottom + 22, gap: 15 }}
        >
          <View style={s.row}>
            <Text style={s.title}>Regularise · {dateTitle}</Text>
            <Tap label="Cancel correction" onPress={close}>
              <View style={[s.round, { backgroundColor: paper }]}>
                <X size={18} color={ink} />
              </View>
            </Tap>
          </View>
          <View style={s.row}>
            {['Time gap', 'On duty'].map((k) => (
              <Tap key={k} style={{ flex: 1 }} selected={kind === k} label={k} onPress={() => choose(k)}>
                <View style={[s.button, { backgroundColor: kind === k ? accent : paper }]}>
                  <Text style={s.body}>{k}</Text>
                </View>
              </Tap>
            ))}
          </View>
          <Text style={s.label}>
            {!draft ? 'Shift 09:00 – 18:00 · ' : ''}Recorded {original.start ?? '—'} → {original.end ?? '—'} /
            Local time, 24h
          </Text>
          <View style={s.row}>
            {[start, end].map((value, i) => (
              <View key={i} style={{ flex: 1, gap: 6 }}>
                <Text style={s.body}>{i ? 'Until' : 'From'}</Text>
                <TextInput
                  style={[s.field, { fontSize: 25, backgroundColor: soft }]}
                  value={value}
                  selectTextOnFocus
                  maxLength={5}
                  keyboardType="number-pad"
                  placeholder="HH:MM"
                  placeholderTextColor="#797971"
                  accessibilityLabel={i ? 'Until' : 'From'}
                  onChangeText={(v) => {
                    const digits = v.replace(/\D/g, '').slice(0, 4)
                    const formatted = digits.length > 2 ? digits.slice(0, 2) + ':' + digits.slice(2) : digits
                    if (i) to(formatted)
                    else from(formatted)
                    warn('')
                  }}
                />
              </View>
            ))}
          </View>
          {ok && <Text style={s.body}>Requested interval · {diff} min</Text>}
          <TextInput
            multiline
            maxLength={500}
            style={[s.field, { minHeight: 84, textAlignVertical: 'top' }]}
            placeholder="Reason for the correction"
            accessibilityLabel="Reason"
            value={reason}
            onChangeText={(v) => {
              why(v)
              warn('')
            }}
          />
          {!!error && (
            <Text accessibilityRole="alert" style={[s.body, { color: '#A83F21' }]}>
              {error}
            </Text>
          )}
          <Text style={s.label}>
            {draft
              ? 'Local draft only. Not sent for approval. Your punches stay unchanged.'
              : 'Only this interval is requested. Your punches stay unchanged.'}
          </Text>
          <Tap label={draft ? 'Save draft' : 'Submit demo request'} onPress={submit}>
            <View style={[s.button, { backgroundColor: ink }]}>
              <Text style={[s.body, { color: 'white' }]}>{draft ? 'Save draft' : 'Submit demo request'}</Text>
            </View>
          </Tap>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  )
}
