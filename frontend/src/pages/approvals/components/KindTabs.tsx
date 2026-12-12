import { cn } from '@/lib/utils'
import { REQUEST_KINDS } from './request-kinds'

// A tab per kind of request, each with how many there are (stays usable while the list loads).
export function KindTabs({
  counts,
  total,
  chosen,
  onKind,
}: {
  counts: Map<string, number>
  total?: number
  chosen: string | null
  onKind: (kind: string | null) => void
}) {
  const chip = (active: boolean) =>
    cn(
      'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-colors sm:h-8',
      active ? 'bg-hero text-hero-foreground' : 'bg-card text-muted-foreground shadow-card hover:text-foreground',
    )
  const count = (n: number | undefined) => (n ? <span className="text-xs tabular-nums opacity-70">{n}</span> : null)
  return (
    <div role="tablist" aria-label="Kind of request" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]">
      <button type="button" role="tab" aria-selected={!chosen} className={chip(!chosen)} onClick={() => onKind(null)}>
        All {count(total)}
      </button>
      {REQUEST_KINDS.map(({ feature, tab, icon: Icon }) => (
        <button key={feature} type="button" role="tab" aria-selected={chosen === feature} className={chip(chosen === feature)} onClick={() => onKind(feature)}>
          <Icon aria-hidden className="size-3.5" /> {tab} {count(counts.get(feature))}
        </button>
      ))}
    </div>
  )
}
