import { Blocks, Layers, Table2, UserRound, Users } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Tabs } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { SalaryComponentsTab } from './components/SalaryComponentsTab'
import { SalaryList } from './components/SalaryList'
import { SalaryOne } from './components/SalaryOne'
import { SalaryStructuresTab } from './components/SalaryStructuresTab'
import { SALARY_VIEWS, salariesTabs, type SalariesTab, type SalaryView } from './components/salaries-labels'

// The Salaries page (the user, 2026-12-19): "Employees' salaries" (Salary · Details View) in two views - one employee as
// the profile's Salary tab shows them (the default, one's own first) or everyone's current salary in a table, by the
// employee's legal placement - and the salary setup moved here from Organization: the salary components and the salary
// structures (Salary · Setup View; changes Salary · Setup Edit for all companies). The tab is in the address
// (?tab=components / structures); with one tab there is no tab bar. The tabs wait for the access (one skeleton).
export function SalariesPage() {
  const { ready, can } = useAccess()
  const [params, setParams] = useSearchParams()
  const tabs = salariesTabs(can('SALARIES'), can('SALARY_SETUP'))
  const tab: SalariesTab | undefined = tabs.find(([key]) => key === params.get('tab'))?.[0] ?? tabs[0]?.[0]
  // "Employees' salaries" in two views (2026-12-19): one employee (default - ?employee=<code>, none = one's own) or the
  // table (?view=table)
  const view: SalaryView = params.get('view') === 'table' ? 'table' : 'one'
  const employee = params.get('employee') ?? ''
  const setParam = (key: string, value: string) =>
    setParams((old) => {
      const next = new URLSearchParams(old)
      if (value) next.set(key, value)
      else next.delete(key)
      return next
    }, { replace: key !== 'employee' })
  const setTab = (value: string) =>
    setParams((old) => {
      const next = new URLSearchParams(old)
      if (value === tabs[0]?.[0]) next.delete('tab')
      else next.set('tab', value)
      return next
    }, { replace: true })

  const icons = { list: Users, components: Blocks, structures: Layers } as const
  const showList = !ready || tab === 'list'
  return (
    <div className="space-y-4">
      {/* one row (the user, 2026-12-19 - "not compact, not aligned"): the title, the parts and - on Employees' salaries -
          the view; wrapping on narrow screens */}
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="page-title mr-auto">Salaries</h1>
        {ready && tabs.length > 1 && tab && (
          <Tabs value={tab} onValueChange={(value) => setTab(String(value))} className="max-w-full">
            <PillTabsList aria-label="Parts of salaries" className="w-fit max-w-full">
              {tabs.map(([value, label]) => {
                const Icon = icons[value]
                return (
                  <PillTabsTrigger key={value} value={value} className="gap-1.5">
                    <Icon aria-hidden className="size-4" />
                    {label}
                  </PillTabsTrigger>
                )
              })}
            </PillTabsList>
          </Tabs>
        )}
        {showList && (
          <SegmentedControl
            label="View"
            value={view}
            onChange={(v) => setParam('view', v === 'table' ? 'table' : '')}
            options={SALARY_VIEWS.map((o) => {
              const Icon = o.value === 'table' ? Table2 : UserRound
              return { value: o.value, label: <span className="flex items-center gap-1.5"><Icon aria-hidden className="size-3.5" />{o.label}</span> }
            })}
          />
        )}
      </header>
      {/* before the access is known: the view with its data loading (the usual first tab), asking nothing yet */}
      {showList && view === 'table' && (
        <SalaryList
          enabled={ready}
          onOpen={(code) =>
            setParams((old) => {
              const next = new URLSearchParams(old)
              next.delete('view')
              next.set('employee', code)
              return next
            })
          }
        />
      )}
      {showList && view === 'one' && <SalaryOne employeeCode={employee} onEmployee={(code) => setParam('employee', code)} enabled={ready} />}
      {ready && tab === 'components' && <SalaryComponentsTab canChange={can('SALARY_SETUP', 'WRITE')} />}
      {ready && tab === 'structures' && <SalaryStructuresTab canChange={can('SALARY_SETUP', 'WRITE')} />}
    </div>
  )
}
