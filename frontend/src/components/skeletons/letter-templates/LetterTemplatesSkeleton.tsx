import { Skeleton } from '@/components/ui/skeleton'
import { KIND, KIND_HINT, KIND_ORDER } from '@/pages/letter-templates/components/labels'

export function LetterTemplatesSkeleton() {
  return <div role="status" aria-label="Loading letter templates" className="grid items-start gap-x-6 gap-y-5 lg:grid-cols-2">
    {KIND_ORDER.map(kind => <section key={kind} className="space-y-2">
      <div><h2 className="text-lg font-light tracking-tight">{KIND[kind]}</h2><p className="text-xs text-muted-foreground">{KIND_HINT[kind]}</p></div>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-card px-4 py-3 shadow-card">
        <div className="space-y-2"><Skeleton className="h-5 w-44" /><Skeleton className="h-3 w-60 max-w-full" /></div>
        <span className="inline-flex h-8 items-center rounded-full bg-surface-2 px-3 text-sm">View</span>
      </div>
    </section>)}
  </div>
}
