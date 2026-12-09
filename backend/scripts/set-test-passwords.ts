// TEST DATA ONLY - gives every login of a DEVELOPMENT database the same password, so testers can sign in as anyone
// from the login page's employee picker (the user, 2026-12-09: "change the password of all the employees and keep the
// same password for everyone"). Never run it on the live database.
//
//   npm run set:test-passwords -w backend                                             a rehearsal: lists who, changes nothing
//   npm run set:test-passwords -w backend -- --database <name> --password <password>  really sets it
//
// Who: every enabled login of an ACTIVE or ON_NOTICE employee (no new logins are made, leavers' logins are left alone).
// Each gets the password through accountsService.setPassword - not temporary (no "change your password" at the next
// sign-in), unlocked, and signed out everywhere (sessions are ended, the person running it too).
//
// It then writes the list into frontend/.env.development.local (git-ignored, read only by the development build):
//   VITE_TEST_PASSWORD   the shared password
//   VITE_TEST_EMPLOYEES  "CODE:Name - roles" of everyone above, comma separated - the login page's employee picker
//   VITE_TEST_ACCOUNTS   "CODE:password:Super Admin" of the Super Admin role holders - the one-click buttons
// Other lines of that file are kept. Restart the frontend dev server to see the new list.
// Prints codes and counts only.
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { env } from '#core/config/env'
import { prisma } from '#core/db/prisma'
import { accountsService } from '#modules/accounts'

const args = process.argv.slice(2)
const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const DATABASE = new URL(env.DATABASE_URL).pathname.slice(1)
const ENV_FILE = fileURLToPath(new URL('../../frontend/.env.development.local', import.meta.url))
const KEYS = ['VITE_TEST_PASSWORD', 'VITE_TEST_EMPLOYEES', 'VITE_TEST_ACCOUNTS']

// the env file's lists are split on "," and ":", and Vite expands "$" and cuts at "#" - none of them in a label
const clean = (text: string) => text.replace(/[,:$#"'`\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim()

async function logins() {
  // data access: a test-data script run on a development database - it covers every login by design
  const rows = await prisma.userAccount.findMany({
    where: { disabledAt: null, employee: { status: { in: ['ACTIVE', 'ON_NOTICE'] } } },
    select: {
      employee: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
      roles: { select: { role: { select: { name: true, isSuperAdmin: true } } }, orderBy: { role: { name: 'asc' } } },
    },
    orderBy: { employee: { employeeCode: 'asc' } },
  })
  return rows.map(({ employee: e, roles }) => ({
    code: e.employeeCode,
    name: clean([e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')),
    roles: roles.map(({ role }) => clean(role.name)),
    superAdmin: roles.some(({ role }) => role.isSuperAdmin),
  }))
}

function writeEnvFile(password: string, people: Awaited<ReturnType<typeof logins>>) {
  const kept = existsSync(ENV_FILE)
    ? readFileSync(ENV_FILE, 'utf8').split(/\r?\n/).filter((line) => !KEYS.some((key) => line.trimStart().startsWith(`${key}=`)))
    : []
  while (kept.length && kept.at(-1)!.trim() === '') kept.pop()
  const employees = people.map((p) => `${p.code}:${p.name}${p.roles.length ? ` - ${p.roles.join(' / ')}` : ''}`).join(',')
  const accounts = people.filter((p) => p.superAdmin).map((p) => `${p.code}:${password}:Super Admin`).join(',')
  const lines = [...kept, `VITE_TEST_PASSWORD=${password}`, `VITE_TEST_EMPLOYEES=${employees}`, `VITE_TEST_ACCOUNTS=${accounts}`, '']
  writeFileSync(ENV_FILE, lines.join('\n'))
}

async function main() {
  const password = value('--password')
  const really = password !== undefined || args.includes('--database')
  console.log(`Database: ${DATABASE}${really ? '' : '   (a rehearsal - add --database <name> --password <password> to really set it)'}`)
  const people = await logins()
  console.log(`Logins: ${people.length} (Super Admin role: ${people.filter((p) => p.superAdmin).map((p) => p.code).join(', ') || 'none'})`)
  if (!really) return
  if (env.NODE_ENV === 'production') throw new Error('Never in production')
  if (value('--database') !== DATABASE) throw new Error(`To change anything, name the database the environment points at: --database ${DATABASE}`)
  if (!password) throw new Error('Give the shared password: --password <password>')
  if (/[\s,:$#"'`\\]/.test(password)) throw new Error('The password may not contain spaces or any of , : $ # " \' ` \\ (they break the env file)')

  let done = 0
  for (const person of people) {
    await accountsService.setPassword(person.code, password, undefined, { temporary: false })
    if (++done % 25 === 0) console.log(`  ${done} / ${people.length}`)
  }
  console.log(`SET the password of ${done} logins (not temporary; their sessions were ended).`)
  writeEnvFile(password, people)
  console.log(`WROTE ${ENV_FILE} - restart the frontend dev server to see the list.`)
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
