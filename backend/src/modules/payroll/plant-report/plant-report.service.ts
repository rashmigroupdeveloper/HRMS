import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { scopeOf, wholeCompanyScopeOf } from '#core/auth/scope'
import { reportFile, reportSheet, type ReportField } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { fromPaise, toPaise } from '#shared/utils/money'
import { today } from '#shared/utils/dates'
import * as payslipsRepository from '../payslips/payslips.repository.js'
import * as peopleService from '../people/people.service.js'
import * as plantReportRepository from './plant-report.repository.js'
import type { PlantReportInput } from './plant-report.schema.js'

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const STAMP = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const sum = (amounts: number[]) => fromPaise(amounts.reduce((total, a) => total + toPaise(a), 0))

type PlantRef = { id: number; plantCode: string; name: string; company: { id: number; code: string; name: string } }
type BillingEntry = { companyId: number; companyCode: string; headcount: number }

export type PlantReportRow = {
  plantId: number
  plantCode: string
  plantName: string
  companyId: number
  companyCode: string
  companyName: string
  headcount: number
  primaryCount: number
  secondaryCount: number
  paidDays: number | null
  earnedGross: number | null
  deductions: number | null
  netPay: number | null
  employerContributions: number | null
  totalCost: number | null
  monthlyGross: number | null
  annualCtc: number | null
  currency: string | null
  mixedCurrency: boolean
  billingMix: BillingEntry[]
}

export type PlantMatrixRow = {
  workingPlantId: number
  workingPlantCode: string
  workingPlantName: string
  workingCompanyId: number
  workingCompanyCode: string
  legalCompanyId: number
  legalCompanyCode: string
  legalCompanyName: string
  isCrossCompany: boolean
  headcount: number
  primaryCount: number
  secondaryCount: number
  paidDays: number | null
  earnedGross: number | null
  deductions: number | null
  netPay: number | null
  employerContributions: number | null
  totalCost: number | null
  monthlyGross: number | null
  annualCtc: number | null
  currency: string | null
  mixedCurrency: boolean
}

type PersonItem = {
  workingPlant: PlantRef
  groupPlant: PlantRef
  legalCompany: { id: number; code: string; name: string }
  primary: boolean
  secondary: boolean
  paidDays: number
  earnedGross: number | null
  deductions: number | null
  netPay: number | null
  employerContributions: number | null
  totalCost: number | null
  monthlyGross: number | null
  annualCtc: number | null
  currency: string | null
}

function currencyOf(items: { currency: string | null }[]) {
  const seen = new Set(items.map((i) => i.currency).filter((c): c is string => !!c))
  if (seen.size > 1) return { currency: null, mixedCurrency: true }
  return { currency: [...seen][0] ?? 'INR', mixedCurrency: false }
}

function aggregateItems(items: PersonItem[]) {
  const billingByGroup = new Map<number, Map<number, BillingEntry>>()
  const grouped = new Map<number, { plant: PlantRef; items: PersonItem[] }>()
  for (const item of items) {
    const g = grouped.get(item.groupPlant.id) ?? { plant: item.groupPlant, items: [] }
    g.items.push(item)
    grouped.set(item.groupPlant.id, g)

    const bMap = billingByGroup.get(item.groupPlant.id) ?? new Map<number, BillingEntry>()
    const b = bMap.get(item.legalCompany.id) ?? { companyId: item.legalCompany.id, companyCode: item.legalCompany.code, headcount: 0 }
    b.headcount++
    bMap.set(item.legalCompany.id, b)
    billingByGroup.set(item.groupPlant.id, bMap)
  }

  const sumNullable = (vals: (number | null)[], mixed: boolean) => {
    if (mixed) return null
    const present = vals.filter((v): v is number => v !== null)
    return present.length ? sum(present) : null
  }

  const buildAmounts = (list: PersonItem[]) => {
    const { currency, mixedCurrency } = currencyOf(list)
    return {
      headcount: list.length,
      primaryCount: list.filter((i) => i.primary).length,
      secondaryCount: list.filter((i) => i.secondary).length,
      paidDays: list.some((i) => i.paidDays > 0) ? Math.round(list.reduce((s, i) => s + i.paidDays, 0) * 10) / 10 : null,
      earnedGross: sumNullable(list.map((i) => i.earnedGross), mixedCurrency),
      deductions: sumNullable(list.map((i) => i.deductions), mixedCurrency),
      netPay: sumNullable(list.map((i) => i.netPay), mixedCurrency),
      employerContributions: sumNullable(list.map((i) => i.employerContributions), mixedCurrency),
      totalCost: sumNullable(list.map((i) => i.totalCost), mixedCurrency),
      monthlyGross: sumNullable(list.map((i) => i.monthlyGross), mixedCurrency),
      annualCtc: sumNullable(list.map((i) => i.annualCtc), mixedCurrency),
      currency,
      mixedCurrency,
    }
  }

  const plants: PlantReportRow[] = [...grouped.values()]
    .map(({ plant, items: list }) => ({
      plantId: plant.id,
      plantCode: plant.plantCode,
      plantName: plant.name,
      companyId: plant.company.id,
      companyCode: plant.company.code,
      companyName: plant.company.name,
      ...buildAmounts(list),
      billingMix: [...(billingByGroup.get(plant.id)?.values() ?? [])].sort((a, b) => a.companyCode.localeCompare(b.companyCode)),
    }))
    .sort((a, b) => a.companyCode.localeCompare(b.companyCode) || a.plantCode.localeCompare(b.plantCode) || a.plantName.localeCompare(b.plantName))

  const matrixMap = new Map<string, { workingPlant: PlantRef; legalCompany: { id: number; code: string; name: string }; items: PersonItem[] }>()
  for (const item of items) {
    const key = `${item.workingPlant.id}:${item.legalCompany.id}`
    const m = matrixMap.get(key) ?? { workingPlant: item.workingPlant, legalCompany: item.legalCompany, items: [] }
    m.items.push(item)
    matrixMap.set(key, m)
  }

  const matrix: PlantMatrixRow[] = [...matrixMap.values()]
    .map(({ workingPlant, legalCompany, items: list }) => ({
      workingPlantId: workingPlant.id,
      workingPlantCode: workingPlant.plantCode,
      workingPlantName: workingPlant.name,
      workingCompanyId: workingPlant.company.id,
      workingCompanyCode: workingPlant.company.code,
      legalCompanyId: legalCompany.id,
      legalCompanyCode: legalCompany.code,
      legalCompanyName: legalCompany.name,
      isCrossCompany: workingPlant.company.id !== legalCompany.id,
      ...buildAmounts(list),
    }))
    .sort(
      (a, b) =>
        Number(b.isCrossCompany) - Number(a.isCrossCompany) ||
        a.workingCompanyCode.localeCompare(b.workingCompanyCode) ||
        a.workingPlantCode.localeCompare(b.workingPlantCode) ||
        a.legalCompanyCode.localeCompare(b.legalCompanyCode),
    )

  const totals = buildAmounts(items)
  return { plants, matrix, totals }
}

async function computeReport(viewer: CurrentUser, input: PlantReportInput) {
  if (input.source === 'ACTIVE') {
    assertAccess(viewer.access, 'EMPLOYEES', 'READ')
    assertAccess(viewer.access, 'SALARY', 'READ')
    const empScope = scopeOf(viewer, 'EMPLOYEES', 'READ')
    const salScope = scopeOf(viewer, 'SALARY', 'READ')
    const rows = await plantReportRepository.listActiveSalaryPeople(empScope, salScope, {
      companyId: input.companyId,
      salesGroup: input.salesGroup,
      asOf: new Date(),
    })

    const items: PersonItem[] = rows.map((r) => {
      const workingPlant = r.oumisPost?.plant ?? r.costCenter?.plant ?? r.plant
      const groupPlant = input.basis === 'MIS' ? workingPlant : r.plant
      const sal = r.salaries[0]
      const monthlyGross = sal
        ? sum(sal.lines.filter((l) => l.salaryComponent.kind === 'EARNING').map((l) => l.monthlyAmount.toNumber()))
        : null
      return {
        workingPlant,
        groupPlant,
        legalCompany: r.company,
        primary: !!sal,
        secondary: !sal,
        paidDays: 0,
        earnedGross: null,
        deductions: null,
        netPay: null,
        employerContributions: null,
        totalCost: null,
        monthlyGross,
        annualCtc: sal?.annualCtc ?? null,
        currency: sal?.currency ?? null,
      }
    })

    const companiesMap = new Map<number, { id: number; code: string; name: string }>()
    for (const r of rows) companiesMap.set(r.company.id, r.company)

    return {
      source: 'ACTIVE' as const,
      basis: input.basis,
      selectedMonth: null as Date | null,
      hasDraftRuns: false,
      uncomputedRunsCount: 0,
      excludedSalaryCompanies: [] as string[],
      availableMonths: [] as { payMonth: Date; label: string }[],
      companies: [...companiesMap.values()].sort((a, b) => a.code.localeCompare(b.code)),
      runs: [] as { id: number; companyCode: string; status: string; payMonth: Date }[],
      ...aggregateItems(items),
    }
  }

  // PAYROLL source: whole-company PAYROLL: READ + SALARY: READ
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const payrollScope = wholeCompanyScopeOf(viewer, 'PAYROLL', 'READ')

  let targetRuns: {
    id: number
    kind: string
    status: string
    payMonth: Date
    attendanceFrom: Date
    attendanceTo: Date
    computedAt: Date | null
    finalisedAt: Date | null
    company: { id: number; code: string; name: string }
  }[] = []
  let selectedMonth: Date | null = null
  let uncomputedRunsCount = 0
  const excludedSalaryCompanies = new Set<string>()
  let availableMonths: { payMonth: Date; label: string }[] = []

  if (input.runId !== undefined) {
    const run = await peopleService.runFor(viewer, input.runId)
    if (!peopleService.seesSalaries(viewer, run.company.id)) {
      throw new ORPCError('FORBIDDEN', { message: 'Plant salary report requires Salary View covering the whole company as well as Payroll' })
    }
    if (!run.computedAt) throw new ORPCError('BAD_REQUEST', { message: 'Work out pay first before opening the plant salary report' })
    targetRuns = [run]
    selectedMonth = run.payMonth
    availableMonths = [{ payMonth: run.payMonth, label: MONTH.format(run.payMonth) }]
  } else {
    const allRuns = await plantReportRepository.listRegularRunsInScope(payrollScope, { companyId: input.companyId })
    const salaryVisible = allRuns.filter((r) => {
      if (peopleService.seesSalaries(viewer, r.company.id)) return true
      excludedSalaryCompanies.add(r.company.code)
      return false
    })
    if (allRuns.length > 0 && salaryVisible.length === 0) {
      throw new ORPCError('FORBIDDEN', { message: 'Plant salary report requires Salary View covering the whole company as well as Payroll' })
    }
    const computedMonthsMap = new Map<number, Date>()
    for (const r of salaryVisible) {
      if (r.computedAt) computedMonthsMap.set(r.payMonth.getTime(), r.payMonth)
    }
    const sortedMonths = [...computedMonthsMap.values()].sort((a, b) => b.getTime() - a.getTime())
    availableMonths = sortedMonths.map((m) => ({ payMonth: m, label: MONTH.format(m) }))
    selectedMonth = input.payMonth ?? sortedMonths[0] ?? null
    if (selectedMonth) {
      const monthMs = selectedMonth.getTime()
      const ofMonth = salaryVisible.filter((r) => r.payMonth.getTime() === monthMs)
      uncomputedRunsCount = ofMonth.filter((r) => !r.computedAt).length
      targetRuns = ofMonth.filter((r) => !!r.computedAt)
    }
  }

  for (const r of targetRuns) {
    await peopleService.assertClassifiedRun(r.id)
  }

  const runById = new Map(targetRuns.map((r) => [r.id, r]))
  const people = await plantReportRepository.listRunPeopleForReport(
    targetRuns.map((r) => r.id),
    payrollScope,
    input.salesGroup,
  )

  const linesByRun = await Promise.all(targetRuns.map(async (r) => [r.id, peopleService.classifiedLines(await payslipsRepository.listLines(r.id, undefined)), await peopleService.dayTotalsOf(r.id)] as const))
  const linesMap = new Map(linesByRun.map(([runId, lines]) => [runId, lines]))
  const daysMap = new Map(linesByRun.map(([runId, , days]) => [runId, days]))

  const totalsByPerson = new Map<string, { hasEarning: boolean; earned: number; deducted: number; employer: number }>()
  for (const [runId, lines] of linesMap) {
    const byPersonKind = new Map<string, number[]>()
    for (const l of lines) {
      const key = `${runId}:${l.personId}:${l.component.kind}`
      const arr = byPersonKind.get(key) ?? []
      arr.push(l.amount)
      byPersonKind.set(key, arr)
    }
    for (const [key, vals] of byPersonKind) {
      const [rId, pId, kind] = key.split(':')
      const pKey = `${rId}:${pId}`
      const entry = totalsByPerson.get(pKey) ?? { hasEarning: false, earned: 0, deducted: 0, employer: 0 }
      const total = sum(vals)
      if (kind === 'EARNING') {
        entry.hasEarning = true
        entry.earned = total
      } else if (kind === 'DEDUCTION') entry.deducted = total
      else if (kind === 'EMPLOYER_CONTRIBUTION') entry.employer = total
      totalsByPerson.set(pKey, entry)
    }
  }

  // (someone held out of the monthly run and paid in a run of held salaries counts once - in that run)
  const paidApart = new Set(people.filter((p) => runById.get(p.payrollRunId)!.kind === 'HELD').map((p) => p.employeeId))
  const items: PersonItem[] = []
  for (const p of people) {
    const last = p.segments[0]
    const placement = last ?? p.employee
    const run = runById.get(p.payrollRunId)!
    if (run.kind === 'REGULAR' && p.heldFor.includes('MANUAL_HOLD') && paidApart.has(p.employeeId)) continue
    const workingPlant = placement.oumisPost?.plant ?? placement.costCenter?.plant ?? placement.plant
    const groupPlant = input.basis === 'MIS' ? workingPlant : placement.plant
    const dayTotals = daysMap.get(p.payrollRunId)?.get(p.id)
    const pTotals = totalsByPerson.get(`${p.payrollRunId}:${p.id}`)
    const held = p.heldFor.length > 0
    const hasEarning = !!pTotals?.hasEarning
    const workedOut = !held && hasEarning
    const earnedGross = hasEarning ? pTotals!.earned : null
    const deductions = workedOut ? pTotals!.deducted : null
    const netPay = workedOut && earnedGross !== null && deductions !== null ? sum([earnedGross, -deductions]) : null
    const employerContributions = workedOut ? pTotals!.employer : null
    const totalCost = workedOut && earnedGross !== null && employerContributions !== null ? sum([earnedGross, employerContributions]) : null

    items.push({
      workingPlant,
      groupPlant,
      legalCompany: run.company,
      primary: workedOut,
      secondary: held,
      paidDays: dayTotals?.paidDays ?? 0,
      earnedGross,
      deductions,
      netPay,
      employerContributions,
      totalCost,
      monthlyGross: null,
      annualCtc: null,
      currency: last?.currency ?? 'INR',
    })
  }

  return {
    source: 'PAYROLL' as const,
    basis: input.basis,
    selectedMonth,
    hasDraftRuns: targetRuns.some((r) => r.status !== 'FINALISED'),
    uncomputedRunsCount,
    excludedSalaryCompanies: [...excludedSalaryCompanies].sort(),
    availableMonths,
    companies: [...new Map(targetRuns.map((r) => [r.company.id, r.company])).values()].sort((a, b) => a.code.localeCompare(b.code)),
    runs: targetRuns.map((r) => ({ id: r.id, companyCode: r.company.code, status: r.status, payMonth: r.payMonth })),
    ...aggregateItems(items),
  }
}

export async function getPlantReport(viewer: CurrentUser, input: PlantReportInput) {
  return computeReport(viewer, input)
}

export async function exportPlantReport(viewer: CurrentUser, input: PlantReportInput) {
  const report = await computeReport(viewer, input)
  const isPayroll = report.source === 'PAYROLL'
  const basisLabel = report.basis === 'MIS' ? 'Working plant (MIS / OUMIS)' : 'Billing plant (Legal)'
  const salesLabel = input.salesGroup ? employeesService.salesClassificationLabel(input.salesGroup) : 'All employees'
  const monthText = report.selectedMonth ? MONTH.format(report.selectedMonth) : 'Current active workforce'
  const draftPrefix = report.hasDraftRuns ? 'DRAFT - ' : ''

  const formatMix = (mix: BillingEntry[]) => mix.map((m) => `${m.companyCode}: ${m.headcount}`).join(' · ')

  const plantColumns: ReportField<PlantReportRow>[] = isPayroll
    ? [
        { header: 'Company', text: true, width: 10, value: (r) => r.companyCode },
        { header: 'Plant code', text: true, width: 12, value: (r) => r.plantCode },
        { header: 'Plant name', width: 28, value: (r) => r.plantName },
        { header: 'Headcount', width: 11, value: (r) => r.headcount },
        { header: 'Worked out', width: 11, value: (r) => r.primaryCount },
        { header: 'Held', width: 9, value: (r) => r.secondaryCount },
        { header: 'Paid days', width: 11, value: (r) => r.paidDays },
        { header: 'Earned gross', width: 15, value: (r) => r.earnedGross },
        { header: 'Deductions', width: 14, value: (r) => r.deductions },
        { header: 'Net pay', width: 15, value: (r) => r.netPay },
        { header: 'Employer cost', width: 15, value: (r) => r.employerContributions },
        { header: 'Total payroll cost', width: 17, value: (r) => r.totalCost },
        { header: 'Billing company mix', width: 24, value: (r) => formatMix(r.billingMix) },
      ]
    : [
        { header: 'Company', text: true, width: 10, value: (r) => r.companyCode },
        { header: 'Plant code', text: true, width: 12, value: (r) => r.plantCode },
        { header: 'Plant name', width: 28, value: (r) => r.plantName },
        { header: 'Working headcount', width: 16, value: (r) => r.headcount },
        { header: 'With salary', width: 12, value: (r) => r.primaryCount },
        { header: 'Without salary', width: 14, value: (r) => r.secondaryCount },
        { header: 'Total monthly gross', width: 18, value: (r) => r.monthlyGross },
        { header: 'Total annual CTC', width: 18, value: (r) => r.annualCtc },
        { header: 'Billing company mix', width: 24, value: (r) => formatMix(r.billingMix) },
      ]

  const totalPlantRow: PlantReportRow = {
    plantId: 0,
    plantCode: '',
    plantName: 'Total',
    companyId: 0,
    companyCode: 'ALL',
    companyName: 'Total',
    ...report.totals,
    billingMix: [],
  }

  const matrixColumns: ReportField<PlantMatrixRow>[] = isPayroll
    ? [
        { header: 'Working company', text: true, width: 15, value: (r) => r.workingCompanyCode },
        { header: 'Working plant code', text: true, width: 16, value: (r) => r.workingPlantCode },
        { header: 'Working plant', width: 28, value: (r) => r.workingPlantName },
        { header: 'Billing company', text: true, width: 14, value: (r) => r.legalCompanyCode },
        { header: 'Cross-company', width: 14, value: (r) => (r.isCrossCompany ? 'Yes' : 'No') },
        { header: 'Headcount', width: 11, value: (r) => r.headcount },
        { header: 'Paid days', width: 11, value: (r) => r.paidDays },
        { header: 'Earned gross', width: 15, value: (r) => r.earnedGross },
        { header: 'Deductions', width: 14, value: (r) => r.deductions },
        { header: 'Net pay', width: 15, value: (r) => r.netPay },
        { header: 'Employer cost', width: 15, value: (r) => r.employerContributions },
        { header: 'Total payroll cost', width: 17, value: (r) => r.totalCost },
      ]
    : [
        { header: 'Working company', text: true, width: 15, value: (r) => r.workingCompanyCode },
        { header: 'Working plant code', text: true, width: 16, value: (r) => r.workingPlantCode },
        { header: 'Working plant', width: 28, value: (r) => r.workingPlantName },
        { header: 'Billing company', text: true, width: 14, value: (r) => r.legalCompanyCode },
        { header: 'Cross-company', width: 14, value: (r) => (r.isCrossCompany ? 'Yes' : 'No') },
        { header: 'Headcount', width: 11, value: (r) => r.headcount },
        { header: 'With salary', width: 12, value: (r) => r.primaryCount },
        { header: 'Total monthly gross', width: 18, value: (r) => r.monthlyGross },
        { header: 'Total annual CTC', width: 18, value: (r) => r.annualCtc },
      ]

  const totalMatrixRow: PlantMatrixRow = {
    workingPlantId: 0,
    workingPlantCode: '',
    workingPlantName: 'Total',
    workingCompanyId: 0,
    workingCompanyCode: 'ALL',
    legalCompanyId: 0,
    legalCompanyCode: 'ALL',
    legalCompanyName: 'Total',
    isCrossCompany: false,
    ...report.totals,
  }

  const plantRows = report.plants.length ? [...report.plants, totalPlantRow] : []
  const matrixRows = report.matrix.length ? [...report.matrix, totalMatrixRow] : []
  const sheetLabel = report.basis === 'MIS' ? 'By Working Plant (MIS)' : 'By Billing Plant (Legal)'
  const slugDate = report.selectedMonth ? report.selectedMonth.toISOString().slice(0, 7) : today().toISOString().slice(0, 10)
  const slug = `plant-headcount-salary-${report.source.toLowerCase()}-${report.basis.toLowerCase()}-${slugDate}${report.hasDraftRuns ? '-DRAFT' : ''}`

  return reportFile(
    [reportSheet(sheetLabel, plantRows, plantColumns), reportSheet('Plant x Billing Matrix', matrixRows, matrixColumns)],
    {
      title: `${draftPrefix}Plant headcount & total salary · ${monthText}`,
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: isPayroll
        ? 'Regular computed payroll runs where the caller holds both whole-company Payroll View and whole-company Salary View. Cross-company OUMIS workers are counted in their working plant and identified by legal billing company on the matrix sheet.'
        : 'Working (active & on-notice) employees whose legal placement falls inside both Employees View and Salary View.',
      filters: [
        { label: 'Data source', value: isPayroll ? 'Monthly payroll runs' : 'Active workforce salaries' },
        { label: 'Plant basis', value: basisLabel },
        { label: 'Period / As of', value: isPayroll ? monthText : STAMP.format(new Date()) },
        { label: 'Sales classification', value: salesLabel },
        ...(report.excludedSalaryCompanies.length
          ? [{ label: 'Companies excluded (no Salary View)', value: report.excludedSalaryCompanies.join(', ') }]
          : []),
      ],
    },
    slug,
  )
}
