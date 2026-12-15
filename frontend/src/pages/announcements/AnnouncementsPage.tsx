import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { AnnouncementFiles } from '@/components/AnnouncementFiles'
import { DayBlock, NoticeLines, NoticeMark, Poster } from '@/components/AnnouncementParts'
import { AnnouncementText } from '@/components/AnnouncementText'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { AnnouncementsSkeleton } from '@/components/skeletons/announcements/AnnouncementsSkeleton'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { ANNOUNCEMENTS_SUB, ANNOUNCEMENTS_TITLE, EARLIER_TITLE, LATEST_LABEL, sinceText, untilText, type MyAnnouncement } from './announcement-labels'

// Employee self-service: the announcements addressed to me (the user, 2026-12-16) - the latest as the charcoal notice
// block (as the popup shows it), the others showing today as cards with their day, and those that ended in the last year
// folded under "Earlier". The home tile links here, to one of them by #a-<id> (scrolled to and ringed in gold).
export function AnnouncementsPage() {
  const mine = useQuery(orpc.announcements.mine.queryOptions())
  const { hash } = useLocation()
  // the one the home tile opened: scrolled to once it is drawn
  useEffect(() => {
    if (mine.data && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [mine.data, hash])
  const [latest, ...others] = mine.data?.showing ?? []

  return (
    <div className="space-y-5">
      <header className="min-h-12">
        <h1 className="page-title">{ANNOUNCEMENTS_TITLE}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{ANNOUNCEMENTS_SUB}</p>
      </header>
      <FormError error={mine.error} />
      {mine.isPending ? (
        <AnnouncementsSkeleton label="Loading your announcements" />
      ) : (
        mine.data && (
          <>
            {latest ? (
              <Latest announcement={latest} />
            ) : (
              <EmptyState title="No announcements right now" hint={mine.data.past.length ? 'Earlier ones are below.' : undefined} />
            )}
            {others.length > 0 && (
              <div className="grid gap-3 lg:grid-cols-2">
                {others.map((a) => (
                  <Notice key={a.id} announcement={a} />
                ))}
              </div>
            )}
            {mine.data.past.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-xl font-light tracking-tight">{EARLIER_TITLE}</h2>
                <ul className="divide-y divide-border/60 surface-card px-2 shadow-card">
                  {mine.data.past.map((a) => (
                    <li key={a.id} id={`a-${a.id}`} className="scroll-mt-24">
                      <details className="group">
                        <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-2xl px-2 py-2 outline-none hover:bg-surface-2/50 focus-visible:ring-2 focus-visible:ring-ring">
                          <DayBlock date={a.showFrom} className="w-11 self-center py-1" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{a.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              Ended {formatDate(a.showUntil)}
                              {a.postedBy && ` · ${a.postedBy.name}`}
                            </span>
                          </span>
                          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="space-y-3 pr-2 pb-4 pl-2 sm:pl-[4.25rem]">
                          <AnnouncementText text={a.body} className="text-foreground/85" />
                          <AnnouncementFiles files={a.files} />
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )
      )}
    </div>
  )
}

function Latest({ announcement: a }: { announcement: MyAnnouncement }) {
  return (
    <article id={`a-${a.id}`} className="notice-hero u-grain relative scroll-mt-24 overflow-hidden rounded-[28px] p-6 shadow-card target:ring-2 target:ring-gold sm:p-8">
      <NoticeLines />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-sm text-hero-muted">
        <span className="flex items-center gap-2.5 font-medium text-gold">
          <NoticeMark className="size-9" />
          {LATEST_LABEL}
        </span>
        <span aria-hidden>·</span>
        <span>{sinceText(a.showFrom)}</span>
        {a.postedBy && (
          <>
            <span aria-hidden>·</span>
            <Poster name={a.postedBy.name} dark className="text-hero-foreground" />
          </>
        )}
      </div>
      <h2 className="mt-4 max-w-3xl text-[1.75rem] leading-tight font-light tracking-tight sm:text-[2.125rem]">{a.title}</h2>
      <AnnouncementText dark text={a.body} className="mt-3 max-w-3xl text-hero-foreground/80" />
      <AnnouncementFiles dark files={a.files} className="mt-5" />
      <p className="mt-5 flex items-center gap-1.5 text-xs text-hero-muted">
        <CalendarDays aria-hidden className="size-3.5" />
        {untilText(a.showUntil)}
      </p>
    </article>
  )
}

function Notice({ announcement: a }: { announcement: MyAnnouncement }) {
  return (
    <article id={`a-${a.id}`} className="flex scroll-mt-24 gap-4 surface-card p-5 shadow-card target:ring-2 target:ring-gold">
      <DayBlock date={a.showFrom} tone="gold" />
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <h2 className="text-lg leading-snug tracking-tight">{a.title}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
            {a.postedBy && <Poster name={a.postedBy.name} className="text-foreground" />}
            <span aria-hidden>·</span>
            <span>{sinceText(a.showFrom)}</span>
          </p>
        </div>
        <AnnouncementText text={a.body} className="text-foreground/85" />
        <AnnouncementFiles files={a.files} />
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CalendarDays aria-hidden className="size-3.5" />
          {untilText(a.showUntil)}
        </p>
      </div>
    </article>
  )
}
