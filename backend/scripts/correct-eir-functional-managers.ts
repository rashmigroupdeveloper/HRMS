// Corrects functional managers from a prepared list (the 9 Dec 2026 EIR name column).
//
// A row is included only when Curr.Functionalmanagername matches exactly one employee
// marked Active in that EIR, and that person is not the employee named by the code
// in Curr.Functionalmanager. Blanks and names that match more than one person are
// left out of the list. This script checks the live rows again and writes nothing
// unless --apply is passed.
//
//   node --conditions=development --import tsx scripts/correct-eir-functional-managers.ts <corrections.json> [--apply]
//
// Refuses to run unless DATABASE_URL is the live database `hrms` on the SSH tunnel port 5434.
import { readFileSync } from 'node:fs'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'

type Correction = {
  employeeCode: string
  functionalManagerCode: string
  eirRow: number
  eirManagerName: string
}

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const file = args.find((arg) => !arg.startsWith('--'))
if (!file) {
  console.error('Usage: scripts/correct-eir-functional-managers.ts <corrections.json> [--apply]')
  process.exit(1)
}

const databaseUrl = process.env.DATABASE_URL ?? ''
let database: URL
try {
  database = new URL(databaseUrl.replace(/^postgres(ql)?:/, 'http:'))
} catch {
  console.error('DATABASE_URL is not a usable address')
  process.exit(1)
}
if (database.pathname !== '/hrms' || database.port !== '5434') {
  console.error('Refusing to run: expected the live database "hrms" through the tunnel on port 5434')
  process.exit(1)
}

const corrections = (JSON.parse(readFileSync(file, 'utf8')) as { rows: Correction[] }).rows
const nameOf = (person: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ')

const wantedCodes = [...new Set(corrections.flatMap((row) => [row.employeeCode, row.functionalManagerCode]))]
const people = await prisma.employee.findMany({
  where: { employeeCode: { in: wantedCodes } },
  select: {
    id: true,
    employeeCode: true,
    status: true,
    firstName: true,
    middleName: true,
    lastName: true,
    functionalManagerId: true,
    functionalManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
  },
})
const byCode = new Map(people.map((person) => [person.employeeCode, person]))
const subjectIds = corrections.flatMap((row) => byCode.get(row.employeeCode)?.id ?? [])
const openManagerChanges = await prisma.jobChangeRequest.findMany({
  where: {
    employeeId: { in: subjectIds },
    status: { in: ['PENDING', 'APPROVED'] },
    changedFields: { has: 'functionalManagerId' },
  },
  select: { employeeId: true, status: true },
})
const blocked = new Set(openManagerChanges.map((row) => row.employeeId))

type Planned = Correction & { employeeId: number; managerId: number; fromCode: string | null; fromName: string | null }
const planned: Planned[] = []
const skipped: { employeeCode: string; reason: string }[] = []

for (const row of corrections) {
  const employee = byCode.get(row.employeeCode)
  const manager = byCode.get(row.functionalManagerCode)
  if (!employee) {
    skipped.push({ employeeCode: row.employeeCode, reason: 'employee is not in HRMS' })
    continue
  }
  if (!manager) {
    skipped.push({ employeeCode: row.employeeCode, reason: `functional manager ${row.functionalManagerCode} is not in HRMS` })
    continue
  }
  if (manager.status === 'EXITED') {
    skipped.push({ employeeCode: row.employeeCode, reason: `${row.functionalManagerCode} has left` })
    continue
  }
  if (manager.id === employee.id) {
    skipped.push({ employeeCode: row.employeeCode, reason: 'would be their own functional manager' })
    continue
  }
  if (blocked.has(employee.id)) {
    skipped.push({ employeeCode: row.employeeCode, reason: 'an open job change already sets the functional manager' })
    continue
  }
  if (employee.functionalManagerId === manager.id) {
    skipped.push({ employeeCode: row.employeeCode, reason: 'already this functional manager' })
    continue
  }
  planned.push({
    ...row,
    employeeId: employee.id,
    managerId: manager.id,
    fromCode: employee.functionalManager?.employeeCode ?? null,
    fromName: employee.functionalManager ? nameOf(employee.functionalManager) : null,
  })
}

const reasonCounts = new Map<string, number>()
for (const row of skipped) reasonCounts.set(row.reason, (reasonCounts.get(row.reason) ?? 0) + 1)
console.log(`${apply ? 'Applying' : 'Dry run'}: ${planned.length} to update, ${skipped.length} skipped, of ${corrections.length} prepared rows`)
for (const [reason, count] of reasonCounts) console.log(`  skipped ${count}: ${reason}`)
for (const row of planned) {
  console.log(`${row.employeeCode}  ${row.fromCode ?? '(none)'} ${row.fromName ?? ''}  ->  ${row.functionalManagerCode} ${row.eirManagerName}  (EIR row ${row.eirRow})`)
}

if (!apply) {
  console.log('Nothing written. Pass --apply to update these functional managers.')
  await prisma.$disconnect()
  process.exit(0)
}

await prisma.$transaction(
  async (tx) => {
    for (const row of planned) {
      const managerId = await employeesService.resolveFunctionalManager(row.functionalManagerCode, row.employeeId, tx)
      await tx.employee.update({
        where: { id: row.employeeId },
        data: { functionalManagerId: managerId, updatedById: SYSTEM_ACTOR },
      })
      await employeesService.correctJobRecords(row.employeeId, { functionalManagerId: managerId }, SYSTEM_ACTOR, tx)
    }
  },
  { maxWait: 20_000, timeout: 120_000 },
)

const checked = await prisma.employee.findMany({
  where: { id: { in: planned.map((row) => row.employeeId) } },
  select: { employeeCode: true, functionalManager: { select: { employeeCode: true } } },
})
const after = new Map(checked.map((row) => [row.employeeCode, row.functionalManager?.employeeCode ?? null]))
const missed = planned.filter((row) => after.get(row.employeeCode) !== row.functionalManagerCode)
console.log(`Updated ${planned.length - missed.length} functional managers`)
if (missed.length) {
  console.error(`Still different: ${missed.map((row) => row.employeeCode).join(', ')}`)
  await prisma.$disconnect()
  process.exit(1)
}
await prisma.$disconnect()
