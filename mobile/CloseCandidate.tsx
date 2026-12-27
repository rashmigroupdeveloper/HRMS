import { useState } from 'react'
import { Text, View } from 'react-native'
import { Options } from './Candidate'
import { Field, current, useEditor, type Desk, type Person } from './HrControls'
import { Bar, useRead, words } from './Live'
import { Rise } from './Motion'
import { Action, Problem, editable, verify, type Access } from './RoleAccess'
import { ui } from './Workspace'
import { tints } from './theme'

type Outcome = Parameters<Access['client']['candidates']['close']>[0]['outcome']
const outcomes: Record<Outcome, { title: string; detail: string }> = {
  DECLINED: { title: 'Candidate declined', detail: 'The candidate said no to the letter.' },
  EXPIRED: { title: 'Letter expired', detail: 'No answer by the valid-until date.' },
  WITHDRAWN: { title: 'Withdraw this candidate', detail: 'The company is cancelling. A reason is required.' },
  BACKED_OUT: { title: 'Candidate backed out', detail: 'The candidate accepted, then said they will not join.' },
  NO_SHOW: { title: 'Did not turn up', detail: 'The candidate did not come on the joining date.' },
}
export const isClosed = (status: string) => status in outcomes
// The same outcomes per status as the website (CandidatePage.tsx) and the server (CAN_CLOSE_FROM). REVIEW,
// APPROVED, LOI_SENT and VERIFIED exist only in the sample workspace.
export function closings(status: string, joining: string, validUntil: string | null, today: string): Outcome[] {
  if (['DRAFT', 'REVIEW', 'APPROVED'].includes(status)) return ['WITHDRAWN']
  if (['OFFERED', 'LOI_SENT'].includes(status))
    return ['DECLINED', ...(validUntil && validUntil < today ? (['EXPIRED'] as const) : []), 'WITHDRAWN']
  if (status === 'LOI_ACCEPTED') return ['BACKED_OUT', 'WITHDRAWN']
  if (['ACCEPTED', 'VERIFIED'].includes(status))
    return ['BACKED_OUT', ...(joining <= today ? (['NO_SHOW'] as const) : []), 'WITHDRAWN']
  return []
}
const day = (d: Date) => d.toISOString().slice(0, 10)
type Props = Desk & { candidateId: number; name: string; status: string; date: Date; closed: (outcome: Outcome) => void }

export function CloseCandidate(props: Props) {
  const { access, candidateId } = props
  const [rev, bump] = useState(0)
  const { data, error } = useRead(access ? 'close' + candidateId + ':' + rev : null, async () => {
    const me = await verify(access!)
    const person = await access!.client.candidates.get({ id: candidateId })
    return { person, edit: editable(me, person) }
  })
  if (error) return <Problem message={error} retry={() => bump(rev + 1)} />
  if (access && !data)
    return (
      <View style={ui.card}>
        <Text style={ui.title}>Close candidate</Text>
        <Bar width={170} />
        <Bar width={230} height={44} />
      </View>
    )
  return <Form {...props} person={data?.person} edit={data?.edit ?? true} />
}
function Form(props: Props & { person?: Person; edit: boolean }) {
  const { access, tint, person: c, name, closed, edit } = props
  const today = access ? day(new Date(Date.now() + 330 * 60000)) : '2026-12-15'
  const options = edit
    ? closings(
        c?.status ?? props.status,
        day(c?.proposedJoiningDate ?? props.date),
        c?.offerValidUntil ? day(c.offerValidUntil) : null,
        today,
      )
    : []
  const [picked, pick] = useState<Outcome | undefined>(options.length === 1 ? options[0] : undefined)
  const [reason, write] = useState('')
  const editor = useEditor(props, !!reason.trim() || (options.length > 1 && !!picked), undefined, async () => {
    if (access && c) await current(access, c)
    return true
  })
  function save() {
    if (!picked) return editor.fail('Choose what happened.')
    if (picked === 'WITHDRAWN' && !reason.trim()) return editor.fail('Give the reason for withdrawing.')
    editor.confirm(
      outcomes[picked].title + '?',
      name + ' · This ends the hiring process and cannot be undone. A seat held by this candidate becomes free.',
      async () => {
        if (access && c) {
          await current(access, c)
          await access.client.candidates.close({ id: c.id, outcome: picked, reason: reason.trim() || undefined })
        }
        closed(picked)
      },
    )
  }
  return (
    <Rise>
      <View style={ui.card} pointerEvents={editor.busy ? 'none' : 'auto'}>
        <Text style={ui.label}>{name}</Text>
        <Text accessibilityRole="header" style={ui.title}>
          Close candidate
        </Text>
        {!options.length ? (
          <Text style={ui.body}>
            {edit ? 'This candidate can no longer be closed.' : 'View only · Onboarding Edit required'}
          </Text>
        ) : (
          <>
            <Options items={options} value={picked ?? ''} tint={tint} set={(v) => pick(v as Outcome)} />
            {picked && <Text style={ui.body}>{outcomes[picked].detail}</Text>}
            <Field
              label={picked === 'WITHDRAWN' ? 'Reason' : 'Reason (optional)'}
              long
              value={reason}
              change={write}
            />
          </>
        )}
        {editor.alerts}
        {!!options.length && (
          <Action
            label={picked ? 'Close as ' + words(picked).toLowerCase() : 'Close candidate'}
            color={tints[tint][0]}
            run={save}
          />
        )}
        <Action label="Back to candidate" color={tints[tint][1]} run={editor.exit} />
      </View>
    </Rise>
  )
}
