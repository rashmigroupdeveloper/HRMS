import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { assetsService } from '#modules/assets'
import { employeesService } from '#modules/employees'
import { joiningTasksSchemas, joiningTasksService } from '#modules/joining-tasks'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// A joining task's team is a role with "Joining tasks: Edit"; the task goes to a holder of that role whose data access
// covers the new employee; at joining every task needs a person, or HR ticks "No joining tasks" (the user, 2026-11-20).
describe('joining task teams', () => {
  const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
  const run = Math.random().toString(36).slice(2, 7).toUpperCase()
  let companyA: number
  let plantA: number
  let companyB: number
  let itRole: number
  let otherRole: number
  let itA: { id: number; employeeCode: string }
  let itB: { id: number; employeeCode: string }
  let other: { id: number; employeeCode: string }
  const joiner = () => ({ dateOfJoining: new Date(Date.UTC(2027, 0, 4)), joiningType: 'REGULAR' as const, companyId: companyA, plantId: plantA, departmentId: null })

  beforeAll(async () => {
    // task types are one list for every company: start from none (earlier runs leave theirs active)
    await prisma.joiningTaskType.updateMany({ where: { isActive: true }, data: { isActive: false, updatedById: SYSTEM_ACTOR } })
    companyA = (await createCompany()).id
    plantA = (await createPlant(companyA)).id
    companyB = (await createCompany()).id
    const plantB = (await createPlant(companyB)).id
    itRole = (await createRole({ JOINING_TASKS: 'WRITE' })).id
    otherRole = (await createRole({ JOINING_TASKS: 'WRITE' })).id
    itA = await createEmployee({ companyId: companyA, plantId: plantA })
    itB = await createEmployee({ companyId: companyB, plantId: plantB })
    other = await createEmployee({ companyId: companyA, plantId: plantA })
    // the IT person of company A, the IT person limited to company B, and someone of another team covering A
    await giveLogin(itA.id, [{ roleId: itRole, companyId: companyA }])
    await giveLogin(itB.id, [{ roleId: itRole, companyId: companyB }])
    await giveLogin(other.id, [{ roleId: otherRole, companyId: companyA }])
  })
  afterAll(async () => {
    await prisma.joiningTaskType.updateMany({ where: { name: { startsWith: `Test task ${run}` } }, data: { isActive: false, updatedById: SYSTEM_ACTOR } })
    await prisma.$disconnect()
  })

  it('shows the task types only with "Joining task types" - and the active ones to HR completing a joining', async () => {
    const doer = userWith(itA, [{ access: { JOINING_TASKS: 'WRITE' }, rows: [] }])
    await expect(joiningTasksService.listTaskTypes(doer)).rejects.toThrow()
    // Onboarding View alone: no longer (its own area since 2026-11-21)
    const onboardingView = userWith(other, [{ access: { ONBOARDING: 'READ' }, rows: [] }])
    await expect(joiningTasksService.listTaskTypes(onboardingView)).rejects.toThrow()
    const keeper = userWith(other, [{ access: { JOINING_TASK_TYPES: 'READ' }, rows: [] }])
    await expect(joiningTasksService.listTaskTypes(keeper, true)).resolves.toBeInstanceOf(Array)
    // HR completing a joining: the active ones, never the retired
    const retired = await joiningTasksService.createTaskType({ name: `Test task ${run} retired`, roleId: itRole, dueDays: 0, joiningTypes: [] }, admin)
    await joiningTasksService.updateTaskType({ id: retired.id, isActive: false }, admin)
    const hr = userWith(other, [{ access: { ONBOARDING: 'WRITE' }, rows: [] }])
    expect((await joiningTasksService.listTaskTypes(hr, true)).some((t) => t.id === retired.id)).toBe(false)
    expect((await joiningTasksService.listTaskTypes(keeper, true)).some((t) => t.id === retired.id)).toBe(true)
    // changing the list: "Joining task types: Edit" for all companies - Onboarding Edit is not enough
    await expect(joiningTasksService.updateTaskType({ id: retired.id, isActive: false }, userWith(other, [{ access: { ONBOARDING: 'WRITE' }, rows: [{ companyId: null, plantId: null, departmentId: null, level: 'WRITE' }] }]))).rejects.toThrow()
    const allCompanies = [{ companyId: null, plantId: null, departmentId: null, level: 'WRITE' as const }]
    await expect(joiningTasksService.updateTaskType({ id: retired.id, isActive: false }, userWith(other, [{ access: { JOINING_TASK_TYPES: 'WRITE' }, rows: allCompanies }]))).resolves.toMatchObject({ isActive: false })
    // ...and for one company only it is not enough either (the list is shared)
    await expect(joiningTasksService.updateTaskType({ id: retired.id, isActive: false }, userWith(other, [{ access: { JOINING_TASK_TYPES: 'WRITE' }, rows: [{ ...allCompanies[0]!, companyId: companyA }] }]))).rejects.toThrow()
  })

  it('needs "No joining tasks" ticked when no task applies', async () => {
    await expect(joiningTasksService.planJoiningTasks(joiner(), [], false)).rejects.toThrow('No joining tasks')
    await expect(joiningTasksService.planJoiningTasks(joiner(), [], true)).resolves.toEqual([])
  })

  it('takes only a role with "Joining tasks: Edit" as the team, and a holder of it as the default person', async () => {
    const noTasksRole = (await createRole({ EMPLOYEES: 'READ' })).id
    const base = { name: `Test task ${run} e-mail`, dueDays: 0, joiningTypes: [] }
    await expect(joiningTasksService.createTaskType({ ...base, roleId: noTasksRole }, admin)).rejects.toThrow('Joining tasks: Edit')
    await expect(joiningTasksService.createTaskType({ ...base, roleId: itRole, defaultAssigneeCode: other.employeeCode }, admin)).rejects.toThrow('role')
    const type = await joiningTasksService.createTaskType({ ...base, roleId: itRole }, admin)
    expect(type).toMatchObject({ team: expect.stringContaining('Test role'), defaultAssignee: null })
  })

  it('gives every task to a holder of its role covering the employee - never someone outside their data access', async () => {
    // the type made above has no default person: HR must pick one
    await expect(joiningTasksService.planJoiningTasks(joiner(), [], false)).rejects.toThrow('pick who does it')
    await expect(joiningTasksService.planJoiningTasks(joiner(), [], true)).rejects.toThrow('has joining tasks')
    const type = (await joiningTasksService.listTaskTypes(admin)).find((t) => t.name === `Test task ${run} e-mail`)!
    // company A's people of the IT role: only itA (itB's data access is company B)
    const teams = await joiningTasksService.listTeams({ companyId: companyA, plantId: plantA, departmentId: null })
    expect(teams.find((t) => t.id === itRole)?.people.map((p) => p.employeeCode)).toEqual([itA.employeeCode])
    await expect(joiningTasksService.planJoiningTasks(joiner(), [{ taskTypeId: type.id, assigneeCode: itB.employeeCode }], false)).rejects.toThrow('cannot be given')
    await expect(joiningTasksService.planJoiningTasks(joiner(), [{ taskTypeId: type.id, assigneeCode: other.employeeCode }], false)).rejects.toThrow('cannot be given')
    const plan = await joiningTasksService.planJoiningTasks(joiner(), [{ taskTypeId: type.id, assigneeCode: itA.employeeCode }], false)
    expect(plan.map((p) => p.assignedToId)).toEqual([itA.id])
  })

  it('leaves out the tasks HR unticked - unticking all of them is allowed', async () => {
    const type = (await joiningTasksService.listTaskTypes(admin)).find((t) => t.name === `Test task ${run} e-mail`)!
    // the only task type unticked: no task, no person needed, no "No joining tasks" tick needed
    await expect(joiningTasksService.planJoiningTasks(joiner(), [], false, [type.id])).resolves.toEqual([])
    // an id that is not one of the joining type's tasks
    await expect(joiningTasksService.planJoiningTasks(joiner(), [], false, [999_999_999])).rejects.toThrow('not one of')
  })

  it("reassigns a task only to someone of the task's team", async () => {
    const type = (await joiningTasksService.listTaskTypes(admin)).find((t) => t.name === `Test task ${run} e-mail`)!
    const employee = await createEmployee({ companyId: companyA, plantId: plantA })
    const plan = await joiningTasksService.planJoiningTasks(joiner(), [{ taskTypeId: type.id, assigneeCode: itA.employeeCode }], false)
    await joiningTasksService.createPlannedTasks(employee.id, joiner().dateOfJoining, plan, SYSTEM_ACTOR)
    const [task] = await joiningTasksService.listForEmployee(admin, employee.employeeCode)
    expect(task).toMatchObject({ team: type.team, roleId: itRole })
    await expect(joiningTasksService.assignTask({ id: task!.id, assigneeCode: other.employeeCode }, admin)).rejects.toThrow('cannot be given')
    await expect(joiningTasksService.assignTask({ id: task!.id, assigneeCode: itB.employeeCode }, admin)).rejects.toThrow('cannot be given')
  })

  it('keeps the note when "done" is undone, and again when it is marked done without a new one', async () => {
    const type = (await joiningTasksService.listTaskTypes(admin)).find((t) => t.name === `Test task ${run} e-mail`)!
    const employee = await createEmployee({ companyId: companyA, plantId: plantA })
    const plan = await joiningTasksService.planJoiningTasks(joiner(), [{ taskTypeId: type.id, assigneeCode: itA.employeeCode }], false)
    await joiningTasksService.createPlannedTasks(employee.id, joiner().dateOfJoining, plan, SYSTEM_ACTOR)
    const [task] = await joiningTasksService.listForEmployee(admin, employee.employeeCode)
    await joiningTasksService.completeTask({ id: task!.id, note: 'Laptop serial ABC123' }, admin)
    expect(await joiningTasksService.reopenTask(task!.id, admin)).toMatchObject({ doneAt: null, note: 'Laptop serial ABC123' })
    expect(await joiningTasksService.completeTask({ id: task!.id }, admin)).toMatchObject({ note: 'Laptop serial ABC123' })
    await joiningTasksService.reopenTask(task!.id, admin)
    expect(await joiningTasksService.completeTask({ id: task!.id, note: null }, admin)).toMatchObject({ note: null })
  })

  // --- Tasks with details (the user, 2026-12-17): what "done" records, and "not needed" ---

  // One task of this type for a new employee of company A, given to this person (every other task unticked)
  async function taskFor(typeId: number, assigneeCode: string) {
    const employee = await createEmployee({ companyId: companyA, plantId: plantA })
    const others = (await joiningTasksService.listTaskTypes(admin)).filter((t) => t.id !== typeId && (!t.joiningTypes.length || t.joiningTypes.includes('REGULAR')))
    const plan = await joiningTasksService.planJoiningTasks(joiner(), [{ taskTypeId: typeId, assigneeCode }], false, others.map((t) => t.id))
    await joiningTasksService.createPlannedTasks(employee.id, joiner().dateOfJoining, plan, SYSTEM_ACTOR)
    const [task] = await joiningTasksService.listForEmployee(admin, employee.employeeCode)
    return { employee, task: task! }
  }
  // the IT person of company A, signed in: "Joining tasks: Edit" for company A and nothing else
  const doer = () => userWith(itA, [{ access: { JOINING_TASKS: 'WRITE' }, rows: [row(companyA, null, null)] }])

  it('saves the work e-mail from its task - the first one only, lower case, never another employee\'s, and only through the task', async () => {
    const type = await joiningTasksService.createTaskType({ name: `Test task ${run} work e-mail`, roleId: itRole, dueDays: 0, joiningTypes: [], kind: 'WORK_EMAIL' }, admin)
    expect(type).toMatchObject({ kind: 'WORK_EMAIL', assetCategories: [] })
    const first = await taskFor(type.id, itA.employeeCode)
    expect(first.task).toMatchObject({ kind: 'WORK_EMAIL', workEmail: null })
    // the address is what the task records: none, or a unit of the stock, is refused
    await expect(joiningTasksService.completeTask({ id: first.task.id }, doer())).rejects.toThrow('Enter the work e-mail')
    await expect(joiningTasksService.completeTask({ id: first.task.id, workEmail: 'a@example.com', assetId: 1 }, doer())).rejects.toThrow('does not hand over')
    // someone the task is not given to - the IT person limited to company B - cannot
    const outsider = userWith(itB, [{ access: { JOINING_TASKS: 'WRITE' }, rows: [row(companyB, null, null)] }])
    await expect(joiningTasksService.completeTask({ id: first.task.id, workEmail: `x.${run}@example.com` }, outsider)).rejects.toThrow('given to someone else')
    const done = await joiningTasksService.completeTask({ id: first.task.id, workEmail: `first.${run.toLowerCase()}@example.com`, note: 'Added to the plant group' }, doer())
    expect(done).toMatchObject({ workEmail: `first.${run.toLowerCase()}@example.com`, note: 'Added to the plant group', doneBy: { employeeCode: itA.employeeCode } })
    expect(done.doneAt).toBeInstanceOf(Date)
    expect(await prisma.employee.findUniqueOrThrow({ where: { id: first.employee.id }, select: { workEmail: true } })).toEqual({ workEmail: `first.${run.toLowerCase()}@example.com` })
    // the same address for someone else: refused, and that task stays open
    const second = await taskFor(type.id, itA.employeeCode)
    await expect(joiningTasksService.completeTask({ id: second.task.id, workEmail: `first.${run.toLowerCase()}@example.com` }, doer())).rejects.toThrow('already used')
    expect((await joiningTasksService.listForEmployee(admin, second.employee.employeeCode))[0]).toMatchObject({ doneAt: null, workEmail: null })
    // the task is the only way: the same person cannot change the employee's record otherwise
    await expect(employeesService.updateEmployee({ employeeCode: second.employee.employeeCode, workEmail: `second.${run.toLowerCase()}@example.com` }, doer())).rejects.toThrow()
    // undo: the address stays on the employee - and the task never replaces it (the user, 2026-12-17): another address is
    // refused, the one the employee has is accepted (in any letter case)
    expect(await joiningTasksService.reopenTask(first.task.id, doer())).toMatchObject({ doneAt: null, workEmail: `first.${run.toLowerCase()}@example.com`, note: 'Added to the plant group' })
    await expect(joiningTasksService.completeTask({ id: first.task.id, workEmail: `first2.${run.toLowerCase()}@example.com` }, doer())).rejects.toThrow('already has the work e-mail')
    // ...not by HR through the task either - changing it is "Edit details" (Employees Edit)
    await expect(joiningTasksService.completeTask({ id: first.task.id, workEmail: `first2.${run.toLowerCase()}@example.com` }, admin)).rejects.toThrow('already has the work e-mail')
    expect(await prisma.employee.findUniqueOrThrow({ where: { id: first.employee.id }, select: { workEmail: true } })).toEqual({ workEmail: `first.${run.toLowerCase()}@example.com` })
    expect((await joiningTasksService.listForEmployee(admin, first.employee.employeeCode))[0]).toMatchObject({ doneAt: null })
    expect(await joiningTasksService.completeTask({ id: first.task.id, workEmail: `FIRST.${run}@Example.com` }, doer())).toMatchObject({ workEmail: `first.${run.toLowerCase()}@example.com` })
    expect((await joiningTasksService.listForEmployee(admin, first.employee.employeeCode))[0]!.doneAt).toBeInstanceOf(Date)
    // a plain task takes no address
    const plain = (await joiningTasksService.listTaskTypes(admin)).find((t) => t.name === `Test task ${run} e-mail`)!
    const other = await taskFor(plain.id, itA.employeeCode)
    await expect(joiningTasksService.completeTask({ id: other.task.id, workEmail: `plain.${run.toLowerCase()}@example.com` }, doer())).rejects.toThrow('does not record a work e-mail')
  })

  it('closes a task as not needed with a compulsory reason - by whoever may act on it', async () => {
    const plain = (await joiningTasksService.listTaskTypes(admin)).find((t) => t.name === `Test task ${run} e-mail`)!
    const { employee, task } = await taskFor(plain.id, itA.employeeCode)
    expect(joiningTasksSchemas.notNeededInput.safeParse({ id: task.id, reason: '  ' }).success).toBe(false)
    const outsider = userWith(itB, [{ access: { JOINING_TASKS: 'WRITE' }, rows: [row(companyB, null, null)] }])
    await expect(joiningTasksService.markNotNeeded({ id: task.id, reason: 'Works on the shop floor' }, outsider)).rejects.toThrow('given to someone else')
    const closed = await joiningTasksService.markNotNeeded({ id: task.id, reason: 'Works on the shop floor' }, doer())
    expect(closed).toMatchObject({ doneAt: null, overdue: false, note: 'Works on the shop floor', notNeededBy: { employeeCode: itA.employeeCode } })
    expect(closed.notNeededAt).toBeInstanceOf(Date)
    // not on the to-do list (nor in the morning reminder), listed with the closed ones
    const mine = (status: 'OPEN' | 'DONE') => joiningTasksService.listTasks({ scope: 'MINE', status, search: employee.employeeCode }, doer())
    expect((await mine('OPEN')).items.map((t) => t.id)).not.toContain(task.id)
    expect((await mine('DONE')).items.map((t) => t.id)).toContain(task.id)
    // closed is closed: not done, not closed again, not given to someone else
    await expect(joiningTasksService.completeTask({ id: task.id }, doer())).rejects.toThrow('not needed')
    await expect(joiningTasksService.markNotNeeded({ id: task.id, reason: 'Twice' }, doer())).rejects.toThrow('not needed')
    await expect(joiningTasksService.assignTask({ id: task.id, assigneeCode: itA.employeeCode }, admin)).rejects.toThrow('not needed')
    // undo opens it again - the reason goes with it
    expect(await joiningTasksService.reopenTask(task.id, doer())).toMatchObject({ doneAt: null, notNeededAt: null, notNeededBy: null, note: null })
    expect((await mine('OPEN')).items.map((t) => t.id)).toContain(task.id)
  })

  it('hands over a unit of the stock with the stock\'s own authority - one unit, saved with the task or not at all', async () => {
    // the stock's team: one role with "Joining tasks: Edit" and "IT & workplace assets: Edit", held for company A
    const stockRole = (await createRole({ JOINING_TASKS: 'WRITE', ASSETS: 'WRITE' })).id
    const stockA = await createEmployee({ companyId: companyA, plantId: plantA })
    await giveLogin(stockA.id, [{ roleId: stockRole, companyId: companyA }])
    const access = { JOINING_TASKS: 'WRITE', ASSETS: 'WRITE' } as const
    const stock = { ...userWith(stockA, [{ access, rows: [row(companyA, null, null)] }]), activeRoleId: stockRole }
    const category = (code: string, name: string) =>
      assetsService.saveCategory(admin, { companyId: companyA, code, name, managingRoleId: stockRole, returnRequired: true, clearanceStage: 'IT', acknowledgementRequired: false, isActive: true })
    const laptops = await category(`LAP${run}`, `Test laptops ${run}`)
    const cards = await category(`CARD${run}`, `Test cards ${run}`)
    const unit = (categoryId: number) =>
      assetsService.save(admin, { companyId: companyA, plantId: plantA, categoryId, assetTag: `T-${run}-${Math.random().toString(36).slice(2, 8)}`, serialNumber: 'SN-1', brand: 'Dell', model: 'Latitude test', description: null, purchasedOn: null, warrantyUntil: null, condition: 'GOOD' })
    const [laptop1, laptop2, laptop3, card] = [await unit(laptops.id), await unit(laptops.id), await unit(laptops.id), await unit(cards.id)]

    // the task list: a unit from stock names its categories, and its team must be the role that manages them
    expect((await joiningTasksService.listAssetCategoryChoices()).find((c) => c.code === laptops.code)).toMatchObject({ name: laptops.name, managingRoles: [{ id: stockRole }] })
    const base = { name: `Test task ${run} laptop`, dueDays: 0, joiningTypes: [] }
    await expect(joiningTasksService.createTaskType({ ...base, roleId: stockRole, kind: 'ASSET' }, admin)).rejects.toThrow('at least one asset category')
    await expect(joiningTasksService.createTaskType({ ...base, roleId: stockRole, kind: 'ASSET', assetCategoryCodes: [`NONE${run}`] }, admin)).rejects.toThrow('no active asset category')
    await expect(joiningTasksService.createTaskType({ ...base, roleId: itRole, kind: 'ASSET', assetCategoryCodes: [laptops.code] }, admin)).rejects.toThrow('managed by')
    await expect(joiningTasksService.createTaskType({ ...base, roleId: stockRole, kind: 'GENERAL', assetCategoryCodes: [laptops.code] }, admin)).rejects.toThrow('Only a task that hands over')
    const type = await joiningTasksService.createTaskType({ ...base, roleId: stockRole, kind: 'ASSET', assetCategoryCodes: [laptops.code] }, admin)
    expect(type).toMatchObject({ kind: 'ASSET', assetCategories: [{ code: laptops.code, name: laptops.name }] })
    // only someone whose same role lets them issue to the employee is offered: the IT role gives no Assets Edit
    const teams = await joiningTasksService.listTeams({ companyId: companyA, plantId: plantA, departmentId: null })
    expect(teams.find((t) => t.id === itRole)?.people.every((p) => !p.issuesAssets)).toBe(true)
    expect(teams.find((t) => t.id === stockRole)?.people).toMatchObject([{ employeeCode: stockA.employeeCode, issuesAssets: true }])

    const { employee, task } = await taskFor(type.id, stockA.employeeCode)
    expect(task).toMatchObject({ kind: 'ASSET', asset: null, assetCategories: [{ code: laptops.code }] })
    await expect(joiningTasksService.completeTask({ id: task.id }, stock)).rejects.toThrow('Pick the unit')
    // HR's "mark any task done" does not hand over stock: no Assets access = the unit is not found; View alone, or
    // another role active, = refused
    const hr = userWith(other, [{ access: { ONBOARDING: 'WRITE' }, rows: [row(companyA, null, null)] }])
    await expect(joiningTasksService.completeTask({ id: task.id, assetId: laptop1.id }, hr)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const hrSeesStock = userWith(other, [{ access: { ONBOARDING: 'WRITE', ASSETS: 'READ' }, rows: [row(companyA, null, null)] }])
    await expect(joiningTasksService.completeTask({ id: task.id, assetId: laptop1.id }, hrSeesStock)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(joiningTasksService.completeTask({ id: task.id, assetId: laptop1.id }, { ...stock, activeRoleId: itRole })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // the task's own person, with the role held for another company only: not theirs to act on
    const elsewhere = { ...userWith(stockA, [{ access, rows: [row(companyB, null, null)] }]), activeRoleId: stockRole }
    await expect(joiningTasksService.completeTask({ id: task.id, assetId: laptop1.id }, elsewhere)).rejects.toThrow('given to someone else')
    // a unit of a category the task does not take
    await expect(joiningTasksService.completeTask({ id: task.id, assetId: card.id }, stock)).rejects.toThrow('this task takes')
    // nothing was issued by any of those
    expect((await assetsService.get(admin, laptop1.id)).holder).toBeNull()

    const done = await joiningTasksService.completeTask({ id: task.id, assetId: laptop1.id, note: 'With charger and bag' }, stock)
    expect(done).toMatchObject({ note: 'With charger and bag', asset: { assetId: laptop1.id, assetTag: laptop1.assetTag, serialNumber: 'SN-1', category: laptops.name, returnedAt: null } })
    expect((await assetsService.get(admin, laptop1.id)).holder).toMatchObject({ employeeCode: employee.employeeCode })
    // done is done: a second unit is not handed over
    await expect(joiningTasksService.completeTask({ id: task.id, assetId: laptop2.id }, stock)).rejects.toThrow('already done')
    expect((await assetsService.get(admin, laptop2.id)).holder).toBeNull()
    // a unit that is not in stock (with the first employee) cannot go to another
    const next = await taskFor(type.id, stockA.employeeCode)
    await expect(joiningTasksService.completeTask({ id: next.task.id, assetId: laptop1.id }, stock)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await joiningTasksService.listForEmployee(admin, next.employee.employeeCode))[0]).toMatchObject({ doneAt: null, asset: null })
    // two clicks at once, two units: one is handed over, the other refused
    const both = await Promise.allSettled([
      joiningTasksService.completeTask({ id: next.task.id, assetId: laptop2.id }, stock),
      joiningTasksService.completeTask({ id: next.task.id, assetId: laptop3.id }, stock),
    ])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const held = [(await assetsService.get(admin, laptop2.id)).holder, (await assetsService.get(admin, laptop3.id)).holder].filter(Boolean)
    expect(held).toHaveLength(1)

    // undo: refused while the unit is with the employee; after it is received back on Assets the task opens without it
    await expect(joiningTasksService.reopenTask(task.id, stock)).rejects.toThrow('still with the employee')
    await assetsService.recordReturn(stock, { id: done.asset!.assignmentId, condition: 'GOOD', note: 'Returned for the test' })
    expect((await joiningTasksService.listForEmployee(admin, employee.employeeCode))[0]!.asset?.returnedAt).toBeInstanceOf(Date)
    expect(await joiningTasksService.reopenTask(task.id, stock)).toMatchObject({ doneAt: null, asset: null, note: 'With charger and bag' })
    // the kind is the task's own: changing the list later does not change a task already made
    await joiningTasksService.updateTaskType({ id: type.id, kind: 'GENERAL' }, admin)
    expect((await joiningTasksService.listTaskTypes(admin)).find((t) => t.id === type.id)).toMatchObject({ kind: 'GENERAL', assetCategories: [] })
    expect((await joiningTasksService.listForEmployee(admin, employee.employeeCode))[0]).toMatchObject({ kind: 'ASSET' })
    // ...and with nothing named any more the open task says so instead of taking any unit
    await expect(joiningTasksService.completeTask({ id: task.id, assetId: laptop1.id }, stock)).rejects.toThrow('no longer says what')
  })
})
