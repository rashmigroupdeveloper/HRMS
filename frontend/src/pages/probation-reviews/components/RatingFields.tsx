import { InfoTip } from '@/components/InfoTip'
import { cn } from '@/lib/utils'
import { CRITERIA, type CriterionKey, SCALE } from './labels'

// The manager rates every criterion 1-10 with the evaluation (the user, 2026-12-13): one row of ten buttons per criterion
export function RatingFields({ values, onChange, disabled }: { values: Partial<Record<CriterionKey, number>>; onChange: (values: Partial<Record<CriterionKey, number>>) => void; disabled?: boolean }) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-1 flex items-center gap-1.5 text-sm font-medium">
        Ratings (1 to 10)
        <InfoTip label="What the scores mean">{SCALE}. Rate every criterion.</InfoTip>
      </legend>
      {CRITERIA.map((c) => (
        <div key={c.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="flex min-w-0 items-center gap-1 text-sm">
            {c.label}
            <InfoTip label={`About ${c.label}`}>{c.hint}</InfoTip>
          </span>
          <div role="radiogroup" aria-label={c.label} className="flex gap-0.5">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((score) => (
              <button
                key={score}
                type="button"
                role="radio"
                aria-checked={values[c.key] === score}
                aria-label={`${c.label}: ${score}`}
                onClick={() => onChange({ ...values, [c.key]: score })}
                className={cn(
                  'size-8 rounded-md text-xs tabular-nums ring-1 ring-border transition-colors sm:size-7',
                  values[c.key] === score ? 'bg-hero text-hero-foreground ring-hero' : values[c.key] !== undefined && score < values[c.key]! ? 'bg-gold-soft' : 'bg-card hover:bg-surface-2',
                )}
              >
                {score}
              </button>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  )
}

// The ratings given, with their average - on the review's facts
export function RatingsView({ ratings, average }: { ratings: { criterion: string; score: number }[]; average: number | null }) {
  if (!ratings.length) return null
  return (
    <div className="mt-2 space-y-1">
      <dl className="grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-2">
        {CRITERIA.map((c) => {
          const score = ratings.find((r) => r.criterion === c.key)?.score
          return score === undefined ? null : (
            <div key={c.key} className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{c.label}</dt>
              <dd className="tabular-nums">{score}/10</dd>
            </div>
          )
        })}
      </dl>
      {average !== null && <p className="text-sm font-medium">Average {average}/10</p>}
    </div>
  )
}
