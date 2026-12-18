import { ChevronLeft, ChevronRight } from 'lucide-react'

// "‹ 2026 ›" - the Payroll page's year pill (the attendance month lock and the runs list - one look for both, 2026-12-18)
export function YearStepper({ year, onChange, min = 2000, max = 2100 }: { year: number; onChange: (year: number) => void; min?: number; max?: number }) {
  const step = 'grid size-9 place-items-center sm:size-8 rounded-full outline-none hover:bg-card focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40'
  return (
    <div className="flex items-center rounded-full bg-surface-2 p-0.5" role="group" aria-label="Year">
      <button type="button" aria-label="Previous year" disabled={year <= min} onClick={() => onChange(year - 1)} className={step}>
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <span className="min-w-11 text-center text-sm font-medium tabular-nums" aria-live="polite">
        {year}
      </span>
      <button type="button" aria-label="Next year" disabled={year >= max} onClick={() => onChange(year + 1)} className={step}>
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </div>
  )
}
