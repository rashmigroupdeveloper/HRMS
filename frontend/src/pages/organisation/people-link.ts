import { toDateInput } from '@/lib/utils'
import type { MovementHref, PeopleHref } from './components/OrganisationBoard'

type Place = { companyId: number; plantId: number | null; departmentId: number | null } | null

function placeParams(params: URLSearchParams, slice: Place, company: { id: number } | null, basis: 'MIS' | 'LEGAL' = 'LEGAL') {
  const companyId = slice?.companyId ?? company?.id
  const companyKey = basis === 'MIS' ? 'misCompany' : 'company'
  const plantKey = basis === 'MIS' ? 'misPlant' : 'plant'
  const departmentKey = basis === 'MIS' ? 'misDepartment' : 'department'
  if (companyId) params.set(companyKey, String(companyId))
  if (slice?.plantId) params.set(plantKey, String(slice.plantId))
  if (slice?.departmentId) params.set(departmentKey, String(slice.departmentId))
  return params
}

// The people behind an organisation board count, on Employee records: working now (active and on notice, as the board
// counts), in that company / plant / department (MIS working placement or legal placement), with that classification.
// The list keeps its own data access, so it shows only the people the active role's Employee directory View covers.
export function peopleLink(
  company: { id: number } | null,
  allows: (slice: Place) => boolean = () => true,
  salesGroup?: string,
  basis: 'MIS' | 'LEGAL' = 'LEGAL',
): PeopleHref {
  return (slice, filter) => {
    if (!allows(slice)) return undefined
    const params = placeParams(new URLSearchParams({ view: 'records', status: 'WORKING' }), slice, company, basis)
    if (salesGroup) params.set('sales', salesGroup)
    if (filter) params.set(filter.param, filter.value)
    return `/manage/employees?${params}`
  }
}

// The joiners or leavers behind a count, on the joiners & leavers report: the board's period, that place.
export function movementLink(company: { id: number } | null, period: { from: Date; to: Date }, allows: (slice: Place) => boolean = () => true, salesGroup?: string): MovementHref {
  return (slice, kind) => {
    if (!allows(slice)) return undefined
    const params = new URLSearchParams({ view: 'movements', from: toDateInput(period.from), to: toDateInput(period.to), kind })
    if (salesGroup) params.set('sales', salesGroup)
    return `/manage/employees?${placeParams(params, slice, company, 'LEGAL')}`
  }
}
