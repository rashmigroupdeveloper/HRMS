import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { attendanceService } from '#modules/attendance'
import { payrollService } from '#modules/payroll'
import { releaseHoldInput } from '../src/modules/payroll/people/people.schema.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Releasing several held people of a draft run at once (the user, 2027-01-02): all or none, each by the single release's
// rules, and the same hold in the company's later drafts ends with it. Made-up data only.

const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const NAMES = ['whole', 'wholeToo', 'payment', 'paymentToo', 'free'] as const
type Name = (typeof NAMES)[number]

describe('Releasing several held people at once', () => {
  let a: number, b: number
  let first: number, second: number
  const people = {} as Record<Name, { id: number; employeeCode: string }>

  const hr = (companyId = a, id = 0, level: 'READ' | 'WRITE' = 'WRITE') => userWith({ id, employeeCode: 'RELEASE' }, [{ access: { PAYROLL: level }, rows: [row(companyId, null, null, level)] }])
  const createRun = async (companyId: number, key: string) => {
    const setup = await payrollService.getSetup(admin, { payMonth: month(key) })
    return (await payrollService.createRun(hr(companyId), { companyId, kind: 'REGULAR', payMonth: month(key), expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })).id
  }
  const idIn = async (runId: number, name: Name) => (await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: runId, employeeId: people[name].id }, select: { id: true } })).id
  const idsIn = (runId: number, names: readonly Name[]) => Promise.all(names.map((n) => idIn(runId, n)))
  // who is held in a run, by what the run itself says
  const held = async (runId: number) => {
    const { heldPeople } = await payrollService.getRun(hr(), { id: runId })
    return Object.fromEntries(NAMES.flatMap((n) => heldPeople.filter((p) => p.employeeCode === people[n].employeeCode).map((p) => [n, `${p.what}: ${p.reason}`])))
  }
  const ALL = { whole: 'SALARY: No salary yet', wholeToo: 'SALARY: No salary yet', payment: 'PAYMENT: Bank account', paymentToo: 'PAYMENT: Bank account' }

  beforeAll(async () => {
    a = (await createCompany()).id
    b = (await createCompany()).id
    await prisma.company.updateMany({ where: { id: { in: [a, b] } }, data: { isIndiaPayroll: true } })
    const plantId = (await createPlant(a)).id
    await createEmployee({ companyId: b, plantId: (await createPlant(b)).id })
    for (const name of NAMES) people[name] = await createEmployee({ companyId: a, plantId })
  })
  // each test starts anew: the four held in the first month's draft, and carried into the next month's
  beforeEach(async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
    first = await createRun(a, '2138-06')
    for (const name of ['whole', 'wholeToo'] as const) await peopleService.holdPerson(hr(), { runId: first, personId: await idIn(first, name), what: 'SALARY', reason: 'No salary yet' })
    for (const name of ['payment', 'paymentToo'] as const) await peopleService.holdPerson(hr(), { runId: first, personId: await idIn(first, name), what: 'PAYMENT', reason: 'Bank account' })
    second = await createRun(a, '2138-07')
    expect([await held(first), await held(second)]).toEqual([ALL, ALL])
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    const runs = { payrollRunId: { in: [first, second] } }
    await prisma.payrollPaymentHold.deleteMany({ where: { runEmployee: runs } })
    await prisma.payrollRunEmployee.deleteMany({ where: runs })
    await prisma.payrollRun.deleteMany({ where: { id: { in: [first, second] } } })
  })
  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('releases whole salaries and payments together, in the later draft too', async () => {
    expect(await peopleService.releaseHolds(hr(), { runId: first, personIds: await idsIn(first, ['whole', 'payment', 'paymentToo']) })).toEqual({ released: 3 })
    expect(await held(first)).toEqual({ wholeToo: ALL.wholeToo })
    expect(await held(second)).toEqual({ wholeToo: ALL.wholeToo })
    const released = await prisma.payrollRunEmployee.findUniqueOrThrow({ where: { id: await idIn(first, 'whole') }, select: { manualHoldReason: true, manualHeldAt: true, manualHeldById: true, heldFor: true, heldNote: true } })
    expect(released).toEqual({ manualHoldReason: null, manualHeldAt: null, manualHeldById: null, heldFor: [], heldNote: null })
    expect(await prisma.payrollPaymentHold.count({ where: { payrollRunEmployeeId: await idIn(first, 'payment'), releasedAt: { not: null }, releasedById: SYSTEM_ACTOR } })).toBe(1)
  })

  it('leaves another hold placed in the later draft, and the month before when released later', async () => {
    // held again there for another reason: a hold of its own
    await peopleService.releaseHolds(hr(), { runId: second, personIds: await idsIn(second, ['whole', 'payment']) })
    expect(await held(first)).toEqual(ALL)
    for (const [name, what] of [['whole', 'SALARY'], ['payment', 'PAYMENT']] as const) await peopleService.holdPerson(hr(), { runId: second, personId: await idIn(second, name), what, reason: 'Exit under discussion' })
    await peopleService.releaseHolds(hr(), { runId: first, personIds: await idsIn(first, ['whole', 'wholeToo', 'payment', 'paymentToo']) })
    expect(await held(first)).toEqual({})
    expect(await held(second)).toEqual({ whole: 'SALARY: Exit under discussion', payment: 'PAYMENT: Exit under discussion' })
  })

  it('releases nobody when one of them may not be released', async () => {
    const both = await idsIn(first, ['whole', 'payment'])
    const all = [...both, ...(await idsIn(first, ['wholeToo']))]
    const refused = async (viewer: ReturnType<typeof hr>, personIds: number[], code: string, message?: string) =>
      expect(peopleService.releaseHolds(viewer, { runId: first, personIds })).rejects.toMatchObject({ code, ...(message && { message: expect.stringContaining(message) }) })
    // another company's Payroll never sees the run; View alone changes nothing
    await refused(hr(b), all, 'NOT_FOUND')
    await refused(hr(a, 0, 'READ'), all, 'FORBIDDEN')
    // one's own among them
    await refused(hr(a, people.wholeToo.id), all, 'FORBIDDEN', 'their own salary')
    // someone not held (any more) - named - and someone of another run
    await refused(hr(), [...all, await idIn(first, 'free')], 'CONFLICT', 'is not held any more - nobody was released')
    await refused(hr(), [await idIn(first, 'free')], 'CONFLICT', 'This salary is not held')
    await refused(hr(), [...both, await idIn(second, 'wholeToo')], 'NOT_FOUND', 'nobody was released')
    expect([await held(first), await held(second)]).toEqual([ALL, ALL])
    // a run already sent or approved
    await prisma.payrollRun.update({ where: { id: first }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
    await refused(hr(), all, 'CONFLICT', 'no longer a draft')
    expect(await held(second)).toEqual(ALL)
  })

  it('takes each person once, and at least one', () => {
    const takes = (personIds: number[]) => releaseHoldInput.safeParse({ runId: 1, personIds }).success
    expect([takes([1, 2]), takes([1, 1]), takes([])]).toEqual([true, false, false])
  })
})
