import { Text, View } from 'react-native'
import { type Me, type rpc } from './hrms'
import { ink, paper } from './theme'
import { words } from './Live'
import { Tap } from './Motion'
import { ui } from './Workspace'
type Client = typeof rpc
type Candidate = Awaited<ReturnType<Client['candidates']['list']>>[number]
export type Role = Me['availableRoles'][number]
export type Access = { client: Client; role: Role; employee: string }
export async function verify(access: Access) {
  const me = await access.client.accounts.me()
  if (
    !me ||
    me.employeeCode !== access.employee ||
    me.isFormerEmployee ||
    me.mustChangePassword ||
    me.activeRoleId !== access.role.id
  )
    throw Error('This role or session changed. Return to self-service and refresh your records.')
  return me
}
export function editable(me: Me, c: Awaited<ReturnType<Client['candidates']['get']>>) {
  const grants = me.dataAccess.ONBOARDING?.WRITE
  return (
    me.access.ONBOARDING === 'WRITE' &&
    (grants === 'ALL' ||
      !!grants?.some(
        (g) =>
          (g.companyId === null || g.companyId === c.company.id) &&
          (g.plantId === null || g.plantId === c.plant.id) &&
          (g.departmentId === null || g.departmentId === c.department?.id),
      ))
  )
}
export function row(c: Candidate) {
  return {
    id: c.id,
    name: [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' '),
    site: c.plant.name,
    company: c.company.code,
    job: c.designation?.name ?? 'Position pending',
    date: c.proposedJoiningDate,
    status: String(c.status),
    ...(c.hiringApproval
      ? { approval: c.hiringApproval.heldReason ? 'Held' : words(c.hiringApproval.status) }
      : {}),
    ...(c.status === 'OFFERED' ? { letter: c.offerNumber ? 'Offer' : 'LOI' } : {}),
    createdBy: c.createdBy?.name ?? null,
    vacancyBy: c.approvedPosition?.createdBy?.name ?? null,
  }
}
export type Entry = ReturnType<typeof row>
export function Action({ label, run, color = ink, description }: { label: string; run: () => void; color?: string; description?: string }) {
  return (
    <Tap label={description ?? label} onPress={run} style={{ maxWidth: '100%' }}>
      <View style={[ui.button, { backgroundColor: color }]}>
        <Text style={[ui.body, { flexShrink: 1, textAlign: 'center', color: color === ink ? paper : ink }]}>{label}</Text>
      </View>
    </Tap>
  )
}
export function Problem({ message, retry }: { message: string; retry: () => void }) {
  return (
    <View style={ui.card}>
      <Text accessibilityRole="alert" style={ui.body}>
        {message}
      </Text>
      <Action label="Try again" run={retry} />
    </View>
  )
}
