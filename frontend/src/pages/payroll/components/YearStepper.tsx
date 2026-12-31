import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

// "‹ label ›" - the Payroll page's period pill: a year (the attendance month lock), or the twelve pay months on show (the
// runs, 2026-12-31). A side without its handler is switched off.
export function PeriodStepper({ name, label, previous, next, onPrevious, onNext }: { name: string; label: ReactNode; previous: string; next: string; onPrevious?: () => void; onNext?: () => void }) {
  const step = 'grid size-9 place-items-center sm:size-8 rounded-full outline-none hover:bg-card focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40'
  return (
    <div className="flex items-center rounded-full bg-surface-2 p-0.5" role="group" aria-label={name}>
      <button type="button" aria-label={previous} disabled={!onPrevious} onClick={onPrevious} className={step}>
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <span className="min-w-11 px-0.5 text-center text-sm font-medium whitespace-nowrap tabular-nums" aria-live="polite">
        {label}
      </span>
      <button type="button" aria-label={next} disabled={!onNext} onClick={onNext} className={step}>
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </div>
  )
}

export function YearStepper({ year, onChange, min = 2000, max = 2100 }: { year: number; onChange: (year: number) => void; min?: number; max?: number }) {
  return <PeriodStepper name="Year" label={String(year)} previous="Previous year" next="Next year" onPrevious={year > min ? () => onChange(year - 1) : undefined} onNext={year < max ? () => onChange(year + 1) : undefined} />
}
