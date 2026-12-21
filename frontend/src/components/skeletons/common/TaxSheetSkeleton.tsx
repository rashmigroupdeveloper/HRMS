import { Skeleton } from '@/components/ui/skeleton'
import { REGIME_NAME, SHEET_ROWS } from '@/pages/payroll/components/tax-labels'

// The tax sheet while it loads (components/TaxSheet - shared by Pay & career and Payroll): the real column headings and row labels, a bar for each amount, and
// the strip of the twelve months. The claim heads' rows come with the data (they are HR's settings) - two typical ones here.
const ROWS = [SHEET_ROWS.income, SHEET_ROWS.standardDeduction, null, null, SHEET_ROWS.taxableIncome, SHEET_ROWS.slabTax, SHEET_ROWS.rebate, SHEET_ROWS.cess, SHEET_ROWS.yearTax, SHEET_ROWS.deducted, SHEET_ROWS.remaining, SHEET_ROWS.monthly]
const STRONG = new Set<string | null>([SHEET_ROWS.taxableIncome, SHEET_ROWS.yearTax, SHEET_ROWS.monthly])

// `whatIf`: the tax calculator's sheet (TaxSheet's whatIf) - no deducted / still-to-deduct rows, no month strip
export function TaxSheetSkeleton({ whatIf = false }: { whatIf?: boolean } = {}) {
  const rows = whatIf ? ROWS.filter((r) => r !== SHEET_ROWS.deducted && r !== SHEET_ROWS.remaining).map((r) => (r === SHEET_ROWS.monthly ? SHEET_ROWS.eachMonth : r)) : ROWS
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[300px] table-fixed text-sm">
          <thead>
            <tr className="h-11 text-left text-xs text-muted-foreground">
              <th className="w-[44%] py-1.5 pr-2 font-medium">For the tax year</th>
              <th className="w-[28%] px-2 py-1.5 text-right font-medium">{REGIME_NAME.NEW}</th>
              <th className="w-[28%] px-2 py-1.5 text-right font-medium">{REGIME_NAME.OLD}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((label, i) => (
              <tr key={i} className={`border-t ${STRONG.has(label) || label === SHEET_ROWS.eachMonth ? 'font-medium' : ''}`}>
                <th scope="row" className="py-1.5 pr-2 text-left font-normal">{label ?? <span className="flex h-5 items-center"><Skeleton className={`h-4 ${i % 2 ? 'w-32' : 'w-40'}`} /></span>}</th>
                <td className="px-2 py-1.5"><span className="flex h-5 items-center justify-end"><Skeleton className="h-4 w-16" /></span></td>
                <td className="px-2 py-1.5"><span className="flex h-5 items-center justify-end"><Skeleton className="h-4 w-16" /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {whatIf ? (
        // (the line naming the regime with less tax)
        <p className="flex h-5 items-center"><Skeleton className="h-3.5 w-80 max-w-full" /></p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">{Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-[22px] w-12 rounded-full" />)}</div>
          <p className="flex h-4 items-center"><Skeleton className="h-3 w-72 max-w-full" /></p>
        </>
      )}
    </div>
  )
}
