import { IntakeDraftActions } from './IntakeDraftActions'
import { InfoTip } from '@/components/InfoTip'
import { InrEquivalent } from '@/components/InrEquivalent'
import { ReviewDocumentPicker } from './ReviewDocumentsCard'
import { NewCandidatePhoto } from './CandidatePhoto'
import { type ReviewDocumentChoice, uploadReviewDocuments } from './review-documents'
import { useIntakeDraft, useProtectIntakeDraft } from './useIntakeDraft'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BriefcaseBusiness, CalendarRange, Check, ClipboardList, FileCheck2, FileText, Lock, type LucideIcon, PenLine, Send, TrendingUp, TriangleAlert, UserRound, Wallet, X } from 'lucide-react'
import { Link } from 'react-router'
import { OfferDialogSkeleton } from '@/components/skeletons/onboarding/OfferDialogSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import type { ApprovedPosition } from '../ApprovedPositionsPage'
import { Pill } from '@/components/Pill'
import { useCallback, useRef, useState } from 'react'
import { useSettled } from '@/hooks/useSettled'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useAccess, type Where } from '@/hooks/useAccess'
import { type StructureChoice, useStructureBreakup } from '@/hooks/useStructureBreakup'
import { client, orpc } from '@/lib/orpc'
import { cn, costCentreLabel, formatDate, formatMoney, monthlyOf, periodEnd, periodLength, periodText, sumMoney, toDateInput, todayDay, plantLabel } from '@/lib/utils'
import { FieldsGrid } from '@/components/FormFields'
import { type BreakupValues, breakupLines, changedValues, type FieldDef, type FormValues, fromFormValues, isShown, type StagePayValue, type StagePayValues, stagePaysInput, stagePayValuesOf, stagesAfterFirst, toFormValues } from '@/lib/form-values'
import { type Candidate, DOCUMENT_TYPE, EMPLOYMENT_TYPE, EMPLOYMENT_TYPES_FOR, FIXED_PERIOD, fullName, JOINING_TYPE, type Option, SALUTATION, STATUS_TONE, statusLabel, toOptions, WORKFORCE } from './labels'
import { SalaryBreakupFields } from '@/components/SalaryBreakupFields'
import { StagePayFields } from '@/components/StagePayFields'
import { SalaryStructurePicker, SalaryStructureStatus } from '@/components/SalaryStructurePicker'

type CreateInput = Parameters<typeof client.candidates.create>[0]
type UpdateInput = Parameters<typeof client.candidates.update>[0]

// About the person - editable in every open status
// the background at the interview (2026-12-28): optional, a record only - never on a letter, never locked by an approval
const BACKGROUND = ['dateOfBirth', 'totalExperienceYears', 'lastCompany', 'existingAnnualCtc', 'finalInterviewer', 'recruiterName']
const PERSON = ['salutation', 'firstName', 'middleName', 'lastName', 'mobile', 'personalEmail', 'address', ...BACKGROUND]
// Still changeable once the offer is accepted
const CHANGEABLE_WHEN_ACCEPTED = ['proposedJoiningDate', 'extraRequiredDocuments']
// a notice period in months or days (2026-12-22) - a number and Months / Days beside it (2026-12-23), saved as "1M" / "30D"
// and printed on the letters as "one month" / "30 days"
const NOTICE_INFO = 'Type the number and choose Months or Days beside it. The letter prints it as "one month" or "30 days".'
// what HR still changes after the CEO's approval (the user, 2026-12-22: the whole "Dates, probation and notice" section;
// 2027-01-02: the designation and position) -
// the same list as OPEN_AFTER_APPROVAL in recruitment-approvals.service.ts, change both together
const OPEN_AFTER_APPROVAL = ['designationId', 'positionId', 'proposedJoiningDate', 'offerValidUntil', 'contractEndDate', 'trainingMonths', 'noticeMonthsTraining', 'probationMonths', 'noticeMonthsProbation', 'noticeMonthsConfirmed', 'extraRequiredDocuments', 'joiningFormOnAcceptance', ...BACKGROUND]
const ID_FIELDS = ['approvedPositionId', 'companyId', 'plantId', 'workLocationId', 'positionId', 'departmentId', 'designationId', 'gradeId']
// compulsory for a new candidate, its review and its LOI (2026-12-18); a candidate whose LOI went out before keeps none
const COMPULSORY_AT_ONBOARDING = ['workLocationId', 'positionId']

// The form in sections; every field is printed on the offer letter or decides which letter / joining pack is used
// (`short` names the step in the bar on top; the section's element id is `offer-<id>`)
const SECTIONS: { id: string; title: string; short: string; icon: LucideIcon; hint?: string; fields: FieldDef[] }[] = [
  {id:'approved',title:'Approved vacancy',short:'Vacancy',icon:BriefcaseBusiness,hint:'Choose the approved vacancy before entering candidate terms.',fields:[
    {name:'approvedPositionId',label:'Approved vacancy',type:'search',required:true,wide:true},
    {name:'hiringReason',label:'Hiring reason',type:'select',required:true,options:[{value:'NEW_POSITION',label:'New position'},{value:'REPLACEMENT',label:'Replacement'}]},
    {name:'replacementEmployeeCode',label:'Replaced employee ID',required:true,showIf:v=>v.hiringReason==='REPLACEMENT',hint:'Enter the employee ID from RashmiOne. Salary is compared during hiring review.'},
  ]},
  {
    id: 'candidate',
    title: 'Candidate',
    short: 'Candidate',
    icon: UserRound,
    hint: 'Who the offer letter is addressed to.',
    fields: [
      { name: 'salutation', label: 'Salutation', type: 'select', options: toOptions(SALUTATION) },
      { name: 'firstName', label: 'First name', required: true },
      { name: 'middleName', label: 'Middle name' },
      { name: 'lastName', label: 'Last name' },
      { name: 'mobile', label: 'Mobile', required: true, placeholder: '10-digit mobile' },
      { name: 'personalEmail', label: 'Personal email', type: 'email', placeholder: 'name@example.com', info: 'The letter and the candidate’s link are e-mailed here.' },
      { name: 'address', label: 'Address (printed on the letter)', type: 'textarea', wide: true, placeholder: 'House, street, city, state - PIN' },
    ],
  },
  {
    id: 'background',
    title: 'Background at the interview',
    short: 'Background',
    icon: ClipboardList,
    hint: 'Optional, and not printed on any letter. The HR Head and CEO see it in the "LOI pending" export; anything left empty shows there as NA (the recruiter as whoever entered the candidate).',
    fields: [
      { name: 'dateOfBirth', label: 'Date of birth', type: 'date', max: toDateInput(todayDay()) },
      { name: 'totalExperienceYears', label: 'Total experience (years)', type: 'number', placeholder: 'e.g. 5.5' },
      { name: 'lastCompany', label: 'Last company' },
      { name: 'existingAnnualCtc', label: 'Existing CTC per year', type: 'number', placeholder: 'e.g. 750000', info: 'What the candidate earns now, for a whole year, in the same currency as the offer.' },
      { name: 'finalInterviewer', label: 'Final interviewer', placeholder: 'e.g. Mr. S. K. Patra' },
      { name: 'recruiterName', label: 'Recruiter name', info: 'The person who enters the candidate, unless you name someone else.' },
    ],
  },
  {
    id: 'position',
    title: 'Position',
    short: 'Position',
    icon: BriefcaseBusiness,
    hint: 'Where the person joins and on what terms - it decides the letter and the joining pack.',
    fields: [
      { name: 'companyId', label: 'Company', type: 'select', required: true },
      // company -> plant -> department (2026-11-18): the plant is one of the company's, the department one of the plant's
      { name: 'plantId', label: 'Plant', type: 'search', required: true },
      { name: 'departmentId', label: 'Department', type: 'search' },
      { name: 'workLocationId', label: 'Work location (initial posting)', type: 'select', required: true },
      { name: 'designationId', label: 'Designation', type: 'select', required: true },
      // the post hired for, from the Position master - a missing one can be added here (2026-12-18)
      { name: 'positionId', label: 'Position', type: 'search', required: true, placeholder: 'Type to search or add…' },
      { name: 'gradeId', label: 'Grade', type: 'select' },
      { name: 'joiningType', label: 'Joining type', type: 'select', required: true, options: toOptions(JOINING_TYPE) },
      { name: 'employmentType', label: 'Employment type', type: 'select', required: true, options: toOptions(EMPLOYMENT_TYPE) },
      { name: 'workforceCategory', label: 'Workforce', type: 'select', required: true, options: toOptions(WORKFORCE) },
    ],
  },
  {
    id: 'dates',
    title: 'Dates, probation and notice',
    short: 'Dates',
    icon: CalendarRange,
    hint: 'When the person joins, and the last day the offer can be accepted. The letter cannot be sent without it.',
    fields: [
      { name: 'proposedJoiningDate', label: 'Joining date', type: 'date', required: true },
      { name: 'offerValidUntil', label: 'Offer valid until', type: 'date', required: true },
      // shown for every employment type but permanent and trainee; required for the fixed-period ones (see prepare)
      { name: 'contractEndDate', label: 'Contract / engagement end', type: 'date', showIf: (v) => !!v.employmentType && v.employmentType !== 'PERMANENT' && v.employmentType !== 'TRAINEE' },
      // a trainee's offer: training first, then probation (employment stages, 2026-12-12)
      { name: 'trainingMonths', label: 'Training (months)', type: 'number', required: true, placeholder: 'e.g. 6', showIf: (v) => v.employmentType === 'TRAINEE' },
      { name: 'noticeMonthsTraining', label: 'Notice during training', type: 'notice', info: NOTICE_INFO, showIf: (v) => v.employmentType === 'TRAINEE' },
      { name: 'probationMonths', label: 'Probation (months)', type: 'number', placeholder: 'e.g. 6' },
      { name: 'noticeMonthsProbation', label: 'Notice during probation', type: 'notice', info: NOTICE_INFO },
      { name: 'noticeMonthsConfirmed', label: 'Notice after confirmation', type: 'notice', info: NOTICE_INFO },
    ],
  },
  {
    id: 'pay',
    title: 'Pay',
    short: 'Pay',
    icon: Wallet,
    hint: 'Annual CTC is the fixed CTC; performance pay comes on top (Total CTC on the letter).',
    fields: [
      { name: 'annualCtc', label: 'Annual CTC (fixed)', type: 'number', required: true, placeholder: 'e.g. 840000' },
      { name: 'performancePayAnnual', label: 'Performance pay per year', type: 'number', placeholder: 'optional' },
      { name: 'ctcCurrency', label: 'CTC currency', placeholder: 'INR' },
    ],
  },
  // the planned pay of the later stages (2026-12-12) - its own editor below, no plain fields
  { id: 'stages', title: 'Pay at the next stages', short: 'Stage pay', icon: TrendingUp, fields: [] },
  {
    id: 'documents',
    title: 'Documents needed',
    short: 'Documents',
    icon: FileCheck2,
    hint: 'The documents under "Always needed" are required for this joining type. Tick any others this offer needs - the candidate uploads them before signing the joining form, and HR verifies them before joining. Can change until joining.',
    fields: [{ name: 'extraRequiredDocuments', label: 'Also needed for this offer', type: 'checks', wide: true }],
  },
  {
    id: 'after',
    title: 'After acceptance',
    short: 'Joining link',
    icon: Send,
    hint: "Not printed on the letter. Unticked, HR sends the joining form link from the candidate's Joining form tab after they accept.",
    fields: [
      {
        name: 'joiningFormOnAcceptance',
        label: 'Joining form',
        type: 'checkbox',
        wide: true,
        placeholder: 'Open the joining form when the candidate accepts - its link is e-mailed to them then',
      },
    ],
  },
]
const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields)
// where the person joins - a new offer takes them from the approved vacancy, so they wait for it
const FROM_VACANCY = ['companyId', 'plantId', 'departmentId', 'workLocationId', 'positionId', 'gradeId']

const breakupOf = (candidate?: Candidate): BreakupValues =>
  Object.fromEntries((candidate?.salaryLines ?? []).map((l) => [l.salaryComponent.id, String(l.monthlyAmount)]))

const sameBreakup = (a: BreakupValues, b: BreakupValues) => JSON.stringify(breakupLines(a).sort((x, y) => x.salaryComponentId - y.salaryComponentId)) === JSON.stringify(breakupLines(b).sort((x, y) => x.salaryComponentId - y.salaryComponentId))

// New offer (candidate = undefined) or edit an existing one.
export function OfferDialog({
  open,
  onOpenChange,
  candidate,
  onCreated,
  initialPositionId,
  review,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  candidate?: Candidate
  initialPositionId?: number
  review?: { approved: boolean; master: boolean; stageName?: string; hodName?: string }
  onCreated?: (id: number) => void
}) {
  const position = useQuery({...orpc.candidates.approvedPositions.get.queryOptions({input:{id:initialPositionId??0}}),enabled:open&&!!initialPositionId})
  if (!open) return null
  if(initialPositionId && !position.data) return <FormDrawer onClose={()=>onOpenChange(false)} width={800} bodyClassName="border-t bg-surface-2/50" title="New candidate" description="Create a draft, then submit it for hiring approval before sending the Letter of Intent." footer={<DrawerCancel/>}><FormError error={position.error}/>{position.isPending&&<OfferDialogSkeleton/>}</FormDrawer>
  return <OfferForm initialPosition={position.data} candidate={candidate} review={review} onDone={() => onOpenChange(false)} onCreated={onCreated} />
}

function OfferForm({ candidate, initialPosition, onDone, onCreated, review }: { candidate?: Candidate; initialPosition?: ApprovedPosition; review?: { approved: boolean; master: boolean; stageName?: string; hodName?: string }; onDone: () => void; onCreated?: (id: number) => void }) {
  const queryClient = useQueryClient()
  const { covers, me } = useAccess()
  const [expectedUpdatedAt] = useState(candidate?.updatedAt)
  const approvalLocked = !!review?.approved && !review.master
  const mayEditAfterApproval = (name: string) => OPEN_AFTER_APPROVAL.includes(name) || (name === 'departmentId' && !candidate?.department)
  const draft = useIntakeDraft({ kind: 'CANDIDATE' }, !candidate, onDone)
  const [initial] = useState<FormValues>(() =>
    toFormValues(
      ALL_FIELDS,
      candidate
        ? {
            ...candidate,
            replacementEmployeeCode:candidate.replacementEmployee?.employeeCode,
            companyId: candidate.company.id,
            plantId: candidate.plant.id,
            workLocationId: candidate.workLocation?.id,
            positionId: candidate.position?.id,
            departmentId: candidate.department?.id,
            designationId: candidate.designation.id,
            gradeId: candidate.grade?.id,
          }
        : { salutation: 'MR', trainingMonths: 6, noticeMonthsTraining: '1M', probationMonths: 6, noticeMonthsProbation: '1M', noticeMonthsConfirmed: '1M',hiringReason:'NEW_POSITION',recruiterName:me?.name,...(initialPosition&&{approvedPositionId:initialPosition.id,companyId:initialPosition.companyId,plantId:initialPosition.plantId,departmentId:initialPosition.departmentId,workLocationId:initialPosition.workLocationId,positionId:initialPosition.positionId,gradeId:initialPosition.gradeId,ctcCurrency:initialPosition.currency}) },
    ),
  )
  const [values, setValues] = useState(initial)
  const [initialBreakup] = useState(() => breakupOf(candidate))
  // the planned pay of the later stages (2026-12-12)
  const [initialStages] = useState(() => stagePayValuesOf(candidate?.stagePays))
  const [typedStages, setStages] = useState(initialStages)
  // "Pay after confirmation is the same as during probation" (the user, 2026-12-28): the confirmed pay then follows the
  // probation pay - a trainee's planned one, else the offer's own. Ticked already when the saved offer has them equal.
  const [samePay, setSamePay] = useState(() => {
    if (!candidate || !(Number(initialStages.CONFIRMED.annualCtc) > 0)) return false
    const probation = candidate.employmentType === 'TRAINEE' ? initialStages.PROBATION : { annualCtc: initial.annualCtc ?? '', performancePayAnnual: initial.performancePayAnnual ?? '', breakup: initialBreakup }
    const key = (s: StagePayValue) => JSON.stringify([Number(s.annualCtc) || 0, Number(s.performancePayAnnual) || 0])
    return key(probation) === key(initialStages.CONFIRMED) && sameBreakup(probation.breakup, initialStages.CONFIRMED.breakup)
  })

  const approvedPositions = useQuery(orpc.candidates.approvedPositions.list.queryOptions({input:{includeClosed:!!candidate}}))
  const selectedPosition = approvedPositions.data?.find(p=>String(p.id)===values.approvedPositionId) ?? (initialPosition && String(initialPosition.id)===values.approvedPositionId ? initialPosition : undefined)
  const replacement = useQuery({...orpc.candidates.approvedPositions.replacement.queryOptions({input:{positionId:Number(values.approvedPositionId)||0,employeeCode:values.replacementEmployeeCode??''}}),enabled:!!values.approvedPositionId&&values.hiringReason==='REPLACEMENT'&&!!values.replacementEmployeeCode?.trim()})
  const companies = useQuery(orpc.organization.companies.list.queryOptions())
  // the plants of the chosen company, and the departments of the chosen plant
  const companyId = Number(values.companyId) || 0
  const plantId = Number(values.plantId) || 0
  const plants = useQuery({ ...orpc.organization.plants.list.queryOptions({ input: { companyId } }), enabled: companyId > 0 })
  const departments = useQuery({ ...orpc.organization.departments.list.queryOptions({ input: { plantId } }), enabled: plantId > 0 })
  const designations = useQuery(orpc.organization.designations.list.queryOptions())
  const grades = useQuery(orpc.organization.grades.list.queryOptions())
  // one group-wide list - any company can place people at any work location
  const locations = useQuery(orpc.organization.workLocations.list.queryOptions())
  const positions = useQuery(orpc.organization.positions.list.queryOptions())
  // a position not in the list yet is added from the field itself (Onboarding Edit may - 2026-12-18)
  const addPosition = useMutation(orpc.organization.positions.create.mutationOptions({
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.organization.positions.key() }),
  }))
  const createPosition = {
    noun: 'position',
    run: async (name: string) => {
      const made = await addPosition.mutateAsync({ name })
      return { value: String(made.id), label: made.name }
    },
  }
  const salaryComponents = useQuery(orpc.organization.salaryComponents.list.queryOptions())
  // the pack's compulsory documents and what an offer may ask for on top (2026-11-20)
  const docRules = useQuery(orpc.candidates.documents.requirements.queryOptions())

  // employees already using the mobile / e-mail typed on a new offer (a rehire, or an offer made twice) - shown, never blocking
  const typedMobile = (values.mobile ?? '').trim()
  const typedEmail = (values.personalEmail ?? '').trim()
  // settled as text when HR stops typing (an object would be new on every render)
  const contact = JSON.parse(useSettled(JSON.stringify({
    mobile: typedMobile.replace(/\D/g, '').length >= 10 ? typedMobile : undefined,
    personalEmail: /^\S+@\S+\.\S+$/.test(typedEmail) ? typedEmail : undefined,
  }), 500)) as { mobile?: string; personalEmail?: string }
  const duplicates = useQuery({ ...orpc.candidates.duplicates.queryOptions({ input: contact }), enabled: !candidate && !!(contact.mobile || contact.personalEmail), retry: false })

  // only where the viewer may place offers (data access - the backend checks the same)
  const placeable = (where: Where) => covers('ONBOARDING', 'WRITE', where)
  const masterOptions: Record<string, Option[]> = {
    approvedPositionId:(approvedPositions.data??[]).filter(p=>!p.closedAt || p.id===candidate?.approvedPositionId).map(p=>({value:String(p.id),label:`${p.title} · ${p.company.code} · ${p.approvalReference}`})),
    companyId: (companies.data ?? []).filter((c) => placeable({ companyId: c.id })).map((c) => ({ value: String(c.id), label: `${c.code} · ${c.name}` })),
    plantId: companyId
      ? (plants.data ?? []).filter((p) => placeable({ companyId, plantId: p.id })).map((p) => ({ value: String(p.id), label: plantLabel(p) }))
      : [],
    workLocationId: (locations.data ?? []).map((l) => ({ value: String(l.id), label: `${l.name} (${l.countryCode})` })),
    designationId: (designations.data ?? []).map((d) => ({ value: String(d.id), label: d.name })),
    positionId: [
      ...(positions.data ?? []).map((p) => ({ value: String(p.id), label: p.name })),
      // the offer's own position still shows when it was retired since
      ...(candidate?.position && !(positions.data ?? []).some((p) => p.id === candidate.position!.id) ? [{ value: String(candidate.position.id), label: candidate.position.name }] : []),
    ],
    departmentId: plantId
      ? (departments.data ?? []).filter((d) => placeable({ companyId, plantId, departmentId: d.id })).map((d) => ({ value: String(d.id), label: d.name }))
      : [],
    gradeId: (grades.data ?? []).map((g) => ({ value: String(g.id), label: g.name })),
    extraRequiredDocuments: (docRules.data?.requestable ?? []).map((d) => ({ value: d.type, label: d.label })),
  }
  // the offer's own department still shows when it was retired at the plant since (it may stay; a new one must be open)
  const own = candidate?.department
  if (own && candidate.plant.id === plantId && !masterOptions.departmentId!.some((o) => o.value === String(own.id))) {
    masterOptions.departmentId!.push({ value: String(own.id), label: own.name })
  }
  const accepted = candidate?.status === 'ACCEPTED' && !review?.master

  // The breakup worked out from the CTC by a salary structure (2026-11-24): a new offer fills in at once; an offer with a
  // saved breakup keeps it until HR recalculates or picks a structure
  const structure = useStructureBreakup({
    annualCtc: Number(values.annualCtc) || 0,
    joiningType: values.joiningType as Candidate['joiningType'] | '',
    employmentType: values.employmentType as Candidate['employmentType'] | '',
    workforceCategory: values.workforceCategory as Candidate['workforceCategory'] | '',
    start: initialBreakup,
    startFollowing: !candidate?.salaryLines.length,
    disabled: accepted || approvalLocked,
  })
  const breakup = structure.breakup

  // the employment types that fit the chosen joining type
  const joiningType = values.joiningType as Candidate['joiningType'] | ''
  const employmentOptions = joiningType ? EMPLOYMENT_TYPES_FOR[joiningType].map((t) => ({ value: t, label: EMPLOYMENT_TYPE[t] })) : undefined
  const positionOpen = !!review?.approved && values.approvedPositionId === initial.approvedPositionId
  const waitsForVacancy = !candidate && !values.approvedPositionId
  // the dates: the offer is answered by the joining date at the latest (the backend refuses later), and is not yet
  // past when the letter is sent
  const today = toDateInput(todayDay())
  const datesOpen = !accepted
  const dateError = datesOpen && values.offerValidUntil && values.proposedJoiningDate && values.offerValidUntil > values.proposedJoiningDate
    ? 'Must be on or before the joining date' : undefined
  const prepare = (field: FieldDef): FieldDef => ({
    ...field,
    ...(waitsForVacancy && FROM_VACANCY.includes(field.name) && { placeholder: 'From the vacancy' }),
    ...(field.name === 'approvedPositionId' && approvedPositions.isSuccess && !masterOptions.approvedPositionId!.length && { empty: 'No open approved vacancy yet' }),
    ...(field.name === 'annualCtc' && selectedPosition && { hint: `Vacancy range ${formatMoney(selectedPosition.annualCtcMin, selectedPosition.currency)} – ${formatMoney(selectedPosition.annualCtcMax, selectedPosition.currency)}` }),
    ...(field.name === 'proposedJoiningDate' && datesOpen && values.proposedJoiningDate && values.proposedJoiningDate < today && { hint: 'This date is in the past' }),
    ...(field.name === 'offerValidUntil' && datesOpen && { min: today, max: values.proposedJoiningDate || undefined, error: dateError }),
    ...(accepted&&!candidate?.approvedPositionId&&['approvedPositionId','hiringReason'].includes(field.name)&&{required:false}),
    ...(COMPULSORY_AT_ONBOARDING.includes(field.name)&&!!candidate?.loiNumber&&!initial[field.name]&&{required:false}),
    ...(field.name === 'recruiterName' && { placeholder: candidate?.createdBy?.name ?? me?.name }),
    ...(field.name === 'positionId' && { create: createPosition }),
    // the CEO approved it: the position may be corrected away from the vacancy's (2027-01-02)
    ...(field.name === 'positionId' && positionOpen && selectedPosition?.positionId && values.positionId !== String(selectedPosition.positionId) && { hint: 'Not the position on the approved vacancy' }),
    options: masterOptions[field.name] ?? (field.name === 'employmentType' ? employmentOptions : undefined) ?? field.options,
    ...(field.name === 'contractEndDate' && { required: FIXED_PERIOD.includes(values.employmentType as Candidate['employmentType']) }),
    // the offer's own salary is the first stage's (2026-12-12): training for a trainee, else probation
    ...(field.name === 'annualCtc' && { label: values.employmentType === 'TRAINEE' ? 'Annual CTC during training (fixed)' : 'Annual CTC during probation (fixed)' }),
    ...(field.name === 'plantId' && !companyId && !waitsForVacancy && { placeholder: 'Choose the company first' }),
    ...(field.name === 'departmentId' && !plantId && !waitsForVacancy && { placeholder: 'Choose the plant first' }),
    // Accepted offer: the terms are locked (except the joining date and the documents asked for)
    disabled: (waitsForVacancy && FROM_VACANCY.includes(field.name)) || (approvalLocked && !mayEditAfterApproval(field.name)) || (field.name === 'approvedPositionId' && !!candidate?.loiNumber && !review?.master) || (accepted && !PERSON.includes(field.name) && !CHANGEABLE_WHEN_ACCEPTED.includes(field.name)) || (!!selectedPosition && (['companyId','plantId','departmentId','ctcCurrency'].includes(field.name) || (field.name==='workLocationId'&&!!selectedPosition.workLocationId) || (field.name==='positionId'&&!!selectedPosition.positionId&&!positionOpen) || (field.name==='gradeId'&&!!selectedPosition.gradeId))),
  })
  const fields = ALL_FIELDS.map(prepare)
  // The joining date moved and the contract end date did not (the user, 2026-12-22: "give option or remind, don't force"):
  // say how long the contract runs now, and offer the end date that keeps the length it had - never applied by itself
  const contractShift = (() => {
    const day = (v: string | undefined) => (v ? new Date(`${v}T00:00:00Z`) : null)
    const joinedWas = day(initial.proposedJoiningDate), endWas = day(initial.contractEndDate), joinsNow = day(values.proposedJoiningDate)
    const endField = fields.find((f) => f.name === 'contractEndDate')
    if (!candidate || !joinedWas || !endWas || !joinsNow || !endField || !isShown(endField, values)) return null
    if (values.proposedJoiningDate === initial.proposedJoiningDate || values.contractEndDate !== initial.contractEndDate) return null
    const was = periodLength(joinedWas, endWas)
    if (!was) return null
    const keeps = new Date(periodEnd(joinsNow, was.months).getTime() + was.days * 86_400_000)
    return { was, now: periodLength(joinsNow, endWas), keeps, endLocked: !!endField.disabled }
  })()

  // active components, plus any retired one this offer already uses (so it still shows)
  const used = (candidate?.salaryLines ?? []).map((l) => l.salaryComponent)
  const components = [...(salaryComponents.data ?? []), ...used.filter((u) => !(salaryComponents.data ?? []).some((c) => c.id === u.id))]

  const done = (id: number) => {
    void queryClient.invalidateQueries({ queryKey: orpc.candidates.key() })
    onCreated?.(id)
    onDone()
  }
  // the hiring review's documents chosen in a new candidate's form (2026-12-18): uploaded once the candidate is created; a file
  // that does not go up is listed and attached later on the Offer tab - the candidate is never created twice
  const [staged, setStaged] = useState<ReviewDocumentChoice[]>([])
  // the candidate's photo, uploaded with them (2026-12-19)
  const [photo, setPhoto] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [created, setCreated] = useState<{ id: number; failed: string[] } | null>(null)
  const afterCreate = async (id: number) => {
    const uploads: ReviewDocumentChoice[] = [...(photo ? [{ type: 'PHOTO' as const, label: '', files: [photo] }] : []), ...staged]
    if (!uploads.length) return done(id)
    setUploading(true)
    const failed = await uploadReviewDocuments(id, uploads)
    setUploading(false)
    if (!failed.length) return done(id)
    void queryClient.invalidateQueries({ queryKey: orpc.candidates.key() })
    setCreated({ id, failed })
  }
  const create = useMutation(orpc.candidates.create.mutationOptions({ onSuccess: (c) => void afterCreate(c.id) }))
  const update = useMutation(orpc.candidates.update.mutationOptions({ onSuccess: (c) => done(c.id) }))
  const pending = create.isPending || update.isPending || draft.busy || uploading
  const breakupChanged = !sameBreakup(initialBreakup, breakup)
  const trainee = values.employmentType === 'TRAINEE'
  const stages: StagePayValues = samePay
    ? { ...typedStages, CONFIRMED: trainee ? typedStages.PROBATION : { annualCtc: values.annualCtc ?? '', performancePayAnnual: values.performancePayAnnual ?? '', breakup } }
    : typedStages
  const stagesKey = (s: StagePayValues) => JSON.stringify(stagePaysInput(s, stagesAfterFirst(trainee)))
  const stagesChanged = stagesKey(stages) !== stagesKey(initialStages)
  const dirty = fields.some((f) => (values[f.name] ?? '') !== (initial[f.name] ?? '')) || breakupChanged || stagesChanged || staged.length > 0 || !!photo

  useProtectIntakeDraft(!candidate && dirty && !pending, !candidate && draft.busy)

  // Editing: what changed in each section (Pay counts the breakup too), and the sections an accepted offer locks
  const changedFields = fields.filter((f) => (values[f.name] ?? '') !== (initial[f.name] ?? '')).map((f) => f.name)
  const changedCount: Record<string, number> = Object.fromEntries(
    SECTIONS.map((s) => [s.id, s.fields.filter((f) => changedFields.includes(f.name)).length + (s.id === 'pay' && breakupChanged ? 1 : 0) + (s.id === 'stages' && stagesChanged ? 1 : 0)]),
  )
  const totalChanges = Object.values(changedCount).reduce((a, b) => a + b, 0)
  const locked = (id: string) => (id === 'stages' ? accepted || approvalLocked : SECTIONS.find((s) => s.id === id)!.fields.every((f) => prepare(f).disabled))
  // a sent letter goes back to Draft when an offer term changes (the backend decides; this only warns)
  const termsChanged = candidate?.status === 'OFFERED' && (breakupChanged || stagesChanged || changedFields.some((name) => !PERSON.includes(name)))

  // an accepted Letter of Intent is accepted again once a term it was approved with changes (the backend decides; this warns)
  const loiAgain = candidate?.status === 'LOI_ACCEPTED' && !candidate.offerNumber &&
    (breakupChanged || stagesChanged || changedFields.some((name) => !PERSON.includes(name) && name !== 'extraRequiredDocuments' && name !== 'joiningFormOnAcceptance'))

  // The id selects hold strings; the API wants numbers
  const withIds = (payload: Record<string, unknown>) => {
    for (const key of ID_FIELDS) if (typeof payload[key] === 'string') payload[key] = Number(payload[key])
    return payload
  }

  // the first required field still empty (or a date that cannot be saved): its section is brought into view and the field
  // focused, instead of sending what the server would refuse
  const confirmedMissing = !(accepted || approvalLocked) && !(Number(stages.CONFIRMED.annualCtc) > 0)
  const firstGap = () => {
    if (dateError) return 'offerValidUntil'
    const field = fields.find((f) => f.required && !f.disabled && isShown(f, values) && !(values[f.name] ?? '').trim())?.name
    if (field) return field
    if (confirmedMissing) return 'confirmedCtc'
  }
  const showGap = (name: string) => {
    if (name === 'confirmedCtc') {
      goTo('stages')
      setTimeout(() => (document.getElementById('stage-CONFIRMED-ctc') ?? document.getElementById('stage-PROBATION-ctc'))?.focus({ preventScroll: true }), 400)
      return
    }
    const section = SECTIONS.find((s) => s.fields.some((f) => f.name === name))
    if (section) goTo(section.id)
    setTimeout(() => document.getElementById(`field-${name}`)?.focus({ preventScroll: true }), 400)
  }

  function submit() {
    const gap = firstGap()
    if (gap) return showGap(gap)
    if (!candidate) {
      const lines = breakupLines(breakup)
      const stagePays = stagePaysInput(stages, stagesAfterFirst(trainee))
      create.mutate({ draftRevision: draft.revision, ...withIds(fromFormValues(fields, values)), ...(lines.length && { salaryLines: lines, salaryStructureId: structure.usedId }), ...(stagePays.length && { stagePays }) } as CreateInput)
      return
    }
    const changes = withIds(changedValues(fields, initial, values))
    // an accepted offer changes only the person's details and the joining date - the locked terms are not sent, so a
    // hidden one (e.g. an old contract end date on a permanent offer) is not "cleared" and refused
    if (accepted) {
      for (const name of Object.keys(changes)) if (!PERSON.includes(name) && !CHANGEABLE_WHEN_ACCEPTED.includes(name)) delete changes[name]
    }
    for (const key of Object.keys(changes)) {
      if (fields.find(field => field.name === key)?.disabled) delete changes[key]
    }
    // an unticked box comes back as "cleared" (null): it means "HR sends the link"
    if (changes.joiningFormOnAcceptance === null) changes.joiningFormOnAcceptance = false
    // every box unticked = no extra documents
    if (changes.extraRequiredDocuments === null) changes.extraRequiredDocuments = []
    if (breakupChanged && !accepted && !approvalLocked) changes.salaryLines = breakupLines(breakup)
    // the structure the breakup was worked out by - a record only, never an offer term (2026-12-19)
    if ((breakupChanged || changes.annualCtc !== undefined) && !accepted && !approvalLocked) changes.salaryStructureId = structure.usedId
    if (stagesChanged && !accepted && !approvalLocked) changes.stagePays = stagePaysInput(stages, stagesAfterFirst(trainee))
    if (Object.keys(changes).length === 0) return onDone()
    update.mutate({ id: candidate.id, expectedUpdatedAt, ...changes } as UpdateInput)
  }

  // the HOD the final interviewer may be ticked as (the user, 2026-12-28): the review's, else the vacancy's
  const hodName = review?.hodName ?? selectedPosition?.hod.name
  const set = (name: string, v: string) =>
    setValues((s) => {
      const next = { ...s, [name]: v }
      if(name==='approvedPositionId') {
        const p=approvedPositions.data?.find(p=>String(p.id)===v)
        if(p) Object.assign(next,{companyId:String(p.companyId),plantId:String(p.plantId),departmentId:String(p.departmentId),workLocationId:p.workLocationId?String(p.workLocationId):'',positionId:p.positionId?String(p.positionId):'',gradeId:p.gradeId?String(p.gradeId):'',ctcCurrency:p.currency})
        // "same as the HOD" follows the vacancy
        if(p&&hodName&&s.finalInterviewer===hodName) next.finalInterviewer=p.hod.name
      }
      if(name==='hiringReason'&&v==='NEW_POSITION') next.replacementEmployeeCode=''
      // another company has other plants, another plant other departments: pick them again
      if (name === 'companyId' && v !== s.companyId) next.plantId = ''
      if ((name === 'companyId' || name === 'plantId') && v !== s[name]) next.departmentId = ''
      // a joining type that does not allow the chosen employment type clears it, so HR picks again
      if (name === 'joiningType' && v && next.employmentType && !EMPLOYMENT_TYPES_FOR[v as Candidate['joiningType']].includes(next.employmentType as Candidate['employmentType'])) {
        next.employmentType = ''
      }
      return next
    })

  // required fields still empty, per section - the step bar, the section badges and the footer show them
  const missing: Record<string, number> = Object.fromEntries(
    SECTIONS.map((s) => [s.id, s.fields.map(prepare).filter((f) => f.required && isShown(f, values) && !(values[f.name] ?? '').trim()).length + (s.id === 'stages' && confirmedMissing ? 1 : 0)]),
  )
  const hasRequired = (id: string) => id === 'stages' || SECTIONS.find((s) => s.id === id)!.fields.some((f) => f.required)
  const totalMissing = Object.values(missing).reduce((a, b) => a + b, 0)
  // a step is done (green tick) when its required fields are filled; a step with nothing required (Documents, After
  // acceptance) once every step before it is done
  const stepDone = SECTIONS.map((s, i) => (hasRequired(s.id) ? missing[s.id] === 0 && !(s.id === 'dates' && dateError) : SECTIONS.slice(0, i).every((p) => !hasRequired(p.id) || missing[p.id] === 0)))

  // The step bar follows the scrolling: the section crossing a line 20% down the panel, or the last one at the very end
  // (a short last section never reaches the line). A clicked step stays marked while the panel scrolls to it - near the
  // end the panel cannot bring it to the top.
  const [active, setActive] = useState(SECTIONS[0]!.id)
  const clicked = useRef<{ id: string; timer?: ReturnType<typeof setTimeout> } | null>(null)
  const follow = useCallback((nav: HTMLElement | null) => {
    const scroller = nav?.parentElement
    if (!nav || !scroller) return
    const update = () => {
      if (clicked.current) {
        // still scrolling to the clicked step: wait until the scrolling stops
        clearTimeout(clicked.current.timer)
        clicked.current.timer = setTimeout(() => (clicked.current = null), 150)
        return
      }
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) return setActive(SECTIONS.at(-1)!.id)
      const line = scroller.getBoundingClientRect().top + nav.offsetHeight + scroller.clientHeight * 0.2
      let current = SECTIONS[0]!.id
      for (const s of SECTIONS) if ((document.getElementById(`offer-${s.id}`)?.getBoundingClientRect().top ?? Infinity) <= line) current = s.id
      setActive(current)
    }
    scroller.addEventListener('scroll', update, { passive: true })
    return () => scroller.removeEventListener('scroll', update)
  }, [])
  // scrolls the form's own panel only (scrollIntoView would also move the drawer when the panel is already at its end)
  const goTo = (id: string) => {
    clicked.current = { id }
    setActive(id)
    const section = document.getElementById(`offer-${id}`)
    const nav = section?.parentElement?.querySelector<HTMLElement>('nav[aria-label="Offer sections"]')
    const scroller = nav?.parentElement
    if (!section || !nav || !scroller) return
    const top = section.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - nav.offsetHeight - 12
    scroller.scrollTo({ top: Math.max(top, 0), behavior: 'smooth' })
  }

  const currency = values.ctcCurrency || 'INR'
  const ctc = Number(values.annualCtc) || 0
  const performancePay = Number(values.performancePayAnnual) || 0
  const money = (n: number) => formatMoney(n, currency)
  const readDraft = () => ({
    values: { ...values, salaryStructureChoice: structure.choice,
      confirmedSameAsProbation: samePay ? 'yes' : '',
      probationCtc: stages.PROBATION.annualCtc, confirmedCtc: stages.CONFIRMED.annualCtc,
      probationPerformance: stages.PROBATION.performancePayAnnual, confirmedPerformance: stages.CONFIRMED.performancePayAnnual },
    section: active, pay: {
      ...(!structure.following && { FIRST: breakup }),
      ...(stages.PROBATION.annualCtc && { PROBATION: stages.PROBATION.breakup }),
      ...(stages.CONFIRMED.annualCtc && { CONFIRMED: stages.CONFIRMED.breakup }),
    },
  })

  return (
    <FormDrawer
      onClose={onDone}
      dirty={dirty}
      busy={pending}
      width={800}
      bodyClassName="border-t bg-surface-2/50"
      title={
        candidate ? (
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            Edit candidate details
            <span className="text-muted-foreground">· {fullName(candidate)}</span>
            <Pill tone={STATUS_TONE[candidate.status]} className="tracking-normal">
              {review?.stageName ? `With ${review.stageName}` : statusLabel(candidate)}
            </Pill>
          </span>
        ) : (
          'New candidate'
        )
      }
      description={
        <>
          {!candidate && 'Create a draft, then submit it for hiring approval before sending the Letter of Intent.'}
          {candidate?.status === 'DRAFT' && !review?.stageName && !approvalLocked && 'Complete the candidate details before sending for approval.'}
          {candidate?.status === 'OFFERED' &&
            (candidate.loiAcceptedAt
              ? 'The full offer was sent. Changing any offer term takes it back - send it again as a revised letter.'
              : 'A letter was sent. Changing any offer term moves it back to Draft - send it again as a revised letter.')}
          {candidate?.status === 'LOI_ACCEPTED' && 'The Letter of Intent was accepted: the terms can still change before the full offer is sent.'}
          {accepted && !approvalLocked && 'Update personal details and joining information.'}
        </>
      }
      footer={
        <>
          <p
            role="status"
            className={cn('mr-auto flex items-center gap-1.5 text-xs font-medium', totalMissing || (candidate && !totalChanges) ? 'text-muted-foreground' : 'text-positive-ink')}
          >
            {totalMissing ? (
              <button type="button" className="flex min-h-9 items-center gap-1.5 rounded-full pr-2 hover:text-foreground" onClick={() => { const gap = firstGap(); if (gap) showGap(gap) }}>
                <span className="grid size-5 place-items-center rounded-full bg-gold-soft text-xs text-foreground tabular-nums">{totalMissing}</span>
                <span className="underline-offset-4 hover:underline">required {totalMissing === 1 ? 'field' : 'fields'} left</span>
              </button>
            ) : candidate ? (
              totalChanges ? (
                <>
                  <span className="grid size-5 place-items-center rounded-full bg-gold text-xs text-gold-foreground tabular-nums">{totalChanges}</span>
                  <span className="text-foreground">unsaved {totalChanges === 1 ? 'change' : 'changes'}</span>
                </>
              ) : (
                'No changes yet'
              )
            ) : (
              <>
                <Check className="size-4" /> Ready to save
              </>
            )}
          </p>
          {!candidate && <IntakeDraftActions part="save" draft={draft} disabled={pending} read={readDraft} />}
          <DrawerCancel disabled={pending} />
          {created ? (
            <Button variant="gold" onClick={() => done(created.id)}>Open candidate</Button>
          ) : (
            <Button variant="gold" disabled={pending || (!!candidate && !dirty)} onClick={submit}>
              {uploading ? 'Uploading documents…' : pending ? 'Saving…' : candidate ? 'Save changes' : 'Create candidate'}
            </Button>
          )}
        </>
      }
    >
      {candidate && (approvalLocked || review?.stageName || review?.master) && (
        <p className="my-2 rounded-lg border border-border bg-card px-3 py-2.5 text-sm text-muted-foreground">
          {approvalLocked && accepted ? 'The offer is accepted. The joining date, personal details and the documents asked for can still be updated.'
            : approvalLocked ? 'Approved terms are locked. The designation and position, the dates, probation and notice, and the documents asked for can still be updated.'
            : review?.stageName ? `Review is with ${review.stageName}. A vacancy change that changes the route requires a new approval.`
            : 'Master Control editing. Changes to issued terms may require sending a revised letter.'}
        </p>
      )}
      {!candidate && <IntakeDraftActions part="resume" draft={draft} disabled={pending} dirty={dirty} read={readDraft}
        restore={({ values: saved, pay, section }) => {
          setValues({ ...saved })
          const choice = saved.salaryStructureChoice ?? 'auto'
          structure.choose(/^(auto|none|[1-9]\d*)$/.test(choice) ? choice as StructureChoice : 'auto')
          if (pay?.FIRST) structure.restore(pay.FIRST)
          setSamePay(saved.confirmedSameAsProbation === 'yes')
          setStages({
            PROBATION: { annualCtc: saved.probationCtc ?? '', performancePayAnnual: saved.probationPerformance ?? '', breakup: pay?.PROBATION ?? {} },
            CONFIRMED: { annualCtc: saved.confirmedCtc ?? '', performancePayAnnual: saved.confirmedPerformance ?? '', breakup: pay?.CONFIRMED ?? {} },
          })
          requestAnimationFrame(() => goTo(SECTIONS.some(s => s.id === section) ? section : 'approved'))
        }} />}
      {/* the steps: jump to a section; a tick once its required fields are filled */}
      <nav ref={follow} aria-label="Offer sections" className="sticky top-0 z-10 -mx-6 bg-card">
        <div className="border-b border-border bg-surface-2/65 px-5 py-2 sm:hidden">
          <label className="flex items-center gap-3 text-xs font-medium">
            Section
            <select aria-label="Section" value={active} onChange={event => goTo(event.target.value)} className="min-h-10 flex-1 rounded-lg border border-border bg-card px-3 text-sm">
              {SECTIONS.map(section => <option key={section.id} value={section.id}>{section.title}{locked(section.id) ? ' · Locked' : ''}</option>)}
            </select>
          </label>
        </div>
        <div className="hidden gap-1 overflow-x-auto border-b border-border/60 bg-surface-2/65 px-6 py-2 [scrollbar-width:none] sm:flex">
          {SECTIONS.map((s, index) => {
            const current = active === s.id
            const complete = stepDone[index]!
            // editing: a pencil on a changed section, a lock on one the accepted offer locks
            const edited = !!candidate && !!changedCount[s.id]
            const isLocked = locked(s.id)
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => goTo(s.id)}
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-xs font-medium transition-colors',
                  current ? 'bg-hero text-hero-foreground' : 'text-muted-foreground hover:bg-card hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'grid size-5 place-items-center rounded-full text-xs tabular-nums',
                    isLocked
                      ? 'bg-surface-2 text-muted-foreground ring-1 ring-border'
                      : edited || (current && !complete)
                        ? 'bg-gold text-gold-foreground'
                        : complete
                          ? 'bg-positive text-white'
                          : 'bg-card ring-1 ring-border',
                  )}
                >
                  {isLocked ? <Lock className="size-3" /> : edited ? <PenLine className="size-3" /> : complete ? <Check className="size-3" /> : index + 1}
                </span>
                {s.short}
              </button>
            )
          })}
        </div>
      </nav>
      {termsChanged && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-gold-soft px-3 py-2 text-xs font-medium">
          <TriangleAlert className="mt-px size-4 shrink-0" />
          An offer term changed: saving moves this offer back to Draft - send it again as a revised letter.
        </p>
      )}
      {loiAgain && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-gold-soft px-3 py-2 text-xs font-medium">
          <TriangleAlert className="mt-px size-4 shrink-0" />
          The candidate accepted the Letter of Intent with the old terms: after saving, send it again for them to accept.
        </p>
      )}
      {SECTIONS.map((section) => (
        // every section and every field always in view (the user, 2026-12-11): nothing folded away where it can be missed
        <section
          key={section.id}
          id={`offer-${section.id}`}
          className="scroll-mt-24 overflow-hidden rounded-lg border border-border/75 bg-card sm:scroll-mt-20"
        >
          <div className="flex items-center gap-3 border-b border-border/60 px-4 py-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
              <section.icon className="size-4" />
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-0.5">
              <h3 className="text-sm font-semibold tracking-tight">{section.title}</h3>
              {section.hint && <InfoTip label={`About ${section.title}`}>{section.hint}</InfoTip>}
            </div>
            {locked(section.id) ? (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                <Lock className="size-3.5" /> Locked
              </span>
            ) : missing[section.id] ? (
              <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 text-xs font-medium tabular-nums">{missing[section.id]} required left</span>
            ) : candidate ? (
              !!changedCount[section.id] && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-xs font-medium text-gold-foreground tabular-nums">
                  <PenLine className="size-3.5" /> {changedCount[section.id]} changed
                </span>
              )
            ) : (
              hasRequired(section.id) && !(section.id === 'dates' && dateError) && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-positive/10 px-2 py-0.5 text-xs font-medium text-positive-ink">
                  <Check className="size-3.5" /> Complete
                </span>
              )
            )}
          </div>
          <div className="space-y-3 p-4">
            {section.id === 'candidate' && !candidate && <NewCandidatePhoto file={photo} onChange={setPhoto} disabled={pending} />}
            {section.id === 'documents' && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Always needed</p>
                {joiningType ? (
                  <div className="flex flex-wrap gap-1.5">
                    {(docRules.data?.compulsory[joiningType] ?? []).map((type) => (
                      <span key={type} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs">
                        <Check className="size-3.5 text-positive-ink" />
                        {DOCUMENT_TYPE[type]}
                        {type === 'ESIC_FORM_1' && ' (when ESIC applies)'}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Choose the joining type to see the documents it always needs.</p>
                )}
              </div>
            )}
            {section.id === 'documents' && !candidate && (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  For the hiring review
                  <InfoTip label="About the hiring review documents">The last 3 months' payslips, an education document with its qualification, or any other document under "Other document" saying what it is - the hiring review is not sent without at least one of them. They are uploaded when the candidate is created (a saved draft keeps the form, not the files), and can be added later on the candidate's Offer tab.</InfoTip>
                </p>
                {staged.length > 0 && (
                  <ul className="space-y-1.5">
                    {staged.map((choice, i) => choice.files.map((file) => (
                      <li key={`${i}-${file.name}`} className="flex items-center gap-2 rounded-xl bg-surface-2/60 px-3 py-1.5 text-sm">
                        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{DOCUMENT_TYPE[choice.type]}{choice.label && <> · {choice.label}</>} <span className="text-xs text-muted-foreground">· {file.name}</span></span>
                        <Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Remove ${file.name}`} disabled={pending}
                          onClick={() => setStaged((all) => all.map((c, n) => (n === i ? { ...c, files: c.files.filter((f) => f !== file) } : c)).filter((c) => c.files.length))}>
                          <X aria-hidden />
                        </Button>
                      </li>
                    )))}
                  </ul>
                )}
                <ReviewDocumentPicker action="add" busy={pending} onChoose={(choice) => { setStaged((all) => [...all, choice]); return true }} />
              </div>
            )}
            {section.id==='approved'&&<div className="space-y-2 text-xs">{!candidate && approvedPositions.isSuccess && !masterOptions.approvedPositionId!.length && <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm">No open approved vacancy yet. Add one first, then choose it here.</p>}<Link className="inline-flex min-h-9 items-center underline underline-offset-4" to="/manage/approved-vacancies" target="_blank" rel="noopener noreferrer">Manage approved vacancies (new tab)</Link>{selectedPosition&&<p className="rounded-xl bg-surface-2 px-3 py-2">{selectedPosition.manager.name} · reporting manager<br/>{formatMoney(selectedPosition.annualCtcMin,selectedPosition.currency)} – {formatMoney(selectedPosition.annualCtcMax,selectedPosition.currency)} annual fixed CTC<br/>{selectedPosition.costCenter ? `Cost centre: ${costCentreLabel(selectedPosition.costCenter)}` : 'Working allocation follows legal placement'}</p>}{values.hiringReason==='REPLACEMENT'&&values.replacementEmployeeCode&&<div>{replacement.isFetching?<Skeleton className="h-4 w-48"/>:replacement.data?<p>{replacement.data.employeeCode} · {replacement.data.name} · {replacement.data.company.name}{replacement.data.salary&&<> · {formatMoney(replacement.data.salary.annualCtc,replacement.data.salary.currency)} annual fixed CTC</>}</p>:null}<FormError error={replacement.error}/></div>}<FormError error={approvedPositions.error}/></div>}
            <FieldsGrid fields={section.fields.map(prepare)} values={values} onChange={set} />
            {section.id === 'background' && hodName && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-surface-2/60 p-3 text-sm">
                <Checkbox className="mt-0.5" checked={values.finalInterviewer === hodName} onCheckedChange={(checked) => set('finalInterviewer', checked === true ? hodName : '')} />
                <span>Final interviewer is the HOD <span className="text-muted-foreground">· {hodName}</span></span>
              </label>
            )}
            {section.id === 'dates' && contractShift && (
              <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl bg-gold-soft/55 px-3 py-2 text-sm">
                <TriangleAlert className="size-4 shrink-0 text-warning-ink" aria-hidden />
                <span className="min-w-0 flex-1">
                  {contractShift.now ? `With the new joining date the contract runs ${periodText(contractShift.now)}` : 'The contract now ends before the joining date'} - it was {periodText(contractShift.was)}.
                  {contractShift.endLocked && ' The contract end date is locked here - only Master Control can change it now.'}
                </span>
                {!contractShift.endLocked && (
                  <Button type="button" size="sm" variant="secondary" onClick={() => set('contractEndDate', toDateInput(contractShift.keeps))}>
                    Keep {periodText(contractShift.was)}: end on {formatDate(contractShift.keeps)}
                  </Button>
                )}
              </div>
            )}
            {section.id === 'candidate' && !candidate && !!duplicates.data?.length && (
              <p role="status" className="flex items-start gap-2 rounded-xl bg-gold-soft px-3 py-2 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <span className="font-medium">Possibly already an employee: </span>
                  {duplicates.data.map((d) => `${d.name} (${d.employeeCode}${d.status === 'EXITED' ? ', left' : ''}) - same ${d.matchedOn.join(' and ')}`).join(' · ')}
                </span>
              </p>
            )}
            {section.id === 'pay' && ctc > 0 && (
              // what the letter will say: the fixed CTC, performance pay on top, and the Total CTC
              <dl className="grid grid-cols-3 overflow-hidden rounded-xl bg-hero text-hero-foreground">
                {[
                  { label: 'Fixed CTC', value: money(ctc), note: `${money(monthlyOf(ctc))} a month` },
                  { label: 'Performance pay', value: performancePay ? money(performancePay) : '—', note: 'a year, on top' },
                  { label: 'Total CTC', value: money(sumMoney([ctc, performancePay])), note: 'printed on the letter' },
                ].map((item, index) => (
                  <div key={item.label} className={cn('min-w-0 px-3 py-2.5 sm:px-4', index > 0 && 'border-l border-hero-foreground/10')}>
                    <dt className="text-xs text-hero-muted">{item.label}</dt>
                    <dd className={cn('truncate text-sm font-semibold tabular-nums sm:text-base', index === 2 && 'text-gold')}>{item.value}</dd>
                    {index === 0 && <InrEquivalent amount={ctc} currency={currency} tip dark />}
                    {index === 1 && performancePay ? <InrEquivalent amount={performancePay} currency={currency} dark /> : null}
                    {index === 2 && <InrEquivalent amount={sumMoney([ctc, performancePay])} currency={currency} dark />}
                    <dd className="truncate text-xs text-hero-muted">{item.note}</dd>
                  </div>
                ))}
              </dl>
            )}
            {section.id === 'pay' && (
              <div className="space-y-2 border-t border-dashed pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    Salary breakup <span className="text-xs font-normal text-muted-foreground">· Annexure-I of the letter, monthly amounts</span>
                  </p>
                  {!accepted && <SalaryStructurePicker s={structure} />}
                </div>
                {!accepted && <SalaryStructureStatus s={structure} needs="Type the annual CTC and choose the joining type, employment type and workforce" />}
                {/* a new offer's empty grid waits for what fills it: a structure to work it out, or "typed by hand" */}
                {(!!candidate || structure.choice === 'none' || structure.canCalculate || breakupLines(breakup).length > 0) && <SalaryBreakupFields
                  components={components}
                  values={breakup}
                  onChange={structure.change}
                  hideEmpty={!!structure.result?.structure}
                  annualCtc={Number(values.annualCtc) || 0}
                  currency={values.ctcCurrency || 'INR'}
                  onUseTotal={(annual) => set('annualCtc', String(annual))}
                  disabled={accepted || approvalLocked}
                />}
              </div>
            )}
            {section.id === 'stages' && (
              <StagePayFields
                stages={stagesAfterFirst(trainee)}
                values={stages}
                onChange={setStages}
                components={components}
                currency={currency}
                firstAnnual={ctc}
                // the structure of the later stages: a trainee's are Permanent (the move out of training makes them so)
                kind={{
                  joiningType: values.joiningType as Candidate['joiningType'] | '',
                  employmentType: trainee ? 'PERMANENT' : (values.employmentType as Candidate['employmentType'] | ''),
                  workforceCategory: values.workforceCategory as Candidate['workforceCategory'] | '',
                }}
                disabled={accepted || approvalLocked}
                requiredStages={accepted || approvalLocked ? [] : ['CONFIRMED']}
                warnUnset={ctc > 0 && trainee}
                sameAsProbation={{
                  checked: samePay,
                  // unticked: the pay it had stays, to change from there
                  onChange: (checked) => {
                    if (!checked) setStages((v) => ({ ...v, CONFIRMED: stages.CONFIRMED }))
                    setSamePay(checked)
                  },
                }}
              />
            )}
          </div>
        </section>
      ))}
      <FormError error={create.error ?? update.error ?? addPosition.error} />
      {created && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-gold-soft/55 px-3 py-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>The candidate is created, but {created.failed.length === 1 ? 'one file' : `${created.failed.length} files`} did not upload - attach {created.failed.length === 1 ? 'it' : 'them'} on the candidate's Offer tab: {created.failed.join(' · ')}</span>
        </p>
      )}
    </FormDrawer>
  )
}
