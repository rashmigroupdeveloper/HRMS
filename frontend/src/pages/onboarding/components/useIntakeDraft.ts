import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useBlocker } from 'react-router'
import { type client, orpc } from '@/lib/orpc'

export type IntakeDraftSave = Parameters<typeof client.candidates.intakeDrafts.save>[0]
type DraftKey = Parameters<typeof client.candidates.intakeDrafts.get>[0]

export function useProtectIntakeDraft(dirty: boolean, busy: boolean) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    (dirty || busy) && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (!busy && window.confirm('Leave and discard the changes since your last save?')) blocker.proceed()
    else blocker.reset()
  }, [blocker, busy])
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy])
}

export function useIntakeDraft(key: DraftKey, enabled: boolean, onSaved: () => void) {
  const cache = useQueryClient()
  const options = orpc.candidates.intakeDrafts.get.queryOptions({ input: key })
  const query = useQuery({ ...options, enabled, staleTime: 0, refetchOnMount: 'always' })
  const [revision, setRevision] = useState<string>()
  const save = useMutation(orpc.candidates.intakeDrafts.save.mutationOptions({
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: options.queryKey, exact: true, refetchType: 'none' })
      onSaved()
    },
  }))
  const discard = useMutation(orpc.candidates.intakeDrafts.discard.mutationOptions({
    onSuccess: () => {
      setRevision(undefined)
      cache.setQueryData(options.queryKey, null)
      save.reset()
    },
  }))
  const loading = enabled && !query.isFetchedAfterMount && !query.isError
  const saved = loading || query.isError ? undefined : query.data
  const busy = save.isPending || discard.isPending
  const pendingResume = !!saved && !revision
  return {
    revision,
    busy,
    loading,
    pendingResume,
    canSave: !loading && !query.isError && !pendingResume && !busy,
    error: save.error ?? discard.error ?? query.error,
    retry: query.isError ? () => void query.refetch() : undefined,
    resume: (dirty: boolean) => {
      if (!saved || busy || (dirty && !window.confirm('Replace the changes on this form with the saved draft?'))) return
      setRevision(saved.revision)
      return saved.details
    },
    save: (details: IntakeDraftSave['details']) => {
      if (loading || query.isError || pendingResume || busy) return
      save.mutate({ ...key, details, expected: revision ?? null })
    },
    discard: () => {
      if (saved && !busy && window.confirm('Discard the saved progress?'))
        discard.mutate({ ...key, expected: saved.revision })
    },
  }
}

