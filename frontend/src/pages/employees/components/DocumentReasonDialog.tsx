import { useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'

// Shared confirmation-with-reason dialog for rejecting or soft-deleting employee documents.
export function DocumentReasonDialog({
  title,
  label,
  confirm,
  onClose,
  onConfirm,
}: {
  title: string
  label: string
  confirm: string
  onClose: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={!!reason.trim()} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <div className="space-y-1">
        <label htmlFor="doc-reason" className="text-xs font-medium text-muted-foreground">
          {label}
        </label>
        <Textarea id="doc-reason" className="rounded-xl" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <DialogFooter>
        <DialogCancel />
        <Button variant="destructive" disabled={!reason.trim()} onClick={() => onConfirm(reason.trim())}>
          {confirm}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
