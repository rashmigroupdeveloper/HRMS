import { assertGroupWide, scopeOf, SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { ORPCError } from '@orpc/server'
import * as daysService from '../days/days.service.js'
import * as geofencingRepository from './geofencing.repository.js'
import type { ListPeopleInput, SetPeopleInput, SetSitesInput } from './geofencing.schema.js'

// Who may punch from their phone, and how (the user, 2026-12-29 - Attendance setup > Geofencing). Each work location has a
// mode; an employee's own mode wins over it. The punch itself checks the mode (punches.service - assignedSite).
// The fence (latitude, longitude, radius) stays on the work location, changed in Organization.

const EVER = { from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) }

// Every work location with its mode and whether its fence is set. Coordinates stay in Organization.
export async function listSites() {
  const sites = await geofencingRepository.listSites()
  return sites.map(({ latitude, longitude, radiusMeters, punchMode, ...site }) => ({
    ...site,
    mode: punchMode,
    radiusMeters,
    hasFence: latitude !== null && longitude !== null && !!radiusMeters,
  }))
}

// One list of work locations for every company
export async function setSites({ workLocationIds, mode }: SetSitesInput, viewer: CurrentUser) {
  assertGroupWide(viewer, 'ATTENDANCE_SETUP', 'The punch type of a work location')
  const ids = [...new Set(workLocationIds)]
  return prisma.$transaction(async (tx) => {
    const { count } = await geofencingRepository.setSites(ids, mode, viewer.employeeId, tx)
    if (count !== ids.length) throw new ORPCError('NOT_FOUND', { message: 'A work location was not found' })
    return { changed: count }
  })
}

// The employees inside the viewer's Attendance setup View, each with the mode that applies to them today
export async function listPeople(viewer: CurrentUser, { page, pageSize, mode, own, ...filter }: ListPeopleInput) {
  const day = today()
  const [people, sites, ownRows] = await Promise.all([
    employeesService.listAttendancePeople({ scope: scopeOf(viewer, 'ATTENDANCE_SETUP', 'READ'), ...filter, from: day, to: day }),
    listSites(),
    geofencingRepository.listOwn(),
  ])
  const siteOf = new Map(sites.map((s) => [s.id, s]))
  const ownOf = new Map(ownRows.map((r) => [r.employeeId, r.mode]))
  const rows = people
    .map((person) => {
      const site = person.workLocationId === null ? undefined : siteOf.get(person.workLocationId)
      const ownMode = ownOf.get(person.id) ?? null
      const applies = ownMode ?? site?.mode ?? 'OFF'
      return {
        employeeCode: person.employeeCode,
        name: person.name,
        company: person.company.code,
        department: person.department?.name ?? null,
        workLocation: site?.name ?? null,
        ownMode,
        mode: applies,
        // a geofenced punch needs an active location with its fence set
        cannotPunch: applies !== 'GEOFENCED' ? null : !site ? ('NO_LOCATION' as const) : !site.isActive || !site.hasFence ? ('NO_FENCE' as const) : null,
      }
    })
    .filter((r) => (!mode || r.mode === mode) && (own === undefined || (r.ownMode !== null) === own))
  return { total: rows.length, items: rows.slice((page - 1) * pageSize, page * pageSize) }
}

// Gives employees a mode of their own, or (null) lets them follow their work location again - all of them or none
export async function setPeople({ employeeCodes, mode }: SetPeopleInput, viewer: CurrentUser) {
  const ids = await employeesService.mapCodesToIds(employeeCodes)
  const unknown = [...new Set(employeeCodes)].filter((code) => !ids.has(code))
  const people = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [...new Set(ids.values())], ...EVER })
  if (unknown.length) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${unknown.slice(0, 5).join(', ')}` })
  // each employee: Attendance setup Edit covering where they are (data access)
  for (const person of people) daysService.assertAttendanceEdit(viewer, person, 'ATTENDANCE_SETUP')
  const employeeIds = people.map((p) => p.id)
  await prisma.$transaction(async (tx) => {
    if (mode === null) await geofencingRepository.clearOwn(employeeIds, tx)
    else await geofencingRepository.setOwn(employeeIds, mode, viewer.employeeId, tx)
  }, { timeout: 60_000 })
  return { changed: employeeIds.length }
}
