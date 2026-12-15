import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { CalendarDays, Check } from 'lucide-react'
import { AnnouncementFiles } from '@/components/AnnouncementFiles'
import { NoticeLines, NoticeMark, Poster } from '@/components/AnnouncementParts'
import { AnnouncementText } from '@/components/AnnouncementText'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { orpc } from '@/lib/orpc'
import { sinceText, untilText } from '@/pages/announcements/announcement-labels'

// A new announcement pops up once on every device (the user, 2026-12-16): over any page of either portal, it cannot be
// closed by a click outside or Esc - only by "I have read it" - and then lives on the home tile and the Announcements
// page. "Once on every device": this browser remembers, per employee, which ones it has shown (localStorage) - another
// phone or computer shows it once too. Several waiting: the oldest first, one at a time. An open page looks for new ones
// every few minutes. The one who posted it has read it: it never pops up for them.

const CHECK_EVERY_MS = 5 * 60_000
const keyOf = (employeeCode: string) => `hrms.announcements.seen.${employeeCode}`

function readSeen(key: string): number[] {
  try {
    const ids: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is number => typeof id === 'number') : []
  } catch {
    return []
  }
}

export function AnnouncementPopup() {
  const me = useCurrentUser().data
  // a temporary password or a former employee's login cannot read them (the page would only fail)
  const mine = useQuery({
    ...orpc.announcements.mine.queryOptions(),
    enabled: !!me && !me.mustChangePassword && !me.isFormerEmployee,
    refetchInterval: CHECK_EVERY_MS,
  })
  const [, redraw] = useState(0)
  // the ones closed on this page - "I have read it" always closes, even when the browser cannot store it
  const [closed, setClosed] = useState<number[]>([])
  // another tab of this browser marked one read: close it here too
  useEffect(() => {
    const changed = () => redraw((n) => n + 1)
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])

  const showing = mine.data?.showing
  if (!me || !showing?.length) return null
  const key = keyOf(me.employeeCode)
  const seen = readSeen(key)
  const waiting = showing
    .filter((a) => !seen.includes(a.id) && !closed.includes(a.id) && a.postedBy?.employeeCode !== me.employeeCode)
    .sort((x, y) => x.showFrom.getTime() - y.showFrom.getTime() || x.id - y.id)
  const current = waiting[0]
  if (!current) return null

  const read = () => {
    // only the ones still showing are kept, so the list never grows
    const kept = seen.filter((id) => showing.some((a) => a.id === id))
    setClosed((ids) => [...ids, current.id])
    try {
      window.localStorage.setItem(key, JSON.stringify([...kept, current.id]))
    } catch {
      // storage blocked: closed for this page, shown again on the next page load
    }
  }

  return (
    // closed only by the button: a click outside and Esc are ignored
    <Dialog open disablePointerDismissal onOpenChange={() => undefined}>
      <DialogContent showCloseButton={false} className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden rounded-[28px] bg-card p-0 shadow-float ring-0 sm:max-w-xl">
        {/* the charcoal notice block: what it is, its title and who posted it */}
        <header className="notice-hero u-grain relative shrink-0 overflow-hidden px-6 pt-5 pb-6">
          <NoticeLines />
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5 text-sm font-medium text-gold">
              <NoticeMark className="size-9" />
              New announcement
            </span>
            {waiting.length > 1 && <span className="rounded-full bg-hero-foreground/10 px-2.5 py-1 text-xs tabular-nums text-hero-foreground">1 of {waiting.length}</span>}
          </div>
          <DialogTitle className="mt-4 text-2xl leading-tight font-light tracking-tight text-hero-foreground sm:text-[1.75rem]">{current.title}</DialogTitle>
          <DialogDescription className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-hero-muted">
            {current.postedBy && <Poster name={current.postedBy.name} dark className="text-hero-foreground" />}
            <span aria-hidden>·</span>
            <span>{sinceText(current.showFrom)}</span>
          </DialogDescription>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <AnnouncementText text={current.body} />
          <AnnouncementFiles files={current.files} />
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-surface-2/60 px-6 py-4">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays aria-hidden className="size-3.5" />
            {untilText(current.showUntil)}
          </span>
          <Button variant="gold" className="h-11 rounded-full px-6 max-sm:w-full" onClick={read}>
            <Check aria-hidden />
            I have read it
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  )
}
