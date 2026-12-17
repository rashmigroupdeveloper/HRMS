import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { FormError } from '@/components/FormError'
import { type client, orpc } from '@/lib/orpc'
import { useState } from 'react'

type Save = Parameters<typeof client.candidates.intakeDrafts.save>[0]

export function useIntakeDraft(kind: Save['kind'], enabled: boolean, onSaved: () => void) {
  const cache = useQueryClient()
  const query = useQuery({ ...orpc.candidates.intakeDrafts.get.queryOptions({ input: { kind } }), enabled, staleTime: 0 })
  const [revision, setRevision] = useState<string>()
  const refresh = () => void cache.invalidateQueries({ queryKey: orpc.candidates.intakeDrafts.key() })
  const save = useMutation(orpc.candidates.intakeDrafts.save.mutationOptions({ onSuccess: () => { refresh(); onSaved() } }))
  const discard = useMutation(orpc.candidates.intakeDrafts.discard.mutationOptions({ onSuccess: () => { setRevision(undefined); refresh() } }))
  return {
    revision,
    busy: save.isPending || discard.isPending,
    saved: query.data,
    error: save.error ?? discard.error ?? query.error,
    resume: () => {
      if (!query.data) return
      setRevision(query.data.revision)
      return query.data.details
    },
    save: (details: Save['details']) => save.mutate({ kind, details, expected: revision ?? null }),
    discard: () => {
      if (query.data && window.confirm('Discard the saved progress?')) discard.mutate({ kind, expected: query.data.revision })
    },
  }
}
export function IntakeDraftActions({ draft, read, restore, disabled }: {
  draft: ReturnType<typeof useIntakeDraft>
  read: () => Save['details']
  restore: (details: Save['details']) => void
  disabled: boolean
}) {
  return <div className="flex flex-wrap items-center gap-2">
    {draft.saved && !draft.revision ? <>
      <Button variant="outline" disabled={disabled} onClick={() => { const details = draft.resume(); if (details) restore(details) }}>Resume saved draft</Button>
      <Button variant="ghost" disabled={disabled} onClick={draft.discard}>Discard saved draft</Button>
    </> : <Button variant="outline" disabled={disabled} onClick={() => draft.save(read())}>Save and close</Button>}
    <FormError error={draft.error} />
  </div>
}
