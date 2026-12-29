import { afterAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { workLocationsService } from '#modules/organization'
import * as geofencing from '../src/modules/attendance/geofencing/geofencing.service.js'
import { setPeopleInput } from '../src/modules/attendance/geofencing/geofencing.schema.js'
import { mobilePunch, mobileSite } from '../src/modules/attendance/punches/punches.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

afterAll(() => prisma.$disconnect())

it('punch types: a location has one, an employee own one wins, and data access limits who sets it', async () => {
  const [a, b] = [(await createCompany()).id, (await createCompany()).id]
  const mine = await createEmployee({ companyId: a, plantId: (await createPlant(a)).id })
  const other = await createEmployee({ companyId: b, plantId: (await createPlant(b)).id })
  const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
  const hr = userWith({ id: 0, employeeCode: 'HR' }, [{ access: { ATTENDANCE_SETUP: 'WRITE' }, rows: [row(a, null, null)] }])
  const place = { latitude: 22.57, longitude: 88.36 }
  const site = await workLocationsService.createWorkLocationFor(admin, {
    name: `Geo ${a}-${Date.now()}`, countryCode: 'IN', stateCode: 'WB', timezone: 'Asia/Kolkata', fence: { ...place, radiusMeters: 100 },
  })
  await prisma.employee.updateMany({ where: { id: { in: [mine.id, other.id] } }, data: { workLocationId: site.id, updatedById: 0 } })
  const me = userWith(mine, [])
  const reading = { ...place, accuracyMeters: 8, capturedAt: new Date(), direction: 'IN' as const }

  // an existing fence keeps working without any setup
  expect(await mobileSite(me, new Date())).toMatchObject({ name: site.name })

  // their own type wins over the location's, both ways
  await geofencing.setPeople({ employeeCodes: [mine.employeeCode], mode: 'OFF' }, hr)
  expect(await mobileSite(me, new Date())).toBeNull()
  await expect(mobilePunch(reading, me)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await geofencing.setSites({ workLocationIds: [site.id], mode: 'OFF' }, admin)
  await geofencing.setPeople({ employeeCodes: [mine.employeeCode], mode: 'GEOFENCED' }, hr)
  expect(await mobileSite(me, new Date())).toMatchObject({ name: site.name })
  await geofencing.setPeople({ employeeCodes: [mine.employeeCode], mode: null }, hr)
  expect(await mobileSite(me, new Date())).toBeNull()

  // HR of company A: sees and changes only their people, all or none, and never the shared locations
  const filter = { workLocationIds: [site.id], page: 1, pageSize: 50 }
  expect((await geofencing.listPeople(hr, filter)).items.map((p) => p.employeeCode)).toEqual([mine.employeeCode])
  expect((await geofencing.listPeople(admin, filter)).total).toBe(2)
  await expect(geofencing.setPeople({ employeeCodes: [mine.employeeCode, other.employeeCode], mode: 'GEOFENCED' }, hr)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  expect(await prisma.employeePunchMode.count({ where: { employeeId: { in: [mine.id, other.id] } } })).toBe(0)
  await expect(geofencing.setSites({ workLocationIds: [site.id], mode: 'GEOFENCED' }, hr)).rejects.toMatchObject({ code: 'FORBIDDEN' })

  expect(setPeopleInput.safeParse({ employeeCodes: [mine.employeeCode], mode: 'TRACKED' }).success).toBe(true)
})
