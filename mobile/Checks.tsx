import { useState } from 'react'
import { View, Text } from 'react-native'
import { type Desk, Banner, Field, current, useEditor, Placeholder } from './HrControls'
import { type Access, Action, Problem, editable, verify } from './RoleAccess'
import { Options } from './Candidate'
import { pickDocument } from './FileReview'
import { useRead, dateText, words } from './Live'
import { Rise, Done } from './Motion'
import { ui } from './Workspace'
import { tints, paper } from './theme'

type Api = Access['client']['candidates']['backgroundChecks']
type RecordRow = Awaited<ReturnType<Api['list']>>[number]
export type Case = Pick<
  RecordRow,
  'id' | 'subject' | 'status' | 'type' | 'vendorName' | 'vendorReference' | 'remarks' | 'createdAt' | 'updatedAt'
>
const kinds: Case['type'][] = ['IDENTITY', 'ADDRESS', 'EDUCATION', 'EMPLOYMENT', 'CRIMINAL', 'REFERENCE']
const states: Case['status'][] = ['IN_PROGRESS', 'CLEAR', 'DISCREPANCY', 'FAILED']
export function Checks(
  props: Desk & { candidateId: number; name: string; cases: Case[]; update: (v: Case[]) => void },
) {
  const { candidateId, name, access, tint, cases, update, top } = props
  const [accent, soft] = tints[tint]
  const [rev, bump] = useState(0),
    [filter, select] = useState('ALL'),
    [draft, set] = useState<Case>(),
    [dirty, mark] = useState(false),
    [notice, say] = useState('')
  const { data, error } = useRead(access ? candidateId + ':' + rev : null, async () => {
    const me = await verify(access!),
      api = access!.client.candidates,
      c = await api.get({ id: candidateId })
    const [rows, docs] = await Promise.all([
      api.backgroundChecks.list({ candidateId }),
      c.status === 'ACCEPTED' ? api.documents.list({ candidateId }) : [],
    ])
    return {
      c,
      rows,
      write: editable(me, c) && ['ACCEPTED', 'JOINED'].includes(c.status),
      consent:
        c.status === 'JOINED' ||
        docs.some((d) => !d.isDeleted && d.type === 'BGV_CONSENT_FORM' && d.verificationStatus !== 'REJECTED'),
    }
  })
  const rows = access ? (data?.rows ?? []) : cases,
    write = !access || data?.write,
    consent = !access || data?.consent
  function open(row?: Case) {
    set(row)
    mark(false)
    say('')
    editor.fail('')
    top()
  }
  const editor = useEditor(props, dirty, draft ? () => open() : undefined, async () => {
    await current(access!, data!.c)
    return true
  })
  function done(message: string) {
    open()
    select('ALL')
    say(message)
    bump(rev + 1)
  }
  if (error) return <Problem message={error} retry={() => bump(rev + 1)} />
  if (access && !data) return <Placeholder />
  function save(row: Case, remove = false) {
    const { id, type, status } = row,
      subject = row.subject?.trim() || null,
      vendorName = row.vendorName?.trim() || null,
      vendorReference = row.vendorReference?.trim() || null,
      remarks = row.remarks?.trim() || null
    if (!remove && ['DISCREPANCY', 'FAILED'].includes(status) && !remarks)
      return editor.fail('Explain this result in Remarks.')
    editor.confirm(
      remove ? 'Delete pending check?' : id ? 'Record result?' : 'Start check?',
      name + ' · ' + words(type) + ' · ' + (remove ? 'This removes the agency case.' : words(status)),
      async () => {
        if (access) {
          await current(access, data!.c)
          const api = access.client.candidates.backgroundChecks
          if (id) {
            const fresh = (await api.list({ candidateId })).find((x) => x.id === id)
            if (!fresh || +fresh.updatedAt !== +row.updatedAt)
              throw Error('This case changed. Return to the candidate and reopen checks.')
            if (remove) await api.delete({ id })
            else await api.update({ id, status, subject, vendorName, vendorReference, remarks })
          } else
            await api.create({
              candidateId,
              type,
              subject: subject ?? undefined,
              vendorName: vendorName ?? undefined,
              vendorReference: vendorReference ?? undefined,
            })
        } else
          update([
            ...(remove ? [] : [{ ...row, id: id || Date.now(), updatedAt: new Date() }]),
            ...rows.filter((r) => r.id !== id),
          ])
        done(remove ? 'Check deleted.' : id ? 'Result saved.' : 'Check started.')
      },
    )
  }
  const list = rows.filter(
    (r) =>
      filter === 'ALL' ||
      (filter === 'REVIEW' ? ['DISCREPANCY', 'FAILED'].includes(r.status) : filter === r.status),
  )
  const patch = (v: Partial<Case>) => {
    mark(true)
    set({ ...draft!, ...v })
    editor.fail('')
  }
  return (
    <Rise key={draft ? 'edit' : 'list'}>
      <View pointerEvents={editor.busy ? 'none' : 'auto'} style={{ gap: 12 }}>
        <Banner
          kind="checks"
          tint={tint}
          label="Background checks"
          title={
            draft
              ? words(draft.type)
              : rows.filter((r) => r.status === 'CLEAR').length + ' of ' + rows.length + ' clear'
          }
          caption={name}
        />
        {draft ? (
          <View style={ui.card}>
            {draft.id ? (
              <>
                <Text style={ui.label}>Result</Text>
                <Options
                  tint={tint}
                  items={states}
                  value={draft.status}
                  set={(v) => patch({ status: v as Case['status'] })}
                />
              </>
            ) : (
              <Options
                tint={tint}
                items={kinds}
                value={draft.type}
                set={(v) => patch({ type: v as Case['type'] })}
              />
            )}
            <Field
              label="What is being checked?"
              limit={200}
              hint="Employer, address or qualification"
              value={draft.subject ?? ''}
              change={(subject) => patch({ subject })}
            />
            <Field
              label="Agency"
              limit={100}
              value={draft.vendorName ?? ''}
              change={(vendorName) => patch({ vendorName })}
            />
            <Field
              label="Agency case ID"
              limit={100}
              value={draft.vendorReference ?? ''}
              change={(vendorReference) => patch({ vendorReference })}
            />
            {!!draft.id && (
              <Field
                label={['FAILED', 'DISCREPANCY'].includes(draft.status) ? 'Remarks · Required' : 'Remarks'}
                long
                limit={1000}
                value={draft.remarks ?? ''}
                change={(remarks) => patch({ remarks })}
              />
            )}
            <Action label={draft.id ? 'Save result' : 'Start check'} run={() => save(draft)} color={accent} />
            {rows.some((r) => r.id === draft.id && r.status === 'IN_PROGRESS') && (
              <Action label="Delete pending check" run={() => save(draft, true)} />
            )}
          </View>
        ) : (
          <>
            {!!notice && <Done text={notice} tint={tint} />}
            {write && (
              <View style={ui.card}>
                <Text style={ui.body}>
                  {!access
                    ? 'Sample consent on file'
                    : data?.c.status === 'JOINED'
                      ? 'Consent is checked against employee documents when starting a case.'
                      : consent
                        ? 'Signed consent on file'
                        : 'Signed consent required'}
                </Text>
                {consent ? (
                  <>
                    <Text style={ui.label}>
                      Record cases after handing them to the agency. Joining can proceed while checks are open.
                    </Text>
                    <Action
                      label="New check"
                      color={accent}
                      run={() =>
                        open({
                          id: 0,
                          type: 'IDENTITY',
                          status: 'IN_PROGRESS',
                          subject: null,
                          vendorName: null,
                          vendorReference: null,
                          remarks: null,
                          createdAt: new Date(),
                          updatedAt: new Date(),
                        })
                      }
                    />
                  </>
                ) : (
                  <Action
                    label="Upload signed consent"
                    color={accent}
                    run={() =>
                      editor.run(async () => {
                        const file = await pickDocument()
                        if (file)
                          editor.confirm('Upload signed consent?', name + ' · ' + file.name, async () => {
                            await current(access!, data!.c)
                            await access!.client.candidates.documents.upload({
                              candidateId,
                              type: 'BGV_CONSENT_FORM',
                              file,
                            })
                            done('Consent uploaded.')
                          })
                      })
                    }
                  />
                )}
              </View>
            )}
            <Options tint={tint} items={['ALL', 'IN_PROGRESS', 'CLEAR', 'REVIEW']} value={filter} set={select} />
            <Rise key={filter}>
              <View style={{ gap: 10 }}>
                {!list.length && (
                  <Text style={ui.body}>{rows.length ? 'No checks in this view.' : 'No checks started.'}</Text>
                )}
                {list.map((r) => (
                  <View
                    key={r.id}
                    style={[
                      ui.card,
                      {
                        borderLeftWidth: 5,
                        borderColor:
                          r.status === 'CLEAR' ? '#71AD94' : r.status === 'IN_PROGRESS' ? accent : '#D88265',
                      },
                    ]}
                  >
                    <Text style={ui.label}>
                      {words(r.status)} · Updated {dateText(r.updatedAt)}
                    </Text>
                    <Text style={ui.title}>{words(r.type)}</Text>
                    {[r.subject, r.vendorName, r.vendorReference, r.remarks].filter(Boolean).map((s, i) => (
                      <Text key={i} style={ui.body}>
                        {s}
                      </Text>
                    ))}
                    <Text style={ui.label}>Started {dateText(r.createdAt)}</Text>
                    {write && <Action label="Update check" color={soft} run={() => open(r)} />}
                  </View>
                ))}
              </View>
            </Rise>
          </>
        )}
        {editor.alerts}
        <Action label={draft ? 'Back to checks' : 'Back to candidate'} color={paper} run={editor.exit} />
      </View>
    </Rise>
  )
}
