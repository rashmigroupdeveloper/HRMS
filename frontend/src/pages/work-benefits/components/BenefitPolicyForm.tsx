import {useState} from 'react'
import {useMutation,useQueryClient} from '@tanstack/react-query'
import {DrawerCancel,FormDrawer} from '@/components/FormDrawer'
import {FieldsGrid} from '@/components/FormFields'
import {FormError} from '@/components/FormError'
import {Button} from '@/components/ui/button'
import {orpc,type client} from '@/lib/orpc'
import {type FieldDef,type FormValues,toFormValues,isShown} from '@/lib/form-values'
import {fromDateInput,toDateInput,todayDay} from '@/lib/utils'
import {POLICY_NOTE,type BenefitKind} from './benefit-labels'
type OtPolicy=NonNullable<Awaited<ReturnType<typeof client.overtime.policy>>['policy']>
type EncashPolicy=Awaited<ReturnType<typeof client.leave.benefits.policies>>['policies'][number]
type Setup=Awaited<ReturnType<typeof client.leave.benefits.setup>>
const yesNo=[{value:'yes',label:'Enabled'},{value:'no',label:'Off'}]
export function BenefitPolicyForm({kind,companyId,version,policy,components,types=[],onClose}:{kind:BenefitKind;companyId:number;version:number;policy:OtPolicy|EncashPolicy|null;components:Setup['components'];types?:Setup['types'];onClose:()=>void}) {
 const overtime=kind==='overtime',queryClient=useQueryClient()
 const choices=(monthly:boolean)=>components.filter(c=>c.kind==='EARNING'&&c.enteredMonthly!==monthly&&(!c.statutoryRole||monthly)).map(c=>({value:String(c.id),label:c.name}))
 const fields:FieldDef[]=[
  {name:'effectiveFrom',label:'Policy starts on',type:'date',required:true},
  {name:'isEnabled',label:'Company policy',type:'select',required:true,options:yesNo},
  ...(!overtime?[{name:'leaveTypeId',label:'Leave type',type:'select',required:true,disabled:!!policy,options:types.map(t=>({value:String(t.id),label:t.name}))}] as FieldDef[]:[]),
  ...(overtime?[
   {name:'employmentTypes',label:'Eligible employment types',type:'checks',required:true,wide:true,options:['PERMANENT','CONTRACT','TRAINEE','CONSULTANT','APPRENTICE'].map(value=>({value,label:value.charAt(0)+value.slice(1).toLowerCase()}))},
   {name:'workforceCategories',label:'Eligible workforce',type:'checks',required:true,options:[{value:'WHITE_COLLAR',label:'White collar'},{value:'BLUE_COLLAR',label:'Blue collar'}]},
   {name:'minimumMinutes',label:'Minimum excess minutes',type:'number',required:true},{name:'roundingMinutes',label:'Round down to (minutes)',type:'number',required:true},{name:'maximumMinutes',label:'Maximum minutes per day',type:'number',required:true},
   {name:'decisionHours',label:'Decision window (hours per step)',type:'number',required:true},{name:'onBreach',label:'When the window passes',type:'select',required:true,options:[{value:'WAIT',label:'Wait and remind'},{value:'EXPIRE',label:'Expire the request'},{value:'AUTO_REJECT',label:'Reject the request'}]},
   {name:'allowPay',label:'Allow overtime pay',type:'yesno',required:true},{name:'allowCompOff',label:'Allow compensatory leave',type:'yesno',required:true},
  ] as FieldDef[]:[{name:'maximumDays',label:'Maximum days per request',type:'number',required:true},{name:'retainedDays',label:'Days to retain',type:'number',required:true},{name:'yearlyDays',label:'Yearly limit (days)',type:'number',required:true}] as FieldDef[]),
  {name:'basisComponentId',label:'Monthly salary basis',type:'select',options:choices(true),required:!overtime,group:'Pay valuation'},
  {name:overtime?'monthlyHours':'monthlyDays',label:overtime?'Monthly divisor (hours)':'Monthly divisor (days)',type:'number',required:!overtime,group:'Pay valuation'},
  ...(overtime?[{name:'multiplier',label:'Overtime rate multiplier',type:'number',group:'Pay valuation'}] as FieldDef[]:[]),
  {name:'earningComponentId',label:'Payroll earning component',type:'select',options:choices(false),required:!overtime,group:'Pay valuation'},
  ...(overtime?[{name:'minutesPerDay',label:'Minutes for one leave day',type:'number',group:'Compensatory leave'},{name:'expiryDays',label:'Days until credit expires',type:'number',group:'Compensatory leave'}] as FieldDef[]:[]),
 ]
 for(const field of fields) {
  if(overtime && field.group === 'Pay valuation') {field.showIf=v=>v.allowPay==='yes';field.required=true}
  if(overtime && field.group === 'Compensatory leave') {field.showIf=v=>v.allowCompOff==='yes';field.required=true}
 }
 const [initial]=useState<FormValues>(()=>{const p=policy as OtPolicy|EncashPolicy|null;return {...toFormValues(fields,p??{}),...(p&&'employmentTypes' in p?{employmentTypes:p.employmentTypes.join(','),workforceCategories:p.workforceCategories.join(','),allowPay:p.allowPay?'yes':'no',allowCompOff:p.allowCompOff?'yes':'no'}:{}),isEnabled:p?(p.isEnabled?'yes':'no'):'',effectiveFrom:p?toDateInput(todayDay()):''}})
 const [values,setValues]=useState(initial),[closed,setClosed]=useState(false)
 const success=()=>{void queryClient.invalidateQueries({queryKey:orpc.overtime.key()});void queryClient.invalidateQueries({queryKey:orpc.leave.key()});setClosed(true)}
 const ot=useMutation(orpc.overtime.savePolicy.mutationOptions({onSuccess:success})),encash=useMutation(orpc.leave.benefits.savePolicy.mutationOptions({onSuccess:success}))
 const pending=ot.isPending||encash.isPending
 function save(){
  const base={companyId,expectedVersion:version,effectiveFrom:fromDateInput(values.effectiveFrom??'')!,isEnabled:values.isEnabled==='yes'}
  const num=(k:string)=>Number(values[k]),optional=(k:string)=>values[k]?Number(values[k]):null
  if(overtime)ot.mutate({...base,employmentTypes:(values.employmentTypes??'').split(',').filter(Boolean) as OtPolicy['employmentTypes'],workforceCategories:(values.workforceCategories??'').split(',').filter(Boolean) as OtPolicy['workforceCategories'],minimumMinutes:num('minimumMinutes'),roundingMinutes:num('roundingMinutes'),maximumMinutes:num('maximumMinutes'),decisionHours:num('decisionHours'),onBreach:values.onBreach as 'WAIT'|'EXPIRE'|'AUTO_REJECT',allowPay:values.allowPay==='yes',allowCompOff:values.allowCompOff==='yes',basisComponentId:optional('basisComponentId'),monthlyHours:optional('monthlyHours'),multiplier:optional('multiplier'),earningComponentId:optional('earningComponentId'),minutesPerDay:optional('minutesPerDay'),expiryDays:optional('expiryDays')})
  else encash.mutate({...base,leaveTypeId:num('leaveTypeId'),maximumDays:num('maximumDays'),retainedDays:num('retainedDays'),yearlyDays:num('yearlyDays'),basisComponentId:num('basisComponentId'),monthlyDays:num('monthlyDays'),earningComponentId:num('earningComponentId')})
 }
 const missing=fields.some(f=>isShown(f,values)&&f.required&&!values[f.name])
 return <FormDrawer title={`${overtime?'Overtime':'Leave encashment'} policy`} description={`Save version ${version+1} for this company.`} width={640} onClose={onClose} dirty={!closed&&JSON.stringify(values)!==JSON.stringify(initial)} closed={closed} footer={<><DrawerCancel/><Button variant="gold" disabled={pending||missing} onClick={save}>{pending?'Saving…':'Save policy version'}</Button></>}><FormError error={ot.error??encash.error}/><FieldsGrid fields={fields} values={values} onChange={(name,value)=>setValues(v=>({...v,[name]:value}))} disabled={pending}/><p className="text-xs text-muted-foreground">{POLICY_NOTE} HR enters all rates and limits; no values are prefilled for a new policy.</p></FormDrawer>
}
