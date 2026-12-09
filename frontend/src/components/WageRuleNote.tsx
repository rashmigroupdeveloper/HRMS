import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Info, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'

// B1, the Labour Codes' wage rule (approved by the user 2026-12-10): under a salary breakup - an offer's, a job change's, a
// probation confirmation's, the salary on the profile - a note when the pay outside wages is above what the rule allows
// (the share is a dated figure on Payroll › Statutory settings; which components are wages is Organization › Salary
// components). A warning, never a block, until the CA confirms how the rule is read. Nothing shows while it loads, when
// no share is entered, for another currency, or when the breakup is within the rule.

type Line = { salaryComponentId: number; monthlyAmount: number }

export function WageRuleNote({ lines, on, currency = 'INR', className }: { lines: Line[]; on?: Date; currency?: string; className?: string }) {
  // (checked once the typing stops)
  const key = JSON.stringify([lines.filter((l) => l.monthlyAmount > 0), on?.toISOString() ?? null])
  const [settled, setSettled] = useState(key)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(key), 400)
    return () => clearTimeout(timer)
  }, [key])
  const [checkedLines, checkedOn] = JSON.parse(settled) as [Line[], string | null]
  const check = useQuery({
    ...orpc.payroll.statutory.wageCheck.queryOptions({ input: { lines: checkedLines, ...(checkedOn && { on: new Date(checkedOn) }) } }),
    enabled: checkedLines.length > 0 && currency === 'INR',
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
  const r = check.data
  if (!r || r.share === null || currency !== 'INR' || !checkedLines.length) return null
  const money = (n: number) => formatMoney(n, 'INR')
  if (r.unclassified.length) {
    return (
      <p className={cn('flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted-foreground', className)}>
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Not checked against the wage rule: {r.unclassified.join(', ')} {r.unclassified.length === 1 ? 'has' : 'have'} no wage classification yet
          (Organization › Salary components).
        </span>
      </p>
    )
  }
  if (!r.above || r.wages === null || r.whole === null || r.codeWages === null) return null
  return (
    <p role="status" className={cn('flex items-start gap-2 rounded-xl bg-gold-soft px-3 py-2 text-sm', className)}>
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span>
        Wages are {money(r.wages)} of {money(r.whole)} a month - under the wage rule at least {r.share}% must be wages, so the
        allowances above it count as wages: {money(r.codeWages)} a month. A warning only, for the CA to confirm.
      </span>
    </p>
  )
}
