import { type ReactNode, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RangePager, SearchPill } from './RunPanel'
import { isNamed, usePaged } from './usePaged'

const PAGE = 20

// Everyone of a card that has room for a few (2027-01-02): all of them in a dialog, found by name or code, a page at a time.
// `row`: one person, as the card draws them; `foot`: where to go on from here.
export function ListDialog<T extends { name?: string | null; employeeCode: string }>({ title, items, keyOf, row, foot, close }: { title: string; items: readonly T[]; keyOf: (item: T) => string | number; row: (item: T) => ReactNode; foot?: ReactNode; close: () => void }) {
  const [search, setSearch] = useState('')
  const { rows, pager } = usePaged(items.filter((i) => isNamed(i, search)), PAGE, search)
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[85svh] flex-col gap-3 rounded-3xl p-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="pr-8 text-lg font-medium tracking-tight">{title}</DialogTitle>
        </DialogHeader>
        {items.length > PAGE / 2 && <SearchPill className="sm:w-full" value={search} onChange={setSearch} />}
        <div data-list className="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2">
          {rows.length ? <ul className="divide-y divide-foreground/8">{rows.map((i) => <li key={keyOf(i)}>{row(i)}</li>)}</ul> : <p className="py-6 text-center text-sm text-muted-foreground">Nobody matches. Try another name or code.</p>}
        </div>
        <RangePager label="Pages" {...pager} />
        {foot}
      </DialogContent>
    </Dialog>
  )
}
