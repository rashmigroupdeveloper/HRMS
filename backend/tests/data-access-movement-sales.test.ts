import { afterAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { readFirstSheet } from '#core/excel/workbook'
import * as movements from '../src/modules/employees/movements/movements.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

afterAll(() => prisma.$disconnect())
it('filters movement rows, totals and workbook within Directory scope, keeping unknown separate', async () => {
  const a = await createCompany(), b = await createCompany()
  const pa = await createPlant(a.id), pb = await createPlant(b.id)
  const sales = await createEmployee({companyId:a.id,plantId:pa.id})
  const unknown = await createEmployee({companyId:a.id,plantId:pa.id})
  const outside = await createEmployee({companyId:b.id,plantId:pb.id})
  await prisma.employee.updateMany({where:{id:{in:[sales.id,outside.id]}},data:{salesClassification:'SALES',updatedById:0}})
  const viewer = userWith(sales,[{access:{EMPLOYEES:'READ'},rows:[row(a.id,null,null)]}])
  const dates = {from:new Date('2026-01-01'),to:new Date('2026-01-31'),kind:'JOINER' as const}
  for(const [salesGroup,code] of [['SALES',sales.employeeCode],['NONE',unknown.employeeCode]] as const){
    const input={...dates,salesGroup}
    const report=await movements.listMovements(viewer,{...input,page:1,pageSize:25})
    expect(report.items.map(p=>p.employeeCode)).toEqual([code])
    expect(report.summary.joiners).toBe(1)
    const sheet=await readFirstSheet(new Uint8Array(await(await movements.exportMovements(viewer,input)).arrayBuffer()))
    expect(sheet.rows.map(r=>r.values['Employee code'])).toEqual([code])
  }
  expect((await movements.listMovements(viewer,{...dates,salesGroup:'SALES',companyIds:[b.id],page:1,pageSize:25})).total).toBe(0)
})
