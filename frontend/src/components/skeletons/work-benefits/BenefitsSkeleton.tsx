import { ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { BENEFIT_COLUMNS, BENEFIT_GRID } from '@/pages/work-benefits/components/benefit-labels'
export function BenefitsSkeleton() {
  return <div role="status" aria-label="Loading requests"><div className={`hidden gap-4 px-3 py-2 text-xs text-muted-foreground sm:grid ${BENEFIT_GRID}`}>{BENEFIT_COLUMNS.map(label=><span key={label}>{label}</span>)}</div>{[0,1,2].map(i=><div key={i} className={`grid gap-3 border-t px-3 py-4 ${BENEFIT_GRID}`}><div className="space-y-1"><Skeleton className="h-4 w-36"/><Skeleton className="h-3 w-20"/></div><Skeleton className="h-4 w-32"/><Skeleton className="h-4 w-20"/><Skeleton className="h-5 w-24"/><Button variant="ghost" size="sm" disabled>Review <ArrowUpRight className="size-3.5"/></Button></div>)}</div>
}
export function BenefitFactsSkeleton({variant='details'}:{variant?:'details'|'form'|'preview'}){
 if(variant==='preview') return <div role="status" aria-label="Loading overtime calculation" className="rounded-xl bg-hero p-4"><Skeleton className="h-4 w-52 bg-hero-foreground/10"/><Skeleton className="mt-1 h-7 w-56 bg-hero-foreground/10"/><Skeleton className="mt-2 h-3 w-60 bg-hero-foreground/10"/></div>
 if(variant==='form') return <div role="status" aria-label="Loading eligible leave types" className="grid gap-x-3 gap-y-2.5 sm:grid-cols-2">{['Leave type','Days to encash','Reason'].map(label=><div key={label} className={label==='Reason'?'sm:col-span-2':''}><p className="mb-1 text-sm">{label} <span className="text-negative-ink">*</span></p><Skeleton className={label==='Reason'?'h-20 w-full rounded-xl':'h-9 w-full rounded-xl'}/></div>)}</div>
 return <div role="status" aria-label="Loading request details" className="rounded-xl bg-surface-2 p-3"><Skeleton className="h-4 w-3/4"/><p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">Policy version <Skeleton className="h-3 w-4"/> · valued on final approval</p></div>
}

export function BenefitPolicySkeleton(){return <div role="status" aria-label="Loading company policy" className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3"><Skeleton className="h-4 w-44"/><Skeleton className="h-8 w-36 rounded-full"/></div>}
export function TransferBalancesSkeleton(){return <div role="status" aria-label="Loading transfer balances" className="space-y-2">{[0,1].map(i=><div key={i} className="flex justify-between gap-3"><Skeleton className="h-4 w-28"/><Skeleton className="h-4 w-20"/></div>)}</div>}
