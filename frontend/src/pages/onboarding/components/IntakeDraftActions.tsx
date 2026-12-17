import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { FormError } from '@/components/FormError'
import type { IntakeDraftSave, useIntakeDraft } from './useIntakeDraft'

export function IntakeDraftActions({ draft, read, restore, disabled, dirty, part = 'all' }: {
  draft: ReturnType<typeof useIntakeDraft>
  read: () => IntakeDraftSave['details']
  restore?: (details: IntakeDraftSave['details']) => void
  disabled: boolean
  dirty?: boolean
  part?: 'all' | 'resume' | 'save'
}) {
  if (part === 'resume' && !draft.pendingResume && !draft.loading) return null
  const resume = () => {
    const details = draft.resume(!!dirty)
    if (details) restore?.(details)
  }
  return <div className="flex flex-wrap items-center gap-2">
    {part !== 'save' && draft.loading && <Skeleton role="status" aria-label="Checking for a saved draft" className="h-9 w-36 rounded-xl" />}
    {part !== 'save' && draft.pendingResume && <>
      <Button variant="outline" disabled={disabled} onClick={resume}>Resume saved draft</Button>
      <Button variant="ghost" disabled={disabled} onClick={draft.discard}>Discard saved draft</Button>
    </>}
    {part !== 'resume' && <>
      <Button variant="outline" disabled={disabled || !draft.canSave} onClick={() => draft.save(read())}>Save draft</Button>
      <FormError error={draft.error} />
      {draft.retry && <Button variant="ghost" disabled={disabled} onClick={draft.retry}>Retry draft lookup</Button>}
    </>}
  </div>
}
