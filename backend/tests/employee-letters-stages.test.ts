import * as pdf from '#core/pdf/letter-pdf'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createdBy, prisma } from '#core/db/prisma'
import { offerLettersService } from '#modules/candidates'
import { employeeLettersService } from '#modules/employee-letters'
import { letterTemplatesService } from '#modules/letter-templates'
import { designationsService } from '#modules/organization'
import { createApprovedCandidate } from './helpers/candidates.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { userWith } from './helpers/users.js'

// HR's appointment and confirmation letters (the user, 2026-12-14): the appointment letter prints the probation months,
// the stages' pay (a percentage letter's "X% of the confirmed CTC") and the salary's first day; a confirmation letter the
// salary of its confirmation date ("with salary revision"); HR picks the appointment letter at joining, pre-selected
// from the offer.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=', 'base64')
const system = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const field = (name: string) => ({ type: 'field', attrs: { name } })
const doc = (...names: string[]) => ({ type: 'doc', content: names.map((n) => ({ type: 'paragraph', content: [{ type: 'text', text: `${n}: ` }, field(n)] })) })
const day = (s: string) => new Date(`${s}T00:00:00.000Z`)
// a template that can be written: a header and a stamp + signature (the footer is optional)
async function readyTemplate(input: Parameters<typeof letterTemplatesService.createTemplateFor>[1]) {
  const t = await letterTemplatesService.createTemplateFor(system, input)
  for (const part of ['HEADER', 'SIGNATURE'] as const) await letterTemplatesService.uploadImageFor(system, { id: t.id, part, file: new File([png], 'image.png', { type: 'image/png' }) })
  return t.id
}

describe('appointment and confirmation letters from HR', () => {
  let companyId: number, plantId: number, employeeCode: string, employeeId: number
  beforeAll(async () => {
    companyId = (await createCompany()).id
    plantId = (await createPlant(companyId)).id
    const e = await createEmployee({ companyId, plantId })
    employeeCode = e.employeeCode
    employeeId = e.id
    // joined 01 Jan 2026 on 70,000 a month; probation to 30 Jun 2026; 1,00,000 a month planned after confirmation
    await prisma.employee.update({ where: { id: employeeId }, data: { probationEndDate: day('2026-06-30') } })
    await prisma.employeeSalary.create({ data: { employeeId, effectiveFrom: day('2026-01-01'), annualCtc: 840000, currency: 'INR', reason: 'OTHER', ...createdBy(0) } })
    await prisma.employeeStagePay.create({ data: { employeeId, stage: 'CONFIRMED', annualCtc: 1200000, currency: 'INR', ...createdBy(0) } })
  })
  afterAll(() => prisma.$disconnect())

  it('prints the probation months, the probation % of the confirmed pay and the salary start on an appointment letter', async () => {
    const templateId = await readyTemplate({
      companyId, kind: 'APPOINTMENT_LETTER', name: `Appointment (Percentage) ${companyId}`,
      body: doc('probation_months', 'probation_pay_percent', 'probation_withheld_percent', 'confirmed_monthly_ctc', 'salary_from'),
    })
    const render = vi.spyOn(pdf, 'renderLetterPdf')
    try {
      await employeeLettersService.previewLetter({ employeeCode, kind: 'APPOINTMENT_LETTER', templateId }, system)
      const printed = JSON.stringify(render.mock.calls.at(-1)![0].doc)
      expect(printed).toContain('"6"')
      expect(printed).toContain('"70"')
      expect(printed).toContain('"30"')
      expect(printed).toContain('1,00,000')
      expect(printed).toContain('01 Jan 2026')
    } finally {
      render.mockRestore()
    }
  })

  it("prints the salary of the confirmation date on a confirmation letter (HR's \"with salary revision\")", async () => {
    await prisma.employee.update({ where: { id: employeeId }, data: { confirmationDate: day('2026-07-01') } })
    await prisma.employeeSalary.create({ data: { employeeId, effectiveFrom: day('2026-07-01'), annualCtc: 1200000, currency: 'INR', reason: 'CONFIRMATION', ...createdBy(0) } })
    const templateId = await readyTemplate({ companyId, kind: 'CONFIRMATION_LETTER', name: `Confirmation (revision) ${companyId}`, body: doc('confirmation_date', 'annual_ctc') })
    const render = vi.spyOn(pdf, 'renderLetterPdf')
    try {
      await employeeLettersService.previewLetter({ employeeCode, kind: 'CONFIRMATION_LETTER', templateId, letterDate: day('2026-07-01') }, system)
      expect(JSON.stringify(render.mock.calls.at(-1)![0].doc)).toContain('12,00,000')
      await employeeLettersService.previewLetter({ employeeCode, kind: 'CONFIRMATION_LETTER', templateId, letterDate: day('2026-06-15') }, system)
      expect(JSON.stringify(render.mock.calls.at(-1)![0].doc)).toContain('8,40,000')
    } finally {
      render.mockRestore()
    }
  })

  it('leaves the appointment letter for later when HR chooses so at joining', async () => {
    expect(await employeeLettersService.issueAppointmentOnJoining(employeeCode, 0, null)).toMatchObject({ issued: false, reason: expect.stringContaining('later') })
  })

  it('pre-selects the appointment letter from the offer: percentage when the confirmed pay is above, else full', async () => {
    const designationId = (await designationsService.createDesignation({ name: `Appointment guess ${companyId}` }, 0)).id
    const ready = (name: string) => readyTemplate({ companyId, kind: 'APPOINTMENT_LETTER', joiningType: 'REGULAR', name, body: doc('name') })
    const full = await ready(`Guess - Appointment Letter (Full) ${companyId}`)
    const percentage = await ready(`Guess - Appointment Letter (Percentage) ${companyId}`)
    const base = {
      firstName: 'Guess', lastName: String(companyId), mobile: '9000000700', personalEmail: 'guess@demo.example', companyId, plantId, designationId,
      joiningType: 'REGULAR' as const, employmentType: 'PERMANENT' as const, workforceCategory: 'WHITE_COLLAR' as const, annualCtc: 840000,
      proposedJoiningDate: day('2099-01-15'), offerValidUntil: day('2099-01-10'),
    }
    const plain = await createApprovedCandidate(base, system)
    expect((await offerLettersService.listTemplatesForOffer(plain.id, 'APPOINTMENT_LETTER', system)).suggestedId).toBe(full)
    const staged = await createApprovedCandidate({ ...base, stagePays: [{ stage: 'CONFIRMED', annualCtc: 1200000, performancePayAnnual: null, salaryLines: [] }] }, system)
    expect((await offerLettersService.listTemplatesForOffer(staged.id, 'APPOINTMENT_LETTER', system)).suggestedId).toBe(percentage)

    // HR's LOIs print the position: "post of Designation (Position) - Department" (2026-12-14) - the candidate's own
    // (compulsory since 2026-12-18), else, on a candidate from before, the approved vacancy's
    const loi = await readyTemplate({ companyId, kind: 'LETTER_OF_INTENT', name: `LOI with position ${companyId}`, body: doc('designation', 'position') })
    const own = await prisma.candidate.findUniqueOrThrow({ where: { id: plain.id }, select: { position: { select: { id: true, name: true } } } })
    const render = vi.spyOn(pdf, 'renderLetterPdf')
    try {
      await offerLettersService.previewOfferLetter(plain.id, loi, system)
      expect(JSON.stringify(render.mock.calls.at(-1)![0].doc)).toContain(own.position!.name)
    } finally {
      render.mockRestore()
    }
    await prisma.candidate.update({ where: { id: plain.id }, data: { positionId: null }, select: { id: true } })
    await expect(offerLettersService.previewOfferLetter(plain.id, loi, system)).rejects.toThrow('Position')
    const position = await prisma.position.create({ data: { name: `Process Engineer ${companyId}`, ...createdBy(0) }, select: { id: true } })
    const vacancy = (await prisma.candidate.findUniqueOrThrow({ where: { id: plain.id }, select: { approvedPositionId: true } })).approvedPositionId!
    await prisma.approvedPosition.update({ where: { id: vacancy }, data: { positionId: position.id } })
    const fromVacancy = vi.spyOn(pdf, 'renderLetterPdf')
    try {
      await offerLettersService.previewOfferLetter(plain.id, loi, system)
      expect(JSON.stringify(fromVacancy.mock.calls.at(-1)![0].doc)).toContain(`Process Engineer ${companyId}`)
    } finally {
      fromVacancy.mockRestore()
    }
  })
})
