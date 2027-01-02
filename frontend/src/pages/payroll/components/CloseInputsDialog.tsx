import { useMutation, useQueryClient } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { orpc } from '@/lib/orpc'

// Closing a run's inputs (2026-12-09) - asked from the run's steps and from its Inputs tab
export function CloseInputsDialog({ runId, onClose }: { runId: number; onClose: () => void }) {
  const queryClient = useQueryClient()
  const close = useMutation({ ...orpc.payroll.inputs.close.mutationOptions(), onSuccess: onClose, onSettled: () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() }) })
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !close.isPending) onClose() }}>
      <DialogContent className="rounded-3xl sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Close the inputs?</DialogTitle>
          <DialogDescription>Nothing can be added, changed, removed or loaded from a sheet until they are reopened (with the reason). The pay can still be worked out, and the run can be sent for approval.</DialogDescription>
        </DialogHeader>
        <FormError error={close.error} />
        <DialogFooter>
          <DialogClose disabled={close.isPending} render={<Button type="button" variant="secondary" />}>Cancel</DialogClose>
          <Button disabled={close.isPending} onClick={() => close.mutate({ runId })}>{close.isPending ? 'Closing…' : 'Close inputs'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
