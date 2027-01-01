import { prisma, createdBy, type ActorId, type ArrearNoteReason, type DbClient, type PayClass } from '#core/db/prisma'

// Database access for arrears (payroll stage 7, approved by the user 2026-11-28): the company's earlier approved runs, what
// they saved (their days; the ESIC they deducted), the arrears already paid for them, and the notes of what a run could not
// pay. The run being worked out is found by the payroll service with whole-company Payroll scope first; the earlier runs
// are of the same company, so these reads stay inside it.

// The company's approved salary-bearing runs before `beforeMonth`, oldest first (a month's regular run, settlements, and
// held salaries paid in a run of their own - 2026-12-31). Off-cycle runs have no attendance snapshot.
// data access: runs of the one company whose run the service found with whole-company Payroll scope
export function listFinalRuns(companyId: number, beforeMonth: Date, db: DbClient = prisma) {
  return db.payrollRun.findMany({
    where: { companyId, status: 'FINALISED', kind: { in: ['REGULAR', 'SETTLEMENT', 'HELD'] }, payMonth: { lt: beforeMonth } },
    orderBy: { payMonth: 'asc' },
    select: { id: true, kind: true, payMonth: true, attendanceFrom: true, attendanceTo: true, computedAt: true, finalisedAt: true },
  })
}

// The days an earlier run saved for these of its people (its own copy of the locked attendance)
// data access: one run of the company the service found with whole-company Payroll scope
export async function listRunDays(payrollRunId: number, employeeIds: number[], db: DbClient = prisma) {
  const rows = await db.payrollRunDay.findMany({
    where: { runEmployee: { payrollRunId, employeeId: { in: employeeIds } } },
    orderBy: { date: 'asc' },
    select: { date: true, firstHalf: true, secondHalf: true, runEmployee: { select: { employeeId: true } } },
  })
  const days = new Map<number, { date: Date; firstHalf: PayClass; secondHalf: PayClass }[]>()
  for (const { runEmployee, ...day } of rows) {
    const list = days.get(runEmployee.employeeId)
    if (list) list.push(day)
    else days.set(runEmployee.employeeId, [day])
  }
  return days
}

// Which of these people an earlier run deducted or paid ESIC for - the coverage that month had (an arrear never changes it)
// data access: one run of the company the service found with whole-company Payroll scope
export async function listEsicCovered(payrollRunId: number, employeeIds: number[], db: DbClient = prisma) {
  const rows = await db.payrollRunLine.findMany({
    where: { runEmployee: { payrollRunId, employeeId: { in: employeeIds } }, arrearsOfRunId: null, statutoryRole: { in: ['ESIC_EMPLOYEE', 'ESIC_EMPLOYER'] }, amount: { gt: 0 } },
    select: { runEmployee: { select: { employeeId: true } } },
  })
  return new Set(rows.map((r) => r.runEmployee.employeeId))
}

// The arrear EARNINGS these earlier runs' months already have in OTHER runs (not `exceptRunId`) - approved, waiting or still
// drafts: two runs open at once never pay the same arrears twice (a draft that is given up pays them back once it is gone
// and the pay is worked out again) - per employee, month and component. Earnings only, by the classification each line saved:
// the deductions they carried are worked out again on them (arrears.service).
// data access: arrear lines of the company's own runs (the earlier runs it found with whole-company Payroll scope)
export async function listPaidEarnings(forRunIds: number[], exceptRunId: number, db: DbClient = prisma) {
  if (!forRunIds.length) return []
  const rows = await db.payrollRunLine.findMany({
    where: { arrearsOfRunId: { in: forRunIds }, kind: 'EARNING', runEmployee: { run: { id: { not: exceptRunId } } } },
    select: { arrearsOfRunId: true, salaryComponentId: true, amount: true, runEmployee: { select: { employeeId: true } } },
  })
  return rows.map((r) => ({ forRunId: r.arrearsOfRunId!, employeeId: r.runEmployee.employeeId, salaryComponentId: r.salaryComponentId, amount: r.amount.toNumber() }))
}

// --- The notes of a run ---

export type NoteRow = { employeeId: number | null; forRunId: number | null; reason: ArrearNoteReason; amount: number | null }

// Replaces what the run could not pay as arrears, inside the caller's transaction (rebuilt with its pay)
export async function replaceNotes(payrollRunId: number, notes: NoteRow[], actorId: ActorId, db: DbClient) {
  await db.payrollArrearNote.deleteMany({ where: { payrollRunId } })
  if (notes.length) await db.payrollArrearNote.createMany({ data: notes.map((note) => ({ payrollRunId, ...note, ...createdBy(actorId) })) })
}

// The notes of a run, with the person and the earlier month
// data access: rows of one run the service found with whole-company Payroll scope
export async function listNotes(payrollRunId: number, db: DbClient = prisma) {
  const rows = await db.payrollArrearNote.findMany({
    where: { payrollRunId },
    orderBy: [{ forRun: { payMonth: 'asc' } }, { employeeId: 'asc' }],
    select: { reason: true, amount: true, employeeId: true, forRun: { select: { id: true, payMonth: true } } },
  })
  return rows.map((r) => ({ ...r, amount: r.amount?.toNumber() ?? null }))
}

// The arrear lines of a run, with the person, the component and the earlier month
// data access: rows of one run the service found with whole-company Payroll scope
export async function listArrearLines(payrollRunId: number, db: DbClient = prisma) {
  const rows = await db.payrollRunLine.findMany({
    where: { runEmployee: { payrollRunId }, arrearsOfRunId: { not: null } },
    orderBy: [{ runEmployee: { employeeCode: 'asc' } }, { arrearsOf: { payMonth: 'asc' } }, { salaryComponent: { displayOrder: 'asc' } }],
    select: {
      amount: true,
      arrearsWas: true,
      arrearsNow: true,
      kind: true,
      runEmployee: { select: { id: true, employeeId: true, employeeCode: true } },
      arrearsOf: { select: { id: true, payMonth: true } },
      salaryComponent: { select: { id: true, name: true } },
    },
  })
  return rows.map((r) => ({ ...r, amount: r.amount.toNumber(), arrearsWas: r.arrearsWas!.toNumber(), arrearsNow: r.arrearsNow!.toNumber() }))
}

// Removes a run's notes (its people copy was rebuilt: the pay - and the arrears - are worked out again)
export async function clearNotes(payrollRunId: number, db: DbClient) {
  await db.payrollArrearNote.deleteMany({ where: { payrollRunId } })
}
