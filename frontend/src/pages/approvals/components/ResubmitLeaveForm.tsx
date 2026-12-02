import {useState} from 'react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import {DrawerCancel,FormDrawer} from '@/components/FormDrawer'
import {FieldsGrid} from '@/components/FormFields'
import {FormError} from '@/components/FormError'
import {Button} from '@/components/ui/button'
import {orpc,type client} from '@/lib/orpc'
import {type FieldDef,type FormValues} from '@/lib/form-values'
import {fromDateInput,toDateInput} from '@/lib/utils'
import {refreshAfterDecision} from './request-kinds'
type Leave=Awaited<ReturnType<typeof client.leave.applications.forApproval>>
export function ResubmitLeaveForm({record:r,approvalId,onClose}:{record:Leave;approvalId:number;onClose:()=>void}) {
 const queryClient=useQueryClient(),types=useQuery(orpc.leave.types.list.queryOptions({input:{}}))
 const [initial]=useState<FormValues>(()=>({leaveTypeId:String(r.leaveType.id),fromDate:toDateInput(r.fromDate),toDate:toDateInput(r.toDate),fromSecondHalf:r.fromSecondHalf?'yes':'no',toFirstHalf:r.toFirstHalf?'yes':'no',reason:(r.isCancelRequest?r.cancelReason:r.reason)??''}))
 const [values,setValues]=useState(initial),[closed,setClosed]=useState(false)
 const save=useMutation(orpc.approvals.resubmit.mutationOptions({onSuccess:()=>{refreshAfterDecision(queryClient);setClosed(true)}}))
 const fields:FieldDef[]=[...(!r.isCancelRequest?[{name:'leaveTypeId',label:'Leave type',type:'select',required:true,options:(types.data??[]).map(t=>({value:String(t.id),label:t.name}))},{name:'fromDate',label:'From',type:'date',required:true},{name:'toDate',label:'To',type:'date',required:true},{name:'fromSecondHalf',label:'Start in second half',type:'yesno',required:true},{name:'toFirstHalf',label:'End in first half',type:'yesno',required:true}] as FieldDef[]:[]),{name:'reason',label:r.isCancelRequest?'Why cancel':'Reason',type:'textarea',required:true,wide:true}]
 function submit(){const correction=r.isCancelRequest?{reason:values.reason}:{leaveTypeId:Number(values.leaveTypeId),fromDate:fromDateInput(values.fromDate??'')!,toDate:fromDateInput(values.toDate??'')!,fromSecondHalf:values.fromSecondHalf==='yes',toFirstHalf:values.toFirstHalf==='yes',reason:values.reason};save.mutate({id:approvalId,correction})}
 return <FormDrawer title="Correct and resubmit leave" description="Dates, eligibility, attendance locks and available leave are checked again. Every approval step restarts." onClose={onClose} closed={closed} width={560} dirty={!closed&&JSON.stringify(values)!==JSON.stringify(initial)} footer={<><DrawerCancel/><Button variant="gold" disabled={save.isPending||fields.some(f=>f.required&&!values[f.name])||(values.reason??'').trim().length<3} onClick={submit}>{save.isPending?'Resubmitting…':'Resubmit for approval'}</Button></>}><FormError error={types.error??save.error}/><FieldsGrid fields={fields} values={values} onChange={(name,value)=>setValues(v=>({...v,[name]:value}))} disabled={save.isPending}/></FormDrawer>
}
