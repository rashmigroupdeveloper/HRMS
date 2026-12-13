// Decorative summary only. The adjacent text always carries the exact values.
export function ShareRing({ value, rest, size = 64 }: { value: number; rest: number; size?: number }) {
  const total = Math.max(value, 0) + Math.max(rest, 0)
  const share = total ? Math.max(value, 0) / total * 100 : 0
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 64 64" className="shrink-0 -rotate-90 fill-none" strokeWidth="7">
      <circle cx="32" cy="32" r="27" stroke="currentColor" opacity=".2" />
      <circle cx="32" cy="32" r="27" pathLength="100" stroke="var(--gold)" strokeDasharray="100" strokeDashoffset={100 - share} className="ess-arc" />
      <circle cx="32" cy="32" r="19" stroke="currentColor" strokeWidth="3" strokeDasharray="1 3" opacity=".38" />
    </svg>
  )
}
