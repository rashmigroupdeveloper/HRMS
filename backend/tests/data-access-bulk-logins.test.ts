import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { verifyPassword } from '#core/auth/password'
import { decrypt } from '#core/crypto/encryption'
import { prisma } from '#core/db/prisma'
import * as bulkLoginsService from '../src/modules/accounts/bulk-logins/bulk-logins.service.js'
import { giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// A2 (the user, 2026-12-10): logins for many employees at once. Made-up people and addresses (example.com).

async function sheetOf(headings: string[], rows: (string | number | null)[][]) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Logins')
  sheet.addRow(headings)
  for (const cells of rows) sheet.addRow(cells)
  return new File([new Uint8Array(await book.xlsx.writeBuffer())], 'made-up-logins.xlsx')
}

describe('Logins in bulk', () => {
  type Who = Awaited<ReturnType<typeof createEmployee>>
  let a: number, b: number
  let work: Who, personal: Who, noAddress: Who, hasLogin: Who, left: Who, outside: Who, admin: Who, fromSheet: Who
  const mail = (who: Who, kind: string) => `${kind}.${who.employeeCode.toLowerCase()}@example.com`
  const access = (companyId: number) => userWith(admin, [{ access: { ACCESS: 'WRITE' }, rows: [row(companyId, null, null)] }])
  const accountOf = (who: Who) => prisma.userAccount.findUnique({ where: { employeeId: who.id }, select: { passwordHash: true, mustChangePassword: true, createdById: true, roles: { select: { id: true } } } })
  const mailTo = (address: string) => prisma.mailRetry.findMany({ where: { recipient: address }, select: { messageEncrypted: true, status: true, attempts: true } })

  beforeAll(async () => {
    a = (await createCompany()).id
    b = (await createCompany()).id
    const [plantA, plantB] = [(await createPlant(a)).id, (await createPlant(b)).id]
    const inA = () => createEmployee({ companyId: a, plantId: plantA })
    ;[work, personal, noAddress, hasLogin, admin, fromSheet] = [await inA(), await inA(), await inA(), await inA(), await inA(), await inA()]
    left = await createEmployee({ companyId: a, plantId: plantA, leavesOn: new Date(Date.UTC(2026, 5, 30)) })
    outside = await createEmployee({ companyId: b, plantId: plantB })
    const set = (who: Who, data: { workEmail?: string | null; personalEmail?: string | null; status?: 'EXITED' }) => prisma.employee.update({ where: { id: who.id }, data: { workEmail: null, personalEmail: null, ...data } })
    await set(work, { workEmail: mail(work, 'work'), personalEmail: mail(work, 'home') })
    await set(personal, { personalEmail: mail(personal, 'home') })
    await set(noAddress, {})
    await set(hasLogin, { workEmail: mail(hasLogin, 'work') })
    await set(left, { workEmail: mail(left, 'work'), status: 'EXITED' })
    await set(outside, { workEmail: mail(outside, 'work') })
    await set(fromSheet, { workEmail: mail(fromSheet, 'work') })
    await set(admin, {})
    await giveLogin(hasLogin.id, [])
  })

  // the queued e-mails of this file (and of its earlier runs) never stay behind: the test database is never wiped, and
  // other tests work through whatever waits in the mail queue
  afterAll(async () => {
    await prisma.mailRetry.deleteMany({ where: { subject: { startsWith: 'Your RashmiOne login' }, recipient: { endsWith: '@example.com' }, OR: [{ recipient: { startsWith: 'work.te' } }, { recipient: { startsWith: 'home.te' } }] } })
  })

  it('lists the people without a login inside the Roles & access Edit range, and where each password would go', async () => {
    const listed = await bulkLoginsService.listCandidates(access(a), { companyId: a, page: 1, pageSize: 200, withCodes: true })
    const of = (who: Who) => listed.items.find((i) => i.employeeCode === who.employeeCode)
    expect(of(work)).toMatchObject({ sendTo: 'WORK' })
    expect(of(personal)).toMatchObject({ sendTo: 'PERSONAL' })
    expect(of(noAddress)).toMatchObject({ sendTo: null })
    // someone with a login, someone who left, someone of another company: not there
    expect([of(hasLogin), of(left), of(outside)]).toEqual([undefined, undefined, undefined])
    expect(listed.withoutAddress).toBeGreaterThanOrEqual(1)
    // "all matching": only the people who can be e-mailed
    expect(listed.codes).toEqual(expect.arrayContaining([work.employeeCode, personal.employeeCode]))
    expect(listed.codes).not.toContain(noAddress.employeeCode)
    // never an address
    expect(JSON.stringify(listed)).not.toContain('@example.com')
    // limited to company B: nobody of A, whatever is asked
    expect((await bulkLoginsService.listCandidates(access(b), { companyId: a, page: 1, pageSize: 200 })).total).toBe(0)
  })

  it('gives each a login with its e-mail queued - or neither; others are left out with why, outside the range as nobody', async () => {
    const result = await bulkLoginsService.createLogins(access(a), { employeeCodes: [work, personal, noAddress, hasLogin, left, outside].map((w) => w.employeeCode).concat('NOSUCHCODE') })
    expect(result.created).toBe(2)
    expect(result.items).toEqual([
      { employeeCode: work.employeeCode, name: expect.any(String), outcome: 'CREATED', sentTo: 'WORK' },
      { employeeCode: personal.employeeCode, name: expect.any(String), outcome: 'CREATED', sentTo: 'PERSONAL' },
      { employeeCode: noAddress.employeeCode, name: expect.any(String), outcome: 'NO_ADDRESS', sentTo: null },
      { employeeCode: hasLogin.employeeCode, name: expect.any(String), outcome: 'HAS_LOGIN', sentTo: null },
      { employeeCode: left.employeeCode, name: expect.any(String), outcome: 'CANNOT_LOG_IN', sentTo: null },
      // another company's employee reads exactly as a code nobody has - never named
      { employeeCode: outside.employeeCode, name: null, outcome: 'NOBODY', sentTo: null },
      { employeeCode: 'NOSUCHCODE', name: null, outcome: 'NOBODY', sentTo: null },
    ])
    // the login: a temporary password, by the admin, with no role
    const account = await accountOf(work)
    expect(account).toMatchObject({ mustChangePassword: true, createdById: admin.id, roles: [] })
    // its e-mail waits in the queue, encrypted - and carries the very password of the login
    const [queued] = await mailTo(mail(work, 'work'))
    expect(queued).toMatchObject({ status: 'PENDING', attempts: 0 })
    const text = (JSON.parse(decrypt(queued!.messageEncrypted!)) as { text: string }).text
    expect(text).toContain(`Employee code: ${work.employeeCode}`)
    const password = /Temporary password: (\S+)/.exec(text)![1]!
    expect(await verifyPassword(password, account!.passwordHash)).toBe(true)
    // the personal address only when there is no work one
    expect(await mailTo(mail(work, 'home'))).toEqual([])
    expect(await mailTo(mail(personal, 'home'))).toHaveLength(1)
    // nobody else got a login or an e-mail
    expect([await accountOf(noAddress), await accountOf(left), await accountOf(outside)]).toEqual([null, null, null])
    expect(await mailTo(mail(outside, 'work'))).toEqual([])
    expect(await mailTo(mail(left, 'work'))).toEqual([])
    // a second time: already has a login, and no second e-mail
    expect((await bulkLoginsService.createLogins(access(a), { employeeCodes: [work.employeeCode] })).items[0]).toMatchObject({ outcome: 'HAS_LOGIN' })
    expect(await mailTo(mail(work, 'work'))).toHaveLength(1)
  })

  it('reads an Excel list of codes: who can get a login, who is left out and why - nothing is saved', async () => {
    const file = await sheetOf(['Sl', 'Emp Code', 'Name'], [
      [1, fromSheet.employeeCode, 'Someone'],
      [2, fromSheet.employeeCode, 'Someone'],
      [3, noAddress.employeeCode, 'Someone'],
      [4, hasLogin.employeeCode, 'Someone'],
      [5, outside.employeeCode, 'Someone'],
      [6, null, 'Total'],
    ])
    const read = await bulkLoginsService.sheetRead({ file })
    expect(read.columns.map((c) => c.suggested)).toEqual([null, 'EMPLOYEE_CODE', 'EMPLOYEE_NAME'])
    const checked = await bulkLoginsService.sheetCheck(access(a), { file, codeColumn: 1, nameColumn: 2 })
    expect(checked).toMatchObject({ fileProblems: [], counts: { ready: 1, skipped: 5, problems: 0 }, readyCodes: [fromSheet.employeeCode] })
    const note = (rowNumber: number) => checked.items.find((i) => i.rowNumber === rowNumber)
    expect(note(3)).toMatchObject({ outcome: 'SKIPPED', note: expect.stringContaining('The same employee as row 2') })
    expect(note(4)).toMatchObject({ employee: { employeeCode: noAddress.employeeCode }, note: expect.stringContaining('No work or personal e-mail') })
    expect(note(5)).toMatchObject({ note: 'Already has a login' })
    // another company's employee: as nobody, not named
    expect(note(6)).toMatchObject({ employee: null, note: expect.stringContaining('No employee with this code') })
    expect(note(7)).toMatchObject({ note: 'No employee code in this row' })
    expect(await accountOf(fromSheet)).toBeNull()
    // limited to company B: the same sheet finds nobody of A - only B's own employee
    expect((await bulkLoginsService.sheetCheck(access(b), { file, codeColumn: 1 })).readyCodes).toEqual([outside.employeeCode])
  })
})
