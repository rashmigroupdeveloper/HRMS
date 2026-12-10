// Makes a database usable by a first super admin, even one built from the schema alone (`prisma db push` on the server,
// 2026-12-10, which has none of the migrations' data):
//   1. the built-in "Super Admin" role, if there is none;
//   2. a place for the employee - company DEMO, plant HO, department HR (the same as create-role-employees);
//   3. an employee "Super Admin" (work e-mail super-admin@demo.example) with a login holding that role.
//
//   npm run create-super-admin -w backend [-- --password <password>]
//
// The password is Test@123456 unless --password is given. It is temporary: it must be changed at the first sign-in.
// Safe to run again: whatever exists is kept; an existing super-admin@demo.example login gets the password again.
// Sign in with the employee code it prints. Then add the real companies, people and roles on the pages.
import { SYSTEM_ACTOR } from '#core/db/prisma'
import { accountsService } from '#modules/accounts'
import { employeesService } from '#modules/employees'
import { companiesService, departmentsService, plantsService } from '#modules/organization'
import { today } from '#shared/utils/dates'

const args = process.argv.slice(2)
const passwordAt = args.indexOf('--password')
const PASSWORD = passwordAt === -1 ? 'Test@123456' : args[passwordAt + 1]?.trim()
const EMAIL = 'super-admin@demo.example'
// the place of scripts/create-role-employees.ts - change both together
const COMPANY_CODE = 'DEMO'
const PLANT_CODE = 'HO'
const DEPARTMENT_CODE = 'HR'

if (!PASSWORD) {
  console.error('Usage: npm run create-super-admin -w backend [-- --password <password>]')
  process.exit(1)
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

async function place() {
  let company = (await companiesService.listCompanies(true)).find((c) => same(c.code, COMPANY_CODE))
  if (!company) {
    company = await companiesService.createCompany(
      {
        code: COMPANY_CODE,
        name: 'Demo Company',
        ecodePrefix: COMPANY_CODE,
        nextEmployeeNumber: 1,
        isIndiaPayroll: true,
        address: '1 Demo Street, Kolkata',
        postalCode: '700001',
        countryCode: 'IN',
        region: 'West Bengal',
        pfEstablishmentCode: 'WBCAL0012345',
        esicEmployerCode: '31000123450000001',
      },
      SYSTEM_ACTOR,
    )
    console.log(`Company ${company.code} ${company.name} added`)
  }
  let plant = (await plantsService.listPlants({ companyId: company.id, includeInactive: true })).find((p) => same(p.plantCode, PLANT_CODE))
  if (!plant) {
    plant = await plantsService.createPlant(
      { companyId: company.id, plantCode: PLANT_CODE, name: 'Head Office', address: '1 Demo Street, Kolkata', postalCode: '700001', countryCode: 'IN', region: 'West Bengal' },
      SYSTEM_ACTOR,
    )
    console.log(`Plant ${plant.plantCode} ${plant.name} added`)
  }
  let department = (await departmentsService.listDepartments(true)).find((d) => same(d.code, DEPARTMENT_CODE))
  if (!department) {
    department = await departmentsService.createDepartment({ code: DEPARTMENT_CODE, name: 'Human Resources' }, SYSTEM_ACTOR)
    console.log(`Department ${department.code} ${department.name} added`)
  }
  await plantsService.addPlantDepartments(plant.id, [department.id], SYSTEM_ACTOR)
  return { companyId: company.id, plantId: plant.id, departmentId: department.id }
}

try {
  const { role, created } = await accountsService.ensureSuperAdminRole()
  console.log(created ? `Role "${role.name}" added` : `Role "${role.name}" already there`)

  let employeeCode = (await employeesService.findSummaryByLogin(EMAIL))?.employeeCode
  if (!employeeCode) {
    const where = await place()
    const employee = await employeesService.createEmployee(
      {
        joiningType: 'REGULAR',
        employmentType: 'PERMANENT',
        workforceCategory: 'WHITE_COLLAR',
        dateOfJoining: today(),
        status: 'ACTIVE',
        firstName: 'Super',
        lastName: 'Admin',
        workEmail: EMAIL,
        ...where,
      },
      SYSTEM_ACTOR,
    )
    employeeCode = employee.employeeCode
    console.log(`Employee ${employeeCode} added`)
  }

  const login = await accountsService.setPassword(employeeCode, PASSWORD, role.name)
  console.log(`Login: ${login.employeeCode} (${login.name}), roles: ${login.roles.join(', ')}`)
  console.log(`Password: ${PASSWORD}  (temporary - must be changed at the first sign-in)`)
  console.log('Sign in with the employee code above, then pick "Super Admin" in the account menu.')
  process.exit(0)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
