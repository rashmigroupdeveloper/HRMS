import * as pdf from '#core/pdf/letter-pdf'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '#core/db/prisma'
import { companiesService } from '#modules/organization'
import { letterTemplatesService } from '#modules/letter-templates'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=', 'base64')
const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Company document' }] }] }
const system = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
describe('Company branding and document ownership', () => {
  let a: number, b: number, plant: number, employeeId: number
  let hr: ReturnType<typeof userWith>
  beforeAll(async () => {
    a = (await createCompany()).id; b = (await createCompany()).id
    plant = (await createPlant(a)).id
    const employee = await createEmployee({ companyId: a, plantId: plant }); employeeId = employee.id
    hr = userWith(employee, [{ access: { ORGANIZATION: 'WRITE', LETTER_TEMPLATES: 'WRITE' }, rows: [row(a, null, null)] }])
  })
  afterAll(() => prisma.$disconnect())
  it('serves logos as shared identity metadata, hides storage keys and rejects stale/outside/partial writes', async () => {
    const current = (await companiesService.listCompaniesFor(hr)).find(c => c.id === a)!
    expect(current).not.toHaveProperty('logoStorageKey')
    const file = new File([png], 'logo.png', { type: 'image/png' })
    await expect(companiesService.uploadLogoFor(hr, { id: b, expectedUpdatedAt: current.updatedAt, file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const partial = userWith({ id: hr.employeeId, employeeCode: hr.employeeCode }, [{ access: { ORGANIZATION: 'WRITE' }, rows: [row(a, plant, null)] }])
    await expect(companiesService.uploadLogoFor(partial, { id: a, expectedUpdatedAt: current.updatedAt, file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(companiesService.uploadLogoFor(hr, { id: a, expectedUpdatedAt: current.updatedAt, file: new File(['<svg/>'], 'logo.png') })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const saved = await companiesService.uploadLogoFor(hr, { id: a, expectedUpdatedAt: current.updatedAt, file })
    expect(saved.hasLogo).toBe(true); expect(saved).not.toHaveProperty('logoStorageKey')
    const own = userWith({ id: hr.employeeId, employeeCode: hr.employeeCode }, [])
    expect(Buffer.from(await (await companiesService.logoFor(own, { id: a })).arrayBuffer())).toEqual(png)
    await expect(companiesService.removeLogoFor(hr, { id: a, expectedUpdatedAt: new Date(0) })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await companiesService.removeLogoFor(hr, { id: a, expectedUpdatedAt: saved.updatedAt })).hasLogo).toBe(false)
    await expect(companiesService.logoFor(own, { id: a })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
  it('filters company templates and enforces company ownership in the final writers', async () => {
    const shared = await letterTemplatesService.createTemplateFor(system, { kind: 'PAYSLIP', name: `Shared ${a}`, body })
    const owned = await letterTemplatesService.createTemplateFor(hr, { companyId: a, kind: 'PAYSLIP', name: `Company ${a}`, body })
    const other = await letterTemplatesService.createTemplateFor(system, { companyId: b, kind: 'PAYSLIP', name: `Company ${b}`, body })
    await expect(letterTemplatesService.createTemplateFor(hr, { kind: 'PAYSLIP', name: 'Unauthorized shared', body })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect((await letterTemplatesService.listTemplates(hr)).map(t => t.id)).toEqual(expect.arrayContaining([shared.id, owned.id]))
    expect((await letterTemplatesService.listTemplates(hr)).map(t => t.id)).not.toContain(other.id)
    await expect(letterTemplatesService.setImageFor(hr, { id: other.id, part: 'HEADER', imageId: null })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(letterTemplatesService.getTemplateFor(hr, other.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await letterTemplatesService.listPayslipTemplates(a)).map(t => t.id)).not.toContain(other.id)
    await expect(letterTemplatesService.assertPayslipTemplate(other.id, a)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const letter = await letterTemplatesService.createTemplateFor(system, { companyId: b, kind: 'CONFIRMATION_LETTER', name: `Letter ${b}`, body })
    await expect(letterTemplatesService.writeLetter({ companyId: a, templateId: letter.id, kind: 'CONFIRMATION_LETTER', title: 'Wrong company', values: {}, blocks: {} })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    // Whose template (the user, 2026-12-23 - replaces "ownership is set when created"): its company changes while no
    // letter was written from it - with Edit over the old and the new company
    await expect(letterTemplatesService.updateTemplateFor(hr, { id: owned.id, companyId: b })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const movable = await letterTemplatesService.createTemplateFor(system, { companyId: a, kind: 'CONFIRMATION_LETTER', name: `Movable ${a}`, body })
    expect(movable.ownerChoices).toBe('ANY')
    expect((await letterTemplatesService.updateTemplateFor(system, { id: movable.id, companyId: b })).companyId).toBe(b)
    expect((await letterTemplatesService.updateTemplateFor(system, { id: movable.id, companyId: null })).companyId).toBeNull()
    // a company's template that was used stays that company's
    await prisma.employeeLetter.create({ data: { employeeId, kind: 'CONFIRMATION_LETTER', letterTemplateId: letter.id, letterNumber: `BRANDING-${a}`, letterDate: new Date(), storageKey: `test-branding-${a}`, sha256: '0'.repeat(64), issuedAt: new Date(), issuedById: 0, createdById: 0, updatedById: 0 }, select: { id: true } })
    await expect(letterTemplatesService.updateTemplateFor(system, { id: letter.id, companyId: a })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await letterTemplatesService.getTemplateFor(system, letter.id)).ownerChoices).toEqual([])
    // a shared template used in one company only: it may become that company's own - no other's - and is then fixed
    await prisma.employeeLetter.create({ data: { employeeId, kind: 'CONFIRMATION_LETTER', letterTemplateId: movable.id, letterNumber: `BRANDING-M-${a}`, letterDate: new Date(), storageKey: `test-branding-m-${a}`, sha256: '0'.repeat(64), issuedAt: new Date(), issuedById: 0, createdById: 0, updatedById: 0 }, select: { id: true } })
    expect((await letterTemplatesService.getTemplateFor(system, movable.id)).ownerChoices).toEqual([a])
    await expect(letterTemplatesService.updateTemplateFor(system, { id: movable.id, companyId: b })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('only') })
    expect((await letterTemplatesService.updateTemplateFor(system, { id: movable.id, companyId: a })).companyId).toBe(a)
    await expect(letterTemplatesService.updateTemplateFor(system, { id: movable.id, companyId: null })).rejects.toMatchObject({ code: 'CONFLICT' })
    // a shared template used in two companies stays shared
    const both = await letterTemplatesService.createTemplateFor(system, { kind: 'CONFIRMATION_LETTER', name: `Both ${a}`, body })
    const elsewhere = await createEmployee({ companyId: b, plantId: (await createPlant(b)).id })
    await prisma.employeeLetter.create({ data: { employeeId: employeeId, kind: 'CONFIRMATION_LETTER', letterTemplateId: both.id, letterNumber: `BRANDING-BA-${a}`, letterDate: new Date(), storageKey: `test-branding-ba-${a}`, sha256: '0'.repeat(64), issuedAt: new Date(), issuedById: 0, createdById: 0, updatedById: 0 }, select: { id: true } })
    await prisma.employeeLetter.create({ data: { employeeId: elsewhere.id, kind: 'CONFIRMATION_LETTER', letterTemplateId: both.id, letterNumber: `BRANDING-BB-${a}`, letterDate: new Date(), storageKey: `test-branding-bb-${a}`, sha256: '0'.repeat(64), issuedAt: new Date(), issuedById: 0, createdById: 0, updatedById: 0 }, select: { id: true } })
    expect((await letterTemplatesService.getTemplateFor(system, both.id)).ownerChoices).toEqual([])
    for (const companyId of [a, b]) await expect(letterTemplatesService.updateTemplateFor(system, { id: both.id, companyId })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('stays shared') })
  })
  it('renders LOI and salary-slip defaults with the target company logo/address, and preserves a custom header override', async () => {
    const current = await companiesService.getCompany(a)
    await companiesService.uploadLogoFor(hr, { id: a, expectedUpdatedAt: current.updatedAt, file: new File([png], 'logo.png', { type: 'image/png' }) })
    const brandedBody = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { name: 'company' } }, { type: 'text', text: ' — ' }, { type: 'field', attrs: { name: 'company_address' } }] }] }
    const loi = await letterTemplatesService.createTemplateFor(hr, { companyId: a, kind: 'LETTER_OF_INTENT', name: `Branded LOI ${a}`, body: brandedBody })
    for (const part of ['FOOTER', 'SIGNATURE'] as const) await letterTemplatesService.uploadImageFor(hr, { id: loi.id, part, file: new File([png], part + '.png', { type: 'image/png' }) })
    expect((await letterTemplatesService.getTemplateFor(hr, loi.id)).ready).toBe(true)
    expect(await letterTemplatesService.listTemplatesToSend('LETTER_OF_INTENT', 'OVERSEAS', a)).toMatchObject({ suggestedId: loi.id })
    const render = vi.spyOn(pdf, 'renderLetterPdf')
    try {
      const letter = await letterTemplatesService.writeLetter({ companyId: a, templateId: loi.id, kind: 'LETTER_OF_INTENT', title: 'Synthetic LOI', values: { company: 'Untrusted name', company_address: 'Untrusted address' }, blocks: {} })
      expect(letter.subarray(0, 5).toString()).toBe('%PDF-')
      expect(render.mock.calls.at(-1)![0].companyIdentity).toMatchObject({ name: current.name, address: 'Test street 1, Dubai', logo: new Uint8Array(png) })
      expect(JSON.stringify(render.mock.calls.at(-1)![0].doc)).not.toContain('Untrusted')
      const salary = await letterTemplatesService.createTemplateFor(hr, { companyId: a, kind: 'PAYSLIP', name: `Branded salary ${a}`, body: { type: 'doc', content: [...brandedBody.content, { type: 'letterBlock', attrs: { name: 'pay_table' } }, { type: 'paragraph', content: [{ type: 'field', attrs: { name: 'net_pay' } }] }] } })
      const day = new Date(Date.UTC(2026, 10, 1))
      const slip = await letterTemplatesService.writePayslip(salary.id, {
        companyId: a, company: current.name, companyAddress: 'Test street 1, Dubai', payMonth: day, payFrom: day, payTo: day,
        name: 'Synthetic employee', employeeCode: 'QA001', designation: null, department: 'QA', location: 'Dubai', joiningDate: day, leavingDate: null,
        periodDays: 1, paidDays: 1, unpaidDays: 0, bankName: null, bankAccount: null, pan: null, uan: null, pfNumber: null, esicNumber: null,
        earnings: [{ name: 'Salary', monthly: 100, amount: 100 }], deductions: [], leave: [], madeOn: day,
      })
      expect(slip.subarray(0, 5).toString()).toBe('%PDF-')
      expect(render.mock.calls.at(-1)![0].companyIdentity?.logo).toEqual(new Uint8Array(png))
      await letterTemplatesService.uploadImageFor(hr, { id: loi.id, part: 'HEADER', file: new File([png], 'header.png', { type: 'image/png' }) })
      await letterTemplatesService.writeLetter({ companyId: a, templateId: loi.id, kind: 'LETTER_OF_INTENT', title: 'Custom LOI', values: {}, blocks: {} })
      expect(render.mock.calls.at(-1)![0].header).toEqual(new Uint8Array(png))
      await letterTemplatesService.setImageFor(hr, { id: loi.id, part: 'HEADER', imageId: null })
      await letterTemplatesService.writeLetter({ companyId: a, templateId: loi.id, kind: 'LETTER_OF_INTENT', title: 'Restored company default', values: {}, blocks: {} })
      expect(render.mock.calls.at(-1)![0].header).toBeUndefined()
      expect(render.mock.calls.at(-1)![0].companyIdentity?.logo).toEqual(new Uint8Array(png))
    } finally { render.mockRestore() }
  })

})
