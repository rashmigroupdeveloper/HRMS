import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { beforeAll, describe, expect, it } from 'vitest'
import * as statutoryService from '../src/modules/payroll/statutory/statutory.service.js'

// B1, the Labour Codes' wage rule (approved by the user 2026-12-10): the least share of wages is a dated figure on Statutory
// settings - MADE UP here (60%, from 2190, a year no other test file uses), never the real one. A warning, never a block.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const day = (text: string) => new Date(`${text}T00:00:00.000Z`)
const tag = Date.now().toString(36)
let basic: number
let allowance: number
let unclassified: number
const lines = (wages: number, outside: number, extra?: number) => [
  { salaryComponentId: basic, monthlyAmount: wages },
  { salaryComponentId: allowance, monthlyAmount: outside },
  ...(extra ? [{ salaryComponentId: unclassified, monthlyAmount: extra }] : []),
]

beforeAll(async () => {
  const component = (name: string, wageClassification: 'WAGE' | 'ADD_BACK' | null) =>
    prisma.salaryComponent.create({ data: { name: `${name} ${tag}`, kind: 'EARNING', displayOrder: 900, wageClassification, ...by }, select: { id: true } })
  basic = (await component('Wage rule basic', 'WAGE')).id
  allowance = (await component('Wage rule allowance', 'ADD_BACK')).id
  unclassified = (await component('Wage rule unclassified', null)).id
  const effectiveFrom = day('2190-01-01')
  await prisma.statutoryRate.upsert({
    where: { parameter_effectiveFrom: { parameter: 'WAGES_MIN_SHARE', effectiveFrom } },
    create: { parameter: 'WAGES_MIN_SHARE', effectiveFrom, value: 60, reference: 'made up for tests', ...by },
    update: { value: 60, ...by },
  })
})

describe('the wage rule (B1)', () => {
  it('checks a salary breakup by the share in force on the day', async () => {
    // wages 1,000 of a whole 2,000: below 60% - the rule makes the wages 1,200
    expect(await statutoryService.checkWages({ on: day('2190-06-01'), lines: lines(1000, 1000) })).toMatchObject({ share: 60, above: true, wages: 1000, outside: 1000, whole: 2000, codeWages: 1200, unclassified: [] })
    // wages 1,500 of 2,000: 75%, within the rule
    expect(await statutoryService.checkWages({ on: day('2190-06-01'), lines: lines(1500, 500) })).toMatchObject({ share: 60, above: false, codeWages: 1500 })
    // no figure in force that day: nothing is said
    expect(await statutoryService.checkWages({ on: day('2000-01-01'), lines: lines(1000, 1000) })).toMatchObject({ share: null, above: false, codeWages: null })
    // an earning HR has not classified: named, and nothing is said about the rest
    expect(await statutoryService.checkWages({ on: day('2190-06-01'), lines: lines(1000, 1000, 100) })).toMatchObject({ above: false, unclassified: [`Wage rule unclassified ${tag}`] })
  })

  it('is what the employees module asks for the opening salaries sheet (payroll registers it)', async () => {
    expect(await employeesService.checkWagesOf([
      { on: day('2190-06-01'), lines: lines(1000, 1000) },
      { on: day('2190-06-01'), lines: lines(1500, 500) },
      { on: day('2000-01-01'), lines: lines(1000, 1000) },
    ])).toMatchObject([{ share: 60, above: true }, { share: 60, above: false }, { share: null, above: false }])
  })
})
