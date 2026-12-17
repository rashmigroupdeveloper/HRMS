import { useRef, useState } from 'react'
import { View } from 'react-native'
import { useRead } from './Live'
import { Action, type Access } from './RoleAccess'
import { paper } from './theme'

type Save = Parameters<Access['client']['candidates']['intakeDrafts']['save']>[0]
export type IntakeDetails = Save['details']

export function useIntakeDraft(access: Access | undefined, kind: Save['kind'], close: () => void, fail: (text: string) => void) {
  const api = access?.client.candidates.intakeDrafts
  const draft = useRead(api ? 'intake-' + kind + '-' + access?.role.id : null, () => api!.get({ kind }))
  const [revision, setRevision] = useState<string>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  return {
    revision,
    busy,
    error: draft.error,
    saved: draft.data,
    resume: () => {
      if (!draft.data) return
      setRevision(draft.data.revision)
      return draft.data.details
    },
    save: async (details: IntakeDetails) => {
      if (!api || lock.current) return
      lock.current = true
      setBusy(true)
      try {
        await api.save({ kind, details, expected: revision ?? null })
        close()
      } catch (error) {
        fail(error instanceof Error ? error.message : 'Could not save progress.')
      } finally {
        lock.current = false
        setBusy(false)
      }
    },
  }
}
export function IntakeDraftAction({ draft, read, restore }: {
  draft: ReturnType<typeof useIntakeDraft>
  read: () => IntakeDetails
  restore: (details: IntakeDetails) => void
}) {
  return <View>
    {draft.saved && !draft.revision
      ? <Action label="Resume saved draft" color={paper} run={() => { const details = draft.resume(); if (details) restore(details) }} />
      : <Action label={draft.busy ? 'Saving progress…' : 'Save and close'} color={paper} run={() => { void draft.save(read()) }} />}
  </View>
}
