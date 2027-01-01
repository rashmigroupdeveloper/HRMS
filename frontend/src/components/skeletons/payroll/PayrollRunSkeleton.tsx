import { Info } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { NET_PAY, type RUN_KIND, RUN_FIGURES, RUN_MONEY_LABELS, RUN_STEPS_TITLE } from '@/pages/payroll/components/payroll-labels'
import { RUN_FIGURE_ICONS, RUN_STEP, runStepsOf } from '@/pages/payroll/components/run-steps'
import { StepsCardSkeleton } from './StepsCardSkeleton'

// A pay run's page while payroll.get loads (redesigned with it, 2027-01-02): its title, its strip and figures, its steps and
// its pay. Change them together with PayrollRunPage, RunHeadline, RunSteps and RunPay.

// bars straight on the page's canvas, not on a card, need more of the text colour to be seen
const ON_CANVAS = 'bg-foreground/8'

export function RunTitleSkeleton() {
  return (
    <div role="status" aria-label="Loading the payroll run" className="min-w-0">
      <div className="payroll-title flex h-[1.1em] items-center gap-3">
        <Skeleton className={cn('h-8 w-52 sm:w-72', ON_CANVAS)} />
        <Skeleton className={cn('h-6 w-20 rounded-full', ON_CANVAS)} />
      </div>
      <p className="flex h-5 items-center">
        <Skeleton className={cn('h-3.5 w-64 max-w-full', ON_CANVAS)} />
      </p>
    </div>
  )
}

export function RunHeadlineSkeleton() {
  return (
    <div role="status" aria-label="Loading the run’s people" className="grid min-w-0 items-end gap-x-[3vw] gap-y-4 xl:grid-cols-[minmax(min-content,1fr)_auto]">
      <div className="min-w-0 xl:max-w-[46rem]">
        <Skeleton className={cn('ml-2 h-4 w-20', ON_CANVAS)} />
        <Skeleton className={cn('mt-1.5 h-9 w-full rounded-full', ON_CANVAS)} />
      </div>
      <ul className="pay-figures run-figures">
        {[0, 1, 2, 3].map((i) => {
          const Icon = RUN_FIGURE_ICONS[i]!
          return (
            <li key={RUN_FIGURES[i]}>
              <Icon aria-hidden strokeWidth={1.5} />
              <Skeleton className={cn('h-9 w-12 rounded-xl lg:h-14 lg:w-16', ON_CANVAS)} />
              <span>{RUN_FIGURES[i]}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function RunStepsSkeleton({ kind, pays, className }: { kind: keyof typeof RUN_KIND; pays: boolean; className?: string }) {
  return <StepsCardSkeleton title={RUN_STEPS_TITLE} label="Loading the run’s steps" steps={runStepsOf(kind, pays).map((key) => RUN_STEP[key])} fold className={className} />
}

// (nothing in its place for someone who may not see salaries: the page then has one line there)
export function RunPaySkeleton({ money }: { money: boolean }) {
  if (!money) return <Skeleton className={cn('h-5 w-96 max-w-full', ON_CANVAS)} />
  return (
    <section role="status" aria-label="Loading the pay" className="home-panel grid items-center gap-x-10 gap-y-4 px-5 py-4 md:grid-cols-[auto_minmax(0,1fr)]">
      <div className="min-w-0">
        <p className="flex items-center gap-1 text-sm font-medium">
          <i aria-hidden className="run-key" data-part="net" />
          {NET_PAY}
          <span className="-my-1.5 grid size-7 place-items-center text-muted-foreground">
            <Info aria-hidden className="size-4" />
          </span>
        </p>
        <p className="run-net flex h-[1em] items-center">
          <Skeleton className="h-9 w-44 rounded-xl" />
        </p>
      </div>
      <div className="min-w-0">
        <Skeleton className="h-3.5 w-full rounded-full" />
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-[repeat(3,auto)]">
          {RUN_MONEY_LABELS.map((label, i) => (
            <div key={label} className="min-w-0">
              <dt className="flex items-center text-xs text-muted-foreground">
                {i > 0 && <i aria-hidden className="run-key" data-part={i === 1 ? 'cut' : 'top'} />}
                <span className="truncate">{label}</span>
              </dt>
              <dd className="mt-0.5 flex h-6 items-center">
                <Skeleton className="h-4 w-20" />
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
