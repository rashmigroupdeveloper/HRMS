import { useRef, useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'
import { rpc } from './hrms'
import { ui as s, Segments } from './Workspace'
import { Tap, feedback } from './Motion'
import { ink, tints, type Tint } from './theme'

type Balance = Awaited<ReturnType<typeof rpc.leave.balances.get>>['balances'][number]
function parse(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const d = new Date(text + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === text ? d : null
}
export function LeaveRequest({ balances, tint, done }: { balances: Balance[]; tint: Tint; done: () => void }) {
  const [index, select] = useState(0)
  const [start, from] = useState('')
  const [end, to] = useState('')
  const [part, choose] = useState(0)
  const [reason, why] = useState('')
  const [note, notify] = useState('')
  const [days, review] = useState(0)
  const [busy, wait] = useState(false)
  const lock = useRef(false)
  const [accent, soft] = tints[tint]
  const type = balances[index]?.leaveType
  if (!type) return null
  const half = type.allowHalfDay && start === end ? part : 0
  async function send() {
    if (lock.current) return
    const fromDate = parse(start),
      toDate = parse(end)
    if (!fromDate || !toDate || fromDate > toDate) return notify('Enter valid dates in order, like 2026-12-21.')
    if (reason.trim().length < 3) return notify('Add a reason of at least three characters.')
    const input = { leaveTypeId: type.id, fromDate, toDate, fromSecondHalf: half === 2, toFirstHalf: half === 1 }
    lock.current = true
    wait(true)
    notify('')
    try {
      if (!days) {
        const check = await rpc.leave.applications.preview(input)
        if (check.problems.length || !check.days)
          return notify(check.problems.join(' · ') || 'No working days in this period.')
        review(check.days)
      } else {
        await rpc.leave.applications.apply({ ...input, reason: reason.trim() })
        feedback(true)
        done()
      }
    } catch (e) {
      review(0)
      notify(e instanceof Error ? e.message : 'Check your applications before trying again.')
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.title}>{days ? 'Review leave' : 'Apply for leave'}</Text>
      {days ? (
        <>
          <Text style={s.body}>
            {type.name} · {days} days
          </Text>
          <Text style={s.body}>
            {start} → {end}
          </Text>
          <Text style={s.label}>
            {['Full day', 'First half', 'Second half'][half]} · {reason}
          </Text>
          <Text style={s.label}>Submitting sends a real request for approval.</Text>
          <Tap
            label="Edit leave"
            onPress={() => {
              if (!busy) review(0)
            }}
          >
            <View style={[s.button, { backgroundColor: soft }]}>
              <Text style={s.body}>Edit</Text>
            </View>
          </Tap>
        </>
      ) : (
        <View style={{ gap: 12 }} pointerEvents={busy ? 'none' : 'auto'}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {balances.map(({ leaveType: b }, i) => (
              <Tap
                label={b.name}
                key={b.id}
                onPress={() => {
                  select(i)
                  choose(0)
                }}
              >
                <View style={[s.button, { backgroundColor: index === i ? accent : soft }]}>
                  <Text style={s.body}>{b.name}</Text>
                </View>
              </Tap>
            ))}
          </ScrollView>
          <Text style={s.label}>First and last date · YYYY-MM-DD</Text>
          <View style={s.row}>
            {[start, end].map((v, i) => (
              <TextInput
                style={[s.field, { flex: 1 }]}
                placeholder={i ? 'Until' : 'From'}
                key={i}
                value={v}
                editable={!busy}
                accessibilityLabel={i ? 'Until' : 'From'}
                onChangeText={(t) => {
                  choose(0)
                  if (i) to(t)
                  else from(t)
                }}
                maxLength={10}
              />
            ))}
          </View>
          {type.allowHalfDay && start === end && !!parse(start) && (
            <Segments tint={tint} items={['Full day', 'First half', 'Second half']} index={half} select={choose} />
          )}
          <TextInput
            style={s.field}
            editable={!busy}
            value={reason}
            onChangeText={why}
            maxLength={500}
            multiline
            placeholder="Reason for leave"
          />
        </View>
      )}
      {!!note && <Text style={[s.label, { color: '#9D3527' }]}>{note}</Text>}
      <Tap label={days ? 'Submit leave request' : 'Preview leave'} onPress={send}>
        <View style={[s.button, { backgroundColor: ink }]}>
          <Text style={[s.body, { color: 'white' }]}>
            {busy ? 'Please wait…' : days ? 'Submit leave request' : 'Preview leave'}
          </Text>
        </View>
      </Tap>
    </View>
  )
}
