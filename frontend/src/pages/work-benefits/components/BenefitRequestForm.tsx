import { useState } from 'react'
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query'
import { DrawerCancel,FormDrawer } from '@/components/FormDrawer'
import { FieldsGrid } from '@/components/FormFields'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { orpc,type client } from '@/lib/orpc'
import { type FieldDef,type FormValues,toFormValues } from '@/lib/form-values'
import { fromDateInput,toDateInput,todayDay } from '@/lib/utils'
import { BenefitFactsSkeleton } from '@/components/skeletons/work-benefits/BenefitsSkeleton'
import type { BenefitKind } from './benefit-labels'
import { refreshAfterDecision } from '@/pages/approvals/components/request-kinds'
type Overtime = Awaited<ReturnType<typeof client.overtime.get>>
type Encashment = Awaited<ReturnType<typeof client.leave.benefits.get>>
export function BenefitRequestForm({kind,onClose,returned}:{kind:BenefitKind;onClose:()=>void;returned?:Overtime|Encashment}) {
 const queryClient=useQueryClient()
 const overtime=kind==='overtime'
 const options=useQuery({...orpc.leave.benefits.options.queryOptions(),enabled:!overtime})
 const base:FieldDef[]=[
  ...(overtime?[{name:'workDate',label:'Completed working day',type:'date',required:true,disabled:!!returned},{name:'minutes',label:'Overtime minutes',type:'number',required:true},{name:'outcome',label:'Requested outcome',type:'select',required:true,options:[{value:'PAY',label:'Overtime pay'},{value:'COMP_OFF',label:'Compensatory leave'}]}] as FieldDef[]:[{name:'leaveTypeId',label:'Leave type',type:'select',required:true,options:(options.data??[]).map(t=>({value:String(t.leaveTypeId),label:t.name}))},{name:'days',label:'Days to encash',type:'number',required:true}] as FieldDef[]),
  {name:'reason',label:'Reason',type:'textarea',required:true,wide:true,hint:'At least 10 characters. Approvers see this explanation.'},
 ]
 const [initial]=useState<FormValues>(()=>toFormValues(base,returned?('workDate' in returned?{...returned,workDate:toDateInput(returned.workDate)}:returned):{}))
 const [values,setValues]=useState(initial),[closed,setClosed]=useState(false)
 const [todayDate]=useState(todayDay)
 const workDate=fromDateInput(values.workDate??'')
 const preview=useQuery({...orpc.overtime.preview.queryOptions({input:{workDate:workDate??todayDate}}),enabled:overtime&&!!workDate})
 const refresh=()=>{refreshAfterDecision(queryClient);setClosed(true)}
 const submitOt=useMutation(orpc.overtime.submit.mutationOptions({onSuccess:refresh}))
 const submitEncash=useMutation(orpc.leave.benefits.submit.mutationOptions({onSuccess:refresh}))
 const resubmit=useMutation(orpc.approvals.resubmit.mutationOptions({onSuccess:refresh}))
 const pending=submitOt.isPending||submitEncash.isPending||resubmit.isPending
 const selected=options.data?.find(t=>t.leaveTypeId===Number(values.leaveTypeId))
 const incomplete=!values.reason||values.reason.trim().length<10||(overtime?(!workDate||!Number(values.minutes)||!values.outcome||!preview.data):(!selected||!Number(values.days)))
 function save(){
  if(overtime){if(!workDate)return;const input={workDate,minutes:Number(values.minutes),outcome:values.outcome as 'PAY'|'COMP_OFF',reason:values.reason??''};if(returned)resubmit.mutate({id:returned.approvalRequestId,correction:input});else submitOt.mutate(input)}
  else {const input={leaveTypeId:Number(values.leaveTypeId),days:Number(values.days),effectiveDate:fromDateInput(toDateInput(todayDay()))!,reason:values.reason??''};if(returned)resubmit.mutate({id:returned.approvalRequestId,correction:input});else submitEncash.mutate(input)}
 }
 return <FormDrawer title={`${returned?'Correct':'Request'} ${overtime?'working-day overtime':'leave encashment'}`} description={returned?'Every approval step will restart. Earlier decisions remain in the history.':'Review the policy limits before sending for approval.'} width={560} onClose={onClose} closed={closed} dirty={!closed&&JSON.stringify(values)!==JSON.stringify(initial)} footer={<><DrawerCancel/><Button variant="gold" disabled={pending||incomplete} onClick={save}>{pending?'Sending…':returned?'Resubmit for approval':'Send for approval'}</Button></>}>
  <FormError error={options.error??submitOt.error??submitEncash.error??resubmit.error}/>
  {!overtime&&options.isPending?<BenefitFactsSkeleton variant="form"/>:<FieldsGrid fields={base} values={values} onChange={(name,value)=>setValues(v=>({...v,[name]:value}))} disabled={pending}/>}
  {overtime&&workDate&&<><FormError error={preview.error}/>{preview.isPending?<BenefitFactsSkeleton variant="preview"/>:preview.data&&<div className="rounded-xl bg-hero p-4 text-hero-foreground"><p className="text-sm">Recorded {preview.data.workedMinutes} min · planned {preview.data.plannedMinutes} min</p><p className="mt-1 text-xl font-medium tabular-nums">Up to {preview.data.maximum} minutes eligible</p><p className="mt-2 text-xs text-hero-foreground/75">Minimum {preview.data.minimum} min · units of {preview.data.rounding} min · decision window {preview.data.decisionHours} hours</p></div>}</>}
  {!overtime&&selected&&<div className="rounded-xl bg-hero p-4 text-hero-foreground"><p className="text-xl font-medium tabular-nums">{selected.available} days available</p><p className="mt-2 text-xs text-hero-foreground/75">Retain {selected.retainedDays} · up to {selected.maximumDays} per request · {selected.usedThisYear} of {selected.yearlyDays} days requested this year</p></div>}
  {!overtime&&options.data?.length===0&&<p className="text-sm text-muted-foreground">Encashment is not enabled for an eligible leave type. Ask HR to configure your company policy.</p>}
 </FormDrawer>
}
