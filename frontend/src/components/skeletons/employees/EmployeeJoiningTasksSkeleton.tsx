import { ListChecks } from 'lucide-react'
import { CardTitle } from '@/components/ProfileCards'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const TASK = ['w-40', 'w-48', 'w-36']
const DETAIL = ['w-72', 'w-64', 'w-80']

// Loading placeholder for the profile's "Joining tasks" card (EmployeeJoiningTasks): the real card and title, the
// count line, and the tasks as the real rows - the task with its team pill over the line of what was done, and the
// button on the right.
export function EmployeeJoiningTasksSkeleton({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <section role="status" aria-label={label} className="space-y-3 surface-card p-4 shadow-card sm:p-5">
      <div>
        <CardTitle icon={ListChecks}>Joining tasks</CardTitle>
        <div className="mt-1 flex h-4 items-center">
          <Skeleton className="h-3 w-44 rounded-full" />
        </div>
      </div>
      <ul className="divide-y">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex h-6 items-center gap-2">
                <Skeleton className={cn('h-3.5 max-w-full rounded-full', TASK[i % TASK.length])} />
                <Skeleton className="h-6 w-12 rounded-full" />
              </div>
              <div className="flex h-4 items-center">
                <Skeleton className={cn('h-3 max-w-full rounded-full', DETAIL[i % DETAIL.length])} />
              </div>
            </div>
            <Skeleton className="h-8 w-20 rounded-full" />
          </li>
        ))}
      </ul>
    </section>
  )
}
