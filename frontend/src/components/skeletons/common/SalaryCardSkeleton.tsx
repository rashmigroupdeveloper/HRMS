import { Wallet } from 'lucide-react'
import { InfoCard } from '@/components/ProfileCards'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const SALARY_TILES = ['Fixed CTC / year', 'Performance pay / year', 'Total CTC / year', 'Effective from']

// The salary in effect as SalaryCard draws it - the four CTC tiles (real labels; change both together with SalaryCard),
// then the monthly breakup with its real headings. Shared by the profile's Salary tab and the Salaries page's one-employee
// view (moved to common/ 2026-12-19).
export function SalaryCardSkeleton({ label = 'Loading the salary' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <section className="grid grid-cols-2 gap-2 surface-card p-3 shadow-card lg:grid-cols-4">
        {SALARY_TILES.map((tile, i) => (
          <div key={tile} className={cn('rounded-2xl px-3.5 py-3', i === 2 ? 'bg-gold/25' : 'bg-surface-2/70')}>
            <p className="text-xs text-muted-foreground">{tile}</p>
            <p className="mt-0.5 flex h-7 items-center">
              <Skeleton className="h-5 w-24 rounded-full bg-card" />
            </p>
          </div>
        ))}
      </section>
      <InfoCard icon={Wallet} title="Monthly breakup" aside={<Skeleton className="h-5 w-24 rounded-full" />}>
        <table className="w-full text-sm [&_td+td]:pl-3">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">Component</th>
              <th className="py-1 text-right font-medium">Monthly</th>
              <th className="py-1 text-right font-medium">Annual</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={3} className="pt-3 pb-1 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                Earnings
              </td>
            </tr>
            {['w-24', 'w-36', 'w-28', 'w-32'].map((width) => (
              <tr key={width} className="border-b border-dashed border-border/80">
                <td className="py-1.5">
                  <Skeleton className={cn('h-3.5 rounded-full', width)} />
                </td>
                <td className="py-1.5">
                  <Skeleton className="ml-auto h-3.5 w-16 rounded-full" />
                </td>
                <td className="py-1.5">
                  <Skeleton className="ml-auto h-3.5 w-20 rounded-full" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </InfoCard>
    </div>
  )
}
