import { scopeOf } from '#core/auth/scope'
import type { SalaryReason } from '#core/db/prisma'
import { reportFile, reportSheet, type ReportField } from '#core/excel/report'
import { ORPCError } from '@orpc/server'
import type { CurrentUser } from '#core/rpc/procedures'
import { salaryComponentsService } from '#modules/organization'
import { formatDate, today } from '#shared/utils/dates'
import { fromPaise, monthlyOf, sumMoney, toPaise } from '#shared/utils/money'
import type { z } from 'zod'
import * as employeesRepository from '../employees.repository.js'
import { fullName, getEmployeeForSalary } from '../employees.service.js'
import * as salariesRepository from './salaries.repository.js'
import type { exportSalariesInput, getSalaryInput, listSalariesInput, SalaryFilters } from './salaries.schema.js'

// The Salaries page (the user, 2026-12-19): everyone's current salary in one list - the fixed CTC, performance pay and
// the monthly breakup - with Excel. Only with "Salary · Details" View, and only the employees its data access covers by their
// legal company / plant / department (scopeOf ... scopeWhere); "Employee · Salary" (the profile's Salary tab) is not
// needed and gives no list. Shows the salary in force today - or, for someone whose first salary starts later, that one,
// marked "from" a later day. Different currencies are never added together.

const DEFAULT_PAGE_SIZE = 50

const REASON: Record<SalaryReason, string> = {
  JOINING: 'Joining',
  INCREMENT: 'Increment',
  PROMOTION: 'Promotion',
  CONFIRMATION: 'Confirmation',
  PROBATION_START: 'Start of probation',
  CORRECTION: 'Correction',
  OTHER: 'Other',
}

type Person = Awaited<ReturnType<typeof salariesRepository.listPeople>>['rows'][number]
type SalaryRow = Awaited<ReturnType<typeof salariesRepository.listSalariesOf>>[number]
type Component = Awaited<ReturnType<typeof salaryComponentsService.listSalaryComponents>>[number]

// Whose salaries the viewer may list
const peopleOf = (viewer: CurrentUser, filters: SalaryFilters | undefined) => ({ scope: scopeOf(viewer, 'SALARIES', 'READ'), filters: filters ?? {} })

// The salary in force on `on` (the newest that started by then), else the first one still to start; null without any
function inForce<T extends { effectiveFrom: Date }>(salaries: T[], on: Date): T | null {
  const sorted = [...salaries].sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())
  return sorted.find((s) => s.effectiveFrom <= on) ?? sorted.at(-1) ?? null
}

// How far a salary's monthly breakup is from its annual CTC / 12, in paise (0 = it adds up, as every saved breakup must)
const breakupGap = (salary: { annualCtc: number; lines: { monthlyAmount: { toNumber(): number } | number }[] }) =>
  salary.lines.reduce((sum, line) => sum + toPaise(typeof line.monthlyAmount === 'number' ? line.monthlyAmount : line.monthlyAmount.toNumber()), 0) -
  toPaise(monthlyOf(salary.annualCtc))

// Each person with their salary, and the components that salary uses (for the columns), in the breakup's order
async function withSalaries(people: Person[]) {
  const on = today()
  const [salaries, components] = await Promise.all([
    salariesRepository.listSalariesOf(people.map((p) => p.id)),
    salaryComponentsService.listSalaryComponents(true),
  ])
  const byPerson = new Map<number, SalaryRow[]>()
  for (const salary of salaries) byPerson.set(salary.employeeId, [...(byPerson.get(salary.employeeId) ?? []), salary])
  const kindOf = new Map(components.map((c) => [c.id, c.kind]))
  const used = new Set<number>()
  const items = people.map((person) => {
    const salary = inForce(byPerson.get(person.id) ?? [], on)
    const lines = (salary?.lines ?? []).map((line) => ({ salaryComponentId: line.salaryComponentId, monthlyAmount: line.monthlyAmount.toNumber() }))
    for (const line of lines) used.add(line.salaryComponentId)
    return {
      employeeCode: person.employeeCode,
      name: fullName(person),
      status: person.status,
      // the legal placement (what the Salary · Details access is judged on)
      placement: { companyId: person.company.id, plantId: person.plant.id, departmentId: person.department?.id ?? null },
      company: { code: person.company.code, name: person.company.name },
      plant: { plantCode: person.plant.plantCode, name: person.plant.name },
      department: person.department?.name ?? null,
      designation: person.designation?.name ?? null,
      salary: salary && {
        effectiveFrom: salary.effectiveFrom,
        // the first salary starts after today (nothing in force yet)
        upcoming: salary.effectiveFrom > on,
        reason: salary.reason,
        // the structure the breakup was worked out by, when recorded (2026-12-19)
        structure: salary.salaryStructure,
        currency: salary.currency,
        annualCtc: salary.annualCtc,
        performancePayAnnual: salary.performancePayAnnual,
        monthlyGross: sumMoney(lines.filter((l) => kindOf.get(l.salaryComponentId) === 'EARNING').map((l) => l.monthlyAmount)),
        monthlyCtc: sumMoney(lines.map((l) => l.monthlyAmount)),
        // the monthly breakup less the annual CTC / 12 - not 0 when the breakup does not add up
        breakupDifference: fromPaise(breakupGap({ annualCtc: salary.annualCtc, lines })),
        lines,
      },
    }
  })
  const order = { EARNING: 0, EMPLOYER_CONTRIBUTION: 1, DEDUCTION: 2 } as const
  const columns = components
    .filter((c) => used.has(c.id))
    .sort((a, b) => order[a.kind] - order[b.kind] || a.displayOrder - b.displayOrder)
    .map((c: Component) => ({ id: c.id, name: c.name, kind: c.kind }))
  return { items, components: columns }
}

// The CTC range asked for, or null (BAD_REQUEST when "from" is above "to")
function ctcRangeOf(input: SalaryFilters | undefined) {
  const from = input?.ctcFrom, to = input?.ctcTo
  if (from === undefined && to === undefined) return null
  if (from !== undefined && to !== undefined && from > to) throw new ORPCError('BAD_REQUEST', { message: 'The CTC "from" is above the CTC "to"' })
  return { from: from ?? 0, to: to ?? Number.POSITIVE_INFINITY }
}

// With a CTC range, "breakup does not add up" or a structure: the matching people's ids (by code) whose salary shown - in force today,
// else the first still to start - passes. Worked out here: "the salary in force" is not one condition the database can be
// given.
async function idsBySalary(filter: ReturnType<typeof peopleOf>, range: { from: number; to: number } | null, mismatch: boolean, structure: number | 'NONE' | undefined) {
  const ids = await salariesRepository.listIds(filter)
  const rows = await salariesRepository.listSalariesOf(ids)
  const byPerson = new Map<number, typeof rows>()
  for (const row of rows) byPerson.set(row.employeeId, [...(byPerson.get(row.employeeId) ?? []), row])
  const on = today()
  return ids.filter((id) => {
    const shown = inForce(byPerson.get(id) ?? [], on)
    if (!shown) return false
    if (range && (shown.annualCtc < range.from || shown.annualCtc > range.to)) return false
    if (structure !== undefined && (shown.salaryStructure?.id ?? 'NONE') !== structure) return false
    return !mismatch || breakupGap(shown) !== 0
  })
}

export async function listSalaries(viewer: CurrentUser, input: z.infer<typeof listSalariesInput>) {
  const page = input?.page ?? 1
  const pageSize = input?.pageSize ?? DEFAULT_PAGE_SIZE
  const filter = peopleOf(viewer, input)
  const range = ctcRangeOf(input)
  const mismatch = input?.salary === 'MISMATCH'
  const structure = input?.structureId
  if (range || mismatch || structure !== undefined) {
    const ids = await idsBySalary(filter, range, mismatch, structure)
    const rows = await salariesRepository.listPeopleByIds(ids.slice((page - 1) * pageSize, page * pageSize))
    return { ...(await withSalaries(rows)), total: ids.length, withSalary: ids.length, page, pageSize }
  }
  const [{ rows, total }, withSalary] = await Promise.all([
    salariesRepository.listPeople(filter, { skip: (page - 1) * pageSize, take: pageSize }),
    salariesRepository.countWithSalary(filter),
  ])
  return { ...(await withSalaries(rows)), total, withSalary, page, pageSize }
}

// Every matching person, as on the screen, one column per component - one sheet, no totals (several currencies)
export async function exportSalaries(viewer: CurrentUser, input: z.infer<typeof exportSalariesInput>) {
  const { selection, ...filters } = input ?? {}
  const filter = peopleOf(viewer, filters)
  const range = ctcRangeOf(filters)
  const mismatch = filters.salary === 'MISMATCH'
  const structure = filters.structureId
  const ids = range || mismatch || structure !== undefined ? await idsBySalary(filter, range, mismatch, structure) : await salariesRepository.listIds(filter)
  const { items, components } = await withSalaries(await salariesRepository.listPeopleByIds(ids))
  type Item = (typeof items)[number]
  const amount = (item: Item, id: number) => item.salary?.lines.find((l) => l.salaryComponentId === id)?.monthlyAmount ?? null
  const fields: ReportField<Item>[] = [
    { header: 'Employee code', value: (r) => r.employeeCode, text: true },
    { header: 'Name', value: (r) => r.name, width: 28 },
    { header: 'Status', value: (r) => ({ ACTIVE: 'Active', ON_NOTICE: 'On notice', EXITED: 'Left' })[r.status] },
    { header: 'Company', value: (r) => r.company.code, text: true },
    { header: 'Plant', value: (r) => `${r.plant.plantCode} ${r.plant.name}`, width: 24 },
    { header: 'Department', value: (r) => r.department, width: 24 },
    { header: 'Designation', value: (r) => r.designation, width: 24 },
    { header: 'Salary from', value: (r) => r.salary?.effectiveFrom ?? null, date: true },
    { header: 'Reason', value: (r) => (r.salary ? REASON[r.salary.reason] : 'No salary saved') },
    { header: 'Salary structure', value: (r) => (r.salary ? (r.salary.structure?.name ?? 'None recorded') : null), width: 24 },
    { header: 'Currency', value: (r) => r.salary?.currency ?? null },
    { header: 'Annual fixed CTC', value: (r) => r.salary?.annualCtc ?? null },
    { header: 'Performance pay (annual)', value: (r) => r.salary?.performancePayAnnual ?? null },
    { header: 'Monthly gross', value: (r) => r.salary?.monthlyGross ?? null },
    { header: 'Monthly CTC', value: (r) => r.salary?.monthlyCtc ?? null },
    { header: 'Breakup less CTC / 12', value: (r) => r.salary?.breakupDifference || null, note: 'Empty when the monthly breakup adds up to the annual CTC / 12' },
    ...components.map((c): ReportField<Item> => ({ header: `${c.name} (monthly)`, value: (r) => amount(r, c.id) })),
  ]
  return reportFile(
    [reportSheet('Salaries', items, fields)],
    {
      title: 'Salaries',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: `Each employee's salary in force on ${formatDate(today())} (or the first one still to start), for the employees your Salary · Details access covers by their legal company, plant and department. Amounts are in each row's currency and are not added together.`,
      filters: selection ? [{ label: 'View', value: selection }] : [],
    },
    `salaries-${formatDate(today())}`,
  )
}

// One employee as the profile's Salary tab shows them (the page's "One employee" view - the user, 2026-12-19): who they
// are and the salary in force (null when none); the history and the planned stage pay come from employees.salaryHistory
// and employees.stagePay, which allow the same people. Whose: one's own (the default); anyone else with Salary · Details
// covering their legal placement, or with Employee · Directory & job + Employee · Salary as on the profile
// (getEmployeeForSalary - outside: not found / forbidden).
export async function getSalary(viewer: CurrentUser, input: z.infer<typeof getSalaryInput>) {
  const employee = await getEmployeeForSalary(viewer, input?.employeeCode ?? viewer.employeeCode)
  const [heading, salary] = await Promise.all([salariesRepository.findHeading(employee.id), employeesRepository.findCurrentSalary(employee.id)])
  const person = heading!
  return {
    employeeCode: person.employeeCode,
    name: fullName(person),
    status: person.status,
    self: person.employeeCode === viewer.employeeCode,
    company: { code: person.company.code, name: person.company.name },
    plant: { plantCode: person.plant.plantCode, name: person.plant.name },
    department: person.department?.name ?? null,
    designation: person.designation?.name ?? null,
    dateOfJoining: person.dateOfJoining,
    kind: { joiningType: person.joiningType, employmentType: person.employmentType, workforceCategory: person.workforceCategory },
    salary,
  }
}
