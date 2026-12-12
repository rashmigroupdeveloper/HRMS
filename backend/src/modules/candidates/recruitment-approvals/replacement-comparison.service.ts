import { z } from 'zod'
import { employeesService } from '#modules/employees'
import { approvalsService } from '#modules/approvals'
import { hasLevelAt, scopeOf } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { ORPCError } from '@orpc/server'
import { finalPayOf, type getCandidate } from '../candidates.service.js'

const line = z.object({ name: z.string(), monthlyAmount: z.number() })
const comparisonSchema = z.object({
  capturedAt: z.string(), employeeCode: z.string(), name: z.string(), company: z.string(), department: z.string(),
  designation: z.string().nullable(), grade: z.string().nullable(), asOf: z.string(), effectiveFrom: z.string().nullable(),
  oldAnnualCtc: z.number().nullable(), oldPerformance: z.number().nullable(), oldCurrency: z.string().nullable(), oldLines: z.array(line),
  newAnnualCtc: z.number(), newPerformance: z.number().nullable(), newCurrency: z.string(), newLines: z.array(line),
  differenceAnnual: z.number().nullable(), changePercent: z.number().nullable(),
})
type Candidate = Awaited<ReturnType<typeof getCandidate>>
export async function capture(c: Candidate, viewer: CurrentUser, db: DbClient) {
  if (c.hiringReason !== 'REPLACEMENT') return null
  if (!c.replacementEmployee) throw new ORPCError('CONFLICT', { message: 'Choose the replaced employee before submitting' })
  const employee = await employeesService.findHiringReplacement(c.replacementEmployee.employeeCode, scopeOf(viewer, 'ONBOARDING', 'WRITE'), db)
  if (!employee || employee.company.id !== c.company.id) throw new ORPCError('NOT_FOUND', { message: 'Replacement employee not found within the legal company and your access' })
  const salary = employee.salary
  // the pay the offer finally reaches - the confirmed pay when the offer has stages (2026-12-12)
  const pay = finalPayOf(c)
  const comparable = salary && salary.currency === c.ctcCurrency
  const difference = comparable ? pay.annualCtc - salary.annualCtc : null
  return comparisonSchema.parse({ capturedAt: new Date().toISOString(), employeeCode: employee.employeeCode, name: employee.name,
    company: employee.company.name, department: employee.department, designation: employee.designation, grade: employee.grade,
    asOf: (salary?.asOf ?? employee.salaryAsOf).toISOString(), effectiveFrom: salary?.effectiveFrom.toISOString() ?? null,
    oldAnnualCtc: salary?.annualCtc ?? null, oldPerformance: salary?.performancePayAnnual ?? null, oldCurrency: salary?.currency ?? null,
    oldLines: salary?.lines ?? [], newAnnualCtc: pay.annualCtc, newPerformance: pay.performancePayAnnual, newCurrency: c.ctcCurrency,
    newLines: pay.lines.map(l => ({ name: l.salaryComponent.name, monthlyAmount: l.monthlyAmount })),
    differenceAnnual: difference, changePercent: comparable && salary.annualCtc > 0 ? Math.round(difference! / salary.annualCtc * 10000) / 100 : null,
  })
}
// Called after candidate visibility or assignment is established; the engine owns encrypted revision storage.
export async function read(requestId: number, db: DbClient = prisma) {
  const snapshot = await approvalsService.featureSnapshot(requestId, db)
  const parsed = z.object({ replacementComparison: comparisonSchema.nullable() }).safeParse(snapshot)
  return parsed.success ? parsed.data.replacementComparison : null
}
export function canSeeBySalary(viewer: CurrentUser, c: Candidate) {
  return !!c.replacementEmployee && hasLevelAt(viewer, 'SALARY', { companyId: c.company.id, plantId: c.plant.id, departmentId: c.department?.id ?? null }, 'READ') && hasLevelAt(viewer, 'SALARY', c.replacementEmployee, 'READ')
}
