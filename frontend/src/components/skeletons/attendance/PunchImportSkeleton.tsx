import { FileSpreadsheet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

export function PunchImportSkeleton() {
  return <div role="status" aria-label="Checking the punch file" className="space-y-4">
    <section className="rounded-2xl bg-linear-to-br from-hero via-hero to-foreground/90 p-4 text-hero-foreground"><div className="flex items-start gap-3"><FileSpreadsheet aria-hidden className="size-5 text-hero-muted" /><div className="space-y-2"><Skeleton className="h-5 w-52 bg-hero-foreground/10" /><Skeleton className="h-3 w-64 max-w-full bg-hero-foreground/10" /></div></div><dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-hero-foreground/10 pt-3 text-xs">{['New', 'Duplicates', 'Blocked'].map(label => <div key={label} className="flex items-baseline gap-2"><dd><Skeleton className="h-6 w-6 bg-hero-foreground/10" /></dd><dt className="text-hero-muted">{label}</dt></div>)}</dl></section>
    <div className="flex flex-wrap justify-between gap-2"><div className="inline-flex rounded-full bg-surface-2 p-1"><Button disabled className="min-h-9 rounded-full text-xs">Daily In &amp; Out</Button><Button disabled variant="ghost" className="min-h-9 rounded-full text-xs">Source issues</Button></div><Button variant="secondary" disabled>Export</Button></div>
    <div className="flex justify-between gap-2"><Skeleton className="h-9 w-64 rounded-full" /><Button variant="secondary" disabled className="text-xs">Needs review</Button></div>
    <p className="text-xs text-muted-foreground">First In and last Out use labelled punches. Unclear days show no worked hours. Overnight Out stays with its shift.</p>
    <div className="hidden grid-cols-[2fr_1fr_.8fr_.8fr_1fr_1.2fr_.7fr] gap-3 py-2 text-xs text-muted-foreground md:grid">{['Employee', 'Work date', 'First In', 'Last Out', 'Worked', 'Check', 'Punches'].map(label => <span key={label}>{label}</span>)}</div>
    <ol className="divide-y divide-border/60">{[1, 2, 3].map(i => <li key={i} className="space-y-3 py-3 md:grid md:grid-cols-[2fr_1fr_.8fr_.8fr_1fr_1.2fr_.7fr] md:gap-3 md:space-y-0"><div className="space-y-1.5"><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-24" /></div><Skeleton className="h-4 w-20" /><div className="grid grid-cols-3 gap-3 md:contents">{['First In', 'Last Out', 'Worked'].map(label => <div key={label}><p className="mb-1 text-xs text-muted-foreground md:hidden">{label}</p><Skeleton className="h-4 w-12" /></div>)}</div><Skeleton className="h-5 w-20 rounded-full" /><Skeleton className="h-4 w-8" /></li>)}</ol>
  </div>
}
