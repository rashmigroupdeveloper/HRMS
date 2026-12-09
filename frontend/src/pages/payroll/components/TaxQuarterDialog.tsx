import { useState } from 'react'
import { Download } from 'lucide-react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAccess } from '@/hooks/useAccess'
import { client } from '@/lib/orpc'
import { downloadFile, todayDay } from '@/lib/utils'
import { QUARTERS, SCHEME, TAX_QUARTER_NOTE, TAX_QUARTER_TITLE } from './deposits-labels'
import { taxYearLabel, taxYearOf } from './tax-labels'

type Line = 'INCOME_TAX' | 'INCOME_TAX_FEES'

// The quarterly TDS sheet (payroll stage 7, the tax year part 4 - approved by the user 2026-12-08): one company's income
// tax of a quarter of a tax year, for the salary line or the consultants' - each person in the reporting quarter with their PAN,
// the challans recorded, each month's deducted against deposited - as Excel; a plain sheet for preparing the quarterly
// statement, not the official file. Each person's pay needs Salary View over the whole company as well (the server
// checks it too); nothing is typed here that could be lost, so closing never asks.
export function TaxQuarterDialog({ companies, companyId: asked, close }: { companies: { id: number; code: string; name: string }[]; companyId: number | undefined; close: () => void }) {
  const { coversWhole } = useAccess()
  const today = todayDay()
  const current = taxYearOf(today)
  const years = [0, 1, 2].map((back) => new Date(Date.UTC(current.getUTCFullYear() - back, 3, 1)))
  const [company, setCompany] = useState(String(asked ?? companies[0]?.id ?? ''))
  const [year, setYear] = useState(String(current.getUTCFullYear()))
  // the quarter today is in (April - June = 1)
  const [quarter, setQuarter] = useState(String(Math.floor(((today.getUTCMonth() + 9) % 12) / 3) + 1))
  const [line, setLine] = useState<Line>('INCOME_TAX')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const companyId = Number(company)
  const seesPay = companyId > 0 && coversWhole('SALARY', 'READ', { companyId })
  const download = async () => {
    setBusy(true)
    setError(null)
    await downloadFile(() => client.payroll.deposits.taxQuarter({ companyId, taxYearFrom: new Date(Date.UTC(Number(year), 3, 1)), quarter: Number(quarter), scheme: line }), setError)
    setBusy(false)
  }
  return (
    <FormDialog onOpenChange={() => { if (!busy) close() }} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{TAX_QUARTER_TITLE}</DialogTitle>
        <DialogDescription>{TAX_QUARTER_NOTE}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (seesPay && !busy) void download() }}>
        <fieldset disabled={busy} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="tq-company">Company</Label>
            <NativeSelect id="tq-company" className="w-full [&_select]:h-9 [&_select]:truncate" value={company} onChange={(e) => { setCompany(e.target.value); setError(null) }}>
              {companies.map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} · {c.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="tq-year">Tax year</Label>
              <NativeSelect id="tq-year" className="w-full [&_select]:h-9" value={year} onChange={(e) => { setYear(e.target.value); setError(null) }}>
                {years.map((y) => <NativeSelectOption key={y.getTime()} value={String(y.getUTCFullYear())}>{taxYearLabel(y)}</NativeSelectOption>)}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tq-quarter">Quarter</Label>
              <NativeSelect id="tq-quarter" className="w-full [&_select]:h-9" value={quarter} onChange={(e) => { setQuarter(e.target.value); setError(null) }}>
                {QUARTERS.map((q, i) => <NativeSelectOption key={q} value={String(i + 1)}>{q}</NativeSelectOption>)}
              </NativeSelect>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tq-line">Whose tax</Label>
            <NativeSelect id="tq-line" className="w-full [&_select]:h-9" value={line} onChange={(e) => { setLine(e.target.value as Line); setError(null) }}>
              <NativeSelectOption value="INCOME_TAX">{SCHEME.INCOME_TAX}</NativeSelectOption>
              <NativeSelectOption value="INCOME_TAX_FEES">{SCHEME.INCOME_TAX_FEES}</NativeSelectOption>
            </NativeSelect>
            <p className="text-xs text-muted-foreground">
              {line === 'INCOME_TAX' ? 'The quarter follows the recorded salary payment date.' : 'This sheet follows payroll months. Check credit and payment dates in the books before filing.'}
            </p>
          </div>
        </fieldset>
        {!seesPay && <p className="text-xs text-warning-ink">Each person’s pay and tax also need Salary View over this whole company.</p>}
        {error && <p role="alert" className="text-xs text-negative-ink">{error}</p>}
        <DialogFooter>
          <DialogCancel disabled={busy}>Close</DialogCancel>
          <Button type="submit" className="gap-1.5" disabled={!seesPay || busy}><Download className="size-4" aria-hidden />{busy ? 'Preparing…' : 'Download'}</Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}
