import { Download } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn, downloadFile } from '@/lib/utils'

// A consistent report action. Each caller supplies its own typed, authorized API and current filters.
export function ExportButton({ load, disabled, className, title = 'Export to Excel for review and printing', label = 'Export', compact = false }: {
  // label: names the file when a page offers more than one export
  label?: string
  // compact: a 32px button for a dense toolbar (the Salaries table, 2026-12-19)
  load: () => Promise<Blob>; disabled?: boolean; className?: string; title?: string; compact?: boolean
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return <span className={cn('inline-flex min-w-0 flex-col items-end gap-1', className)}>
    <Button type="button" variant="secondary" className={cn('group/export gap-2 rounded-full shadow-card', compact ? 'h-8 px-3 text-xs' : 'h-10 min-w-28 px-4', ' transition-colors hover:bg-card active:translate-y-px motion-reduce:transform-none')} title={title} disabled={disabled || pending} aria-busy={pending} onClick={async () => {
      setPending(true)
      setError(null)
      try { await downloadFile(load, setError) } finally { setPending(false) }
    }}>
      <Download aria-hidden className="size-4 transition-transform duration-150 group-hover/export:-translate-y-0.5 motion-reduce:transform-none" />
      <span>{pending ? 'Exporting…' : label}</span>
    </Button>
    {error && <span role="alert" className="max-w-72 text-right text-xs text-negative-ink">{error}</span>}
  </span>
}
