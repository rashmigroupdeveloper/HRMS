import { Info } from 'lucide-react'
import type { ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

// An explanation behind an (i) icon (the user, 2026-12-11): how something works, an example, a reminder - never written
// into the form or page itself, so the screen stays clear. Opens on hover, and on click / tap (phones, keyboards);
// `label` names what it explains for screen readers ("How the window works"). Text the person must act on now (an error,
// why a button is missing, a deadline) stays on the page.
export function InfoTip({ label, children, className, dark = false }: { label: string; children: ReactNode; className?: string; dark?: boolean }) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        aria-label={label}
        className={cn(
          'inline-grid size-7 shrink-0 place-items-center rounded-full align-middle transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
          dark ? 'text-hero-muted hover:bg-hero-foreground/10 hover:text-hero-foreground' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground',
          className,
        )}
      >
        <Info aria-hidden className="size-4" />
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] rounded-2xl text-xs leading-5 text-muted-foreground">{children}</PopoverContent>
    </Popover>
  )
}
