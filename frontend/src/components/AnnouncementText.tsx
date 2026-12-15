import { cn } from '@/lib/utils'

// An announcement's message as it was typed (the user chose plain text, 2026-12-16): line breaks kept, web addresses
// (http / https only) made into links that open in a new tab. React writes every other part as text, so nothing posted
// can run as HTML. A trailing full stop or bracket is left out of the link. Used by the announcements pages and the
// new-announcement popup of the app frame.
const WEB_ADDRESS = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/g

export function AnnouncementText({ text, dark = false, className }: { text: string; dark?: boolean; className?: string }) {
  const parts = text.split(WEB_ADDRESS)
  return (
    <p className={cn('text-[0.9375rem] leading-relaxed break-words whitespace-pre-line', className)}>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className={cn('underline underline-offset-2', dark ? 'text-gold decoration-gold/50' : 'text-info-ink decoration-info/40')}
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  )
}
