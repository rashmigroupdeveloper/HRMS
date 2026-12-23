import { reportFile, reportSheet } from '#core/excel/report'
import { writeReport } from '#core/excel/report'
import { hasAccess } from '#core/auth/access'
import { type DataScope, hasLevelAt, levelOver, type Placement, scopeAllows, scopeOf } from '#core/auth/scope'
import { decrypt, encrypt, fingerprint, last4 } from '#core/crypto/encryption'
import { prisma, SYSTEM_ACTOR, type AccessArea, type AccessLevel, type ActorId, type EmployeeStatus, type DbClient, type EmploymentType, type IdentityDocumentType, type MedicalResult, type Prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { companiesService, costCentersService, departmentsService, designationsService, gradesService, plantsService, positionsService, salaryComponentsService, workLocationsService } from '#modules/organization'
import { formatDate, today } from '#shared/utils/dates'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as hodsService from './hods/hods.service.js'
import { boardFile, boardForViewer } from './organisation/organisation.service.js'
import * as employeesRepository from './employees.repository.js'
import * as jobHistoryRepository from './job-history/job-history.repository.js'
import * as jobHistoryService from './job-history/job-history.service.js'
import { JOB_FIELDS, type JobField, jobDetailsOf } from './job-history/job-history.repository.js'
import {
  type addEmployeeInput,
  type revealNumberInput,
  type bulkUpdateMisInput,
  addressesSchema,
  addressSchema,
  bankAccountSchema,
  certificationSchema,
  createEmployeeInput,
  SALES_CLASSIFICATION_LABEL,
  emergencyContactSchema,
  EMPLOYMENT_TYPE_LABEL,
  WORKFORCE_LABEL,
  JOINING_TYPE_LABEL,
  type exportEmployeesInput,
  type searchEmployeesInput,
  type directoryInput,
  type exportDirectoryInput,
  type orgChartInput,
  type organisationBoardInput,
  type workforceOverviewInput,
  familyMemberSchema,
  identityDocumentSchema,
  type listEmployeesInput,
  medicalInfoSchema,
  nomineesSchema,
  normaliseIdentityNumber,
  previousEmploymentSchema,
  qualificationSchema,
  STATUS_LABEL,
  statutorySchema,
  type updateEmployeeInput,
  type updateOnboardingChecklistInput,
  type recordMedicalReportInput,
  type updateStatutoryNumbersInput,
  type saveStagePayInput,
} from './employees.schema.js'

// Business rules for employees. All database access goes through employees.repository.ts.

// Registered by #modules/attendance on load so employee additions/imports/joining-date edits sync open attendance
// cycles without creating a circular dependency (employees never imports attendance).
export type AttendanceSyncFn = (entries: { id: number; dateOfJoining: Date; dateOfLeaving?: Date | null }[]) => Promise<void>
let attendanceSync: AttendanceSyncFn | null = null
export function registerAttendanceSync(fn: AttendanceSyncFn) {
  attendanceSync = fn
}
export async function syncAttendanceForEmployees(entries: { id: number; dateOfJoining: Date; dateOfLeaving?: Date | null }[]) {
  if (attendanceSync && entries.length) await attendanceSync(entries)
}

// B1, the Labour Codes' wage rule (2026-12-10): registered by #modules/payroll on load - the dated figure and the rule live
// there, and employees never imports payroll. Each breakup -> whether its allowances outside wages are above what the rule
// allows (`share` null: no figure in force that day). Not registered (payroll not loaded): null - nothing is said.
export type WageCheckFn = (breakups: { on: Date; lines: { salaryComponentId: number; monthlyAmount: number }[] }[]) => Promise<{ share: number | null; above: boolean }[]>
let wageCheck: WageCheckFn | null = null
export function registerWageCheck(fn: WageCheckFn) {
  wageCheck = fn
}
export async function checkWagesOf(breakups: Parameters<WageCheckFn>[0]) {
  return wageCheck ? wageCheck(breakups) : null
}

// The employee with this code; throws NOT_FOUND if there is none.
// `employeeCode` must already be upper-case (employeeCodeSchema does that for API input).
export async function getByCode(employeeCode: string, db?: DbClient) {
  const employee = await employeesRepository.findByCode(employeeCode, db)
  if (!employee) {
    throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  }
  return employee
}

// --- Who may see / change which employee (data access, 2026-11-18 - core/auth/scope.ts) ---
// An employee as the checks need them: the code and where they are (company / plant / department)
export type EmployeeRef = { employeeCode: string; companyId: number; plantId: number; departmentId: number | null }
export const placementOf = (employee: EmployeeRef): Placement => ({
  companyId: employee.companyId,
  plantId: employee.plantId,
  departmentId: employee.departmentId,
})
const notFound = (employeeCode: string) => new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
const noAccess = () => new ORPCError('FORBIDDEN', { message: 'You do not have access to this' })

// Everyone may see their own record; anyone else's needs "Employee · Directory & job" (EMPLOYEES) View covering where the
// employee is
export function canSeeEmployee(viewer: CurrentUser, employee: EmployeeRef) {
  return viewer.employeeCode === employee.employeeCode || hasLevelAt(viewer, 'EMPLOYEES', placementOf(employee), 'READ')
}
export type MisRef = EmployeeRef & {
  oumisPost?: { plant: { id: number; company: { id: number } }; department: { id: number } } | null
  costCenter?: { company: { id: number }; plant: { id: number } | null } | null
}
// Read-only Directory / MIS visibility (decided 2026-12-02): legal placement OR OUMIS placement OR (when OUMIS is unset) cost-centre placement.
export function canSeeInDirectory(viewer: CurrentUser, employee: MisRef) {
  if (canSeeEmployee(viewer, employee)) return true
  if (employee.oumisPost) {
    return hasLevelAt(viewer, 'EMPLOYEES', { companyId: employee.oumisPost.plant.company.id, plantId: employee.oumisPost.plant.id, departmentId: employee.oumisPost.department.id }, 'READ')
  }
  if (employee.costCenter) {
    return levelOver(viewer, 'EMPLOYEES', { companyId: employee.costCenter.company.id, plantId: employee.costCenter.plant?.id ?? null, departmentId: null }) !== undefined
  }
  return false
}
export const formatOumis = (
  oumisPost:
    | {
        id: number
        plant: { id: number; plantCode: string; name: string; company: { id: number; code: string; name: string } }
        department: { id: number; code: string; name: string }
      }
    | null
    | undefined,
) =>
  oumisPost
    ? {
        postId: oumisPost.id,
        company: oumisPost.plant.company,
        plant: { id: oumisPost.plant.id, plantCode: oumisPost.plant.plantCode, name: oumisPost.plant.name },
        department: oumisPost.department,
      }
    : null
// Outside one's data access an employee is "not found" (A3, 2026-11-18) - their existence is not given away
export function assertCanView(viewer: CurrentUser, employee: EmployeeRef) {
  if (!canSeeEmployee(viewer, employee)) throw notFound(employee.employeeCode)
}

// The employee with this (upper-case) code and where they are, if the viewer may see them - else NOT_FOUND
export async function getEmployeeFor(viewer: CurrentUser, employeeCode: string, db?: DbClient) {
  const employee = await employeesRepository.findSummaryByCode(employeeCode, db)
  if (!employee || !canSeeEmployee(viewer, employee)) throw notFound(employeeCode)
  return employee
}

// The parts of an employee's record with an area of their own (split 2026-11-16): one's own record always (to view);
// anyone else's needs "Employee · Directory & job" View (EMPLOYEES - the way in) plus the part's area at this level, both
// covering where the employee is.
export type RecordPart = 'EMPLOYEE_PERSONAL_DETAILS' | 'EMPLOYEE_IDS_BANK' | 'EMPLOYEE_DOCUMENTS' | 'MEDICAL' | 'SALARY'
export function seesPart(viewer: CurrentUser, employee: EmployeeRef, part: RecordPart, level: AccessLevel = 'READ') {
  if (viewer.employeeCode === employee.employeeCode && level === 'READ') return true
  const at = placementOf(employee)
  return hasLevelAt(viewer, 'EMPLOYEES', at, 'READ') && hasLevelAt(viewer, part, at, level)
}
export function assertPart(viewer: CurrentUser, employee: EmployeeRef, part: RecordPart, level: AccessLevel = 'READ') {
  if (seesPart(viewer, employee, part, level)) return
  assertCanView(viewer, employee)
  throw noAccess()
}

// Changing an employee: this area (default "Employee · Directory & job") at Edit covering where they are - and, for a
// move, `to` where they go (data access on both, 2026-11-18)
export function assertCanChange(viewer: CurrentUser, employee: EmployeeRef, area: AccessArea = 'EMPLOYEES', to?: Placement) {
  assertCanView(viewer, employee)
  if (!hasLevelAt(viewer, area, placementOf(employee), 'WRITE')) throw noAccess()
  if (to && !hasLevelAt(viewer, area, to, 'WRITE')) {
    throw new ORPCError('FORBIDDEN', { message: 'You can only move an employee to a plant / department inside your data access' })
  }
}

// Changing an employee's job details directly ("Edit details", the Excel import) - instead of a job change through
// approval - needs "Approve job & salary changes" at Edit covering each place (D7, the user 2026-11-20)
export function mayChangeJobDirectly(viewer: CurrentUser, at: Placement[]) {
  return at.every((placement) => hasLevelAt(viewer, 'JOB_CHANGE_APPROVAL', placement, 'WRITE'))
}
export function assertMayChangeJobDirectly(viewer: CurrentUser, at: Placement[]) {
  if (!mayChangeJobDirectly(viewer, at)) {
    throw new ORPCError('FORBIDDEN', {
      message: 'Changing job details directly needs "Approve job & salary changes" - ask for a job change instead (Raise a change on the Pay & career page), which goes through approval',
    })
  }
}

// A new employee may only be placed inside the viewer's Edit data access
export function assertCanPlace(viewer: CurrentUser, placement: Placement, area: AccessArea = 'EMPLOYEES') {
  if (!hasLevelAt(viewer, area, placement, 'WRITE')) {
    throw new ORPCError('FORBIDDEN', { message: 'You can only place people in a company / plant / department inside your data access' })
  }
}

// What a viewer without "Employee · Personal" gets instead of those parts of the profile
const HIDDEN_PERSONAL = {
  fatherName: null,
  motherName: null,
  gender: null,
  dateOfBirth: null,
  placeOfBirth: null,
  maritalStatus: null,
  spouseName: null,
  marriageDate: null,
  countryOfOrigin: null,
  nationality: null,
  religion: null,
  category: null,
  bloodGroup: null,
  heightCm: null,
  weightKg: null,
  identificationMark: null,
  hobbies: null,
  isPhysicallyDisabled: null,
  disabilityType: null,
  disabilityPercent: null,
  addresses: [],
  emergencyContacts: [],
  qualifications: [],
  certifications: [],
  previousJobs: [],
  familyMembers: [],
  nominees: [],
}
// ... and without "Employee · IDs, bank & statutory"
const HIDDEN_IDS = { identityDocuments: [], bankAccounts: [], statutory: null }

// The profile of the employee with this code, for the logged-in `viewer` (see assertCanView): the employee, their
// addresses, emergency contacts, identity documents and bank accounts (numbers as last 4 digits only), PF / ESIC
// details, and who created / changed the record and completed joining.
export async function getByCodeFor(viewer: CurrentUser, employeeCode: string) {
  const employee = await employeesRepository.findProfileByCode(employeeCode)
  const ref = employee && { employeeCode, companyId: employee.company.id, plantId: employee.plant.id, departmentId: employee.department?.id ?? null }
  if (!employee || !ref || !canSeeInDirectory(viewer, { ...ref, oumisPost: employee.oumisPost, costCenter: employee.costCenter })) throw notFound(employeeCode)
  const { createdById, updatedById, onboarding, candidate, medicalInfo, reportingManager, functionalManager, hodPost, chosenHod, oumisPost, ...rest } = employee
  // who heads the post now, and who is appointed next (earliest first - BACKLOG 3e)
  const now = new Date()
  const [first, second] = hodPost?.hodAppointments ?? []
  const hodNow = first && first.startsAt <= now ? first : undefined
  const hodNext = hodNow ? second : first
  const departmentHod = hodNow ? { employeeCode: hodNow.employee.employeeCode, name: fullName(hodNow.employee), since: hodNow.startsAt, until: hodNow.endsAt } : null
  // the HOD HR chose for them (the user, 2026-12-23) - it counts only while that person heads a post
  const chosen = chosenHod && { employeeCode: chosenHod.employeeCode, name: fullName(chosenHod) }
  const chosenNow = chosenHod && chosenHod.hodAppointments.length > 0 ? chosen : null
  // who may change their HOD (employees.hods.assign): Employees Edit covering their legal placement, never their own
  const maySetHod = viewer.employeeCode !== employeeCode && hasLevelAt(viewer, 'EMPLOYEES', placementOf(ref), 'WRITE')
  const person = await lookupPeople([
    createdById,
    updatedById,
    onboarding?.completedById,
    onboarding?.joiningFormalitiesCompletedById,
    onboarding?.payrollUpdatedById,
    onboarding?.idCardIssuedById,
    onboarding?.medicalDeclaredById,
  ])
  // health data and the salary: the employee themselves, or the area (Employee · Medical / salary)
  const seesMedical = seesPart(viewer, ref, 'MEDICAL')
  const seesSalary = seesPart(viewer, ref, 'SALARY')
  // the parts with an area of their own (2026-11-16) - empty, with a flag, without it
  const seesPersonal = seesPart(viewer, ref, 'EMPLOYEE_PERSONAL_DETAILS')
  const seesIds = seesPart(viewer, ref, 'EMPLOYEE_IDS_BANK')
  const salary = await employeesRepository.findCurrentSalary(employee.id)
  return {
    ...rest,
    ...(seesPersonal ? {} : HIDDEN_PERSONAL),
    ...(seesIds ? {} : HIDDEN_IDS),
    personalDetailsHidden: !seesPersonal,
    idsBankHidden: !seesIds,
    documentsHidden: !seesPart(viewer, ref, 'EMPLOYEE_DOCUMENTS'),
    legalView: canSeeEmployee(viewer, ref),
    oumis: formatOumis(oumisPost),
    reportingManager: reportingManager && { employeeCode: reportingManager.employeeCode, name: fullName(reportingManager) },
    functionalManager: functionalManager && { employeeCode: functionalManager.employeeCode, name: fullName(functionalManager) },
    // the HOD post (a plant-department - BACKLOG 3e) and their HOD now (`holder`): the one HR chose for them while that
    // person heads a post (`chosen`), else whoever heads the post (`departmentHod`) - null: nobody (approvals go to HR);
    // the employee themselves when they head the place they work in - and who is appointed to the post next.
    // `lapsedChoice`: a chosen HOD who heads nothing any more - they are back with the department's HOD.
    // Only the HOD they have now is shown (the user, 2026-12-23): `departmentHod` and `lapsedChoice` go only to someone
    // who may change their HOD (`maySetHod` - the "Change HOD" dialog needs them), never to the employee themselves;
    // and nobody is told who heads the post next while a chosen HOD is theirs
    hod: hodPost && {
      postId: hodPost.id,
      company: hodPost.plant.company.code,
      plant: { plantCode: hodPost.plant.plantCode, name: hodPost.plant.name },
      department: hodPost.department.name,
      holder: chosenNow ? { ...chosenNow, since: null, until: null } : departmentHod,
      chosen: chosenNow !== null,
      departmentHod: maySetHod ? departmentHod : null,
      lapsedChoice: maySetHod && !chosenNow ? chosen : null,
      next: hodNext && !chosenNow ? { employeeCode: hodNext.employee.employeeCode, name: fullName(hodNext.employee), from: hodNext.startsAt } : null,
    },
    medicalInfo: seesMedical ? medicalInfo : null,
    medicalInfoHidden: !seesMedical && medicalInfo !== null,
    salary: seesSalary ? salary : null,
    salaryHidden: !seesSalary && salary !== null,
    createdBy: person(createdById),
    updatedBy: person(updatedById),
    // the joining day (null for employees imported or created directly), with the declaration signed online
    joining: onboarding
      ? {
          completedAt: onboarding.completedAt,
          completedBy: person(onboarding.completedById),
          formDate: onboarding.formDate,
          declarationAcceptedAt: onboarding.declarationAcceptedAt,
          // JF §11 "For HR / Office Use Only"
          joiningFormalitiesCompletedAt: onboarding.joiningFormalitiesCompletedAt,
          joiningFormalitiesCompletedBy: person(onboarding.joiningFormalitiesCompletedById),
          payrollUpdatedAt: onboarding.payrollUpdatedAt,
          payrollUpdatedBy: person(onboarding.payrollUpdatedById),
          idCardIssuedAt: onboarding.idCardIssuedAt,
          idCardIssuedBy: person(onboarding.idCardIssuedById),
          inductionDate: onboarding.inductionDate,
          // the pre-employment medical (from onboarding) - health data: only with Medical (2026-11-23, before anyone who
          // saw the profile saw it)
          // HR's fitness declaration from the joining form's answers (2026-12-14) - health data too
          medicalDeclaration: seesMedical ? onboarding.medicalDeclaration : null,
          medicalDeclarationNote: seesMedical ? onboarding.medicalDeclarationNote : null,
          medicalDeclaredAt: seesMedical ? onboarding.medicalDeclaredAt : null,
          medicalDeclaredBy: seesMedical ? person(onboarding.medicalDeclaredById) : null,
          medicalResult: seesMedical ? onboarding.medicalResult : null,
          medicalExamDate: seesMedical ? onboarding.medicalExamDate : null,
          medicalExaminer: seesMedical ? onboarding.medicalExaminer : null,
          medicalRestrictions: seesMedical ? onboarding.medicalRestrictions : null,
          medicalHidden: !seesMedical && (onboarding.medicalResult !== null || onboarding.medicalDeclaration !== null),
        }
      : null,
    // the offer this employee joined from
    candidateId: candidate?.id ?? null,
  }
}

const DEFAULT_PAGE_SIZE = 25

// The PF / ESIC numbers still to be recorded: the UAN and PF member number where PF applies, the ESIC IP number where
// ESIC applies (all given after joining - see updateStatutoryNumbers)
function pendingNumbers(s: { pfApplicable: boolean; uan: string | null; pfNumber: string | null; esicApplicable: boolean; esicIpNumber: string | null } | null) {
  if (!s) return []
  return [
    ...(s.pfApplicable && !s.uan ? ['UAN'] : []),
    ...(s.pfApplicable && !s.pfNumber ? ['PF member number'] : []),
    ...(s.esicApplicable && !s.esicIpNumber ? ['ESIC IP number'] : []),
  ]
}

// The doctor's pre-employment medical report when it comes after joining (2026-12-14; before joining it is recorded on
// the candidate). Directory View + Medical Edit covering the employee (the procedure; assertPart here); never one's own
// report. Only on a joining record (employees who joined through onboarding); a later report replaces the earlier one.
// An Unfit report after joining is recorded and shown - what follows is HR's decision.
export async function recordMedicalReport(
  { employeeCode, result, examDate, examiner, restrictions }: z.infer<typeof recordMedicalReportInput>,
  viewer: CurrentUser,
) {
  const employee = await getEmployeeFor(viewer, employeeCode)
  if (viewer.employeeCode === employee.employeeCode) {
    throw new ORPCError('FORBIDDEN', { message: 'Your own medical report is recorded by HR' })
  }
  assertPart(viewer, employee, 'MEDICAL', 'WRITE')
  if (!(await employeesRepository.findOnboardingMedical(employee.id))) {
    throw new ORPCError('BAD_REQUEST', { message: 'This employee did not join through onboarding - there is no pre-employment medical to record' })
  }
  if (examDate > today()) throw new ORPCError('BAD_REQUEST', { message: 'examDate cannot be in the future' })
  if (result === 'FIT_WITH_RESTRICTIONS' && !restrictions) throw new ORPCError('BAD_REQUEST', { message: 'Describe the restrictions' })
  return employeesRepository.updateOnboardingMedical(
    employee.id,
    { medicalResult: result, medicalExamDate: examDate, medicalExaminer: examiner, medicalRestrictions: result === 'FIT_WITH_RESTRICTIONS' ? restrictions! : null },
    viewer.employeeId,
  )
}

// HR's "For HR / Office Use Only" checklist after joining (JF §11): payroll updated and ID card / access created are
// recorded with when and by whom (ticking again keeps the first time); the induction date as given.
export async function updateOnboardingChecklist(
  { employeeCode, joiningFormalitiesCompleted, payrollUpdated, idCardIssued, inductionDate }: z.infer<typeof updateOnboardingChecklistInput>,
  viewer: CurrentUser,
) {
  const actorId = viewer.employeeId
  const employee = await getEmployeeFor(viewer, employeeCode)
  assertCanChange(viewer, employee)
  const current = await employeesRepository.findOnboardingChecklist(employee.id)
  const now = new Date()
  const toggle = (on: boolean | undefined, at: Date | null | undefined) =>
    on === undefined ? undefined : on ? (at ? undefined : { at: now, by: actorId }) : { at: null, by: null }
  const formalities = toggle(joiningFormalitiesCompleted, current?.joiningFormalitiesCompletedAt)
  const payroll = toggle(payrollUpdated, current?.payrollUpdatedAt)
  const idCard = toggle(idCardIssued, current?.idCardIssuedAt)
  return employeesRepository.upsertOnboardingChecklist(
    employee.id,
    {
      ...(formalities && { joiningFormalitiesCompletedAt: formalities.at, joiningFormalitiesCompletedById: formalities.by }),
      ...(payroll && { payrollUpdatedAt: payroll.at, payrollUpdatedById: payroll.by }),
      ...(idCard && { idCardIssuedAt: idCard.at, idCardIssuedById: idCard.by }),
      ...(inductionDate !== undefined && { inductionDate }),
    },
    actorId,
  )
}

// Sensitive numbers are never part of the regular profile response. One explicit reveal uses the same
// legal-placement authorization as IDs & bank and selects only the requested record's ciphertext.
export async function revealNumber(viewer: CurrentUser, input: z.infer<typeof revealNumberInput>) {
  const employee = await getEmployeeFor(viewer, input.employeeCode)
  assertPart(viewer, employee, 'EMPLOYEE_IDS_BANK')
  const encrypted = await employeesRepository.findSensitiveNumber(employee, input.kind, input.id)
  if (!encrypted) throw new ORPCError('NOT_FOUND', { message: 'Number not found' })
  const number = decrypt(encrypted)
  // Security event in server logs; never record the number or ciphertext.
  console.info('[security] sensitive number revealed', { actorId: viewer.employeeId, subjectId: employee.id, activeRoleId: viewer.activeRoleId, kind: input.kind, recordId: input.id })
  return { number }
}

// HR records the PF / ESIC numbers given after joining (a first-job joiner has no UAN until the company registers
// them). A UAN or ESIC IP number that already belongs to another employee is refused (the database's unique rule,
// mapped centrally to 409).
export async function updateStatutoryNumbers({ employeeCode, ...numbers }: z.infer<typeof updateStatutoryNumbersInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const employee = await getEmployeeFor(viewer, employeeCode)
  assertPart(viewer, employee, 'EMPLOYEE_IDS_BANK', 'WRITE')
  // say whose number it is (the database's unique rule would only say "already exists")
  const checks = [
    numbers.uan ? { label: 'UAN', owner: await employeesRepository.findStatutoryNumberOwner({ uan: numbers.uan }) } : null,
    numbers.esicIpNumber ? { label: 'ESIC IP number', owner: await employeesRepository.findStatutoryNumberOwner({ esicIpNumber: numbers.esicIpNumber }) } : null,
  ]
  for (const check of checks) {
    if (check?.owner && check.owner.employeeId !== employee.id) {
      throw new ORPCError('CONFLICT', { message: `This ${check.label} already belongs to employee ${check.owner.employee.employeeCode}` })
    }
  }
  return employeesRepository.upsertStatutoryNumbers(employee.id, numbers, actorId)
}

// The employee directory (EMPLOYEES READ is checked by the router).
// The PF / ESIC numbers still to record are IDs / PF information: shown, counted and filtered only with "Employee IDs,
// bank & PF / ESIC" View.
export async function listEmployees(input: z.infer<typeof listEmployeesInput>, viewer: CurrentUser) {
  const scopes = directoryScopes(viewer)
  const page = input?.page ?? 1
  const pageSize = input?.pageSize ?? DEFAULT_PAGE_SIZE
  const now = today()
  const [{ rows, total }, facets, summary] = await Promise.all([
    employeesRepository.list(
      directoryFilter(input, scopes),
      { skip: (page - 1) * pageSize, take: pageSize },
      { field: input?.sort ?? 'code', direction: input?.direction ?? 'asc' },
    ),
    // how many each filter value would show (the filter drawer's counts) - of the employees the viewer may see
    employeesRepository.facets(directoryFilter(input, scopes)),
    // the directory's counts, whatever the filters (the page's stat tiles) - of the employees the viewer may see
    employeesRepository.summary(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), scopes),
  ])
  const seesNumbersOf = (row: { company: { id: number }; plant: { id: number }; department: { id: number } | null }) =>
    scopeAllows(scopes.numbers, { companyId: row.company.id, plantId: row.plant.id, departmentId: row.department?.id ?? null })
  return {
    items: rows.map(({ id: _id, firstName, middleName, lastName, statutory, reportingManager, functionalManager, oumisPost, ...row }) => ({
      ...row,
      name: fullName({ firstName, middleName, lastName }),
      oumis: formatOumis(oumisPost),
      reportingManager: reportingManager && { employeeCode: reportingManager.employeeCode, name: fullName(reportingManager) },
      functionalManager: functionalManager && { employeeCode: functionalManager.employeeCode, name: fullName(functionalManager) },
      pendingNumbers: seesNumbersOf(row) ? pendingNumbers(statutory) : [],
    })),
    total,
    page,
    pageSize,
    summary: { ...summary, numbersPending: seesAnyNumbers(scopes) ? summary.numbersPending : null },
    facets,
  }
}

// Whose employees the directory shows (Employee · Directory & job View) and whose PF / ESIC numbers it may count and
// filter ("Employee · IDs, bank & statutory" View) - data access, 2026-11-18
function directoryScopes(viewer: CurrentUser) {
  return { scope: scopeOf(viewer, 'EMPLOYEES', 'READ'), numbers: scopeOf(viewer, 'EMPLOYEE_IDS_BANK', 'READ') }
}
const seesAnyNumbers = (scopes: ReturnType<typeof directoryScopes>) => scopes.numbers.slices === 'ALL' || scopes.numbers.slices.length > 0

// The directory's filters as the repository takes them (the PF / ESIC filter only with the IDs access)
function directoryFilter(input: z.infer<typeof listEmployeesInput> | z.infer<typeof exportEmployeesInput>, scopes: ReturnType<typeof directoryScopes>) {
  const seesNumbers = seesAnyNumbers(scopes)
  return {
    scope: scopes.scope,
    numbersScope: scopes.numbers,
    search: input?.search,
    companyIds: input?.companyIds,
    plantIds: input?.plantIds,
    workLocationIds: input?.workLocationIds,
    departmentIds: input?.departmentIds,
    costCenterIds: input?.costCenterIds,
    misCompanyIds: input?.misCompanyIds,
    misPlantIds: input?.misPlantIds,
    misDepartmentIds: input?.misDepartmentIds,
    designationIds: input?.designationIds,
    gradeIds: input?.gradeIds,
    employmentTypes: input?.employmentTypes,
    workforceCategories: input?.workforceCategories,
    joiningTypes: input?.joiningTypes,
    salesGroups: input?.salesGroups,
    reportingManagerCode: input?.reportingManagerCode,
    status: input?.status,
    numbersPending: seesNumbers ? input?.numbersPending : undefined,
    joinedFrom: input?.joinedFrom,
  }
}

// Everything the joining day turns into employee rows (the candidates module builds it from the offer and the
// joining-form draft). Every section is validated again with this module's schemas.
export type JoiningInput = {
  employee: z.input<typeof createEmployeeInput>
  addresses: z.input<typeof addressSchema>[]
  emergencyContacts: z.input<typeof emergencyContactSchema>[]
  identityDocuments: z.input<typeof identityDocumentSchema>[]
  bankAccount: z.input<typeof bankAccountSchema> | undefined
  statutory: z.input<typeof statutorySchema> | undefined
  qualifications: z.input<typeof qualificationSchema>[]
  certifications: z.input<typeof certificationSchema>[]
  previousJobs: z.input<typeof previousEmploymentSchema>[]
  familyMembers: z.input<typeof familyMemberSchema>[]
  nominees: z.input<typeof nomineesSchema>
  // the medical information with the consent it was given with (Regular and Consultant & Intern joiners)
  medical: (z.input<typeof medicalInfoSchema> & { consentAt: Date; consentById: ActorId; consentText: string | null }) | undefined
  completedAt: Date
  // the declaration the candidate signed online with the joining form (null: signed on paper only)
  declaration: { acceptedAt: Date; acceptedById: ActorId; formDate: Date } | null
  // HR's fitness declaration (2026-12-14; null: none - Overseas) and the doctor's report recorded before joining (null:
  // none yet - it may come after joining - or Overseas)
  medicalDeclaration: MedicalDeclaration | null
  preEmploymentMedical: PreEmploymentMedical | null
  // the salary agreed in the offer - the employee's first salary, effective from the date of joining
  salary: JoiningSalary
  // the offer's planned pay of the later stages (employment stages, 2026-12-12) - kept to pre-fill each stage's review
  stagePays: (JoiningSalary & { stage: 'PROBATION' | 'CONFIRMED' })[]
  // the HOD named for this hire (the hiring review's, else the approved vacancy's - the user, 2026-12-23): becomes the
  // employee's chosen HOD unless that person heads the employee's own department or heads nothing now (hodsService.choiceFor)
  hiringHodId?: number | null
  // EPS membership by the EPS rule (2026-12-12; payroll's statutory rule, worked out by the candidates module) - left out:
  // the default (an EPS member); never on the joining form, which records only the Form 11 facts
  epsMember?: boolean
}
export type JoiningSalary = {
  annualCtc: number
  performancePayAnnual: number | null
  currency: string
  // the structure the offer's breakup was worked out by (a record only - 2026-12-19; the offer's own salary)
  salaryStructureId?: number | null
  lines: { salaryComponentId: number; monthlyAmount: number }[]
}
export type PreEmploymentMedical = { result: MedicalResult; examDate: Date | null; examiner: string | null; restrictions: string | null }
export type MedicalDeclaration = { declaration: MedicalResult; note: string | null; declaredAt: Date; declaredById: ActorId }

// Creates the employee on the joining day with all joining-form records and the joining record (completedById =
// the actor). Identity and bank numbers are stored encrypted, with their last 4 digits and (identity) fingerprint.
// Throws CONFLICT for a code, work e-mail or identity number that is already used.
// The code is the next of the company's series (2026-11-16) - pass the transaction as `db`, so the series stays locked
// until the employee is saved.
export async function createFromJoining(input: JoiningInput, actorId: ActorId, db?: DbClient) {
  const parsed = createEmployeeInput.parse(input.employee)
  if (parsed.employeeCode && (await employeesRepository.findSummaryByCode(parsed.employeeCode, db))) {
    throw new ORPCError('CONFLICT', { message: `Employee code ${parsed.employeeCode} is already used` })
  }
  // the HOD post: the plant-department they are placed in (BACKLOG 3e) - and the HOD named in hiring as their chosen HOD
  const hodPostId = await hodPostOf(parsed, db)
  const chosenHodId = input.hiringHodId == null ? null : await hodsService.choiceFor(hodPostId, input.hiringHodId, db)
  const employee = { ...parsed, hodPostId, chosenHodId, employeeCode: parsed.employeeCode ?? (await takeEmployeeCode(parsed.companyId, actorId, db)) }
  if (employee.workEmail) {
    const owner = await employeesRepository.findIdByWorkEmail(employee.workEmail, db)
    if (owner) throw new ORPCError('CONFLICT', { message: `The work e-mail ${employee.workEmail} is already used by ${owner.employeeCode}` })
  }
  const identityDocuments = input.identityDocuments.map((doc) => identityDocumentSchema.parse(doc))
  for (const doc of identityDocuments) {
    const owner = await employeesRepository.findByIdentityHash(doc.type, fingerprint(doc.number), db)
    if (owner) {
      throw new ORPCError('CONFLICT', { message: `This ${doc.type} number already belongs to employee ${owner.employeeCode} (${owner.status})` })
    }
  }
  const bank = input.bankAccount && bankAccountSchema.parse(input.bankAccount)

  const created = await employeesRepository.createWithJoiningRecords(
    {
      employee,
      addresses: addressesSchema.parse(input.addresses),
      emergencyContacts: input.emergencyContacts.map((contact) => emergencyContactSchema.parse(contact)),
      identityDocuments: identityDocuments.map(({ number, ...doc }) => ({
        ...doc,
        numberEncrypted: encrypt(number),
        numberLast4: last4(number),
        numberHash: fingerprint(number),
      })),
      bankAccounts: bank
        ? [
            {
              bankName: bank.bankName,
              branch: bank.branch,
              accountHolderName: bank.accountHolderName,
              accountNumberEncrypted: encrypt(bank.accountNumber),
              accountNumberLast4: last4(bank.accountNumber),
              ifsc: bank.ifsc,
              accountType: bank.accountType,
              isSalaryAccount: true,
            },
          ]
        : [],
      statutory: input.statutory ? { ...statutorySchema.parse(input.statutory), ...(input.epsMember !== undefined && { epsMember: input.epsMember }) } : null,
      qualifications: input.qualifications.map((row) => qualificationSchema.parse(row)),
      certifications: input.certifications.map((row) => certificationSchema.parse(row)),
      previousJobs: input.previousJobs.map((row) => previousEmploymentSchema.parse(row)),
      familyMembers: input.familyMembers.map((row) => {
        const { aadhaar, ...member } = familyMemberSchema.parse(row)
        return { ...member, ...(aadhaar && { aadhaarEncrypted: encrypt(aadhaar), aadhaarLast4: last4(aadhaar) }) }
      }),
      nominees: nomineesSchema.parse(input.nominees),
      medicalInfo: input.medical
        ? {
            ...medicalInfoSchema.parse(input.medical),
            consentAt: input.medical.consentAt,
            consentById: input.medical.consentById,
            consentText: input.medical.consentText,
          }
        : null,
      completedAt: input.completedAt,
      declaration: input.declaration,
      medicalDeclaration: input.medicalDeclaration,
      preEmploymentMedical: input.preEmploymentMedical,
      salary: { ...input.salary, effectiveFrom: employee.dateOfJoining },
    },
    actorId,
    db,
  )
  if (input.stagePays.length) await employeesRepository.replaceStagePays(created.id, input.stagePays, actorId, db)
  return created
}

// Validates here as well as in the router, so scripts and other modules get the same rules (throws ZodError).
// Duplicate code / work email -> 409 and unknown company or master ids -> 409 are mapped centrally.
// `actorId`: who creates it (SYSTEM_ACTOR for a script). Without a code, the next of the company's series is taken -
// pass a transaction as `db` then.
export async function createEmployee(input: z.input<typeof createEmployeeInput>, actorId: ActorId, db?: DbClient) {
  const parsed = createEmployeeInput.parse(input)
  await plantsService.assertPlacement(parsed, { plant: true, department: true }, db)
  if (parsed.costCenterId !== undefined) await assertCostCenter(parsed.costCenterId, db)
  if (parsed.oumisPostId !== undefined) await assertOumisMatches(parsed.oumisPostId, parsed.companyId, parsed.costCenterId ?? null, true, db)
  // the HOD post: OUMIS plant-department when set, else legal placement (BACKLOG 3e / 2026-12-02)
  const hodPostId = await hodPostOf(parsed, db)
  const employeeCode = parsed.employeeCode ?? (await takeEmployeeCode(parsed.companyId, actorId, db))
  return employeesRepository.create({ ...parsed, hodPostId, employeeCode }, actorId, db)
}

// The next free code of the company's series: one already used (imported or typed by hand) is skipped, as in the old
// HRMS. Call inside the transaction that saves the employee.
export async function takeEmployeeCode(companyId: number, actorId: ActorId, db?: DbClient) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const code = await companiesService.takeNextEmployeeCode(companyId, actorId, db)
    if (!(await employeesRepository.findSummaryByCode(code, db))) return code
  }
  throw new ORPCError('CONFLICT', { message: 'The next 1000 codes of this company are all used - set a higher next employee number' })
}

// The reporting manager, by employee code, checked: someone who has not left, not the employee themselves, and not
// someone who reports (directly or further up) to the employee - that would be a loop. `employeeId`: the employee
// being changed (null for a new one). Returns the manager's id.
export async function resolveReportingManager(managerCode: string, employeeId: number | null, db?: DbClient) {
  const manager = await employeesRepository.findManagerLinkByCode(managerCode, db)
  if (!manager) throw new ORPCError('BAD_REQUEST', { message: `No employee found with code ${managerCode} (reporting manager)` })
  if (manager.status === 'EXITED') throw new ORPCError('BAD_REQUEST', { message: `${managerCode} has left - pick a current employee as reporting manager` })
  if (employeeId !== null) await assertNoReportingLoop(manager.id, employeeId, db)
  return manager.id
}

// The manager is not the employee and does not report (directly or further up) to them - else BAD_REQUEST
export async function assertNoReportingLoop(managerId: number, employeeId: number, db?: DbClient) {
  let link = await employeesRepository.findManagerLinkById(managerId, db)
  const managerCode = link?.employeeCode
  for (let depth = 0; link && depth < 100; depth++) {
    if (link.id === employeeId) {
      throw new ORPCError('BAD_REQUEST', {
        message: depth === 0 ? 'An employee cannot report to themselves' : `${managerCode} reports (directly or further up) to this employee - that would be a loop`,
      })
    }
    link = link.reportingManagerId === null ? null : await employeesRepository.findManagerLinkById(link.reportingManagerId, db)
  }
}

// The functional manager (the user, 2026-11-19 - shown only, no approvals), by employee code, checked: someone who has
// not left and not the employee themselves. No loop check - it gives no rights, so a loop harms nothing. Returns the id.
export async function resolveFunctionalManager(managerCode: string, employeeId: number | null, db?: DbClient) {
  const manager = await employeesRepository.findManagerLinkByCode(managerCode, db)
  if (!manager) throw new ORPCError('BAD_REQUEST', { message: `No employee found with code ${managerCode} (functional manager)` })
  if (manager.status === 'EXITED') throw new ORPCError('BAD_REQUEST', { message: `${managerCode} has left - pick a current employee as functional manager` })
  if (manager.id === employeeId) throw new ORPCError('BAD_REQUEST', { message: 'An employee cannot be their own functional manager' })
  return manager.id
}

// The cost centre an employee's salary / MIS is booked to (2026-11-19; cross-company allowed 2026-12-02): any active
// group cost centre when chosen (one retired since stays on the employees who already have it)
export async function assertCostCenter(costCenterId: number, db?: DbClient) {
  const costCenter = await costCentersService.getCostCenter(costCenterId, db)
  if (!costCenter.isActive) throw new ORPCError('BAD_REQUEST', { message: `Cost centre ${costCenter.code} is no longer active` })
  return costCenter
}

// Operational / MIS plant + department (OUMIS, decided 2026-12-02): must be active when newly chosen, match the cost
// centre's company (and plant, when the cost centre names one), or the employee's company when no cost centre is set.
export async function assertOumisMatches(oumisPostId: number | null, companyId: number, costCenterId: number | null, changedOumis: boolean, db?: DbClient) {
  if (oumisPostId === null) return null
  const link = await plantsService.findPlantDepartmentById(oumisPostId, db)
  if (!link) throw new ORPCError('BAD_REQUEST', { message: `No OUMIS post found with id ${oumisPostId}` })
  if (changedOumis && (!link.isActive || !link.plant.isActive || !link.department.isActive)) {
    throw new ORPCError('BAD_REQUEST', {
      message: `OUMIS ${link.plant.company.code} · ${link.plant.plantCode} ${link.plant.name} · ${link.department.name} is no longer active`,
    })
  }
  if (costCenterId !== null) {
    const cc = await costCentersService.getCostCenter(costCenterId, db)
    if (link.plant.company.id !== cc.company.id) {
      throw new ORPCError('BAD_REQUEST', { message: `OUMIS must belong to cost centre ${cc.code}'s company (${cc.company.code})` })
    }
    if (cc.plant && link.plant.id !== cc.plant.id) {
      throw new ORPCError('BAD_REQUEST', { message: `OUMIS must be at cost centre ${cc.code}'s plant (${cc.plant.plantCode} · ${cc.plant.name})` })
    }
  } else if (link.plant.company.id !== companyId) {
    throw new ORPCError('BAD_REQUEST', { message: "Without a cost centre of another company, OUMIS must belong to the employee's company" })
  }
  return link
}

// The masters an employee is given anew must still be in use (2026-11-23, the review - only the plant, the department at
// the plant and the cost centre were checked): a retired company, department, work location, designation, grade or
// position is refused. One the employee already has stays - pass only what is chosen anew (null / undefined: nothing).
export type MasterChoice = Partial<Record<'companyId' | 'departmentId' | 'workLocationId' | 'designationId' | 'gradeId' | 'positionId', number | null>>
export async function assertMastersInUse(chosen: MasterChoice, db?: DbClient) {
  const retired: string[] = []
  if (chosen.companyId != null) {
    const company = await companiesService.getCompany(chosen.companyId, db)
    if (!company.isActive) retired.push(`Company ${company.code}`)
  }
  if (chosen.workLocationId != null) {
    const location = await workLocationsService.getWorkLocation(chosen.workLocationId, db)
    if (!location.isActive) retired.push(`Work location ${location.name}`)
  }
  // (an unknown id is refused by the database - mapped centrally)
  const inList = async (id: number | null | undefined, what: string, load: () => Promise<{ id: number; name: string; isActive: boolean }[]>) => {
    if (id == null) return
    const master = (await load()).find((m) => m.id === id)
    if (master && !master.isActive) retired.push(`${what} ${master.name}`)
  }
  await inList(chosen.departmentId, 'Department', () => departmentsService.listDepartments(true))
  await inList(chosen.designationId, 'Designation', () => designationsService.listDesignations(true))
  await inList(chosen.gradeId, 'Grade', () => gradesService.listGrades(true))
  await inList(chosen.positionId, 'Position', () => positionsService.listPositions(true))
  if (retired.length) {
    throw new ORPCError('BAD_REQUEST', { message: `${retired.join(', ')} ${retired.length > 1 ? 'are' : 'is'} no longer in use - choose one that is (Organization page)` })
  }
}

// The dates of an employment that must fit together (as the old HRMS checked): added on or after the day they join, at
// least 18 on the date of joining, and the contract end / probation end / confirmation after joining. A permanent
// employee has no contract end date.
export type EmploymentDates = {
  dateOfBirth?: Date | null | undefined
  dateOfJoining: Date
  employmentType: EmploymentType
  contractEndDate?: Date | null | undefined
  trainingEndDate?: Date | null | undefined
  probationStartDate?: Date | null | undefined
  probationEndDate?: Date | null | undefined
  confirmationDate?: Date | null | undefined
}
export function checkEmploymentDates(d: EmploymentDates) {
  const bad = (message: string) => {
    throw new ORPCError('BAD_REQUEST', { message })
  }
  if (d.dateOfBirth) {
    const eighteenth = new Date(Date.UTC(d.dateOfBirth.getUTCFullYear() + 18, d.dateOfBirth.getUTCMonth(), d.dateOfBirth.getUTCDate()))
    if (eighteenth > d.dateOfJoining) bad('The employee must be at least 18 years old on the date of joining')
  }
  if (d.employmentType === 'PERMANENT' && d.contractEndDate) bad('A permanent employee has no contract end date')
  if (d.contractEndDate && d.contractEndDate <= d.dateOfJoining) bad('The contract end date must be after the date of joining')
  if (d.probationEndDate && d.probationEndDate <= d.dateOfJoining) bad('The probation end date must be after the date of joining')
  // employment stages (2026-12-12): training, then probation
  if (d.trainingEndDate && d.trainingEndDate <= d.dateOfJoining) bad('The training end date must be after the date of joining')
  if (d.probationStartDate && d.probationStartDate < d.dateOfJoining) bad('Probation cannot start before the date of joining')
  if (d.trainingEndDate && d.probationEndDate && !d.probationStartDate && d.probationEndDate <= d.trainingEndDate) bad('The probation end date must be after the training end date')
  if (d.probationStartDate && d.probationEndDate && d.probationEndDate <= d.probationStartDate) bad('The probation end date must be after the day probation starts')
  if (d.confirmationDate && d.confirmationDate < d.dateOfJoining) bad('The confirmation date cannot be before the date of joining')
}

// --- The employee's HOD post (BACKLOG 3e, changed with the user 2026-11-19) ---
// An HOD post is a plant-department (one company + one of its plants + one department running there); its appointments say
// who heads it (hods/hods.service.ts). Every employee stores theirs - their working (OUMIS) post, else the one they are
// placed in - set whenever they are placed (none without a department: approvals go to HR). Stored (the user's decision)
// to find the HOD directly. An employee who works for another department's head is given that person as their chosen
// HOD instead (`chosenHodId`, the user 2026-12-23 - hods.service: hodOf); the post itself is never set by hand.
export function hodPostOf(placement: { plantId: number; departmentId?: number | null | undefined; oumisPostId?: number | null | undefined }, db?: DbClient) {
  if (placement.oumisPostId != null) return Promise.resolve(placement.oumisPostId)
  return placement.departmentId == null ? Promise.resolve(null) : plantsService.findPlantDepartmentId(placement.plantId, placement.departmentId, db)
}

// A move (the plant, department or working post changes): the HOD post follows the new placement, and an HOD HR chose
// for the employee is dropped (the user, 2026-12-23) - so their HOD is the new department's: the same person when they
// head it, nobody when it has no HOD. Never called for an edit that is not a move - that would wipe the choice.
export async function hodAfterMove(placement: Parameters<typeof hodPostOf>[0], db?: DbClient) {
  return { hodPostId: await hodPostOf(placement, db), chosenHodId: null }
}

// The places someone belongs to today: their legal placement and, when it differs, where they work - their OUMIS post,
// else their cost centre's company / plant with their own department (as the MIS lists read it). A cost centre with no
// plant gives the company alone (plantId null). Empty for an unknown id. Used by announcements (the user, 2026-12-16).
export async function workPlacesOf(employeeId: number, db?: DbClient) {
  const row = await employeesRepository.findWorkPlaces(employeeId, db)
  if (!row) return []
  const legal = { companyId: row.companyId, plantId: row.plantId as number | null, departmentId: row.departmentId as number | null }
  const working = row.oumisPost
    ? { companyId: row.oumisPost.plant.companyId, plantId: row.oumisPost.plantId as number | null, departmentId: row.oumisPost.departmentId as number | null }
    : row.costCenter
      ? { companyId: row.costCenter.companyId, plantId: row.costCenter.plantId, departmentId: row.departmentId as number | null }
      : null
  const same = working && working.companyId === legal.companyId && working.plantId === legal.plantId && working.departmentId === legal.departmentId
  return working && !same ? [legal, working] : [legal]
}

// "Add employee" (EMPLOYEES WRITE): HR adds someone directly, without onboarding (old HRMS, agreed 2026-11-16) - a new
// active employee with the core details; the code is the next of the company's series. No login is created (as in the
// old HRMS - HR gives logins on the Roles & access page).
export async function addEmployee({ reportingManagerCode, functionalManagerCode, oumisPlantId, oumisDepartmentId, ...details }: z.infer<typeof addEmployeeInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  assertCanPlace(viewer, { companyId: details.companyId, plantId: details.plantId, departmentId: details.departmentId ?? null })
  checkEmploymentDates(details)
  await assertMastersInUse(details)
  const created = await prisma.$transaction(async (tx) => {
    const reportingManagerId = reportingManagerCode ? await resolveReportingManager(reportingManagerCode, null, tx) : undefined
    const functionalManagerId = functionalManagerCode ? await resolveFunctionalManager(functionalManagerCode, null, tx) : undefined
    const oumisPostId = oumisPlantId !== undefined ? (await plantsService.assertOumisPlacement(oumisPlantId, oumisDepartmentId!, true, tx)).id : undefined
    const saved = await createEmployee({ ...details, status: 'ACTIVE', reportingManagerId, functionalManagerId, oumisPostId }, actorId, tx)
    return { id: saved.id, employeeCode: saved.employeeCode }
  })
  await syncAttendanceForEmployees([{ id: created.id, dateOfJoining: details.dateOfJoining, dateOfLeaving: null }])
  return { employeeCode: created.employeeCode }
}

// "Edit details" (EMPLOYEES WRITE): the core details of an employee - only the fields sent change, null clears one.
export async function updateEmployee({ employeeCode, reportingManagerCode, functionalManagerCode, oumisPlantId, oumisDepartmentId, ...changes }: z.infer<typeof updateEmployeeInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const current = await getByCode(employeeCode)
  const ref = { employeeCode, companyId: current.company.id, plantId: current.plant.id, departmentId: current.department?.id ?? null }
  const moved = changes.plantId !== undefined || changes.departmentId !== undefined
  assertCanChange(
    viewer,
    ref,
    'EMPLOYEES',
    moved ? { companyId: ref.companyId, plantId: changes.plantId ?? ref.plantId, departmentId: changes.departmentId === undefined ? ref.departmentId : changes.departmentId } : undefined,
  )
  const differs = <T>(change: T | undefined, now: T) => change !== undefined && change !== now
  const currentOumisPlant = current.oumisPost?.plant.id ?? null
  const currentOumisDept = current.oumisPost?.department.id ?? null
  const nextOumisPlant = oumisPlantId === undefined ? currentOumisPlant : oumisPlantId
  const nextOumisDept = oumisDepartmentId === undefined ? currentOumisDept : oumisDepartmentId
  const oumisChanged = nextOumisPlant !== currentOumisPlant || nextOumisDept !== currentOumisDept
  // D7 (the user, 2026-11-20): job details change through approval (jobChanges.create); changing them here directly
  // needs "Approve job & salary changes" where the employee is (and where a move goes)
  const jobChanged =
    differs(changes.plantId, current.plant.id) ||
    differs(changes.departmentId, current.department?.id ?? null) ||
    differs(changes.workLocationId, current.workLocation?.id ?? null) ||
    differs(changes.designationId, current.designation?.id ?? null) ||
    differs(changes.gradeId, current.grade?.id ?? null) ||
    differs(changes.positionId, current.position?.id ?? null) ||
    differs(changes.costCenterId, current.costCenter?.id ?? null) ||
    oumisChanged ||
    differs(changes.employmentType, current.employmentType) ||
    differs(changes.workforceCategory, current.workforceCategory) ||
    differs(reportingManagerCode, current.reportingManager?.employeeCode ?? null) ||
    differs(functionalManagerCode, current.functionalManager?.employeeCode ?? null)
  if (jobChanged) {
    const moveTo = { companyId: ref.companyId, plantId: changes.plantId ?? ref.plantId, departmentId: changes.departmentId ?? ref.departmentId }
    assertMayChangeJobDirectly(viewer, [placementOf(ref), moveTo])
  }
  const pick = <T>(change: T | undefined, now: T) => (change === undefined ? now : change)
  checkEmploymentDates({
    dateOfBirth: pick(changes.dateOfBirth, current.dateOfBirth),
    dateOfJoining: pick(changes.dateOfJoining, current.dateOfJoining),
    employmentType: pick(changes.employmentType, current.employmentType),
    contractEndDate: pick(changes.contractEndDate, current.contractEndDate),
    probationEndDate: pick(changes.probationEndDate, current.probationEndDate),
    confirmationDate: pick(changes.confirmationDate, current.confirmationDate),
  })
  // the plant and department as they will be: a new plant keeps the department only if it runs there
  await plantsService.assertPlacement(
    { companyId: current.company.id, plantId: changes.plantId ?? current.plant.id, departmentId: pick(changes.departmentId, current.department?.id) },
    {
      plant: changes.plantId !== undefined && changes.plantId !== current.plant.id,
      department: changes.departmentId != null && changes.departmentId !== current.department?.id,
    },
  )
  if (changes.costCenterId != null && changes.costCenterId !== current.costCenter?.id) await assertCostCenter(changes.costCenterId)
  const resolvedOumisId =
    oumisPlantId === undefined
      ? undefined
      : oumisPlantId === null
        ? null
        : (await plantsService.assertOumisPlacement(oumisPlantId, oumisDepartmentId!, oumisChanged)).id
  const costCenterAfter = changes.costCenterId === undefined ? (current.costCenter?.id ?? null) : changes.costCenterId
  const oumisAfter = resolvedOumisId === undefined ? (current.oumisPost?.id ?? null) : resolvedOumisId
  if (oumisAfter !== null && (changes.costCenterId !== undefined || resolvedOumisId !== undefined)) {
    await assertOumisMatches(oumisAfter, current.company.id, costCenterAfter, oumisChanged)
  }
  const anew = <T>(change: T | undefined, now: T) => (differs(change, now) ? change : undefined)
  await assertMastersInUse({
    departmentId: anew(changes.departmentId, current.department?.id ?? null),
    workLocationId: anew(changes.workLocationId, current.workLocation?.id ?? null),
    designationId: anew(changes.designationId, current.designation?.id ?? null),
    gradeId: anew(changes.gradeId, current.grade?.id ?? null),
    positionId: anew(changes.positionId, current.position?.id ?? null),
  })
  const joiningChanged = changes.dateOfJoining !== undefined && changes.dateOfJoining.getTime() !== current.dateOfJoining.getTime()
  const earliestJoin = changes.dateOfJoining && changes.dateOfJoining < current.dateOfJoining ? changes.dateOfJoining : current.dateOfJoining
  const result = await prisma.$transaction(async (tx) => {
    const data: Prisma.EmployeeUncheckedUpdateInput = { ...changes }
    if (resolvedOumisId !== undefined) data.oumisPostId = resolvedOumisId
    if (reportingManagerCode !== undefined) {
      data.reportingManagerId = reportingManagerCode === null ? null : await resolveReportingManager(reportingManagerCode, current.id, tx)
    }
    if (functionalManagerCode !== undefined) {
      data.functionalManagerId = functionalManagerCode === null ? null : await resolveFunctionalManager(functionalManagerCode, current.id, tx)
    }
    // a move (legal or OUMIS): the HOD post follows - OUMIS plant-department when set, else legal placement (BACKLOG 3e)
    // - and a chosen HOD is dropped (hodAfterMove)
    const placementAfter = {
      plantId: changes.plantId ?? current.plant.id,
      departmentId: pick(changes.departmentId, current.department?.id ?? null),
      oumisPostId: oumisAfter,
    }
    if (placementAfter.plantId !== current.plant.id || placementAfter.departmentId !== (current.department?.id ?? null) || oumisChanged) {
      Object.assign(data, await hodAfterMove(placementAfter, tx))
    }
    await employeesRepository.update(current.id, data, actorId, tx)
    // a correction: the job timeline's entry in force is fixed too (no new entry - that is "Change job")
    await correctJobRecords(current.id, data, actorId, tx)
    return { employeeCode }
  })
  if (joiningChanged) {
    await syncAttendanceForEmployees([{ id: current.id, dateOfJoining: earliestJoin, dateOfLeaving: current.dateOfLeaving }])
  }
  return result
}

// Bulk update Cost Centre & OUMIS working placement for ticked employees within the caller's legal EMPLOYEES + JOB_CHANGE_APPROVAL Edit access.
// Keeps legal company/plant/department & billing intact; recomputes hodPostId and fixes the current job-timeline entry.
export async function bulkUpdateMis(
  { employeeCodes, costCenterId, oumisPlantId, oumisDepartmentId }: z.infer<typeof bulkUpdateMisInput>,
  viewer: CurrentUser,
) {
  const actorId = viewer.employeeId
  const codes = [...new Set(employeeCodes)]
  if (costCenterId != null) await assertCostCenter(costCenterId)
  const resolvedOumisId =
    oumisPlantId === undefined
      ? undefined
      : oumisPlantId === null
        ? null
        : (await plantsService.assertOumisPlacement(oumisPlantId, oumisDepartmentId!, true)).id

  const targets = await Promise.all(
    codes.map(async (code) => {
      const current = await getByCode(code)
      const ref = { employeeCode: current.employeeCode, companyId: current.company.id, plantId: current.plant.id, departmentId: current.department?.id ?? null }
      assertCanChange(viewer, ref, 'EMPLOYEES')
      assertMayChangeJobDirectly(viewer, [placementOf(ref)])
      return current
    }),
  )

  for (const current of targets) {
    const costCenterAfter = costCenterId === undefined ? (current.costCenter?.id ?? null) : costCenterId
    const oumisAfter = resolvedOumisId === undefined ? (current.oumisPost?.id ?? null) : resolvedOumisId
    if (oumisAfter !== null && (costCenterId !== undefined || resolvedOumisId !== undefined)) {
      await assertOumisMatches(oumisAfter, current.company.id, costCenterAfter, resolvedOumisId !== undefined)
    }
  }

  return prisma.$transaction(async (tx) => {
    let updated = 0
    let skippedUnchanged = 0
    for (const current of targets) {
      const nextCostCenter = costCenterId === undefined ? undefined : costCenterId === (current.costCenter?.id ?? null) ? undefined : costCenterId
      const currentOumis = current.oumisPost?.id ?? null
      const nextOumis = resolvedOumisId === undefined ? undefined : resolvedOumisId === currentOumis ? undefined : resolvedOumisId
      if (nextCostCenter === undefined && nextOumis === undefined) {
        skippedUnchanged++
        continue
      }
      const data: Prisma.EmployeeUncheckedUpdateInput = {
        ...(nextCostCenter !== undefined && { costCenterId: nextCostCenter }),
        ...(nextOumis !== undefined && {
          oumisPostId: nextOumis,
          ...(await hodAfterMove({ plantId: current.plant.id, departmentId: current.department?.id ?? null, oumisPostId: nextOumis }, tx)),
        }),
      }
      await employeesRepository.update(current.id, data, actorId, tx)
      await correctJobRecords(current.id, data, actorId, tx)
      updated++
    }
    return { updated, skippedUnchanged, employeeCodes: targets.map((t) => t.employeeCode) }
  })
}

// The people pickers: up to 20 employees who have not left, by code or name, across the whole group (only code, name,
// designation and company - so a manager can be picked from another plant; data access does not narrow it)
export async function searchPeople(input: z.infer<typeof searchEmployeesInput>) {
  const words = (input?.query ?? '').split(/\s+/).filter(Boolean)
  const rows = await employeesRepository.searchPeople(words, input?.hodsOnly)
  return rows.map((row) => ({ employeeCode: row.employeeCode, name: fullName(row), designation: row.designation?.name ?? null, company: row.company.code }))
}

// The directory as an Excel file (EMPLOYEES READ): every employee matching the filters, one row each.
export async function exportEmployees(input: z.infer<typeof exportEmployeesInput>, viewer: CurrentUser) {
  const scopes = directoryScopes(viewer)
  const seesNumbers = seesAnyNumbers(scopes)
  const { rows, total } = await employeesRepository.list(directoryFilter(input, scopes), { skip: 0, take: 20_000 }, { field: input?.sort ?? 'code', direction: input?.direction ?? 'asc' })
  if (total > rows.length) throw new ORPCError('BAD_REQUEST', { message: 'This report exceeds 20,000 employees. Narrow the filters and export again.' })
  const bytes = await writeReport([
    {
      name: 'Employees',
      columns: [
        { header: 'Employee code', key: 'code', width: 14 },
        { header: 'Name', key: 'name', width: 28 },
        { header: 'Status', key: 'status' },
        { header: 'Sales classification', key: 'salesClassification', width: 20 },
        { header: 'Company', key: 'company', width: 28 },
        { header: 'Plant', key: 'plant', width: 26 },
        { header: 'Work location', key: 'location', width: 20 },
        { header: 'Department', key: 'department', width: 22 },
        { header: 'Designation', key: 'designation', width: 22 },
        { header: 'Grade', key: 'grade', width: 20 },
        { header: 'Joining type', key: 'joiningType', width: 20 },
        { header: 'Position', key: 'position', width: 22 },
        { header: 'Employment type', key: 'employmentType', width: 16 },
        { header: 'Workforce', key: 'workforce', width: 20 },
        { header: 'Date of joining', key: 'dateOfJoining', date: true, width: 15 },
        { header: 'Reporting manager code', key: 'managerCode', width: 16 },
        { header: 'Reporting manager', key: 'managerName', width: 26 },
        { header: 'Functional manager code', key: 'functionalCode', width: 16 },
        { header: 'Functional manager', key: 'functionalName', width: 26 },
        { header: 'Cost centre', key: 'costCenter', width: 26 },
        { header: 'Cost centre company', key: 'costCenterCompany', width: 20 },
        { header: 'OUMIS', key: 'oumis', width: 32 },
        // IDs / PF information - only with "Employee · IDs, bank & statutory" View
        ...(seesNumbers ? [{ header: 'PF / ESIC numbers to record', key: 'pending', width: 30 }] : []),
      ],
      rows: rows.map((e) => ({
        code: e.employeeCode,
        name: fullName(e),
        status: STATUS_LABEL[e.status],
        company: e.company.name,
        plant: `${e.plant.plantCode} ${e.plant.name}`,
        location: e.workLocation?.name,
        department: e.department?.name,
        designation: e.designation?.name,
        grade: e.grade && `${e.grade.code} · ${e.grade.name}`,
        joiningType: JOINING_TYPE_LABEL[e.joiningType],
        position: e.position?.name,
        employmentType: EMPLOYMENT_TYPE_LABEL[e.employmentType],
        workforce: WORKFORCE_LABEL[e.workforceCategory],
        salesClassification: SALES_CLASSIFICATION_LABEL[e.salesClassification ?? 'NONE'],
        dateOfJoining: e.dateOfJoining,
        managerCode: e.reportingManager?.employeeCode,
        managerName: e.reportingManager && fullName(e.reportingManager),
        functionalCode: e.functionalManager?.employeeCode,
        functionalName: e.functionalManager && fullName(e.functionalManager),
        costCenter: e.costCenter && `${e.costCenter.code} ${e.costCenter.name}`,
        costCenterCompany: e.costCenter?.company.code,
        oumis: e.oumisPost ? `${e.oumisPost.plant.company.code} · ${e.oumisPost.plant.plantCode} ${e.oumisPost.plant.name} · ${e.oumisPost.department.name}` : undefined,
        // only for employees whose IDs / PF information the viewer may see (data access)
        pending: scopeAllows(scopes.numbers, { companyId: e.company.id, plantId: e.plant.id, departmentId: e.department?.id ?? null })
          ? pendingNumbers(e.statutory).join(', ')
          : '',
      })),
    },
  ], { filters: employeeExportFilters(input ? { ...input, numbersPending: seesNumbers ? input.numbersPending : undefined } : undefined, rows), title: 'Employee records', preparedBy: `${viewer.name} (${viewer.employeeCode})`, coverage: 'Employees matching the current filters and sort order, within the active role data scope.' })
  return new File([new Uint8Array(bytes)], `employees-${today().toISOString().slice(0, 10)}.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

// The employee who already holds this Aadhaar / PAN / passport... number, or null.
// Lets other modules warn early about a duplicate (or a rehire) instead of failing at the unique index later.
export function findByIdentityNumber(type: IdentityDocumentType, number: string, db?: DbClient) {
  return employeesRepository.findByIdentityHash(type, fingerprint(normaliseIdentityNumber(number)), db)
}

// Code, name and status of an employee, or null (used by login).
export function findSummaryById(id: number, db?: DbClient) {
  return employeesRepository.findSummaryById(id, db)
}

// One's own facts for the tax calculator (payroll/tax-declarations) - the employee of the session only
export function findTaxCalculatorFacts(id: number, db?: DbClient) {
  return employeesRepository.findTaxCalculatorFacts(id, db)
}

// The name and work e-mail of an employee, to e-mail them; null if unknown. `email` is null when they have none.
// Who an approval request is about (modules/approvals): code, name, status, where they are, their reporting and
// functional managers and HOD post - or null
export async function findApprovalSubject(id: number, db?: DbClient) {
  const row = await employeesRepository.findApprovalSubject(id, db)
  return row && { ...row, name: fullName(row), placement: placementOf(row) }
}

export async function findMailContact(id: number, db?: DbClient) {
  const row = await employeesRepository.findMailContactById(id, db)
  return row ? { name: fullName(row), email: row.workEmail } : null
}

// `employeeCode` must already be upper-case (employeeCodeSchema does that).
// Code, name, status, personal e-mail and company - for e-mails about the employee's login, or null
export function findContactByCode(employeeCode: string, db?: DbClient) {
  return employeesRepository.findContactByCode(employeeCode, db)
}

export function findSummaryByCode(employeeCode: string, db?: DbClient) {
  return employeesRepository.findSummaryByCode(employeeCode, db)
}

// A2, logins in bulk (2026-12-10) - for the accounts module: the people without a login inside a scope (Roles & access
// Edit, a required DataScope), and the contacts of the people of a call or sheet (the accounts service checks each
// against the viewer's range before anything is said about them)
export function listWithoutLogin(filter: employeesRepository.WithoutLoginFilter, page: { skip: number; take: number }, db?: DbClient) {
  return employeesRepository.listWithoutLogin(filter, page, db)
}
export function listCodesWithoutLogin(filter: employeesRepository.WithoutLoginFilter, take: number, db?: DbClient) {
  return employeesRepository.listCodesWithoutLogin(filter, take, db)
}
export function listLoginContacts(by: { ids: number[] } | { codes: string[] }, db?: DbClient) {
  return employeesRepository.listLoginContacts(by, db)
}

// B3: whom a whole-company CTC statement is for (no viewer check - payroll checked whole-company access for the batch)
export function listForCtcStatements(companyId: number, onDay: Date, db?: DbClient) {
  return employeesRepository.listForCtcStatements(companyId, onDay, db)
}

// Code, name and status of several employees (missing ids are left out).
export function listSummariesByIds(ids: number[], db?: DbClient) {
  return employeesRepository.listSummariesByIds(ids, db)
}

// Who did something, as shown next to a time ("Offer sent 12 Nov, by Priya Sharma")
export type Person = { employeeCode: string | null; name: string }
const SYSTEM_PERSON: Person = { employeeCode: null, name: 'System' }

export function fullName(employee: { firstName: string; middleName: string | null; lastName: string | null }) {
  return [employee.firstName, employee.middleName, employee.lastName].filter(Boolean).join(' ')
}

// Looks up the people behind "by" columns (createdById, reviewedById...) with one query, and returns a function
// id -> Person: SYSTEM_ACTOR -> "System", null (action not done) -> null.
export async function lookupPeople(ids: (number | null | undefined)[], db?: DbClient) {
  const wanted = [...new Set(ids.filter((id): id is number => id != null && id !== SYSTEM_ACTOR))]
  const rows = wanted.length ? await employeesRepository.listSummariesByIds(wanted, db) : []
  const byId = new Map(rows.map((e) => [e.id, { employeeCode: e.employeeCode, name: fullName(e) }]))
  return (id: number | null | undefined): Person | null => {
    if (id == null) return null
    if (id === SYSTEM_ACTOR) return SYSTEM_PERSON
    return byId.get(id) ?? { employeeCode: null, name: `Employee #${id}` }
  }
}

// Employees who may be the same person as a candidate (2026-11-16, inspired by the old HRMS's duplicate check): the same
// mobile (last 10 digits) or e-mail - a rehire, or an offer made twice. Says what matched.
export async function findPossibleDuplicates(contact: { mobile: string | null; email: string | null }) {
  const digits = contact.mobile?.replace(/\D/g, '').slice(-10) ?? ''
  const email = contact.email?.toLowerCase() ?? null
  const rows = await employeesRepository.findByContact({ mobileDigits: digits.length === 10 ? digits : null, email })
  return rows.map((e) => ({
    employeeCode: e.employeeCode,
    name: fullName(e),
    status: e.status as EmployeeStatus | null,
    // where they are - the caller shows one outside its data access as code + name only
    placement: { companyId: e.companyId, plantId: e.plantId, departmentId: e.departmentId },
    matchedOn: [
      ...(digits.length === 10 && e.mobile?.replace(/\D/g, '').endsWith(digits) ? ['mobile'] : []),
      ...(email && (e.personalEmail === email || e.workEmail === email) ? ['e-mail'] : []),
    ],
  }))
}

// --- for attendance (2026-11-16) ---

// The employees leave works on (see the repository - 2026-11-22), with their name as one string
export type LeavePerson = Awaited<ReturnType<typeof listLeavePeople>>[number]
export async function listLeavePeople(filter: Parameters<typeof employeesRepository.listLeavePeople>[0], db?: DbClient) {
  const rows = await employeesRepository.listLeavePeople(filter, db)
  return rows.map((row) => ({ ...row, name: fullName(row) }))
}

export type AttendancePerson = Awaited<ReturnType<typeof listAttendancePeople>>[number]
// The employees attendance works on (see the repository), with their name as one string
export async function listAttendancePeople(filter: Parameters<typeof employeesRepository.listAttendancePeople>[0], db?: DbClient) {
  const rows = await employeesRepository.listAttendancePeople(filter, db)
  return rows.map((row) => ({ ...row, name: fullName(row), timezone: row.workLocation?.timezone ?? 'Asia/Kolkata' }))
}

// Everyone below a manager in the reporting line, at every level (their reports, their reports' reports...)
export async function listReportingTreeIds(managerId: number, db?: DbClient) {
  const seen = new Set<number>()
  let level = [managerId]
  for (let depth = 0; level.length && depth < 20; depth++) {
    const next = (await employeesRepository.listDirectReportIds(level, db)).filter((id) => !seen.has(id) && id !== managerId)
    next.forEach((id) => seen.add(id))
    level = next
  }
  return [...seen]
}

// Only those who report to a manager directly (the self-service home's team - the user, 2026-11-27)
export function listDirectReportIds(managerId: number, db?: DbClient) {
  return employeesRepository.listDirectReportIds([managerId], db)
}

// The employee's teammates: everyone else with the same reporting manager (none without a manager) - the leave team
// coverage warning (2026-11-22)
export async function listTeammateIds(employeeId: number, managerId: number | null, db?: DbClient) {
  if (!managerId) return []
  return (await employeesRepository.listDirectReportIds([managerId], db)).filter((id) => id !== employeeId)
}

// Employee codes (any case) -> employee ids, for the ones that exist
export function mapCodesToIds(codes: string[], db?: DbClient) {
  return employeesRepository.mapCodesToIds([...new Set(codes.map((c) => c.trim().toUpperCase()))], db)
}

// The employee signing in with this employee code or work e-mail (2026-11-16), or null
export function findSummaryByLogin(login: string, db?: DbClient) {
  const text = login.trim()
  return text.includes('@') ? employeesRepository.findSummaryByWorkEmail(text.toLowerCase(), db) : employeesRepository.findSummaryByCode(text.toUpperCase(), db)
}

// The work e-mail IT made for a new employee, saved from their joining task (the user, 2026-12-17): the ONE way to set it
// without "Employee · Directory & job" Edit - only modules/joining-tasks calls this, inside the task's transaction, after
// checking who may act on that task (its person with Joining tasks Edit covering the employee, or HR). Never from an API
// of its own. Lower case, and never an address another employee has. From then on the system's e-mails go to it
// (work e-mail, else personal - listMailContacts).
// ONLY while the employee has none (the user, 2026-12-17): the task gives a first address, it never replaces one - an
// undone task, or one made although HR typed the address at joining, is done again with the address the employee has.
// Changing a work e-mail stays with "Employee · Directory & job" Edit ("Edit details"), so nobody can move an
// established employee's system e-mails through an old task.
export async function setWorkEmailFromJoiningTask(employeeId: number, workEmail: string, actorId: ActorId, db: DbClient) {
  const email = workEmail.trim().toLowerCase()
  const current = (await employeesRepository.findMailContactById(employeeId, db))?.workEmail ?? null
  if (current === email) return email
  if (current !== null) {
    throw new ORPCError('CONFLICT', {
      message: `The employee already has the work e-mail ${current} - a joining task only gives the first one. Changing it needs "Employee · Directory & job" Edit (Edit details on the profile)`,
    })
  }
  const owner = await employeesRepository.findIdByWorkEmail(email, db)
  if (owner) throw new ORPCError('CONFLICT', { message: `The work e-mail ${email} is already used by ${owner.employeeCode}` })
  await employeesRepository.update(employeeId, { workEmail: email }, actorId, db)
  return email
}

// Name and the address to e-mail several employees at (work e-mail, else personal) - those with neither are left out
export async function listMailContacts(ids: number[], db?: DbClient) {
  const rows = ids.length ? await employeesRepository.listMailContactsByIds(ids, db) : []
  return rows.flatMap((row) => {
    const email = row.workEmail ?? row.personalEmail
    return email ? [{ id: row.id, employeeCode: row.employeeCode, name: fullName(row), status: row.status, dateOfLeaving: row.dateOfLeaving, email }] : []
  })
}

// What a letter to the employee is filled with (employee-letters): the employee, their address as one line (present,
// else permanent) and the salary in effect
// `salaryOn`: the salary in force that day (default today). Also the stage dates (training / probation) and the planned pay
// of the stages ahead - the appointment letter prints them (2026-12-14)
export async function getForLetter(employeeCode: string, db?: DbClient, salaryOn?: Date) {
  const employee = await employeesRepository.findProfileByCode(employeeCode, db)
  if (!employee) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  const [salary, dates, stagePays] = await Promise.all([
    employeesRepository.findCurrentSalary(employee.id, db, salaryOn),
    employeesRepository.findProbationDates(employee.id, db),
    employeesRepository.listStagePays(employee.id, db),
  ])
  const line = (a: (typeof employee.addresses)[number] | undefined) => a ? [a.houseNo, a.locality, a.cityOrVillage, a.district, [a.state, a.postalCode].filter(Boolean).join(' - ')].filter(Boolean).join(', ') : null
  const address = line(employee.addresses.find((x) => x.type === 'PRESENT') ?? employee.addresses.find((x) => x.type === 'PERMANENT'))
  // some of HR's appointment letters print the permanent address (2026-12-14)
  const permanentAddress = line(employee.addresses.find((x) => x.type === 'PERMANENT'))
  return { employee, name: fullName(employee), address, permanentAddress, salary, dates: dates!, stagePays }
}

// --- The job timeline (the user, 2026-11-19 - job-history/): "Edit details" and the Excel import fix a typing mistake
// without a new entry ---

// After the employee row was corrected: the entry in force takes the corrected details. A corrected date of joining moves the first entry (it must stay
// before the next one). Pass the transaction that changed the employee.
export async function correctJobRecords(employeeId: number, data: Partial<Record<JobField | 'dateOfJoining', unknown>>, actorId: ActorId, db: DbClient) {
  const changed = JOB_FIELDS.filter((f) => data[f] !== undefined)
  const joiningDay = data.dateOfJoining instanceof Date ? data.dateOfJoining : undefined
  if (!changed.length && !joiningDay) return
  const records = await ensureFirstJobRecord(employeeId, actorId, db)
  // the entry in force today: the latest (a change not yet in force is a job-change request, not an entry)
  const current = records.at(-1)
  if (current && changed.length) await jobHistoryRepository.update(current.id, Object.fromEntries(changed.map((f) => [f, data[f]])), actorId, db)
  const [first, second] = records
  if (joiningDay && first?.kind === 'JOINING' && first.effectiveFrom.getTime() !== joiningDay.getTime()) {
    if (second && joiningDay >= second.effectiveFrom) {
      throw new ORPCError('BAD_REQUEST', { message: `The date of joining must be before the first job change (${formatDate(second.effectiveFrom)})` })
    }
    await jobHistoryRepository.update(first.id, { effectiveFrom: joiningDay }, actorId, db)
  }
}

// Employees from before the timeline have no entry: their first one is made from the details they have now, from the
// date of joining (also done for all of them by scripts/backfill-job-records.ts)
export async function ensureFirstJobRecord(employeeId: number, actorId: ActorId, db: DbClient) {
  const records = await jobHistoryRepository.list(employeeId, db)
  if (records.length) return records
  const employee = await jobHistoryRepository.findEmployeeJob(employeeId, db)
  if (!employee) throw new ORPCError('NOT_FOUND', { message: `No employee found with id ${employeeId}` })
  const first = await jobHistoryRepository.create(
    { ...jobDetailsOf(employee), employeeId, companyId: employee.companyId, employeeCode: employee.employeeCode, effectiveFrom: employee.dateOfJoining, kind: 'JOINING' },
    actorId,
    db,
  )
  return [first]
}

// --- Salary history (2026-11-20) ---

// Internal hiring-case reader (user, 2026-12-08). The caller supplies the recruiter's Onboarding scope; money is
// consumed only for an encrypted hiring-review snapshot, or masked behind Salary View in a recruiter preview.
export async function findHiringReplacement(employeeCode: string, scope: import('#core/auth/scope').DataScope, db?: DbClient) {
  const employee = await employeesRepository.findHiringReplacement(employeeCode.trim(), scope, db)
  if (!employee) return null
  const asOf = employee.dateOfLeaving && employee.dateOfLeaving < today() ? employee.dateOfLeaving : today()
  const salary = (await employeesRepository.listSalaries(employee.id, db)).find(s => s.effectiveFrom <= asOf)
  return {
    id: employee.id, employeeCode: employee.employeeCode, name: fullName(employee), company: employee.company,
    department: employee.department.name, designation: employee.designation?.name ?? null, grade: employee.grade?.name ?? null,
    status: employee.status, leavingDate: employee.dateOfLeaving, salaryAsOf: asOf,
    placement: { companyId: employee.companyId, plantId: employee.plantId, departmentId: employee.departmentId },
    salary: salary ? { asOf, effectiveFrom: salary.effectiveFrom, annualCtc: salary.annualCtc, performancePayAnnual: salary.performancePayAnnual,
      currency: salary.currency, lines: salary.lines.map(l => ({ name: l.salaryComponent.name, monthlyAmount: l.monthlyAmount })) } : null,
  }
}

// The employee's salaries, the latest first, each with what changed from the one before (%), why, and who approved it.
// Own record, or Employee · Salary View (with Employees View) covering them.
// Whose salary someone may read (the salary history, the planned stage pay - and the Salaries page's one-employee view):
// one's own; "Salary · Details" View covering the employee's LEGAL placement (the user, 2026-12-19 - no directory access
// needed); or, as before, Employee · Directory & job with Employee · Salary View. Outside all three: as getEmployeeFor
// (not found) / assertPart (forbidden).
export async function getEmployeeForSalary(viewer: CurrentUser, employeeCode: string) {
  const employee = await employeesRepository.findSummaryByCode(employeeCode)
  if (employee && (employee.employeeCode === viewer.employeeCode || hasLevelAt(viewer, 'SALARIES', placementOf(employee), 'READ'))) return employee
  const seen = await getEmployeeFor(viewer, employeeCode)
  assertPart(viewer, seen, 'SALARY')
  return seen
}

export async function salaryHistory(viewer: CurrentUser, employeeCode: string) {
  const employee = await getEmployeeForSalary(viewer, employeeCode)
  const rows = await employeesRepository.listSalaries(employee.id)
  const person = await lookupPeople(rows.map((r) => r.approvedById))
  const now = new Date()
  return rows.map((row, index) => {
    const before = rows[index + 1]
    return {
      ...row,
      approvedBy: person(row.approvedById),
      inForce: row.effectiveFrom <= now && !rows.slice(0, index).some((later) => later.effectiveFrom <= now),
      // approved, from a later day
      upcoming: row.effectiveFrom > now,
      // the fixed CTC against the salary before it, in % (one decimal); null for the first
      changePercent: before && before.annualCtc > 0 ? Math.round(((row.annualCtc - before.annualCtc) / before.annualCtc) * 1000) / 10 : null,
    }
  })
}

// Who worked for a company in a pay run's period, with their job-timeline rows and salaries up to its end (payroll stage
// 2) - no viewer check: the payroll service checks Payroll access covering the whole company before calling.
// One leaver's facts for their final settlement (payroll stage 7), or null. No viewer check: the payroll service checks
// whole-company Payroll scope over their company before using them.
export function findLeaverFacts(employeeId: number, db?: DbClient) {
  return employeesRepository.findLeaverFacts(employeeId, db)
}

// The leavers a final settlement can be made for (payroll stage 7): a leaving date on or after each company's `leftFrom`.
// The payroll service passes whole-company Payroll scope and only companies it covers in full.
export function listLeavers(scope: DataScope, companies: { companyId: number; leftFrom: Date }[], db?: DbClient) {
  return employeesRepository.listLeavers(scope, companies, db)
}

export function listForPayrollRun(companyId: number, from: Date, to: Date, onlyEmployeeIds: number[] | null, db?: DbClient) {
  return employeesRepository.listForPayrollRun(companyId, from, to, onlyEmployeeIds, db)
}
export type PayrollRunSource = Awaited<ReturnType<typeof listForPayrollRun>>[number]

// What a pay run's deductions need to know about its people (payroll stage 4) - no viewer check: the payroll service
// found the run with Payroll access covering the whole company first
export function listPayrollFacts(employeeIds: number[], to: Date, db?: DbClient) {
  return employeesRepository.listPayrollFacts(employeeIds, to, db)
}
export type PayrollFacts = Awaited<ReturnType<typeof listPayrollFacts>>[number]

// Each person's salary account now, to copy onto a payment (payroll stage 6 slice 2) - the number stays encrypted. No
// viewer check: the payroll service checked Payroll payments over the whole company first.
export async function listSalaryAccounts(employeeIds: number[], db?: DbClient) {
  return new Map((await employeesRepository.listSalaryAccounts(employeeIds, db)).map(({ employeeId, ...account }) => [employeeId, account]))
}

// Salary rows in force from before a day that were added or corrected after a moment (payroll stage 7 - changes older than
// the arrears look-back). No viewer check: the payroll service found the run with whole-company Payroll scope first.
export function listSalaryChanges(employeeIds: number[], effectiveBefore: Date, changedAfter: Date, db?: DbClient) {
  return employeesRepository.listSalaryChanges(employeeIds, effectiveBefore, changedAfter, db)
}

// Each person's PF UAN and ESIC insurance number now (payroll stage 6 slice 3 - the people of a PF / ESIC return). No viewer
// check: the payroll service checked Statutory deposits over their whole company first.
export async function listStatutoryNumbers(employeeIds: number[], db?: DbClient) {
  return new Map((await employeesRepository.listStatutoryNumbers(employeeIds, db)).map(({ employeeId, ...numbers }) => [employeeId, numbers]))
}

// Each person's PAN IN FULL (payroll stage 7, the tax year part 4 - the user chose the full PAN on the quarterly and
// yearly TDS sheets, 2026-12-08); someone without one is not in the map. No viewer check: the payroll service checked
// Salary View over the people's whole company first (with Statutory deposits or Payroll View over it).
export async function listPans(employeeIds: number[], db?: DbClient) {
  return new Map((await employeesRepository.listPans(employeeIds, db)).map((row) => [row.employeeId, decrypt(row.numberEncrypted)]))
}

// What each person's payslip prints (payroll stage 6, approved by the user 2026-11-27), with the salary account number and
// the PAN decrypted IN FULL - the user chose full numbers on the payslip. No viewer check: the payroll service found the
// run with Payroll and Salary View covering the whole company (or makes the payslips as System after the release).
export async function listPayslipFacts(employeeIds: number[], to: Date, db?: DbClient) {
  const rows = await employeesRepository.listPayslipFacts(employeeIds, to, db)
  return rows.map((row) => ({
    id: row.id,
    name: fullName(row),
    dateOfJoining: row.dateOfJoining,
    dateOfLeaving: row.dateOfLeaving,
    designation: row.jobRecords[0]?.designation?.name ?? null,
    uan: row.statutory?.uan ?? null,
    pfNumber: row.statutory?.pfNumber ?? null,
    esicNumber: row.statutory?.esicIpNumber ?? null,
    bankName: row.bankAccounts[0]?.bankName ?? null,
    bankAccount: row.bankAccounts[0] ? decrypt(row.bankAccounts[0].accountNumberEncrypted) : null,
    pan: row.identityDocuments[0] ? decrypt(row.identityDocuments[0].numberEncrypted) : null,
  }))
}

// The employee with this code (or a code they had before a company transfer) - code, name and where they are - with no
// viewer check, or null: payroll checks Payroll access covering the employee's company itself (opening tax figures)
// Everyone's employee code (and former codes), to find whom the numbers of an uploaded sheet mean - the opening tax
// figures and the loans brought over (2026-12-09). The caller keeps only the people inside the uploader's access and
// says nothing about anyone else.
export function listCodesForSheets(db?: DbClient) {
  return employeesRepository.listCodesForMatching(db)
}

export async function findForPayroll(employeeCode: string, db?: DbClient) {
  const employee = await employeesRepository.findSummaryByCode(employeeCode, db)
  return employee && { id: employee.id, employeeCode: employee.employeeCode, name: fullName(employee), companyId: employee.companyId }
}

// The employee's salaries, the latest first, for the job-change rules (modules/job-changes) - no viewer check
export function listSalaries(employeeId: number, db?: DbClient) {
  return employeesRepository.listSalaries(employeeId, db)
}

// Batch salary rows (latest first per employee) for bulk salary-revision validation (modules/job-changes).
export function listSalariesForBulkRevision(employeeIds: number[], db?: DbClient) {
  return employeesRepository.listSalariesForBulkRevision(employeeIds, db)
}

// Scoped active India-payroll employee metadata for pre-payroll readiness checks (modules/payroll/readiness).
export function listReadinessFacts(scope: DataScope, companyIds: number[], asOf: Date, db?: DbClient) {
  return employeesRepository.listReadinessFacts(scope, companyIds, asOf, db)
}

// Saves an approved salary (modules/job-changes): a new row from its day, or - a correction - the existing row of that day
// takes the new figures. Inside the caller's transaction.
export async function saveSalary(employeeId: number, salary: employeesRepository.SalaryInput, correction: boolean, actorId: ActorId, tx: DbClient) {
  if (!correction) return employeesRepository.createSalary(employeeId, salary, actorId, tx)
  const existing = (await employeesRepository.listSalaries(employeeId, tx)).find((row) => row.effectiveFrom.getTime() === salary.effectiveFrom.getTime())
  if (!existing) throw new ORPCError('BAD_REQUEST', { message: `There is no salary from ${formatDate(salary.effectiveFrom)} to correct` })
  const { effectiveFrom: _day, ...figures } = salary
  return employeesRepository.replaceSalary(existing.id, figures, actorId, tx)
}

// Gives every employee without a timeline entry their first one (scripts/backfill-job-records.ts) - each in a transaction
// of its own. Returns how many were given one.
export async function backfillJobRecords() {
  const ids = await jobHistoryRepository.listEmployeeIdsWithoutRecords()
  for (const id of ids) await prisma.$transaction((tx) => ensureFirstJobRecord(id, SYSTEM_ACTOR, tx))
  return ids.length
}

// --- The company directory and the org chart (the user, 2026-11-21 - like greytHR's People) ---
// Every logged-in employee sees everyone working now in every company - basic fields only (name, code, designation,
// department, plant, work location, work e-mail, reporting manager, joining day, birthday as day + month, blood group). Never
// personal contacts, IDs, salary or documents. The full profile stays with Employee · Directory & job (getByCodeFor).

function directoryCard(row: employeesRepository.ColleagueRow) {
  return {
    employeeCode: row.employeeCode,
    name: fullName(row),
    designation: row.designation?.name ?? null,
    department: row.department && { id: row.department.id, name: row.department.name },
    company: row.company,
    plant: { id: row.plant.id, code: row.plant.plantCode, name: row.plant.name },
    workLocation: row.workLocation?.name ?? null,
    workEmail: row.workEmail,
    reportingManager: row.reportingManager && { employeeCode: row.reportingManager.employeeCode, name: fullName(row.reportingManager) },
    dateOfJoining: row.dateOfJoining,
    // the birthday without the year (the age is not shown)
    birthday: row.dateOfBirth && { day: row.dateOfBirth.getUTCDate(), month: row.dateOfBirth.getUTCMonth() + 1 },
    bloodGroup: row.bloodGroup,
    directReports: row._count.directReports,
  }
}

const wordsOf = (text: string | undefined) => (text ?? '').split(/\s+/).filter(Boolean).slice(0, 5)

// `group`: my team (who reports to the viewer) or my department (whose HOD the viewer is now) - relationships worked out
// here from the viewer, never from the request (CLAUDE.md section 8, rule 7)
// `scope` (the Excel export of everyone): only the employees it covers
export async function listDirectory(viewer: CurrentUser, input: z.infer<typeof directoryInput>, scope?: DataScope) {
  const page = input?.page ?? 1
  const pageSize = input?.pageSize ?? 50
  const group = input?.group
  const ids = group === 'DEPARTMENT' ? await hodsService.listDepartmentIds(viewer.employeeId) : undefined
  const { rows, total } = await employeesRepository.listDirectory(
    {
      words: wordsOf(input?.search),
      companyIds: input?.companyIds,
      plantIds: input?.plantIds,
      departmentIds: input?.departmentIds,
      reportingManagerId: group === 'TEAM' ? viewer.employeeId : undefined,
      ids,
      scope,
    },
    { skip: (page - 1) * pageSize, take: pageSize },
  )
  return { items: rows.map(directoryCard), total, page, pageSize }
}

// The group reporting forest, independent of legal company, OUMIS, designation and functional manager.
// A missing manager is explicit; an invalid loop is detached for display only, never repaired in employee records.
export async function orgChart(_viewer: CurrentUser, input: z.infer<typeof orgChartInput>) {
  const rows = await employeesRepository.listOrganisationChart()
  const byId = new Map(rows.map((r) => [r.id, r]))
  const focusCode = input?.employeeCode ?? null
  if (focusCode && !rows.some((r) => r.employeeCode === focusCode)) throw notFound(focusCode)
  const cyclic = new Set<number>()
  const visited = new Set<number>()
  for (const row of rows) {
    const path: number[] = []
    const positions = new Map<number, number>()
    let id: number | null = row.id
    while (id !== null && byId.has(id) && !visited.has(id)) {
      const position = positions.get(id)
      if (position !== undefined) {
        for (const member of path.slice(position)) cyclic.add(member)
        break
      }
      positions.set(id, path.length)
      path.push(id)
      id = byId.get(id)!.reportingManagerId
    }
    for (const member of path) visited.add(member)
  }
  const parents = new Map(rows.map((r) => [r.id,
    !cyclic.has(r.id) && r.reportingManagerId !== null && byId.has(r.reportingManagerId) ? r.reportingManagerId : null,
  ]))
  const children = new Map<number, number>()
  const totals = new Map<number, number>()
  for (const row of rows) {
    const parent = parents.get(row.id)
    if (parent != null) children.set(parent, (children.get(parent) ?? 0) + 1)
  }
  // Bottom-up counts avoid recursive stack limits on long valid reporting chains.
  const remaining = new Map(children)
  const queue = rows.filter((r) => !children.has(r.id)).map((r) => r.id)
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index]!
    const parent = parents.get(id)
    if (parent == null) continue
    totals.set(parent, (totals.get(parent) ?? 0) + (totals.get(id) ?? 0) + 1)
    remaining.set(parent, remaining.get(parent)! - 1)
    if (remaining.get(parent) === 0) queue.push(parent)
  }
  return {
    focusCode,
    items: rows.map((row) => {
      const parent = parents.get(row.id)
      return {
        ...directoryCard(row),
        parentCode: parent == null ? null : byId.get(parent)!.employeeCode,
        issue: cyclic.has(row.id) ? 'REPORTING_LOOP' as const
          : row.reportingManagerId !== null && !byId.has(row.reportingManagerId) ? 'MANAGER_UNAVAILABLE' as const : null,
        directReports: children.get(row.id) ?? 0,
        totalReports: totals.get(row.id) ?? 0,
      }
    }),
  }
}

// The directory as Excel - only what the viewer's access covers (the user, 2026-11-24): their team or HOD department as on
// the page; "everyone" only with Employees View, limited to its data access (the page shows everyone, a file is not given)
export async function exportDirectory(viewer:CurrentUser,input:z.infer<typeof exportDirectoryInput>){
  if (!input?.group && !hasAccess(viewer.access, 'EMPLOYEES', 'READ')) {
    throw new ORPCError('FORBIDDEN', { message: 'Exporting everyone needs Employees View - export your team or department instead' })
  }
  const scope = input?.group ? undefined : scopeOf(viewer, 'EMPLOYEES', 'READ')
  const {items,total}=await listDirectory(viewer,{...input,page:1,pageSize:20_000},scope)
  if(total>items.length)throw new ORPCError('BAD_REQUEST',{message:'The directory exceeds 20,000 records. Narrow the filters and export again.'})
  return reportFile([reportSheet('Directory',items,[
    {header:'Employee code',text:true,value:r=>r.employeeCode},{header:'Name',value:r=>r.name},
    {header:'Designation',value:r=>r.designation},{header:'Company',value:r=>r.company.code},
    {header:'Plant',value:r=>r.plant.name},{header:'Department',value:r=>r.department?.name},
    {header:'Work location',value:r=>r.workLocation},{header:'Work email',value:r=>r.workEmail},
    {header:'Reporting manager code',text:true,value:r=>r.reportingManager?.employeeCode},
    {header:'Reporting manager',value:r=>r.reportingManager?.name},{header:'Joined',date:true,value:r=>r.dateOfJoining},
  ])],{title:'People directory',preparedBy:`${viewer.name} (${viewer.employeeCode})`,
    coverage:input?.group?'Basic work-directory fields only, for currently working colleagues of your team or HOD department, with the place/search filters of the directory, across all matching pages.':'Basic work-directory fields only, for currently working colleagues inside your Employees data access, with the place/search filters of the directory, across all matching pages.',
    filters:[{label:'Group',value:input?.group === 'TEAM' ? 'Reporting team' : input?.group === 'DEPARTMENT' ? 'HOD departments' : 'Everyone within Employee View scope'},{label:'Search',value:input?.search??'All'},
      {label:'Company',value: input?.companyIds?.length ? [...new Set(items.map(r => r.company.code))].join(', ') || 'No matching records' : 'All within scope'},
      {label:'Plant',value: input?.plantIds?.length ? [...new Set(items.map(r => r.plant.name))].join(', ') || 'No matching records' : 'All within scope'},
      {label:'Department',value: input?.departmentIds?.length ? [...new Set(items.map(r => r.department?.name).filter(Boolean))].join(', ') || 'No matching records' : 'All within scope'}],
  },'people-directory')
}

// Organisation board for the active role, plus the places the caller heads (2026-11-28).
export async function organisationBoard(viewer: CurrentUser, input: z.infer<typeof workforceOverviewInput>) {
  const people = await hodsService.hodPeopleOf(viewer.employeeId)
  return boardForViewer(viewer, input, people?.postIds ?? [], people ?? undefined)
}

// The same board as an Excel file - exactly what organisationBoard shows this caller
export async function exportOrganisationBoard(viewer: CurrentUser, input: z.infer<typeof organisationBoardInput>) {
  const board = await organisationBoard(viewer, input)
  if (board.level === 'NONE') throw new ORPCError('FORBIDDEN', { message: 'This role covers no company or department, and you head none' })
  return boardFile(board, {
    preparedBy: `${viewer.name} (${viewer.employeeCode})`,
    coverage: `People working now (active and on notice) in the companies or departments your active role covers, and the departments you head. Sales classification: ${input.salesGroup ? salesClassificationLabel(input.salesGroup) : 'All employees'}. Counts only.`,
    salesGroup: input.salesGroup,
  })
}

// Shared wording for workforce and payroll exports (including unclassified historical rows).
export function salesClassificationLabel(group: keyof typeof SALES_CLASSIFICATION_LABEL) {
  return SALES_CLASSIFICATION_LABEL[group]
}

// Human-readable report filters. Names come only from scoped matching rows; an empty selection never reveals an
// outside-scope master name or exposes database identifiers in the workbook.
function employeeExportFilters(input: z.infer<typeof exportEmployeesInput>, rows: Awaited<ReturnType<typeof employeesRepository.list>>['rows']) {
  const filters = [
    { label: 'Sales classification', value: input?.salesGroups?.length ? input.salesGroups.map(salesClassificationLabel).join(', ') : 'All employees' },
    { label: 'Status', value: input?.status === 'WORKING' ? 'Active and on notice' : input?.status ? STATUS_LABEL[input.status] : 'All statuses' },
    { label: 'Search', value: input?.search || 'All' },
    { label: 'Employment type', value: input?.employmentTypes?.map(k => EMPLOYMENT_TYPE_LABEL[k]).join(', ') || 'All' },
    { label: 'Workforce', value: input?.workforceCategories?.map(k => WORKFORCE_LABEL[k]).join(', ') || 'All' },
    { label: 'Joining type', value: input?.joiningTypes?.map(k => JOINING_TYPE_LABEL[k]).join(', ') || 'All' },
    { label: 'Sort', value: `${({ code: 'Employee code', name: 'Name', joined: 'Joining date', designation: 'Designation', department: 'Department', company: 'Company' } as const)[input?.sort ?? 'code']} (${input?.direction === 'desc' ? 'descending' : 'ascending'})` },
  ]
  for (const [key, label, field] of [['companyIds', 'Company', 'company'], ['plantIds', 'Plant', 'plant'], ['workLocationIds', 'Work location', 'workLocation'], ['departmentIds', 'Department', 'department'], ['designationIds', 'Designation', 'designation'], ['gradeIds', 'Grade', 'grade']] as const) {
    const ids = input?.[key]
    if (ids?.length) {
      const names = new Map(rows.flatMap(r => r[field] ? [[r[field].id, r[field].name] as const] : []))
      filters.push({ label, value: [...new Set(ids.map(id => names.get(id) ?? 'No matching records'))].join(', ') })
    }
  }
  if (input?.reportingManagerCode) filters.push({ label: 'Reporting manager', value: input.reportingManagerCode })
  if (input?.costCenterIds?.length) {
    const names = new Map(rows.flatMap((r) => (r.costCenter ? [[r.costCenter.id, `${r.costCenter.company.code} · ${r.costCenter.code} ${r.costCenter.name}`] as const] : [])))
    filters.push({ label: 'Cost centre', value: [...new Set(input.costCenterIds.map((id) => names.get(id) ?? 'No matching records'))].join(', ') })
  }
  if (input?.misCompanyIds?.length) {
    const names = new Map(
      rows.flatMap((r) => {
        const co = r.oumisPost?.plant.company ?? r.costCenter?.company ?? r.company
        return [[co.id, co.name] as const]
      }),
    )
    filters.push({ label: 'MIS company', value: [...new Set(input.misCompanyIds.map((id) => names.get(id) ?? 'No matching records'))].join(', ') })
  }
  if (input?.joinedFrom) filters.push({ label: 'Joined on or after', value: formatDate(input.joinedFrom) })
  if (input?.numbersPending) filters.push({ label: 'Statutory numbers', value: 'Pending within permitted IDs / bank scope' })
  return filters
}

// Internal probation workflow write. The caller owns the approved review and serializes the employee/cycle.
export async function applyProbationDates(employeeId: number, expectedDue: Date, outcome: 'CONFIRM' | 'EXTEND', effectiveFrom: Date, extendedUntil: Date | null, actorId: ActorId, tx: DbClient) {
  const current = await employeesRepository.findProbationDates(employeeId, tx)
  if (!current || current.confirmationDate || current.probationEndDate?.getTime() !== expectedDue.getTime() || current.status === 'EXITED' || stageOf(current) !== 'PROBATION') throw new ORPCError('CONFLICT', { message: 'The employee probation dates changed. Review the decision before applying it.' })
  checkEmploymentDates({ ...current, ...(outcome === 'CONFIRM' ? { confirmationDate: effectiveFrom } : { probationEndDate: extendedUntil }) })
  await employeesRepository.update(employeeId, outcome === 'CONFIRM' ? { confirmationDate: effectiveFrom } : { probationEndDate: extendedUntil }, actorId, tx)
  // the confirmed stage is reached: its planned pay is no longer ahead
  if (outcome === 'CONFIRM') await employeesRepository.deleteStagePay(employeeId, 'CONFIRMED', tx)
}

// --- Employment stages (approved by the user 2026-12-12) ---
// The planned pay of the stages still ahead, as saved (no viewer check: the caller checks Salary access first - the
// probation-reviews service shows it only with Salary View or the review's confidential part)
export function listStagePays(employeeId: number, db?: DbClient) {
  return employeesRepository.listStagePays(employeeId, db)
}
const STAGES_AHEAD: Record<EmploymentStage, ('PROBATION' | 'CONFIRMED')[]> = { TRAINEE: ['PROBATION', 'CONFIRMED'], PROBATION: ['CONFIRMED'], CONFIRMED: [] }
const STAGE_WORD: Record<EmploymentStage, string> = { TRAINEE: 'training', PROBATION: 'probation', CONFIRMED: 'confirmed' }
// The employee's stage, its dates and the planned pay ahead - one's own, or Employee · Salary View covering them
export async function stagePay(viewer: CurrentUser, employeeCode: string) {
  const employee = await getEmployeeForSalary(viewer, employeeCode)
  const dates = (await employeesRepository.findProbationDates(employee.id))!
  const rows = await employeesRepository.listStagePays(employee.id)
  const person = await lookupPeople(rows.map((r) => r.updatedById))
  return {
    stage: stageOf(dates),
    trainingEndDate: dates.trainingEndDate,
    probationStartDate: dates.probationStartDate,
    probationEndDate: dates.probationEndDate,
    confirmationDate: dates.confirmationDate,
    stagesAhead: STAGES_AHEAD[stageOf(dates)],
    stages: rows.map(({ updatedById, ...row }) => ({ ...row, updatedBy: person(updatedById) })),
    canChange: seesPart(viewer, employee, 'SALARY', 'WRITE') && employee.id !== viewer.employeeId && STAGES_AHEAD[stageOf(dates)].length > 0,
  }
}
// HR changes the planned pay ahead (Employee · Salary Edit covering them, never one's own): only stages still ahead, each
// at least the one before - the salary in force for the first; in the salary's currency. It only pre-fills the review.
export async function saveStagePay(viewer: CurrentUser, input: z.infer<typeof saveStagePayInput>) {
  const employee = await getEmployeeFor(viewer, input.employeeCode)
  assertPart(viewer, employee, 'SALARY', 'WRITE')
  if (employee.id === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Someone else changes your planned pay' })
  await prisma.$transaction(async (tx) => {
    const dates = (await employeesRepository.findProbationDates(employee.id, tx))!
    if (dates.status === 'EXITED') throw new ORPCError('CONFLICT', { message: 'The employee has left' })
    const stage = stageOf(dates)
    for (const s of input.stages) {
      if (!STAGES_AHEAD[stage].includes(s.stage)) throw new ORPCError('BAD_REQUEST', { message: `The ${STAGE_WORD[s.stage]} stage is not ahead - the employee is in ${STAGE_WORD[stage]}` })
    }
    const latest = (await employeesRepository.listSalaries(employee.id, tx))[0]
    let previous = { label: 'the salary in force', annualCtc: latest?.annualCtc ?? 0 }
    for (const ahead of ['PROBATION', 'CONFIRMED'] as const) {
      const row = input.stages.find((s) => s.stage === ahead)
      if (!row) continue
      if (row.annualCtc < previous.annualCtc) {
        throw new ORPCError('BAD_REQUEST', { message: `The ${STAGE_WORD[ahead]} pay (${row.annualCtc} a year) cannot be less than ${previous.label} (${previous.annualCtc} a year)` })
      }
      await salaryComponentsService.checkBreakup(row.lines, row.annualCtc)
      previous = { label: `the ${STAGE_WORD[ahead]} pay`, annualCtc: row.annualCtc }
    }
    const currency = latest?.currency ?? 'INR'
    await employeesRepository.replaceStagePays(employee.id, input.stages.map((s) => ({ ...s, currency })), viewer.employeeId, tx, true)
  })
  return stagePay(viewer, input.employeeCode)
}

// Trainee -> Probation -> Confirmed, read from the dates: a training end date and no probation start = Trainee; no
// confirmation date = Probation; else Confirmed. Each move is a review's decision (probation-reviews), never automatic.
export type EmploymentStage = 'TRAINEE' | 'PROBATION' | 'CONFIRMED'
export function stageOf(e: { trainingEndDate: Date | null; probationStartDate: Date | null; confirmationDate: Date | null }): EmploymentStage {
  if (e.confirmationDate) return 'CONFIRMED'
  if (e.trainingEndDate && !e.probationStartDate) return 'TRAINEE'
  return 'PROBATION'
}
// The first day of the stage someone is in (a review's new salary may go back as far as it - arrears)
export function stageStartOf(e: { dateOfJoining: Date; trainingEndDate: Date | null; probationStartDate: Date | null; confirmationDate: Date | null }) {
  const stage = stageOf(e)
  return stage === 'CONFIRMED' ? e.confirmationDate! : stage === 'PROBATION' ? (e.probationStartDate ?? e.dateOfJoining) : e.dateOfJoining
}

// An approved training review (the probation-reviews service checked the authority and locked the employee): MOVE
// (CONFIRM) - probation starts on `effectiveFrom`, ends on `probationEndDate`, and the employee becomes Permanent on the job
// timeline from that day; EXTEND - a new planned end of training, the planned probation end moved by as much.
export async function applyTrainingDates(
  employeeId: number,
  expectedDue: Date,
  outcome: 'CONFIRM' | 'EXTEND',
  dates: { effectiveFrom: Date; extendedUntil: Date | null; probationEndDate: Date | null },
  actorId: ActorId,
  tx: DbClient,
) {
  const current = await employeesRepository.findProbationDates(employeeId, tx)
  if (!current || stageOf(current) !== 'TRAINEE' || current.trainingEndDate?.getTime() !== expectedDue.getTime() || current.status === 'EXITED') {
    throw new ORPCError('CONFLICT', { message: "The employee's training dates changed. Review the decision before applying it." })
  }
  if (outcome === 'CONFIRM') {
    const next = { probationStartDate: dates.effectiveFrom, probationEndDate: dates.probationEndDate }
    checkEmploymentDates({ ...current, ...next })
    await employeesRepository.update(employeeId, next, actorId, tx)
    await jobHistoryService.applyEmploymentType(employeeId, 'PERMANENT', dates.effectiveFrom, 'Moved from training into probation (training review)', actorId, tx)
    await employeesRepository.deleteStagePay(employeeId, 'PROBATION', tx)
    return
  }
  const shift = dates.extendedUntil!.getTime() - expectedDue.getTime()
  const next = { trainingEndDate: dates.extendedUntil, probationEndDate: current.probationEndDate && new Date(current.probationEndDate.getTime() + shift) }
  checkEmploymentDates({ ...current, ...next })
  await employeesRepository.update(employeeId, next, actorId, tx)
}

// Internal exit approval boundary. The calling lifecycle feature owns authority and subject locking.
export async function applyExitNotice(employeeId: number, companyId: number, lwd: Date, actorId: ActorId, tx: DbClient) {
  if (!(await employeesRepository.applyExitNotice(employeeId, companyId, lwd, actorId, tx)).count) throw new ORPCError('CONFLICT', { message: 'Employment changed while approving the exit. Review the case.' })
}

export async function closeExitEmployment(id: number, lwd: Date, actorId: ActorId, tx: DbClient) {
  const p = await employeesRepository.findSummaryById(id, tx)
  if (!p || p.dateOfLeaving?.getTime() !== lwd.getTime() || !['ON_NOTICE', 'EXITED'].includes(p.status)) throw new ORPCError('CONFLICT', { message: 'Employment no longer matches the approved exit date' })
  await hodsService.closeForExit(id, lwd, actorId, tx)
  await employeesRepository.closeExitEmployment(id, lwd, actorId, tx)
}

// Arrears decided later (kind ARREARS job change, the user 2026-12-12): the salary from `from` starts on `to` instead -
// inside the job-changes service's transaction, after it checked the authority and the rules (never before the salary
// before it). CONFLICT when that salary is no longer there.
export async function moveSalaryStart(employeeId: number, from: Date, to: Date, actorId: ActorId, tx: DbClient) {
  const result = await employeesRepository.moveSalaryStart(employeeId, from, to, actorId, tx)
  if (result.count !== 1) throw new ORPCError('CONFLICT', { message: `The salary from ${formatDate(from)} changed - review the request` })
}

// --- A training move's PF (employment stages, the user 2026-12-12) ---
// The PF details in force and the Form 11 facts (no viewer check: the probation-reviews service checked the review's
// scope - the UAN it shows only with IDs, bank & statutory View)
export function pfFactsOf(employeeId: number, db?: DbClient) {
  return employeesRepository.findPfFacts(employeeId, db)
}
// A UAN another employee already has - CONFLICT naming them (as updateStatutoryNumbers)
export async function assertUanFree(employeeId: number, uan: string, db?: DbClient) {
  const owner = await employeesRepository.findStatutoryNumberOwner({ uan }, db)
  if (owner && owner.employeeId !== employeeId) throw new ORPCError('CONFLICT', { message: `This UAN already belongs to employee ${owner.employee.employeeCode}` })
}
// An approved training move's PF, applied with the move (the probation-reviews service locked the employee): PF on from
// the move, the EPS decision, the UAN when known - a different UAN already recorded is never overwritten
export async function applyPfFromMove(employeeId: number, pf: { uan: string | null; epsMember: boolean }, actorId: ActorId, tx: DbClient) {
  const facts = await employeesRepository.findPfFacts(employeeId, tx)
  if (pf.uan && facts?.statutory?.uan && facts.statutory.uan !== pf.uan) {
    throw new ORPCError('CONFLICT', { message: `The employee already has UAN ${facts.statutory.uan} - correct the proposal or the PF & ESIC details` })
  }
  if (pf.uan) await assertUanFree(employeeId, pf.uan, tx)
  await employeesRepository.setPfFromMove(employeeId, pf, actorId, tx)
}
