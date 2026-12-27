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
    next: {
      stage: c.hiringApproval?.stage ?? null,
      offered: !!c.offerNumber,
      email: !!c.personalEmail,
      form: c.joiningFormSubmittedAt ? 'signed' : c.joiningFormReturnedAt ? 'returned' : c.joiningFormOpenedAt ? 'open' : 'unsent',
      called: !!c.joiningConfirmedAt,
    },
  }
}
type Row = ReturnType<typeof row>
export type Entry = Omit<Row, 'next'> & Partial<Pick<Row, 'next'>>
// Who acts next and on what - the website's candidateNextStep (onboarding/components/labels.ts), change them together
export function nextStep({ status, approval, letter, next }: Entry) {
  if (status === 'DRAFT' || status === 'LOI_ACCEPTED') {
    if (!next) return status === 'DRAFT' ? 'HR · Submit the terms for approval' : 'HR · Send or skip the formal offer'
    if (!approval) return 'HR · Choose approvers and submit the terms'
    if (approval === 'Held') return 'HR · Check the approval route'
    if (approval === 'Pending') {
      const owner = ['Reporting manager', 'HOD', 'HR Head', 'CEO'][next.stage ?? -1]
      return owner ? owner + ' · Review the hiring terms' : 'Reviewer unavailable · Check the approval'
    }
    if (approval === 'Approved')
      return status === 'DRAFT' && !next.offered ? 'HR · Send the LOI' : next.offered ? 'HR · Check and send the revised offer' : 'HR · Send or skip the formal offer'
    if (approval === 'Rejected') return 'HR · Review the rejection reason'
    if (approval === 'Sent back') return 'HR · Address feedback and resubmit'
    return 'HR · Check terms and request a new review'
  }
  if (status === 'REVIEW') return 'Approvers · Review the hiring terms'
  if (status === 'APPROVED') return 'HR · Send the LOI'
  if (status === 'OFFERED' || status === 'LOI_SENT')
    return 'Candidate · Respond to the ' + (status === 'LOI_SENT' || letter === 'LOI' ? 'LOI' : 'offer')
  if (status === 'VERIFIED') return 'HR · Complete joining'
  if (status === 'ACCEPTED') {
    if (!next) return 'HR · Verify documents and confirm joining'
    if (next.form === 'signed') return next.called ? 'HR · Review the joining checklist' : 'HR · Verify documents and confirm joining'
    if (!next.email) return 'HR · Complete the joining form on paper'
    if (next.form === 'returned') return 'Candidate · Correct the joining form'
    return next.form === 'open' ? 'Candidate · Complete the joining form' : 'HR · Send the joining form link'
  }
  return ''
}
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
