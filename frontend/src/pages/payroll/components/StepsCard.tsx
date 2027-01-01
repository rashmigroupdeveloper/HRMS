import { ArrowRight, Check, type LucideIcon } from 'lucide-react'
import { type CSSProperties, type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// `text`: where it stands, one line; `share`: how far it is, 0-100 (a ring); `more`: a quiet link under its text; `action`:
// its button, drawn only while it is the lit step
export type Step = { label: string; icon: LucideIcon; done: boolean; text: ReactNode; share?: number; more?: { to: string; words: string; onClick?: () => void }; action?: ReactNode }

// The one charcoal card of a payroll page (Crextio's "Onboarding Task 2/8", 2026-12-31): a checklist in order, the next
// step lit with the page's one gold button. The Payroll page's month steps and a run's steps are both drawn by it.
// `fold`: on a phone only the lit step, the others on asking - so what the page is about comes sooner.
export function StepsCard({ title, hint, sub, steps, now, foot, fold, className }: { title: string; hint: string; sub: ReactNode; steps: Step[]; now: number; foot?: ReactNode; fold?: boolean; className?: string }) {
  const [every, setEvery] = useState(false)
  const finished = steps.filter((s) => s.done).length
  return (
    <section aria-labelledby="steps-title" className={cn('crextio-dark-surface min-w-0 p-3 text-hero-foreground', className)}>
      <div className="flex items-start justify-between gap-3 px-2.5 pt-2 pb-3">
        <div className="min-w-0">
          <h2 id="steps-title" className="flex items-center gap-1 text-xl font-medium tracking-tight">
            {title}
            <InfoTip label={`About the ${title.toLowerCase()}`} dark>
              {hint}
            </InfoTip>
          </h2>
          <p className="text-xs text-hero-muted tabular-nums">{sub}</p>
        </div>
        <p className="text-4xl leading-none font-light tracking-tighter tabular-nums" aria-label={`${finished} of ${steps.length} steps done`}>
          {finished}
          <span className="text-xl text-hero-muted">/{steps.length}</span>
        </p>
      </div>
      <ol className="pay-steps" data-fold={(fold && !every) || undefined}>
        {steps.map((s, i) => {
          const Icon = s.icon
          const lit = i === now
          return (
            <li key={s.label} data-step={s.done ? 'done' : lit ? 'now' : 'later'} style={{ '--i': i } as CSSProperties} aria-current={lit ? 'step' : undefined}>
              <span className="pay-chip">
                <Icon aria-hidden className="size-4" strokeWidth={1.75} />
              </span>
              <span className="min-w-0">
                <span className={cn('block text-sm font-medium', s.done && 'text-hero-muted')}>{s.label}</span>
                <span className="block text-xs break-words text-hero-muted tabular-nums">
                  {s.done ? <span className="line-clamp-2" title={typeof s.text === 'string' ? s.text : undefined}>{s.text}</span> : s.text}
                  {s.more && (
                    <>
                      {' '}
                      <Link to={s.more.to} onClick={s.more.onClick} className="whitespace-nowrap text-hero-foreground/85 underline underline-offset-4 outline-none hover:text-hero-foreground focus-visible:ring-2 focus-visible:ring-gold">
                        {s.more.words}
                      </Link>
                    </>
                  )}
                </span>
              </span>
              <span className="pay-tick" style={{ '--share': `${s.share ?? 0}%` } as CSSProperties}>
                {s.done && <Check aria-hidden className="size-3.5" strokeWidth={2.5} />}
                <span className="sr-only">{s.done ? 'Done' : 'Not done'}</span>
              </span>
              {lit && s.action && <span className="col-span-2 col-start-2 mt-2.5">{s.action}</span>}
            </li>
          )
        })}
      </ol>
      {fold && (
        <button type="button" aria-expanded={every} onClick={() => setEvery((v) => !v)} className="mx-2.5 flex min-h-9 items-center rounded-full text-xs text-hero-muted underline underline-offset-4 outline-none hover:text-hero-foreground focus-visible:ring-2 focus-visible:ring-gold sm:hidden">
          {every ? 'Only the next step' : `All ${steps.length} steps`}
        </button>
      )}
      {foot && <div className="px-2.5 pt-3 pb-1.5">{foot}</div>}
    </section>
  )
}

// The lit step's button: a link to where it is done, or the action itself
export function StepButton({ to, onClick, disabled, children }: { to?: string; onClick?: () => void; disabled?: boolean; children: ReactNode }) {
  const inside = (
    <>
      {children}
      <ArrowRight aria-hidden />
    </>
  )
  return to ? (
    <Button variant="gold" className="h-9 rounded-full px-4" nativeButton={false} render={<Link to={to} />} onClick={onClick}>
      {inside}
    </Button>
  ) : (
    <Button variant="gold" className="h-9 rounded-full px-4" disabled={disabled} onClick={onClick}>
      {inside}
    </Button>
  )
}
