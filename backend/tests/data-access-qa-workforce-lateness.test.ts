import { afterAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { today } from '#shared/utils/dates'
import { zonedInstant } from '#shared/utils/time'
import { employeesService } from '#modules/employees'
import * as days from '../src/modules/attendance/days/days.service.js'
import * as shifts from '../src/modules/attendance/shifts/shifts.service.js'
import * as policies from '../src/modules/attendance/policies/policies.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'
import { testRegularizationPolicyId } from './helpers/regularization.js'

afterAll(() => prisma.$disconnect())
const by = { createdById: 0, updatedById: 0 }

describe('QA workforce and half-day regression cases', () => {
  it('counts unrestricted directory HR with no Payroll grant, in both bases, including joiners', async () => {
    const company = await createCompany(), plant = await createPlant(company.id)
    const people = []
    for (let i = 0; i < 4; i++) {
      const person = await createEmployee({ companyId: company.id, plantId: plant.id })
      await prisma.employee.update({ where: { id: person.id }, data: { dateOfJoining: today(), ...by } })
      people.push(person)
    }
    const hr = userWith(people[0]!, [{ access: { EMPLOYEES: 'READ' }, rows: [row(null, null, null)] }])
    const scoped = userWith(people[0]!, [{ access: { EMPLOYEES: 'READ' }, rows: [row(company.id, null, null)] }])
    for (const basis of ['MIS', 'LEGAL'] as const) {
      const board = await employeesService.organisationBoard(hr, { basis })
      expect(board.slices.find(slice => slice.companyId === company.id)).toMatchObject({ headcount: 4, joined: 4 })
      expect((await employeesService.organisationBoard(hr, { basis, companyId: company.id })).totals).toMatchObject({ headcount: 4, joined: 4 })
      expect((await employeesService.organisationBoard(scoped, { basis })).totals.headcount).toBe(4)
    }
    const outside = await createCompany()
    await expect(employeesService.organisationBoard(scoped, { companyId: outside.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const none = userWith(people[0]!, [{ access: { EMPLOYEES: 'READ' }, rows: [] }])
    expect((await employeesService.organisationBoard(none, {})).level).toBe('NONE')
  })

  it('measures late/early against the uncovered half while keeping approved leave and ordinary lateness', async () => {
    const company = await createCompany(), plant = await createPlant(company.id)
    const person = await createEmployee({ companyId: company.id, plantId: plant.id })
    const admin = userWith({ id: 0, employeeCode: 'QA' }, [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE' }, rows: [row(null, null, null)] }])
    const tag = `${person.id}`
    const shift = await shifts.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `Q${tag}`, name: `QA halves ${tag}`, start: 540, end: 1080, breakMinutes: 30, halfSplit: 810 }, admin)
    const policy = await policies.createPolicy({ name: `QA halves ${tag}`, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, fullDayMinutes: 480, halfDayMinutes: 240, latesPerHalfDayCut: 2 }, admin)
    const pattern = await shifts.createPattern({ name: `QA halves ${tag}`, days: Array(7).fill(shift.id), halfDays: [] }, admin)
    const first = new Date(today().getTime() - 14 * 86400000)
    await shifts.assignShift({ employeeCodes: [person.employeeCode], patternId: pattern.id, startWeek: 1, policyId: policy.id, effectiveFrom: new Date(first.getTime() - 86400000) }, admin)
    const type = await prisma.leaveType.create({ data: { code: `QH${tag}`, name: `QA half leave ${tag}`, isPaid: true, creditsFrom: first, ...by }, select: { id: true } })
    for (let i = 0; i < 4; i++) {
      const date = new Date(first.getTime() + i * 86400000)
      if (i < 3) {
        const request = await prisma.approvalRequest.create({ data: { employeeId: person.id, requestedById: person.id, feature: 'LEAVE', kinds: ['LEAVE'], status: 'APPROVED', summary: 'Synthetic half-day leave', ...by }, select: { id: true } })
        await prisma.leaveApplication.create({ data: { employeeId: person.id, leaveTypeId: type.id, fromDate: date, toDate: date, toFirstHalf: i !== 2, fromSecondHalf: i === 2, days: 0.5, reason: 'Synthetic approved half day', status: 'APPROVED', approvalRequestId: request.id, ...by } })
      }
      const times = i === 2 ? [540, 810] : i === 3 ? [570, 1080] : [810 + i * 30, 1080]
      await prisma.punch.createMany({ data: times.map(minute => ({ employeeId: person.id, employeeCode: person.employeeCode, punchedAt: zonedInstant(date, minute, 'Asia/Kolkata'), source: 'UPLOAD', ...by })) })
    }
    await days.recompute([person.id], first, new Date(first.getTime() + 3 * 86400000))
    const records = await prisma.attendanceDay.findMany({ where: { employeeId: person.id, date: { gte: first, lte: new Date(first.getTime() + 3 * 86400000) } }, orderBy: { date: 'asc' } })
    expect(records[0]).toMatchObject({ firstHalf: 'LEAVE', secondHalf: 'PRESENT', lateMinutes: 0 })
    expect(records[0]!.note).toBeNull()
    // the in / out rule (the user, 2026-12-10): late counts from the uncovered half's own start, the grace not taken off.
    // In at 14:00 for an afternoon from 13:30 is still present - as it is without the leave (the 4 half-day hours
    // stayed): approved leave never leaves someone worse off
    expect(records[1]).toMatchObject({ firstHalf: 'LEAVE', secondHalf: 'PRESENT', lateMinutes: 30, note: null })
    expect(records[2]).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'LEAVE', earlyMinutes: 0 })
    // ordinary lateness, no leave: 09:30 is 30 minutes late, after the grace - the first half absent
    expect(records[3]).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', lateMinutes: 30 })
  })
})
