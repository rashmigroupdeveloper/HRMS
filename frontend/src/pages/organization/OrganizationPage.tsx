import { useSearchParams } from 'react-router'
import { organizationTabs } from './components/organization-tabs'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { PillTabsList, PillTabsTrigger } from '@/components/PillTabs'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { DepartmentHeadsTab } from './components/DepartmentHeadsTab'
import { CompanyLogo } from '@/components/CompanyLogo'
import { CompanyDetail, CompanyTile } from './components/CompanyDetail'
import { lacksEmployerDetails, nextCodeOf } from './components/company-facts'
import { MasterSection } from './components/MasterSection'
import { PlantDepartmentsDrawer } from './components/PlantDepartmentsDrawer'
import { SalaryStructuresTab } from './components/SalaryStructuresTab'
import { COUNTRY_OPTIONS, INDIAN_STATE_NAME_OPTIONS, INDIAN_STATE_OPTIONS, TIME_ZONE_OPTIONS } from '@/lib/choices'

// Organization masters (Organization: View; changing needs Organization: Edit): companies, work locations (where employees / candidates are placed), plants and cost centres (SAP), departments,
// designations, grades and salary components (the lines of an offer's salary breakup).
// Retired entries stay listed. The "Department heads" tab: HOD appointments: View (BACKLOG 3e) - someone with only that
// sees only that tab.
const ALL = { includeInactive: true }
const opt = (value: string) => (value.trim() === '' ? undefined : value.trim())
const YES_NO = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
]
const bool = (value: string | undefined) => (value === 'true' ? true : value === 'false' ? false : undefined)
// a clearable field: '' (emptied) -> null, unchanged -> undefined
const orNull = (value: string | undefined) => (value === undefined ? undefined : value.trim() === '' ? null : value.trim())
const fenceFields = ['latitude', 'longitude', 'radiusMeters']
const hasFence = (values: Record<string, string>) => fenceFields.some(k => !!values[k]?.trim())
function siteFence(values: Record<string, string>) {
  if (!hasFence(values)) return null
  const latitude = Number(values.latitude)
  const longitude = Number(values.longitude)
  const radiusMeters = Number(values.radiusMeters)
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) throw new Error('Enter latitude between −90 and 90.')
  if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) throw new Error('Enter longitude between −180 and 180.')
  if (!Number.isInteger(radiusMeters) || radiusMeters <= 0) throw new Error('Enter a positive whole radius in metres.')
  return { latitude, longitude, radiusMeters }
}

const num = (value: string | undefined) => (value === undefined || value.trim() === '' ? undefined : Number(value))
// State / region: Indian states to pick from when the country is India (stored by name, as SAP sends it);
// a free text box abroad (e.g. Dubai, London)
const regionChoices = (values: Record<string, string>) => ((values.countryCode ?? 'IN') === 'IN' ? INDIAN_STATE_NAME_OPTIONS : undefined)

type PlantRow = Awaited<ReturnType<typeof client.organization.plants.list>>[number]
type SalaryKind = Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['kind']
const SALARY_KIND: Record<SalaryKind, string> = { EARNING: 'Earning', EMPLOYER_CONTRIBUTION: 'Employer contribution', DEDUCTION: 'Deduction' }
// the statutory amount a component carries in a pay run (backend StatutoryRole - change both together)
type StatutoryRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['statutoryRole']>
const STATUTORY_ROLE: Record<StatutoryRoleKey, string> = {
  PF_EMPLOYEE: 'Employee PF (deduction)',
  ESIC_EMPLOYEE: 'Employee ESIC (deduction)',
  PROFESSIONAL_TAX: 'Professional tax (deduction)',
  LWF_EMPLOYEE: 'Employee LWF (deduction)',
  INCOME_TAX: 'Income tax / TDS (deduction, entered each month)',
  PF_EMPLOYER: 'Employer PF - EPF share (employer)',
  EPS: 'Employer pension - EPS (employer)',
  EDLI: 'EDLI (employer)',
  ESIC_EMPLOYER: 'Employer ESIC (employer)',
  LWF_EMPLOYER: 'Employer LWF (employer)',
}
// the leaving item a component carries in a final settlement (payroll stage 7 - backend SettlementRole, change both together)
type SettlementRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['settlementRole']>
const SETTLEMENT_ROLE: Record<SettlementRoleKey, string> = {
  GRATUITY: 'Gratuity (earning)',
  LEAVE_ENCASHMENT: 'Leave encashment (earning)',
  NOTICE_PAY: 'Notice pay (earning)',
  NOTICE_RECOVERY: 'Notice recovery (deduction)',
}
// an earning's part in the house-rent rule of income tax (payroll stage 7, the tax year - backend TaxRole, change both together)
type TaxRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['taxRole']>
const TAX_ROLE: Record<TaxRoleKey, string> = {
  HOUSE_RENT_ALLOWANCE: 'House rent allowance',
  HOUSE_RENT_SALARY: 'Salary for the house-rent rule',
}
type WageClassification = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['wageClassification']>
const WAGE_CLASSIFICATION: Record<WageClassification, string> = {
  WAGE: 'Counts as wages',
  ADD_BACK: 'Counts towards the add-back',
  EXCLUDED: 'Outside statutory remuneration',
}
// the part a component plays for loans and advances (payroll stage 7 - backend LoanRole, change both together)
type LoanRoleKey = NonNullable<Awaited<ReturnType<typeof client.organization.salaryComponents.list>>[number]['loanRole']>
const LOAN_ROLE: Record<LoanRoleKey, string> = {
  DISBURSAL: 'Loan paid out (earning, never wages)',
  RECOVERY: 'Loan recovery (deduction)',
  INTEREST: 'Loan interest (deduction)',
}
// The groups on the page, in this order (as the breakup prints them, then the payslip's deductions - 2026-11-24)
const SALARY_KIND_GROUP: Record<SalaryKind, { order: number; label: string }> = {
  EARNING: { order: 1, label: 'Earnings - add up to the Monthly Gross' },
  EMPLOYER_CONTRIBUTION: { order: 2, label: 'Employer contributions - paid on top, part of the CTC' },
  DEDUCTION: { order: 3, label: 'Deductions - taken out of the monthly pay by payroll, never in a salary breakup' },
}

// The API of a master that only has a name (designations)
type NameOnlyApi = {
  create: (input: { name: string }) => Promise<unknown>
  update: (input: { id: number; name?: string | undefined; isActive?: boolean | undefined }) => Promise<unknown>
}

export function OrganizationPage() {
  const { can } = useAccess()
  const canChange = can('ORGANIZATION', 'WRITE')
  // the masters (with the retired ones) need Organization: View; the HOD posts their own area
  const canSeeMasters = can('ORGANIZATION')
  const canSeeHods = can('HOD_APPOINTMENTS')
  const [params, setParams] = useSearchParams()
  const tabs = organizationTabs(canSeeMasters, canSeeHods)
  const tab = tabs.find(([key]) => key === params.get('part'))?.[0] ?? tabs[0]?.[0] ?? ''
  const companies = useQuery({ ...orpc.organization.companies.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const workLocations = useQuery({ ...orpc.organization.workLocations.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const plants = useQuery({ ...orpc.organization.plants.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const costCenters = useQuery({ ...orpc.organization.costCenters.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const departments = useQuery({ ...orpc.organization.departments.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const designations = useQuery({ ...orpc.organization.designations.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const grades = useQuery({ ...orpc.organization.grades.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const positions = useQuery({ ...orpc.organization.positions.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const regions = useQuery({ ...orpc.organization.regions.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  const salaryComponents = useQuery({ ...orpc.organization.salaryComponents.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  // the same list the tab shows (one cache) - for the count on the tab
  const salaryStructures = useQuery({ ...orpc.organization.salaryStructures.list.queryOptions({ input: ALL }), enabled: canSeeMasters })
  // the plant whose departments are open
  const [plantDepartments, setPlantDepartments] = useState<PlantRow | null>(null)
  const companyOptions = (companies.data ?? [])
    .filter((c) => c.isActive)
    .map((c) => ({ value: String(c.id), label: `${c.code} · ${c.name}` }))
  // labelled with their company - the backend refuses one of another company
  const plantOptions = (plants.data ?? [])
    .filter((p) => p.isActive)
    .map((p) => ({ value: String(p.id), label: `${p.company.code} · ${p.plantCode} ${p.name}` }))
  // regions to put a work location in - a retired one is listed (marked) so a location that has it still shows it; the
  // backend refuses choosing it anew
  const regionOptions = (regions.data ?? []).map((r) => ({ value: String(r.id), label: r.isActive ? r.name : `${r.name} (retired)` }))
  const lists: Record<string, { isActive: boolean }[] | undefined> = {
    companies: companies.data, plants: plants.data, departments: departments.data,
    'cost-centres': costCenters.data, 'work-locations': workLocations.data, regions: regions.data,
    designations: designations.data, positions: positions.data, grades: grades.data,
    'salary-components': salaryComponents.data, 'salary-structures': salaryStructures.data,
  }
  // companies in use that miss employer details or their employee code series - a dot on the tab
  const companiesNeedingWork = (companies.data ?? []).filter((c) => c.isActive && (lacksEmployerDetails(c) || c.nextEmployeeNumber === null)).length

  const nameOnly = (singular: string, api: NameOnlyApi) => ({
    singular,
    item: (r: { name: string }) => ({ title: r.name }),
    preview: (v: Record<string, string>) => ({ title: v.name ?? '' }),
    sort: (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name),
    fields: [{ name: 'name', label: 'Name', required: true }],
    toValues: (r: { name: string }) => ({ name: r.name }),
    create: (v: Record<string, string>) => api.create({ name: v.name!.trim() }),
    update: (id: number, c: Record<string, string>, isActive?: boolean) => api.update({ id, name: opt(c.name ?? ''), isActive }),
  })

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm text-muted-foreground">Administration</p>
        <h1 className="page-title mt-1">Organization</h1>
      </header>

      <FormError
        error={
          companies.error ??
          workLocations.error ??
          plants.error ??
          costCenters.error ??
          departments.error ??
          designations.error ??
          grades.error ??
          positions.error ??
          regions.error ??
          salaryComponents.error
        }
      />

      <Tabs value={tab} onValueChange={(value) => setParams({ part: String(value) }, { replace: true })}>
        <PillTabsList key={tab}>
          {tabs.map(([value, label]) => (
            <PillTabsTrigger key={value} value={value} className="gap-1.5">
              {label}
              {lists[value] && <span className="text-xs tabular-nums opacity-60">{lists[value].filter((r) => r.isActive).length}</span>}
              {value === 'companies' && companiesNeedingWork > 0 && <span aria-label="needs attention" className="size-1.5 rounded-full bg-warning" />}
            </PillTabsTrigger>
          ))}
        </PillTabsList>

        {canSeeHods && (
          <TabsContent value="department-heads" className="mt-5">
            <DepartmentHeadsTab />
          </TabsContent>
        )}

        <TabsContent value="companies" className="mt-5">
          <MasterSection
            title="Companies" exportSection="companies"
            singular="company"
            about="A legal entity of the group. Its employer details are printed on EPF Form 11, ESIC Form 1 and Gratuity Form F."
            canChange={canChange}
            addShared
            rows={companies.data ?? []}
            loading={companies.isPending}
            preview={(v) => ({
              lead: <CompanyTile code={v.code || '?'} />,
              title: v.name ?? '',
              subtitle: [
                v.sapCompanyCode && `SAP ${v.sapCompanyCode}`,
                v.ecodePrefix && v.nextEmployeeNumber ? `Next code ${v.ecodePrefix}${v.nextEmployeeNumber.padStart(6, '0')}` : v.ecodePrefix && 'No next employee code yet',
                v.isIndiaPayroll === 'false' ? 'Overseas' : 'India payroll',
              ]
                .filter(Boolean)
                .join(' · '),
            })}
            item={(c) => ({
              lead: <CompanyLogo companyId={c.id} code={c.code} className="h-8" />,
              title: c.name,
              subtitle: [c.sapCompanyCode && `SAP ${c.sapCompanyCode}`, nextCodeOf(c) && `next ${nextCodeOf(c)}`, !c.isIndiaPayroll && 'Overseas']
                .filter(Boolean)
                .join(' · '),
            })}
            searchText={(c) => `${c.code} ${c.name} ${c.sapCompanyCode ?? ''} ${c.ecodePrefix} ${c.region ?? ''}`}
            sort={(a, b) => a.name.localeCompare(b.name)}
            filters={[
              { key: 'details', label: 'Missing employer details', warning: true, test: (c) => c.isActive && lacksEmployerDetails(c) },
              { key: 'series', label: 'No next employee code', warning: true, test: (c) => c.isActive && c.nextEmployeeNumber === null },
              { key: 'overseas', label: 'Overseas', test: (c) => !c.isIndiaPayroll },
            ]}
            detail={(c, actions) => <CompanyDetail company={c} plants={plants.data ?? []} actions={actions} onOpenPlant={setPlantDepartments} />}
            fields={[
              {
                section: 'Company',
                name: 'name',
                label: 'Company name',
                required: true,
                wide: true,
                placeholder: 'e.g. Rashmi Metaliks Limited',
              },
              { section: 'Company', name: 'code', label: 'Code', required: true, upperCase: true, placeholder: 'e.g. RML' },
              {
                section: 'Company',
                name: 'ecodePrefix',
                label: 'E-code prefix',
                required: true,
                upperCase: true,
                placeholder: 'e.g. RML',
                hint: 'Start of its employee codes (RML035384)',
              },
              {
                section: 'Company',
                name: 'nextEmployeeNumber',
                label: 'Next employee number',
                digitsOnly: 8,
                placeholder: 'e.g. 35385',
                hint: 'The number the next employee code gets (prefix + 6 digits, e.g. RML035385) - where the existing codes end',
              },
              {
                section: 'Company',
                name: 'sapCompanyCode',
                label: 'SAP company code',
                upperCase: true,
                placeholder: 'e.g. 1100',
                hint: 'Plant codes start with it',
              },
              {
                section: 'Company',
                name: 'isIndiaPayroll',
                label: 'India payroll',
                options: YES_NO,
                defaultValue: 'true',
                hint: 'No for overseas entities - no PF / ESIC / PT / TDS',
              },
              { section: 'Registrations', name: 'pan', label: 'Company PAN', upperCase: true, placeholder: 'AABCR1234K' },
              { section: 'Registrations', name: 'tan', label: 'TAN', upperCase: true, placeholder: 'CALR12345A' },
              {
                section: 'Registrations',
                name: 'gstin',
                label: 'GSTIN',
                upperCase: true,
                placeholder: '19AABCR1234K1Z5',
                hint: 'Characters 3-12 are the PAN',
              },
              { section: 'Registrations', name: 'ptRegistrationNo', label: 'PT registration number', upperCase: true },
              {
                section: 'Registrations',
                name: 'pfEstablishmentCode',
                label: 'PF establishment code',
                upperCase: true,
                placeholder: 'WBCAL0012345',
                // printed on EPF Form 11 - every India payroll company has one
                requiredWhen: (v) => v.isIndiaPayroll !== 'false',
                hint: 'Required for India payroll - printed on EPF Form 11',
              },
              {
                section: 'Registrations',
                name: 'esicEmployerCode',
                label: 'ESIC employer code',
                placeholder: '17 digits',
                requiredWhen: (v) => v.isIndiaPayroll !== 'false',
                hint: 'Required for India payroll - printed on ESIC Form 1',
              },
              {
                section: 'Address',
                name: 'address',
                label: 'Address',
                required: true,
                wide: true,
                multiline: true,
                placeholder: 'Building, street, area',
                hint: 'Printed on Gratuity Form F and ESIC Form 1',
              },
              {
                section: 'Address',
                name: 'countryCode',
                label: 'Country',
                options: COUNTRY_OPTIONS,
                defaultValue: 'IN',
                clears: ['region'],
              },
              { section: 'Address', name: 'region', label: 'State / region', required: true, optionsFor: regionChoices, placeholder: 'e.g. Dubai' },
              {
                section: 'Address',
                name: 'postalCode',
                label: 'PIN / postal code',
                placeholder: 'e.g. 700017',
                // abroad there may be no postal code
                requiredWhen: (v) => (v.countryCode || 'IN') === 'IN',
                hint: 'Required for India (6 digits)',
              },
            ]}
            toValues={(c) => ({
              code: c.code,
              name: c.name,
              ecodePrefix: c.ecodePrefix,
              nextEmployeeNumber: c.nextEmployeeNumber === null ? '' : String(c.nextEmployeeNumber),
              sapCompanyCode: c.sapCompanyCode ?? '',
              isIndiaPayroll: String(c.isIndiaPayroll),
              address: c.address ?? '',
              postalCode: c.postalCode ?? '',
              countryCode: c.countryCode,
              region: c.region ?? '',
              pan: c.pan ?? '',
              tan: c.tan ?? '',
              gstin: c.gstin ?? '',
              pfEstablishmentCode: c.pfEstablishmentCode ?? '',
              esicEmployerCode: c.esicEmployerCode ?? '',
              ptRegistrationNo: c.ptRegistrationNo ?? '',
            })}
            create={(v) =>
              client.organization.companies.create({
                code: v.code!.trim(),
                name: v.name!.trim(),
                ecodePrefix: v.ecodePrefix!.trim(),
                nextEmployeeNumber: num(v.nextEmployeeNumber),
                sapCompanyCode: opt(v.sapCompanyCode ?? ''),
                isIndiaPayroll: bool(v.isIndiaPayroll),
                address: v.address!.trim(),
                postalCode: opt(v.postalCode ?? ''),
                countryCode: opt(v.countryCode ?? ''),
                region: v.region!.trim(),
                pan: opt(v.pan ?? ''),
                tan: opt(v.tan ?? ''),
                gstin: opt(v.gstin ?? ''),
                pfEstablishmentCode: opt(v.pfEstablishmentCode ?? ''),
                esicEmployerCode: opt(v.esicEmployerCode ?? ''),
                ptRegistrationNo: opt(v.ptRegistrationNo ?? ''),
              })
            }
            update={(id, c, isActive) =>
              client.organization.companies.update({
                id,
                code: opt(c.code ?? ''),
                name: opt(c.name ?? ''),
                ecodePrefix: opt(c.ecodePrefix ?? ''),
                nextEmployeeNumber: num(c.nextEmployeeNumber),
                sapCompanyCode: opt(c.sapCompanyCode ?? ''),
                isIndiaPayroll: bool(c.isIndiaPayroll),
                address: opt(c.address ?? ''),
                postalCode: opt(c.postalCode ?? ''),
                countryCode: opt(c.countryCode ?? ''),
                region: opt(c.region ?? ''),
                pan: opt(c.pan ?? ''),
                tan: opt(c.tan ?? ''),
                gstin: opt(c.gstin ?? ''),
                pfEstablishmentCode: opt(c.pfEstablishmentCode ?? ''),
                esicEmployerCode: opt(c.esicEmployerCode ?? ''),
                ptRegistrationNo: opt(c.ptRegistrationNo ?? ''),
                isActive,
              })
            }
          />
        </TabsContent>

        <TabsContent value="work-locations" className="mt-5">
          <MasterSection
            title="Work locations" exportSection="workLocations"
            singular="work location"
            about="A place where people work - any company can use it. Its state decides Professional Tax and LWF."
            canChange={canChange}
            shared
            rows={workLocations.data ?? []}
            loading={workLocations.isPending}
            preview={(v) => ({
              title: v.name ?? '',
              subtitle: [INDIAN_STATE_OPTIONS.find((o) => o.value === v.stateCode)?.label ?? (v.countryCode !== 'IN' ? countryName(v.countryCode ?? '') : ''), v.timezone]
                .filter(Boolean)
                .join(' · '),
            })}
            columns={[
              { label: 'Location', value: (l) => <span className="font-medium">{l.name}</span> },
              { label: 'Country / state', value: (l) => [l.countryCode, l.stateCode].filter(Boolean).join(' · ') },
              { label: 'Region', value: (l) => l.region?.name ?? '' },
              { label: 'Address', wrap: true, value: (l) => [l.address, l.postalCode].filter(Boolean).join(' - ') },
              { label: 'Time zone', value: (l) => l.timezone },
              { label: 'Mobile attendance', value: (l) => l.radiusMeters ? `${l.radiusMeters} m` : 'Off' },
            ]}
            fields={[
              {
                name: 'name',
                label: 'Location',
                required: true,
                hint: 'Short name of the place, e.g. Kharagpur Works, Kolkata HQ - any company can use it',
              },
              { name: 'countryCode', label: 'Country', required: true, options: COUNTRY_OPTIONS, defaultValue: 'IN' },
              {
                name: 'stateCode',
                label: 'State',
                required: true,
                options: INDIAN_STATE_OPTIONS,
                hint: 'Decides Professional Tax and LWF',
                showWhen: (v) => v.countryCode === 'IN',
              },
              { name: 'timezone', label: 'Time zone', required: true, options: TIME_ZONE_OPTIONS, defaultValue: 'Asia/Kolkata' },
              {
                name: 'regionId',
                label: 'Region',
                options: regionOptions,
                clearable: true,
                hint: 'e.g. East - the list is on the Regions tab',
              },
              { name: 'address', label: 'Address', multiline: true, wide: true, clearable: true },
              {
                name: 'postalCode',
                label: 'PIN code',
                clearable: true,
                hint: 'In India: 6 digits',
              },
              { name: 'latitude', label: 'Latitude', section: 'Mobile attendance', placeholder: '−6.2088', clearable: true, requiredWhen: hasFence },
              { name: 'longitude', label: 'Longitude', section: 'Mobile attendance', placeholder: '106.8456', clearable: true, requiredWhen: hasFence },
              { name: 'radiusMeters', label: 'Radius (metres)', section: 'Mobile attendance', clearable: true, requiredWhen: hasFence, placeholder: '100', hint: 'Clear all three fields to turn off mobile punches for everyone assigned here.' },
            ]}
            toValues={(l) => ({
              latitude: String(l.latitude ?? ''), longitude: String(l.longitude ?? ''), radiusMeters: String(l.radiusMeters ?? ''),
              name: l.name,
              countryCode: l.countryCode,
              stateCode: l.stateCode ?? '',
              timezone: l.timezone,
              regionId: l.region ? String(l.region.id) : '',
              address: l.address ?? '',
              postalCode: l.postalCode ?? '',
            })}
            create={(v) =>
              client.organization.workLocations.create({
                fence: siteFence(v) ?? undefined,
                name: v.name!.trim(),
                countryCode: opt(v.countryCode ?? ''),
                stateCode: opt(v.stateCode ?? ''),
                timezone: opt(v.timezone ?? ''),
                regionId: num(v.regionId),
                address: opt(v.address ?? ''),
                postalCode: opt(v.postalCode ?? ''),
              })
            }
            update={(id, c, isActive, values) =>
              client.organization.workLocations.update({
                fence: values && fenceFields.some(k => k in c) ? siteFence(values) : undefined,
                id,
                name: opt(c.name ?? ''),
                countryCode: opt(c.countryCode ?? ''),
                stateCode: opt(c.stateCode ?? ''),
                timezone: opt(c.timezone ?? ''),
                regionId: c.regionId === undefined ? undefined : c.regionId === '' ? null : Number(c.regionId),
                address: orNull(c.address),
                postalCode: orNull(c.postalCode),
                isActive,
              })
            }
          />
        </TabsContent>

        <TabsContent value="regions" className="mt-5">
          <MasterSection title="Regions" exportSection="regions" canChange={canChange} shared rows={regions.data ?? []} loading={regions.isPending} {...nameOnly('region', client.organization.regions)} />
        </TabsContent>

        <TabsContent value="plants" className="mt-5">
          <MasterSection
            title="Plants" exportSection="plants"
            singular="plant"
            about="An SAP plant of one company. After saving, tick the departments that run at it."
            canChange={canChange}
            rows={plants.data ?? []}
            loading={plants.isPending}
            sort={(a, b) => a.company.name.localeCompare(b.company.name) || a.plantCode.localeCompare(b.plantCode)}
            groupBy={(p) => ({ key: p.company.id, label: <CompanyHeading code={p.company.code} name={p.company.name} /> })}
            searchText={(p) => `${p.plantCode} ${p.name} ${p.company.code} ${p.company.name} ${p.address ?? ''} ${p.region ?? ''}`}
            filters={[{ key: 'no-departments', label: 'No departments', warning: true, test: (p) => p.isActive && p._count.departments === 0 }]}
            preview={(v) => ({
              lead: <CodeChip code={v.plantCode} />,
              title: v.name ?? '',
              subtitle: [companyOptions.find((o) => o.value === v.companyId)?.label, v.region].filter(Boolean).join(' · '),
            })}
            item={(p) => ({
              lead: <span className="w-10 shrink-0 text-xs text-muted-foreground tabular-nums">{p.plantCode}</span>,
              title: p.name,
              subtitle: [p.address, p.postalCode].filter(Boolean).join(' - ') || undefined,
              tags: <PlantDepartmentsButton plant={p} onOpen={setPlantDepartments} />,
            })}
            columns={[
              {
                label: 'Plant',
                wrap: true,
                value: (p) => (
                  <span>
                    <span className="mr-1.5 text-muted-foreground tabular-nums">{p.plantCode}</span>
                    <span className="font-medium">{p.name}</span>
                  </span>
                ),
              },
              {
                // company -> plant -> department (2026-11-18): which departments run at the plant
                label: 'Depts',
                value: (p) => <PlantDepartmentsButton plant={p} onOpen={setPlantDepartments} />,
              },
              {
                label: 'Address',
                wrap: true,
                value: (p) => {
                  const address = [p.address, p.postalCode].filter(Boolean).join(' - ')
                  return (
                    <span title={address} className="line-clamp-1 text-xs">
                      {address || '—'}
                    </span>
                  )
                },
              },
              { label: 'State / region', value: (p) => p.region || countryName(p.countryCode) },
            ]}
            fields={[
              {
                section: 'Plant',
                name: 'companyId',
                label: 'Company',
                required: true,
                createOnly: true,
                wide: true,
                options: companyOptions,
                hint: 'Set once - a plant always belongs to this company',
              },
              {
                section: 'Plant',
                name: 'plantCode',
                label: 'Plant code',
                required: true,
                upperCase: true,
                placeholder: 'e.g. 1101',
                hint: 'SAP plant code, unique within the company',
              },
              { section: 'Plant', name: 'name', label: 'Plant name', required: true, placeholder: 'e.g. RML HQ' },
              { section: 'Address', name: 'address', label: 'Address', wide: true, multiline: true, placeholder: 'Building, street, area' },
              {
                section: 'Address',
                name: 'countryCode',
                label: 'Country',
                options: COUNTRY_OPTIONS,
                defaultValue: 'IN',
                clears: ['region'],
              },
              { section: 'Address', name: 'region', label: 'State / region', optionsFor: regionChoices, placeholder: 'e.g. Dubai' },
              { section: 'Address', name: 'postalCode', label: 'PIN / postal code', placeholder: 'e.g. 721301' },
            ]}
            toValues={(p) => ({
              companyId: String(p.company.id),
              plantCode: p.plantCode,
              name: p.name,
              address: p.address ?? '',
              postalCode: p.postalCode ?? '',
              countryCode: p.countryCode,
              region: p.region ?? '',
            })}
            create={(v) =>
              client.organization.plants.create({
                companyId: Number(v.companyId),
                plantCode: v.plantCode!.trim(),
                name: v.name!.trim(),
                address: opt(v.address ?? ''),
                postalCode: opt(v.postalCode ?? ''),
                countryCode: opt(v.countryCode ?? ''),
                region: opt(v.region ?? ''),
              })
            }
            update={(id, c, isActive) =>
              client.organization.plants.update({
                id,
                plantCode: opt(c.plantCode ?? ''),
                name: opt(c.name ?? ''),
                address: opt(c.address ?? ''),
                postalCode: opt(c.postalCode ?? ''),
                countryCode: opt(c.countryCode ?? ''),
                region: opt(c.region ?? ''),
                isActive,
              })
            }
          />
          {plantDepartments && <PlantDepartmentsDrawer plant={plantDepartments} canChange={canChange} onClose={() => setPlantDepartments(null)} />}
        </TabsContent>

        <TabsContent value="cost-centres" className="mt-5">
          <MasterSection
            title="Cost centres" exportSection="costCenters"
            singular="cost centre"
            about="An SAP cost centre of one company, optionally tied to one of its plants."
            canChange={canChange}
            rows={costCenters.data ?? []}
            loading={costCenters.isPending}
            preview={(v) => ({
              lead: <CodeChip code={v.code} />,
              title: v.name ?? '',
              subtitle: [companyOptions.find((o) => o.value === v.companyId)?.label, plantOptions.find((o) => o.value === v.plantId)?.label].filter(Boolean).join(' · '),
            })}
            sort={(a, b) => a.company.name.localeCompare(b.company.name) || a.code.localeCompare(b.code)}
            groupBy={(cc) => ({ key: cc.company.id, label: <CompanyHeading code={cc.company.code} name={cc.company.name} /> })}
            searchText={(cc) => `${cc.code} ${cc.name} ${cc.company.code} ${cc.company.name} ${cc.plant?.plantCode ?? ''} ${cc.plant?.name ?? ''}`}
            directory={(cc) => ({ name: cc.name, code: cc.code, company: cc.company, plant: cc.plant })}
            fields={[
              {
                name: 'companyId',
                label: 'Company',
                required: true,
                createOnly: true,
                options: companyOptions,
                hint: 'Set once - it always belongs to this company',
              },
              {
                name: 'code',
                label: 'Cost centre code',
                required: true,
                upperCase: true,
                placeholder: 'e.g. 1701',
                hint: 'SAP code, unique within the company',
              },
              { name: 'name', label: 'Name', required: true, placeholder: 'e.g. Production' },
              { name: 'plantId', label: 'Plant', options: plantOptions, hint: 'A plant of the same company' },
            ]}
            toValues={(cc) => ({
              companyId: String(cc.company.id),
              code: cc.code,
              name: cc.name,
              plantId: cc.plant ? String(cc.plant.id) : '',
            })}
            create={(v) =>
              client.organization.costCenters.create({
                companyId: Number(v.companyId),
                code: v.code!.trim(),
                name: v.name!.trim(),
                plantId: num(v.plantId),
              })
            }
            update={(id, c, isActive) =>
              client.organization.costCenters.update({
                id,
                code: opt(c.code ?? ''),
                name: opt(c.name ?? ''),
                plantId: num(c.plantId),
                isActive,
              })
            }
          />
        </TabsContent>

        <TabsContent value="departments" className="mt-5">
          <MasterSection
            title="Departments" exportSection="departments"
            singular="department"
            about="Shared by every company - tick it at each plant where it runs (Plants tab)."
            canChange={canChange}
            shared
            rows={departments.data ?? []}
            loading={departments.isPending}
            sort={(a, b) => a.name.localeCompare(b.name)}
            directory={(d) => ({ name: d.name, code: d.code })}
            preview={(v) => ({ title: v.name ?? '', subtitle: v.code })}
            searchText={(d) => `${d.code} ${d.name}`}
            fields={[
              { name: 'code', label: 'Code', required: true, hint: 'As in SAP / VBMS, e.g. ELEC.MAINT' },
              { name: 'name', label: 'Name', required: true },
            ]}
            toValues={(d) => ({ code: d.code, name: d.name })}
            create={(v) => client.organization.departments.create({ code: v.code!.trim(), name: v.name!.trim() })}
            update={(id, c, isActive) =>
              client.organization.departments.update({ id, code: opt(c.code ?? ''), name: opt(c.name ?? ''), isActive })
            }
          />
        </TabsContent>
        <TabsContent value="designations" className="mt-5">
          <MasterSection
            title="Designations" exportSection="designations"
            canChange={canChange}
            shared
            rows={designations.data ?? []}
            loading={designations.isPending}
            {...nameOnly('designation', client.organization.designations)}
          />
        </TabsContent>
        <TabsContent value="positions" className="mt-5">
          <MasterSection title="Positions" exportSection="positions" canChange={canChange} shared rows={positions.data ?? []} loading={positions.isPending} {...nameOnly('position', client.organization.positions)} />
        </TabsContent>
        <TabsContent value="grades" className="mt-5">
          <MasterSection
            title="Grades" exportSection="grades"
            singular="grade"
            about="A seniority level. The rank orders grades: 1 is the most senior."
            canChange={canChange}
            shared
            rows={grades.data ?? []}
            loading={grades.isPending}
            // seniority order: rank 1 = the top
            sort={(a, b) => a.rank - b.rank}
            searchText={(g) => `${g.code} ${g.name}`}
            preview={(v) => ({ lead: <OrderBadge value={v.rank || '?'} title="Rank" />, title: v.name ?? '', subtitle: v.code })}
            item={(g) => ({ lead: <OrderBadge value={g.rank} title="Rank - lower is more senior" />, title: g.name, subtitle: g.code })}
            fields={[
              { name: 'code', label: 'Code', required: true, upperCase: true, hint: 'e.g. M1' },
              { name: 'name', label: 'Name', required: true, hint: 'e.g. Manager 1' },
              {
                name: 'rank',
                label: 'Rank',
                required: true,
                digitsOnly: 3,
                hint: 'Seniority order: a whole number 0-999, lower = more senior (1 = the top)',
              },
            ]}
            toValues={(g) => ({ code: g.code, name: g.name, rank: String(g.rank) })}
            create={(v) => client.organization.grades.create({ code: v.code!.trim(), name: v.name!.trim(), rank: Number(v.rank) })}
            update={(id, c, isActive) =>
              client.organization.grades.update({ id, code: opt(c.code ?? ''), name: opt(c.name ?? ''), rank: num(c.rank), isActive })
            }
          />
        </TabsContent>

        <TabsContent value="salary-components" className="mt-5">
          <MasterSection
            title="Salary components" exportSection="salaryComponents"
            singular="salary component"
            about="A line of the salary breakup in offer letters, an item entered each month in payroll, or a deduction on the payslip."
            canChange={canChange}
            shared
            rows={salaryComponents.data ?? []}
            loading={salaryComponents.isPending}
            // as the offer letter's breakup prints them: earnings first, each group in its order; deductions last
            sort={(a, b) => SALARY_KIND_GROUP[a.kind].order - SALARY_KIND_GROUP[b.kind].order || a.displayOrder - b.displayOrder}
            groupBy={(s) => ({ key: s.kind, label: SALARY_KIND_GROUP[s.kind].label })}
            searchText={(s) => `${s.name} ${s.code ?? ''} ${SALARY_KIND[s.kind]}`}
            preview={(v) => ({
              lead: <OrderBadge value={v.displayOrder || '?'} title="Order" />,
              title: v.name ?? '',
              subtitle: [SALARY_KIND[v.kind as SalaryKind], v.enteredMonthly === 'yes' ? 'Entered each month' : '', v.kind === 'EARNING' && v.enteredMonthly !== 'yes' && v.cutForUnpaidDays === 'no' ? 'Paid in full for unpaid days' : '', v.code ?? ''].filter(Boolean).join(' · '),
            })}
            item={(s) => ({ lead: <OrderBadge value={s.displayOrder} title="Order in the breakup" />, title: s.name, subtitle: [s.code, s.enteredMonthly ? 'Entered each month in payroll' : '', s.kind === 'EARNING' && !s.enteredMonthly && !s.cutForUnpaidDays ? 'Paid in full for unpaid days' : '', s.kind === 'EARNING' && s.pfWage ? 'PF wage' : '', s.statutoryRole ? STATUTORY_ROLE[s.statutoryRole] : '', s.settlementRole ? `Settlement: ${SETTLEMENT_ROLE[s.settlementRole]}` : '', s.loanRole ? LOAN_ROLE[s.loanRole] : '', s.taxRole ? TAX_ROLE[s.taxRole] : ''].filter(Boolean).join(' · ') || undefined })}
            fields={[
              { name: 'name', label: 'Name', required: true, placeholder: 'e.g. Special Allowance', hint: 'As printed in the salary breakup of the offer letter, or on the payslip' },
              {
                name: 'kind',
                label: 'Type',
                required: true,
                options: Object.entries(SALARY_KIND).map(([value, label]) => ({ value, label })),
                hint: 'Earnings add up to the Monthly Gross; employer contributions are paid on top (part of the CTC)',
              },
              { name: 'displayOrder', label: 'Order', required: true, digitsOnly: 3, placeholder: 'e.g. 65', hint: 'Position in the breakup - lower comes first' },
              { name: 'code', label: 'Code', upperCase: true, clearable: true, placeholder: 'e.g. BASIC', hint: 'Short code for Excel files and the payroll register - capital letters, digits and _' },
              {
                name: 'enteredMonthly',
                label: 'How it is filled',
                required: true,
                defaultValue: 'no',
                options: [
                  { value: 'no', label: 'From the salary breakup' },
                  { value: 'yes', label: 'Entered each month in payroll' },
                ],
                hint: 'Entered each month: an incentive, a canteen recovery... - never part of a salary breakup. An earning keeps what it was added with.',
              },
              {
                // payroll stage 3 (the user, 2026-11-27): only an earning of the salary breakup is cut for unpaid days
                name: 'cutForUnpaidDays',
                label: 'For unpaid days',
                required: true,
                defaultValue: 'yes',
                options: [
                  { value: 'yes', label: 'Cut for unpaid days' },
                  { value: 'no', label: 'Paid in full' },
                ],
                hint: 'In payroll, a day is worth the monthly amount ÷ the days of the pay period. “Paid in full”: paid for every day in the company, unpaid days or not.',
                showWhen: (v) => v.kind === 'EARNING' && v.enteredMonthly !== 'yes',
              },
              // payroll stage 4 (the user, 2026-11-27): what the deductions are worked out on - your CA's answers as ticks
              {
                name: 'wageClassification',
                label: 'Statutory wages for deductions',
                clearable: true,
                options: [{ value: '', label: 'Unclassified' }, ...Object.entries(WAGE_CLASSIFICATION).map(([value, label]) => ({ value, label }))],
                hint: 'Used for the 50% deduction cap. Gratuity and loan payouts are excluded automatically.',
                showWhen: (v) => v.kind === 'EARNING' && v.settlementRole !== 'GRATUITY' && v.loanRole !== 'DISBURSAL',
              },
              { name: 'pfWage', label: 'PF wages', required: true, defaultValue: 'no', options: [{ value: 'yes', label: 'Counts for PF wages' }, { value: 'no', label: 'Not a PF wage' }], hint: 'Basic and DA count for PF (your CA confirms the wage rules)', showWhen: (v) => v.kind === 'EARNING' },
              { name: 'esiWage', label: 'ESI wages', required: true, defaultValue: 'yes', options: [{ value: 'yes', label: 'Counts for ESI wages' }, { value: 'no', label: 'Not an ESI wage' }], showWhen: (v) => v.kind === 'EARNING' },
              { name: 'taxable', label: 'Income tax', required: true, defaultValue: 'yes', options: [{ value: 'yes', label: 'Taxable' }, { value: 'no', label: 'Not taxable' }], showWhen: (v) => v.kind === 'EARNING' },
              {
                name: 'statutoryRole',
                label: 'Statutory amount',
                clearable: true,
                options: [{ value: '', label: 'None' }, ...Object.entries(STATUTORY_ROLE).map(([value, label]) => ({ value, label }))],
                hint: 'The amount payroll works out into this component - one component each. What the employee pays is a deduction (income tax is also entered each month); what the company pays, an employer contribution.',
                showWhen: (v) => v.kind !== 'EARNING',
              },
              {
                // payroll stage 7 (the user, 2026-11-29): HR types these amounts on a leaver's final settlement
                name: 'settlementRole',
                label: 'Settlement item',
                clearable: true,
                options: [{ value: '', label: 'None' }, ...Object.entries(SETTLEMENT_ROLE).map(([value, label]) => ({ value, label }))],
                hint: 'The leaving item typed on a final settlement - one component each. Gratuity, leave encashment and notice pay are earnings; the notice recovery a deduction.',
                showWhen: (v) => v.enteredMonthly === 'yes' && v.kind !== 'EMPLOYER_CONTRIBUTION',
              },
              {
                // payroll stage 7 (the user, 2026-12-02): what loans and advances use this component for
                name: 'loanRole',
                label: 'Loans',
                clearable: true,
                options: [{ value: '', label: 'None' }, ...Object.entries(LOAN_ROLE).map(([value, label]) => ({ value, label }))],
                hint: 'Loan paid out: an earning entered each month, not a PF or ESI wage and not taxable (one). Loan recovery: a deduction from the salary breakup setting (each loan type picks one). Loan interest: a deduction (one).',
                showWhen: (v) => v.kind !== 'EMPLOYER_CONTRIBUTION',
              },
              {
                // payroll stage 7, the tax year (the user, 2026-12-04): what the house-rent exemption of income tax looks at
                name: 'taxRole',
                label: 'House-rent rule (income tax)',
                clearable: true,
                options: [{ value: '', label: 'None' }, ...Object.entries(TAX_ROLE).map(([value, label]) => ({ value, label }))],
                hint: 'House rent allowance: the allowance whose exempt part is worked out from the rent an employee declares. Salary for the house-rent rule: what the rent is measured against (Basic, DA).',
                showWhen: (v) => v.kind === 'EARNING',
              },
            ]}
            toValues={(s) => ({ name: s.name, kind: s.kind, displayOrder: String(s.displayOrder), code: s.code ?? '', enteredMonthly: s.enteredMonthly ? 'yes' : 'no', cutForUnpaidDays: s.cutForUnpaidDays ? 'yes' : 'no', pfWage: s.pfWage ? 'yes' : 'no', esiWage: s.esiWage ? 'yes' : 'no', taxable: s.taxable ? 'yes' : 'no', statutoryRole: s.statutoryRole ?? '', settlementRole: s.settlementRole ?? '', loanRole: s.loanRole ?? '', taxRole: s.taxRole ?? '', wageClassification: s.wageClassification ?? '' })}
            create={(v) =>
              client.organization.salaryComponents.create({
                name: v.name!.trim(),
                kind: v.kind as SalaryKind,
                displayOrder: Number(v.displayOrder),
                code: v.code?.trim() ? v.code.trim() : null,
                enteredMonthly: v.enteredMonthly === 'yes',
                cutForUnpaidDays: v.cutForUnpaidDays !== 'no',
                pfWage: v.pfWage === 'yes',
                esiWage: v.esiWage !== 'no',
                taxable: v.taxable !== 'no',
                statutoryRole: v.kind !== 'EARNING' && v.statutoryRole ? (v.statutoryRole as StatutoryRoleKey) : null,
                settlementRole: v.enteredMonthly === 'yes' && v.settlementRole ? (v.settlementRole as SettlementRoleKey) : null,
                loanRole: v.loanRole ? (v.loanRole as LoanRoleKey) : null,
                wageClassification: v.wageClassification ? (v.wageClassification as WageClassification) : null,
                taxRole: v.kind === 'EARNING' && v.taxRole ? (v.taxRole as TaxRoleKey) : null,
              })
            }
            update={(id, c, isActive) =>
              client.organization.salaryComponents.update({
                id,
                name: opt(c.name ?? ''),
                kind: (c.kind || undefined) as SalaryKind | undefined,
                displayOrder: num(c.displayOrder),
                ...(c.code !== undefined && { code: c.code.trim() ? c.code.trim() : null }),
                ...(c.enteredMonthly !== undefined && { enteredMonthly: c.enteredMonthly === 'yes' }),
                ...(c.cutForUnpaidDays !== undefined && { cutForUnpaidDays: c.cutForUnpaidDays === 'yes' }),
                ...(c.pfWage !== undefined && { pfWage: c.pfWage === 'yes' }),
                ...(c.esiWage !== undefined && { esiWage: c.esiWage === 'yes' }),
                ...(c.taxable !== undefined && { taxable: c.taxable === 'yes' }),
                ...(c.statutoryRole !== undefined && { statutoryRole: c.statutoryRole ? (c.statutoryRole as StatutoryRoleKey) : null }),
                ...(c.settlementRole !== undefined && { settlementRole: c.settlementRole ? (c.settlementRole as SettlementRoleKey) : null }),
                ...(c.loanRole !== undefined && { loanRole: c.loanRole ? (c.loanRole as LoanRoleKey) : null }),
                ...(c.wageClassification !== undefined && { wageClassification: c.wageClassification ? (c.wageClassification as WageClassification) : null }),
                ...(c.taxRole !== undefined && { taxRole: c.taxRole ? (c.taxRole as TaxRoleKey) : null }),
                isActive,
              })
            }
          />
        </TabsContent>

        {canSeeMasters && (
          <TabsContent value="salary-structures" className="mt-5">
            <SalaryStructuresTab canChange={canChange} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}

const countryName = (code: string) => COUNTRY_OPTIONS.find((o) => o.value === code)?.label.replace(/ \(\w+\)$/, '') ?? code

// How many departments run at a plant - opens them (amber when none: nobody can be placed there yet)
function PlantDepartmentsButton({ plant, onOpen }: { plant: PlantRow; onOpen: (plant: PlantRow) => void }) {
  const n = plant._count.departments
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-7 min-w-9 shrink-0 items-center justify-center rounded-full px-2.5 text-xs font-medium tabular-nums transition-colors max-sm:h-9',
        n === 0 ? 'bg-warning/15 text-warning-ink hover:bg-warning/25' : 'bg-surface-2 hover:bg-hero hover:text-hero-foreground',
      )}
      title="See or change the departments that run at this plant"
      aria-label={`${n} departments - see or change them`}
      onClick={() => onOpen(plant)}
    >
      {n === 0 ? 'None' : n}
    </button>
  )
}

// The company a group of plants / cost centres belongs to
function CompanyHeading({ code, name }: { code: string; name: string }) {
  return (
    <>
      <span className="font-semibold">{code}</span>
      <span className="text-muted-foreground">{name}</span>
    </>
  )
}

// A code in front of a preview (a plant's, a cost centre's)
function CodeChip({ code }: { code: string | undefined }) {
  return <span className="grid h-8 min-w-12 shrink-0 place-items-center rounded-xl bg-surface-2 px-1.5 text-xs font-semibold text-foreground tabular-nums">{code || '?'}</span>
}

// A small number in front of a list entry (a grade's rank, a salary component's order)
function OrderBadge({ value, title }: { value: number | string; title: string }) {
  return (
    <span title={title} className="grid h-7 min-w-7 shrink-0 place-items-center rounded-lg bg-surface-2 px-1 text-xs font-semibold text-muted-foreground tabular-nums">
      {value}
    </span>
  )
}
