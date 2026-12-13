import { GitBranch, Info } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// the steps' fixed names; the last two are the chain's own role names (data), so bars - change with RecruitmentApprovalPanel
const STEPS = ['HR submission', 'Reporting Manager', 'HOD', null, null] as const
const WHO = ['w-16', 'w-32', 'w-36', 'w-36', 'w-32']
// on the Next action column's grey the page's bar colour hardly shows - a little darker there
const onGrey = 'bg-foreground/[0.07]'

// Loading placeholder for the hiring approval panel (RecruitmentApprovalPanel), as it looks once a review was sent: the
// same card, the heading and the "Review v" pill, the chain line, the five steps, "Approval history", and the Next action
// column with its LOI line, the next step's title and its actions. The status, names and labels that depend on the
// review are bars. Used on its own while the review loads and inside the candidate page's skeleton (CandidatePageSkeleton).
export function HiringApprovalSkeleton({ label = 'Loading hiring approval' }: { label?: string }) {
  return (
    <section role="status" aria-label={label} className="rounded-3xl border border-border/45 bg-card shadow-card">
      <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 p-4 sm:p-5">
          <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            {/* the heading's own size and line height, so the bar sits where the heading will */}
            <div className="mt-1 flex h-[1.25em] min-w-0 items-center text-[clamp(1.2rem,2.1vw,1.65rem)]">
              <Skeleton className="h-[0.8em] w-40 max-w-full rounded-lg sm:w-56" />
            </div>
            <span className="flex items-center gap-1 rounded-full border border-border/60 bg-surface-2/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">
              Review v<Skeleton className="h-3 w-3 rounded-sm" />
            </span>
          </header>
          <p className="mt-1 flex h-4 items-center gap-1.5 text-xs text-muted-foreground">
            <GitBranch className="size-3.5 shrink-0" aria-hidden />
            <Skeleton className="h-3 w-72 max-w-full rounded-full" />
          </p>
          <ol aria-label="Approval steps" className="relative mt-4 grid min-w-0 gap-0.5 sm:grid-cols-5 sm:gap-2">
            {STEPS.map((step, i) => (
              <li key={i} className="relative flex min-h-11 min-w-0 items-center gap-3 sm:block">
                {i < STEPS.length - 1 && <span aria-hidden className="absolute top-1/2 left-3.5 h-[calc(100%+2px)] w-px bg-border sm:top-3.5 sm:left-4 sm:h-px sm:w-[calc(100%+0.5rem)]" />}
                <span className="relative z-[1] grid size-7 shrink-0 place-items-center rounded-full border border-border bg-card text-xs font-medium text-muted-foreground">{i + 1}</span>
                <div className="min-w-0 flex-1 py-0.5 sm:mt-2 sm:py-0">
                  {step ? (
                    <span className="block text-xs leading-snug font-semibold text-foreground">{step}</span>
                  ) : (
                    <span className="flex h-[1.375em] items-center text-xs"><Skeleton className="h-3 w-20 max-w-full rounded-full" /></span>
                  )}
                  <span className="mt-0.5 flex h-[1.375em] items-center text-xs"><Skeleton className={cn('h-2.5 max-w-full rounded-full', WHO[i])} /></span>
                </div>
              </li>
            ))}
          </ol>
          {/* drawn as the real <summary> is, without opening */}
          <div className="mt-3 border-t border-border/55 pt-2.5">
            <span className="list-item list-inside text-xs font-medium text-foreground [list-style-type:disclosure-closed]">Approval history</span>
          </div>
        </div>
        <aside className="flex min-w-0 flex-col justify-center gap-2 rounded-b-3xl border-t border-border/45 bg-surface-2/75 p-4 sm:p-5 lg:rounded-r-3xl lg:rounded-bl-none lg:border-t-0 lg:border-l">
          <div className="flex items-center gap-2">
            {/* its icon follows the review's state */}
            <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border/60 bg-card" />
            <p className="text-xs font-medium text-muted-foreground">Next action</p>
          </div>
          {/* the LOI the review was sent with: its name (as wide as a typical one, so it wraps where a real one does -
              under "LOI" in the column beside, on the same line on a phone), then "View LOI" */}
          <p className="flex flex-wrap items-center gap-x-2 text-xs">
            <span className="text-muted-foreground">LOI</span>
            <span className="flex h-4 items-center"><Skeleton className={cn('h-3 w-60 max-w-full rounded-full', onGrey)} /></span>
            <span className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'pointer-events-none h-8 px-2' })}>View LOI</span>
          </p>
          <p className="flex items-center gap-1.5 text-base leading-snug font-semibold">
            <Skeleton className={cn('h-4 w-32 rounded-full', onGrey)} />
            <span className="inline-grid size-7 shrink-0 place-items-center text-muted-foreground"><Info aria-hidden className="size-4" /></span>
          </p>
          {/* the actions - their labels follow the candidate's status */}
          <Skeleton className={cn('mt-1 h-9 w-36 rounded-full', onGrey)} />
          <Skeleton className={cn('h-9 w-52 max-w-full rounded-full', onGrey)} />
          <div className="mt-0.5 flex h-9 items-center"><Skeleton className={cn('h-3 w-28 rounded-full', onGrey)} /></div>
        </aside>
      </div>
    </section>
  )
}
