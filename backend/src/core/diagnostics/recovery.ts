import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm } from 'node:fs/promises'
import { isAbsolute, join, sep } from 'node:path'
import { promisify } from 'node:util'
import { env } from '../config/env.js'

// Operator-supplied private encrypted volume. No path, command or database name comes from the browser.
async function locations() {
  const root = env.MASTER_BACKUP_DIR
  if (!root || !isAbsolute(root)) throw Error('Backup volume missing')
  const stat = await lstat(root)
  const vault = await realpath(root),
    files = await realpath(env.STORAGE_DIR)
  if (
    !stat.isDirectory() ||
    stat.mode & 0o077 ||
    stat.uid !== process.getuid?.() ||
    vault === files ||
    vault.startsWith(files + sep) ||
    files.startsWith(vault + sep) ||
    vault.startsWith(process.cwd() + sep)
  )
    throw Error('Unsafe backup location')
  return { vault, files }
}
export async function recoveryReady() {
  return locations().then(
    () => true,
    () => false,
  )
}
async function pg(tool: string, args: string[], database?: string) {
  const url = new URL(env.DATABASE_URL)
  const options = {
    PATH: process.env.PATH,
    NODE_ENV: env.NODE_ENV,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database ?? decodeURIComponent(url.pathname.slice(1)),
    PGSSLMODE: url.searchParams.get('sslmode') ?? 'prefer',
    PGCONNECT_TIMEOUT: '10',
  }
  return promisify(execFile)(env.MASTER_PG_BIN ? join(env.MASTER_PG_BIN, tool) : tool, args, {
    env: options,
    timeout: 15 * 60_000,
    maxBuffer: 1024 * 1024,
  })
}
async function digest(path: string) {
  if (!(await lstat(path)).isFile()) throw Error('Expected regular file')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
async function copyTree(source: string, destination: string) {
  if (!(await lstat(source)).isDirectory()) throw Error('Expected directory')
  await mkdir(destination, { mode: 0o700 })
  const hash = createHash('sha256')
  for (const name of (await readdir(source)).sort()) {
    const file = join(source, name),
      out = join(destination, name)
    const stat = await lstat(file)
    if (stat.isDirectory()) hash.update(JSON.stringify(['directory', name, await copyTree(file, out)]))
    else if (stat.isFile()) {
      await copyFile(file, out)
      const fingerprint = await digest(out)
      if (fingerprint !== (await digest(file))) throw Error('File changed during copy')
      hash.update(JSON.stringify(['file', name, fingerprint]))
    } else throw Error('Unsupported storage entry')
  }
  return hash.digest('hex')
}
export async function backup(id: number) {
  const { vault, files } = await locations()
  const temp = await mkdtemp(join(vault, '.capture-'))
  const dump = join(temp, 'database.dump')
  try {
    await pg('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '--file', dump])
    const fingerprint = (await digest(dump)) + ':' + (await copyTree(files, join(temp, 'files')))
    await rename(temp, join(vault, 'snapshot-' + id))
    return fingerprint
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
// Only ever restore to a freshly-created random database. Never clean or overwrite the source.
export async function drill(id: number, expected: string) {
  const { vault } = await locations()
  const snapshot = join(vault, 'snapshot-' + id)
  if (!(await lstat(snapshot)).isDirectory()) throw Error('Missing snapshot')
  const temp = await mkdtemp(join(vault, '.drill-'))
  const db = 'hrms_drill_' + randomUUID().replaceAll('-', '')
  try {
    const dump = join(snapshot, 'database.dump')
    const actual = (await digest(dump)) + ':' + (await copyTree(join(snapshot, 'files'), join(temp, 'files')))
    if (actual !== expected) throw Error('Snapshot mismatch')
    await pg('createdb', ['--template=template0', db])
    try {
      await pg('pg_restore', ['--exit-on-error', '--no-owner', '--no-privileges', '--dbname', db, dump], db)
      await pg('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT count(*) FROM master_operations'], db)
    } finally {
      await pg('dropdb', [db])
    }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
