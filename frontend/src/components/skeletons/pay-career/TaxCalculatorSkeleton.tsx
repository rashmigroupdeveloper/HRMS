import { TaxSheetSkeleton } from '@/components/skeletons/common/TaxSheetSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { REGIME_NAME } from '@/pages/payroll/components/tax-labels'
import { CALC_BREAKUP, CALC_BREAKUP_COLUMNS, CALC_CLAIMS, CALC_DEDUCTION, CALC_ROWS, CALC_CTC, CALC_INPUTS, CALC_METRO, CALC_RENT, CALC_SHEET, CALC_STRUCTURE, CALC_TAKE_HOME } from '@/pages/pay-career/components/tax-calculator-labels'

// Loading placeholder for Pay & career › Tax calculator, laid out like the real section (TaxCalculatorView): the figures
// card with its real labels and the answer - the two regime tiles, the breakup, the take-home table and the tax sheet with
// their real titles; only the values are bars. The section's heading and the tax-year switch stay real above it.
export function TaxCalculatorSkeleton({ label = 'Loading' }: { label?: string }) {
  const field = (text: string) => (
    <div className="space-y-1.5">
      <span className="text-xs text-muted-foreground">{text}</span>
      <Skeleton className="h-9 w-full rounded-lg" />
    </div>
  )
  return (
    <div role="status" aria-label={label} className="grid items-start gap-4 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
      <div className="surface-card p-4 shadow-card sm:p-5 space-y-4">
        <div className="flex h-8 items-center"><h3 className="text-lg tracking-tight">{CALC_INPUTS}</h3></div>
        {field(CALC_CTC)}
        {field(CALC_STRUCTURE)}
        <div className="space-y-1.5">
          {field(CALC_RENT)}
          <span className="flex items-center gap-2 text-xs"><Skeleton className="size-4 rounded" />{CALC_METRO}</span>
        </div>
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-muted-foreground">{CALC_CLAIMS}</h4>
          {['w-40', 'w-32', 'w-44', 'w-28'].map((width) => (
            <div key={width} className="grid grid-cols-[minmax(0,1fr)_6.5rem] items-center gap-2">
              <span className="space-y-1"><Skeleton className={`h-3.5 ${width}`} /><Skeleton className="h-3 w-20" /></span>
              <Skeleton className="h-8 rounded-lg" />
            </div>
          ))}
        </div>
      </div>
      <div className="min-w-0 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {(['NEW', 'OLD'] as const).map((r) => (
            <div key={r} className="surface-card p-4 shadow-card sm:p-5 space-y-2">
              <div className="flex h-6 items-center"><h3 className="text-sm text-muted-foreground">{REGIME_NAME[r]}</h3></div>
              <p className="flex h-9 items-center"><Skeleton className="h-7 w-36" /></p>
              <div className="grid grid-cols-2 gap-2 border-t pt-2">
                {[0, 1, 2, 3].map((i) => <span key={i} className="space-y-1"><Skeleton className="h-3 w-20" /><Skeleton className="h-4 w-16" /></span>)}
              </div>
            </div>
          ))}
        </div>
        <div className="surface-card p-4 shadow-card sm:p-5 space-y-2">
          <h3 className="text-lg tracking-tight">{CALC_BREAKUP}</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                {CALC_BREAKUP_COLUMNS.map((c, i) => <th key={c} className={`py-1.5 pr-2 font-medium ${i > 0 ? 'text-right' : ''}`}>{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {['w-16', 'w-12', 'w-28', 'w-20', 'w-32', 'w-16', 'w-20', 'w-40', 'w-36', 'w-12'].map((width, i) => (
                <tr key={i} className="border-t">
                  <td className="py-1.5 pr-2"><span className="flex h-5 items-center"><Skeleton className={`h-4 ${width}`} /></span></td>
                  {[0, 1, 2].map((j) => <td key={j} className="py-1.5 pr-2"><span className="flex h-5 items-center justify-end"><Skeleton className="h-4 w-16" /></span></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="surface-card p-4 shadow-card sm:p-5 space-y-2">
          <h3 className="text-lg tracking-tight">{CALC_TAKE_HOME}</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th />
                {(['NEW', 'OLD'] as const).map((r) => <th key={r} colSpan={2} className="px-2 pt-1 text-right font-medium">{REGIME_NAME[r]}</th>)}
              </tr>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 pr-2 text-left font-medium">Per</th>
                {[0, 1].flatMap((i) => [<th key={`${i}m`} className="px-2 py-1 text-right font-medium">Month</th>, <th key={`${i}y`} className="px-2 py-1 text-right font-medium">Year</th>])}
              </tr>
            </thead>
            <tbody>
              {[CALC_ROWS.gross, CALC_DEDUCTION.PF_EMPLOYEE, CALC_DEDUCTION.PROFESSIONAL_TAX, CALC_ROWS.tds, CALC_ROWS.takeHome].map((row) => (
                <tr key={row} className="border-t">
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal">{row}</th>
                  {[0, 1, 2, 3].map((j) => <td key={j} className="px-2 py-1.5"><span className="flex h-5 items-center justify-end"><Skeleton className="h-4 w-14" /></span></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="surface-card p-4 shadow-card sm:p-5 space-y-3">
          <h3 className="text-lg tracking-tight">{CALC_SHEET}</h3>
          <TaxSheetSkeleton whatIf />
        </div>
      </div>
    </div>
  )
}
