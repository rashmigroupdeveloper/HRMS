import { wholeCompanyScopeOf } from '#core/auth/scope'
import { reportFile, reportSheet, type ReportField } from '#core/excel/report'
import type { PayHold, SalesClassification } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { fromPaise, toPaise } from '#shared/utils/money'
import { ORPCError } from '@orpc/server'
import * as calculationRepository from '../calculation/calculation.repository.js'
import * as peopleService from '../people/people.service.js'
import * as varianceRepository from './variance.repository.js'
import type { VarianceInput, VarianceKind } from './variance.schema.js'

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const STAMP = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const DAY = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })

export type VarianceChangeKind = Exclude<VarianceKind, 'ALL' | 'CHANGED'> | 'UNCHANGED'

const CHANGE_LABEL: Record<VarianceChangeKind, string> = {
  ADDED: 'New in run',
  REMOVED: 'Not in this run',
  INCREASED: 'Net increased',
  DECREASED: 'Net decreased',
  HELD: 'Not worked out',
  UNCHANGED: 'No change',
}

const CHANGE_DAY_LABEL: Record<VarianceChangeKind, string> = {
  ADDED: 'New in run',
  REMOVED: 'Not in this run',
  INCREASED: 'Paid days up',
  DECREASED: 'Paid days down',
  HELD: 'Not worked out',
  UNCHANGED: 'No change',
}

const KIND_FILTER_LABEL: Record<VarianceKind, string> = {
  ALL: 'Everyone',
  CHANGED: 'All changes',
  INCREASED: 'Increased',
  DECREASED: 'Decreased',
  ADDED: 'New in run',
  REMOVED: 'Not in this run',
  HELD: 'Not worked out',
}

const HOLD_SHORT: Record<PayHold, string> = {
  NOT_IN_PERIOD: 'not in period',
  NO_SALARY: 'no salary',
  OTHER_CURRENCY: 'non-INR salary',
  DAYS_MISSING: 'days missing',
  NO_WORK_LOCATION: 'no location',
  NO_RATE: 'missing rate',
  NO_COMPONENT: 'missing component',
  OVER_HALF: 'deductions > 50%',
  TAX_TO_TYPE: 'TDS pending',
  MANUAL_HOLD: 'salary held back by HR',
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const sumMoney = (amounts: (number | null)[]) => fromPaise(amounts.reduce<number>((acc, v) => acc + toPaise(v ?? 0), 0))
const deltaMoney = (curr: number | null, prev: number | null) =>
  curr === null && prev === null ? null : fromPaise(toPaise(curr ?? 0) - toPaise(prev ?? 0))
const pctDelta = (curr: number | null, prev: number | null) =>
  curr !== null && prev !== null && prev > 0 ? Math.round(((toPaise(curr) - toPaise(prev)) / toPaise(prev)) * 1000) / 10 : null
const roundHalf = (n: number) => Math.round(n * 2) / 2
const deltaNum = (curr: number | null, prev: number | null) =>
  curr === null && prev === null ? null : roundHalf((curr ?? 0) - (prev ?? 0))

type MemberRow = Awaited<ReturnType<typeof varianceRepository.findRunMembers>>[number]

function paySnapshot(
  member: MemberRow | undefined,
  totals: { lines: number; earned: number; deducted: number } | undefined,
  days: { paidDays: number; unpaidDays: number } | undefined,
  showSalary: boolean,
) {
  if (!member) return null
  const held = member.heldFor.length > 0
  const workedOut = !held && (totals?.lines ?? 0) > 0
  const hasEarnings = (totals?.lines ?? 0) > 0
  return {
    paidDays: days?.paidDays ?? 0,
    unpaidDays: days?.unpaidDays ?? 0,
    gross: showSalary && hasEarnings ? totals!.earned : null,
    deductions: showSalary && workedOut ? totals!.deducted : null,
    net: showSalary && workedOut ? fromPaise(toPaise(totals!.earned) - toPaise(totals!.deducted)) : null,
    held,
    workedOut,
    inputs: member._count.inputs,
    heldFor: member.heldFor,
  }
}

function classify(args: {
  curr: ReturnType<typeof paySnapshot>
  prev: ReturnType<typeof paySnapshot>
  showSalary: boolean
  netDelta: number | null
  paidDaysDelta: number | null
  unpaidDaysDelta: number | null
  arrearsLines: number
}): { changeKind: VarianceChangeKind; reason: string } {
  const { curr, prev, showSalary, netDelta, paidDaysDelta, unpaidDaysDelta, arrearsLines } = args
  if (curr && !prev) return { changeKind: 'ADDED', reason: 'Joined or added since baseline run' }
  if (!curr && prev) return { changeKind: 'REMOVED', reason: 'Left, transferred or on settlement' }
  if (!curr || !prev) return { changeKind: 'UNCHANGED', reason: 'Unchanged' }
  if (curr.held) {
    return {
      changeKind: 'HELD',
      reason: capital(curr.heldFor.map((h) => HOLD_SHORT[h]).join(', ')),
    }
  }
  if (!curr.workedOut) return { changeKind: 'HELD', reason: 'Inputs changed — work out pay again' }

  const cues: string[] = []
  if (paidDaysDelta !== null && paidDaysDelta !== 0) cues.push(`Paid days ${paidDaysDelta > 0 ? `+${paidDaysDelta}` : paidDaysDelta}`)
  if (unpaidDaysDelta !== null && unpaidDaysDelta !== 0) cues.push(`Unpaid days ${unpaidDaysDelta > 0 ? `+${unpaidDaysDelta}` : unpaidDaysDelta}`)
  if (arrearsLines > 0) cues.push('Arrears included')
  if (curr.inputs > 0) cues.push(`${curr.inputs} monthly ${curr.inputs === 1 ? 'input' : 'inputs'}`)

  if (showSalary) {
    if (netDelta !== null && netDelta > 0) return { changeKind: 'INCREASED', reason: cues.join(' · ') || 'Higher earnings or lower deductions' }
    if (netDelta !== null && netDelta < 0) return { changeKind: 'DECREASED', reason: cues.join(' · ') || 'Lower earnings or higher deductions' }
    return { changeKind: 'UNCHANGED', reason: 'Same net pay as baseline' }
  }

  if (paidDaysDelta !== null && paidDaysDelta > 0) return { changeKind: 'INCREASED', reason: cues.join(' · ') }
  if (paidDaysDelta !== null && paidDaysDelta < 0) return { changeKind: 'DECREASED', reason: cues.join(' · ') }
  if (unpaidDaysDelta !== null && unpaidDaysDelta !== 0) return { changeKind: 'DECREASED', reason: cues.join(' · ') }
  return { changeKind: 'UNCHANGED', reason: 'Same paid days as baseline' }
}

async function computeVariance(viewer: CurrentUser, input: VarianceInput) {
  const run = await peopleService.runFor(viewer, input.runId)
  if (run.kind !== 'REGULAR') {
    throw new ORPCError('BAD_REQUEST', { message: 'Month-over-month variance applies to regular monthly pay runs' })
  }
  if (!run.computedAt) {
    throw new ORPCError('BAD_REQUEST', { message: 'Work out the pay first - the variance report compares worked-out pay' })
  }
  await peopleService.assertClassifiedRun(run.id)

  const scope = wholeCompanyScopeOf(viewer, 'PAYROLL')
  const showSalary = peopleService.seesSalaries(viewer, run.company.id)
  const baselines = await varianceRepository.listBaselineRuns(run.company.id, run.payMonth, run.id, scope)

  const baselineRun = input.compareRunId !== undefined
    ? baselines.find((b) => b.id === input.compareRunId)
    : baselines[0]
  if (input.compareRunId !== undefined && !baselineRun) {
    throw new ORPCError('NOT_FOUND', { message: 'No finalised baseline run found to compare against' })
  }

  if (!baselineRun) {
    return {
      run: { id: run.id, company: run.company, payMonth: run.payMonth, status: run.status, computedAt: run.computedAt, finalisedAt: run.finalisedAt },
      salaryHidden: !showSalary,
      hasBaseline: false,
      previousRun: null,
      baselineOptions: [],
      summary: {
        currentPeople: 0,
        previousPeople: 0,
        added: 0,
        removed: 0,
        increased: 0,
        decreased: 0,
        unchanged: 0,
        held: 0,
        currentPaidDays: 0,
        previousPaidDays: 0,
        paidDaysDelta: 0,
        currentUnpaidDays: 0,
        previousUnpaidDays: 0,
        unpaidDaysDelta: 0,
        currentGross: null as number | null,
        previousGross: null as number | null,
        grossDelta: null as number | null,
        currentDeductions: null as number | null,
        previousDeductions: null as number | null,
        deductionsDelta: null as number | null,
        currentNet: null as number | null,
        previousNet: null as number | null,
        netDelta: null as number | null,
        netDeltaPercent: null as number | null,
      },
      items: [],
      total: 0,
    }
  }

  await peopleService.assertClassifiedRun(baselineRun.id)

  const [currMembers, currTotals, currDays, currArrears, prevMembers, prevTotals, prevDays] = await Promise.all([
    varianceRepository.findRunMembers(run.id, scope),
    calculationRepository.totalsByPerson(run.id),
    peopleService.dayTotalsOf(run.id),
    varianceRepository.countArrearsByPerson(run.id, scope),
    varianceRepository.findRunMembers(baselineRun.id, scope),
    calculationRepository.totalsByPerson(baselineRun.id),
    peopleService.dayTotalsOf(baselineRun.id),
  ])

  const filterSales = <T extends { salesClassification: SalesClassification | null }>(list: T[]) =>
    list.filter((m) => !input.salesGroup || (m.salesClassification ?? 'NONE') === input.salesGroup)

  const currByEmp = new Map(filterSales(currMembers).map((m) => [m.employeeId, m]))
  const prevByEmp = new Map(filterSales(prevMembers).map((m) => [m.employeeId, m]))
  const employeeIds = [...new Set([...currByEmp.keys(), ...prevByEmp.keys()])]
  const personOf = await employeesService.lookupPeople(employeeIds)

  const allRows = employeeIds.map((employeeId) => {
    const currMember = currByEmp.get(employeeId)
    const prevMember = prevByEmp.get(employeeId)
    const curr = paySnapshot(
      currMember,
      currMember ? currTotals.get(currMember.id) : undefined,
      currMember ? currDays.get(currMember.id) : undefined,
      showSalary,
    )
    const prev = paySnapshot(
      prevMember,
      prevMember ? prevTotals.get(prevMember.id) : undefined,
      prevMember ? prevDays.get(prevMember.id) : undefined,
      showSalary,
    )
    const grossDelta = showSalary ? deltaMoney(curr?.gross ?? null, prev?.gross ?? null) : null
    const deductionsDelta = showSalary ? deltaMoney(curr?.deductions ?? null, prev?.deductions ?? null) : null
    const netDelta = showSalary ? deltaMoney(curr?.net ?? null, prev?.net ?? null) : null
    const paidDaysDelta = deltaNum(curr?.paidDays ?? null, prev?.paidDays ?? null)
    const unpaidDaysDelta = deltaNum(curr?.unpaidDays ?? null, prev?.unpaidDays ?? null)
    const arrearsLines = currMember ? (currArrears.get(currMember.id) ?? 0) : 0
    const { changeKind, reason } = classify({ curr, prev, showSalary, netDelta, paidDaysDelta, unpaidDaysDelta, arrearsLines })
    const ref = currMember ?? prevMember!
    const lastSeg = ref.segments[0]
    const person = personOf(employeeId)
    const salesKey = (currMember?.salesClassification ?? prevMember?.salesClassification ?? 'NONE') as SalesClassification | 'NONE'
    return {
      employeeCode: person?.employeeCode ?? ref.employeeCode,
      name: person?.name ?? '',
      salesClassification: employeesService.salesClassificationLabel(salesKey),
      department: lastSeg?.department.name ?? null,
      plant: lastSeg?.plant.name ?? null,
      changeKind,
      changeLabel: showSalary ? CHANGE_LABEL[changeKind] : CHANGE_DAY_LABEL[changeKind],
      reason,
      paidDays: curr?.paidDays ?? null,
      prevPaidDays: prev?.paidDays ?? null,
      paidDaysDelta,
      unpaidDays: curr?.unpaidDays ?? null,
      prevUnpaidDays: prev?.unpaidDays ?? null,
      unpaidDaysDelta,
      gross: curr?.gross ?? null,
      prevGross: prev?.gross ?? null,
      grossDelta,
      deductions: curr?.deductions ?? null,
      prevDeductions: prev?.deductions ?? null,
      deductionsDelta,
      net: curr?.net ?? null,
      prevNet: prev?.net ?? null,
      netDelta,
      netDeltaPercent: showSalary ? pctDelta(curr?.net ?? null, prev?.net ?? null) : null,
      arrearsLines,
      inputsCount: curr?.inputs ?? 0,
    }
  })

  const currentPaidDays = roundHalf(allRows.reduce((acc, r) => acc + (r.paidDays ?? 0), 0))
  const previousPaidDays = roundHalf(allRows.reduce((acc, r) => acc + (r.prevPaidDays ?? 0), 0))
  const currentUnpaidDays = roundHalf(allRows.reduce((acc, r) => acc + (r.unpaidDays ?? 0), 0))
  const previousUnpaidDays = roundHalf(allRows.reduce((acc, r) => acc + (r.prevUnpaidDays ?? 0), 0))
  const currentGross = showSalary ? sumMoney(allRows.map((r) => r.gross)) : null
  const previousGross = showSalary ? sumMoney(allRows.map((r) => r.prevGross)) : null
  const currentDeductions = showSalary ? sumMoney(allRows.map((r) => r.deductions)) : null
  const previousDeductions = showSalary ? sumMoney(allRows.map((r) => r.prevDeductions)) : null
  const currentNet = showSalary ? sumMoney(allRows.map((r) => r.net)) : null
  const previousNet = showSalary ? sumMoney(allRows.map((r) => r.prevNet)) : null

  const summary = {
    currentPeople: currByEmp.size,
    previousPeople: prevByEmp.size,
    added: allRows.filter((r) => r.changeKind === 'ADDED').length,
    removed: allRows.filter((r) => r.changeKind === 'REMOVED').length,
    increased: allRows.filter((r) => r.changeKind === 'INCREASED').length,
    decreased: allRows.filter((r) => r.changeKind === 'DECREASED').length,
    unchanged: allRows.filter((r) => r.changeKind === 'UNCHANGED').length,
    held: allRows.filter((r) => r.changeKind === 'HELD').length,
    currentPaidDays,
    previousPaidDays,
    paidDaysDelta: roundHalf(currentPaidDays - previousPaidDays),
    currentUnpaidDays,
    previousUnpaidDays,
    unpaidDaysDelta: roundHalf(currentUnpaidDays - previousUnpaidDays),
    currentGross,
    previousGross,
    grossDelta: showSalary ? deltaMoney(currentGross, previousGross) : null,
    currentDeductions,
    previousDeductions,
    deductionsDelta: showSalary ? deltaMoney(currentDeductions, previousDeductions) : null,
    currentNet,
    previousNet,
    netDelta: showSalary ? deltaMoney(currentNet, previousNet) : null,
    netDeltaPercent: showSalary ? pctDelta(currentNet, previousNet) : null,
  }

  const term = input.search?.trim().toLowerCase()
  const items = allRows
    .filter((r) => {
      if (input.kind === 'CHANGED' && r.changeKind === 'UNCHANGED') return false
      if (input.kind !== 'ALL' && input.kind !== 'CHANGED' && r.changeKind !== input.kind) return false
      if (term && !r.employeeCode.toLowerCase().includes(term) && !r.name.toLowerCase().includes(term)) return false
      return true
    })
    .sort((a, b) => {
      if (showSalary) {
        const moneyDiff = Math.abs(b.netDelta ?? 0) - Math.abs(a.netDelta ?? 0)
        if (moneyDiff !== 0) return moneyDiff
      }
      const dayDiff = Math.abs(b.paidDaysDelta ?? 0) - Math.abs(a.paidDaysDelta ?? 0)
      if (dayDiff !== 0) return dayDiff
      return a.employeeCode.localeCompare(b.employeeCode)
    })

  return {
    run: { id: run.id, company: run.company, payMonth: run.payMonth, status: run.status, computedAt: run.computedAt, finalisedAt: run.finalisedAt },
    salaryHidden: !showSalary,
    hasBaseline: true,
    previousRun: baselineRun,
    baselineOptions: baselines.map((b) => ({ id: b.id, payMonth: b.payMonth })),
    summary,
    items,
    total: items.length,
  }
}

export async function getVariance(viewer: CurrentUser, input: VarianceInput) {
  return computeVariance(viewer, input)
}

export async function exportVariance(viewer: CurrentUser, input: VarianceInput) {
  const report = await computeVariance(viewer, input)
  if (report.salaryHidden) {
    throw new ORPCError('FORBIDDEN', { message: 'The payroll variance export shows salaries - it needs Salary View covering the whole company as well as Payroll' })
  }
  if (!report.hasBaseline || !report.previousRun) {
    throw new ORPCError('BAD_REQUEST', { message: 'No finalised earlier regular run is available to compare against' })
  }

  const final = report.run.status === 'FINALISED'
  const draftPrefix = final ? '' : 'DRAFT - not final · '
  const currMonth = MONTH.format(report.run.payMonth)
  const prevMonth = MONTH.format(report.previousRun.payMonth)
  const groupLabel = input.salesGroup ? employeesService.salesClassificationLabel(input.salesGroup) : 'All employees'

  type Row = (typeof report.items)[number]
  const fields: ReportField<Row>[] = [
    { header: 'Employee code', text: true, width: 15, value: (r) => r.employeeCode },
    { header: 'Name', width: 26, value: (r) => r.name },
    { header: 'Change', width: 16, value: (r) => r.changeLabel },
    { header: 'Sales classification', width: 20, value: (r) => r.salesClassification },
    { header: 'Plant', width: 18, value: (r) => r.plant },
    { header: 'Department', width: 18, value: (r) => r.department },
    { header: `Paid days (${prevMonth})`, width: 14, value: (r) => r.prevPaidDays },
    { header: `Paid days (${currMonth})`, width: 14, value: (r) => r.paidDays },
    { header: 'Paid days Δ', width: 12, value: (r) => r.paidDaysDelta },
    { header: `Unpaid days (${prevMonth})`, width: 14, value: (r) => r.prevUnpaidDays },
    { header: `Unpaid days (${currMonth})`, width: 14, value: (r) => r.unpaidDays },
    { header: 'Unpaid days Δ', width: 12, value: (r) => r.unpaidDaysDelta },
    { header: `Earned gross (${prevMonth})`, width: 16, value: (r) => r.prevGross },
    { header: `Earned gross (${currMonth})`, width: 16, value: (r) => r.gross },
    { header: 'Earned gross Δ', width: 14, value: (r) => r.grossDelta },
    { header: `Deductions (${prevMonth})`, width: 15, value: (r) => r.prevDeductions },
    { header: `Deductions (${currMonth})`, width: 15, value: (r) => r.deductions },
    { header: 'Deductions Δ', width: 14, value: (r) => r.deductionsDelta },
    { header: `Net pay (${prevMonth})`, width: 15, value: (r) => r.prevNet },
    { header: `Net pay (${currMonth})`, width: 15, value: (r) => r.net },
    { header: 'Net pay Δ', width: 14, value: (r) => r.netDelta },
    { header: 'Net pay Δ %', width: 12, value: (r) => r.netDeltaPercent },
    { header: 'Reason / notes', width: 34, value: (r) => r.reason },
  ]

  const s = report.summary
  const summaryRows = [
    { metric: 'People count', prev: s.previousPeople, curr: s.currentPeople, delta: s.currentPeople - s.previousPeople },
    { metric: 'Paid days total', prev: s.previousPaidDays, curr: s.currentPaidDays, delta: s.paidDaysDelta },
    { metric: 'Unpaid / LOP days total', prev: s.previousUnpaidDays, curr: s.currentUnpaidDays, delta: s.unpaidDaysDelta },
    { metric: 'Earned gross (INR)', prev: s.previousGross, curr: s.currentGross, delta: s.grossDelta },
    { metric: 'Total deductions (INR)', prev: s.previousDeductions, curr: s.currentDeductions, delta: s.deductionsDelta },
    { metric: 'Net pay (INR)', prev: s.previousNet, curr: s.currentNet, delta: s.netDelta },
  ]

  const namePrefix = final ? '' : 'DRAFT '
  return reportFile(
    [
      reportSheet(`${namePrefix}Variance`, report.items, fields),
      reportSheet(`${namePrefix}Summary`, summaryRows, [
        { header: 'Metric', width: 28, value: (r) => r.metric },
        { header: prevMonth, width: 16, value: (r) => r.prev },
        { header: currMonth, width: 16, value: (r) => r.curr },
        { header: 'Variance Δ', width: 16, value: (r) => r.delta },
      ]),
    ],
    {
      title: `${draftPrefix}Payroll variance · ${report.run.company.code} · ${currMonth} vs ${prevMonth}`,
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: `${groupLabel} of ${report.run.company.name} comparing ${currMonth} (${final ? 'Final' : 'Draft worked out'}) against finalised baseline ${prevMonth}. Amounts in INR; requires whole-company Payroll and Salary View.`,
      filters: [
        { label: 'Company', value: `${report.run.company.code} · ${report.run.company.name}` },
        { label: 'Current run', value: `${currMonth} (${final ? `Finalised ${report.run.finalisedAt ? STAMP.format(report.run.finalisedAt) : ''}` : `Draft · worked out ${STAMP.format(report.run.computedAt!)}`})` },
        { label: 'Baseline run', value: `${prevMonth} (Finalised · ${DAY.format(report.previousRun.attendanceFrom)} to ${DAY.format(report.previousRun.attendanceTo)})` },
        { label: 'Sales classification', value: groupLabel },
        { label: 'Change view', value: KIND_FILTER_LABEL[input.kind] },
        { label: 'Search', value: input.search || 'All matching employees' },
      ],
    },
    `payroll-variance-${report.run.company.code}-${report.run.payMonth.toISOString().slice(0, 7)}-vs-${report.previousRun.payMonth.toISOString().slice(0, 7)}${final ? '' : '-DRAFT'}`,
  )
}
