import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// Asks before a step that removes or undoes something (a lay off entered by mistake, a planned job change, a joining task
// marked done) - no input to lose, so a plain dialog. Used by several features. A step that goes forward rather than undoes
// (skipping the formal offer, 2026-12-13) gives its own `cancel` wording and `tone: 'gold'`.
export function ConfirmDialog({
  title,
  description,
  confirm,
  cancel = 'Keep it',
  tone = 'destructive',
  pending,
  feedback,
  onConfirm,
  onClose,
}: {
  title: string
  description?: string
  confirm: string
  cancel?: string
  tone?: 'destructive' | 'gold'
  pending?: boolean
  feedback?: ReactNode
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-3xl sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {feedback}
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="secondary" />}>{cancel}</DialogClose>
          <Button variant={tone} disabled={pending} onClick={onConfirm}>
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
