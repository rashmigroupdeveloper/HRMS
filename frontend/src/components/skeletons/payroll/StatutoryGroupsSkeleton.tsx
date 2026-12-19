import type { LucideIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { GroupColumns, GroupPanel } from '@/pages/payroll/components/StatutoryCard'
import { groupWeight } from '@/pages/payroll/components/statutory-labels'

// Rates or due dates while they load (Payroll › Statutory settings): the real group cards - their icons and names, in
// the same balanced columns - with value bars in each figure's place: the name and the line under it on the left, the
// figure and its unit on the right, room for the change / remove menu when the viewer may change them. `chip`: the
// rows start with a State's code (professional tax, LWF due dates).
export function StatutoryGroupsSkeleton({ groups, actions, label }: { groups: { title: string; icon: LucideIcon; rows: number; chip: boolean }[]; actions: boolean; label: string }) {
  return (
    <div role="status" aria-label={label}>
      <GroupColumns
        groups={groups}
        weight={(g) => groupWeight(g.rows)}
        render={(g) => (
          <GroupPanel key={g.title} title={g.title} icon={g.icon} count={<Skeleton className="inline-block h-3.5 w-4 align-middle" />}>
            <ul className="mt-1 divide-y divide-border/60">
              {Array.from({ length: g.rows }, (_, i) => (
                <li key={i} className="py-3 first:pt-2 last:pb-0">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      {g.chip ? (
                        <span className="flex items-center gap-2.5"><Skeleton className="h-7 w-9 shrink-0 rounded-lg" /><Skeleton className="h-4 w-28" /></span>
                      ) : (
                        <Skeleton className="my-0.5 h-4" style={{ width: `${[45, 60, 38, 52][i % 4]}%` }} />
                      )}
                      <Skeleton className="mt-1.5 h-3" style={{ width: `${[70, 58, 64, 75][i % 4]}%` }} />
                    </div>
                    <div className="flex shrink-0 flex-col items-end">
                      <Skeleton className="my-0.5 h-5 w-16" />
                      <Skeleton className="mt-1 h-3 w-12" />
                    </div>
                    {actions && <span className="size-9 shrink-0" />}
                  </div>
                </li>
              ))}
            </ul>
          </GroupPanel>
        )}
      />
    </div>
  )
}
