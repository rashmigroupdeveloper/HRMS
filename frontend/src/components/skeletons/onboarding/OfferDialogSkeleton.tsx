import { Skeleton } from '@/components/ui/skeleton'

// Matches the offer drawer's section strip and compact disclosure cards while its approved vacancy loads.
export function OfferDialogSkeleton() {
  return <div role="status" aria-label="Loading approved vacancy" className="space-y-3"><div className="-mx-6 flex gap-2 overflow-hidden border-b border-border/60 bg-card px-6 py-3">{['Vacancy','Candidate','Background','Position','Dates','Pay','Stage pay','Documents','Joining link'].map(label=><span key={label} className="shrink-0 text-xs text-muted-foreground">{label}</span>)}</div>{['Approved vacancy','Candidate','Background at the interview','Position','Dates, probation and notice','Pay'].map((title,i)=><section key={title} className="rounded-2xl bg-card p-4 shadow-card"><h3 className="mb-3 text-sm font-medium">{title}</h3><div className="grid gap-3 sm:grid-cols-2">{Array.from({length:i===0?3:4},(_,j)=><div key={j} className="space-y-1.5"><Skeleton className="h-3 w-24"/><Skeleton className="h-9 w-full rounded-xl"/></div>)}</div></section>)}</div>
}
