import { useRef, useState } from 'react'
import { Keyboard, Text, View } from 'react-native'
import { Bar, useRead } from './Live'
import { Confirm } from './HrControls'
import { Action, type Access } from './RoleAccess'
import { ui } from './Workspace'
import { paper } from './theme'

type DraftKey = Parameters<Access['client']['candidates']['intakeDrafts']['get']>[0]
type Save = Parameters<Access['client']['candidates']['intakeDrafts']['save']>[0]
export type IntakeDetails = Save['details']

export function useIntakeDraft(access: Access | undefined, key: DraftKey, close: () => void, fail: (text: string) => void) {
  const api = access?.client.candidates.intakeDrafts
  const [version, reload] = useState(0)
  const draft = useRead(access ? JSON.stringify([access.employee, access.role.id, key, version]) : null, () => api!.get(key))
  const [revision, setRevision] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const loading = !!api && draft.data === undefined && !draft.error
  const pendingResume = !!draft.data && !revision
  const change = async (action: () => Promise<unknown>, done: () => void) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    fail('')
    Keyboard.dismiss()
    try {
      await action()
      done()
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Could not update the draft.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return {
    revision,
    busy,
    loading,
    pendingResume,
    error: draft.error,
    retry: () => reload(v => v + 1),
    resume: () => {
      if (!draft.data || lock.current) return
      setRevision(draft.data.revision)
      return draft.data.details
    },
    save: (details: IntakeDetails) => {
      if (!api || loading || draft.error || pendingResume) return
      void change(() => api.save({ ...key, details, expected: revision ?? null }), close)
    },
    discard: () => {
      const saved = draft.data
      if (!api || !saved) return
      void change(() => api.discard({ ...key, expected: saved.revision }), () => {
        setRevision(undefined)
        reload(v => v + 1)
      })
    },
  }
}

export function IntakeDraftAction({ draft, read, restore, dirty }: {
  draft: ReturnType<typeof useIntakeDraft>
  read: () => IntakeDetails
  restore: (details: IntakeDetails) => void
  dirty: boolean
}) {
  const [confirm, ask] = useState<'resume' | 'discard'>()
  const resume = () => {
    const details = draft.resume()
    if (details) restore(details)
  }
  if (draft.loading) return <Bar width={140} height={40} />
  if (draft.error) return <View>
    <Text accessibilityRole="alert" style={ui.body}>{draft.error}</Text>
    <Action label="Retry draft lookup" color={paper} run={draft.retry} />
  </View>
  if (draft.busy) return <Text accessibilityRole="status" style={ui.body}>Saving draft changes…</Text>
  return <View style={{ gap: 6 }}>
    {draft.pendingResume ? <>
      <Action label="Resume saved draft" color={paper} run={() => dirty ? ask('resume') : resume()} />
      <Action label="Discard saved draft" color={paper} run={() => ask('discard')} />
    </> : <Action label="Save draft" color={paper} run={() => draft.save(read())} />}
    {confirm && <Confirm
      title={confirm === 'resume' ? 'Resume the saved draft?' : 'Discard the saved draft?'}
      detail={confirm === 'resume' ? 'The saved draft will replace the unsaved changes on this form.' : 'The saved progress will be deleted.'}
      no={() => ask(undefined)}
      yes={() => {
        ask(undefined)
        if (confirm === 'resume') resume()
        else draft.discard()
      }}
    />}
  </View>
}
