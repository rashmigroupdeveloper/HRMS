import type { client } from '@/lib/orpc'
import { useAccess } from '@/hooks/useAccess'
import { movementLink, peopleLink } from '@/pages/organisation/people-link'

type Board = Awaited<ReturnType<typeof client.employees.organisationBoard>>
type Place = Pick<Board['slices'][number], 'companyId' | 'plantId' | 'departmentId'>

// Payroll and HOD counts do not imply directory access. A link must cover the complete counted slice, not merely
// one employee inside it. A total link also needs a company filter: an unfiltered directory can include authorized
// partial-company records omitted by the company overview. The destination rechecks its own scope.
export function useOrganisationLinks(
  board: Board | undefined,
  salesGroup?: 'SALES' | 'NON_SALES' | 'NONE',
  basis: 'MIS' | 'LEGAL' = 'MIS',
) {
  const { can, covers, coversWhole } = useAccess()
  const covered = (place: Place) => place.departmentId !== null && place.plantId !== null
    ? covers('EMPLOYEES', 'READ', { companyId: place.companyId, plantId: place.plantId, departmentId: place.departmentId })
    : coversWhole('EMPLOYEES', 'READ', { companyId: place.companyId, ...(place.plantId !== null ? { plantId: place.plantId } : {}) })
  const allows = (place: Place | null) => !!board && (place ? covered(place) : board.company !== null && board.slices.every(covered))
  return {
    peopleHref: can('EMPLOYEES') && board ? peopleLink(board.company, allows, salesGroup, basis) : undefined,
    movementHref: basis === 'LEGAL' && can('EMPLOYEES') && board ? movementLink(board.company, board.period, allows, salesGroup) : undefined,
  }
}
