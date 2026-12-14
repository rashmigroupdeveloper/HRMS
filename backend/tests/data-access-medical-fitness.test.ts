import { createApprovedCandidate } from './helpers/candidates.js'
import { createdBy, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { candidatesService } from '#modules/candidates'
import { employeesService } from '#modules/employees'
import { designationsService } from '#modules/organization'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getChecklist } from '../src/modules/candidates/joining/joining.service.js'
import { joiningFormSchema, medicalAnswersMissing } from '../src/modules/candidates/joining-form/joining-form.schema.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// HR's fitness declaration and the medical report after joining (the user, 2026-12-14): joining waits for a Fit
// declaration (Unfit blocks), the report may come later on the employee; both only inside the data access.
describe('medical fitness declaration and the report after joining', () => {
  let companyA: number
  let companyB: number
  let inA: number
  let inB: number
  let employeeA: Awaited<ReturnType<typeof createEmployee>>
  let employeeB: Awaited<ReturnType<typeof createEmployee>>
  const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
  // Onboarding Edit + Medical View over company A
  let hrA: ReturnType<typeof userWith>
  let hrNoMedical: ReturnType<typeof userWith>
  let medicalA: ReturnType<typeof userWith>
  let medicalViewA: ReturnType<typeof userWith>

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    const plantA = (await createPlant(companyA)).id
    const plantB = (await createPlant(companyB)).id
    const designationId = (await designationsService.createDesignation({ name: `Medical Test Designation ${companyA}-${Date.now()}` }, SYSTEM_ACTOR)).id
    const offer = (companyId: number, plantId: number) => ({
      firstName: 'Candidate',
      mobile: '9876543210',
      companyId,
      plantId,
      designationId,
      joiningType: 'REGULAR' as const,
      employmentType: 'PERMANENT' as const,
      workforceCategory: 'WHITE_COLLAR' as const,
      annualCtc: 1_200_000,
      proposedJoiningDate: new Date(Date.UTC(2027, 0, 15)),
    })
    inA = (await createApprovedCandidate(offer(companyA, plantA), admin)).id
    inB = (await createApprovedCandidate(offer(companyB, plantB), admin)).id
    // synthetic: the offers accepted (the flow up to acceptance is tested elsewhere)
    await prisma.candidate.updateMany({ where: { id: { in: [inA, inB] } }, data: { status: 'ACCEPTED' } })
    hrA = userWith({ id: 0, employeeCode: 'HRA' }, [{ access: { ONBOARDING: 'WRITE', MEDICAL: 'READ' }, rows: [row(companyA, null, null)] }])
    hrNoMedical = userWith({ id: 0, employeeCode: 'HRN' }, [{ access: { ONBOARDING: 'WRITE' }, rows: [row(companyA, null, null)] }])
    employeeA = await createEmployee({ companyId: companyA, plantId: plantA })
    employeeB = await createEmployee({ companyId: companyB, plantId: plantB })
    // a joining record for each (they joined through onboarding, the report not in yet)
    for (const e of [employeeA, employeeB]) {
      await prisma.employeeOnboarding.create({ data: { employeeId: e.id, completedAt: new Date(), completedById: SYSTEM_ACTOR, medicalDeclaration: 'FIT', medicalDeclaredAt: new Date(), medicalDeclaredById: SYSTEM_ACTOR, ...createdBy(SYSTEM_ACTOR) } })
    }
    medicalA = userWith({ id: 0, employeeCode: 'MEDA' }, [{ access: { EMPLOYEES: 'READ', MEDICAL: 'WRITE' }, rows: [row(companyA, null, null)] }])
    medicalViewA = userWith({ id: 0, employeeCode: 'MEDV' }, [{ access: { EMPLOYEES: 'READ', MEDICAL: 'READ' }, rows: [row(companyA, null, null)] }])
  })
  afterAll(() => prisma.$disconnect())

  const medicalItem = async (id: number) => (await getChecklist(id)).items.find((i) => i.key === 'medical')!

  it('joining waits for a Fit declaration; Unfit - declared or reported - blocks it', async () => {
    expect(await medicalItem(inA)).toMatchObject({ ok: false, required: true })
    await expect(candidatesService.declareMedical({ id: inA, declaration: 'UNFIT' }, hrA)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await candidatesService.declareMedical({ id: inA, declaration: 'UNFIT', note: 'Synthetic reason' }, hrA)
    expect(await medicalItem(inA)).toMatchObject({ ok: false, detail: 'Declared Unfit' })
    const declared = await candidatesService.declareMedical({ id: inA, declaration: 'FIT' }, hrA)
    expect(declared).toMatchObject({ medicalDeclaration: 'FIT', medicalDeclarationNote: null })
    expect(await medicalItem(inA)).toMatchObject({ ok: true })
    // the report is a reminder only - until it says Unfit
    expect((await getChecklist(inA)).items.find((i) => i.key === 'medicalReport')).toMatchObject({ ok: false, required: false })
    await candidatesService.recordMedical({ id: inA, result: 'UNFIT', examDate: new Date(Date.UTC(2026, 0, 5)), examiner: 'Synthetic Clinic' }, hrA)
    expect(await medicalItem(inA)).toMatchObject({ ok: false, detail: 'The medical report says Unfit' })
  })

  it('declaring needs Medical View and the candidate inside the Onboarding data access', async () => {
    await expect(candidatesService.declareMedical({ id: inA, declaration: 'FIT' }, hrNoMedical)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(candidatesService.declareMedical({ id: inB, declaration: 'FIT' }, hrA)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('records the report after joining only with Medical Edit inside the data access, never one\'s own', async () => {
    const report = { result: 'FIT' as const, examDate: new Date(Date.UTC(2026, 0, 5)), examiner: 'Synthetic Clinic' }
    expect(await employeesService.recordMedicalReport({ employeeCode: employeeA.employeeCode, ...report }, medicalA)).toMatchObject({ medicalResult: 'FIT', medicalExaminer: 'Synthetic Clinic' })
    await expect(employeesService.recordMedicalReport({ employeeCode: employeeB.employeeCode, ...report }, medicalA)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(employeesService.recordMedicalReport({ employeeCode: employeeA.employeeCode, ...report }, medicalViewA)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const own = userWith(employeeA, [{ access: { EMPLOYEES: 'READ', MEDICAL: 'WRITE' }, rows: [row(companyA, null, null)] }])
    await expect(employeesService.recordMedicalReport({ employeeCode: employeeA.employeeCode, ...report }, own)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('the joining form needs every yes / no medical question answered, with details when "Yes"', () => {
    const answered = {
      takesMedication: false, hasPhysicalLimitations: false, hadSurgery: false, hasAllergies: true, allergies: 'Synthetic allergy',
      hasHereditaryCondition: false, needsHealthLeave: false, smokes: false, drinksAlcohol: false, exercisesRegularly: false,
      needsEmergencyCare: false, consent: true as const,
    }
    expect(medicalAnswersMissing(answered)).toEqual([])
    expect(joiningFormSchema.shape.medical.safeParse(answered).success).toBe(true)
    const { smokes: _smokes, allergies: _allergies, ...partial } = answered
    expect(medicalAnswersMissing(partial).map((p) => p.field)).toEqual(['allergies', 'smokes'])
    expect(joiningFormSchema.shape.medical.safeParse(partial).success).toBe(false)
  })
})
