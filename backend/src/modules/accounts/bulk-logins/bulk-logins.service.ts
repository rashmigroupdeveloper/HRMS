import { hasLevelAt, scopeOf } from '#core/auth/scope'
import { generatePassword, hashPassword } from '#core/auth/password'
import { env } from '#core/config/env'
import { Prisma, prisma } from '#core/db/prisma'
import { readUploadedSheet } from '#core/excel/workbook'
import { enqueueMail } from '#core/mail/mailer'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { cellText, columnsOf, isNameHeading, isNumberHeading, whomRowsMean } from '#shared/utils/sheets'
import { ORPCError } from '@orpc/server'
import * as accountsRepository from '../accounts.repository.js'
import * as accountsService from '../accounts.service.js'
import * as bulkLoginsRepository from './bulk-logins.repository.js'
import { MAX_CODES, MAX_SHEET_ROWS, type CandidatesInput, type CreateInput, type SheetCheckInput, type SheetReadInput } from './bulk-logins.schema.js'

// A2 (the user, 2026-12-10): logins for many employees at once. HR picks people from the list of those without a login
// (filters, or everyone matching) or from an Excel list of employee codes; each gets a login with a temporary password
// e-mailed to them - the work e-mail, else the personal one (decided by the user) - and changed at the first sign-in.
// Someone with no address is left out and listed (HR gives that login one by one, the password shown on screen); the
// passwords of a bulk run are never shown to HR. No role is ever given. Each person is checked by the single login's own
// rule (ONE copy: accountsService.loginRefusal) - someone outside the viewer's Roles & access Edit range reads as nobody.
// A login and its e-mail are saved together (the mail queue - core/mail): "queued" is not "delivered"; an e-mail the
// mail server finally refuses leaves a login on its temporary password, which HR resets one by one.

type Contact = Awaited<ReturnType<typeof employeesService.listLoginContacts>>[number]
const sendTo = (p: { workEmail: string | null; personalEmail: string | null }) => (p.workEmail ? ('WORK' as const) : p.personalEmail ? ('PERSONAL' as const) : null)
const addressOf = (p: { workEmail: string | null; personalEmail: string | null }) => p.workEmail ?? p.personalEmail
const NOBODY = 'No employee with this code (or outside your Roles & access range)'
const NO_ADDRESS = 'No work or personal e-mail on record - give this login one by one (the password is then shown on screen)'
const refusalNote = { NOT_FOUND: NOBODY, CANNOT_LOG_IN: 'Has left - cannot log in', HAS_LOGIN: 'Already has a login' } as const

// The people without a login the viewer may give one to, and where each one's password would go
export async function listCandidates(viewer: CurrentUser, { page, pageSize, withCodes, ...filter }: CandidatesInput) {
  const where = { ...filter, scope: scopeOf(viewer, 'ACCESS', 'WRITE'), today: today() }
  const { rows, total, withoutAddress } = await employeesService.listWithoutLogin(where, { skip: (page - 1) * pageSize, take: pageSize })
  // "all matching": the codes of everyone matching who can be e-mailed
  const codes = withCodes ? await employeesService.listCodesWithoutLogin(where, MAX_CODES) : null
  return {
    items: rows.map((r) => ({
      employeeCode: r.employeeCode,
      name: employeesService.fullName(r),
      company: r.company.code,
      plant: r.plant.name,
      department: r.department?.name ?? null,
      // where the temporary password would go - never the address itself
      sendTo: sendTo(r),
    })),
    total,
    withoutAddress,
    page,
    pageSize,
    ...(codes && { codes, codesLeftOut: Math.max(0, total - withoutAddress - codes.length) }),
  }
}

function loginMail(p: Contact, to: string, temporaryPassword: string) {
  return {
    kind: 'NEW_LOGIN' as const,
    to,
    subject: `Your RashmiOne login - ${p.company.name}`,
    text: [
      `Hello ${employeesService.fullName(p)},`,
      '',
      `You can now sign in to RashmiOne for ${p.company.name}.`,
      '',
      `Sign in at: ${env.APP_URL}/login`,
      `Employee code: ${p.employeeCode}`,
      `Temporary password: ${temporaryPassword}`,
      '',
      'You will be asked to choose your own password the first time you sign in. Do not share this e-mail.',
      'Forgot your password later? Use "Forgot password?" on the sign-in page.',
    ].join('\n'),
  }
}

type Outcome = 'CREATED' | 'NOBODY' | 'HAS_LOGIN' | 'CANNOT_LOG_IN' | 'NO_ADDRESS'

// Gives each of these employees a login (at most MAX_PER_CALL a call - the page sends its people in groups). Every code
// is checked again here, whatever a list or a sheet check said before. Per person: the login and its e-mail are saved
// together, or neither.
export async function createLogins(viewer: CurrentUser, { employeeCodes }: CreateInput) {
  const codes = [...new Set(employeeCodes)]
  const people = new Map((await employeesService.listLoginContacts({ codes })).map((p) => [p.employeeCode, p]))
  const withLogin = await bulkLoginsRepository.listEmployeeIdsWithLogin([...people.values()].map((p) => p.id))
  const items: { employeeCode: string; name: string | null; outcome: Outcome; sentTo: 'WORK' | 'PERSONAL' | null }[] = []
  for (const code of codes) {
    const person = people.get(code)
    const refusal = person ? accountsService.loginRefusal(viewer, person, withLogin.has(person.id)) : 'NOT_FOUND'
    // (someone outside the viewer's range is never named)
    if (!person || refusal === 'NOT_FOUND') {
      items.push({ employeeCode: code, name: null, outcome: 'NOBODY', sentTo: null })
      continue
    }
    const done = (outcome: Outcome, sentTo: 'WORK' | 'PERSONAL' | null = null) => items.push({ employeeCode: person.employeeCode, name: employeesService.fullName(person), outcome, sentTo })
    if (refusal) {
      done(refusal)
      continue
    }
    const to = addressOf(person)
    if (!to) {
      done('NO_ADDRESS')
      continue
    }
    const temporaryPassword = generatePassword()
    // (hashed before the transaction: it is slow, and the transaction stays short)
    const passwordHash = await hashPassword(temporaryPassword)
    try {
      await prisma.$transaction(async (tx) => {
        await accountsRepository.create(person.id, passwordHash, viewer.employeeId, tx)
        await enqueueMail(loginMail(person, to, temporaryPassword), viewer.employeeId, tx)
      })
      done('CREATED', sendTo(person))
    } catch (error) {
      // someone gave this person a login at the same moment (one login per employee - a unique column)
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') done('HAS_LOGIN')
      else throw error
    }
  }
  return { items, created: items.filter((i) => i.outcome === 'CREATED').length }
}

// --- From an Excel list of employee codes ---

const SHOWN = 2000

// The sheet's columns with the ones that are probably the employee code and the name - nobody is looked up
export async function sheetRead(input: SheetReadInput) {
  const grid = await readUploadedSheet(input.file, input.sheet)
  return {
    sheets: grid.sheets,
    sheet: grid.sheet,
    headingRow: grid.headingRow,
    rows: grid.rows.length,
    columns: columnsOf(grid).map((column) => ({
      ...column,
      suggested: isNumberHeading(column.heading) ? ('EMPLOYEE_CODE' as const) : isNameHeading(column.heading) && column.filled > 0 && column.numeric === 0 ? ('EMPLOYEE_NAME' as const) : null,
    })),
    maxRows: MAX_SHEET_ROWS,
  }
}

// Whom each row of the sheet means and whether they can be given a login: READY rows' codes come back for
// `createLogins`; the rest are listed with why. Nothing is saved. Unlike the figure sheets, a row to correct does not
// hold the others back - a login is per person, and nothing of one row depends on another.
export async function sheetCheck(viewer: CurrentUser, input: SheetCheckInput) {
  const grid = await readUploadedSheet(input.file, input.sheet)
  if (!grid.rows.length) throw new ORPCError('BAD_REQUEST', { message: 'The sheet has no rows below its headings' })
  if (grid.rows.length > MAX_SHEET_ROWS) throw new ORPCError('BAD_REQUEST', { message: `Check at most ${MAX_SHEET_ROWS} rows per file - this sheet has ${grid.rows.length}` })
  const empty = { sheet: grid.sheet, rows: grid.rows.length, counts: { ready: 0, skipped: 0, problems: 0 }, matchedByNumber: 0, items: [], itemsLeftOut: 0, readyCodes: [] as string[] }
  const width = grid.headings.length
  if (input.codeColumn >= width || (input.nameColumn !== undefined && input.nameColumn >= width)) return { ...empty, fileProblems: ['A chosen column is not in this sheet - choose the columns again'] }

  // whom each row means - only people inside the viewer's Roles & access Edit range (anyone else reads as nobody)
  const { employees, formerCodes } = await employeesService.listCodesForSheets()
  const byId = new Map(employees.map((e) => [e.id, e]))
  const rows = grid.rows.map((row) => ({ typed: cellText(row.cells[input.codeColumn]), name: input.nameColumn === undefined ? null : cellText(row.cells[input.nameColumn]) }))
  const { matches, needNames } = whomRowsMean(
    rows,
    employees,
    formerCodes.flatMap((f) => (byId.has(f.employeeId) ? [{ employeeCode: f.employeeCode, person: byId.get(f.employeeId)! }] : [])),
    (e) => employeesService.fullName(e),
    (e) => hasLevelAt(viewer, 'ACCESS', { companyId: e.companyId, plantId: e.plantId, departmentId: e.departmentId }, 'WRITE'),
  )
  if (needNames) return { ...empty, fileProblems: [`${needNames} employee ${needNames === 1 ? 'number is' : 'numbers are'} found only with the leading zeros apart - choose the "Employee name" column, so that each is confirmed by the name`] }

  const found = matches.flatMap((m) => (m.person ? [m.person.id] : []))
  const [contacts, withLogin] = await Promise.all([employeesService.listLoginContacts({ ids: found }), bulkLoginsRepository.listEmployeeIdsWithLogin(found)])
  const contactOf = new Map(contacts.map((c) => [c.id, c]))
  const firstRow = new Map<number, number>()
  type Item = { rowNumber: number; typed: string; employee: { employeeCode: string; name: string } | null; outcome: 'READY' | 'SKIPPED' | 'PROBLEM'; note: string | null }
  const plans: Item[] = grid.rows.map((row, index) => {
    const item: Item = { rowNumber: row.rowNumber, typed: rows[index]!.typed, employee: null, outcome: 'SKIPPED', note: null }
    const match = matches[index]!
    if (!match.person) {
      if (match.why === 'NO_NUMBER') return { ...item, note: 'No employee code in this row' }
      if (match.why === 'NOBODY') return { ...item, note: NOBODY }
      if (match.why === 'SEVERAL') return { ...item, outcome: 'PROBLEM', note: 'More than one employee has this number with its zeros apart - write the full employee code' }
      return { ...item, outcome: 'PROBLEM', note: `Found as ${match.as} only with the zeros apart, and the name in the sheet is not the name on record - write the full employee code if this is the same person` }
    }
    const person = contactOf.get(match.person.id)
    const refusal = person ? accountsService.loginRefusal(viewer, person, withLogin.has(person.id)) : 'NOT_FOUND'
    if (!person || refusal === 'NOT_FOUND') return { ...item, note: NOBODY }
    const shown = { ...item, employee: { employeeCode: person.employeeCode, name: employeesService.fullName(person) } }
    const earlier = firstRow.get(person.id)
    if (earlier !== undefined) return { ...shown, note: `The same employee as row ${earlier}` }
    firstRow.set(person.id, row.rowNumber)
    if (refusal) return { ...shown, note: refusalNote[refusal] }
    if (!addressOf(person)) return { ...shown, note: NO_ADDRESS }
    return { ...shown, outcome: 'READY' }
  })
  const count = (outcome: Item['outcome']) => plans.filter((p) => p.outcome === outcome).length
  const listed = plans.filter((p) => p.outcome !== 'READY').sort((a, b) => Number(a.outcome !== 'PROBLEM') - Number(b.outcome !== 'PROBLEM') || a.rowNumber - b.rowNumber)
  return {
    sheet: grid.sheet,
    rows: grid.rows.length,
    fileProblems: [] as string[],
    counts: { ready: count('READY'), skipped: count('SKIPPED'), problems: count('PROBLEM') },
    // how many employee numbers were found with their leading zeros apart, not as written
    matchedByNumber: matches.filter((m) => m.person && m.byNumber).length,
    items: listed.slice(0, SHOWN),
    itemsLeftOut: Math.max(0, listed.length - SHOWN),
    // the codes to give a login to, as they are on record - for accounts.bulkLogins.create, in groups
    readyCodes: plans.flatMap((p) => (p.outcome === 'READY' ? [p.employee!.employeeCode] : [])),
  }
}
