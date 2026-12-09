import { ArrowRightLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSwitchRole } from '@/hooks/useSwitchRole'
import { SELF_SERVICE, SELF_SERVICE_NAME } from '@/lib/active-role'

// The Approvals page shows the same in both portals (the user, 2026-12-09), but each step is decided where it belongs: a
// role's step with that role active, a step named to one as a person (manager, HOD) in Employee self-service. These
// switch the tab there (also to correct one's own request) and open the same request again.
export function SwitchToDecide({ id, roles, size }: { id: number; roles: { id: number; name: string }[]; size?: 'sm' }) {
  const { switchRole, saving } = useSwitchRole()
  return (
    <>
      {roles.map((role) => (
        <Button key={role.id} variant="secondary" size={size} disabled={saving} onClick={() => switchRole(role.id, `/manage/approvals?request=${id}`)}>
          <ArrowRightLeft aria-hidden /> Switch to {role.name} to decide
        </Button>
      ))}
    </>
  )
}

export function SwitchToSelfServiceToDecide({ id, size }: { id: number; size?: 'sm' }) {
  const { switchRole, saving } = useSwitchRole()
  return (
    <Button variant="secondary" size={size} disabled={saving} onClick={() => switchRole(SELF_SERVICE, `/ess/approvals?request=${id}`)}>
      <ArrowRightLeft aria-hidden /> Switch to {SELF_SERVICE_NAME} to decide
    </Button>
  )
}

export function SwitchToCorrect({ id }: { id: number }) {
  const { switchRole, saving } = useSwitchRole()
  return (
    <Button variant="gold" disabled={saving} onClick={() => switchRole(SELF_SERVICE, `/ess/approvals?tab=mine&request=${id}`)}>
      <ArrowRightLeft aria-hidden /> Correct in {SELF_SERVICE_NAME}
    </Button>
  )
}
