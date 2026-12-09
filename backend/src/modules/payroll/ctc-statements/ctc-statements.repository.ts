import { createdBy, prisma, updatedBy, type ActorId, type DbClient } from '#core/db/prisma'

// Data access for B3, the annual CTC statement: the whole-company batches (ctc_statement_batches) and what the tax year's
// approved pay runs paid a person.

const batchSelect = {
  id: true,
  companyId: true,
  taxYearFrom: true,
  letterDate: true,
  letterTemplateId: true,
  letterTemplate: { select: { id: true, name: true } },
  finishedAt: true,
  createdAt: true,
  createdById: true,
} as const

// What the company's approved runs of the tax year with their payslips released paid the person - each line with its
// saved kind (null: from before the line classifications), its component and the run's pay month
// data access: one person of a company the service checked Payroll and Salary View over the whole company for
export async function listPaidLines(employeeId: number, companyId: number, from: Date, before: Date, db: DbClient = prisma) {
  const rows = await db.payrollRunLine.findMany({
    where: {
      runEmployee: {
        employeeId,
        run: { companyId, status: 'FINALISED', payslipsReleasedAt: { not: null }, payMonth: { gte: from, lt: before } },
      },
    },
    select: {
      amount: true,
      kind: true,
      salaryComponent: { select: { id: true, name: true, displayOrder: true, loanRole: true } },
      runEmployee: { select: { run: { select: { payMonth: true } } } },
    },
  })
  return rows.map((r) => ({ amount: r.amount.toNumber(), kind: r.kind, component: r.salaryComponent, payMonth: r.runEmployee.run.payMonth }))
}

export function createBatch(data: { companyId: number; taxYearFrom: Date; letterTemplateId: number; letterDate: Date }, actorId: ActorId, db: DbClient = prisma) {
  return db.ctcStatementBatch.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// The company's batches, newest first
// data access: one company's batches - the service checked Payroll and Salary View over the whole company
export function listBatches(companyId: number, db: DbClient = prisma) {
  return db.ctcStatementBatch.findMany({ where: { companyId }, orderBy: { id: 'desc' }, take: 50, select: batchSelect })
}

// The batches still being made, oldest first (the job)
// data access: the job works through every unfinished batch - each was asked for with whole-company access
export function listOpenBatches(db: DbClient = prisma) {
  return db.ctcStatementBatch.findMany({ where: { finishedAt: null }, orderBy: { id: 'asc' }, select: batchSelect })
}

export function finishBatch(id: number, actorId: ActorId, db: DbClient = prisma) {
  return db.ctcStatementBatch.update({ where: { id }, data: { finishedAt: new Date(), finishedById: actorId, ...updatedBy(actorId) }, select: { id: true } })
}
