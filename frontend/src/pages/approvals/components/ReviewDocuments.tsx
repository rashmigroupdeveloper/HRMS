import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, X } from 'lucide-react'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { RowsSkeleton } from '@/components/skeletons/common/RowsSkeleton'
import { Button } from '@/components/ui/button'
import { client, orpc } from '@/lib/orpc'
import { openPdf } from '@/lib/utils'
import { DOCUMENT_TYPE } from '@/pages/onboarding/components/labels'
import { ReasonDialog } from '@/pages/onboarding/components/ReasonDialog'

type ReviewDocument = Awaited<ReturnType<typeof client.candidates.recruitment.documents>>['documents'][number]

// The hiring review's documents (the user, 2026-12-18): every approver of the review opens them; its HR Head approves or
// rejects each one before their step - and so the CEO's - can be approved.
export function ReviewDocuments({ requestId }: { requestId: number }) {
  const cache = useQueryClient()
  const docs = useQuery(orpc.candidates.recruitment.documents.queryOptions({ input: { requestId } }))
  const [rejecting, setRejecting] = useState<ReviewDocument | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const decide = useMutation(orpc.candidates.recruitment.decideDocument.mutationOptions({
    onSuccess: () => { setRejecting(null); void cache.invalidateQueries({ queryKey: orpc.candidates.recruitment.documents.key({ input: { requestId } }) }) },
  }))
  const rows = docs.data?.documents ?? []
  const waiting = rows.filter((d) => d.verificationStatus !== 'VERIFIED').length
  const open = (d: ReviewDocument) => {
    setOpenError(null)
    void openPdf(() => client.candidates.recruitment.documentFile({ requestId, documentId: d.id }), setOpenError)
  }
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        Documents
        {docs.data?.canDecide && waiting > 0 && <Pill tone="warning">{waiting} to approve</Pill>}
      </h3>
      {docs.isPending ? <RowsSkeleton rows={2} rowClassName="h-11 rounded-xl" label="Loading the review documents" /> : (
        <ul className="space-y-1.5">
          {rows.length === 0 && <li className="text-xs text-muted-foreground">{docs.data?.hrHeadNamed ? 'No documents attached.' : 'Reviews sent before documents were required have none.'}</li>}
          {rows.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2/60 px-3 py-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{DOCUMENT_TYPE[d.type]}{d.label && <> · {d.label}</>}</span>
                <span className="block truncate text-xs text-muted-foreground">{d.fileName}</span>
                {d.verificationStatus === 'REJECTED' && d.rejectionReason && <span className="block text-xs text-negative-ink">Rejected: {d.rejectionReason}</span>}
              </span>
              <Pill tone={d.verificationStatus === 'VERIFIED' ? 'positive' : d.verificationStatus === 'REJECTED' ? 'negative' : 'warning'}>
                {d.verificationStatus === 'VERIFIED' ? 'Approved' : d.verificationStatus === 'REJECTED' ? 'Rejected' : 'Waiting for HR Head'}
              </Pill>
              <Button size="sm" variant="secondary" className="rounded-full" disabled={!d.available} onClick={() => open(d)}>{d.available ? 'Open' : 'Moved to employee record'}</Button>
              {docs.data?.canDecide && d.verificationStatus !== 'VERIFIED' && (
                <Button size="sm" variant="secondary" className="rounded-full" disabled={decide.isPending} onClick={() => decide.mutate({ requestId, documentId: d.id, approve: true })}><Check aria-hidden />Approve</Button>
              )}
              {docs.data?.canDecide && d.verificationStatus !== 'REJECTED' && (
                <Button size="sm" variant="ghost" className="rounded-full" disabled={decide.isPending} onClick={() => setRejecting(d)}><X aria-hidden />Reject</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <FormError error={docs.error ?? (rejecting ? null : decide.error)} />
      {openError && <p role="alert" className="mt-1 text-xs text-negative-ink">{openError}</p>}
      <ReasonDialog
        open={!!rejecting}
        onOpenChange={(o) => { if (!o) setRejecting(null) }}
        title="Reject this document?"
        description={rejecting ? `${DOCUMENT_TYPE[rejecting.type]} · ${rejecting.fileName}. HR is e-mailed to replace it; the review waits at your step.` : ''}
        confirmLabel="Reject"
        reasonRequired
        destructive
        pending={decide.isPending}
        error={decide.error}
        onConfirm={(reason) => rejecting && decide.mutate({ requestId, documentId: rejecting.id, approve: false, reason })}
      />
    </section>
  )
}
