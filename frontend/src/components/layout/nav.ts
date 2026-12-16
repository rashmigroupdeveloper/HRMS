import type { LucideIcon } from 'lucide-react'

// The app shell's page list (AppLayout): the everyday pages in the pill bar, the rest under "More" in groups.
// `short`: a shorter name where space is tight; `also`: other pages the item stands for (Leave: My leave, Holidays and
// Team leave); `end`: only its own address (Home). A "More" page has its `group`, an `icon` and a one-line `hint`
// (what it is for) - the More panel and the phone's Menu show them.
export type NavGroup = 'main' | 'lifecycle' | 'time' | 'money' | 'facilities' | 'team' | 'setup'
export type NavItem = { to: string; label: string; short?: string; count?: number; also?: string[]; end?: boolean; group?: NavGroup; icon?: LucideIcon; hint?: string }

// the groups in the order they are shown: the most used first, the least used last - one fixed order for everyone (the
// user, 2026-12-14); a group with no page the role may open is left out. The pages inside a group follow the same rule
// (their order in AppLayout's list).
export const NAV_GROUPS: readonly { key: NavGroup; title: string }[] = [
  // the everyday pages that did not fit in the pill bar (AppLayout, 2026-12-16)
  { key: 'main', title: 'Everyday pages' },
  { key: 'money', title: 'Pay & money' },
  { key: 'lifecycle', title: 'Joining to exit' },
  { key: 'time', title: 'Time & attendance' },
  { key: 'team', title: 'My team' },
  { key: 'facilities', title: 'Facilities' },
  { key: 'setup', title: 'Setup & admin' },
]

// each group's icon tile colour (the shared tokens), so a group is found by colour as well as by its title
export const GROUP_TINT: Record<NavGroup, string> = {
  main: 'bg-surface-2 text-foreground',
  lifecycle: 'bg-gold-soft text-foreground',
  time: 'bg-info/15 text-info-ink',
  money: 'bg-positive/15 text-positive-ink',
  facilities: 'bg-warning/15 text-warning-ink',
  team: 'bg-gold-soft text-foreground',
  setup: 'bg-surface-2 text-foreground',
}

export const isCurrent = (item: NavItem, pathname: string) =>
  item.end ? pathname === item.to : [item.to, ...(item.also ?? [])].some((to) => pathname === to || pathname.startsWith(`${to}/`))

// the More pages by group, in NAV_GROUPS' order, the groups with none left out (a page given no group is never lost -
// it goes under Setup & admin)
export const byGroup = (items: NavItem[]) =>
  NAV_GROUPS.map((g) => ({ ...g, items: items.filter((item) => (item.group ?? 'setup') === g.key) })).filter((g) => g.items.length > 0)
