import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { writeWorkbook } from '#core/excel/workbook'
import { approvalsService } from '#modules/approvals'
import { employeesService, hodsService, jobHistoryService } from '#modules/employees'
import { designationsService, plantsService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { addDays } from '#shared/utils/time'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as importsService from '../src/modules/employees/imports/imports.service.js'
import * as jobChangesService from '../src/modules/job-changes/job-changes.service.js'
import { giveLogin } from './helpers/approvals.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// A chosen HOD per employee (the user, 2026-12-23): HR gives an employee an HOD by picking a PERSON who heads a post now -
// an IT person working for the Production head. It counts only while that person heads at least one post; otherwise, and
// with none chosen, the HOD is the one of the employee's own department. Each HOD sees only the employees whose HOD they
// are; whoever gets the HOD approval step is that same one HOD; a move clears the choice, an edit that is not a move
// keeps it; only Employee · Directory & job Edit covering the employee changes it, never one's own.
describe('a chosen HOD per employee', () => {
  type Person = { id: number; employeeCode: string }
  const clock = (n: number) => ({ day: addDays(today(), n) })
  let companyA: number
  let companyB: number
  let plantA: number
  let itDept: number
  let production: number
  let stores: number
  const post: Record<'it' | 'production' | 'stores', number> = { it: 0, production: 0, stores: 0 }
  let people: Record<'itHead' | 'prodHead' | 'storesHead' | 'it1' | 'it2' | 'it3' | 'outsider' | 'hr', Person>
  let admin: ReturnType<typeof userWith>
  let hrA: ReturnType<typeof userWith>
  const asHod = (person: Person) => userWith(person, [])
  const chosenIdOf = async (person: Person) => (await prisma.employee.findUniqueOrThrow({ where: { id: person.id }, select: { chosenHodId: true } })).chosenHodId
  const hodIdOf = async (person: Person) => hodsService.hodOf((await employeesService.findApprovalSubject(person.id))!)
  const listedBy = async (hod: Person) => (await hodsService.myDepartment(asHod(hod))).employees.map((e) => e.employeeCode)
  // whoever gets the HOD step is the one HOD whose "My department" lists the employee - and nobody else's does
  const expectHod = async (employee: Person, hod: Person, others: Person[]) => {
    expect(await hodIdOf(employee)).toBe(hod.id)
    expect(await listedBy(hod)).toContain(employee.employeeCode)
    expect(await hodsService.listDepartmentIds(hod.id)).toContain(employee.id)
    for (const other of others) expect(await listedBy(other)).not.toContain(employee.employeeCode)
  }

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA = (await createPlant(companyA)).id
    const plantB = (await createPlant(companyB)).id
    itDept = (await createDepartment()).id
    production = (await createDepartment()).id
    stores = (await createDepartment()).id
    await plantsService.addPlantDepartments(plantA, [itDept, production, stores], SYSTEM_ACTOR)
    post.it = (await plantsService.findPlantDepartmentId(plantA, itDept))!
    post.production = (await plantsService.findPlantDepartmentId(plantA, production))!
    post.stores = (await plantsService.findPlantDepartmentId(plantA, stores))!
    const placed = (departmentId: number) => createEmployee({ companyId: companyA, plantId: plantA, departmentId })
    people = {
      itHead: await placed(itDept),
      prodHead: await placed(production),
      storesHead: await placed(stores),
      it1: await placed(itDept),
      it2: await placed(itDept),
      it3: await placed(itDept),
      outsider: await createEmployee({ companyId: companyB, plantId: plantB }),
      hr: await createEmployee({ companyId: companyB, plantId: plantB }),
    }
    admin = userWith(people.hr, [], { isSuperAdmin: true })
    hrA = userWith(people.hr, [{ access: { EMPLOYEES: 'WRITE', JOB_CHANGE_APPROVAL: 'WRITE', JOB_CHANGE_REQUEST: 'WRITE' }, rows: [row(companyA, null, null)] }])
    await hodsService.appointHod({ employeeCode: people.itHead.employeeCode, from: clock(-30), postIds: [post.it] }, admin)
    // the Production head also heads Stores - one person, two places
    await hodsService.appointHod({ employeeCode: people.prodHead.employeeCode, from: clock(-30), postIds: [post.production, post.stores] }, admin)
  })
  afterAll(() => prisma.$disconnect())

  it('gives an employee an HOD picked as a person, only among the people who head a post now', async () => {
    await expectHod(people.it1, people.itHead, [people.prodHead])
    expect(await hodsService.assignHod({ employeeCodes: [people.it1.employeeCode], hodCode: people.prodHead.employeeCode }, hrA)).toEqual({ updated: 1, unchanged: 0 })
    await expectHod(people.it1, people.prodHead, [people.itHead])
    // the profile says who, that it was chosen, and who heads their own department
    const profile = await employeesService.getByCodeFor(admin, people.it1.employeeCode)
    expect(profile.hod).toMatchObject({
      postId: post.it,
      chosen: true,
      holder: { employeeCode: people.prodHead.employeeCode },
      departmentHod: { employeeCode: people.itHead.employeeCode },
      lapsedChoice: null,
    })
    // the employee themselves sees only the HOD they have now - never who heads their own department beside it
    const own = await employeesService.getByCodeFor(userWith(people.it1, []), people.it1.employeeCode)
    expect(own.hod).toMatchObject({ chosen: true, holder: { employeeCode: people.prodHead.employeeCode }, departmentHod: null, lapsedChoice: null, next: null })
    // "My department" marks them as from another department; the others of IT stay with the IT head
    const mine = await hodsService.myDepartment(asHod(people.prodHead))
    expect(mine.others).toBe(1)
    expect(mine.employees.find((e) => e.employeeCode === people.it1.employeeCode)).toMatchObject({ chosen: true, postId: post.it })
    await expectHod(people.it2, people.itHead, [people.prodHead])
    // someone who heads nothing cannot be picked; nor can an employee be their own HOD
    await expect(hodsService.assignHod({ employeeCodes: [people.it2.employeeCode], hodCode: people.storesHead.employeeCode }, hrA)).rejects.toThrow('is not an HOD now')
    await expect(hodsService.assignHod({ employeeCodes: [people.prodHead.employeeCode], hodCode: people.prodHead.employeeCode }, hrA)).rejects.toThrow('cannot be their own HOD')
    // the picker: only people who head a post now
    const picker = (await employeesService.searchPeople({ query: 'Employee', hodsOnly: true })).map((p) => p.employeeCode)
    expect((await employeesService.searchPeople({ query: people.prodHead.employeeCode, hodsOnly: true })).map((p) => p.employeeCode)).toEqual([people.prodHead.employeeCode])
    expect((await employeesService.searchPeople({ query: people.storesHead.employeeCode, hodsOnly: true })).length).toBe(0)
    expect(picker).not.toContain(people.it1.employeeCode)
  })

  it('is changed only with Employees Edit covering every employee, never for oneself - all rows or none', async () => {
    const code = people.it2.employeeCode
    const hod = people.prodHead.employeeCode
    // company B is outside the data access: the same "not found" as a code that does not exist
    await expect(hodsService.assignHod({ employeeCodes: [people.outsider.employeeCode], hodCode: hod }, hrA)).rejects.toThrow(`No employee found with code ${people.outsider.employeeCode}`)
    await expect(hodsService.assignHod({ employeeCodes: ['NOSUCHCODE'], hodCode: hod }, hrA)).rejects.toThrow('No employee found with code NOSUCHCODE')
    // View only: seen, not changed
    const viewOnly = userWith(people.hr, [{ access: { EMPLOYEES: 'WRITE' }, rows: [row(companyA, null, null, 'READ')] }])
    await expect(hodsService.assignHod({ employeeCodes: [code], hodCode: hod }, viewOnly)).rejects.toThrow('You do not have access to this')
    // one's own record
    const itself = userWith(people.it2, [{ access: { EMPLOYEES: 'WRITE' }, rows: [row(companyA, null, null)] }])
    await expect(hodsService.assignHod({ employeeCodes: [code], hodCode: hod }, itself)).rejects.toThrow('You cannot change your own HOD')
    // one row outside: nothing is saved for the row inside
    await expect(hodsService.assignHod({ employeeCodes: [code, people.outsider.employeeCode], hodCode: hod }, hrA)).rejects.toThrow('No employee found')
    expect(await chosenIdOf(people.it2)).toBeNull()
    // the head of the employee's own department is stored as "none chosen"
    expect(await hodsService.assignHod({ employeeCodes: [code], hodCode: people.itHead.employeeCode }, hrA)).toEqual({ updated: 0, unchanged: 1 })
    expect(await chosenIdOf(people.it2)).toBeNull()
  })

  it('counts each employee under the HOD they have', async () => {
    const hods = await hodsService.listHods(admin)
    expect(hods.find((h) => h.employeeCode === people.prodHead.employeeCode)?.chosenBy).toBe(1)
    expect(hods.find((h) => h.employeeCode === people.itHead.employeeCode)?.chosenBy).toBe(0)
    // the IT place: its head, it2 and it3 follow its HOD - it1 was given the Production head
    expect((await hodsService.listPlaces(admin)).find((p) => p.id === post.it)?.employees).toBe(3)
    // the board of "Departments I head" counts the same people as "My department"
    for (const hod of [people.prodHead, people.itHead]) {
      const board = await employeesService.organisationBoard(asHod(hod), { scope: 'DEPARTMENT' })
      expect(board.level).toBe('DEPARTMENT')
      expect('totals' in board ? board.totals.headcount : null).toBe((await listedBy(hod)).length)
    }
  })

  it('keeps the choice through an edit that is not a move, and drops it on a move', async () => {
    const hod = people.prodHead.employeeCode
    await hodsService.assignHod({ employeeCodes: [people.it2.employeeCode, people.it3.employeeCode], hodCode: hod }, hrA)
    // not a move: another field, a designation, an employment type through the job timeline, an import row with the same placement
    await employeesService.updateEmployee({ employeeCode: people.it2.employeeCode, firstName: 'Renamed' }, hrA)
    const designation = await designationsService.createDesignation({ name: `Chosen HOD ${people.it2.employeeCode}` }, SYSTEM_ACTOR)
    await employeesService.updateEmployee({ employeeCode: people.it2.employeeCode, designationId: designation.id }, hrA)
    await prisma.$transaction((tx) => jobHistoryService.applyEmploymentType(people.it2.id, 'CONTRACT', addDays(today(), -1), 'Test', SYSTEM_ACTOR, tx))
    const [plant, department] = await Promise.all([
      prisma.plant.findUniqueOrThrow({ where: { id: plantA }, select: { plantCode: true, company: { select: { code: true } } } }),
      prisma.department.findUniqueOrThrow({ where: { id: itDept }, select: { name: true } }),
    ])
    const columns = ['Employee code', 'First name', 'Company code', 'Plant code', 'Department', 'Date of joining', 'Designation']
    const rows = [{ 'Employee code': people.it2.employeeCode, 'Company code': plant.company.code, 'Plant code': plant.plantCode, Department: department.name }]
    const file = new File([new Uint8Array(await writeWorkbook([{ name: 'Employees', columns: columns.map((header) => ({ header, key: header })), rows }]))], 'import.xlsx')
    const importer = userWith({ id: 0, employeeCode: 'HRIMPORT' }, [{ access: { EMPLOYEES: 'WRITE', JOB_CHANGE_APPROVAL: 'WRITE' }, rows: [row(null, null, null)] }])
    expect((await importsService.uploadImport({ file, save: true }, importer)).saved).toBe(true)
    expect(await chosenIdOf(people.it2)).toBe(people.prodHead.id)
    await expectHod(people.it2, people.prodHead, [people.itHead])
    // a move by "Edit details": the new department's HOD - the same person here, as the Production head heads Stores too
    await employeesService.updateEmployee({ employeeCode: people.it2.employeeCode, departmentId: stores }, hrA)
    expect(await chosenIdOf(people.it2)).toBeNull()
    await expectHod(people.it2, people.prodHead, [people.itHead])
    // a move through the job timeline (an approved job change): to Production from IT - the choice is dropped
    const job = (await jobHistoryService.currentJob(people.it3.id))!
    await prisma.$transaction((tx) =>
      jobHistoryService.applyJobChange(people.it3.id, { details: { ...job.details, departmentId: production }, effectiveFrom: addDays(today(), -1), kind: 'TRANSFER', note: 'Test', jobChangeRequestId: null }, SYSTEM_ACTOR, tx),
    )
    expect(await chosenIdOf(people.it3)).toBeNull()
    expect((await employeesService.getByCodeFor(admin, people.it3.employeeCode)).hod).toMatchObject({ postId: post.production, chosen: false })
  })

  it('sends the HOD approval step to the chosen HOD, and to the new one after the choice changes', async () => {
    await giveLogin(people.itHead.id, [])
    await giveLogin(people.prodHead.id, [])
    const chains = userWith({ id: 0, employeeCode: 'CHAINS' }, [{ access: { APPROVAL_CHAINS: 'WRITE', EMPLOYEES: 'WRITE', JOB_CHANGE_REQUEST: 'WRITE', JOB_CHANGE_APPROVAL: 'WRITE' }, rows: [row(companyA, null, null)] }])
    await chainsService.saveChain(chains, { kind: 'JOB_CHANGE', companyId: companyA, steps: [{ approverType: 'HOD', seesConfidential: false }] })
    const designation = await designationsService.createDesignation({ name: `Chosen HOD step ${people.it1.employeeCode}` }, SYSTEM_ACTOR)
    const change = await jobChangesService.createJobChange({ employeeCode: people.it1.employeeCode, effectiveFrom: addDays(today(), 30), kind: 'REDESIGNATION', reason: 'Test', designationId: designation.id }, hrA)
    const stepsOf = async () => (await approvalsService.getRequest(chains, change.approvalRequestId)).steps
    expect((await stepsOf())[0]).toMatchObject({ status: 'OPEN', approver: { employeeCode: people.prodHead.employeeCode } })
    // back to the department's HOD: the open step follows with the daily job, as for any change of HOD
    await hodsService.assignHod({ employeeCodes: [people.it1.employeeCode], hodCode: null }, hrA)
    await approvalsService.runDaily({ requestIds: [change.approvalRequestId] })
    expect((await stepsOf())[0]).toMatchObject({ status: 'OPEN', approver: { employeeCode: people.itHead.employeeCode } })
    await hodsService.assignHod({ employeeCodes: [people.it1.employeeCode], hodCode: people.prodHead.employeeCode }, hrA)
  })

  it('keeps the people of an HOD replaced on one of their places, and tells who ends it how many chose them', async () => {
    // Stores is handed to its own head: the Production head still heads Production, so it1 stays with them
    const result = await hodsService.appointHod({ employeeCode: people.storesHead.employeeCode, handOverFrom: people.prodHead.employeeCode, postIds: [post.stores] }, admin)
    expect(result.replaced.map((r) => r.employeeCode)).toEqual([people.prodHead.employeeCode])
    expect(result.chosen).toEqual([expect.objectContaining({ employeeCode: people.prodHead.employeeCode, employees: 1 })])
    await expectHod(people.it1, people.prodHead, [people.itHead, people.storesHead])
    // it2 was moved to Stores and follows its HOD: the new head
    await expectHod(people.it2, people.storesHead, [people.prodHead])
    // "Change places" in one save - Production taken away, a new place given: still an HOD throughout, the choice stays
    const fresh = (await createDepartment()).id
    await plantsService.addPlantDepartments(plantA, [fresh], SYSTEM_ACTOR)
    const freshPost = (await plantsService.findPlantDepartmentId(plantA, fresh))!
    await hodsService.appointHod({ employeeCode: people.prodHead.employeeCode, postIds: [freshPost], endPostIds: [post.production] }, admin)
    expect(await chosenIdOf(people.it1)).toBe(people.prodHead.id)
    await expectHod(people.it1, people.prodHead, [people.itHead])
    await hodsService.appointHod({ employeeCode: people.prodHead.employeeCode, postIds: [post.production], endPostIds: [freshPost] }, admin)
    await expectHod(people.it1, people.prodHead, [people.itHead])
  })

  it('goes back to the department HOD when the chosen HOD heads nothing any more, and lists the employee for HR', async () => {
    const ended = await hodsService.endHod({ employeeCode: people.prodHead.employeeCode, postIds: [post.production] }, admin)
    expect(ended).toMatchObject({ ended: 1, chosen: [expect.objectContaining({ employeeCode: people.prodHead.employeeCode, employees: 1 })] })
    await expectHod(people.it1, people.itHead, [people.prodHead])
    expect(await listedBy(people.prodHead)).toEqual([])
    // the choice is kept - that is what lists the employee - but no longer counts
    expect(await chosenIdOf(people.it1)).toBe(people.prodHead.id)
    expect((await employeesService.getByCodeFor(admin, people.it1.employeeCode)).hod).toMatchObject({
      chosen: false,
      holder: { employeeCode: people.itHead.employeeCode },
      lapsedChoice: { employeeCode: people.prodHead.employeeCode },
    })
    // the employee is not told about the choice that lapsed - only their HOD now
    expect((await employeesService.getByCodeFor(userWith(people.it1, []), people.it1.employeeCode)).hod).toMatchObject({
      holder: { employeeCode: people.itHead.employeeCode },
      departmentHod: null,
      lapsedChoice: null,
    })
    const lapsed = (await hodsService.listGaps(admin)).lapsed.find((l) => l.employeeCode === people.it1.employeeCode)
    expect(lapsed).toMatchObject({ chosenHod: { employeeCode: people.prodHead.employeeCode }, hodNow: { employeeCode: people.itHead.employeeCode } })
    // Production has it3 and no HOD: vacant
    expect((await hodsService.listGaps(admin)).vacant.map((v) => v.id)).toContain(post.production)
    // "Department's HOD" clears a lapsed choice (what the gap list asks HR to do) and takes the employee off the list
    expect(await hodsService.assignHod({ employeeCodes: [people.it1.employeeCode], hodCode: null }, hrA)).toEqual({ updated: 1, unchanged: 0 })
    expect(await chosenIdOf(people.it1)).toBeNull()
    expect((await hodsService.listGaps(admin)).lapsed.map((l) => l.employeeCode)).not.toContain(people.it1.employeeCode)
    // (lapsed again for the rest of this test: written directly, as nobody can choose someone who heads nothing)
    await prisma.employee.update({ where: { id: people.it1.id }, data: { chosenHodId: people.prodHead.id, updatedById: SYSTEM_ACTOR } })
    // an HOD again after heading nothing: the choices made before do not come back by themselves
    await hodsService.appointHod({ employeeCode: people.prodHead.employeeCode, postIds: [post.production] }, admin)
    expect(await chosenIdOf(people.it1)).toBeNull()
    await expectHod(people.it1, people.itHead, [people.prodHead])
    expect((await hodsService.listGaps(admin)).lapsed.map((l) => l.employeeCode)).not.toContain(people.it1.employeeCode)
  })

  // the user, 2026-12-23: the HOD named in hiring (the hiring review's, else the vacancy's) becomes the joiner's HOD
  it('gives a joiner the HOD named in hiring, by the rules of Change HOD', async () => {
    // (here: the IT head heads IT, the Production head Production, the Stores head Stores; it3 heads nothing)
    const join = async (hiringHodId: number | null) => {
      const created = await prisma.$transaction((tx) =>
        employeesService.createFromJoining(
          {
            hiringHodId,
            employee: { joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR', dateOfJoining: addDays(today(), -1), status: 'ACTIVE', firstName: 'Joiner', companyId: companyA, plantId: plantA, departmentId: itDept },
            addresses: [], emergencyContacts: [], identityDocuments: [], bankAccount: undefined, statutory: undefined, qualifications: [], certifications: [],
            previousJobs: [], familyMembers: [], nominees: [], medical: undefined, completedAt: new Date(), declaration: null, medicalDeclaration: null,
            preEmploymentMedical: null, salary: { annualCtc: 1, performancePayAnnual: null, currency: 'AED', lines: [] }, stagePays: [],
          },
          SYSTEM_ACTOR,
          tx,
        ),
      )
      return { id: created.id, employeeCode: created.employeeCode }
    }
    // an HOD of another department: stored, and they - not the IT head - have the joiner
    const served = await join(people.prodHead.id)
    expect(await chosenIdOf(served)).toBe(people.prodHead.id)
    await expectHod(served, people.prodHead, [people.itHead])
    // the head of the joiner's own department: nothing stored - the post is followed
    const own = await join(people.itHead.id)
    expect(await chosenIdOf(own)).toBeNull()
    await expectHod(own, people.itHead, [people.prodHead])
    // someone who heads nothing on the joining day, or no HOD named: the department's HOD
    expect(await chosenIdOf(await join(people.it3.id))).toBeNull()
    expect(await chosenIdOf(await join(null))).toBeNull()
    expect(await hodsService.choiceFor(post.it, people.prodHead.id)).toBe(people.prodHead.id)
    expect(await hodsService.choiceFor(post.production, people.prodHead.id)).toBeNull()
  })

  // the user, 2026-12-23: a choice is kept by name when the chosen HOD later becomes the head of the employee's own department
  it('keeps the choice when the chosen HOD becomes the head of the employee\'s own department, and counts them there', async () => {
    const employee = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: itDept })
    await hodsService.assignHod({ employeeCodes: [employee.employeeCode], hodCode: people.prodHead.employeeCode }, hrA)
    const before = (await hodsService.listHods(admin)).find((h) => h.employeeCode === people.prodHead.employeeCode)!.chosenBy
    // the Production head takes over IT too
    await hodsService.appointHod({ employeeCode: people.prodHead.employeeCode, handOverFrom: people.itHead.employeeCode, postIds: [post.it] }, admin)
    expect(await chosenIdOf(employee)).toBe(people.prodHead.id)
    await expectHod(employee, people.prodHead, [people.itHead])
    // no longer "from another department": on the HOD's own place
    const after = (await hodsService.listHods(admin)).find((h) => h.employeeCode === people.prodHead.employeeCode)!
    expect(after.chosenBy).toBeLessThan(before)
    const mine = await hodsService.myDepartment(asHod(people.prodHead))
    expect(mine.employees.find((e) => e.employeeCode === employee.employeeCode)).toMatchObject({ chosen: false, postId: post.it })
    // IT gets another head later: the employee stays with the HOD chosen by name
    await hodsService.appointHod({ employeeCode: people.itHead.employeeCode, handOverFrom: people.prodHead.employeeCode, postIds: [post.it] }, admin)
    await expectHod(employee, people.prodHead, [people.itHead])
  })
})
