import { afterAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { workLocationsService, designationsService } from '#modules/organization'
import { getChecklistFor } from '../src/modules/candidates/joining/joining.service.js'
import { mobilePunch, mobileSite } from '../src/modules/attendance/punches/punches.service.js'
import { mobilePunchInput } from '../src/modules/attendance/punches/punches.schema.js'
import { dayKey, localDay } from '#shared/utils/time'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { createApprovedCandidate } from './helpers/candidates.js'
import { userWith } from './helpers/users.js'

afterAll(() => prisma.$disconnect())

it.each([
  ['VN', 'Asia/Ho_Chi_Minh', 'VND', 21.0285, 105.8542],
  ['ID', 'Asia/Jakarta', 'IDR', -6.2088, 106.8456],
] as const)('overseas joining and mobile attendance in %s', async (countryCode, timezone, ctcCurrency, latitude, longitude) => {
  const companyId = (await createCompany()).id
  const plantId = (await createPlant(companyId)).id
  const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
  const name = 'Site ' + companyId + '-' + Date.now()
  const fence = { latitude, longitude, radiusMeters: 100 }
  const site = await workLocationsService.createWorkLocationFor(admin, { name, countryCode, timezone, fence })
  const person = await createEmployee({ companyId, plantId })
  const viewer = userWith(person, [])
  const candidate = await createApprovedCandidate({
    companyId, plantId, workLocationId: site.id, firstName: 'Example', mobile: '+6281234567890',
    designationId: (await designationsService.createDesignation({ name }, 0)).id,
    joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR',
    ctcCurrency, annualCtc: 360_000_000, proposedJoiningDate: new Date('2027-03-01'),
  }, admin)
  expect(candidate.ctcCurrency).toBe(ctcCurrency)
  expect(await getChecklistFor(admin, candidate.id)).toMatchObject({ timezone, radiusMeters: 100, localToday: dayKey(localDay(new Date(), timezone)) })
  await expect(getChecklistFor(viewer, candidate.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  await expect(workLocationsService.updateWorkLocationFor(viewer, { id: site.id, fence: null })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const reading = { latitude, longitude, accuracyMeters: 8, capturedAt: new Date(), direction: 'IN' as const }
  expect(mobilePunchInput.safeParse({ ...reading, employeeId: person.id }).success).toBe(false)
  await expect(mobilePunch(reading, viewer)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await prisma.employee.update({ where: { id: person.id }, data: { workLocationId: site.id, updatedById: 0 } })
  expect(await mobileSite(viewer, new Date())).toEqual({ name, timezone, radiusMeters: 100 })
  await expect(mobilePunch(reading, { ...viewer, activeRoleId: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(mobilePunch({ ...reading, latitude: latitude + 1 }, viewer)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(mobilePunch({ ...reading, latitude: latitude + 0.00085 }, viewer)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  await expect(mobilePunch({ ...reading, capturedAt: new Date(0) }, viewer)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  const results = await Promise.allSettled([mobilePunch(reading, viewer), mobilePunch(reading, viewer)])
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  await mobilePunch({ ...reading, direction: 'OUT' }, viewer)
  const evidence = await prisma.punch.findMany({ where: { employeeId: person.id }, orderBy: { punchedAt: 'asc' } })
  expect(evidence.map(r => r.direction)).toEqual(['IN', 'OUT'])
  expect(evidence[0]).toMatchObject({ workLocationId: site.id, source: 'MOBILE', distanceMeters: 0, accuracyMeters: 8, createdById: person.id })
  await workLocationsService.updateWorkLocationFor(admin, { id: site.id, fence: null })
  await expect(mobilePunch(reading, viewer)).rejects.toMatchObject({ code: 'FORBIDDEN' })
})
