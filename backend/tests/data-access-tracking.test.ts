import { afterAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { DAY_MS } from '#shared/utils/time'
import { mobilePunch } from '../src/modules/attendance/punches/punches.service.js'
import * as tracking from '../src/modules/attendance/tracking/tracking.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { userWith } from './helpers/users.js'

afterAll(() => prisma.$disconnect())

const HOUR = 3_600_000
const place = { latitude: 22.57, longitude: 88.36, accuracyMeters: 8 }
const reading = (direction: 'IN' | 'OUT') => ({ ...place, direction, capturedAt: new Date() })

async function tracked() {
  const companyId = (await createCompany()).id
  const person = await createEmployee({ companyId, plantId: (await createPlant(companyId)).id })
  await prisma.employeePunchMode.create({ data: { employeeId: person.id, mode: 'TRACKED', createdById: 0, updatedById: 0 } })
  return { person, me: userWith(person, []) }
}

it('tracked duty: only for those given it, one at a time, only their own route, only between the punches', async () => {
  const { person, me } = await tracked()
  const other = (await tracked()).me
  const companyId = (await createCompany()).id
  const plain = userWith(await createEmployee({ companyId, plantId: (await createPlant(companyId)).id }), [])
  expect(await tracking.dutyOf(plain, new Date())).toBeNull()
  await expect(tracking.punch(reading('IN'), plain)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(tracking.punch(reading('IN'), { ...me, activeRoleId: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(tracking.punch({ ...reading('IN'), capturedAt: new Date(0) }, me)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  // the geofenced punch is not a way round it
  await expect(mobilePunch(reading('IN'), me)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  expect(await tracking.dutyOf(me, new Date())).toEqual({ session: null })

  const tries = await Promise.allSettled([tracking.punch(reading('IN'), me), tracking.punch(reading('IN'), me)])
  expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(1)
  const session = (await tracking.dutyOf(me, new Date()))!.session!
  expect(session.stopsAt.getTime() - session.startedAt.getTime()).toBe(16 * HOUR)

  const at = (ms: number) => ({ ...place, capturedAt: new Date(session.startedAt.getTime() + ms) })
  await expect(tracking.addPoints({ sessionId: session.id, points: [at(1)] }, other)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  // before the punch in and in the future: dropped; sent twice: kept once
  expect(await tracking.addPoints({ sessionId: session.id, points: [at(-1000), at(1), at(HOUR)] }, me)).toEqual({ saved: 1, open: true })
  expect(await tracking.addPoints({ sessionId: session.id, points: [at(1)] }, me)).toEqual({ saved: 0, open: true })

  // HR changed the type meanwhile: the running duty can still be ended
  await prisma.employeePunchMode.update({ where: { employeeId: person.id }, data: { mode: 'OFF', updatedById: 0 } })
  await tracking.punch(reading('OUT'), me)
  expect(await tracking.dutyOf(me, new Date())).toBeNull()
  // kept offline and sent after the punch out: still taken, but not what was recorded after it
  expect(await tracking.addPoints({ sessionId: session.id, points: [at(2), { ...place, capturedAt: new Date(Date.now() + 2000) }] }, me)).toEqual({ saved: 1, open: false })

  const punches = await prisma.punch.findMany({ where: { employeeId: person.id }, orderBy: { punchedAt: 'asc' } })
  expect(punches.map((p) => [p.direction, p.source])).toEqual([['IN', 'MOBILE'], ['OUT', 'MOBILE']])
  expect(await prisma.trackingPoint.count({ where: { sessionId: session.id } })).toBe(4)
  // the places are never in the change history, which is kept for good
  expect(await prisma.auditLog.count({ where: { model: 'TrackingPoint' } })).toBe(0)
  expect(await prisma.auditLog.count({ where: { model: 'TrackingSession', recordId: session.id } })).toBeGreaterThan(0)
})

it('tracked duty: a forgotten one stops after 16 hours without a made-up punch, and routes go after 90 days', async () => {
  const { person, me } = await tracked()
  const startedAt = new Date(Date.now() - 17 * HOUR)
  const { id } = await prisma.trackingSession.create({ data: { employeeId: person.id, startedAt, createdById: person.id, updatedById: person.id } })
  // ended for the employee before the worker comes
  expect(await tracking.dutyOf(me, new Date())).toEqual({ session: null })
  expect(await tracking.addPoints({ sessionId: id, points: [{ ...place, capturedAt: new Date(startedAt.getTime() + HOUR) }, { ...place, capturedAt: new Date() }] }, me)).toEqual({ saved: 1, open: false })
  await tracking.stopOverdue()
  expect(await prisma.trackingSession.findUnique({ where: { id } })).toMatchObject({ endReason: 'STOPPED', endedAt: new Date(startedAt.getTime() + 16 * HOUR), updatedById: 0 })
  expect(await prisma.punch.count({ where: { employeeId: person.id } })).toBe(0)

  const old = (days: number) => ({ ...place, sessionId: id, capturedAt: new Date(Date.now() - days * DAY_MS), createdById: 0, updatedById: 0 })
  await prisma.trackingPoint.createMany({ data: [old(91), old(89)] })
  await tracking.deleteOldPoints()
  expect(await prisma.trackingPoint.count({ where: { sessionId: id } })).toBe(2)
})
