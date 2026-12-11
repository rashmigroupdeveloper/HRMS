import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'

// Regularization windows for tests (2026-12-11 - every shift names a regularization policy, and a day may be regularized
// only inside its window). The test database is never wiped: each is found by its name or made once.
const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const FROM_THE_START = new Date(Date.UTC(2000, 0, 1))
// test files run side by side: two making the same row at once - the loser finds it the second time
const retried = <T>(make: () => Promise<T>) => make().catch(() => make())

// A policy open from each shift's end for years - for tests that are not about the window (a day already over can always
// be asked for; a day to come never). Written here, past the screen's limit of a month.
const WIDE = 'Tests - open from the shift end for years'
let policy: Promise<number> | null = null
export function testRegularizationPolicyId() {
  policy ??= retried(() => prisma.regularizationPolicy
    .upsert({ where: { name: WIDE }, create: { name: WIDE, opensAfterMinutes: 0, closeRule: 'AFTER_OPENING', openForMinutes: 10 * 366 * 1440, ...by }, update: {}, select: { id: true } })
    .then((p) => p.id))
  return policy
}

// The default week as the test database has it (09:00-18:00 with a 30-minute break, Monday to Saturday, Sunday off) on a
// shift following the wide policy
let week: Promise<number> | null = null
function wideWeekPatternId() {
  week ??= retried(async () => {
    const regularizationPolicyId = await testRegularizationPolicyId()
    const shift = await prisma.shift.upsert({ where: { code: 'TESTWIDE' }, create: { code: 'TESTWIDE', name: 'Tests - general, wide window', regularizationPolicyId, ...by }, update: {}, select: { id: true } })
    await prisma.shiftVersion.upsert({
      where: { shiftId_effectiveFrom: { shiftId: shift.id, effectiveFrom: FROM_THE_START } },
      create: { shiftId: shift.id, effectiveFrom: FROM_THE_START, startMinute: 540, endMinute: 1080, breakMinutes: 30, halfSplitMinute: null, ...by },
      update: {},
    })
    const name = 'Tests - general week, wide window'
    const pattern = (await prisma.rosterPattern.findFirst({ where: { name }, select: { id: true } })) ?? (await prisma.rosterPattern.create({ data: { name, ...by }, select: { id: true } }))
    await prisma.rosterPatternVersion.upsert({
      where: { patternId_effectiveFrom: { patternId: pattern.id, effectiveFrom: FROM_THE_START } },
      create: { patternId: pattern.id, effectiveFrom: FROM_THE_START, days: [shift.id, shift.id, shift.id, shift.id, shift.id, shift.id, 0], halfDays: [], ...by },
      update: {},
    })
    return pattern.id
  })
  return week
}

// These employees work the default week on a shift with the wide window, from long ago (without the lock checks - as on
// their joining day; the week lines up Monday-Sunday from 2020-01-06, a Monday)
export async function onWideWindow(employeeIds: number[]) {
  const patternId = await wideWeekPatternId()
  const effectiveFrom = new Date(Date.UTC(2020, 0, 6))
  for (const employeeId of employeeIds) {
    await prisma.shiftAssignment.upsert({
      where: { employeeId_effectiveFrom: { employeeId, effectiveFrom } },
      create: { employeeId, patternId, patternDay: 1, policyId: null, effectiveFrom, ...by },
      update: { patternId, patternDay: 1 },
    })
  }
}
