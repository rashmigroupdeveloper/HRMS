import ExcelJS from 'exceljs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { encrypt, fingerprint } from '#core/crypto/encryption'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService, salaryComponentsService, salaryStructuresService } from '#modules/organization'
import { changeHistoryService } from '#modules/change-history'
import { payrollService } from '#modules/payroll'
import { today } from '#shared/utils/dates'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as depositsService from '../src/modules/payroll/deposits/deposits.service.js'
import * as paymentsService from '../src/modules/payroll/payments/payments.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import { taxYearOf } from '../src/modules/payroll/deductions/deductions.service.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import * as statutoryService from '../src/modules/payroll/statutory/statutory.service.js'
import * as taxDeclarationsService from '../src/modules/payroll/tax-declarations/tax-declarations.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// The tax year, part 1 (payroll stage 7, approved by the user 2026-12-04): the regime of each tax year chosen in the
// period HR opens, what employees declare (typed claims, rent with the landlord's PAN), HR entering it for them, and the
// pay run and the tax sheet counting it. Whole-company Payroll scope by the employee's company; nobody handles their own
// in the role portal. The declaration APIs work on the current tax year (claim heads kept to that one year, found or made
// once in the never-wiped test database); the pay run is of June 2115 with made-up rates and the made-up State ZW.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const day = (year: number, month: number, date = 1) => new Date(Date.UTC(year, month - 1, date))
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)
const landlord = { landlordName: 'Made-up Landlord', landlordAddress: '1 Test Street, Testpur' }
// The rows of a sheet of a TDS export by its column headings (null: no such sheet) - each sheet's own name must say that
// it is not the official file
async function sheetsOf(file: File) {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await file.arrayBuffer())
  expect(book.worksheets.map((sheet) => sheet.name).filter((name) => !name.startsWith('Review notes') && !name.endsWith('(not official)'))).toEqual([])
  return (name: string) => {
    const sheet = book.getWorksheet(`${name} (not official)`)
    if (!sheet) return null
    const headings = (sheet.getRow(1).values as unknown[]).slice(1).map(String)
    const rows: Record<string, unknown>[] = []
    sheet.eachRow((row, n) => void (n > 1 && rows.push(Object.fromEntries(headings.map((heading, i) => [heading, row.getCell(i + 1).value])))))
    return rows
  }
}
// a made-up PAN, different each run (one number belongs to one person in the never-wiped test database)
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const madeUpPan = () => `${letters(3)}P${letters(1)}${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}${letters(1)}`

describe('Payroll stage 7: the tax year - regime, declarations, the old regime', () => {
  // the current tax year (the one today is in), the one before, and its months
  const current = taxYearOf(today())
  const lastYear = day(current.getUTCFullYear() - 1, 4)
  const nextYear = day(current.getUTCFullYear() + 1, 4)
  const monthOf = (i: number) => new Date(Date.UTC(current.getUTCFullYear(), 3 + i, 1))
  const yearEnd = day(current.getUTCFullYear() + 1, 3, 31)
  const y2115 = day(2115, 4)

  let a: number, b: number
  let e1: number, e2: number, joiner: number
  let e1Code: string, e2Code: string, xCode: string
  let investments: number, payrollOnly: number
  // the pay run of June 2115
  let p: number, q: number, june: number
  // a consultant in the same run: their TDS is typed, and deposited with another challan (part 3)
  let consultant: number

  const payroll = (companyId: number, level: 'READ' | 'WRITE' = 'WRITE', employeeId = 0) =>
    userWith({ id: employeeId, employeeCode: 'PAYTEST' }, [{ access: { PAYROLL: level, SALARY: 'READ' }, rows: [row(companyId, null, null, level)] }])
  // Payroll without Salary View: sees the declarations, never the tax sheet
  const payrollAlone = (companyId: number) => userWith({ id: 0, employeeCode: 'PAYONLY' }, [{ access: { PAYROLL: 'READ' }, rows: [row(companyId, null, null, 'READ')] }])
  const self = (employeeId: number) => userWith({ id: employeeId, employeeCode: 'SELF' }, [])
  const codeOf = async (id: number) => (await prisma.employee.findUniqueOrThrow({ where: { id }, select: { employeeCode: true } })).employeeCode

  // a claim head kept to one tax year - found or made once (the test database is never wiped)
  const headOf = async (year: Date, name: string, data: { kind: 'AMOUNT' | 'HOUSE_RENT' | 'PAYROLL_ONLY'; yearlyLimit: number | null; payrollRole: 'PF_EMPLOYEE' | 'PROFESSIONAL_TAX' | null }) => {
    const found =
      data.kind === 'HOUSE_RENT'
        ? await prisma.taxClaimHead.findFirst({ where: { kind: 'HOUSE_RENT', fromTaxYear: { lte: year }, OR: [{ toTaxYear: null }, { toTaxYear: { gte: year } }] }, select: { id: true } })
        : await prisma.taxClaimHead.findFirst({ where: { name, fromTaxYear: year }, select: { id: true } })
    return found?.id ?? (await statutoryService.saveClaimHead(admin, { name, ...data, newRegimeToo: false, reference: 'made up for tests', help: null, fromTaxYear: year, toTaxYear: year })).id
  }

  beforeAll(async () => {
    const [ca, cb] = [await createCompany(), await createCompany()]
    a = ca.id
    b = cb.id
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0055555', esicEmployerCode: '55667788990011223' }, 0)
    const [plantA, plantB] = [(await createPlant(a)).id, (await createPlant(b)).id]
    ;[e1, e2, joiner] = (await Promise.all([createEmployee({ companyId: a, plantId: plantA }), createEmployee({ companyId: a, plantId: plantA }), createEmployee({ companyId: a, plantId: plantA })])).map((e) => e.id) as [number, number, number]
    const x = await createEmployee({ companyId: b, plantId: plantB })
    ;[e1Code, e2Code, xCode] = [await codeOf(e1), await codeOf(e2), x.employeeCode]
    // joined today: a joiner of the current tax year
    await prisma.employee.update({ where: { id: joiner }, data: { dateOfJoining: today() } })

    investments = await headOf(current, 'Test investments', { kind: 'AMOUNT', yearlyLimit: 100000, payrollRole: 'PF_EMPLOYEE' })
    payrollOnly = await headOf(current, 'Test professional tax paid', { kind: 'PAYROLL_ONLY', yearlyLimit: null, payrollRole: 'PROFESSIONAL_TAX' })
    await headOf(current, 'Test house rent', { kind: 'HOUSE_RENT', yearlyLimit: null, payrollRole: null })
    // the current tax year's figures (made up): above 1,00,000 of rent a year the landlord's PAN is needed; the house-rent
    // percentages; the old regime's standard deduction, rebate and slabs - without them the old regime cannot be chosen
    // and rent cannot be declared. The next tax year has no old-regime slabs.
    const figures = { TAX_RENT_PAN_ABOVE: 100000, TAX_RENT_LISTED_CITY_PERCENT: 50, TAX_RENT_OTHER_CITY_PERCENT: 40, TAX_RENT_OVER_SALARY_PERCENT: 10, TAX_OLD_STANDARD_DEDUCTION: 30000, TAX_OLD_REBATE_INCOME_LIMIT: 250000, TAX_OLD_REBATE_MAX: 5000 } as const
    for (const [parameter, value] of Object.entries(figures) as [keyof typeof figures, number][]) {
      await prisma.statutoryRate.upsert({
        where: { parameter_effectiveFrom: { parameter, effectiveFrom: current } },
        create: { parameter, effectiveFrom: current, value, reference: 'made up for tests', ...by },
        update: { value },
      })
    }
    await prisma.taxYearSetting.updateMany({ where: { taxYearFrom: current }, data: { proofFrom: null, proofTo: null } })
    await prisma.incomeTaxSlab.deleteMany({ where: { regime: 'OLD', taxYearFrom: { in: [current, nextYear] } } })
    await prisma.incomeTaxSlab.create({ data: { regime: 'OLD', taxYearFrom: current, incomeFrom: 0, ratePercent: 10, reference: 'made up for tests', ...by } })

    // --- the pay run of June 2115: Basic 30,000 (PF wage, the "salary" of the rent rule) + HRA 20,000 ---
    // (no-PAN floor rate kept at 0 in this 2115 fixture so q without PAN still exercises regular 10% marginal relief & empty PAN export)
    await madeUpSettings(2115, 'ZW', { taxRatePercent: 10, rates: { TAX_NO_PAN_MIN_RATE: 0 } })
    const roles = await roleComponents()
    // made-up old-regime slabs: nothing up to 2 lakh, 10% above
    await prisma.incomeTaxSlab.deleteMany({ where: { regime: 'OLD', taxYearFrom: y2115 } })
    await prisma.incomeTaxSlab.createMany({
      data: [
        { regime: 'OLD', taxYearFrom: y2115, incomeFrom: 0, incomeTo: 200000, ratePercent: 0, reference: 'made up for tests', ...by },
        { regime: 'OLD', taxYearFrom: y2115, incomeFrom: 200000, ratePercent: 10, reference: 'made up for tests', ...by },
      ],
    })
    const investments2115 = await headOf(y2115, 'Test investments', { kind: 'AMOUNT', yearlyLimit: 100000, payrollRole: 'PF_EMPLOYEE' })
    const rent2115 = await headOf(y2115, 'Test house rent', { kind: 'HOUSE_RENT', yearlyLimit: null, payrollRole: null })
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    const basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 10, pfWage: true, taxRole: 'HOUSE_RENT_SALARY' }, SYSTEM_ACTOR)).id
    const hra = (await salaryComponentsService.createSalaryComponent({ name: `HRA ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 20, taxRole: 'HOUSE_RENT_ALLOWANCE' }, SYSTEM_ACTOR)).id
    const setup = await payrollService.getSetup(admin, { payMonth: day(2115, 6) })
    const location = await workLocationIn('ZW')
    const make = async () => {
      const e = await createEmployee({ companyId: a, plantId: plantA })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: day(2080, 1), gender: 'MALE' } })
      await prisma.$transaction((tx) =>
        employeesService.saveSalary(
          e.id,
          { salaryStructureId: null, effectiveFrom: day(2026, 1), annualCtc: 600000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 30000 }, { salaryComponentId: hra, monthlyAmount: 20000 }] },
          false,
          SYSTEM_ACTOR,
          tx,
        ),
      )
      await prisma.employeeStatutory.create({ data: { employeeId: e.id, pfApplicable: true, ...by } })
      await placeAt(e.id, location.id)
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(setup.attendanceFrom, setup.attendanceTo) }, (_, i) => ({ employeeId: e.id, date: addDays(setup.attendanceFrom, i), status: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, autoStatus: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })),
      })
      return e.id
    }
    p = await make()
    q = await make()
    // p: the old regime for 2115-16, 60,000 of investments, 20,000 of rent a month in a listed city all year
    await prisma.taxRegimeChoice.create({ data: { employeeId: p, taxYearFrom: y2115, regime: 'OLD', ...by } })
    await prisma.taxClaim.create({ data: { employeeId: p, taxYearFrom: y2115, headId: investments2115, description: 'Made-up premium', amount: 60000, ...by } })
    await prisma.taxRentClaim.create({ data: { employeeId: p, taxYearFrom: y2115, headId: rent2115, fromMonth: y2115, toMonth: day(2116, 3), monthlyRent: 20000, inListedCity: true, ...landlord, ...by } })
    consultant = await make()
    await prisma.employeeStatutory.delete({ where: { employeeId: consultant } })
    await prisma.employeeJobRecord.updateMany({ where: { employeeId: consultant }, data: { employmentType: 'CONSULTANT' } })
    await prisma.employee.update({ where: { id: consultant }, data: { employmentType: 'CONSULTANT' } })
    june = (await payrollService.createRun(payroll(a), { companyId: a, payMonth: day(2115, 6), expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })).id
    const consultantInRun = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: june, employeeId: consultant }, select: { id: true } })
    await inputsService.createInput(payroll(a), { runId: june, personId: consultantInRun.id, salaryComponentId: roles.get('INCOME_TAX')!, amount: 2500, note: 'Made-up TDS on fees' })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
  afterAll(() => prisma.$disconnect())

  it('the claim heads are for every company: set up with Payroll Edit for all of them, by the rules of their kind', async () => {
    const head = { name: `Throwaway ${Math.random().toString(36).slice(2, 8)}`, kind: 'AMOUNT' as const, yearlyLimit: 5000, payrollRole: null, newRegimeToo: false, reference: 'made up for tests', help: null, fromTaxYear: current, toTaxYear: current }
    await expect(statutoryService.saveClaimHead(payroll(a), head)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(statutoryService.saveClaimHead(admin, { ...head, kind: 'PAYROLL_ONLY' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(statutoryService.saveClaimHead(admin, { ...head, payrollRole: 'INCOME_TAX' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(statutoryService.saveClaimHead(admin, { ...head, kind: 'HOUSE_RENT', payrollRole: 'PF_EMPLOYEE' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    // one house-rent head in a tax year
    await expect(statutoryService.saveClaimHead(admin, { ...head, kind: 'HOUSE_RENT' })).rejects.toMatchObject({ code: 'CONFLICT' })
    const { id } = await statutoryService.saveClaimHead(admin, head)
    await statutoryService.saveClaimHead(admin, { ...head, id, yearlyLimit: 7500 })
    const listed = await statutoryService.listSettings(payroll(a, 'READ'))
    expect(listed.claimHeads.find((h) => h.id === id)).toMatchObject({ yearlyLimit: 7500, kind: 'AMOUNT' })
    expect(listed.canChange).toBe(false)
    await expect(statutoryService.deleteClaimHead(payroll(a), { id })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await statutoryService.deleteClaimHead(admin, { id })
    expect(await prisma.taxClaimHead.findUnique({ where: { id } })).toBeNull()
  })

  it('the regime is chosen in the period HR opens (a joiner for some days); HR sets it with a reason, never their own', async () => {
    const period = (to: Date, joinerChoiceDays: number) => ({ taxYearFrom: current, regimeChoiceFrom: day(current.getUTCFullYear(), 1), regimeChoiceTo: to, joinerChoiceDays })
    await expect(taxDeclarationsService.saveYearSetting(payroll(a), period(yearEnd, 0))).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(taxDeclarationsService.saveYearSetting(admin, { ...period(yearEnd, 0), regimeChoiceTo: addDays(yearEnd, 1) })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    // the period was in January, before the tax year: closed for everyone, no days for joiners
    await taxDeclarationsService.saveYearSetting(admin, period(day(current.getUTCFullYear(), 1, 31), 0))
    expect(await taxDeclarationsService.mine(self(e1), {})).toMatchObject({ taxYearFrom: current, regime: 'NEW', regimeChoice: null, choice: { open: false }, canDeclare: true, ready: { oldRegime: true, rent: true } })
    await expect(taxDeclarationsService.chooseRegime(self(e1), { taxYearFrom: current, regime: 'OLD' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // ten days for someone who joins in the tax year
    await taxDeclarationsService.saveYearSetting(admin, period(day(current.getUTCFullYear(), 1, 31), 10))
    expect(await taxDeclarationsService.chooseRegime(self(joiner), { taxYearFrom: current, regime: 'OLD' })).toMatchObject({ regime: 'OLD', choice: { open: true, asJoiner: true }, regimeChoice: { byEmployee: true, note: null } })
    await expect(taxDeclarationsService.chooseRegime(self(e1), { taxYearFrom: current, regime: 'OLD' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // HR opens the period: chosen, and changed again inside it
    await taxDeclarationsService.saveYearSetting(admin, period(yearEnd, 10))
    expect(await taxDeclarationsService.chooseRegime(self(e1), { taxYearFrom: current, regime: 'OLD' })).toMatchObject({ regime: 'OLD', choice: { open: true, asJoiner: false } })
    expect(await taxDeclarationsService.chooseRegime(self(e1), { taxYearFrom: current, regime: 'NEW' })).toMatchObject({ regime: 'NEW', regimeChoice: { byEmployee: true } })
    await expect(taxDeclarationsService.chooseRegime(self(e1), { taxYearFrom: lastYear, regime: 'OLD' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // HR, with a reason: Payroll Edit over the employee's whole company, never their own
    const set = { employeeCode: e1Code, taxYearFrom: current, regime: 'OLD' as const, note: 'Paper form, made up' }
    await expect(taxDeclarationsService.setRegime(payroll(b), set)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(taxDeclarationsService.setRegime(payroll(a, 'READ'), set)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(taxDeclarationsService.setRegime(payroll(a, 'WRITE', e1), set)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await taxDeclarationsService.setRegime(payroll(a), set)).toMatchObject({ regime: 'OLD', regimeChoice: { byEmployee: false, note: 'Paper form, made up' } })
    expect((await taxDeclarationsService.mine(self(e1), {})).regime).toBe('OLD')

    // never a choice that would only hold the pay: the old regime is refused while its figures of the tax year are missing
    // (the next tax year has no old-regime slabs yet) - for the employee's view and for HR
    expect(await taxDeclarationsService.mine(self(e1), { taxYearFrom: nextYear })).toMatchObject({ canDeclare: true, ready: { oldRegime: false } })
    await expect(taxDeclarationsService.setRegime(payroll(a), { ...set, taxYearFrom: nextYear })).rejects.toThrow('the old-regime slabs')
    expect(await prisma.taxRegimeChoice.findUnique({ where: { employeeId_taxYearFrom: { employeeId: e1, taxYearFrom: nextYear } } })).toBeNull()
    expect(await taxDeclarationsService.setRegime(payroll(a), { ...set, taxYearFrom: nextYear, regime: 'NEW' })).toMatchObject({ regime: 'NEW' })

    // HR may still correct the tax year just ended (its March pay is worked out in April) - the employee not, and nothing older
    expect(await taxDeclarationsService.setRegime(payroll(a), { ...set, taxYearFrom: lastYear, regime: 'NEW' })).toMatchObject({ regime: 'NEW', canDeclare: false, canEdit: true })
    await expect(taxDeclarationsService.setRegime(payroll(a), { ...set, taxYearFrom: day(current.getUTCFullYear() - 2, 4), regime: 'NEW' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it("an employee declares claims and rent; the landlord's PAN is kept secret; only the lines that changed are written", async () => {
    const rent = (toMonth: Date, monthlyRent: number) => ({ fromMonth: current, toMonth, monthlyRent, inListedCity: false, ...landlord })
    const claims = [
      { headId: investments, description: 'LIC premium', amount: 40000 },
      { headId: investments, description: 'PPF', amount: 60000 },
    ]
    // rent is not declared while the rule's figures are missing - it would only hold the pay (claims alone are fine)
    const over = { parameter: 'TAX_RENT_OVER_SALARY_PERCENT' as const, effectiveFrom: current }
    await prisma.statutoryRate.delete({ where: { parameter_effectiveFrom: over } })
    try {
      expect((await taxDeclarationsService.mine(self(e2), {})).ready).toEqual({ oldRegime: true, rent: false })
      await expect(taxDeclarationsService.saveMine(self(e1), { verified: true, taxYearFrom: current, claims, rents: [rent(monthOf(5), 8000)] })).rejects.toThrow('house-rent figures')
      await expect(taxDeclarationsService.save(payroll(a), { verified: true, employeeCode: e1Code, taxYearFrom: current, claims: [], rents: [rent(monthOf(5), 8000)] })).rejects.toThrow('the share of salary the rent must be above')
    } finally {
      await prisma.statutoryRate.create({ data: { ...over, value: 10, reference: 'made up for tests', ...by } })
    }
    expect(await prisma.taxRentClaim.count({ where: { employeeId: e1 } })).toBe(0)

    // six months at 8,000: 48,000 a year, below the PAN limit
    const first = await taxDeclarationsService.saveMine(self(e1), { verified: true, taxYearFrom: current, claims, rents: [rent(monthOf(5), 8000)] })
    expect(first.claims.map((c) => [c.description, c.amount])).toEqual([['LIC premium', 40000], ['PPF', 60000]])
    expect(first.rents).toMatchObject([{ monthlyRent: 8000, landlordPanLast4: null }])
    expect(first).toMatchObject({ landlordPanAbove: 100000, canDeclare: true })
    expect(first.heads.map((h) => h.id)).toEqual(expect.arrayContaining([investments, payrollOnly]))
    const kept = first.claims.map((c) => ({ id: c.id, headId: c.headId, description: c.description, amount: c.amount }))

    // the whole year at 12,000 = 1,44,000: the landlord's PAN is needed
    const yearly = { id: first.rents[0]!.id, ...rent(monthOf(11), 12000) }
    await expect(taxDeclarationsService.saveMine(self(e1), { verified: true, taxYearFrom: current, claims: kept, rents: [yearly] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const withPan = await taxDeclarationsService.saveMine(self(e1), { verified: true, taxYearFrom: current, claims: kept, rents: [{ ...yearly, landlordPan: 'ABCDE1234F' }] })
    expect(withPan.rents).toMatchObject([{ id: yearly.id, monthlyRent: 12000, landlordPanLast4: '234F' }])
    expect(JSON.stringify(withPan)).not.toContain('ABCDE1234F')
    const stored = await prisma.taxRentClaim.findUniqueOrThrow({ where: { id: yearly.id }, select: { landlordPanEncrypted: true } })
    expect(stored.landlordPanEncrypted).toBeTruthy()
    expect(stored.landlordPanEncrypted).not.toContain('ABCDE1234F')

    // saved again: the PAN left out stays; one line changed, one removed - the untouched rent row is not written again
    const before = await prisma.taxRentClaim.findUniqueOrThrow({ where: { id: yearly.id }, select: { updatedAt: true } })
    const again = await taxDeclarationsService.saveMine(self(e1), { verified: true, taxYearFrom: current, claims: [{ ...kept[0]!, amount: 45000 }], rents: [yearly] })
    expect(again.claims).toMatchObject([{ id: kept[0]!.id, headId: investments, description: 'LIC premium', amount: 45000 }])
    expect(again.claims).toHaveLength(1)
    const lines = again.claims.map((c) => ({ id: c.id, headId: c.headId, description: c.description, amount: c.amount }))
    expect(again.rents).toMatchObject([{ landlordPanLast4: '234F' }])
    expect((await prisma.taxRentClaim.findUniqueOrThrow({ where: { id: yearly.id }, select: { updatedAt: true } })).updatedAt).toEqual(before.updatedAt)
    // removing the PAN while the rent is above the limit is refused
    await expect(taxDeclarationsService.saveMine(self(e1), { verified: true, taxYearFrom: current, claims: lines, rents: [{ ...yearly, landlordPan: null }] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // what cannot be declared
    const mine = { verified: true as const, taxYearFrom: current, claims: lines, rents: [yearly] }
    await expect(taxDeclarationsService.saveMine(self(e1), { ...mine, claims: [{ headId: payrollOnly, description: 'Typed', amount: 100 }] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(taxDeclarationsService.saveMine(self(e1), { ...mine, rents: [yearly, rent(monthOf(3), 5000)] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(taxDeclarationsService.saveMine(self(e1), { ...mine, taxYearFrom: lastYear, rents: [] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    // a line of someone else's declaration is never touched
    await expect(taxDeclarationsService.saveMine(self(e2), { verified: true, taxYearFrom: current, claims: lines, rents: [] })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await taxDeclarationsService.mine(self(e1), {})).claims).toEqual(again.claims)
    expect((await taxDeclarationsService.mine(self(e2), {})).claims).toEqual([])
  })

  it('HR with Payroll over the whole company sees and enters declarations; another company sees nothing; the sheet needs Salary View', async () => {
    const view = await taxDeclarationsService.get(payroll(a), { employeeCode: e1Code, taxYearFrom: current })
    expect(view).toMatchObject({ employee: { employeeCode: e1Code }, regime: 'OLD', canEdit: true, sheetHidden: false })
    expect(view.claims).toMatchObject([{ description: 'LIC premium', amount: 45000 }])
    expect(view.sheets).not.toBeNull()
    // Payroll alone: the declaration, never the tax sheet (salary figures)
    const alone = await taxDeclarationsService.get(payrollAlone(a), { employeeCode: e1Code, taxYearFrom: current })
    expect(alone).toMatchObject({ sheets: null, sheetHidden: true, canEdit: false })
    expect(alone.claims).toHaveLength(1)
    await expect(taxDeclarationsService.get(payroll(b), { employeeCode: e1Code, taxYearFrom: current })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // one's own, with a role active: read, never changed there
    expect(await taxDeclarationsService.get(payroll(a, 'WRITE', e1), { employeeCode: e1Code, taxYearFrom: current })).toMatchObject({ canEdit: false })

    const all = { companyId: a, taxYearFrom: current, page: 1, pageSize: 200 }
    const listed = await taxDeclarationsService.list(payroll(a), all)
    expect(listed.items.find((i) => i.employeeCode === e1Code)).toMatchObject({ regime: 'OLD', regimeChosen: true, claimLines: 1, claimed: 45000, rent: 144000, own: false })
    expect(listed.items.find((i) => i.employeeCode === e2Code)).toMatchObject({ regime: 'NEW', regimeChosen: false, claimLines: 0, claimed: 0, rent: 0, changedAt: null })
    expect(listed).toMatchObject({ canEdit: true, canChangeSetting: false, setting: { joinerChoiceDays: 10 } })
    expect(listed.items.map((i) => i.employeeCode)).not.toContain(xCode)
    expect((await taxDeclarationsService.list(payroll(a), { ...all, declared: true })).items.map((i) => i.employeeCode)).toEqual([e1Code])
    expect((await taxDeclarationsService.list(payroll(a), { ...all, regime: 'OLD' })).items.map((i) => i.employeeCode).sort()).toEqual([e1Code, await codeOf(joiner)].sort())
    expect((await taxDeclarationsService.list(payroll(a), { ...all, regime: 'NEW', search: e2Code })).items.map((i) => i.employeeCode)).toEqual([e2Code])
    // another company's Payroll: not this company's list, and none of its people in their own
    await expect(taxDeclarationsService.list(payroll(b), all)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const theirs = (await taxDeclarationsService.list(payroll(b), { ...all, companyId: b })).items.map((i) => i.employeeCode)
    expect(theirs).toContain(xCode)
    expect(theirs).not.toContain(e1Code)

    // a paper form entered for an employee; never one's own, never another company's
    const form = { verified: true as const, employeeCode: e2Code, taxYearFrom: current, claims: [{ headId: investments, description: 'From the paper form', amount: 20000 }], rents: [] }
    await expect(taxDeclarationsService.save(payroll(b), form)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(taxDeclarationsService.save(payroll(a, 'READ'), form)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(taxDeclarationsService.save(payroll(a, 'WRITE', e2), form)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect((await taxDeclarationsService.save(payroll(a), form)).claims).toMatchObject([{ description: 'From the paper form', amount: 20000 }])
    expect((await taxDeclarationsService.mine(self(e2), {})).claims).toMatchObject([{ amount: 20000 }])
    // ... also for the tax year just ended, which the employee can no longer change
    expect(await taxDeclarationsService.save(payroll(a), { verified: true, employeeCode: e2Code, taxYearFrom: lastYear, claims: [], rents: [] })).toMatchObject({ canEdit: true, canDeclare: false })
    await expect(taxDeclarationsService.saveMine(self(e2), { verified: true, taxYearFrom: lastYear, claims: [], rents: [] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    // the change history shows what was declared only with Payroll over the whole company - never to someone with Change
    // history alone, or with Payroll for one plant; the landlord's PAN is a secret for everyone
    const plantOfE1 = (await prisma.employee.findUniqueOrThrow({ where: { id: e1 }, select: { plantId: true } })).plantId
    const history = async (access: Record<string, 'READ'>, rows = [row(a, null, null, 'READ')]) =>
      (await changeHistoryService.listChangeHistory(userWith({ id: 0, employeeCode: 'AUDIT' }, [{ access: { CHANGE_HISTORY: 'READ', ...access }, rows }]), { employeeCode: e1Code, page: 1, pageSize: 200 })).items.filter((i) => i.model === 'TaxClaim' || i.model === 'TaxRentClaim' || i.model === 'TaxRegimeChoice')
    const values = (items: Awaited<ReturnType<typeof history>>) => items.flatMap((i) => i.changes.flatMap((c) => [c.before, c.after])).filter((v) => v !== null)
    const audit = await history({})
    expect(audit.map((i) => i.model)).toEqual(expect.arrayContaining(['TaxClaim', 'TaxRentClaim', 'TaxRegimeChoice']))
    expect(values(audit).every((v) => v === '(hidden)')).toBe(true)
    expect(values(await history({ PAYROLL: 'READ' }, [row(a, plantOfE1, null, 'READ')])).every((v) => v === '(hidden)')).toBe(true)
    const withPayroll = values(await history({ PAYROLL: 'READ' }))
    expect(withPayroll).toEqual(expect.arrayContaining(['LIC premium', 'Made-up Landlord', '(secret)']))
    expect(withPayroll).not.toContain('(hidden)')
    expect(JSON.stringify(withPayroll)).not.toContain('ABCDE1234F')

    // a head people declared under keeps its kind and its tax years, and is ended, not deleted
    const head = { id: investments, name: 'Test investments', kind: 'AMOUNT' as const, yearlyLimit: 100000, payrollRole: 'PF_EMPLOYEE' as const, newRegimeToo: false, reference: 'made up for tests', help: null, fromTaxYear: current, toTaxYear: current }
    await expect(statutoryService.saveClaimHead(admin, { ...head, kind: 'PAYROLL_ONLY' })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(statutoryService.saveClaimHead(admin, { ...head, fromTaxYear: lastYear, toTaxYear: lastYear })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(statutoryService.deleteClaimHead(admin, { id: investments })).rejects.toMatchObject({ code: 'CONFLICT' })
    await statutoryService.saveClaimHead(admin, { ...head, help: 'Made-up help text' })
  })

  it('proofs: attached in the proof period (the declaration is locked), reviewed by HR line by line - after the period only what was accepted counts', async () => {
    const pdf = (name: string) => new File([Buffer.from('%PDF-1.4 made up for tests')], name, { type: 'application/pdf' })
    const mine = () => taxDeclarationsService.mine(self(e1), {})
    const counts = async (employeeId: number) => (await taxDeclarationsService.declarationsFor([employeeId], current)).get(employeeId)
    const before = await mine()
    const [claim, rent] = [before.claims[0]!, before.rents[0]!]
    expect(before).toMatchObject({ proof: { from: null, locked: false, open: false, due: false }, claims: [{ amount: 45000, review: { status: 'PENDING', acceptedAmount: null }, proofs: [] }] })
    // no proof period yet: nothing is attached by the employee
    await expect(taxDeclarationsService.uploadProof(self(e1), { claimId: claim.id, file: pdf('lic.pdf') })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // HR opens the proof period (with Payroll Edit for every company): the employee's declaration is locked, HR's is not
    const period = { taxYearFrom: current, regimeChoiceFrom: day(current.getUTCFullYear(), 1), regimeChoiceTo: yearEnd, joinerChoiceDays: 10 }
    await expect(taxDeclarationsService.saveYearSetting(payroll(a), { ...period, proofFrom: current, proofTo: yearEnd })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(taxDeclarationsService.saveYearSetting(admin, { ...period, proofFrom: lastYear, proofTo: yearEnd })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await taxDeclarationsService.saveYearSetting(admin, { ...period, proofFrom: current, proofTo: yearEnd })).toMatchObject({ proofFrom: current, proofTo: yearEnd })
    try {
      expect((await mine()).proof).toMatchObject({ locked: true, open: true, due: false })
      const same = { verified: true as const, taxYearFrom: current, claims: [{ id: claim.id, headId: claim.headId, description: claim.description, amount: claim.amount }], rents: [{ id: rent.id, fromMonth: rent.fromMonth, toMonth: rent.toMonth, monthlyRent: rent.monthlyRent, inListedCity: rent.inListedCity, landlordName: rent.landlordName, landlordAddress: rent.landlordAddress }] }
      await expect(taxDeclarationsService.saveMine(self(e1), same)).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await taxDeclarationsService.save(payroll(a), { employeeCode: e1Code, ...same })

      // the employee attaches a proof to their own line - a real PDF / JPG / PNG, never someone else's line
      const withProof = await taxDeclarationsService.uploadProof(self(e1), { claimId: claim.id, file: pdf('lic receipt.pdf') })
      expect(withProof.claims[0]!.proofs).toMatchObject([{ fileName: 'lic receipt.pdf', mimeType: 'application/pdf' }])
      const proofId = withProof.claims[0]!.proofs[0]!.id
      expect((await prisma.taxProof.findUniqueOrThrow({ where: { id: proofId }, select: { storageKey: true } })).storageKey).toMatch(new RegExp(`^employees/${e1Code.toLowerCase()}/tax_proof-\\d{4}-\\d{2}/`, 'i'))
      await expect(taxDeclarationsService.uploadProof(self(e1), { claimId: claim.id, file: new File([Buffer.from('just text')], 'note.pdf') })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
      await expect(taxDeclarationsService.uploadProof(self(e2), { claimId: claim.id, file: pdf('x.pdf') })).rejects.toMatchObject({ code: 'NOT_FOUND' })
      // HR for an employee (a paper proof): Payroll Edit over the whole company, never their own
      await expect(taxDeclarationsService.uploadProof(payroll(b), { employeeCode: e1Code, rentClaimId: rent.id, file: pdf('x.pdf') })).rejects.toMatchObject({ code: 'NOT_FOUND' })
      await expect(taxDeclarationsService.uploadProof(payroll(a, 'READ'), { employeeCode: e1Code, rentClaimId: rent.id, file: pdf('x.pdf') })).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await expect(taxDeclarationsService.uploadProof(payroll(a, 'WRITE', e1), { employeeCode: e1Code, rentClaimId: rent.id, file: pdf('x.pdf') })).rejects.toMatchObject({ code: 'FORBIDDEN' })
      const byHr = await taxDeclarationsService.uploadProof(payroll(a), { employeeCode: e1Code, rentClaimId: rent.id, file: pdf('rent receipts.pdf') })
      expect(byHr.rents[0]!.proofs).toMatchObject([{ fileName: 'rent receipts.pdf' }])

      // the file: its owner, or Payroll over the owner's whole company - nobody else
      expect((await taxDeclarationsService.downloadProof(self(e1), { id: proofId })).name).toBe('lic receipt.pdf')
      expect((await taxDeclarationsService.downloadProof(payroll(a, 'READ'), { id: proofId })).size).toBeGreaterThan(0)
      await expect(taxDeclarationsService.downloadProof(payroll(b), { id: proofId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
      await expect(taxDeclarationsService.downloadProof(self(e2), { id: proofId })).rejects.toMatchObject({ code: 'NOT_FOUND' })

      // HR reviews line by line: in full, in part (less than declared, with the reason) or rejected (with the reason)
      const partly = { employeeCode: e1Code, taxYearFrom: current, claims: [{ id: claim.id, status: 'PARTLY' as const, acceptedAmount: 30000, note: 'Receipt shows 30,000 (made up)' }], rents: [{ id: rent.id, status: 'ACCEPTED' as const }] }
      await expect(taxDeclarationsService.review(payroll(b), partly)).rejects.toMatchObject({ code: 'NOT_FOUND' })
      await expect(taxDeclarationsService.review(payroll(a, 'READ'), partly)).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await expect(taxDeclarationsService.review(payroll(a, 'WRITE', e1), partly)).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await expect(taxDeclarationsService.review(payroll(a), { ...partly, claims: [{ ...partly.claims[0]!, acceptedAmount: 45000 }] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
      const reviewed = await taxDeclarationsService.review(payroll(a), partly)
      expect(reviewed.claims[0]!.review).toMatchObject({ status: 'PARTLY', acceptedAmount: 30000, note: 'Receipt shows 30,000 (made up)' })
      expect(reviewed.rents[0]!.review).toMatchObject({ status: 'ACCEPTED', acceptedAmount: 12000, note: null })
      const all = { companyId: a, taxYearFrom: current, page: 1, pageSize: 200 }
      const people = await taxDeclarationsService.list(payroll(a), all)
      expect(people.items.find((i) => i.employeeCode === e1Code)).toMatchObject({ toReview: 0 })
      expect(people.items.find((i) => i.employeeCode === e2Code)).toMatchObject({ toReview: 1 })
      expect(people.proof).toMatchObject({ open: true, due: false })
      expect((await taxDeclarationsService.list(payroll(a), { ...all, toReview: true })).items.map((i) => i.employeeCode)).toEqual([e2Code])

      // a reviewed line keeps its proofs from the employee; another proof from them sends it back for review
      await expect(taxDeclarationsService.deleteProof(self(e1), { id: proofId })).rejects.toMatchObject({ code: 'CONFLICT' })
      await expect(taxDeclarationsService.deleteProof(payroll(b), { id: proofId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
      const again = await taxDeclarationsService.uploadProof(self(e1), { claimId: claim.id, file: pdf('second receipt.pdf') })
      expect(again.claims[0]).toMatchObject({ review: { status: 'PENDING', acceptedAmount: null, note: null } })
      expect(again.claims[0]!.proofs).toHaveLength(2)
      await taxDeclarationsService.deleteProof(self(e1), { id: again.claims[0]!.proofs[1]!.id })
      await taxDeclarationsService.review(payroll(a), partly)

      // until the period's last day what was declared still counts as typed
      expect(await counts(e1)).toMatchObject({ regime: 'OLD', claims: [{ headId: investments, amount: 45000 }], rents: [{ monthlyRent: 12000 }] })
      // ... after it only what HR accepted: 30,000 of the claim; nothing of e2's line nobody reviewed
      await prisma.taxYearSetting.update({ where: { taxYearFrom: current }, data: { proofFrom: lastYear, proofTo: addDays(today(), -1) } })
      expect((await mine()).proof).toMatchObject({ locked: true, open: false, due: true })
      expect(await counts(e1)).toMatchObject({ claims: [{ headId: investments, amount: 30000 }], rents: [{ monthlyRent: 12000 }] })
      expect((await counts(e2))?.claims ?? []).toEqual([])
      await expect(taxDeclarationsService.uploadProof(self(e1), { claimId: claim.id, file: pdf('late.pdf') })).rejects.toMatchObject({ code: 'FORBIDDEN' })
      // HR corrects the amount afterwards: the line is to be reviewed again, and counts for nothing until it is
      await taxDeclarationsService.save(payroll(a), { employeeCode: e1Code, ...same, claims: [{ ...same.claims[0]!, amount: 50000 }] })
      expect((await taxDeclarationsService.get(payroll(a), { employeeCode: e1Code, taxYearFrom: current })).claims[0]).toMatchObject({ amount: 50000, review: { status: 'PENDING' } })
      expect((await counts(e1))?.claims).toEqual([])
      await taxDeclarationsService.review(payroll(a), { employeeCode: e1Code, taxYearFrom: current, claims: [{ id: claim.id, status: 'REJECTED', note: 'No receipt (made up)' }], rents: [] })
      expect((await counts(e1))?.claims).toEqual([])
      // HR removes a proof; a line that goes takes its proof rows with it
      await taxDeclarationsService.deleteProof(payroll(a), { id: proofId })
      await taxDeclarationsService.save(payroll(a), { verified: true, employeeCode: e1Code, taxYearFrom: current, claims: [], rents: [] })
      expect(await prisma.taxProof.count({ where: { employeeId: e1 } })).toBe(0)
    } finally {
      await prisma.taxYearSetting.update({ where: { taxYearFrom: current }, data: { proofFrom: null, proofTo: null } })
    }
  })

  it('the IT declaration: details each head asks for, the verification on every save, the proof checklist and the same file flagged', async () => {
    const tag = Math.random().toString(36).slice(2, 8)
    const iso = (d: Date) => d.toISOString().slice(0, 10)
    const fields = [
      { label: 'Policy number', type: 'TEXT' as const, choices: [], required: true },
      { label: 'Insured person', type: 'CHOICE' as const, choices: ['Self', 'Parent'], required: true },
      { label: 'Paid on', type: 'PAID_ON' as const, choices: [], required: true },
      { label: 'Age', type: 'NUMBER' as const, choices: [], required: false },
    ]
    const headData = { name: `Test medical ${tag}`, kind: 'AMOUNT' as const, yearlyLimit: 50000, payrollRole: null, newRegimeToo: false, reference: 'made up for tests', help: null, fromTaxYear: current, toTaxYear: current, fields, proofChecklist: ['Premium receipt with the policy number'] }
    // only a head with typed lines asks for details; a head from the pay runs has no proof checklist
    await expect(statutoryService.saveClaimHead(admin, { ...headData, name: `Test rent ${tag}`, kind: 'HOUSE_RENT' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(statutoryService.saveClaimHead(admin, { ...headData, kind: 'PAYROLL_ONLY', payrollRole: 'PROFESSIONAL_TAX', fields: [] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const headId = (await statutoryService.saveClaimHead(admin, headData)).id
    try {
      const view = await taxDeclarationsService.mine(self(joiner), { sheets: false })
      expect(view.sheets).toBeNull()
      const head = view.heads.find((h) => h.id === headId)!
      expect(head).toMatchObject({ proofChecklist: ['Premium receipt with the policy number'], fields: fields.map((f) => ({ label: f.label, type: f.type, required: f.required })) })
      const [policy, insured, paidOn, age] = head.fields.map((f) => f.id) as [number, number, number, number]
      const birth = (await prisma.employee.findUniqueOrThrow({ where: { id: joiner }, select: { dateOfBirth: true } })).dateOfBirth
      expect(view.age.atYearEnd).toBe(birth ? (await import('#shared/utils/dates')).yearsOld(birth, yearEnd) : null)

      const answers = { [policy]: 'POL-123', [insured]: 'Parent', [paidOn]: iso(yearEnd), [age]: '61' }
      const line = (patch: Record<number, string> = {}) => ({ headId, description: 'Health insurance - parents', amount: 30000, details: Object.entries({ ...answers, ...patch }).map(([fieldId, value]) => ({ fieldId: Number(fieldId), value })) })
      const save = (claims: (ReturnType<typeof line> & { id?: number })[]) => taxDeclarationsService.saveMine(self(joiner), { verified: true, taxYearFrom: current, claims, rents: [] })
      // a compulsory detail, a choice not on the list, a payment outside the tax year, a number that is not one
      await expect(save([line({ [policy]: '' })])).rejects.toThrow('"Policy number" is needed')
      await expect(save([line({ [insured]: 'Neighbour' })])).rejects.toThrow('choose one of Self, Parent')
      await expect(save([line({ [paidOn]: iso(addDays(current, -1)) })])).rejects.toThrow('inside the tax year')
      await expect(save([line({ [age]: 'sixty' })])).rejects.toThrow('is a number')
      // a planned payment later in the tax year is fine; the save records the verification
      const saved = await save([line()])
      expect(saved.claims[0]).toMatchObject({ amount: 30000, details: expect.arrayContaining([{ fieldId: policy, value: 'POL-123' }, { fieldId: paidOn, value: iso(yearEnd) }]) })
      expect(saved.verification).toMatchObject({ byEmployee: true })
      const claimId = saved.claims[0]!.id
      // the answers in the change history: a detail row names no employee, so its values need Payroll over the whole group -
      // Payroll over another company (with the whole change history) sees them hidden
      const detailValues = async (payrollCompany: number | null) =>
        (
          await changeHistoryService.listChangeHistory(
            userWith({ id: 0, employeeCode: 'AUDIT' }, [
              { access: { CHANGE_HISTORY: 'READ' }, rows: [row(null, null, null, 'READ')] },
              { access: { PAYROLL: 'READ' }, rows: [row(payrollCompany, null, null, 'READ')] },
            ]),
            { model: 'TaxClaimDetail', page: 1, pageSize: 50 },
          )
        ).items
          .flatMap((i) => i.changes.flatMap((c) => [c.before, c.after]))
          .filter((v) => v !== null)
      expect(await detailValues(null)).toContain('POL-123')
      const outside = await detailValues(b)
      expect(outside.length).toBeGreaterThan(0)
      expect(outside).not.toContain('POL-123')

      // a field with answers stays and keeps its kind; it can be renamed or made optional
      const savedFields = head.fields.map((f) => ({ id: f.id, label: f.label, type: f.type, choices: f.choices, required: f.required }))
      await expect(statutoryService.saveClaimHead(admin, { ...headData, id: headId, fields: savedFields.filter((f) => f.id !== policy) })).rejects.toMatchObject({ code: 'CONFLICT' })
      await expect(statutoryService.saveClaimHead(admin, { ...headData, id: headId, fields: savedFields.map((f) => (f.id === age ? { ...f, type: 'TEXT' as const } : f)) })).rejects.toMatchObject({ code: 'CONFLICT' })
      await statutoryService.saveClaimHead(admin, { ...headData, id: headId, fields: savedFields.map((f) => (f.id === policy ? { ...f, label: 'Policy no.', required: false } : f)) })

      // HR accepts it; a changed detail sends it back for review
      await taxDeclarationsService.review(payroll(a), { employeeCode: await codeOf(joiner), taxYearFrom: current, claims: [{ id: claimId, status: 'ACCEPTED' }], rents: [] })
      const changed = await save([{ id: claimId, ...line({ [policy]: 'POL-999' }) }])
      expect(changed.claims[0]).toMatchObject({ review: { status: 'PENDING' }, details: expect.arrayContaining([{ fieldId: policy, value: 'POL-999' }]) })

      // a proof is taken only with each checklist item ticked (HR's paper proof too); the same file elsewhere is flagged -
      // other employees only to HR, never named
      const file = () => new File([Buffer.from(`%PDF-1.4 made up for tests ${tag}`)], 'receipt.pdf', { type: 'application/pdf' })
      const joinerCode = await codeOf(joiner)
      await expect(taxDeclarationsService.uploadProof(payroll(a), { employeeCode: joinerCode, claimId, file: file() })).rejects.toThrow('tick it')
      const withProof = await taxDeclarationsService.uploadProof(payroll(a), { employeeCode: joinerCode, claimId, file: file(), confirmed: ['Premium receipt with the policy number'] })
      expect(withProof.claims[0]!.proofs).toMatchObject([{ confirmedChecklist: ['Premium receipt with the policy number'], sameFile: { ownLines: 0, otherEmployees: 0 } }])
      // (another employee's line of its own under the same head - HR enters it, the earlier lines kept)
      const e2Before = await taxDeclarationsService.get(payroll(a), { employeeCode: e2Code, taxYearFrom: current })
      const e2Kept = e2Before.claims.map((c) => ({ id: c.id, headId: c.headId, description: c.description, amount: c.amount, details: c.details }))
      const e2After = await taxDeclarationsService.save(payroll(a), { verified: true, employeeCode: e2Code, taxYearFrom: current, claims: [...e2Kept, line()], rents: e2Before.rents.map((r) => ({ id: r.id, fromMonth: r.fromMonth, toMonth: r.toMonth, monthlyRent: r.monthlyRent, inListedCity: r.inListedCity, landlordName: r.landlordName, landlordAddress: r.landlordAddress })) })
      const e2Line = e2After.claims.find((c) => c.headId === headId)!
      await taxDeclarationsService.uploadProof(payroll(a), { employeeCode: e2Code, claimId: e2Line.id, file: file(), confirmed: ['Premium receipt with the policy number'] })
      expect((await taxDeclarationsService.get(payroll(a), { employeeCode: joinerCode, taxYearFrom: current })).claims[0]!.proofs[0]!.sameFile).toEqual({ ownLines: 0, otherEmployees: 1 })
      expect((await taxDeclarationsService.mine(self(joiner), { sheets: false })).claims[0]!.proofs[0]!.sameFile).toEqual({ ownLines: 0, otherEmployees: 0 })
      // another company's Payroll sees none of it
      await expect(taxDeclarationsService.get(payroll(b), { employeeCode: joinerCode, taxYearFrom: current })).rejects.toMatchObject({ code: 'NOT_FOUND' })
      // HR entering a paper form records HR as the one who confirmed it
      const byHr = await taxDeclarationsService.save(payroll(a), { verified: true, employeeCode: joinerCode, taxYearFrom: current, claims: [{ id: claimId, ...line({ [policy]: 'POL-999' }) }], rents: [] })
      expect(byHr.verification).toMatchObject({ byEmployee: false })
    } finally {
      // (through the service, so the stored files go too)
      const left = await prisma.taxProof.findMany({ where: { OR: [{ claim: { headId } }, { employeeId: e2, fileName: 'receipt.pdf' }] }, select: { id: true } })
      for (const proof of left) await taxDeclarationsService.deleteProof(payroll(a), { id: proof.id })
      await prisma.taxClaim.deleteMany({ where: { headId } })
      await statutoryService.deleteClaimHead(admin, { id: headId })
    }
  })

  it('the pay run counts the regime and the declaration; the tax sheet uses the same calculator, an employee\'s only from released runs', async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: day(2000, 1) })
    await calculationService.compute(payroll(a), { runId: june, expectedComputedAt: null })
    const payOf = async (employeeId: number) => {
      const person = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: june, employeeId }, select: { id: true } })
      return (await peopleService.getPerson(payroll(a), { runId: june, personId: person.id })).pay!
    }
    const tds = async (employeeId: number) => (await payOf(employeeId)).lines!.filter((l) => l.component.statutoryRole === 'INCOME_TAX').map((l) => [l.amount, l.base])
    // p, old regime: 6 lakh - investments 72,000 (60,000 typed + the year's PF 12,000) - rent 1,80,000 (15,000 a month: half
    // of the 30,000 Basic) - 30,000 standard = 3,18,000 -> 10% above 2 lakh = 11,800, + 4% cess = 12,272 over 10 months
    expect(await tds(p)).toEqual([[1227, 318000]])
    // q, new regime, nothing declared: 6 lakh - 50,000 = 5.5 lakh -> 55,000, capped at the 50,000 above the rebate limit,
    // + 4% cess = 52,000 over 10 months
    expect(await tds(q)).toEqual([[5200, 550000]])

    // the employee's own sheet: the draft run is not counted - April is the next month to pay, twelve months left
    const draft = await taxDeclarationsService.mine(self(p), { taxYearFrom: y2115 })
    expect(draft).toMatchObject({ regime: 'OLD', canDeclare: false })
    expect(draft.sheets!.OLD.sheet).toMatchObject({ regime: 'OLD', income: 600000, claimed: 252000, taxableIncome: 318000, yearTax: 12272, deducted: 0, monthsLeft: 12, monthly: 1023 })
    expect(draft.sheets!.OLD.sheet!.months.map((m) => m.kind)).toEqual(['THIS', ...Array(11).fill('ESTIMATE')])
    // both regimes side by side: in the new one the same declaration counts for nothing
    expect(draft.sheets!.NEW.sheet).toMatchObject({ regime: 'NEW', claimed: 0, taxableIncome: 550000, yearTax: 52000 })

    // approved but its payslips not released: HR's sheet counts June, the employee's not yet
    await prisma.payrollRun.update({ where: { id: june }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
    const hr = await taxDeclarationsService.get(payroll(a), { employeeCode: await codeOf(p), taxYearFrom: y2115 })
    expect(hr.sheets!.OLD.sheet!.months[2]).toMatchObject({ kind: 'PAID', taxable: 50000, tds: 1227 })
    expect(hr.sheets!.OLD.sheet).toMatchObject({ deducted: 1227, monthsLeft: 11 })
    expect((await taxDeclarationsService.mine(self(p), { taxYearFrom: y2115 })).sheets!.OLD.sheet!.months[2]).toMatchObject({ kind: 'ESTIMATE' })
    // (released: marked on the run with its template, as "Release payslips" does)
    const template = await letterTemplatesService.createTemplate({ kind: 'PAYSLIP', name: `Payslip ${Math.random().toString(36).slice(2, 8)}`, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Made up' }] }] } }, SYSTEM_ACTOR)
    await prisma.payrollRun.update({ where: { id: june }, data: { payslipTemplateId: template.id, payslipsReleasedAt: new Date(), payslipsReleasedById: SYSTEM_ACTOR } })
    const released = (await taxDeclarationsService.mine(self(p), { taxYearFrom: y2115 })).sheets!.OLD.sheet!
    expect(released.months[2]).toMatchObject({ kind: 'PAID', tds: 1227 })
    expect(released).toMatchObject({ deducted: 1227, remaining: 11045, monthsLeft: 11 })
    // Payroll without Salary View never gets the sheet; another company's Payroll nothing at all
    expect(await taxDeclarationsService.get(payrollAlone(a), { employeeCode: await codeOf(p), taxYearFrom: y2115 })).toMatchObject({ sheets: null, sheetHidden: true })
    await expect(taxDeclarationsService.get(payroll(b), { employeeCode: await codeOf(p), taxYearFrom: y2115 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it("TDS on Statutory deposits: the salary challan and the consultants' apart, recorded once paid with the bank code, each challan once", async () => {
    // (June 2115 is approved and its payslips released by the test above)
    const deposits = (companyId: number, level: 'READ' | 'WRITE' = 'WRITE') => userWith({ id: 0, employeeCode: 'DEPTEST' }, [{ access: { STATUTORY_DEPOSITS: level }, rows: [row(companyId, null, null, level)] }])
    const month = { companyId: a, payMonth: day(2115, 6) }
    vi.setSystemTime(day(2115, 7, 8))
    const payer = userWith({ id: 0, employeeCode: 'PAYER' }, [{ access: { PAYROLL_PAYMENTS: 'WRITE' }, rows: [row(a, null, null)] }])
    const members = await prisma.payrollRunEmployee.findMany({ where: { payrollRunId: june, employeeId: { in: [p, q] } }, select: { id: true } })
    const batch = await paymentsService.createBatch(payer, { companyId: a, personIds: members.map((m) => m.id), method: 'CASH' })
    await paymentsService.sendBatch(payer, batch)
    await paymentsService.markPaid(payer, { batchId: batch.id, paidOn: day(2115, 6, 30), reference: 'Test cash record' })
    // when it is due - one row for the group, kept for later runs of this test: the 7th of the next month, March's on the 30th
    for (const scheme of ['INCOME_TAX', 'INCOME_TAX_FEES'] as const) {
      const row = { scheme, stateCode: null, effectiveFrom: day(2115, 1), day: 7, specialMonth: 3, specialDay: 30, reference: 'made up for tests' }
      if (!(await prisma.statutoryDueDate.findFirst({ where: { scheme, effectiveFrom: row.effectiveFrom }, select: { id: true } }))) await statutoryService.saveDueDate(admin, row)
    }
    await expect(statutoryService.saveDueDate(admin, { scheme: 'INCOME_TAX', stateCode: null, effectiveFrom: day(2116, 1), day: 7, specialMonth: 3, reference: 'made up' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    const line = async (scheme: 'INCOME_TAX' | 'INCOME_TAX_FEES', viewer = deposits(a)) => (await depositsService.getMonth(viewer, month)).lines.find((l) => l.scheme === scheme)
    // the employees' TDS (1,227 + 5,200) and the consultant's typed 2,500, each on its own line - due on 7 July
    expect(await line('INCOME_TAX')).toMatchObject({ due: 6427, people: 2, stateCode: null, state: 'NOT_DEPOSITED', dueOn: day(2115, 7, 7), leftOut: { count: 0 } })
    expect(await line('INCOME_TAX_FEES')).toMatchObject({ due: 2500, people: 1, state: 'NOT_DEPOSITED', dueOn: day(2115, 7, 7) })
    await expect(depositsService.getMonth(deposits(b), month)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // a challan: only once paid, with its bank code - never for another scheme, never by another company's people
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    const paidOn = addDays(today(), -1)
    const challan = { ...month, scheme: 'INCOME_TAX' as const, stateCode: null, reference: `S${tag}`, filedOn: paidOn, contributions: 6427, otherCharges: 0, challan: { bankCode: `B${tag}`, paidOn } }
    await expect(depositsService.record(deposits(b), challan)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(depositsService.record(deposits(a, 'READ'), challan)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const { challan: _none, ...noBank } = challan
    await expect(depositsService.record(deposits(a), noBank)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(depositsService.record(deposits(a), { ...challan, paid: { paidOn, paymentReference: 'X' } })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(depositsService.record(deposits(a), { ...challan, scheme: 'PF' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const { id } = await depositsService.record(deposits(a), { ...challan, contributions: 6000 })
    expect(await line('INCOME_TAX')).toMatchObject({ state: 'SHORT', deposited: 6000, difference: 427, deposits: [{ reference: `S${tag}`, bankCode: `B${tag}`, paidOn, filedOn: paidOn }] })
    // the same challan (bank code, serial number, day) is never entered twice - on either line
    await expect(depositsService.record(deposits(a), { ...challan, contributions: 427 })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(depositsService.record(deposits(a), { ...challan, scheme: 'INCOME_TAX_FEES', contributions: 2500 })).rejects.toMatchObject({ code: 'CONFLICT' })
    // corrected with its bank code and day; it is never "marked paid" - it always is
    await expect(depositsService.update(deposits(a), { id, reference: `S${tag}`, filedOn: paidOn, contributions: 6427, otherCharges: 150 })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await depositsService.update(deposits(a), { id, reference: `S${tag}`, filedOn: paidOn, contributions: 6427, otherCharges: 150, challan: { bankCode: `B${tag}`, paidOn } })
    await expect(depositsService.markPaid(deposits(a), { id, paidOn, paymentReference: 'X' })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await line('INCOME_TAX')).toMatchObject({ state: 'DEPOSITED', deposited: 6427, otherCharges: 150, difference: 0 })
    expect(await line('INCOME_TAX_FEES')).toMatchObject({ state: 'NOT_DEPOSITED', deposited: 0 })

    // each person sees their own month: the employee's tax deposited, the consultant's - on the other challan - pending
    const own = async (employeeId: number) => (await depositsService.listMine(self(employeeId))).find((m) => m.payMonth.getTime() === month.payMonth.getTime())?.schemes.filter((x) => x.scheme.startsWith('INCOME_TAX'))
    expect(await own(p)).toMatchObject([{ scheme: 'INCOME_TAX', amount: 1227, deposited: true, depositedOn: paidOn }])
    expect(await own(consultant)).toMatchObject([{ scheme: 'INCOME_TAX_FEES', amount: 2500, deposited: false, dueOn: day(2115, 7, 7) }])
    await depositsService.record(deposits(a), { ...challan, scheme: 'INCOME_TAX_FEES', reference: `F${tag}`, contributions: 2500 })
    expect(await own(consultant)).toMatchObject([{ scheme: 'INCOME_TAX_FEES', deposited: true }])
  })

  it('the quarterly TDS sheet and the yearly tax sheet: from the approved runs with the full PAN - the whole company, with Salary View as well', async () => {
    // (June 2115 is approved and both its challans recorded by the tests above)
    const [panP, panConsultant] = [madeUpPan(), madeUpPan()]
    for (const [employeeId, pan] of [[p, panP], [consultant, panConsultant]] as const) {
      await prisma.employeeIdentityDocument.create({ data: { employeeId, type: 'PAN', numberEncrypted: encrypt(pan), numberLast4: pan.slice(-4), numberHash: fingerprint(pan), ...by } })
    }
    const [pCode, qCode, consultantCode, aCode] = [await codeOf(p), await codeOf(q), await codeOf(consultant), (await prisma.company.findUniqueOrThrow({ where: { id: a }, select: { code: true } })).code]
    const viewer = (companyId: number, access: Record<string, 'READ'>) => userWith({ id: 0, employeeCode: 'TDSTEST' }, [{ access, rows: [row(companyId, null, null, 'READ')] }])
    const deposits = (companyId: number) => viewer(companyId, { STATUTORY_DEPOSITS: 'READ', SALARY: 'READ' })
    const of = (rows: Record<string, unknown>[] | null, code: string) => rows!.find((r) => r['Employee code'] === code)

    // --- the quarter: another company's people see nothing; each person's pay needs Salary View; a quarter with no approved run ---
    const quarter = { companyId: a, taxYearFrom: y2115, quarter: 1, scheme: 'INCOME_TAX' as const }
    await expect(depositsService.taxQuarter(deposits(b), quarter)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(depositsService.taxQuarter(viewer(a, { STATUTORY_DEPOSITS: 'READ' }), quarter)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(depositsService.taxQuarter(deposits(a), { ...quarter, quarter: 2 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const salary = await sheetsOf(await depositsService.taxQuarter(deposits(a), quarter))
    // the employees only, and their tax adds up to what the month's line must deposit - to the paisa
    expect(salary('People')!.map((r) => r['Employee code']).sort()).toEqual([pCode, qCode].sort())
    const line = (await depositsService.getMonth(deposits(a), { companyId: a, payMonth: day(2115, 6) })).lines.find((l) => l.scheme === 'INCOME_TAX')!
    expect(Math.round(salary('People')!.reduce((sum, r) => sum + Number(r['Tax deducted']) * 100, 0))).toBe(Math.round(line.due * 100))
    expect(of(salary('People'), pCode)).toMatchObject({ 'Pay month': 'Jun 2115', 'Salary paid on': day(2115, 6, 30), PAN: panP, 'Earnings paid': 50000, 'Taxable pay': 50000, 'Tax deducted': 1227 })
    // (no PAN on record: left empty, never made up)
    expect(of(salary('People'), qCode)).toMatchObject({ PAN: '', 'Tax deducted': 5200 })
    expect(salary('Challans')).toMatchObject([{ 'Payment month': 'Jun 2115', 'Tax deposited': 6427, 'Other charges': 150 }])
    expect(salary('Months')).toMatchObject([{ 'Payment month': 'Jun 2115', 'Tax deducted': 6427, Deposited: 6427, 'Still to deposit': 0, Standing: 'deposited' }])
    expect(salary('Deductor')).toMatchObject([{ 'Company code': aCode }])
    // the consultants' fees: the other line, the other sheet
    const fees = await sheetsOf(await depositsService.taxQuarter(deposits(a), { ...quarter, scheme: 'INCOME_TAX_FEES' }))
    expect(fees('People')).toMatchObject([{ 'Employee code': consultantCode, PAN: panConsultant, 'Fees paid': 50000, 'Tax deducted': 2500 }])
    expect(fees('Months')).toMatchObject([{ 'Tax deducted': 2500, Deposited: 2500 }])

    // --- the year: Payroll over the whole company, and Salary View; a tax year with no approved run ---
    const year = { companyId: a, taxYearFrom: y2115 }
    await expect(taxDeclarationsService.yearSheet(payroll(b), year)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(taxDeclarationsService.yearSheet(payrollAlone(a), year)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(taxDeclarationsService.yearSheet(payroll(a), { companyId: a, taxYearFrom: day(2116, 4) })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const sheet = await sheetsOf(await taxDeclarationsService.yearSheet(payroll(a), year))
    // read from the run: this company's pay and tax, nothing from elsewhere
    expect(of(sheet('People'), pCode)).toMatchObject({ PAN: panP, 'Paid as': 'Employee', 'Pay months': 1, [`${aCode}: taxable pay`]: 50000, [`${aCode}: tax deducted`]: 1227, 'Other group companies: taxable pay': 0, 'Opening figures: taxable income': null })
    expect(of(sheet('People'), consultantCode)).toMatchObject({ PAN: panConsultant, 'Paid as': 'Consultant', [`${aCode}: tax deducted`]: 2500 })
    expect(of(sheet('Months'), qCode)).toMatchObject({ 'Pay month': 'Jun 2115', 'Paid as': 'Employee', 'Taxable pay': 50000, 'Tax deducted': 5200 })
    // worked out today on the approved month alone (nothing projected): p's claims take June's 50,000 down to nothing,
    // so the 1,227 deducted in June is all above it; the consultant's tax is never worked out
    expect(of(sheet('Tax worked out'), pCode)).toMatchObject({ Regime: 'Old', 'Income so far': 50000, 'Taxable income': 0, 'Tax on the income so far': 0, 'Tax deducted so far': 1227, 'Balance (tax less deducted)': -1227 })
    expect(of(sheet('Tax worked out'), qCode)).toMatchObject({ Regime: 'New', 'Income so far': 50000, 'Tax deducted so far': 5200 })
    expect(of(sheet('Tax worked out'), consultantCode)).toMatchObject({ Regime: '', 'Income so far': null, 'Tax on the income so far': null })
    // what p declared, and what counts of it: the rent of the year, exempt for the one month paid
    const claims = sheet('Claims')!.filter((r) => r['Employee code'] === pCode)
    expect(claims.find((r) => r['Claim head'] === 'Test investments')).toMatchObject({ Declared: 60000, 'Accepted by HR': null, 'Lines not reviewed': 1, 'In their regime': 'Yes' })
    expect(claims.find((r) => r['Declared'] === 240000)).toMatchObject({ 'Counted in the tax': 15000 })
    // the challans belong to Statutory deposits: the quarters only with that area over the whole company too
    expect(sheet('Quarters')).toBeNull()
    const withDeposits = await sheetsOf(await taxDeclarationsService.yearSheet(viewer(a, { PAYROLL: 'READ', SALARY: 'READ', STATUTORY_DEPOSITS: 'READ' }), year))
    expect(withDeposits('Quarters')).toMatchObject([
      { Quarter: 'Q1', Line: 'Income tax (salary)', 'Months with tax': 1, Challans: 1, 'Tax deducted': 6427, 'Tax deposited': 6427, 'Still to deposit': 0 },
      { Quarter: 'Q1', Line: "Income tax (consultants' fees)", 'Tax deducted': 2500, 'Tax deposited': 2500, 'Still to deposit': 0 },
    ])

    // one company is one deductor: May's pay of p by ANOTHER company of the group (40,000, tax 1,000 - an approved run made
    // up here) counts in p's tax of the year, and shows apart from what this company paid and deducted
    const juneLine = (where: object) => prisma.payrollRunLine.findFirstOrThrow({ where: { runEmployee: { payrollRunId: june, employeeId: p }, ...where }, select: { salaryComponentId: true } })
    const [earning, tax] = await Promise.all([juneLine({ kind: 'EARNING' }), juneLine({ statutoryRole: 'INCOME_TAX' })])
    await prisma.payrollRun.create({
      data: {
        companyId: b,
        payMonth: day(2115, 5),
        attendanceFrom: day(2115, 4, 26),
        attendanceTo: day(2115, 5, 25),
        status: 'FINALISED',
        finalisedAt: new Date(),
        finalisedById: SYSTEM_ACTOR,
        ...by,
        employees: {
          create: {
            employeeId: p,
            employeeCode: pCode,
            ...by,
            lines: { create: [{ salaryComponentId: earning.salaryComponentId, kind: 'EARNING', taxable: true, amount: 40000, ...by }, { salaryComponentId: tax.salaryComponentId, kind: 'DEDUCTION', statutoryRole: 'INCOME_TAX', amount: 1000, ...by }] },
          },
        },
      },
    })
    const after = await sheetsOf(await taxDeclarationsService.yearSheet(payroll(a), year))
    expect(of(after('People'), pCode)).toMatchObject({ 'Pay months': 1, [`${aCode}: taxable pay`]: 50000, [`${aCode}: tax deducted`]: 1227, 'Other group companies: taxable pay': 40000, 'Other group companies: tax deducted': 1000 })
    expect(of(after('Tax worked out'), pCode)).toMatchObject({ 'Income so far': 90000, 'Tax deducted so far': 2227 })
    expect(after('Months')!.filter((r) => r['Employee code'] === pCode)).toHaveLength(1)
    // and this company's quarter still holds only its own tax
    const own = await sheetsOf(await depositsService.taxQuarter(deposits(a), quarter))
    expect(of(own('People'), pCode)).toMatchObject({ 'Tax deducted': 1227 })
    expect(own('People')).toHaveLength(2)
  })

  it('reconciles salary TDS by completed payment across months, quarters and tax years', async () => {
    vi.setSystemTime(day(2116, 8, 1))
    const company = await createCompany()
    const plant = await createPlant(company.id)
    const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
    const other = await createEmployee({ companyId: company.id, plantId: plant.id })
    const earning = await prisma.payrollRunLine.findFirstOrThrow({ where: { runEmployee: { payrollRunId: june }, kind: 'EARNING' }, select: { salaryComponentId: true } })
    const tax = (await roleComponents()).get('INCOME_TAX')!
    const sourceRun = await prisma.payrollRun.findUniqueOrThrow({ where: { id: june }, select: { payslipTemplateId: true } })
    const viewer = userWith({ id: 0, employeeCode: 'FINANCE' }, [{
      access: { STATUTORY_DEPOSITS: 'WRITE', PAYROLL_PAYMENTS: 'WRITE', PAYROLL: 'READ', SALARY: 'READ' },
      rows: [row(company.id, null, null)],
    }])
    const createApproved = async (payMonth: Date, workers: { id: number; employeeCode: string }[], taxable: boolean | null = true) => {
      const run = await prisma.payrollRun.create({
        data: {
          companyId: company.id, payMonth, attendanceFrom: addDays(payMonth, -5), attendanceTo: addDays(payMonth, 24),
          status: 'FINALISED', finalisedAt: addDays(payMonth, 25), finalisedById: SYSTEM_ACTOR,
          payslipTemplateId: sourceRun.payslipTemplateId, payslipsReleasedAt: addDays(payMonth, 26), payslipsReleasedById: SYSTEM_ACTOR, ...by,
          employees: { create: workers.map((worker) => ({
            employeeId: worker.id, employeeCode: worker.employeeCode, ...by,
            lines: { create: [
              { salaryComponentId: earning.salaryComponentId, kind: 'EARNING', taxable, amount: 50000, ...by },
              { salaryComponentId: tax, kind: 'DEDUCTION', statutoryRole: 'INCOME_TAX', amount: 1200, ...by },
            ] },
          })) },
        },
        select: { employees: { select: { id: true, employeeId: true } } },
      })
      return run.employees
    }
    const scheme = 'INCOME_TAX' as const
    const juneMonth = { companyId: company.id, payMonth: day(2116, 6) }
    const julyMonth = { ...juneMonth, payMonth: day(2116, 7) }
    const quarter = { companyId: company.id, taxYearFrom: day(2116, 4), quarter: 1, scheme }
    const lineOf = async (month: typeof juneMonth) => (await depositsService.getMonth(viewer, month)).lines.find((line) => line.scheme === scheme)
    const preparePayment = async (personId: number) => {
      const batch = await paymentsService.createBatch(viewer, { companyId: company.id, personIds: [personId], method: 'CASH' })
      await paymentsService.sendBatch(viewer, batch)
      return batch.id
    }
    const juneRows = await createApproved(juneMonth.payMonth, [employee, other])
    const primary = juneRows.find((r) => r.employeeId === employee.id)!
    const batchId = await preparePayment(primary.id)
    await paymentsService.hold(viewer, { personId: juneRows.find((r) => r.employeeId === other.id)!.id, reason: 'Test pending approval for payment' })
    await expect(depositsService.taxQuarter(viewer, quarter)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await lineOf(juneMonth)).toBeUndefined()
    expect(await depositsService.remindDue({ companyIds: [company.id] }, day(2116, 7, 8))).toBe('nothing to remind')
    const ownJune = async () => (await depositsService.listMine(self(employee.id))).find((m) => m.payMonth.getTime() === juneMonth.payMonth.getTime())?.schemes.find((s) => s.scheme === scheme)
    expect(await ownJune()).toMatchObject({ periodMonth: null, deposited: false, dueOn: null })

    await paymentsService.markPaid(viewer, { batchId, paidOn: day(2116, 7, 3), reference: 'Test cash receipt' })
    await expect(depositsService.taxQuarter(viewer, quarter)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(depositsService.getMonth(userWith({ id: 0, employeeCode: 'OTHER' }, [{ access: { STATUTORY_DEPOSITS: 'READ' }, rows: [row(a, null, null)] }]), julyMonth)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const q2 = () => depositsService.taxQuarter(viewer, { ...quarter, quarter: 2 })
    const july = await sheetsOf(await q2())
    expect(july('People')).toEqual([expect.objectContaining({ 'Employee code': employee.employeeCode, 'Pay month': 'Jun 2116', 'Salary paid on': day(2116, 7, 3), 'Tax deducted': 1200 })])
    expect(july('Months')).toMatchObject([{ 'Payment month': 'Jul 2116', 'Tax deducted': 1200, 'Due on': day(2116, 8, 7) }])
    expect(await lineOf(julyMonth)).toMatchObject({ due: 1200, deposited: 0, dueOn: day(2116, 8, 7) })
    expect(await depositsService.remindDue({ companyIds: [company.id] }, day(2116, 7, 8))).toBe('nothing to remind')
    expect(await depositsService.remindDue({ companyIds: [company.id] }, day(2116, 8, 8))).toMatch(/^1 deposit\(s\) to look at/)

    const paidOn = day(2116, 7, 8)
    const challan = { ...julyMonth, scheme, stateCode: null, reference: `T${company.id}`, filedOn: paidOn, contributions: 1200, otherCharges: 0, challan: { bankCode: 'TEST001', paidOn } }
    await expect(depositsService.record(viewer, { ...challan, ...juneMonth })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await depositsService.record(viewer, challan)
    expect(await lineOf(julyMonth)).toMatchObject({ state: 'DEPOSITED', due: 1200, deposited: 1200 })
    expect(await ownJune()).toMatchObject({ periodMonth: julyMonth.payMonth, deposited: true, depositedOn: paidOn })

    const payment = await prisma.payrollPayment.findFirstOrThrow({ where: { batchId }, select: { id: true } })
    await paymentsService.markReturned(viewer, { paymentId: payment.id, reason: 'Test original payment reversed' })
    const returned = await sheetsOf(await q2())
    expect(returned('People')).toEqual([])
    expect(returned('Months')).toMatchObject([{ 'Payment month': 'Jul 2116', 'Tax deducted': 0, Deposited: 1200, Standing: 'more deposited than due - to check' }])
    expect(await ownJune()).toMatchObject({ periodMonth: null, deposited: false, dueOn: null })
    const retry = await preparePayment(primary.id)
    await paymentsService.markPaid(viewer, { batchId: retry, paidOn: day(2116, 7, 20), reference: 'Test second cash receipt' })
    expect((await sheetsOf(await q2()))('People')).toEqual([expect.objectContaining({ 'Salary paid on': day(2116, 7, 20), 'Tax deducted': 1200 })])

    const [march] = await createApproved(day(2116, 3), [employee])
    await paymentsService.markPaid(viewer, { batchId: await preparePayment(march!.id), paidOn: day(2116, 4, 2), reference: 'Test March payroll paid in April' })
    await expect(depositsService.taxQuarter(viewer, { ...quarter, taxYearFrom: y2115, quarter: 4 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await sheetsOf(await depositsService.taxQuarter(viewer, quarter)))('People')).toEqual([
      expect.objectContaining({ 'Pay month': 'Mar 2116', 'Salary paid on': day(2116, 4, 2), 'Tax deducted': 1200 }),
    ])
    expect(await lineOf({ ...juneMonth, payMonth: day(2116, 4) })).toMatchObject({ dueOn: day(2116, 5, 7) })
    const year = await sheetsOf(await taxDeclarationsService.yearSheet(viewer, { companyId: company.id, taxYearFrom: quarter.taxYearFrom }))
    expect(year('Salary payments')).toEqual([
      expect.objectContaining({ 'Pay month': 'Mar 2116', 'Salary paid on': day(2116, 4, 2), 'Tax deducted': 1200 }),
      expect.objectContaining({ 'Pay month': 'Jun 2116', 'Salary paid on': day(2116, 7, 20), 'Tax deducted': 1200 }),
    ])
    expect(year('Quarters')).toMatchObject([
      { Quarter: 'Q1', 'Reporting basis': 'Salary payment date', 'Tax deducted': 1200, 'Tax deposited': 0 },
      { Quarter: 'Q2', 'Reporting basis': 'Salary payment date', 'Tax deducted': 1200, 'Tax deposited': 1200 },
    ])

    // An approved pre-migration run still has payroll and TDS evidence, even though its taxable classification is unknown.
    const [legacy] = await createApproved(day(2116, 5), [other], null)
    await paymentsService.markPaid(viewer, { batchId: await preparePayment(legacy!.id), paidOn: day(2116, 7, 22), reference: 'Test legacy payroll payment' })
    const legacyRow = (await sheetsOf(await q2()))('People')!.find((r) => r['Employee code'] === other.employeeCode)
    expect(legacyRow).toMatchObject({ 'Earnings paid': 50000, 'Taxable pay': null, 'Tax deducted': 1200 })
    const legacyYear = await sheetsOf(await taxDeclarationsService.yearSheet(viewer, { companyId: company.id, taxYearFrom: quarter.taxYearFrom }))
    expect(legacyYear('People')!.find((r) => r['Employee code'] === other.employeeCode)).toMatchObject({
      [`${company.code}: taxable pay`]: null,
      Notes: expect.stringContaining('Unverified taxable pay is blank'),
    })
  })

  it('keeps the approved taxable earnings, HRA roles and TDS after editing the component master', async () => {
    const viewer = userWith({ id: 0, employeeCode: 'TAXTEST' }, [{
      access: { STATUTORY_DEPOSITS: 'READ', PAYROLL: 'READ', SALARY: 'READ' },
      rows: [row(a, null, null, 'READ')],
    }])
    const approved = await prisma.payrollRunLine.findMany({
      where: { runEmployee: { payrollRunId: june, employeeId: p } },
      select: { salaryComponentId: true, taxable: true, taxRole: true, amount: true, base: true, statutoryRole: true },
    })
    const hra = approved.find((line) => line.taxRole === 'HOUSE_RENT_ALLOWANCE')!
    expect(hra).toMatchObject({ taxable: true })
    const code = await codeOf(p)
    const one = (rows: Record<string, unknown>[] | null, match: (r: Record<string, unknown>) => boolean = () => true) =>
      rows!.find((r) => r['Employee code'] === code && match(r))
    const evidence = async () => {
      const report = await sheetsOf(await depositsService.taxQuarter(viewer, { companyId: a, taxYearFrom: y2115, quarter: 1, scheme: 'INCOME_TAX' }))
      const annual = await sheetsOf(await taxDeclarationsService.yearSheet(viewer, { companyId: a, taxYearFrom: y2115 }))
      return {
        quarterly: one(report('People')),
        payment: one(annual('Salary payments')),
        month: one(annual('Months')),
        hra: one(annual('Claims'), (r) => r['Declared'] === 240000),
      }
    }
    const before = await evidence()
    expect(before.quarterly).toMatchObject({ 'Taxable pay': 50000, 'Tax deducted': 1227 })
    expect(before.hra).toMatchObject({ 'Counted in the tax': 15000 })
    await salaryComponentsService.updateSalaryComponent({ id: hra.salaryComponentId, taxable: false, taxRole: null }, SYSTEM_ACTOR)
    try {
      expect(await evidence()).toEqual(before)
      const actual = await taxDeclarationsService.get(viewer, { employeeCode: code, taxYearFrom: y2115 })
      expect(actual.sheets!.OLD.sheet!.months[2]).toMatchObject({ kind: 'PAID', taxable: 50000, tds: 1227 })
      expect(actual.sheets!.OLD.sheet!.months.find((month) => month.kind === 'THIS' || month.kind === 'ESTIMATE')).toMatchObject({ taxable: 30000 })
    } finally {
      await salaryComponentsService.updateSalaryComponent({ id: hra.salaryComponentId, taxable: true, taxRole: 'HOUSE_RENT_ALLOWANCE' }, SYSTEM_ACTOR)
    }
  })
  it("the tax calculator: one's own facts, any CTC split by a structure, both regimes by the pay run's rule - nothing saved", async () => {
    // q: June 2115's person - PF applicable (10% of the 10,000 ceiling), the made-up State ZW (no PT / LWF), no declaration;
    // 2115-16's rates: standard deduction 50,000, a flat 10% (new) / nothing to 2 lakh then 10% (old), cess 4%
    vi.setSystemTime(day(2115, 5, 10))
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    const basic = (await salaryComponentsService.createSalaryComponent({ name: `Calc basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 10, pfWage: true, taxRole: 'HOUSE_RENT_SALARY' }, SYSTEM_ACTOR)).id
    const hra = (await salaryComponentsService.createSalaryComponent({ name: `Calc HRA ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 20, taxRole: 'HOUSE_RENT_ALLOWANCE' }, SYSTEM_ACTOR)).id
    const match = { joiningType: 'OVERSEAS', employmentType: 'CONTRACT', workforceCategory: 'BLUE_COLLAR' } as const
    for (const old of (await salaryStructuresService.listSalaryStructures()).filter((s) => s.joiningType === match.joiningType && s.employmentType === match.employmentType && s.workforceCategory === match.workforceCategory)) {
      await salaryStructuresService.updateSalaryStructure({ id: old.id, isActive: false }, SYSTEM_ACTOR)
    }
    const structure = await salaryStructuresService.createSalaryStructure({ name: `Calc structure ${tag}`, ...match, basicComponentId: basic, lines: [{ salaryComponentId: basic, method: 'PERCENT_OF_CTC', value: 60 }, { salaryComponentId: hra, method: 'BALANCE' }] }, SYSTEM_ACTOR)
    try {
      const claimsBefore = await prisma.taxClaim.count({ where: { employeeId: q } })
      // 6,00,000 a year: Basic 30,000 + HRA 20,000 a month; PF 1,000 a month
      const r = await taxDeclarationsService.calculate(self(q), { annualCtc: 600000, structureId: structure.id, claims: [], rent: null })
      expect(r.inputs).toMatchObject({ annualCtc: 600000, structureId: structure.id, claims: [], rent: null })
      expect(r.breakup?.lines.map((l) => [l.monthlyAmount, l.taxable])).toEqual([[30000, true], [20000, true]])
      expect(r.rentCounted).toBe(true)
      const NEW = r.regimes!.NEW
      // 6,00,000 - 50,000 = 5,50,000; 10% = 55,000, above the 5 lakh rebate limit: marginal relief to 50,000; cess 2,000
      expect(NEW.sheet).toMatchObject({ taxableIncome: 550000, yearTax: 52000, monthsLeft: 12, monthly: 4333 })
      expect(NEW.monthly).toMatchObject({ gross: 50000, deductions: [{ role: 'PF_EMPLOYEE', amount: 1000 }], tds: 4333, takeHome: 50000 - 1000 - 4333 })
      expect(NEW.yearly).toMatchObject({ gross: 600000, deductions: [{ role: 'PF_EMPLOYEE', amount: 12000 }], tax: 52000, takeHome: 600000 - 12000 - 52000 })
      // the old regime: 50,000 more of investments is 50,000 less taxable income - 10% + 4% cess = 5,200 less tax
      const OLD = r.regimes!.OLD.sheet!
      const more = await taxDeclarationsService.calculate(self(q), { annualCtc: 600000, structureId: structure.id, claims: [{ headId: (await headOf(y2115, 'Test investments', { kind: 'AMOUNT', yearlyLimit: 100000, payrollRole: 'PF_EMPLOYEE' })), amount: 50000 }], rent: null })
      expect(more.regimes!.OLD.sheet!.taxableIncome).toBe(OLD.taxableIncome - 50000)
      expect(more.regimes!.OLD.sheet!.yearTax).toBeCloseTo(OLD.yearTax - 5200, 2)
      // rent counts in the old regime only: 25,000 a month in a listed city - the least of HRA 20,000, rent - 10% of Basic
      // 22,000, half the Basic 15,000 = 15,000 a month exempt
      const rented = await taxDeclarationsService.calculate(self(q), { annualCtc: 600000, structureId: structure.id, claims: [], rent: { monthlyRent: 25000, inListedCity: true } })
      expect(rented.regimes!.OLD.sheet!.taxableIncome).toBe(OLD.taxableIncome - 180000)
      expect(rented.regimes!.NEW.sheet!.yearTax).toBe(52000)
      // above the surcharge limit the tax is typed by HR - said, never guessed
      const big = await taxDeclarationsService.calculate(self(q), { annualCtc: 60000000, structureId: structure.id, claims: [], rent: null })
      expect(big.regimes!.NEW).toMatchObject({ sheet: null, problem: expect.stringContaining('surcharge') })
      // only the heads that take typed amounts; a tax year before this one is refused; a retired structure too
      const payrollOnly2115 = await headOf(y2115, 'Test professional tax paid', { kind: 'PAYROLL_ONLY', yearlyLimit: null, payrollRole: 'PROFESSIONAL_TAX' })
      await expect(taxDeclarationsService.calculate(self(q), { annualCtc: 600000, structureId: structure.id, claims: [{ headId: payrollOnly2115, amount: 1000 }] })).rejects.toThrow('takes typed amounts')
      await expect(taxDeclarationsService.calculate(self(q), { taxYearFrom: day(2114, 4) })).rejects.toThrow('current tax year or the next')
      // nothing typed is saved
      expect(await prisma.taxClaim.count({ where: { employeeId: q } })).toBe(claimsBefore)
    } finally {
      await salaryStructuresService.updateSalaryStructure({ id: structure.id, isActive: false }, SYSTEM_ACTOR)
    }
    await expect(taxDeclarationsService.calculate(self(q), { annualCtc: 600000, structureId: structure.id })).rejects.toThrow('active salary structure')
  })
})
