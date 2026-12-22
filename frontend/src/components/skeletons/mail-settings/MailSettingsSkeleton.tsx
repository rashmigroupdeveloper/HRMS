import { Skeleton } from '@/components/ui/skeleton'
import { ALL_HEADING, BLOCKED_HEADINGS, BLOCKED_TITLE, EVERY_REQUEST_TYPE, REQUEST_TYPE_HEADING, type MailTab } from '@/pages/mail-settings/mail-settings-labels'

// Loading placeholder for the E-mail settings page, drawn like the tab that is open: the group cards with a switch row
// per e-mail, the approval notices' table (its own headings and first row are real text - the notices' and request
// types' names come with the data), or the "never e-mail" list with its title and column headings.
export function MailSettingsSkeleton({ tab, label = 'Loading' }: { tab: MailTab; label?: string }) {
  if (tab === 'approvals') return <ApprovalsSkeleton label={label} />
  if (tab === 'blocked') return <BlockedSkeleton label={label} />
  return (
    <div role="status" aria-label={label} className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
      {[2, 5, 3, 5, 3, 3].map((rows, card) => (
        <section key={card} className="surface-card p-4">
          <div className="flex h-5 items-center justify-between gap-2">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-14" />
          </div>
          <ul className="mt-2 divide-y divide-border/60">
            {Array.from({ length: rows }, (_, i) => (
              <li key={i} className="flex min-h-11 items-center gap-2.5 py-1.5">
                <Skeleton className="size-4 rounded-[4px]" />
                <Skeleton className="h-3.5" style={{ width: `${9 + ((i * 5 + card * 3) % 8)}rem` }} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function ApprovalsSkeleton({ label }: { label: string }) {
  // (the checkbox is a flex box: centred by its margins, not by text-center)
  const cell = 'px-2 py-2 text-center [&_[data-slot=checkbox]]:mx-auto'
  const box = <Skeleton className="mx-auto size-4 rounded-[4px]" />
  return (
    <section role="status" aria-label={label} className="surface-card overflow-x-auto p-2 sm:p-3">
      <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col" className="px-2 py-2 text-left font-medium">
              {REQUEST_TYPE_HEADING}
            </th>
            <th scope="col" className={`${cell} font-medium`}>
              {ALL_HEADING}
            </th>
            {Array.from({ length: 5 }, (_, i) => (
              <th key={i} scope="col" className={cell}>
                <span className="inline-flex h-7 items-center">
                  <Skeleton className="h-3 w-16" />
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="bg-surface-2/60">
            <th scope="row" className="rounded-l-xl px-2 py-2 text-left font-medium">
              {EVERY_REQUEST_TYPE}
            </th>
            {Array.from({ length: 6 }, (_, i) => (
              <td key={i} className={`${cell} ${i === 5 ? 'rounded-r-xl' : ''}`}>
                {box}
              </td>
            ))}
          </tr>
          {Array.from({ length: 14 }, (_, row) => (
            <tr key={row}>
              <th scope="row" className="border-t border-border/60 px-2 py-2 text-left">
                <span className="flex h-5 items-center">
                  <Skeleton className="h-3.5" style={{ width: `${7 + ((row * 3) % 7)}rem` }} />
                </span>
              </th>
              {Array.from({ length: 6 }, (_, i) => (
                <td key={i} className={`${cell} border-t border-border/60`}>
                  {box}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function BlockedSkeleton({ label }: { label: string }) {
  return (
    <section role="status" aria-label={label} className="surface-card min-w-0 overflow-hidden p-4">
      <div className="flex min-h-10 items-center">
        <h2 className="text-sm font-medium">{BLOCKED_TITLE}</h2>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              {BLOCKED_HEADINGS.map((heading) => (
                <th key={heading} scope="col" className="px-2 py-2 font-medium">
                  {heading}
                </th>
              ))}
              <th scope="col" className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 3 }, (_, i) => (
              <tr key={i} className="border-t border-border/60">
                <td className="px-2 py-2">
                  <span className="flex h-9 items-center">
                    <Skeleton className="h-3.5 w-52" />
                  </span>
                </td>
                <td className="px-2 py-2">
                  <Skeleton className="h-3.5 w-28" />
                </td>
                <td className="px-2 py-2">
                  <Skeleton className="h-3 w-40" />
                </td>
                <td className="px-2 py-2" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
