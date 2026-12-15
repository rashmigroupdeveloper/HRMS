import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { today } from '#shared/utils/dates'
import { announcementsService } from '#modules/announcements'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Announcements (2026-12-16): posting needs Announcements Edit over the whole audience; the role portal's list shows only
// those whose whole audience the View covers; a reader sees those addressed to their legal or working placement.
const pdf = Buffer.from('%PDF-1.4\n%synthetic\n')
const system = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const day = (offset: number) => new Date(today().getTime() + offset * 86_400_000)
const post = (audience: { companyId: number | null; plantId: number | null; departmentId: number | null }[], title = 'Synthetic notice', showFrom = day(0)) => ({
  title,
  body: 'Synthetic text\nhttps://example.com',
  showFrom,
  showUntil: null,
  audience,
})

describe('Announcements data access', () => {
  let a: number, b: number, plantA: number, plantB: number
  let readerA: ReturnType<typeof userWith>, readerB: ReturnType<typeof userWith>, worksInA: ReturnType<typeof userWith>
  let hr: ReturnType<typeof userWith>, hrPlant: ReturnType<typeof userWith>, hrViewOnly: ReturnType<typeof userWith>
  beforeAll(async () => {
    a = (await createCompany()).id
    b = (await createCompany()).id
    plantA = (await createPlant(a)).id
    plantB = (await createPlant(b)).id
    const employeeA = await createEmployee({ companyId: a, plantId: plantA })
    const employeeB = await createEmployee({ companyId: b, plantId: plantB })
    // legally employed by company B, working at plant A (OUMIS post)
    const employeeW = await createEmployee({ companyId: b, plantId: plantB })
    const { departmentId } = (await prisma.employee.findUniqueOrThrow({ where: { id: employeeA.id }, select: { departmentId: true } }))
    const post = await prisma.plantDepartment.findFirstOrThrow({ where: { plantId: plantA, departmentId }, select: { id: true } })
    await prisma.employee.update({ where: { id: employeeW.id }, data: { oumisPostId: post.id }, select: { id: true } })
    readerA = userWith(employeeA, [])
    readerB = userWith(employeeB, [])
    worksInA = userWith(employeeW, [])
    hr = userWith(employeeA, [{ access: { ANNOUNCEMENTS: 'WRITE' }, rows: [row(a, null, null)] }])
    hrPlant = userWith(employeeA, [{ access: { ANNOUNCEMENTS: 'WRITE' }, rows: [row(a, plantA, null)] }])
    hrViewOnly = userWith(employeeA, [{ access: { ANNOUNCEMENTS: 'READ' }, rows: [row(a, null, null)] }])
  })
  afterAll(() => prisma.$disconnect())

  it('posts only to places the Edit covers in full', async () => {
    await expect(announcementsService.createAnnouncement(hr, post([{ companyId: b, plantId: null, departmentId: null }]))).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(announcementsService.createAnnouncement(hr, post([{ companyId: null, plantId: null, departmentId: null }]))).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(announcementsService.createAnnouncement(hrPlant, post([{ companyId: a, plantId: null, departmentId: null }]))).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(announcementsService.createAnnouncement(hr, post([{ companyId: a, plantId: null, departmentId: null }], 'Yesterday', day(-1)))).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const atPlant = await announcementsService.createAnnouncement(hrPlant, post([{ companyId: a, plantId: plantA, departmentId: null }]))
    expect(atPlant.id).toBeGreaterThan(0)
  })

  it('lists and changes only within the View / Edit, and readers see their own places', async () => {
    const forA = await announcementsService.createAnnouncement(hr, post([{ companyId: a, plantId: null, departmentId: null }], `For A ${a}`))
    const forB = await announcementsService.createAnnouncement(system, post([{ companyId: b, plantId: null, departmentId: null }], `For B ${b}`))
    const later = await announcementsService.createAnnouncement(hr, post([{ companyId: a, plantId: null, departmentId: null }], `Later ${a}`, day(3)))

    const listed = (await announcementsService.listAnnouncements(hr)).map((x) => x.id)
    expect(listed).toEqual(expect.arrayContaining([forA.id, later.id]))
    expect(listed).not.toContain(forB.id)
    await expect(announcementsService.withdrawAnnouncement(hr, { id: forB.id, expectedUpdatedAt: forB.updatedAt })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(announcementsService.withdrawAnnouncement(hrViewOnly, { id: forA.id, expectedUpdatedAt: forA.updatedAt })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // moving it to company B needs Edit there too
    await expect(
      announcementsService.updateAnnouncement(hr, { id: forA.id, expectedUpdatedAt: forA.updatedAt, ...post([{ companyId: b, plantId: null, departmentId: null }]) }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const seen = async (reader: ReturnType<typeof userWith>) => (await announcementsService.listMine(reader)).showing.map((x) => x.id)
    expect(await seen(readerA)).toContain(forA.id)
    expect(await seen(readerA)).not.toContain(forB.id)
    expect(await seen(readerA)).not.toContain(later.id)
    expect(await seen(readerB)).toContain(forB.id)
    expect(await seen(readerB)).not.toContain(forA.id)
    // legal placement in B, working placement in A: both
    expect(await seen(worksInA)).toEqual(expect.arrayContaining([forA.id, forB.id]))

    await announcementsService.withdrawAnnouncement(hr, { id: forA.id, expectedUpdatedAt: forA.updatedAt })
    expect(await seen(readerA)).not.toContain(forA.id)
    await expect(
      announcementsService.updateAnnouncement(hr, { id: forA.id, expectedUpdatedAt: forA.updatedAt, ...post([{ companyId: a, plantId: null, departmentId: null }]) }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('changes who sees it with its audience, refuses a stale change and a sixth file', async () => {
    const notice = await announcementsService.createAnnouncement(system, post([{ companyId: a, plantId: null, departmentId: null }], `Moving ${a}`))
    const seen = async (reader: ReturnType<typeof userWith>) => (await announcementsService.listMine(reader)).showing.map((x) => x.id)
    expect(await seen(readerA)).toContain(notice.id)
    const moved = await announcementsService.updateAnnouncement(system, {
      id: notice.id,
      expectedUpdatedAt: notice.updatedAt,
      ...post([{ companyId: b, plantId: plantB, departmentId: null }], `Moved ${b}`),
    })
    expect(await seen(readerA)).not.toContain(notice.id)
    expect(await seen(readerB)).toContain(notice.id)
    // the version the form opened is gone
    await expect(
      announcementsService.updateAnnouncement(system, { id: notice.id, expectedUpdatedAt: notice.updatedAt, ...post([{ companyId: b, plantId: null, departmentId: null }]) }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    for (let i = 0; i < 5; i++) await announcementsService.addFile(system, { announcementId: notice.id, file: new File([pdf], `part-${i}.pdf`) })
    await expect(announcementsService.addFile(system, { announcementId: notice.id, file: new File([pdf], 'sixth.pdf') })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect((await announcementsService.listMine(readerB)).showing.find((x) => x.id === notice.id)?.files).toHaveLength(5)
    expect(moved.updatedAt.getTime()).toBeGreaterThan(notice.updatedAt.getTime())
  })

  it('opens files only for their readers or within the View', async () => {
    const notice = await announcementsService.createAnnouncement(hr, post([{ companyId: a, plantId: null, departmentId: null }], `With file ${a}`))
    await expect(announcementsService.addFile(hr, { announcementId: notice.id, file: new File(['<svg/>'], 'x.pdf') })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(announcementsService.addFile(readerB, { announcementId: notice.id, file: new File([pdf], 'circular.pdf') })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const file = await announcementsService.addFile(hr, { announcementId: notice.id, file: new File([pdf], 'circular.pdf') })
    const opened = await announcementsService.downloadFile(readerA, { id: file.id })
    expect(opened.name).toBe('circular.pdf')
    expect(Buffer.from(await opened.arrayBuffer())).toEqual(pdf)
    await expect(announcementsService.downloadFile(readerB, { id: file.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await announcementsService.removeFile(hr, { id: file.id })
    await expect(announcementsService.downloadFile(readerA, { id: file.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
