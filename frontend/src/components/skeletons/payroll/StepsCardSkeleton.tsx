import { Info, type LucideIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// The charcoal steps card while it loads - the Payroll page's and a run's (pages/payroll/components/StepsCard; change both
// together): its title, the steps with their marks and the lit step's button. `fold`: a phone shows one step
export function StepsCardSkeleton({ title, label, steps, fold, className }: { title: string; label: string; steps: readonly { label: string; icon: LucideIcon }[]; fold?: boolean; className?: string }) {
  return (
    <section role="status" aria-label={label} className={cn('crextio-dark-surface min-w-0 p-3 text-hero-foreground', className)}>
      <div className="flex items-start justify-between gap-3 px-2.5 pt-2 pb-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-xl font-medium tracking-tight">
            {title}
            <span className="grid size-7 place-items-center text-hero-muted">
              <Info aria-hidden className="size-4" />
            </span>
          </p>
          <Skeleton className="h-4 w-40 bg-hero-foreground/10" />
        </div>
        <Skeleton className="h-9 w-12 bg-hero-foreground/10" />
      </div>
      <ol className="pay-steps" data-fold={fold ? 'first' : undefined}>
        {steps.map(({ label: step, icon: Icon }) => (
          <li key={step} data-step="later">
            <span className="pay-chip">
              <Icon aria-hidden className="size-4" strokeWidth={1.75} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">{step}</span>
              <Skeleton className="my-0.5 block h-3 w-24 bg-hero-foreground/10" />
            </span>
            <span className="pay-tick" />
          </li>
        ))}
      </ol>
      {/* the lit step's button */}
      <Skeleton className="mx-2.5 mt-3 mb-1.5 h-9 w-36 rounded-full bg-hero-foreground/10" />
      {fold && <p className="mx-2.5 flex min-h-9 items-center text-xs text-hero-muted underline underline-offset-4 sm:hidden">All {steps.length} steps</p>}
    </section>
  )
}
