import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EvaluationCriterion, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { evaluationInput } from '../src/modules/probation-reviews/probation-reviews.schema.js'
import * as reviewsRepository from '../src/modules/probation-reviews/probation-reviews.repository.js'
import { today } from '#shared/utils/dates'
import { addDays } from '#shared/utils/time'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { probationReviewsService } from '#modules/probation-reviews'
import { designationsService, salaryComponentsService } from '#modules/organization'
import * as statutoryService from '../src/modules/payroll/statutory/statutory.service.js'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import { createApprovedCandidate } from './helpers/candidates.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { row, userWith } from './helpers/users.js'

// Employment stages (approved by the user 2026-12-12): Trainee -> Probation -> Confirmed, the pay of each stage fixed on
// the offer, each move a review's decision.
const by = { createdById: 0, updatedById: 0 }
const tag = Math.random().toString(36).slice(2, 7)
type Viewer = ReturnType<typeof userWith>

afterAll(() => prisma.$disconnect())

describe('employment stages', () => {
  let companyId: number, plantId: number, designationId: number, basisId: number
  let hr: Viewer, manager: Viewer, reviewer: Viewer, outside: Viewer
  const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })

  beforeAll(async () => {
    companyId = (await createCompany()).id
    plantId = (await createPlant(companyId)).id
    designationId = (await designationsService.createDesignation({ name: `Stages ${tag}` }, SYSTEM_ACTOR)).id
    basisId = (await salaryComponentsService.createSalaryComponent({ name: `Stages basis ${tag}`, kind: 'EARNING', displayOrder: 1, enteredMonthly: false }, SYSTEM_ACTOR)).id
    const m = await createEmployee({ companyId, plantId })
    await giveLogin(m.id, [])
    manager = userWith(m, [])
    const h = await createEmployee({ companyId, plantId })
    hr = userWith(h, [{ access: { PROBATION_REVIEWS: 'WRITE', SALARY: 'WRITE', EMPLOYEES: 'WRITE', APPROVAL_CHAINS: 'WRITE' }, rows: [row(companyId, null, null)] }])
    const other = (await createCompany()).id
    outside = userWith(h, [{ access: { PROBATION_REVIEWS: 'WRITE', SALARY: 'WRITE', EMPLOYEES: 'WRITE' }, rows: [row(other, null, null)] }])
    const r = await createEmployee({ companyId, plantId })
    const role = await createRole()
    await giveLogin(r.id, [{ roleId: role.id, companyId }])
    reviewer = { ...userWith(r, []), activeRoleId: role.id }
    // the training review has its own chain (the user, 2026-12-12)
    await chainsService.saveChain(hr, { kind: 'TRAINING_REVIEW', companyId, steps: [{ approverType: 'ROLE', roleId: role.id, seesConfidential: true }] })
  })

  const offer = (terms: Record<string, unknown>) =>
    createApprovedCandidate(
      {
        firstName: 'Stage',
        lastName: `Test ${tag}`,
        mobile: '9876543210',
        companyId,
        plantId,
        designationId,
        joiningType: 'CONSULTANT_INTERN',
        employmentType: 'TRAINEE',
        workforceCategory: 'WHITE_COLLAR',
        annualCtc: 600_000,
        proposedJoiningDate: new Date(Date.UTC(2099, 0, 15)),
        ...terms,
      } as Parameters<typeof createApprovedCandidate>[0],
      admin,
    )

  it('an offer: a trainee has training months instead of a contract end, and each stage pays at least the one before', async () => {
    await expect(offer({})).rejects.toThrow('training months')
    await expect(offer({ trainingMonths: 6, contractEndDate: new Date(Date.UTC(2099, 6, 15)) })).rejects.toThrow('training months instead of a contract end date')
    await expect(offer({ trainingMonths: 6, stagePays: [{ stage: 'PROBATION', annualCtc: 500_000 }] })).rejects.toThrow('cannot be less than the training pay')
    await expect(offer({ trainingMonths: 6, stagePays: [{ stage: 'PROBATION', annualCtc: 840_000 }, { stage: 'CONFIRMED', annualCtc: 700_000 }] })).rejects.toThrow('cannot be less than the probation pay')
    // a permanent offer starts at probation: no training, no probation pay of its own
    await expect(offer({ joiningType: 'REGULAR', employmentType: 'PERMANENT', trainingMonths: 6 })).rejects.toThrow('Only a trainee offer has training months')
    await expect(offer({ joiningType: 'REGULAR', employmentType: 'PERMANENT', stagePays: [{ stage: 'PROBATION', annualCtc: 700_000 }] })).rejects.toThrow('probation pay of its own')
    await expect(offer({ trainingMonths: 6, stagePays: [] })).rejects.toThrow('pay after confirmation')
    await expect(offer({ joiningType: 'REGULAR', employmentType: 'PERMANENT', stagePays: [] })).rejects.toThrow('pay after confirmation')

    const c = await offer({ trainingMonths: 6, noticeMonthsTraining: '1M', probationMonths: 6, stagePays: [{ stage: 'PROBATION', annualCtc: 840_000 }, { stage: 'CONFIRMED', annualCtc: 1_200_000, performancePayAnnual: 120_000 }] })
    expect(c.trainingMonths).toBe(6)
    expect(c.stagePays.map((s) => [s.stage, s.annualCtc])).toEqual([['PROBATION', 840_000], ['CONFIRMED', 1_200_000]])
  })

  it('planned pay: only the stages ahead, never less than the salary in force, never one\'s own, outside scope not found', async () => {
    const e = await createEmployee({ companyId, plantId })
    await prisma.employee.update({ where: { id: e.id }, data: { trainingEndDate: addDays(today(), -1), probationEndDate: addDays(today(), 180), employmentType: 'TRAINEE', reportingManagerId: manager.employeeId, ...by } })
    await prisma.$transaction((tx) => employeesService.saveSalary(e.id, { salaryStructureId: null, effectiveFrom: new Date('2026-01-01'), annualCtc: 120_000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basisId, monthlyAmount: 10_000 }] }, false, 0, tx))
    expect(await employeesService.stagePay(hr, e.employeeCode)).toMatchObject({ stage: 'TRAINEE', stagesAhead: ['PROBATION', 'CONFIRMED'], canChange: true })
    await expect(employeesService.saveStagePay(hr, { employeeCode: e.employeeCode, stages: [{ stage: 'PROBATION', annualCtc: 100_000, performancePayAnnual: null, lines: [] }] })).rejects.toThrow('cannot be less than the salary in force')
    await expect(employeesService.saveStagePay(hr, { employeeCode: e.employeeCode, stages: [{ stage: 'PROBATION', annualCtc: 180_000, performancePayAnnual: null, lines: [] }, { stage: 'CONFIRMED', annualCtc: 150_000, performancePayAnnual: null, lines: [] }] })).rejects.toThrow('cannot be less than the probation pay')
    await expect(employeesService.saveStagePay(outside, { employeeCode: e.employeeCode, stages: [] })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(employeesService.saveStagePay(userWith(e, [{ access: { SALARY: 'WRITE', EMPLOYEES: 'WRITE' }, rows: [row(companyId, null, null)] }]), { employeeCode: e.employeeCode, stages: [] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const saved = await employeesService.saveStagePay(hr, { employeeCode: e.employeeCode, stages: [{ stage: 'PROBATION', annualCtc: 180_000, performancePayAnnual: null, lines: [{ salaryComponentId: basisId, monthlyAmount: 15_000 }] }, { stage: 'CONFIRMED', annualCtc: 240_000, performancePayAnnual: null, lines: [] }] })
    expect(saved.stages.map((s) => [s.stage, s.annualCtc, s.currency])).toEqual([['PROBATION', 180_000, 'INR'], ['CONFIRMED', 240_000, 'INR']])

    // the training review: due on the planned training end, pre-filled with the planned probation pay
    const rows = await probationReviewsService.list(manager, { from: addDays(today(), -5), to: today() })
    expect(rows.find((r) => r.employeeCode === e.employeeCode)).toMatchObject({ stage: 'TRAINING' })
    const review = await probationReviewsService.start(hr, e.employeeCode)
    expect(review).toMatchObject({ stage: 'TRAINING', plannedPay: { annualCtc: 180_000 } })
    // the manager rates every criterion 1-10 (the user, 2026-12-13)
    const criteria = Object.keys(EvaluationCriterion) as (keyof typeof EvaluationCriterion)[]
    const ratings = criteria.map((criterion, i) => ({ criterion, score: i % 2 ? 7 : 9 }))
    const evaluation = { id: review.id, recommendation: 'CONFIRM' as const, notes: 'Training completed well, ready for probation', ratings }
    expect(evaluationInput.safeParse({ ...evaluation, ratings: ratings.slice(1) }).success).toBe(false)
    expect(evaluationInput.safeParse({ ...evaluation, ratings: [{ ...ratings[0]!, score: 11 }, ...ratings.slice(1)] }).success).toBe(false)
    await probationReviewsService.evaluate(manager, evaluation)
    expect(await probationReviewsService.get(hr, { id: review.id })).toMatchObject({ averageRating: 8 })
    const base = { id: review.id, outcome: 'CONFIRM' as const, notes: 'Moved into probation after the training review', effectiveFrom: today() }
    const salary = { annualCtc: 180_000, performancePayAnnual: null, currency: 'INR', lines: [{ salaryComponentId: basisId, monthlyAmount: 15_000 }] }
    await expect(probationReviewsService.propose(hr, { ...base, salary })).rejects.toThrow('planned end of the probation')
    await expect(probationReviewsService.propose(hr, { ...base, probationEndDate: addDays(today(), 180), templateId: 1, salary })).rejects.toThrow('writes no confirmation letter')
    await expect(probationReviewsService.propose(hr, { ...base, probationEndDate: addDays(today(), 180), salary, salaryFrom: new Date('2025-12-01') })).rejects.toThrow('cannot start before the training did')
    // the new salary goes back 30 days (arrears for a late move)
    const salaryFrom = addDays(today(), -30)
    const sent = await probationReviewsService.propose(hr, { ...base, probationEndDate: addDays(today(), 180), salary, salaryFrom })
    // PF is recorded after the approval only (the user, 2026-12-13)
    const pf = { applicable: true, epsMember: false }
    await expect(probationReviewsService.recordPf(hr, { id: review.id, pf })).rejects.toThrow('once a move into probation is approved')
    const request = await approvalsService.getRequest(reviewer, sent.approvalRequestId!)
    expect(request.kinds.map((k) => k.kind)).toEqual(['TRAINING_REVIEW'])
    await approvalsService.decide(reviewer, { id: sent.approvalRequestId!, approve: true })

    const applied = await probationReviewsService.get(hr, { id: review.id })
    expect(applied.applyError).toBeNull()
    expect(applied.appliedAt).not.toBeNull()
    const after = await employeesService.stagePay(hr, e.employeeCode)
    expect(after).toMatchObject({ stage: 'PROBATION', probationStartDate: today(), probationEndDate: addDays(today(), 180), stagesAhead: ['CONFIRMED'] })
    // the planned probation pay is used; the confirmed one stays ahead
    expect(after.stages.map((s) => s.stage)).toEqual(['CONFIRMED'])
    // approved and applied: its PF details are asked for; a UAN only with IDs, bank & statutory Edit; no UAN yet - PF deducted
    // from the move all the same, deposited once it comes
    expect(applied).toMatchObject({ needsPf: true, canRecordPf: true })
    // the pay run warns about them until the PF details are recorded (MOVE_PF_PENDING, 2026-12-13)
    expect((await reviewsRepository.listPfPending([e.id], today())).map((r) => r.employeeId)).toEqual([e.id])
    expect(await reviewsRepository.listPfPending([e.id], addDays(today(), -1))).toEqual([])
    await expect(probationReviewsService.recordPf(hr, { id: review.id, pf: { ...pf, uan: '100000000001' } })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await probationReviewsService.recordPf(hr, { id: review.id, pf })).toMatchObject({ needsPf: false, pfApplicable: true, epsMember: false })
    expect(await reviewsRepository.listPfPending([e.id], today())).toEqual([])
    await expect(probationReviewsService.recordPf(hr, { id: review.id, pf })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await employeesService.listSalaries(e.id))[0]).toMatchObject({ annualCtc: 180_000, reason: 'PROBATION_START', effectiveFrom: salaryFrom })
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: e.id }, select: { employmentType: true } })).employmentType).toBe('PERMANENT')
    expect(await prisma.employeeStatutory.findUniqueOrThrow({ where: { employeeId: e.id }, select: { pfApplicable: true, epsMember: true, uan: true } })).toEqual({ pfApplicable: true, epsMember: false, uan: null })
    // now in probation: the next review is the probation review, due on the probation end
    expect((await probationReviewsService.list(manager, { from: addDays(today(), 170), to: addDays(today(), 190) })).find((r) => r.employeeCode === e.employeeCode)).toMatchObject({ stage: 'PROBATION' })
  })

  it('EPS on joining PF: the age limit, an earlier membership, a new member within the PF wage ceiling only', () => {
    const base = { onDate: new Date('2027-01-01'), dateOfBirth: new Date('2000-01-01'), wasEpfMember: null, wasEpsMember: null, firstEpfEnrolledOn: null, memberBeforeSep2014: null, firstEpfWages: null, firstCeiling: null, hasUan: false, pfWagesMonthly: 15_000, ceiling: 15_000, ageLimit: 58 }
    expect(statutoryService.epsMembership(base)?.member).toBe(true)
    expect(statutoryService.epsMembership({ ...base, pfWagesMonthly: 15_001 })?.member).toBe(false)
    expect(statutoryService.epsMembership({ ...base, dateOfBirth: new Date('1968-12-31') })?.member).toBe(false)
    expect(statutoryService.epsMembership({ ...base, pfWagesMonthly: 50_000, firstEpfEnrolledOn: new Date('2010-05-01') })?.member).toBe(true)
    expect(statutoryService.epsMembership({ ...base, pfWagesMonthly: 50_000, hasUan: true })?.member).toBe(true)
    expect(statutoryService.epsMembership({ ...base, pfWagesMonthly: 50_000, wasEpfMember: true, wasEpsMember: false })?.member).toBe(false)
    expect(statutoryService.epsMembership({ ...base, ceiling: null })).toBeNull()
    // Form 11 (joining, 2026-12-12): a member before Sep 2014; an earlier member by the PF wages at first enrolment
    expect(statutoryService.epsMembership({ ...base, pfWagesMonthly: 50_000, memberBeforeSep2014: true })?.member).toBe(true)
    expect(statutoryService.epsMembership({ ...base, wasEpfMember: true, firstEpfWages: 20_000 })?.member).toBe(false)
    expect(statutoryService.epsMembership({ ...base, pfWagesMonthly: 50_000, wasEpfMember: true, firstEpfWages: 12_000 })?.member).toBe(true)
  })
})
