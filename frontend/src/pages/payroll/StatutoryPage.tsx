import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useSearchParams } from 'react-router'
import { ArrowLeft, CalendarClock, FileSpreadsheet, HandCoins, Landmark, Percent, ReceiptText, SlidersHorizontal, type LucideIcon } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { OpeningsTab } from './components/OpeningsTab'
import { DueDatesTab, LwfTab, PtTab, RatesTab, RunSettingsTab, TaxTab } from './components/StatutorySettings'
import { CHANGE_NOTE, STATUTORY_NOTE, STATUTORY_TABS, STATUTORY_TITLE, type StatutoryTab } from './components/statutory-labels'

// Payroll › Statutory settings (payroll stage 4, approved 2026-11-27): the dated rates, the professional-tax and
// income-tax slabs (the claim heads of income tax moved to Payroll › Income tax - 2026-12-22), the labour welfare fund - one list for the group (Payroll
// View; changes need Payroll Edit for every company) - opening tax figures, which are people's records (whole-company Payroll scope by the employee's company),
// the run settings (stage 5) and the due dates of the statutory deposits (stage 6 slice 3). Redesigned 2026-12-19 (the
// user: "boring, not professional, not the site's theme") in the Payroll page's language: the note behind the title's
// (i); each tab's title, count and gold main action over its cards - one card per group (Rates, Due dates), per State
// or regime (professional tax, the fund, income tax), or one for the whole tab (redesigned again the same day).
const TAB_ICONS: Record<StatutoryTab, LucideIcon> = { rates: Percent, pt: Landmark, lwf: HandCoins, tax: ReceiptText, due: CalendarClock, openings: FileSpreadsheet, settings: SlidersHorizontal }

export function StatutoryPage() {
  const [params, setParams] = useSearchParams()
  const tab: StatutoryTab = STATUTORY_TABS.some((t) => t.value === params.get('tab')) ? (params.get('tab') as StatutoryTab) : 'rates'
  const { ready, can } = useAccess()
  const settings = useQuery(orpc.payroll.statutory.list.queryOptions())
  // before the settings say who may change them (Payroll Edit for every company), someone with Payroll Edit keeps the
  // add buttons' place, disabled - so nothing jumps when they arrive
  const canChange = settings.data ? settings.data.canChange : ready && can('PAYROLL', 'WRITE')
  const tabProps = { data: settings.data, pending: settings.isPending, canChange }
  // the tax claim heads moved to Payroll › Income tax (the user, 2026-12-22) - an old link goes there
  if (params.get('tab') === 'claims') return <Navigate to="/manage/payroll/income-tax?tab=heads" replace />
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <Link to="/manage/payroll" className="-ml-1 inline-flex min-h-9 items-center gap-1.5 rounded-full px-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft className="size-4" aria-hidden />Payroll
        </Link>
        <h1 className="page-title flex items-center gap-2">
          {STATUTORY_TITLE}
          <InfoTip label="About statutory settings">{STATUTORY_NOTE}</InfoTip>
        </h1>
        {settings.data && !canChange && tab !== 'openings' && <p className="text-xs text-muted-foreground">{CHANGE_NOTE}</p>}
      </header>
      <Tabs value={tab} onValueChange={(value) => setParams((old) => { const next = new URLSearchParams(old); next.set('tab', String(value)); return next }, { replace: true })}>
        <PillTabsList aria-label="Statutory settings sections">
          {STATUTORY_TABS.map((t) => {
            const Icon = TAB_ICONS[t.value]
            return <PillTabsTrigger key={t.value} value={t.value} className="gap-1.5"><Icon aria-hidden className="size-4" />{t.label}</PillTabsTrigger>
          })}
        </PillTabsList>
        {tab !== 'openings' && <FormError error={settings.error} />}
        <TabsContent value="rates" className="mt-3"><RatesTab {...tabProps} /></TabsContent>
        <TabsContent value="pt" className="mt-3"><PtTab {...tabProps} /></TabsContent>
        <TabsContent value="lwf" className="mt-3"><LwfTab {...tabProps} /></TabsContent>
        <TabsContent value="tax" className="mt-3"><TaxTab {...tabProps} /></TabsContent>
        <TabsContent value="due" className="mt-3"><DueDatesTab {...tabProps} /></TabsContent>
        <TabsContent value="settings" className="mt-3"><RunSettingsTab {...tabProps} /></TabsContent>
        <TabsContent value="openings" className="mt-3"><OpeningsTab canAdd={ready && can('PAYROLL', 'WRITE')} /></TabsContent>
      </Tabs>
    </div>
  )
}
