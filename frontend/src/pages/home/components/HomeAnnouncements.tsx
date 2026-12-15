import { ArrowUpRight, Paperclip } from 'lucide-react'
import { Link } from 'react-router'
import { DayBlock, NoticeLines, NoticeMark } from '@/components/AnnouncementParts'
import { FormError } from '@/components/FormError'
import { HomeAnnouncementsSkeleton } from '@/components/skeletons/home/HomeWidgetsSkeleton'
import { ANNOUNCEMENTS_TITLE, ANNOUNCEMENTS_SUB, sinceText, type MyAnnouncement } from '@/pages/announcements/announcement-labels'
import { CardTitle, CornerLink, TILE } from './HomeParts'

// The announcements showing to me today (the user, 2026-12-16): the latest as the charcoal notice block (as the popup
// shows it), the next two as rows with their day; each opens on the Announcements page. The home shows this tile only
// while one is showing.
const ROWS = 2
const filesText = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`

export function HomeAnnouncements({ showing, pending, error }: { showing: MyAnnouncement[] | undefined; pending: boolean; error: unknown }) {
  const [latest, ...rest] = showing ?? []
  const more = rest.length - ROWS
  return (
    <section className={TILE}>
      <CardTitle title={ANNOUNCEMENTS_TITLE} sub={ANNOUNCEMENTS_SUB} action={<CornerLink to="/ess/announcements" label="Open all announcements" />} />
      <FormError error={error} />
      {pending && <HomeAnnouncementsSkeleton />}
      {latest && (
        <Link
          to={`/ess/announcements#a-${latest.id}`}
          className="notice-hero u-grain group relative mt-3 flex gap-3.5 overflow-hidden rounded-2xl p-4 outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          <NoticeLines />
          <NoticeMark />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-hero-muted">
              <span className="font-medium text-gold">Latest</span>
              <span aria-hidden>·</span>
              <span>{sinceText(latest.showFrom)}</span>
              {latest.postedBy && (
                <>
                  <span aria-hidden>·</span>
                  <span className="truncate">{latest.postedBy.name}</span>
                </>
              )}
            </span>
            <span className="mt-1 block truncate text-lg leading-snug font-light">{latest.title}</span>
            <span className="mt-0.5 line-clamp-2 text-sm text-hero-foreground/70">{latest.body}</span>
            {latest.files.length > 0 && (
              <span className="mt-2 inline-flex items-center gap-1 text-xs text-gold">
                <Paperclip aria-hidden className="size-3.5" />
                {filesText(latest.files.length)}
              </span>
            )}
          </span>
          <ArrowUpRight aria-hidden className="size-4 shrink-0 text-hero-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </Link>
      )}
      {rest.length > 0 && (
        <ul className="mt-1.5 divide-y divide-border/60">
          {rest.slice(0, ROWS).map((a) => (
            <li key={a.id}>
              <Link
                to={`/ess/announcements#a-${a.id}`}
                className="flex min-h-14 items-center gap-3 rounded-xl py-2 outline-none hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <DayBlock date={a.showFrom} className="w-11 self-center py-1" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{a.body}</span>
                </span>
                {a.files.length > 0 && <Paperclip aria-label={filesText(a.files.length)} className="size-3.5 shrink-0 text-muted-foreground" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && (
        <Link to="/ess/announcements" className="mt-auto flex min-h-9 items-center pt-1 text-xs font-medium text-muted-foreground underline-offset-4 hover:underline">
          {more} more {more === 1 ? 'announcement' : 'announcements'}
        </Link>
      )}
    </section>
  )
}
