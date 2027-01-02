import { useState } from 'react'
import { ChevronDown, Download, Factory, RefreshCw, Trash2, Undo2 } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { client } from '@/lib/orpc'
import { downloadFile } from '@/lib/utils'
import { REFRESH_LABEL, REGISTER_DRAFT_HINT, REGISTER_LABEL } from './payroll-labels'
import type { RunView } from './run-steps'

type Group = keyof typeof SALES_CLASSIFICATION

// Everything else a run offers, in one menu (2027-01-02): copying its people again, the salary register as Excel (for
// everyone or one sales group; marked DRAFT until the run is final) and the plant summary - once the pay is worked out, for
// those who see salaries - and withdrawing or removing it. Nothing to offer = no menu. `onWithdraw` / `onRemove`: only for
// someone who may.
export function RunTools({ run, onRefresh, onWithdraw, onRemove }: { run: RunView; onRefresh: () => void; onWithdraw?: () => void; onRemove?: () => void }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sheets = !!run.computedAt && run.classificationsVerified && !run.salaryHidden
  const download = async (salesGroup?: Group) => {
    setPending(true)
    setError(null)
    try {
      await downloadFile(() => client.payroll.register.export({ runId: run.id, salesGroup }), setError)
    } finally {
      setPending(false)
    }
  }
  if (!run.canChange && !sheets && !onWithdraw && !onRemove) return null
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="secondary" className="h-10 rounded-full bg-card px-4 shadow-card hover:bg-surface-2" aria-busy={pending} />}>
          {pending ? 'Preparing…' : 'Run tools'}
          <ChevronDown aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 rounded-2xl p-2">
          {run.canChange && (
            <DropdownMenuItem className="min-h-9" onClick={onRefresh}>
              <RefreshCw aria-hidden />
              {REFRESH_LABEL}
            </DropdownMenuItem>
          )}
          {sheets && (
            <>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="min-h-9" disabled={pending}>
                  <Download aria-hidden />
                  {REGISTER_LABEL}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56 rounded-2xl p-2">
                  <p className="px-1.5 pb-1 text-xs text-muted-foreground">{run.status === 'FINALISED' ? 'Excel' : REGISTER_DRAFT_HINT}</p>
                  <DropdownMenuItem className="min-h-9" onClick={() => void download()}>
                    All employees
                  </DropdownMenuItem>
                  {(Object.entries(SALES_CLASSIFICATION) as [Group, string][]).map(([key, label]) => (
                    <DropdownMenuItem key={key} className="min-h-9" onClick={() => void download(key)}>
                      {label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem className="min-h-9" render={<Link to={`/manage/payroll/plant-report?source=PAYROLL&runId=${run.id}`} />}>
                <Factory aria-hidden />
                Plant summary
              </DropdownMenuItem>
            </>
          )}
          {(onWithdraw || onRemove) && (run.canChange || sheets) && <DropdownMenuSeparator />}
          {onWithdraw && (
            <DropdownMenuItem className="min-h-9" onClick={onWithdraw}>
              <Undo2 aria-hidden />
              Withdraw from approval
            </DropdownMenuItem>
          )}
          {onRemove && (
            <DropdownMenuItem className="min-h-9" variant="destructive" onClick={onRemove}>
              <Trash2 aria-hidden />
              {run.settlement ? 'Remove settlement' : 'Remove this run'}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <span role="alert" className="max-w-72 text-right text-xs text-negative-ink">
          {error}
        </span>
      )}
    </span>
  )
}
