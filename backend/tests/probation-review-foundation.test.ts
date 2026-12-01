import { afterAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'

afterAll(() => prisma.$disconnect())
it('keeps each employee/due-date cycle unique, audited and separate from current salary', async () => {
  const company = await createCompany(), plant = await createPlant(company.id)
  const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
  const manager = await createEmployee({ companyId: company.id, plantId: plant.id })
  const data = { employeeId: employee.id, managerId: manager.id, dueDate: new Date('2027-01-15'), createdById: 0, updatedById: 0 }
  const review = await prisma.probationReview.create({ data, select: { id: true, annualCtc: true, appliedAt: true, reminder30QueuedAt: true } })
  expect(review).toMatchObject({ annualCtc: null, appliedAt: null, reminder30QueuedAt: null })
  await expect(prisma.probationReview.create({ data, select: { id: true } })).rejects.toMatchObject({ code: 'P2002' })
  await prisma.probationReview.update({ where: { id: review.id }, data: { proposedOutcome: 'CONFIRM', annualCtc: 120000, currency: 'INR', updatedById: 0 } })
  expect(await prisma.employeeSalary.count({ where: { employeeId: employee.id } })).toBe(0)
  expect(await prisma.auditLog.count({ where: { model: 'ProbationReview', recordId: review.id } })).toBeGreaterThan(0)
  // A later extension cycle retains the original record rather than replacing its evaluation/history.
  await expect(prisma.probationReview.create({ data: { ...data, dueDate: new Date('2027-04-15') }, select: { id: true } })).resolves.toBeDefined()
})
