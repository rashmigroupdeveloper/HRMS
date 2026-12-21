import { movementsRouter } from './movements/movements.router.js'
import { probationRouter } from './probation/probation.router.js'
import { accessAllProcedure, accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { employeeDocumentsRouter } from './documents/documents.router.js'
import {
  addEmployeeInput,
  bulkUpdateMisInput,
  directoryInput,
  exportDirectoryInput,
  orgChartInput,
  organisationBoardInput,
  workforceOverviewInput,
  exportEmployeesInput,
  getEmployeeByCodeInput,
  revealNumberInput,
  listEmployeesInput,
  salaryHistoryInput,
  saveStagePayInput,
  searchEmployeesInput,
  updateEmployeeInput,
  updateOnboardingChecklistInput,
  recordMedicalReportInput,
  updateStatutoryNumbersInput,
} from './employees.schema.js'
import { employeeFormRouter } from './form/form.router.js'
import { hodsRouter } from './hods/hods.router.js'
import { jobHistoryRouter } from './job-history/job-history.router.js'
import { layoffsRouter } from './layoffs/layoffs.router.js'
import { employeeImportsRouter } from './imports/imports.router.js'
import { openingSalariesRouter } from './opening-salaries/opening-salaries.router.js'
import { profileRequestsRouter } from './profile-requests/profile-requests.router.js'
import { salariesRouter } from './salaries/salaries.router.js'
import * as employeesService from './employees.service.js'

// Routes + controller layer: auth, input validation -> service -> result. No business logic here.
export const employeesRouter = {
  exportDirectory: authedProcedure.input(exportDirectoryInput).handler(({input,context})=>employeesService.exportDirectory(context.user,input)),
  // The employee directory: search + filters, one page at a time.
  list: accessProcedure('EMPLOYEES', 'READ')
    .input(listEmployeesInput)
    .handler(({ input, context }) => employeesService.listEmployees(input, context.user)),
  // People pickers: employees who have not left, by code or name, across the whole group (code, name, designation,
  // company only).
  search: accessProcedure('EMPLOYEES', 'READ')
    .input(searchEmployeesInput)
    .handler(({ input }) => employeesService.searchPeople(input)),
  // The company directory (2026-11-21): any logged-in employee - everyone working now in every company, basic fields only.
  directory: authedProcedure.input(directoryInput).handler(({ input, context }) => employeesService.listDirectory(context.user, input)),
  // The whole group reporting chart across companies; optional employee focus, basic directory fields only.
  orgChart: authedProcedure.input(orgChartInput).handler(({ input, context }) => employeesService.orgChart(context.user, input)),
  // Company cards, or one company's departments, for the active role; an HOD without that access gets their departments.
  organisationBoard: authedProcedure.input(workforceOverviewInput).handler(({ input, context }) => employeesService.organisationBoard(context.user, input)),
  // The same board as an Excel file.
  exportOrganisationBoard: authedProcedure.input(organisationBoardInput).handler(({ input, context }) => employeesService.exportOrganisationBoard(context.user, input)),
  // The directory (same filters) as an Excel file.
  export: accessProcedure('EMPLOYEES', 'READ')
    .input(exportEmployeesInput)
    .handler(({ input, context }) => employeesService.exportEmployees(input, context.user)),
  // "Add employee": HR adds an employee directly, without onboarding; the code is the next of the company's series.
  create: accessProcedure('EMPLOYEES', 'WRITE')
    .input(addEmployeeInput)
    .handler(({ input, context }) => employeesService.addEmployee(input, context.user)),
  // "Edit details": the core details of an employee (job, placement, reporting manager, contact).
  update: accessProcedure('EMPLOYEES', 'WRITE')
    .input(updateEmployeeInput)
    .handler(({ input, context }) => employeesService.updateEmployee(input, context.user)),
  // Bulk update Cost Centre & OUMIS working placement across selected employees (billing company unchanged).
  bulkUpdateMis: accessProcedure('EMPLOYEES', 'WRITE')
    .input(bulkUpdateMisInput)
    .handler(({ input, context }) => employeesService.bulkUpdateMis(input, context.user)),
  // One employee's profile by employee code, e.g. "RML035384" (case-insensitive).
  // Own record: any logged-in employee; anyone else's: EMPLOYEES READ covering where they are (checked in the service).
  getByCode: authedProcedure
    .input(getEmployeeByCodeInput)
    .handler(({ input, context }) => employeesService.getByCodeFor(context.user, input.employeeCode)),
  // Explicit single-number reveal; the normal profile always stays masked.
  revealNumber: authedProcedure.input(revealNumberInput).handler(({ input, context }) => {
    context.resHeaders?.set('Cache-Control', 'no-store')
    return employeesService.revealNumber(context.user, input)
  }),
  // HR records the PF / ESIC numbers given after joining (UAN, PF member number, ESIC IP number).
  updateStatutoryNumbers: accessAllProcedure(['EMPLOYEES', 'READ'], ['EMPLOYEE_IDS_BANK', 'WRITE'])
    .input(updateStatutoryNumbersInput)
    .handler(({ input, context }) => employeesService.updateStatutoryNumbers(input, context.user)),
  // HR's "For HR / Office Use Only" checklist after joining: payroll updated, ID card / access, induction date.
  // the doctor's pre-employment medical report when it comes after joining (2026-12-14)
  recordMedicalReport: accessAllProcedure(['EMPLOYEES', 'READ'], ['MEDICAL', 'WRITE'])
    .input(recordMedicalReportInput)
    .handler(({ input, context }) => employeesService.recordMedicalReport(input, context.user)),
  updateOnboardingChecklist: accessProcedure('EMPLOYEES', 'WRITE')
    .input(updateOnboardingChecklistInput)
    .handler(({ input, context }) => employeesService.updateOnboardingChecklist(input, context.user)),
  // the employee's salaries from each day (own record, or Employee · Salary View covering them - 2026-11-20)
  salaryHistory: authedProcedure.input(salaryHistoryInput).handler(({ input, context }) => employeesService.salaryHistory(context.user, input.employeeCode)),
  // the employment stage and the planned pay of the stages ahead (2026-12-12): own record, or Employee · Salary View
  stagePay: authedProcedure.input(salaryHistoryInput).handler(({ input, context }) => employeesService.stagePay(context.user, input.employeeCode)),
  // HR changes the planned pay ahead: Employee · Salary Edit covering them (checked in the service), never one's own
  saveStagePay: authedProcedure.input(saveStagePayInput).handler(({ input, context }) => employeesService.saveStagePay(context.user, input)),
  documents: employeeDocumentsRouter,
  layoffs: layoffsRouter,
  jobHistory: jobHistoryRouter,
  imports: employeeImportsRouter,
  openingSalaries: openingSalariesRouter,
  // the Salaries page's list of everyone's current salary (the user, 2026-12-19)
  salaries: salariesRouter,
  movements: movementsRouter,
  probation: probationRouter,
  // HR edits the employee's records (the joining form's sections) after joining
  form: employeeFormRouter,
  // Employee self-service change requests for family members & nominees / Gratuity Form F (2026-11-30)
  profileRequests: profileRequestsRouter,
  // HOD posts and appointments, the employees' HOD, the gap list and an HOD's "My department" (BACKLOG 3e)
  hods: hodsRouter,
}
