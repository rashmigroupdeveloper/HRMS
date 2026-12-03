import type { ReactNode } from 'react'
import { METRICS } from './canteen-labels'
// Shared geometry keeps the loaded totals and their skeleton in the same positions.
export function CanteenSummary({ values, note }: { values: ReactNode[]; note: ReactNode }) {
  return <section className="rounded-2xl bg-linear-to-br from-hero to-hero/90 px-4 py-3 text-hero-foreground shadow-card">
    <p className="text-xs text-hero-foreground/80">Legal company & department · INR · India time</p>
    <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 lg:grid-cols-4">{METRICS.map((h, i) => <div key={h}><p className="text-xs text-hero-foreground/80">{h}</p><div className="mt-0.5 text-xl font-medium tracking-tight tabular-nums">{values[i]}</div></div>)}</div>
    <p className="mt-2 text-xs text-hero-foreground/80">{note}</p>
  </section>
}
