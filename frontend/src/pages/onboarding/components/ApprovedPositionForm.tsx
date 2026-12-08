import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FormDrawer, DrawerCancel } from '@/components/FormDrawer'
import { FieldInput, FieldsGrid } from '@/components/FormFields'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { type FieldDef, type FormValues, type Option, fromFormValues, toFormValues } from '@/lib/form-values'
import { toDateInput } from '@/lib/utils'
import type { ApprovedPosition } from '../ApprovedPositionsPage'

const fields: FieldDef[] = [
  {name:'title',label:'Approved position title',required:true,group:'Approval'},
  {name:'approvalReference',label:'Approval / vacancy reference',required:true,group:'Approval'},
  {name:'approvedOn',label:'Approval date',type:'date',required:true,group:'Approval'},
  {name:'openings',label:'Approved openings',type:'number',required:true,group:'Approval'},
  {name:'companyId',label:'Legal company',type:'search',required:true,group:'Placement'},
  {name:'plantId',label:'Legal plant',type:'search',required:true,group:'Placement'},
  {name:'departmentId',label:'Legal department',type:'search',required:true,group:'Placement'},
  {name:'costCenterId',label:'Cost centre',type:'search',group:'Placement',hint:'Working allocation can belong to another group company. Legal employment stays above.'},
  {name:'oumisPostId',label:'OUMIS working post',type:'search',group:'Placement',hint:'Company · plant · department within the selected cost centre.'},
  {name:'workLocationId',label:'Work location',type:'search',group:'Placement'},
  {name:'positionId',label:'Position master (optional)',type:'search',group:'Placement'},
  {name:'managerId',label:'Hiring / reporting manager',type:'search',required:true,group:'Reviewers'},
  {name:'designationIds',label:'Allowed designations',type:'checks',required:true,wide:true,group:'Designation & pay',hint:'Select the approved titles, such as Executive through Assistant Manager. Grades remain separate.'},
  {name:'gradeId',label:'Grade',type:'search',group:'Designation & pay'},
  {name:'annualCtcMin',label:'Minimum annual fixed CTC',type:'number',required:true,group:'Designation & pay'},
  {name:'annualCtcMax',label:'Maximum annual fixed CTC',type:'number',required:true,group:'Designation & pay'},
  {name:'currency',label:'Currency',required:true,group:'Designation & pay',hint:'Performance pay is separate from this fixed CTC range.'},
]
const ids = ['companyId','plantId','departmentId','costCenterId','oumisPostId','workLocationId','positionId','managerId','gradeId']

export function ApprovedPositionForm({position,onDone}:{position?:ApprovedPosition;onDone:()=>void}) {
  const queryClient = useQueryClient()
  const [initial] = useState(() => toFormValues(fields,position ?? {approvedOn:toDateInput(new Date()),openings:1,currency:'INR'}))
  const [values,setValues] = useState<FormValues>(initial)
  const [managerSearch,setManagerSearch] = useState('')
  const [chosenManager,setChosenManager] = useState<Option|null>(position?{value:String(position.managerId),label:`${position.manager.name} · ${position.manager.employeeCode}`}:null)
  const { covers } = useAccess()
  const companyId = Number(values.companyId) || 0, plantId = Number(values.plantId) || 0, departmentId = Number(values.departmentId) || 0
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  const plants = useQuery({...orpc.organization.plants.list.queryOptions({input:{companyId}}),enabled:!!companyId})
  const departments = useQuery({...orpc.organization.departments.list.queryOptions({input:{plantId}}),enabled:!!plantId})
  const costCenters = useQuery(orpc.organization.costCenters.list.queryOptions({input:{}}))
  const designations = useQuery(orpc.organization.designations.list.queryOptions())
  const grades = useQuery(orpc.organization.grades.list.queryOptions())
  const positions = useQuery(orpc.organization.positions.list.queryOptions())
  const locations = useQuery(orpc.organization.workLocations.list.queryOptions())
  const people = useQuery({...orpc.candidates.approvedPositions.people.queryOptions({input:{companyId,plantId,departmentId,costCenterId:Number(values.costCenterId)||undefined,oumisPostId:Number(values.oumisPostId)||undefined,search:managerSearch}}),enabled:!!(companyId&&plantId&&departmentId)})
  const options: Record<string,Option[]> = {
    companyId:(companies.data??[]).filter(c=>covers('ONBOARDING','WRITE',{companyId:c.id})).map(c=>({value:String(c.id),label:`${c.code} · ${c.name}`})),
    plantId:(plants.data??[]).filter(p=>covers('ONBOARDING','WRITE',{companyId,plantId:p.id})).map(p=>({value:String(p.id),label:`${p.plantCode} · ${p.name}`})),
    departmentId:(departments.data??[]).filter(d=>covers('ONBOARDING','WRITE',{companyId,plantId,departmentId:d.id})).map(d=>({value:String(d.id),label:d.name})),
    costCenterId:(costCenters.data??[]).map(c=>({value:String(c.id),label:`${c.code} · ${c.name} (${c.company.code})`})),
    oumisPostId:(people.data?.workingPosts??[]).map(p=>({value:String(p.id),label:`${p.plant.company.code} · ${p.plant.name} · ${p.department.name}`})),
    workLocationId:(locations.data??[]).map(l=>({value:String(l.id),label:l.name})),
    positionId:(positions.data??[]).map(p=>({value:String(p.id),label:p.name})),
    gradeId:(grades.data??[]).map(g=>({value:String(g.id),label:`${g.code} · ${g.name}`})),
    designationIds:(designations.data??[]).map(d=>({value:String(d.id),label:d.name})),
    managerId:(people.data?.people??[]).map(p=>({value:String(p.id),label:`${p.name} · ${p.employeeCode}`})),
  }
  if(chosenManager && chosenManager.value===values.managerId && !options.managerId!.some(p=>p.value===chosenManager.value)) options.managerId!.push(chosenManager)
  const done = () => { void queryClient.invalidateQueries({queryKey:orpc.candidates.approvedPositions.key()}); onDone() }
  const create = useMutation(orpc.candidates.approvedPositions.create.mutationOptions({onSuccess:done}))
  const update = useMutation(orpc.candidates.approvedPositions.update.mutationOptions({onSuccess:done}))
  const busy = create.isPending||update.isPending
  const set = (name:string,value:string) => {
    if(name==='managerId')setChosenManager(options.managerId!.find(o=>o.value===value)??null)
    if(name==='companyId'||name==='plantId')setChosenManager(null)
    setValues(v=>({ ...v,[name]:value,...(name==='companyId'?{plantId:'',departmentId:'',managerId:'',oumisPostId:''}:{}),...(name==='plantId'?{departmentId:'',managerId:''}:{}),...(name==='costCenterId'?{oumisPostId:''}:{}) }))
  }
  const prepared = fields.map(f=>({...f,options:options[f.name]??f.options,...(f.name==='plantId'&&{disabled:!companyId}),...(f.name==='departmentId'&&{disabled:!plantId}),...(['managerId','oumisPostId'].includes(f.name)&&{disabled:!departmentId})}))
  const missing = fields.some(f=>f.required&&!values[f.name]?.trim()) || !people.data?.hod
  const save = () => {
    const data = fromFormValues(fields,values)
    for(const id of ids) data[id] = values[id] ? Number(values[id]) : null
    data.designationIds = values.designationIds!.split(',').filter(Boolean).map(Number)
    const input = {...data,hodId:people.data!.hod!.id} as Parameters<typeof client.candidates.approvedPositions.create>[0]
    if(position) update.mutate({...input,id:position.id,expectedUpdatedAt:position.updatedAt})
    else create.mutate(input)
  }
  return <FormDrawer onClose={onDone} title={position?'Edit approved position':'Record approved position'} description="Use the existing approval reference. This records an approved vacancy; candidate terms still go through hiring review." width={780} dirty={JSON.stringify(values)!==JSON.stringify(initial)} busy={busy} footer={<><DrawerCancel disabled={busy}/><Button variant="gold" disabled={missing||busy||people.isFetching} onClick={save}>{busy?'Saving…':'Save approved position'}</Button></>}>
    <FieldsGrid fields={prepared.filter(f=>['Approval','Placement'].includes(f.group??''))} values={values} onChange={set} disabled={busy}/>
    <section className="space-y-3 border-y border-border/60 py-3"><h3 className="text-sm font-semibold">Reviewers</h3><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><label htmlFor="manager-search" className="text-xs text-muted-foreground">Find reporting manager</label><Input id="manager-search" value={managerSearch} onChange={e=>setManagerSearch(e.target.value)} disabled={!departmentId||busy} placeholder="Name or employee ID at the legal site" className="h-9 rounded-xl"/></div><FieldInput field={prepared.find(f=>f.name==='managerId')!} value={values.managerId??''} onChange={v=>set('managerId',v)} disabled={busy}/></div><div className="text-sm"><span className="text-muted-foreground">Current HOD: </span>{people.isFetching ? <Skeleton className="inline-block h-4 w-40"/> : people.data?.hod ? `${people.data.hod.name} · ${people.data.hod.employeeCode}` : departmentId ? 'No eligible HOD appointed. Update HOD appointments before saving.' : 'Choose a legal department first.'}</div></section>
    <FieldsGrid fields={prepared.filter(f=>f.group==='Designation & pay').map(f=>f.name==='designationIds'?{...f,hint:designations.isSuccess&&!designations.data.length?'No active designations in HRMS. Add the approved titles in Organization before saving.':f.hint}:f)} values={values} onChange={set} disabled={busy}/>
    <FormError error={create.error??update.error??people.error??companies.error??plants.error??departments.error??costCenters.error??designations.error??grades.error??positions.error??locations.error}/>
  </FormDrawer>
}
