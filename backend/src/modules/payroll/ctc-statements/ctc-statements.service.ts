import { ORPCError } from '@orpc/server'
import { levelOver } from '#core/auth/scope'
import { SYSTEM_ACTOR, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeeLettersService } from '#modules/employee-letters'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import * as statementsRepository from './ctc-statements.repository.js'
import type { CompanyInput, PersonInput } from './ctc-statements.schema.js'

// B3, the annual CTC statement (approved by the user 2026-12-10): a letter (Letter templates, kind CTC_STATEMENT) with the
// salary in force on the letter date and what the tax year's approved pay runs of the company paid - those whose payslips
// are released, as an employee's own tax sheet counts them (earnings and the employer's contributions; deductions and a
// loan paid out are no part of the cost). For one employee, or the whole company (a batch the job payroll.makeCtcStatements
// works through: everyone active or on notice with a salary on the letter date). Issuing needs Payroll Edit and Salary View
// over the whole company; nobody issues their own alone (a whole-company batch covers everyone). Each statement is an
// employee letter - numbered, stored, listed in the employee's letters (someone else's only with Salary View as well) -
// and e-mailed as a link to self-service, never the PDF.

const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const NOT_FOUND = () => new ORPCError('NOT_FOUND', { message: 'No such employee or company in your Payroll access' })

// Payroll (at `level`) and Salary View, each over the whole company - outside the company's Payroll reads as not found
function assertCovers(viewer: CurrentUser, companyId: number, level: 'READ' | 'WRITE') {
  const payroll = levelOver(viewer, 'PAYROLL', companySlice(companyId))
  if (payroll === undefined) throw NOT_FOUND()
  if (levelOver(viewer, 'SALARY', companySlice(companyId)) === undefined) {
    throw new ORPCError('FORBIDDEN', { message: 'A CTC statement shows the salary - it needs Salary View over the whole company as well' })
  }
  if (level === 'WRITE' && payroll !== 'WRITE') throw new ORPCError('FORBIDDEN', { message: 'Issuing CTC statements needs Payroll Edit over the whole company' })
}

// "2025-26"
const taxYearLabel = (from: Date) => `${from.getUTCFullYear()}-${String((from.getUTCFullYear() + 1) % 100).padStart(2, '0')}`
const yearAfter = (from: Date) => new Date(Date.UTC(from.getUTCFullYear() + 1, from.getUTCMonth(), from.getUTCDate()))

// What the tax year's approved, released runs of the company paid the person - per component, earnings then the
// employer's contributions, in the payslip's order. A line from before the classifications cannot be counted.
export async function paidOf(employeeId: number, companyId: number, taxYearFrom: Date, db?: DbClient): Promise<letterTemplatesService.PaidTableInput> {
  const rows = await statementsRepository.listPaidLines(employeeId, companyId, taxYearFrom, yearAfter(taxYearFrom), db)
  if (rows.some((r) => r.kind === null)) {
    throw new ORPCError('CONFLICT', { message: 'A month of this tax year was approved before the pay lines kept their classification - its statement cannot be worked out until that month is reconciled' })
  }
  const byComponent = new Map<number, { name: string; kind: 'EARNING' | 'EMPLOYER_CONTRIBUTION'; order: number; paise: number }>()
  for (const r of rows) {
    // (deductions are no part of the cost; a loan paid out with salary is not pay)
    if (r.kind === 'DEDUCTION' || r.component.loanRole === 'DISBURSAL') continue
    const kind = r.kind as 'EARNING' | 'EMPLOYER_CONTRIBUTION'
    const line = byComponent.get(r.component.id) ?? byComponent.set(r.component.id, { name: r.component.name, kind, order: r.component.displayOrder, paise: 0 }).get(r.component.id)!
    line.paise += toPaise(r.amount)
  }
  const lines = [...byComponent.values()]
    .filter((l) => l.paise !== 0)
    .sort((a, b) => Number(a.kind !== 'EARNING') - Number(b.kind !== 'EARNING') || a.order - b.order || a.name.localeCompare(b.name))
    .map((l) => ({ name: l.name, kind: l.kind, amount: fromPaise(l.paise) }))
  return { taxYear: taxYearLabel(taxYearFrom), currency: 'INR', months: new Set(rows.map((r) => r.payMonth.getTime())).size, lines }
}

// The employee a single statement is for, as the viewer may see them
async function personFor(viewer: CurrentUser, employeeCode: string, level: 'READ' | 'WRITE') {
  const employee = await employeesService.findSummaryByCode(employeeCode)
  if (!employee) throw NOT_FOUND()
  assertCovers(viewer, employee.companyId, level)
  return employee
}

// The company's templates, batches and what each has made (Payroll and Salary View over the whole company)
export async function listStatements(viewer: CurrentUser, { companyId }: { companyId: number }) {
  assertCovers(viewer, companyId, 'READ')
  const [templates, batches] = await Promise.all([letterTemplatesService.listCtcStatementTemplates(companyId), statementsRepository.listBatches(companyId)])
  const [made, person] = await Promise.all([
    employeeLettersService.countStatements(batches.map((b) => b.id)),
    employeesService.lookupPeople(batches.map((b) => b.createdById)),
  ])
  // a finished batch: who it was for and has no statement - with why, when it can be told without writing it again
  const notMadeOf = async (batch: (typeof batches)[number]) => {
    if (!batch.finishedAt) return []
    const [everyone, done] = await Promise.all([employeesService.listForCtcStatements(companyId, batch.letterDate), employeeLettersService.statementsOfBatch(batch.id)])
    const missing = everyone.filter((e) => !done.has(e.id)).slice(0, 200)
    const name = await employeesService.lookupPeople(missing.map((e) => e.id))
    return Promise.all(missing.map(async (e) => {
      let why = 'Could not be written - open a preview of their statement to see why'
      await paidOf(e.id, companyId, batch.taxYearFrom).catch((error: unknown) => { why = error instanceof Error ? error.message : String(error) })
      return { employee: name(e.id), why }
    }))
  }
  return {
    templates,
    canIssue: levelOver(viewer, 'PAYROLL', companySlice(companyId)) === 'WRITE',
    batches: await Promise.all(batches.map(async (b) => ({
      id: b.id,
      taxYearFrom: b.taxYearFrom,
      taxYear: taxYearLabel(b.taxYearFrom),
      letterDate: b.letterDate,
      template: b.letterTemplate,
      askedAt: b.createdAt,
      askedBy: person(b.createdById),
      finishedAt: b.finishedAt,
      made: made.get(b.id) ?? 0,
      notMade: await notMadeOf(b),
    }))),
  }
}

// One employee's statement as it would be issued now (Payroll and Salary View over their whole company)
export async function previewStatement(viewer: CurrentUser, input: PersonInput) {
  const employee = await personFor(viewer, input.employeeCode, 'READ')
  const paid = await paidOf(employee.id, employee.companyId, input.taxYearFrom)
  return employeeLettersService.previewCtcStatement({ employeeCode: employee.employeeCode, templateId: input.templateId, letterDate: input.letterDate ?? today(), paid })
}

// Issues one employee's statement (Payroll Edit and Salary View over their whole company; never one's own)
export async function issueStatement(viewer: CurrentUser, input: PersonInput) {
  const employee = await personFor(viewer, input.employeeCode, 'WRITE')
  if (employee.id === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Your own CTC statement - a colleague with Payroll access issues it' })
  const paid = await paidOf(employee.id, employee.companyId, input.taxYearFrom)
  const letter = await employeeLettersService.issueCtcStatement({ employeeCode: employee.employeeCode, templateId: input.templateId, letterDate: input.letterDate ?? today(), paid }, viewer.employeeId)
  return { letterNumber: letter.letterNumber, emailedTo: letter.emailedTo }
}

// Asks for the whole company's statements: the job makes them within minutes (Payroll Edit and Salary View over the whole
// company; the template must be ready; one batch at a time per company and tax year - a second is refused while the first
// is still being made)
export async function issueCompany(viewer: CurrentUser, input: CompanyInput) {
  assertCovers(viewer, input.companyId, 'WRITE')
  await companiesService.getCompany(input.companyId)
  const template = (await letterTemplatesService.listCtcStatementTemplates(input.companyId)).find((t) => t.id === input.templateId)
  if (!template) throw new ORPCError('BAD_REQUEST', { message: 'Pick an active CTC statement template of this company or a shared one' })
  if (!template.ready) throw new ORPCError('BAD_REQUEST', { message: `"${template.name}" is not ready to send - finish its letterhead on Letter templates` })
  const people = await employeesService.listForCtcStatements(input.companyId, input.letterDate ?? today())
  if (!people.length) throw new ORPCError('BAD_REQUEST', { message: 'Nobody in this company is active with a salary on the letter date' })
  // (one unfinished batch per company and tax year - a partial unique index guards a race)
  if ((await statementsRepository.listOpenBatches()).some((b) => b.companyId === input.companyId && b.taxYearFrom.getTime() === input.taxYearFrom.getTime())) {
    throw new ORPCError('CONFLICT', { message: "This company's statements for the tax year are still being made - wait for them to finish" })
  }
  const batch = await statementsRepository.createBatch({ companyId: input.companyId, taxYearFrom: input.taxYearFrom, letterTemplateId: input.templateId, letterDate: input.letterDate ?? today() }, viewer.employeeId)
  return { id: batch.id, people: people.length }
}

// The job: each unfinished batch's statements - one per person it is for who has none of it yet (a person who cannot be
// written is left for the batch's list, with why); then the batch is finished. By System, as every job.
export async function makeDue() {
  const results: string[] = []
  for (const batch of await statementsRepository.listOpenBatches()) {
    const [everyone, done] = await Promise.all([employeesService.listForCtcStatements(batch.companyId, batch.letterDate), employeeLettersService.statementsOfBatch(batch.id)])
    let made = 0
    let failed = 0
    for (const person of everyone.filter((e) => !done.has(e.id))) {
      try {
        const paid = await paidOf(person.id, batch.companyId, batch.taxYearFrom)
        await employeeLettersService.issueCtcStatement({ employeeCode: person.employeeCode, templateId: batch.letterTemplateId, letterDate: batch.letterDate, paid, ctcStatementBatchId: batch.id }, SYSTEM_ACTOR)
        made++
      } catch (error) {
        failed++
        console.error(`[payroll] CTC statement of ${person.employeeCode} (batch ${batch.id}) not made:`, error instanceof Error ? error.message : error)
      }
    }
    await statementsRepository.finishBatch(batch.id, SYSTEM_ACTOR)
    results.push(`batch ${batch.id}: ${made} made${failed ? `, ${failed} not made` : ''}`)
  }
  return results.length ? results.join('; ') : 'no CTC statements to make'
}
