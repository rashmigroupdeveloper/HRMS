import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, ExternalLink, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { client } from '@/lib/orpc'
import { errorMessage } from '@/lib/utils'

// The last step of sending a hiring review (the user, 2026-12-22): the LOI exactly as it will be written, shown before
// the final "Yes, submit". A letter that cannot be made ("The letter needs: ...") shows why and offers no submit - the
// server refuses the review too.
export function LoiCheck({ candidateId, templateId, templateName, version, pending, error, onBack, onSubmit }: {
  candidateId: number
  templateId: number
  templateName: string
  // the candidate's version: a changed candidate writes the letter again
  version: string
  pending: boolean
  error: unknown
  onBack: () => void
  onSubmit: () => void
}) {
  const file = useQuery({
    queryKey: ['hiring-review-loi-check', candidateId, templateId, version],
    queryFn: () => client.candidates.offerLetters.preview({ id: candidateId, templateId }),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  })
  const url = useMemo(() => (file.data ? URL.createObjectURL(file.data) : null), [file.data])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  return (
    <>
      <DialogHeader className="min-w-0 pr-10">
        <DialogTitle className="flex items-center gap-2 text-xl font-light tracking-tight">
          Check the Letter of Intent
          <InfoTip label="About checking the LOI">Every reviewer opens this LOI, and once the review is approved it is the one sent to the candidate. The LOI number is given when it is sent. To change what it says, go back, close this and edit the offer.</InfoTip>
        </DialogTitle>
        <p className="truncate text-sm text-muted-foreground">{templateName}</p>
      </DialogHeader>
      <div className="h-[min(65dvh,46rem)] min-h-0 overflow-hidden rounded-2xl bg-surface-2">
        {file.isPending ? (
          <Skeleton role="status" aria-label="Writing the Letter of Intent" className="size-full rounded-2xl" />
        ) : file.error ? (
          <p role="alert" className="flex items-start gap-2 p-4 text-sm text-negative-ink">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{errorMessage(file.error)}<span className="mt-1 block text-foreground">The review cannot be submitted with this LOI. Fix it, or go back and choose another LOI.</span></span>
          </p>
        ) : (
          <iframe src={url!} title={`Letter of Intent: ${templateName}`} className="size-full border-0" />
        )}
      </div>
      <FormError error={error} />
      <DialogFooter className="gap-2 sm:justify-between">
        <Button type="button" variant="secondary" disabled={pending} onClick={onBack}><ArrowLeft aria-hidden /> Back</Button>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={!url} onClick={() => url && window.open(url, '_blank', 'noopener')}><ExternalLink aria-hidden /> Open in new tab</Button>
          <Button type="button" variant="gold" disabled={!url || pending} onClick={onSubmit}>{pending ? 'Submitting…' : 'Yes, submit for approval'} <ChevronRight aria-hidden /></Button>
        </div>
      </DialogFooter>
    </>
  )
}
