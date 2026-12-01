import { decrypt, fingerprint } from '#core/crypto/encryption'
import { prisma } from '#core/db/prisma'
import { readFirstSheet } from '#core/excel/workbook'
import { employeesService } from '#modules/employees'
import { isValidAadhaar } from '#shared/utils/identity'
import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as importsService from '../src/modules/employees/imports/imports.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const makeValidAadhaar = (seed11: string) => {
  const base = (`2${seed11}`.replace(/\D/g, '') + '00000000000').slice(0, 11)
  for (let d = 0; d <= 9; d++) {
    if (isValidAadhaar(`${base}${d}`)) return `${base}${d}`
  }
  throw Error(`No Verhoeff digit for ${base}`)
}

const randomDigits = (len: number) =>
  Array.from({ length: len }, () => Math.floor(Math.random() * 10)).join('')

async function workbookFile(rows: Record<string, ExcelJS.CellValue | string>[], fileName = 'sensitive-import.xlsx') {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Employees')
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  headers.forEach((h, idx) => (ws.getCell(1, idx + 1).value = h))
  rows.forEach((r, ri) =>
    headers.forEach((h, ci) => {
      ws.getCell(ri + 2, ci + 1).value = r[h] ?? null
    }),
  )
  return new File([new Uint8Array(await wb.xlsx.writeBuffer())], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

describe('employee Excel import - sensitive ID, statutory & bank columns', () => {
  let companyId: number
  let plantA: number
  let plantB: number
  let companyCode: string
  let plantACode: string
  let departmentName: string
  let empA: Awaited<ReturnType<typeof createEmployee>>
  let empB: Awaited<ReturnType<typeof createEmployee>>
  let actor: Awaited<ReturnType<typeof createEmployee>>

  beforeAll(async () => {
    companyId = (await createCompany()).id
    plantA = (await createPlant(companyId)).id
    plantB = (await createPlant(companyId)).id
    empA = await createEmployee({ companyId, plantId: plantA })
    empB = await createEmployee({ companyId, plantId: plantB })
    actor = await createEmployee({ companyId, plantId: plantA })
    const detail = await employeesService.getByCode(empA.employeeCode)
    companyCode = detail.company.code
    plantACode = detail.plant.plantCode
    departmentName = detail.department.name
  })

  afterAll(() => prisma.$disconnect())

  const dirOnlyHr = () =>
    userWith(actor, [{ access: { EMPLOYEES: 'WRITE' }, rows: [row(companyId, null, null, 'WRITE')] }])

  const plantASensitiveHr = () =>
    userWith(actor, [
      { access: { EMPLOYEES: 'WRITE' }, rows: [row(companyId, null, null, 'WRITE')] },
      { access: { EMPLOYEE_IDS_BANK: 'WRITE' }, rows: [row(companyId, plantA, null, 'WRITE')] },
    ])

  const fullSensitiveHr = () =>
    userWith(actor, [{ access: { EMPLOYEES: 'WRITE', EMPLOYEE_IDS_BANK: 'WRITE' }, rows: [row(companyId, null, null, 'WRITE')] }])

  it('includes the sensitive ID, statutory & bank columns and account type dropdown in the template', async () => {
    const file = await importsService.importTemplate()
    const sheet = await readFirstSheet(new Uint8Array(await file.arrayBuffer()))
    expect(sheet.headers).toEqual(
      expect.arrayContaining([
        'Aadhaar number',
        'PAN',
        'UAN',
        'PF member number',
        'ESIC IP number',
        'Bank name',
        'Bank branch',
        'IFSC',
        'Account holder name',
        'Salary account number',
        'Account type',
      ]),
    )
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ArrayBuffer)
    expect(wb.getWorksheet('How to fill')).toBeDefined()
  })

  it('enforces per-row EMPLOYEE_IDS_BANK WRITE permission while still allowing non-sensitive updates without it', async () => {
    const blankOk = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': empA.employeeCode,
            'First name': 'DirUpdated',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': '',
            PAN: '',
          },
        ]),
        save: true,
      },
      dirOnlyHr(),
    )
    expect(blankOk.saved).toBe(true)
    expect(blankOk.sensitiveRows).toBe(0)

    const aadhaar = makeValidAadhaar(`31${randomDigits(8)}`)
    const noIdsPerm = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': empA.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': aadhaar,
          },
        ]),
        save: true,
      },
      dirOnlyHr(),
    )
    expect(noIdsPerm.saved).toBe(false)
    expect(noIdsPerm.withErrors).toBe(1)
    expect(noIdsPerm.rows[0]?.hasSensitive).toBe(true)
    expect(noIdsPerm.rows[0]?.errors.join(' ')).toContain('Employee · IDs, bank & statutory Edit')

    // Scoped EMPLOYEE_IDS_BANK WRITE for Plant A allows Plant A row and blocks Plant B row
    const pan = `ABCP${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${randomDigits(4)}Z`
    const mixedPlants = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': empA.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': aadhaar,
          },
          {
            'Employee code': empB.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            PAN: pan,
          },
        ]),
        save: true,
      },
      plantASensitiveHr(),
    )
    expect(mixedPlants.saved).toBe(false)
    expect(mixedPlants.rows[0]?.errors).toEqual([])
    expect(mixedPlants.rows[1]?.errors.join(' ')).toContain('IDs, bank & statutory Edit')
    expect(await prisma.employeeIdentityDocument.count({ where: { employeeId: { in: [empA.id, empB.id] } } })).toBe(0)
  })

  it('encrypts new sensitive records, preserves saved numbers via blanks or masked last 4, keeps bank history, and detects duplicates without leaking numbers', async () => {
    const aadhaarA = makeValidAadhaar(`42${randomDigits(8)}`)
    const panA = `XYZP${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${randomDigits(4)}K`
    const uanA = `10${randomDigits(10)}`
    const pfA = `WBCAL0099${randomDigits(6)}`
    const esicA = `31${randomDigits(8)}`
    const accA = `918273${randomDigits(6)}`

    // 1. Add encrypted IDs, statutory numbers & salary bank to existing empA + add a brand new hire empC with Savings default
    const addRes = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': empA.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': aadhaarA,
            PAN: panA,
            UAN: uanA,
            'PF member number': pfA,
            'ESIC IP number': esicA,
            'Bank name': 'HDFC Bank',
            'Bank branch': 'Park Street',
            IFSC: 'hdfc0000123',
            'Account holder name': 'Test Employee A',
            'Salary account number': accA,
            'Account type': 'Current',
          },
          {
            'Employee code': '',
            'First name': 'Neha',
            'Last name': 'Sharma',
            'Company code': companyCode,
            'Plant code': plantACode,
            Department: departmentName,
            'Date of joining': '2026-06-01',
            'Sales classification': 'Sales',
            'Bank name': 'ICICI Bank',
            IFSC: 'ICIC0000456',
            'Account holder name': 'Neha Sharma',
            'Salary account number': `554433${randomDigits(6)}`,
          },
        ]),
        save: true,
      },
      fullSensitiveHr(),
    )
    expect(addRes.saved).toBe(true)
    expect(addRes.toAdd).toBe(1)
    expect(addRes.toUpdate).toBe(1)
    expect(addRes.sensitiveRows).toBe(2)

    const newCode = addRes.rows[1]?.employeeCode
    expect(newCode).toBeTruthy()
    const neha = await prisma.employee.findUniqueOrThrow({ where: { employeeCode: newCode! }, include: { bankAccounts: true } })
    expect(neha.bankAccounts[0]?.accountType).toBe('SAVINGS')
    expect(neha.bankAccounts[0]?.isSalaryAccount).toBe(true)

    const savedIds = await prisma.employeeIdentityDocument.findMany({ where: { employeeId: empA.id } })
    const savedAadhaar = savedIds.find((d) => d.type === 'AADHAAR')!
    const savedPan = savedIds.find((d) => d.type === 'PAN')!
    expect(decrypt(savedAadhaar.numberEncrypted)).toBe(aadhaarA)
    expect(savedAadhaar.numberLast4).toBe(aadhaarA.slice(-4))
    expect(savedAadhaar.numberHash).toBe(fingerprint(aadhaarA))
    expect(decrypt(savedPan.numberEncrypted)).toBe(panA)
    expect(savedPan.numberLast4).toBe(panA.slice(-4))

    const savedStat = await prisma.employeeStatutory.findUniqueOrThrow({ where: { employeeId: empA.id } })
    expect(savedStat).toMatchObject({ uan: uanA, pfNumber: pfA, esicIpNumber: esicA })

    // 2. Re-import empA using masked Aadhaar (XXXX-XXXX-last4), masked PAN (******last4), masked bank (XXXXlast4),
    // and updated IFSC/Branch -> keeps encrypted values unchanged and preserves earlier bank account in history.
    const maskedMerge = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': empA.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': `XXXX-XXXX-${aadhaarA.slice(-4)}`,
            PAN: `******${panA.slice(-4)}`,
            'Bank branch': 'Salt Lake',
            IFSC: 'HDFC0000999',
            'Salary account number': `XXXX${accA.slice(-4)}`,
          },
        ]),
        save: true,
      },
      fullSensitiveHr(),
    )
    expect(maskedMerge.saved).toBe(true)

    const afterAadhaar = await prisma.employeeIdentityDocument.findUniqueOrThrow({
      where: { employeeId_type: { employeeId: empA.id, type: 'AADHAAR' } },
    })
    expect(decrypt(afterAadhaar.numberEncrypted)).toBe(aadhaarA)
    const bankHistory = await prisma.employeeBankAccount.findMany({ where: { employeeId: empA.id }, orderBy: { id: 'asc' } })
    expect(bankHistory).toHaveLength(2)
    expect(bankHistory[0]?.isSalaryAccount).toBe(false)
    expect(bankHistory[1]).toMatchObject({ branch: 'Salt Lake', ifsc: 'HDFC0000999', accountType: 'CURRENT', isSalaryAccount: true })
    expect(decrypt(bankHistory[1]!.accountNumberEncrypted)).toBe(accA)

    // 3. Re-importing identical bank details & masked values is idempotent (no duplicate bank row created)
    const idempotent = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': empA.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': aadhaarA,
            'Bank branch': 'Salt Lake',
            IFSC: 'HDFC0000999',
            'Salary account number': accA,
          },
        ]),
        save: true,
      },
      fullSensitiveHr(),
    )
    expect(idempotent.saved).toBe(true)
    expect(await prisma.employeeBankAccount.count({ where: { employeeId: empA.id } })).toBe(2)

    // 4. Reject duplicate Aadhaar/PAN/UAN/ESIC across DB & invalid numbers WITHOUT leaking raw sensitive numbers in errors or Excel report
    const badAcc = '123'
    const badResult = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': empB.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': aadhaarA,
            PAN: 'ABCDE1234F',
            UAN: '12345',
            'ESIC IP number': '999',
            'Salary account number': badAcc,
            IFSC: 'BADIFSC',
          },
        ]),
        save: true,
      },
      fullSensitiveHr(),
    )
    expect(badResult.saved).toBe(false)
    expect(badResult.withErrors).toBe(1)
    expect(badResult.importId).toBeTruthy()
    const errText = badResult.rows[0]!.errors.join(' ')
    expect(errText).toContain('Aadhaar number')
    expect(errText).toContain('PAN')
    expect(errText).toContain('UAN')
    expect(errText).toContain('ESIC IP number')
    expect(errText).toContain('Salary account number')
    expect(errText).toContain('IFSC')
    // Must never echo raw secrets into stored error JSON or downloadable error workbook
    expect(errText).not.toContain(aadhaarA)
    expect(errText).not.toContain('ABCDE1234F')
    expect(errText).not.toContain('BADIFSC')
    const errorFile = await importsService.errorReport(badResult.importId!)
    const errorSheet = await readFirstSheet(new Uint8Array(await errorFile.arrayBuffer()))
    const exportedMsg = String(errorSheet.rows[0]?.values['What to fix'] ?? '')
    expect(exportedMsg).not.toContain(aadhaarA)
    expect(exportedMsg).not.toContain('ABCDE1234F')
  })

  it('blocks duplicate Aadhaar and wrong masked last4 within the same workbook before saving anything', async () => {
    const sharedAadhaar = makeValidAadhaar(`53${randomDigits(8)}`)
    const checkDup = await importsService.uploadImport(
      {
        file: await workbookFile([
          {
            'Employee code': '',
            'First name': 'Row One',
            'Company code': companyCode,
            'Plant code': plantACode,
            Department: departmentName,
            'Date of joining': '2026-07-01',
            'Sales classification': 'Non-sales',
            'Aadhaar number': sharedAadhaar,
          },
          {
            'Employee code': empB.employeeCode,
            'First name': '',
            'Company code': '',
            'Plant code': '',
            Department: '',
            'Date of joining': '',
            'Aadhaar number': sharedAadhaar,
            'Salary account number': 'XXXX9999',
          },
        ]),
        save: true,
      },
      fullSensitiveHr(),
    )
    expect(checkDup.saved).toBe(false)
    expect(checkDup.rows[0]?.errors.join(' ')).toContain('more than one row')
    expect(checkDup.rows[1]?.errors.join(' ')).toContain('more than one row')
    expect(checkDup.rows[1]?.errors.join(' ')).toContain('do not match')
    expect(await prisma.employee.count({ where: { companyId, firstName: 'Row One' } })).toBe(0)
  })
})
