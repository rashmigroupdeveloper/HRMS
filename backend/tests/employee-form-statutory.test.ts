import { prisma } from '#core/db/prisma'
import { expect, it } from 'vitest'
import * as formService from '../src/modules/employees/form/form.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { userWith } from './helpers/users.js'

// Found while filling test data (2026-12-09): the PF / ESIC answers of an employee with none yet failed with a server
// error when "relative for EPF" was left out - the column is never empty.
it('saves the PF / ESIC answers without the EPF relative: father the first time, then as saved', async () => {
  const company = await createCompany()
  const plant = await createPlant(company.id)
  const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
  const hr = userWith(await createEmployee({ companyId: company.id, plantId: plant.id }), [], { isSuperAdmin: true })
  const relative = () => prisma.employeeStatutory.findUnique({ where: { employeeId: employee.id }, select: { epfRelative: true, pfApplicable: true } })

  await formService.saveForm(hr, { employeeCode: employee.employeeCode, statutory: { pfApplicable: true, esicApplicable: false } })
  expect(await relative()).toEqual({ epfRelative: 'FATHER', pfApplicable: true })

  await formService.saveForm(hr, { employeeCode: employee.employeeCode, statutory: { pfApplicable: true, epfRelative: 'SPOUSE', esicApplicable: false } })
  await formService.saveForm(hr, { employeeCode: employee.employeeCode, statutory: { pfApplicable: false, esicApplicable: false } })
  expect(await relative()).toEqual({ epfRelative: 'SPOUSE', pfApplicable: false })
})
