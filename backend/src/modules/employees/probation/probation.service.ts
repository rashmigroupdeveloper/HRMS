import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { scopeOf } from '#core/auth/scope'
import { reportFile, reportSheet } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { today } from '#shared/utils/dates'
import { addDays, DAY_MS } from '#shared/utils/time'
import type { z } from 'zod'
import { SALES_CLASSIFICATION_LABEL } from '../employees.schema.js'
import * as probationRepository from './probation.repository.js'
import type { probationFilter, probationInput } from './probation.schema.js'

const MAX_ROWS = 20_000
export const PROBATION_COVERAGE =
  'Working employees (ACTIVE or ON_NOTICE) inside Employee Directory View scope. Probation status uses recorded probationEndDate and confirmationDate against the current India calendar date; it does not auto-confirm anyone or replace a formal probation evaluation.'

export type ProbationBucket = 'OVERDUE' | 'DUE_SOON' | 'IN_PROBATION' | 'CONFIRMED' | 'UNSET'

const BUCKET_LABEL: Record<ProbationBucket, string> = {
  OVERDUE: 'Overdue',
  DUE_SOON: 'Due soon',
  IN_PROBATION: 'In probation',
  CONFIRMED: 'Confirmed',
  UNSET: 'No dates set',
}

const STATE_FILTER_LABEL = {
  ATTENTION: 'Overdue & due soon',
  OVERDUE: 'Overdue',
  DUE_SOON: 'Due soon',
  IN_PROBATION: 'In probation (later)',
  CONFIRMED: 'Confirmed',
  UNSET: 'No dates set',
  ALL: 'All working employees',
} as const

const EMPLOYMENT_LABEL = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  TRAINEE: 'Trainee / Intern',
  CONSULTANT: 'Consultant',
  APPRENTICE: 'Apprentice',
} as const

const JOINING_LABEL = {
  REGULAR: 'Regular',
  CONSULTANT_INTERN: 'Consultant / Intern',
  OVERSEAS: 'Overseas',
} as const

type Filter = z.infer<typeof probationFilter>
const key = (d: Date) => d.toISOString().slice(0, 10)
const fullName = (p: { firstName: string; middleName: string | null; lastName: string | null }) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ')

function classify(row: { probationEndDate: Date | null; confirmationDate: Date | null }, asOf: Date, dueUntil: Date): { bucket: ProbationBucket; daysDelta: number | null } {
  if (row.confirmationDate) return { bucket: 'CONFIRMED', daysDelta: null }
  if (!row.probationEndDate) return { bucket: 'UNSET', daysDelta: null }
  const daysDelta = Math.round((asOf.getTime() - row.probationEndDate.getTime()) / DAY_MS)
  if (row.probationEndDate < asOf) return { bucket: 'OVERDUE', daysDelta }
  if (row.probationEndDate <= dueUntil) return { bucket: 'DUE_SOON', daysDelta }
  return { bucket: 'IN_PROBATION', daysDelta }
}

const BUCKET_ORDER: Record<ProbationBucket, number> = { OVERDUE: 0, DUE_SOON: 1, IN_PROBATION: 2, CONFIRMED: 3, UNSET: 4 }

async function snapshot(viewer: CurrentUser, input: Filter) {
  assertAccess(viewer.access, 'EMPLOYEES', 'READ')
  const rows = await probationRepository.listWorkingForProbation({ scope: scopeOf(viewer, 'EMPLOYEES', 'READ'), filter: input })
  if (rows.length > MAX_ROWS) {
    throw new ORPCError('BAD_REQUEST', { message: 'This report exceeds 20,000 employees. Narrow the place or classification filters and try again.' })
  }
  const asOf = today()
  const dueUntil = addDays(asOf, input.windowDays)

  const classified = rows.map((r) => {
    const { bucket, daysDelta } = classify(r, asOf, dueUntil)
    return {
      employeeCode: r.employeeCode,
      name: fullName(r),
      status: r.status,
      employmentType: r.employmentType,
      joiningType: r.joiningType,
      salesClassification: SALES_CLASSIFICATION_LABEL[r.salesClassification ?? 'NONE'],
      company: r.company,
      plant: r.plant,
      department: r.department,
      designation: r.designation?.name ?? null,
      manager: r.reportingManager ? { employeeCode: r.reportingManager.employeeCode, name: fullName(r.reportingManager) } : null,
      dateOfJoining: r.dateOfJoining,
      probationEndDate: r.probationEndDate,
      confirmationDate: r.confirmationDate,
      bucket,
      bucketLabel: BUCKET_LABEL[bucket],
      daysDelta,
    }
  })

  const summary = {
    overdue: classified.filter((r) => r.bucket === 'OVERDUE').length,
    dueSoon: classified.filter((r) => r.bucket === 'DUE_SOON').length,
    inProbation: classified.filter((r) => r.bucket === 'IN_PROBATION').length,
    confirmed: classified.filter((r) => r.bucket === 'CONFIRMED').length,
    unset: classified.filter((r) => r.bucket === 'UNSET').length,
    totalWorking: classified.length,
  }

  const items = classified
    .filter((r) => (input.state === 'ALL' ? true : input.state === 'ATTENTION' ? r.bucket === 'OVERDUE' || r.bucket === 'DUE_SOON' : r.bucket === input.state))
    .sort((a, b) => {
      const orderDiff = BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket]
      if (orderDiff !== 0) return orderDiff
      if (a.probationEndDate && b.probationEndDate) {
        const diff = a.probationEndDate.getTime() - b.probationEndDate.getTime()
        if (diff !== 0) return diff
      } else if (a.probationEndDate || b.probationEndDate) {
        return a.probationEndDate ? -1 : 1
      }
      if (a.confirmationDate && b.confirmationDate) {
        const diff = b.confirmationDate.getTime() - a.confirmationDate.getTime()
        if (diff !== 0) return diff
      }
      return a.employeeCode.localeCompare(b.employeeCode)
    })

  const option = (values: { id: number; name: string }[]) => [...new Map(values.map((v) => [v.id, v])).values()].sort((a, b) => a.name.localeCompare(b.name))
  return {
    items,
    asOf,
    dueUntil,
    total: items.length,
    summary,
    options: {
      companies: option(rows.map((r) => r.company)),
      plants: option(rows.map((r) => r.plant)),
      departments: option(rows.flatMap((r) => (r.department ? [r.department] : []))),
    },
  }
}

export async function listProbation(viewer: CurrentUser, input: z.infer<typeof probationInput>) {
  const { items, ...rest } = await snapshot(viewer, input)
  return { ...rest, items: items.slice((input.page - 1) * input.pageSize, input.page * input.pageSize), page: input.page, pageSize: input.pageSize }
}

export async function exportProbation(viewer: CurrentUser, input: Filter) {
  const report = await snapshot(viewer, input)
  return reportFile(
    [
      reportSheet('Probation status', report.items, [
        { header: 'Employee code', width: 18, text: true, value: (r) => r.employeeCode },
        { header: 'Name', width: 28, value: (r) => r.name },
        { header: 'Probation status', width: 20, value: (r) => r.bucketLabel },
        { header: 'Days vs due date', width: 18, value: (r) => r.daysDelta },
        { header: 'Probation end date', date: true, width: 18, value: (r) => r.probationEndDate },
        { header: 'Confirmation date', date: true, width: 18, value: (r) => r.confirmationDate },
        { header: 'Date of joining', date: true, width: 18, value: (r) => r.dateOfJoining },
        { header: 'Sales classification (current)', width: 26, value: (r) => r.salesClassification },
        { header: 'Employment type', width: 20, value: (r) => EMPLOYMENT_LABEL[r.employmentType] },
        { header: 'Joining type', width: 20, value: (r) => JOINING_LABEL[r.joiningType] },
        { header: 'Company (current)', width: 26, value: (r) => r.company.name },
        { header: 'Plant (current)', width: 24, value: (r) => r.plant.name },
        { header: 'Department (current)', width: 24, value: (r) => r.department?.name },
        { header: 'Designation (current)', width: 24, value: (r) => r.designation },
        { header: 'Reporting manager', width: 28, value: (r) => (r.manager ? `${r.manager.name} (${r.manager.employeeCode})` : null) },
      ]),
      reportSheet(
        'Summary',
        Object.entries({
          'Overdue for confirmation': report.summary.overdue,
          [`Due within ${input.windowDays} days`]: report.summary.dueSoon,
          'In probation (later)': report.summary.inProbation,
          Confirmed: report.summary.confirmed,
          'No probation dates set': report.summary.unset,
          'Matching view count': report.total,
          'Total working in filters': report.summary.totalWorking,
        }),
        [
          { header: 'Metric', width: 30, value: (r) => r[0] },
          { header: 'Count', value: (r) => r[1] },
        ],
      ),
    ],
    {
      title: 'Probation and confirmation report',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: PROBATION_COVERAGE,
      filters: [
        { label: 'View', value: STATE_FILTER_LABEL[input.state] },
        { label: 'Due window', value: `${input.windowDays} days (${key(report.asOf)} to ${key(report.dueUntil)})` },
        { label: 'Sales classification (current)', value: input.salesGroup ? SALES_CLASSIFICATION_LABEL[input.salesGroup] : 'All employees' },
        { label: 'Employee search', value: input.search || 'Everyone in scope' },
        ...(['companyIds', 'plantIds', 'departmentIds'] as const).map((k) => ({
          label: ({ companyIds: 'Companies', plantIds: 'Plants', departmentIds: 'Departments' } as const)[k],
          value:
            input[k]
              ?.map((id) => {
                const options = k === 'companyIds' ? report.options.companies : k === 'plantIds' ? report.options.plants : report.options.departments
                return options.find((o) => o.id === id)?.name ?? 'Selected place (no matching people)'
              })
              .join(', ') || 'All within authorized scope',
        })),
        { label: 'As-of date (IST)', value: key(report.asOf) },
      ],
    },
    `probation-due-${key(report.asOf)}`,
  )
}
