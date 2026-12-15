import { prisma } from '#core/db/prisma'
import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as punches from '../src/modules/attendance/punches/punches.service.js'
import * as days from '../src/modules/attendance/days/days.service.js'
import * as shifts from '../src/modules/attendance/shifts/shifts.service.js'
import * as policies from '../src/modules/attendance/policies/policies.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'
import { testRegularizationPolicyId } from './helpers/regularization.js'

const group = userWith({ id: 0, employeeCode: 'IMPORT-GROUP' }, [{ access: { ATTENDANCE_SETUP: 'WRITE', ATTENDANCE: 'WRITE' }, rows: [row(null, null, null)] }])
const csv = (text: string) => new File([text], 'recognition.csv', { type: 'text/csv' })
const date = (day: number) => new Date(Date.UTC(2026, 9, day))

describe('reviewed raw punch imports', () => {
  let employee: Awaited<ReturnType<typeof createEmployee>>, outside: typeof employee
  let scoped: typeof group
  beforeAll(async () => {
    const company = await createCompany(), plant = await createPlant(company.id)
    employee = await createEmployee({ companyId: company.id, plantId: plant.id })
    const other = await createCompany()
    outside = await createEmployee({ companyId: other.id, plantId: (await createPlant(other.id)).id })
    scoped = userWith(employee, [{ access: { ATTENDANCE_SETUP: 'WRITE' }, rows: [row(company.id, null, null)] }])
    const tag = employee.employeeCode.slice(-7)
    const shift = await shifts.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `IP${tag}`, name: `Import ${tag}`, start: 540, end: 1080, breakMinutes: 0, halfSplit: 780 }, group)
    const policy = await policies.createPolicy({ name: `Import ${tag}`, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, fullDayMinutes: 480, halfDayMinutes: 240, latesPerHalfDayCut: null }, group)
    const pattern = await shifts.createPattern({ name: `Import ${tag}`, days: Array(7).fill(shift.id), halfDays: [] }, group)
    await shifts.assignShift({ employeeCodes: [employee.employeeCode], patternId: pattern.id, policyId: policy.id, startWeek: 1, effectiveFrom: date(1) }, group)
  })
  afterAll(() => prisma.$disconnect())

  it('previews Recognition columns without writes; keeps unknown labels and skips exact duplicates on import', async () => {
    const file = csv(`S.No,Employee ID,Employee Name,Company,Device Name,Date,Time,Attendance Type\n1,${employee.employeeCode},Synthetic,Ignored,Door A,26/10/2026,09:00,in\n2,${employee.employeeCode},Synthetic,Ignored,Door A,26/10/2026,09:00,in\n3,${employee.employeeCode},Synthetic,Ignored,Door A,26/10/2026,18:00,out\n4,${employee.employeeCode},Synthetic,Ignored,Door A,27/10/2026,09:00,\n5,${employee.employeeCode},Synthetic,Ignored,Door A,27/10/2026,18:00,out`)
    const preview = await punches.previewPunches({ file }, scoped)
    expect(preview).toMatchObject({ rowCount: 5, ready: 4, duplicates: 1, unknownDirections: 1, skipped: 0 })
    expect(preview.daily).toMatchObject({ all: 2, needsReview: 1 })
    expect(preview.daily.items[0]).toMatchObject({ date: '2026-10-26', inAt: '09:00', outAt: '18:00', status: 'READY', workedMinutes: 540 })
    expect(preview.daily.items[1]).toMatchObject({ date: '2026-10-27', inAt: null, outAt: '18:00', status: 'REVIEW', workedMinutes: null })
    expect((await punches.previewPunches({ file, onlyReview: true }, scoped)).daily.items).toHaveLength(1)
    expect(await prisma.punch.count({ where: { employeeId: employee.id } })).toBe(0)
    const result = await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped)
    expect(result).toMatchObject({ added: 4, duplicates: 1, recalculated: true })
    expect(await prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: employee.id, date: date(26) } }, select: { status: true } })).toMatchObject({ status: 'PRESENT' })
    expect(await prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: employee.id, date: date(27) } }, select: { status: true, lastOut: true, workedMinutes: true, note: true } })).toMatchObject({ status: 'MISSED_PUNCH', lastOut: null, workedMinutes: 0, note: expect.stringContaining('direction') })
    expect(await punches.previewPunches({ file }, scoped)).toMatchObject({ ready: 0, duplicates: 5 })
    await expect(punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped)).rejects.toThrow('changed since preview')
  })

  it('blocks another In/Out at one door and second, invalid clocks and unknown numeric direction codes without replacing history; two doors at one second are two punches', async () => {
    const file = csv(`Employee ID,Date,Time,Attendance Type,Device Name\n${employee.employeeCode},26/10/2026,09:00,out,Door A\n${employee.employeeCode},28/10/2026,09:00,in,Door A\n${employee.employeeCode},28/10/2026,09:00,in,Door B\n${employee.employeeCode},28/10/2026,09:99,in,Door A\n${employee.employeeCode},28/10/2026,18:00,1,Door A`)
    // the user, 2026-12-15: Door A and Door B at 28/10 09:00 are two punches (was a conflict); Door A at 26/10 09:00 saying
    // Out after its saved In is still one
    expect(await punches.previewPunches({ file }, scoped)).toMatchObject({ ready: 2, conflicts: 1, skipped: 3 })
    expect(await prisma.punch.count({ where: { employeeId: employee.id } })).toBe(4)
  })

  it.each([
    { label: 'ignores Unknown before, between and after a valid pair', day: 2, taps: [['06:00', ''], ['09:00', 'IN'], ['12:00', 'UNKNOWN'], ['18:00', 'OUT'], ['20:00', '']], status: 'PRESENT', minutes: 540, inAt: '09:00', outAt: '18:00' },
    { label: 'keeps Unknown-only evidence as missed punch', day: 3, taps: [['09:00', ''], ['18:00', 'UNKNOWN']], status: 'MISSED_PUNCH', minutes: 0, inAt: null, outAt: null },
    { label: 'does not use an Unknown as the missing Out', day: 4, taps: [['09:00', 'IN'], ['18:00', '']], status: 'MISSED_PUNCH', minutes: 0, inAt: '09:00', outAt: null },
    { label: 'does not use an Unknown as the missing In', day: 5, taps: [['09:00', ''], ['18:00', 'OUT']], status: 'MISSED_PUNCH', minutes: 0, inAt: null, outAt: '18:00' },
    // the user, 2026-12-15 - first In, last Out (was a missed punch: the Ins did not alternate with Outs)
    { label: 'takes the first In and the last Out when an In repeats', day: 6, taps: [['09:00', 'IN'], ['10:00', ''], ['12:00', 'IN'], ['18:00', 'OUT']], status: 'PRESENT', minutes: 540, inAt: '09:00', outAt: '18:00' },
    { label: 'passes over an Out before the first In and an In after the last Out', day: 8, taps: [['08:30', 'OUT'], ['09:00', 'IN'], ['18:00', 'OUT'], ['18:30', 'IN']], status: 'PRESENT', minutes: 540, inAt: '09:00', outAt: '18:00' },
    { label: 'collapses repeated labelled taps with Unknown between them', day: 7, taps: [['09:00', 'IN'], ['09:01', ''], ['09:03', 'IN'], ['18:00', 'OUT'], ['18:02', 'UNKNOWN'], ['18:04', 'OUT']], status: 'PRESENT', minutes: 544, inAt: '09:00', outAt: '18:04' },
  ])('$label in preview, saved attendance and raw history', async ({ day, taps, status, minutes, inAt, outAt }) => {
    const workDate = new Date(Date.UTC(2026, 10, day))
    const file = csv(`Employee ID,Date,Time,Attendance Type\n${taps.map(([time, direction]) => `${employee.employeeCode},${day}/11/2026,${time},${direction}`).join('\n')}`)
    const preview = await punches.previewPunches({ file }, scoped)
    expect(preview.daily.items).toHaveLength(1)
    expect(preview.daily.items[0]).toMatchObject({ status: status === 'PRESENT' ? 'READY' : 'REVIEW', workedMinutes: status === 'PRESENT' ? minutes : null, inAt, outAt, punchCount: taps.length })
    if (status === 'PRESENT') expect(preview.daily.items[0]!.reason).toBeNull()
    expect(await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped)).toMatchObject({ added: taps.length, recalculated: true })
    const saved = await prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: employee.id, date: workDate } }, select: { status: true, workedMinutes: true, punchCount: true, lateMinutes: true, earlyMinutes: true } })
    expect(saved).toMatchObject({ status, workedMinutes: minutes, punchCount: taps.length })
    if (status === 'PRESENT') expect(saved).toMatchObject({ lateMinutes: 0, earlyMinutes: 0 })
    const raw = await days.getDayPunches(group, { employeeCode: employee.employeeCode, date: workDate })
    expect(raw.map(p => p.direction)).toEqual(taps.map(([, direction]) => direction || 'UNKNOWN'))
  })

  it('redacts outside-scope rows in preview/export and restricts unplaced machine-code queues', async () => {
    const file = csv(`Employee ID,Date,Time,Attendance Type,Device Name\n${outside.employeeCode},28/10/2026,09:00,in,Secret Door\nUNMATCHED-IMPORT,28/10/2026,09:00,in,Secret Door`)
    const preview = await punches.previewPunches({ file }, scoped)
    expect(preview).toMatchObject({ ready: 0, skipped: 2 })
    expect(preview.issues.every(r => r.status === 'BLOCKED' && r.employeeCode === null && r.device === null && r.time === null)).toBe(true)
    const report = await punches.exportReview({ file }, scoped)
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await report.arrayBuffer())
    expect(book.getWorksheet('Punch review')?.rowCount).toBe(3)
    expect(JSON.stringify(book.getWorksheet('Punch review')?.getSheetValues())).not.toContain(outside.employeeCode)
    expect(await punches.listUnmatched(scoped)).toEqual([])
    await expect(punches.linkUnmatched({ code: 'UNMATCHED-IMPORT', employeeCode: employee.employeeCode }, scoped)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await punches.previewPunches({ file }, group)).toMatchObject({ unmatchedCodes: 1, skipped: 1, ready: 1 })
    const otherUser = userWith(outside, [{ access: { ATTENDANCE_SETUP: 'READ' }, rows: [row(null, null, null)] }])
    // A whole-group READ viewer sees group ingestion history; scoped reader sees only their own source files.
    const restricted = userWith(outside, [{ access: { ATTENDANCE_SETUP: 'READ' }, rows: [row((await prisma.employee.findUniqueOrThrow({ where: { id: outside.id }, select: { companyId: true } })).companyId, null, null)] }])
    expect((await punches.listUploads(restricted)).some(r => r.fileName === 'recognition.csv')).toBe(false)
    expect((await punches.listUploads(otherUser)).some(r => r.fileName === 'recognition.csv')).toBe(true)
  })

  it('serializes concurrent reviewed imports; a repeated In still gives the first In and the last Out', async () => {
    const file = csv(`Employee ID,Date,Time,Attendance Type\n${employee.employeeCode},28/10/2026,09:00,in\n${employee.employeeCode},28/10/2026,12:00,in\n${employee.employeeCode},28/10/2026,18:00,out`)
    const preview = await punches.previewPunches({ file }, scoped)
    const results = await Promise.allSettled([punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped), punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped)])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1)
    expect(await prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: employee.id, date: date(28) } }, select: { status: true, workedMinutes: true } })).toMatchObject({ status: 'PRESENT', workedMinutes: 540 })
    const raw = await days.getDayPunches(group, { employeeCode: employee.employeeCode, date: date(28) })
    expect(raw.map(p => p.direction)).toEqual(['IN', 'IN', 'OUT'])
  })

  it('keeps two doors\' reads of one second, counts them as one tap and still skips an exact repeat (the user, 2026-12-15)', async () => {
    const code = employee.employeeCode
    const file = csv(`Employee ID,Date,Time,Attendance Type,Device Name\n${code},20/10/2026,09:00:05,in,Door A\n${code},20/10/2026,09:00:05,in,Door B\n${code},20/10/2026,09:00:05,in,Door B\n${code},20/10/2026,18:00:10,out,Door A\n${code},20/10/2026,18:00:10,in,Door C`)
    const preview = await punches.previewPunches({ file }, scoped)
    expect(preview).toMatchObject({ ready: 4, duplicates: 1, conflicts: 0 })
    expect(preview.daily.items[0]).toMatchObject({ date: '2026-10-20', inAt: '09:00', outAt: '18:00', status: 'READY', workedMinutes: 540, punchCount: 4 })
    expect(await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped)).toMatchObject({ added: 4, duplicates: 1 })
    expect(await prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: employee.id, date: date(20) } }, select: { status: true, workedMinutes: true, punchCount: true } })).toMatchObject({ status: 'PRESENT', workedMinutes: 540, punchCount: 4 })
    const raw = await days.getDayPunches(group, { employeeCode: code, date: date(20) })
    expect(raw.map(p => `${p.device} ${p.direction}`).sort()).toEqual(['Door A IN', 'Door A OUT', 'Door B IN', 'Door C IN'])
    // the same door at the same second saying the other way is a conflict, never saved
    const clash = csv(`Employee ID,Date,Time,Attendance Type,Device Name\n${code},20/10/2026,09:00:05,out,Door A`)
    expect(await punches.previewPunches({ file: clash }, scoped)).toMatchObject({ ready: 0, conflicts: 1 })
  })

  it('keeps the Out and skips a blank row of the same machine and time - a face scan submitted without choosing, then again (the user, 2026-12-15)', async () => {
    const code = employee.employeeCode
    const file = csv(`Employee ID,Date,Time,Attendance Type,Device Name\n${code},22/10/2026,09:00,in,Door A\n${code},22/10/2026,18:12,,Door A\n${code},22/10/2026,18:12,out,Door A`)
    const preview = await punches.previewPunches({ file }, scoped)
    expect(preview).toMatchObject({ ready: 2, duplicates: 1, conflicts: 0, unknownDirections: 0 })
    expect(preview.issues.find(i => i.status === 'DUPLICATE')).toMatchObject({ message: expect.stringContaining('the Out is kept') })
    expect(preview.daily.items[0]).toMatchObject({ date: '2026-10-22', inAt: '09:00', outAt: '18:12', status: 'READY' })
    expect(await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped)).toMatchObject({ added: 2, duplicates: 1 })
    expect((await days.getDayPunches(group, { employeeCode: code, date: date(22) })).map(p => p.direction)).toEqual(['IN', 'OUT'])
    // the blank again later is a repeat of the saved Out; an In at that saved time is still a conflict
    const again = (direction: string) => csv(`Employee ID,Date,Time,Attendance Type,Device Name\n${code},22/10/2026,18:12,${direction},Door A`)
    expect(await punches.previewPunches({ file: again('') }, scoped)).toMatchObject({ ready: 0, duplicates: 1, conflicts: 0 })
    expect(await punches.previewPunches({ file: again('in') }, scoped)).toMatchObject({ ready: 0, conflicts: 1 })
  })

  it('an Out at lunch with no Out after coming back: the first In to that Out (the user, 2026-12-15)', async () => {
    const code = employee.employeeCode
    const file = csv(`Employee ID,Date,Time,Attendance Type\n${code},21/10/2026,09:00,in\n${code},21/10/2026,13:00,out\n${code},21/10/2026,14:00,in`)
    const preview = await punches.previewPunches({ file }, scoped)
    expect(preview.daily.items[0]).toMatchObject({ inAt: '09:00', outAt: '13:00', status: 'READY', workedMinutes: 240 })
    await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped)
    expect(await prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: employee.id, date: date(21) } }, select: { firstHalf: true, secondHalf: true, workedMinutes: true } })).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'ABSENT', workedMinutes: 240 })
  })

  it('keeps raw rows when calculation fails, and permits a scoped retry without duplicate import', async () => {
    const file = csv(`Employee ID,Date,Time,Attendance Type\n${employee.employeeCode},30/10/2026,09:00,in\n${employee.employeeCode},30/10/2026,18:00,out`)
    const preview = await punches.previewPunches({ file }, scoped)
    const failing = vi.spyOn(days, 'recompute').mockRejectedValueOnce(new Error('Synthetic calculation failure'))
    let result: Awaited<ReturnType<typeof punches.uploadPunches>>
    try { result = await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, scoped) } finally { failing.mockRestore() }
    expect(result!).toMatchObject({ added: 2, recalculated: false })
    const count = await prisma.punch.count({ where: { uploadId: result!.uploadId } })
    expect(await punches.recalculateUpload(result!.uploadId, scoped)).toEqual({ recalculated: true, queued: false })
    expect(await prisma.punch.count({ where: { uploadId: result!.uploadId } })).toBe(count)
    const revoked = { ...scoped, grants: [] }
    await expect(punches.recalculateUpload(result!.uploadId, revoked)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('requires preview, rejects duplicate headers, and reads quoted multiline CSV without splitting device punctuation', async () => {
    const file = csv(`Employee ID;Date;Time;Attendance Type;Device Name\n${employee.employeeCode};29/10/2026;09:00;in;"Door, A\nGround floor"\n${employee.employeeCode};29/10/2026;18:00;out;"Door, A\nGround floor"`)
    await expect(punches.uploadPunches({ file }, scoped)).rejects.toThrow('Preview')
    expect(await punches.previewPunches({ file }, scoped)).toMatchObject({ ready: 2, skipped: 0 })
    await expect(punches.previewPunches({ file: csv('Employee ID,Date,Time,Time\nA,26/10/2026,09:00,09:00') }, scoped)).rejects.toThrow('unique')
  })
  it('deduplicates former employee codes and refuses to silently claim unplaced historical punches', async () => {
    const person = await prisma.employee.findUniqueOrThrow({ where: { id: employee.id }, select: { companyId: true } })
    const former = `OLD-${employee.employeeCode}`
    await prisma.employeeFormerCode.create({ data: { employeeId: employee.id, employeeCode: former, companyId: person.companyId, usedUntil: date(25), createdById: 0, updatedById: 0 } })
    expect(await punches.previewPunches({ file: csv(`Employee ID,Date,Time,Attendance Type,Device Name\n${former},26/10/2026,09:00,in,Door A`) }, scoped)).toMatchObject({ ready: 0, duplicates: 1 })
    await prisma.punch.create({ data: { employeeId: null, employeeCode: employee.employeeCode, punchedAt: new Date('2026-10-31T03:30:00Z'), source: 'UPLOAD', createdById: 0, updatedById: 0 } })
    expect(await punches.previewPunches({ file: csv(`Employee ID,Date,Time,Attendance Type\n${employee.employeeCode},31/10/2026,09:00,in`) }, scoped)).toMatchObject({ ready: 0, conflicts: 1 })
  })

  it('shows overnight labelled Out on the owning shift day and flags punches outside every shift window', async () => {
    const placement = await prisma.employee.findUniqueOrThrow({ where: { id: employee.id }, select: { companyId: true, plantId: true } })
    const nightPerson = await createEmployee(placement)
    const tag = nightPerson.employeeCode.slice(-7)
    const shift = await shifts.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `NI${tag}`, name: `Night import ${tag}`, start: 1320, end: 360, breakMinutes: 0, halfSplit: null }, group)
    const pattern = await shifts.createPattern({ name: `Night import ${tag}`, days: Array(7).fill(shift.id), halfDays: [] }, group)
    await shifts.assignShift({ employeeCodes: [nightPerson.employeeCode], patternId: pattern.id, startWeek: 1, effectiveFrom: date(1) }, group)
    const file = csv(`Employee ID,Date,Time,Attendance Type\n${nightPerson.employeeCode},24/10/2026,22:00,in\n${nightPerson.employeeCode},25/10/2026,06:00,out`)
    const preview = await punches.previewPunches({ file }, scoped)
    expect(preview.daily.items).toHaveLength(1)
    expect(preview.daily.items[0]).toMatchObject({ date: '2026-10-24', inAt: '22:00', outAt: '06:00', outNextDay: true, workedMinutes: 480, status: 'READY' })
    const outsideWindow = await punches.previewPunches({ file: csv(`Employee ID,Date,Time,Attendance Type\n${employee.employeeCode},31/10/2026,03:00,in`) }, scoped)
    expect(outsideWindow.daily.items[0]).toMatchObject({ shift: 'Unassigned', status: 'REVIEW', reason: 'Outside configured shift window', workedMinutes: null })
  })

  // the punch windows (the user, 2026-12-15): a labelled punch outside the policy's early-in / late-out limits is listed but
  // never the day's In / Out - the review says why, and the saved day is a missed punch, never an absence
  it('ignores labelled punches outside the policy punch window - review, then missed punch', async () => {
    const company = await createCompany(), plant = await createPlant(company.id)
    const person = await createEmployee({ companyId: company.id, plantId: plant.id })
    const tag = person.employeeCode.slice(-7)
    const shift = await shifts.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `PW${tag}`, name: `Window ${tag}`, start: 540, end: 1080, breakMinutes: 0, halfSplit: 780 }, group)
    const policy = await policies.createPolicy({ name: `Window ${tag}`, earlyInLimitMinutes: 60, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, lateOutLimitMinutes: 120, fullDayMinutes: 480, halfDayMinutes: 240, latesPerHalfDayCut: null }, group)
    const pattern = await shifts.createPattern({ name: `Window ${tag}`, days: Array(7).fill(shift.id), halfDays: [] }, group)
    await shifts.assignShift({ employeeCodes: [person.employeeCode], patternId: pattern.id, policyId: policy.id, startWeek: 1, effectiveFrom: date(1) }, group)
    // 26th: in 07:40 (before 08:00); 27th: both outside (07:30 in, 20:30 out - after 20:00); 28th: inside
    const file = csv(`Employee ID,Date,Time,Attendance Type\n${person.employeeCode},26/10/2026,07:40,in\n${person.employeeCode},26/10/2026,18:00,out\n${person.employeeCode},27/10/2026,07:30,in\n${person.employeeCode},27/10/2026,20:30,out\n${person.employeeCode},28/10/2026,08:30,in\n${person.employeeCode},28/10/2026,19:30,out`)
    const preview = await punches.previewPunches({ file }, group)
    const items = preview.daily.items.filter((d) => d.employeeCode === person.employeeCode)
    expect(items.find((d) => d.date === '2026-10-26')).toMatchObject({ inAt: null, outAt: '18:00', status: 'REVIEW', reason: 'Punches outside the policy punch window are ignored' })
    expect(items.find((d) => d.date === '2026-10-27')).toMatchObject({ inAt: null, outAt: null, status: 'REVIEW', reason: 'Punches outside the policy punch window are ignored' })
    expect(items.find((d) => d.date === '2026-10-28')).toMatchObject({ inAt: '08:30', outAt: '19:30', status: 'READY' })
    await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, group)
    const day = (n: number) => prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: person.id, date: date(n) } }, select: { status: true, note: true } })
    expect(await day(26)).toMatchObject({ status: 'MISSED_PUNCH', note: expect.stringContaining('Ignored 07:40 - outside the punch window (in from 08:00, out until 20:00)') })
    expect(await day(27)).toMatchObject({ status: 'MISSED_PUNCH', note: expect.stringContaining('Ignored 07:30, 20:30') })
    expect(await day(28)).toMatchObject({ status: 'PRESENT' })
  })
})
