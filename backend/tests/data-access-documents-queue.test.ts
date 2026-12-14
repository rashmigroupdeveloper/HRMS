import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import * as documents from '../src/modules/employees/documents/documents.service.js'
import { pendingDocumentsQueueInput } from '../src/modules/employees/documents/documents.schema.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const pdf = (name = 'scan.pdf') => new File(['%PDF-1.4\nSynthetic scan\n%%EOF'], name, { type: 'application/pdf' })

describe('pending employee documents queue', () => {
  let companyA: number, companyB: number, plantA1: number, plantA2: number
  let empA1: Awaited<ReturnType<typeof createEmployee>>
  let empA2: typeof empA1
  let empB: typeof empA1
  let docSelfPhotoId: number
  let docSelfAadhaarId: number
  let docHrAddedId: number
  let docPlant2Id: number

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA1 = (await createPlant(companyA)).id
    plantA2 = (await createPlant(companyA)).id
    const plantB = (await createPlant(companyB)).id

    empA1 = await createEmployee({ companyId: companyA, plantId: plantA1 })
    empA2 = await createEmployee({ companyId: companyA, plantId: plantA2 })
    empB = await createEmployee({ companyId: companyB, plantId: plantB })
    await prisma.employee.update({ where: { id: empA1.id }, data: { salesClassification: 'SALES' } })
    await prisma.employee.update({ where: { id: empA2.id }, data: { salesClassification: 'NON_SALES' } })

    const hrActor = await createEmployee({ companyId: companyA, plantId: plantA1 })
    const hrGrant = userWith(hrActor, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_DOCUMENTS: 'WRITE', EMPLOYEE_IDS_BANK: 'READ' }, rows: [row(companyA, null, null)] }])
    const hrB = userWith(empB, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_DOCUMENTS: 'WRITE', EMPLOYEE_IDS_BANK: 'READ' }, rows: [row(companyB, null, null)] }])

    // 1. Employee A1 submits Photo (non-sensitive) and Aadhaar (sensitive: EMPLOYEE_IDS_BANK)
    docSelfPhotoId = (await documents.uploadDocument({ employeeCode: empA1.employeeCode, type: 'PHOTO', file: new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'photo.png', { type: 'image/png' }) }, userWith(empA1, []))).id
    docSelfAadhaarId = (await documents.uploadDocument({ employeeCode: empA1.employeeCode, type: 'AADHAAR_COPY', file: pdf('aadhaar-front.pdf') }, userWith(empA1, []))).id

    // 2. HR uploads Degree certificate for A1 (also PENDING until reviewed by HR)
    docHrAddedId = (await documents.uploadDocument({ employeeCode: empA1.employeeCode, type: 'GRADUATION_CERTIFICATE', file: pdf('degree.pdf') }, hrGrant)).id

    // 3. Employee A2 submits Photo in Plant A2
    docPlant2Id = (await documents.uploadDocument({ employeeCode: empA2.employeeCode, type: 'PHOTO', file: new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'a2-photo.png', { type: 'image/png' }) }, userWith(empA2, []))).id

    // 4. Verified & deleted & Company B docs must stay excluded from Company A queue
    const verified = await documents.uploadDocument({ employeeCode: empA1.employeeCode, type: 'CLASS_X_MARKSHEET', file: pdf('tenth.pdf') }, userWith(empA1, []))
    await documents.reviewDocument({ id: verified.id, status: 'VERIFIED' }, hrGrant)
    const deleted = await documents.uploadDocument({ employeeCode: empA1.employeeCode, type: 'PASSPORT_COPY', file: pdf('old.pdf') }, userWith(empA1, []))
    await documents.deleteDocument({ id: deleted.id, reason: 'Wrong file uploaded' }, hrGrant)
    await documents.uploadDocument({ employeeCode: empB.employeeCode, type: 'PHOTO', file: new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'b-photo.png', { type: 'image/png' }) }, hrB)
  })

  afterAll(() => prisma.$disconnect())

  it('lists FIFO pending submissions within scope, masks locked sensitive docs, and enforces self-review rules', async () => {
    const reviewer = await createEmployee({ companyId: companyA, plantId: plantA1 })
    const noSensitiveEdit = userWith(reviewer, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_DOCUMENTS: 'WRITE' }, rows: [row(companyA, null, null)] }])
    const fullHr = userWith(reviewer, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_DOCUMENTS: 'WRITE', EMPLOYEE_IDS_BANK: 'READ' }, rows: [row(companyA, null, null)] }])
    const readOnly = userWith(reviewer, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_DOCUMENTS: 'READ', EMPLOYEE_IDS_BANK: 'READ' }, rows: [row(companyA, null, null)] }])

    const queue = await documents.listPendingQueue(noSensitiveEdit, pendingDocumentsQueueInput.parse({}))
    expect(queue.items.map((d) => d.id)).toEqual([docSelfPhotoId, docSelfAadhaarId, docHrAddedId, docPlant2Id])
    expect(queue.summary).toMatchObject({
      totalPending: 4,
      employeeSubmitted: 3,
      hrUploaded: 1,
      sensitiveLocked: 1,
      readyToReview: 3,
    })

    const aadhaar = queue.items.find((d) => d.id === docSelfAadhaarId)!
    expect(aadhaar.locked).toBe(true)
    expect(aadhaar.fileName).toBeNull()
    expect(aadhaar.canReview).toBe(false)
    expect(aadhaar.reviewHint).toContain('IDs, bank')

    const unlocked = await documents.listPendingQueue(fullHr, pendingDocumentsQueueInput.parse({}))
    const unlockedAadhaar = unlocked.items.find((d) => d.id === docSelfAadhaarId)!
    expect(unlockedAadhaar.locked).toBe(false)
    expect(unlockedAadhaar.fileName).toBe('aadhaar-front.pdf')
    expect(unlockedAadhaar.canReview).toBe(true)

    const roQueue = await documents.listPendingQueue(readOnly, pendingDocumentsQueueInput.parse({}))
    expect(roQueue.summary.readyToReview).toBe(0)
    expect(roQueue.items.every((d) => !d.canReview)).toBe(true)

    // Own HR upload stays visible in queue but disabled for self-review
    const selfHr = userWith(empA1, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_DOCUMENTS: 'WRITE', EMPLOYEE_IDS_BANK: 'READ' }, rows: [row(companyA, null, null)] }])
    const selfQueue = await documents.listPendingQueue(selfHr, pendingDocumentsQueueInput.parse({}))
    const selfRow = selfQueue.items.find((d) => d.id === docSelfPhotoId)!
    expect(selfRow.canReview).toBe(false)
    expect(selfRow.reviewHint).toContain('another HR employee')

    // Filters: origin, Sales classification, and plant placement
    expect((await documents.listPendingQueue(fullHr, pendingDocumentsQueueInput.parse({ origin: 'HR' }))).items.map((d) => d.id)).toEqual([docHrAddedId])
    expect((await documents.listPendingQueue(fullHr, pendingDocumentsQueueInput.parse({ origin: 'EMPLOYEE', salesGroup: 'NON_SALES' }))).items.map((d) => d.id)).toEqual([docPlant2Id])

    // Narrower EMPLOYEE_DOCUMENTS grant inside broader EMPLOYEES READ filters to Plant A1 only
    const plant1DocsOnly = userWith(reviewer, [
      { access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] },
      { access: { EMPLOYEES: 'READ', EMPLOYEE_DOCUMENTS: 'WRITE' }, rows: [row(companyA, plantA1, null)] },
    ])
    const plant1Queue = await documents.listPendingQueue(plant1DocsOnly, pendingDocumentsQueueInput.parse({}))
    expect(plant1Queue.items.map((d) => d.id)).toEqual([docSelfPhotoId, docSelfAadhaarId, docHrAddedId])

    // Without EMPLOYEE_DOCUMENTS READ altogether -> FORBIDDEN
    const noDocsArea = userWith(reviewer, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    await expect(documents.listPendingQueue(noDocsArea, pendingDocumentsQueueInput.parse({}))).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Reviewing removes item cleanly from queue
    await documents.reviewDocument({ id: docSelfPhotoId, status: 'VERIFIED' }, fullHr)
    const afterVerify = await documents.listPendingQueue(fullHr, pendingDocumentsQueueInput.parse({}))
    expect(afterVerify.items.map((d) => d.id)).toEqual([docSelfAadhaarId, docHrAddedId, docPlant2Id])
  })
})
