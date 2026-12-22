import { ExitWorkflow, ExitPhaseRail } from './ExitWorkflow'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { FormDrawer } from '@/components/FormDrawer'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/Pill'
import { ExitDetailSkeleton } from '@/components/skeletons/separations/ExitSkeleton'
import { client, orpc } from '@/lib/orpc'
import { formatDate, noticeText } from '@/lib/utils'
import { usePortal } from '@/hooks/usePortal'
import { EXIT_STATES, EXIT_KINDS } from './exit-labels'
import { NoticeForm, ResignationForm } from './ExitForms'
export type ExitCase = Awaited<ReturnType<typeof client.separations.get>>
export function ExitFacts({ record }: { record: ExitCase }) {
  return <div className="space-y-5"><ExitPhaseRail record={record}/><dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">{[['Requested last day',formatDate(record.requestedLwd)],['Approved last day',formatDate(record.approvedLwd)],['Filed on',formatDate(record.filedOn)],['Notice period',record.kind !== 'RESIGNATION' ? 'HR / payroll review' : record.noticeMonths === null ? 'Needs HR resolution' : noticeText(record.noticeMonths)]].map(([label,value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-medium tabular-nums">{value}</dd></div>)}</dl><section><h3 className="mb-2 font-medium">Reason</h3><p className="whitespace-pre-wrap break-words text-sm">{record.reason}</p></section>{record.noticeResolutionReason && <section><h3 className="mb-2 font-medium">HR notice resolution</h3><p className="whitespace-pre-wrap break-words text-sm">{record.noticeResolutionReason}</p></section>}</div>
}
export function ExitDetails({ id, close }: { id:number; close:()=>void }) {
  const {to} = usePortal(), cache = useQueryClient()
  const query = useQuery(orpc.separations.get.queryOptions({input:{id}}))
  const record=query.isError?undefined:query.data
  const [confirm,setConfirm]=useState(false),[resolving,setResolving]=useState(false),[correcting,setCorrecting]=useState(false)
  const sentBack = record?.state === 'SUBMITTED' && record.approval?.status === 'SENT_BACK'
  const refresh=()=>{void cache.invalidateQueries({queryKey:orpc.separations.key()});void cache.invalidateQueries({queryKey:orpc.approvals.key()})}
  const withdraw=useMutation(orpc.separations.withdraw.mutationOptions({onSuccess:record=>{cache.setQueryData(orpc.separations.get.queryOptions({input:{id}}).queryKey,record);refresh();setConfirm(false)}}))
  return <><FormDrawer title={record ? `${EXIT_KINDS[record.kind]} · ${record.employee.name}` : 'Resignation'} description={record && <span className="flex flex-wrap items-center gap-2"><span>{record.employee.employeeCode}</span><Pill tone={record.state==='APPROVED'?'positive':sentBack?'warning':'neutral'}>{sentBack?'Needs correction':EXIT_STATES[record.state]}</Pill></span>} onClose={close} width={600} footer={record&&(record.canCorrect||record.canWithdraw||record.canOpenApproval)?<>{record?.canCorrect && <Button variant="gold" onClick={()=>setCorrecting(true)}>Correct & resubmit</Button>}{record?.canWithdraw && <Button variant="destructive" onClick={()=>setConfirm(true)} disabled={withdraw.isPending}>Withdraw resignation</Button>}{record?.canOpenApproval && record.approvalRequestId && <Button variant="secondary" nativeButton={false} render={<Link to={`${to('/approvals')}?request=${record.approvalRequestId}`}/>}>Approval trail</Button>}</>:undefined}><FormError error={query.error ?? withdraw.error}/>{query.isPending && <ExitDetailSkeleton/>}{record && <>{sentBack && <p role="status" className="mb-4 rounded-xl bg-warning/15 px-3 py-2 text-sm text-warning-ink">Sent back for correction. Adjust your requested last day or reason and resubmit — every approval step will restart.</p>}<ExitFacts record={record}/>{record.canResolveNotice && <Button className="mt-4" variant="gold" onClick={()=>setResolving(true)}>Resolve missing notice</Button>}{record.approval?.held && <p role="status" className="mt-4 rounded-xl bg-warning/15 p-3 text-sm">Approval routing needs attention: {record.approval.held}</p>}<ExitWorkflow record={record}/></>}</FormDrawer>{confirm && <ConfirmDialog title="Withdraw your resignation?" description="This stops the pending approval. Your request stays in your history." confirm={withdraw.isPending?'Withdrawing…':'Withdraw resignation'} pending={withdraw.isPending} onConfirm={()=>withdraw.mutate({id})} onClose={()=>setConfirm(false)}/>} {resolving && <NoticeForm id={id} close={()=>setResolving(false)} saved={refresh}/>} {correcting && record && record.approvalRequestId && <ResignationForm noticeMonths={record.noticeMonths} returned={{approvalRequestId:record.approvalRequestId,requestedLwd:record.requestedLwd,reason:record.reason,noticeMonths:record.noticeMonths,filedOn:record.filedOn}} close={()=>setCorrecting(false)} saved={()=>{refresh();setCorrecting(false)}}/>}</>
}
