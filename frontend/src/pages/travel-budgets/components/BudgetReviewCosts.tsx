import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import type { ApprovalBudgetRow, Budget } from '../travel-budget-labels'
import { BudgetFields } from './BudgetEditor'

export function BudgetReviewCosts({ row, expectedStepId, close, saved }: {
  row: ApprovalBudgetRow; expectedStepId: number; close: () => void; saved: () => void
}) {
  const start = row.reviewDraft?.revised ?? row.budget
  const [budget, setBudget] = useState(start)
  const [reason, setReason] = useState(row.reviewDraft?.reason ?? '')
  const [closed, setClosed] = useState(false)
  const mutate = useMutation(orpc.travelBudgets.reviewCosts.mutationOptions({ onSuccess: () => { setClosed(true); saved() } }))
  const dirty = JSON.stringify(budget) !== JSON.stringify(start) || reason !== (row.reviewDraft?.reason ?? '')
  const update = <K extends keyof Budget>(key: K, value: Budget[K]) => setBudget(current => ({ ...current, [key]: value }))
  const apply = (action: 'approve' | 'sendBack' | 'save' | 'revert') =>
    mutate.mutate({ id: row.id, revision: row.revision, expectedStepId, action, reason, budget })
  return <FormDrawer width={740} title="Review and edit budget" description={`${row.reference} · ${row.budget.travelType} · ${row.budget.travelMonth} · ${row.budget.currency}`}
    onClose={close} closed={closed} busy={mutate.isPending} dirty={!closed && dirty} footer={<div className="space-y-2">
      <FormError error={mutate.error} />
      <div className="flex flex-wrap justify-end gap-2">
        <DrawerCancel />
        {row.reviewDraft && <Button variant="ghost" disabled={mutate.isPending} onClick={() => apply('revert')}>Revert saved edits</Button>}
        <Button variant="secondary" disabled={mutate.isPending || !dirty} onClick={() => apply('save')}>Save edits</Button>
        <Button variant="secondary" disabled={mutate.isPending || reason.trim().length < 3} onClick={() => apply('sendBack')}>Save and send back</Button>
        <Button variant="gold" disabled={mutate.isPending || (!dirty && !row.reviewDraft)} onClick={() => apply('approve')}>Save and approve</Button>
      </div>
    </div>}>
    <p className="text-sm text-muted-foreground">Revised amounts must stay within the employee’s submitted amounts and travel policy.</p>
    <BudgetFields budget={budget} update={update} options={row.reviewOptions} seaReviewer={row.snapshot?.seaReviewer} review />
    <label className="grid gap-1 text-sm">Decision note<Textarea value={reason} onChange={e => setReason(e.target.value)} /></label>
  </FormDrawer>
}
