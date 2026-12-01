import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { FormDrawer, DrawerCancel } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { client, orpc } from '@/lib/orpc'
import { formatDate, toDateInput, todayDay } from '@/lib/utils'
import { POLICY_NOTE } from './exit-labels'

type Policy = Awaited<ReturnType<typeof client.separations.policy>>
type Role = Awaited<ReturnType<typeof client.separations.setup>>['roles'][number]
const selectClass = 'min-h-10 w-full min-w-0 rounded-xl border bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring'
export function PolicyForm({ policy, roles, close, saved }: { policy: Policy; roles: Role[]; close: () => void; saved: () => void }) {
  const [rules, setRules] = useState(policy.rules.map(({ label, roleId, isRequired, isActive }) => ({ label, roleId, isRequired, isActive })))
  const original = policy.rules.map(({ label, roleId, isRequired, isActive }) => ({ label, roleId, isRequired, isActive }))
  const mutation = useMutation(orpc.separations.savePolicy.mutationOptions({ onSuccess: saved }))
  const changed = JSON.stringify(rules) !== JSON.stringify(original)
  const update = (i: number, values: Partial<typeof rules[number]>) => setRules(old => old.map((r,n) => n === i ? {...r,...values} : r))
  return <FormDrawer title="Configure exit policy" description={`${policy.company.code} · ${policy.company.name}`} onClose={close} closed={mutation.isSuccess} dirty={changed && !mutation.isSuccess} width={620} footer={<><DrawerCancel /><Button variant="gold" disabled={!changed || mutation.isPending} type="submit" form="exit-policy-form">{mutation.isPending ? 'Saving…' : 'Save policy'}</Button></>}>
    <form id="exit-policy-form" className="space-y-5" onSubmit={e => {e.preventDefault();mutation.mutate({companyId:policy.company.id,updatedAt:policy.updatedAt,rules})}}>
      <p className="text-sm text-muted-foreground">{POLICY_NOTE}</p><FormError error={mutation.error} />
      {roles.length === 0 && <p role="status" className="rounded-xl bg-warning/15 p-3 text-sm">No clearance role is configured. Give a role Exit clearance Edit in Roles & access before adding responsibilities.</p>}
      <div className="space-y-4">{rules.map((rule,i) => <fieldset key={i} className="space-y-3 rounded-2xl bg-surface-2/60 p-4"><legend className="sr-only">Clearance {i+1}</legend><div className="flex items-end gap-2"><div className="min-w-0 flex-1 space-y-1"><Label htmlFor={`clearance-${i}`}>Clearance name</Label><Input id={`clearance-${i}`} value={rule.label} required maxLength={100} placeholder="e.g. Equipment return" onChange={e => update(i,{label:e.target.value})} /></div><Button type="button" variant="ghost" size="icon" aria-label={`Remove clearance ${i+1}`} onClick={() => setRules(old => old.filter((_,n) => i !== n))}><Trash2 aria-hidden className="size-4" /></Button></div><div className="space-y-1"><Label htmlFor={`role-${i}`}>Responsible role</Label><select id={`role-${i}`} className={selectClass} value={rule.roleId || ''} required onChange={e => update(i,{roleId:Number(e.target.value)})}><option value="" disabled>Choose a role</option>{!roles.some(r => r.id === rule.roleId) && rule.roleId > 0 && <option value={rule.roleId}>{policy.rules.find(r => r.roleId === rule.roleId)?.role.name ?? 'Previous role'} · needs clearance access</option>}{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div><div className="flex flex-wrap gap-x-5 gap-y-2 text-sm"><label className="flex min-h-9 items-center gap-2"><input className="size-4 accent-foreground" type="checkbox" checked={rule.isRequired} onChange={e => update(i,{isRequired:e.target.checked})} />Required for clearance</label><label className="flex min-h-9 items-center gap-2"><input className="size-4 accent-foreground" type="checkbox" checked={rule.isActive} onChange={e => update(i,{isActive:e.target.checked})} />Assign to new cases</label></div></fieldset>)}</div>
      <Button type="button" variant="secondary" disabled={rules.length>=30 || !roles.length} onClick={() => setRules(old => [...old,{label:'',roleId:0,isRequired:true,isActive:true}])}><Plus aria-hidden />Add responsibility</Button>
    </form>
  </FormDrawer>
}
export function ResignationForm({ noticeMonths, close, saved }: { noticeMonths: number | null; close: () => void; saved: (id: number) => void }) {
  const [lwd,setLwd] = useState(''), [reason,setReason] = useState('')
  const [review,setReview] = useState(false)
  const mutation = useMutation(orpc.separations.submit.mutationOptions({onSuccess:r => saved(r.id)}))
  return <FormDrawer title={review ? 'Review your resignation' : 'Submit resignation'} description="Your request follows the company approval rules." onClose={close} closed={mutation.isSuccess} dirty={!!(lwd||reason) && !mutation.isSuccess} width={540} footer={<><DrawerCancel />{review && <Button variant="secondary" onClick={() => setReview(false)} disabled={mutation.isPending}>Edit</Button>}<Button variant="gold" type="submit" form="resignation-form" disabled={mutation.isPending}>{mutation.isPending ? 'Submitting…' : review ? 'Confirm & submit' : 'Review request'}</Button></>}>
    <form id="resignation-form" className="space-y-5" onSubmit={e => {e.preventDefault();if(!review){setReview(true);return}mutation.mutate({requestedLwd:new Date(`${lwd}T00:00:00Z`),reason})}}>
      <div className="rounded-2xl bg-hero p-4 text-hero-foreground"><p className="text-sm">Recorded notice period</p><p className="mt-1 text-2xl font-light">{noticeMonths === null ? 'HR review needed' : `${noticeMonths} ${noticeMonths === 1 ? 'month' : 'months'}`}</p><p className="mt-2 text-xs text-hero-foreground/75">{noticeMonths === null ? 'You can submit. HR must resolve your appointment terms before approval.' : 'A shorter notice needs a separate approved waiver. Contact HR before choosing a shorter date.'}</p></div>
      <FormError error={mutation.error} />
      {review ? <dl className="space-y-4 text-sm"><div><dt className="text-muted-foreground">Requested last working day</dt><dd className="mt-1 text-lg">{formatDate(new Date(`${lwd}T00:00:00Z`))}</dd></div><div><dt className="text-muted-foreground">Reason</dt><dd className="mt-1 whitespace-pre-wrap break-words">{reason}</dd></div><p className="rounded-xl bg-surface-2 p-3">Submitting does not change your employment or payroll. You can withdraw while approval is pending.</p></dl> : <><div className="space-y-1.5"><Label htmlFor="resignation-lwd">Requested last working day</Label><Input id="resignation-lwd" type="date" required min={toDateInput(todayDay())} value={lwd} onChange={e => setLwd(e.target.value)} /></div><div className="space-y-1.5"><Label htmlFor="resignation-reason">Reason</Label><Textarea id="resignation-reason" required minLength={10} maxLength={2000} rows={5} value={reason} onChange={e => setReason(e.target.value)} placeholder="Tell your approver why you are leaving." /><p className="text-xs text-muted-foreground">Shared with HR and your approvers. {reason.length}/2000</p></div></>}
    </form>
  </FormDrawer>
}
export function NoticeForm({ id, close, saved }: {id:number;close:()=>void;saved:()=>void}) {
  const [months,setMonths]=useState(''),[reason,setReason]=useState('')
  const mutation=useMutation(orpc.separations.resolveNotice.mutationOptions({onSuccess:saved}))
  return <FormDrawer title="Resolve missing notice terms" description="Record the applicable appointment terms and your source." onClose={close} closed={mutation.isSuccess} dirty={!!(months||reason)&&!mutation.isSuccess} footer={<><DrawerCancel /><Button variant="gold" type="submit" form="notice-form" disabled={mutation.isPending}>{mutation.isPending?'Saving…':'Record terms'}</Button></>}><form id="notice-form" className="space-y-4" onSubmit={e=>{e.preventDefault();mutation.mutate({id,noticeMonths:Number(months),reason})}}><FormError error={mutation.error}/><div className="space-y-1"><Label htmlFor="notice-months">Notice in calendar months</Label><Input id="notice-months" type="number" min={0} max={24} step={1} required value={months} onChange={e=>setMonths(e.target.value)}/></div><div className="space-y-1"><Label htmlFor="notice-reason">Source and reason</Label><Textarea id="notice-reason" required minLength={10} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Appointment letter reference and applicable terms"/></div><p className="text-sm text-muted-foreground">Zero means explicitly no notice. This resolves this case only; it does not change the employee master or waive notice.</p></form></FormDrawer>
}
