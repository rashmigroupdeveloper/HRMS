import { ArrowUpRight, GitBranch, Info } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

// the steps' fixed names; the last two are the chain's own role names (data), so bars - change with RecruitmentApprovalPanel
const STEPS = ['HR submission', 'Reporting Manager', 'HOD', null, null] as const
const WHO = ['w-16', 'w-32', 'w-36', 'w-36', 'w-32']
// on the Next action column's grey the page's bar colour hardly shows - a little darker there
const onGrey = 'bg-foreground/[0.07]'

// Loading placeholder for the hiring approval panel (RecruitmentApprovalPanel), as it looks once a review was sent: the
// same card, the heading with the "Review v" pill and changing the approvers, the chain line, the steps' track, "Approval
// history", and the Next action column - its tile and title, the LOI and the actions. The status, names and labels that
// depend on the review are bars; the column stays grey (gold only once there is something to do). Used on its own while
// the review loads and inside the candidate page's skeleton (CandidatePageSkeleton).
export function HiringApprovalSkeleton({ label = 'Loading hiring approval' }: { label?: string }) {
  return (
    <section role="status" aria-label={label} className="surface-card shadow-card">
      <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 p-4 sm:p-5">
          <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {/* the heading's own size and line height, so the bar sits where the heading will */}
            <div className="flex h-[1.25em] min-w-0 items-center text-lg">
              <Skeleton className="h-4 w-36 max-w-full rounded-lg" />
            </div>
            <span className="flex items-center gap-1 rounded-full border border-border/60 bg-surface-2/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
              Review v<Skeleton className="h-3 w-3 rounded-sm" />
            </span>
            {/* changing the approvers - on a phone its pencil alone */}
            <span className="flex h-7 items-center px-2 max-sm:ml-auto max-sm:size-9 max-sm:justify-center max-sm:px-0"><Skeleton className="h-3 w-28 rounded-full max-sm:size-4 max-sm:rounded-md" /></span>
          </header>
          <p className="mt-1 flex h-4 items-center gap-1.5 text-xs text-muted-foreground">
            <GitBranch className="size-3.5 shrink-0" aria-hidden />
            <Skeleton className="h-3 w-72 max-w-full rounded-full" />
          </p>
          <ol aria-label="Approval steps" className="mt-3.5 grid min-w-0 gap-2 sm:grid-cols-5 sm:gap-3">
            {STEPS.map((step, i) => (
              <li key={i} className="flex min-w-0 gap-3 sm:block">
                <span aria-hidden className="w-1 shrink-0 self-stretch rounded-full bg-border sm:block sm:h-1.5 sm:w-full" />
                <div className="min-w-0 flex-1 sm:mt-2">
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
            <span className="list-item list-inside text-xs font-medium text-foreground [list-style-type:disclosure-closed] max-sm:py-2.5">Approval history</span>
          </div>
        </div>
        <aside className="flex min-w-0 flex-col gap-2.5 rounded-b-3xl border-t border-border/45 bg-surface-2/75 p-4 sm:p-5 lg:rounded-r-3xl lg:rounded-bl-none lg:border-t-0 lg:border-l">
          <div className="flex items-center gap-2.5">
            {/* its icon follows the review's state */}
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border/60 bg-card"><Skeleton className={cn('size-4 rounded-md', onGrey)} /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Next action</p>
              <p className="flex h-[1.375rem] items-center gap-0.5">
                <Skeleton className={cn('h-4 w-32 rounded-full', onGrey)} />
                <span className="inline-grid size-7 shrink-0 place-items-center text-muted-foreground"><Info aria-hidden className="size-4" /></span>
              </p>
            </div>
          </div>
          {/* the LOI the review was sent with - its name, a link */}
          <div className="text-xs">
            <p className="text-muted-foreground">LOI</p>
            <span className="flex h-4 items-center gap-0.5 max-sm:h-8">
              <Skeleton className={cn('h-3 w-56 max-w-full rounded-full', onGrey)} />
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
            </span>
          </div>
          {/* the actions - their labels follow the candidate's status */}
          <div className="flex flex-wrap gap-2">
            <Skeleton className={cn('h-9 w-36 rounded-full', onGrey)} />
            <Skeleton className={cn('h-9 w-52 max-w-full rounded-full', onGrey)} />
          </div>
        </aside>
      </div>
    </section>
  )
}
