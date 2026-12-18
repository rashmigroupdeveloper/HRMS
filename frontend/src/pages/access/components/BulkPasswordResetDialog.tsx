import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'

export function BulkPasswordResetDialog({ onClose }: { onClose: () => void }) {
  const [codes, setCodes] = useState('')
  const [review, setReview] = useState(false)
  const queryClient = useQueryClient()
  const reset = useMutation(orpc.accounts.bulkResetPasswords.mutationOptions({
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.accounts.key() }),
  }))
  const employeeCodes = [...new Set(codes.toUpperCase().split(/[\s,;]+/).filter(Boolean))]
  const valid = employeeCodes.length > 0 && employeeCodes.length <= 25
  return (
    <FormDialog onOpenChange={(open) => { if (!open) onClose() }} dirty={codes !== '' && !reset.data} busy={reset.isPending}>
      <DialogHeader>
        <DialogTitle>Reset passwords in bulk</DialogTitle>
        <DialogDescription>Selected employees will be signed out. Each needs an email code and a new password before signing in again.</DialogDescription>
      </DialogHeader>
      {reset.data ? (
        <p role="status">Reset {reset.data.resetCount} logins.</p>
      ) : review ? (
        <p className="max-h-48 overflow-auto break-words text-sm"><strong>{employeeCodes.length} logins</strong> · {employeeCodes.join(', ')}</p>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="bulk-reset-codes">Employee codes (up to 25)</Label>
          <Textarea id="bulk-reset-codes" value={codes} onChange={(event) => setCodes(event.target.value)}
            placeholder="Enter one employee code per line" autoFocus />
        </div>
      )}
      <FormError error={reset.error} />
      <DialogFooter>
        <DialogCancel>{reset.data ? 'Done' : 'Cancel'}</DialogCancel>
        {!reset.data && (review ? (
          <>
            <Button variant="secondary" disabled={reset.isPending} onClick={() => { reset.reset(); setReview(false) }}>Back</Button>
            <Button variant="gold" disabled={reset.isPending} onClick={() => reset.mutate({ employeeCodes })}>
              {reset.isPending ? 'Resetting…' : 'Confirm reset'}
            </Button>
          </>
        ) : (
          <Button variant="gold" disabled={!valid} onClick={() => setReview(true)}>Review {employeeCodes.length} logins</Button>
        ))}
      </DialogFooter>
    </FormDialog>
  )
}
