import { assertSelfService } from '#core/auth/access'
import * as locksRepository from '../locks/locks.repository.js'
import { ALL_OF_GROUP, assertGroupWide, hasLevelAt, levelOver, scopeOf, SYSTEM_SCOPE } from '#core/auth/scope'
import { env, type KentWebhookProfile } from '#core/config/env'
import type { CurrentUser } from '#core/rpc/procedures'
import { prisma, SYSTEM_ACTOR, type DbClient, type PunchDirection } from '#core/db/prisma'
import { createHash } from 'node:crypto'
import { reportFile, reportSheet } from '#core/excel/report'
import { readFirstSheet, type CellValue } from '#core/excel/workbook'
import { employeesService } from '#modules/employees'
import { clockOf, addDays, DAY_MS, localDay, wallClockToInstant, zonedInstant } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as daysService from '../days/days.service.js'
import * as recalculationsService from '../recalculations/recalculations.service.js'
import * as punchesRepository from './punches.repository.js'
import { kentSwipeRow, kentSwipeTimestamp, kentWebhookInput, MAX_KENT_SWIPE_ROWS, MAX_PUNCH_ROWS, type mobilePunchInput, type addManualPunchesInput, type uploadPunchesInput } from './punches.schema.js'

// Reviewed biometric files (2026-12-03): scope before disclosure, preserve source direction, skip exact
// duplicates, refuse conflicts, and revalidate a preview before committing. Never infer authority from Company text.

const DEFAULT_ZONE = 'Asia/Kolkata'
const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
const CODE_HEADERS = ['employeecode', 'empcode', 'empid', 'employeeid', 'ecode', 'code', 'employeeno', 'empno', 'userid', 'cardno']
const DATETIME_HEADERS = ['punchtime', 'punchdatetime', 'datetime', 'timestamp', 'logtime', 'logdatetime', 'swipetime', 'attendancetime']
const DATE_HEADERS = ['date', 'punchdate', 'logdate', 'attendancedate']
const TIME_HEADERS = ['time', 'punchtime', 'logtime', 'intime']
const DIRECTION_HEADERS = ['attendancetype', 'direction', 'inout', 'punchtype', 'eventtype']
const DEVICE_HEADERS = ['device', 'devicename', 'deviceid', 'door', 'terminal', 'machine', 'reader']
const LOCATION_HEADERS = ['location', 'site']
const SOURCE_HEADERS = ['source']

// The earliest and latest of many values in one pass. Never Math.min(...values): spreading a file's rows as arguments
// overflows the call stack near 100,000 values.
function spanOf(values: number[]) {
  let min = Infinity, max = -Infinity
  for (const v of values) { if (v < min) min = v; if (v > max) max = v }
  return { min, max }
}

// RFC-style quoted CSV, including multiline cells. Pick one delimiter from the header, never split all three.
function parseCsv(text: string): { headers: string[]; rows: { rowNumber: number; values: Record<string, CellValue> }[] } {
  const input = text.replace(/^\uFEFF/, '')
  const first = input.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0]!
  const records: { rowNumber: number; cells: string[] }[] = []
  let cells: string[] = [], cell = '', quoted = false, line = 1, start = 1
  const finish = () => { cells.push(cell.trim()); if (cells.some(Boolean)) records.push({ rowNumber: start, cells }); cells = []; cell = '' }
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!
    if (ch === '"') {
      if (quoted && input[i + 1] === '"') { cell += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && ch === delimiter) { cells.push(cell.trim()); cell = '' }
    else if (ch === '\n') { if (quoted) cell += ch; else { finish(); start = line + 1 }; line++ }
    else if (ch !== '\r') cell += ch
  }
  if (quoted) throw new Error('A quoted CSV cell is not closed')
  finish()
  const headers = records.shift()?.cells ?? []
  if (records.some(r => r.cells.length !== headers.length)) throw new Error('CSV rows must have the same columns as the header')
  return { headers, rows: records.map(r => ({ rowNumber: r.rowNumber, values: Object.fromEntries(headers.map((h, i) => [h, r.cells[i] || null])) })) }
}

// A wall-clock date + time from text: 16-11-2026 09:04[:ss] [AM|PM], 16/11/2026 ..., 2026-11-16 09:04 / 2026-11-16T09:04 -
// or an instant when the text carries a zone (Z or +05:30)
function parseText(value: string): { wall: Date } | { instant: Date } | null {
  const text = value.trim()
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(text) && /\d{4}-\d{2}-\d{2}T/.test(text)) {
    const instant = new Date(text)
    return Number.isNaN(instant.getTime()) ? null : { instant }
  }
  const m =
    text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/) ??
    text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/)
  if (!m) return null
  const ymdFirst = m[1]!.length === 4
  const [y, mo, d] = ymdFirst ? [Number(m[1]), Number(m[2]), Number(m[3])] : [Number(m[3]), Number(m[2]), Number(m[1])]
  let hour = Number(m[4])
  const ampm = m[7]?.toUpperCase()
  if (Number(m[5]) > 59 || Number(m[6] ?? 0) > 59 || (ampm && (hour < 1 || hour > 12))) return null
  if (ampm === 'PM' && hour < 12) hour += 12
  if (ampm === 'AM' && hour === 12) hour = 0
  const wall = new Date(Date.UTC(y, mo - 1, d, hour, Number(m[5]), Number(m[6] ?? 0)))
  // the day and the month as written (13-12-2025 read as month 13 would roll over into the next January)
  return wall.getUTCFullYear() === y && wall.getUTCDate() === d && wall.getUTCMonth() === mo - 1 && hour < 24 ? { wall } : null
}

// A date cell / text and a time cell / text together
function joinDateTime(date: CellValue, time: CellValue): { wall: Date } | null {
  let day: Date | null = null
  if (date instanceof Date) day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  else if (typeof date === 'string') {
    const parsed = parseText(`${date} 00:00`)
    if (parsed && 'wall' in parsed) day = parsed.wall
  }
  if (!day) return null
  let minutes: number | null = null
  if (time instanceof Date) minutes = time.getUTCHours() * 60 + time.getUTCMinutes() + time.getUTCSeconds() / 60
  else if (typeof time === 'number' && time >= 0 && time < 1) minutes = Math.round(time * 1440 * 60) / 60
  else if (typeof time === 'string') {
    const t = time.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?$/)
    if (t) {
      let hour = Number(t[1])
      if (Number(t[2]) > 59 || Number(t[3] ?? 0) > 59 || hour > 23 || (t[4] && (hour < 1 || hour > 12))) return null
      if (t[4]?.toUpperCase() === 'PM' && hour < 12) hour += 12
      if (t[4]?.toUpperCase() === 'AM' && hour === 12) hour = 0
      minutes = hour * 60 + Number(t[2]) + Number(t[3] ?? 0) / 60
    }
  }
  return minutes === null || minutes >= 1440 ? null : { wall: new Date(day.getTime() + minutes * 60_000) }
}

type ImportInput = z.infer<typeof uploadPunchesInput>
type ImportRow = { rowNumber: number; employeeId: number | null; employeeCode: string; punchedAt: Date; device: string | null; direction: PunchDirection; location: string | null; sourceLabel: string | null }
type ReviewRow = { rowNumber: number; employeeCode: string | null; time: string | null; device: string | null; location: string | null; sourceLabel: string | null; direction: PunchDirection | null; status: 'READY' | 'UNMATCHED' | 'DUPLICATE' | 'CONFLICT' | 'INVALID' | 'BLOCKED'; message: string }
type Evidence = { employeeId: number | null; employeeCode: string; punchedAt: Date; device: string | null; direction: PunchDirection | null }
// One punch is its employee (an unplaced code: the code) + time + machine (the user, 2026-12-15 - was employee + time: two
// machines at one gate may read one tap at the same time (a Kent Excel gives the minute), and both reads are kept; the database's key is the same)
const machineOf = (device: string | null) => device === null ? '-' : `=${device}`
const punchKey = (r: Evidence) => `${r.employeeId === null ? `code:${r.employeeCode}` : `employee:${r.employeeId}`}|${r.punchedAt.getTime()}|${machineOf(r.device)}`
const codeKey = (r: Evidence) => `code:${r.employeeCode}|${r.punchedAt.getTime()}|${machineOf(r.device)}`

// The one rule for new punches (a file and the Kent feed): each row against the punches saved and the rows before it. The
// same punch with the same In/Out and owner is a repeat - STORED (saved before) or REPEATED (earlier in this batch; `first`
// is that row); the same punch with another In/Out or owner is a CONFLICT for all its rows, never overwritten. A blank
// (Unknown) row beside an In or Out of the same punch is that tap redone with a choice - Kent's face scan submitted without
// choosing, then again choosing Out (the user, 2026-12-15): the In / Out is kept and the blank skipped as a repeat
// (`beside` - the In / Out it gave way to). A saved blank is never overwritten: an In / Out arriving after it is a CONFLICT.
function sortOutPunches<T extends Evidence>(rows: T[], stored: Evidence[]) {
  const saved = new Map<string, Evidence[]>()
  for (const r of stored) {
    for (const key of new Set([punchKey(r), codeKey(r)])) { const list = saved.get(key); if (list) list.push(r); else saved.set(key, [r]) }
  }
  const groups = new Map<string, T[]>()
  for (const r of rows) { const key = punchKey(r); const group = groups.get(key); if (group) group.push(r); else groups.set(key, [r]) }
  const outcome = new Map<T, { status: 'NEW' | 'STORED' | 'REPEATED' | 'CONFLICT'; first: T; beside: PunchDirection | null }>()
  for (const group of groups.values()) {
    const labelled = group.filter(r => r.direction !== 'UNKNOWN'), kept = labelled.length ? labelled : group
    const first = kept[0]!, match = saved.get(punchKey(first)) ?? saved.get(codeKey(first))
    // a saved punch agrees when it is the same owner and In / Out, or when what arrives is only blank
    const agrees = (s: Evidence) => s.employeeId === first.employeeId && (s.direction === first.direction || first.direction === 'UNKNOWN')
    const conflict = kept.some(r => r.direction !== first.direction) || !!match?.some(s => !agrees(s))
    const savedLabel = match?.find(s => s.direction === 'IN' || s.direction === 'OUT')?.direction ?? null
    for (const r of group) {
      const beside = r.direction !== 'UNKNOWN' ? null : first.direction === 'IN' || first.direction === 'OUT' ? first.direction : savedLabel
      outcome.set(r, { status: conflict ? 'CONFLICT' : match ? 'STORED' : r !== first ? 'REPEATED' : 'NEW', first, beside })
    }
  }
  return outcome
}
const groupAccess = (viewer: CurrentUser, level: 'READ' | 'WRITE') => { const have = levelOver(viewer, 'ATTENDANCE_SETUP', ALL_OF_GROUP); return have === 'WRITE' || (have === 'READ' && level === 'READ') }

// Translate Kent's confirmed JSON fields to the same rows accepted by the signed swipe endpoint.
export function ingestKentWebhook(body: unknown, profile: KentWebhookProfile) {
  const payload = kentWebhookInput.safeParse(body)
  if (!payload.success) throw new ORPCError('BAD_REQUEST', { message: 'Expected Kent recognition records with accountId, empId, deviceName and time' })
  const swipes = payload.data.map((event, index) => {
    const row = index + 1
    if (String(event.accountId) !== profile.accountId) {
      throw new ORPCError('FORBIDDEN', { message: `Unexpected Kent account on row ${row}` })
    }
    const rawDirection = Object.hasOwn(event, profile.directionField) ? event[profile.directionField] : undefined
    const direction = typeof rawDirection === 'string' ? rawDirection.trim() : rawDirection
    const unselected = direction === null || direction === '' ||
      (direction === undefined ? profile.missingDirectionIsUnselected : direction === profile.noSelectionValue)
    if (!unselected && direction !== profile.inValue && direction !== profile.outValue) {
      throw new ORPCError('BAD_REQUEST', { message: `Missing or unrecognised Kent direction on row ${row}` })
    }
    const flag = unselected ? '' : direction === profile.inValue ? '1' : '0'
    let timestamp = String(event.time)
    if (profile.timestampFormat !== 'iso') {
      const epoch = /^\d+$/.test(timestamp) ? Number(timestamp) : NaN
      const time = new Date(profile.timestampFormat === 'unix-seconds' ? epoch * 1000 : epoch)
      if (!Number.isSafeInteger(epoch) || !Number.isFinite(time.getTime())) {
        throw new ORPCError('BAD_REQUEST', { message: `Invalid Kent timestamp on row ${row}` })
      }
      timestamp = time.toISOString()
    }
    if (!kentSwipeTimestamp.safeParse(timestamp).success) {
      throw new ORPCError('BAD_REQUEST', { message: `Invalid Kent timestamp on row ${row}` })
    }
    return [timestamp, event.empId, event.deviceName, flag].join(',')
  })
  return ingestKentSwipes(swipes.join('\n'))
}

// Both machine routes use greytHR-format swipes internally and accept only explicit attendance evidence.
export async function ingestKentSwipes(swipes: string) {
  const rows = swipes.split(/\r?\n/).flatMap((line, index) => line.trim() ? [{ line, rowNumber: index + 1 }] : [])
  if (!rows.length || rows.length > MAX_KENT_SWIPE_ROWS) {
    throw new ORPCError('BAD_REQUEST', { message: `Send 1 to ${MAX_KENT_SWIPE_ROWS} swipe rows` })
  }

  const now = Date.now()
  const selected = rows.flatMap(({ line, rowNumber }) => {
    const fields = line.split(',').map(field => field.trim())
    if (fields.length === 3 || (fields.length === 4 && fields[3] === '')) return []
    const parsed = kentSwipeRow.safeParse(fields)
    if (!parsed.success) throw new ORPCError('BAD_REQUEST', { message: `Invalid swipe on line ${rowNumber}` })
    const [timestamp, code, device, flag] = parsed.data
    const punchedAt = new Date(timestamp)
    if (!Number.isFinite(punchedAt.getTime()) || punchedAt.getUTCFullYear() < 2000 || punchedAt.getTime() > now + 10 * 60_000) {
      throw new ORPCError('BAD_REQUEST', { message: `Invalid swipe timestamp on line ${rowNumber}` })
    }
    const direction: PunchDirection = flag === '1' ? 'IN' : 'OUT'
    return [{ rowNumber, employeeCode: code.toUpperCase(), punchedAt, device, direction }]
  })
  const ignored = rows.length - selected.length
  if (!selected.length) return { added: 0, duplicates: 0, ignored }

  const times = spanOf(selected.map(r => r.punchedAt.getTime()))
  if (times.max - times.min > 62 * DAY_MS) {
    throw new ORPCError('BAD_REQUEST', { message: 'Selected swipes must span at most 62 days per batch' })
  }

  return prisma.$transaction(async tx => {
    await punchesRepository.holdImport(tx)
    const ids = await employeesService.mapCodesToIds(selected.map(r => r.employeeCode), tx)
    const candidates = selected.map(r => {
      const employeeId = ids.get(r.employeeCode)
      if (employeeId === undefined) throw new ORPCError('UNPROCESSABLE_CONTENT', { status: 422, message: `Unmatched employee code on line ${r.rowNumber}` })
      return { ...r, employeeId }
    })
    // the same machine's tap again is a repeat; another machine's read of the same instant is a punch of its own
    const outcome = sortOutPunches(candidates, await punchesRepository.findExisting(candidates, tx))
    const conflict = candidates.find(r => outcome.get(r)!.status === 'CONFLICT')
    if (conflict) throw new ORPCError('CONFLICT', { message: `Conflicting evidence on line ${conflict.rowNumber}` })
    const addedRows = candidates.filter(r => outcome.get(r)!.status === 'NEW')
    if (addedRows.length) {
      const added = await punchesRepository.addPunches(
        addedRows.map(({ rowNumber: _row, ...r }) => ({ ...r, source: 'DEVICE' as const })), SYSTEM_ACTOR, tx,
      )
      if (added !== addedRows.length) throw new ORPCError('CONFLICT', { message: 'Swipe evidence changed during ingestion' })
      const employeeIds = [...new Set(addedRows.map(r => r.employeeId))]
      const people = await employeesService.listAttendancePeople({
        scope: SYSTEM_SCOPE, ids: employeeIds, from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)),
      }, tx)
      const zones = new Map(people.map(p => [p.id, p.timezone]))
      const workDays = spanOf(addedRows.map(r => localDay(r.punchedAt, zones.get(r.employeeId) ?? DEFAULT_ZONE).getTime()))
      await daysService.recompute(employeeIds, addDays(new Date(workDays.min), -1), addDays(new Date(workDays.max), 1), { db: tx })
    }
    return { added: addedRows.length, duplicates: candidates.length - addedRows.length, ignored }
  }, { timeout: 120_000 })
}

async function readImportFile(file: File) {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new ORPCError('BAD_REQUEST', { message: 'Choose a non-empty file up to 10 MB' })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const isCsv = /\.(csv|txt)$/i.test(file.name) || bytes[0] !== 0x50 || bytes[1] !== 0x4b
  try { return { bytes, sheet: isCsv ? parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) : await readFirstSheet(bytes) } }
  catch (error) { throw new ORPCError('BAD_REQUEST', { message: error instanceof Error ? error.message : 'The file cannot be read' }) }
}

// The file's review: each row's decision and the rows to save, then (`days`) the day-by-day In / Out. `read`: the file
// already read; `days: false` leaves the day review out - the import's second check under the lock (`decided` is what
// it compares).
async function prepareImport({ file }: ImportInput, viewer: CurrentUser, db?: DbClient, { read, days = true }: { read?: Awaited<ReturnType<typeof readImportFile>>; days?: boolean } = {}) {
  const { bytes, sheet } = read ?? await readImportFile(file)
  if (new Set(sheet.headers.map(norm)).size !== sheet.headers.length) throw new ORPCError('BAD_REQUEST', { message: 'Column headers must be unique' })
  const find = (names: string[], except?: string) => sheet.headers.find(h => names.includes(norm(h)) && h !== except)
  const codeHeader = find(CODE_HEADERS), dateTimeHeader = find(DATETIME_HEADERS), dateHeader = find(DATE_HEADERS)
  const timeHeader = dateHeader ? find(TIME_HEADERS, dateHeader) : undefined
  const deviceHeader = find(DEVICE_HEADERS), directionHeader = find(DIRECTION_HEADERS)
  const locationHeader = find(LOCATION_HEADERS), sourceHeader = find(SOURCE_HEADERS)
  if (!codeHeader) throw new ORPCError('BAD_REQUEST', { message: 'No employee code column found. Use Employee ID, Employee code or Emp Code.' })
  if (!dateTimeHeader && !(dateHeader && timeHeader)) throw new ORPCError('BAD_REQUEST', { message: 'Use a Punch time column, or separate Date and Time columns.' })
  if (!sheet.rows.length || sheet.rows.length > MAX_PUNCH_ROWS) throw new ORPCError('BAD_REQUEST', { message: `Choose a file with 1 to ${MAX_PUNCH_ROWS.toLocaleString('en-IN')} punch rows` })
  const codes = [...new Set(sheet.rows.map(r => String(r.values[codeHeader] ?? '').trim().toUpperCase()).filter(Boolean))]
  const ids = await employeesService.mapCodesToIds(codes, db)
  const people = ids.size ? await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [...new Set(ids.values())], from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) }, db) : []
  const personOf = new Map(people.map(p => [p.id, p]))
  const keepUnmatched = groupAccess(viewer, 'WRITE')
  const review: ReviewRow[] = [], candidates: ImportRow[] = []
  const clocks = new Map<string, Intl.DateTimeFormat>()
  const lock = await daysService.loadLockState(db)
  for (const { rowNumber, values } of sheet.rows) {
    const code = String(values[codeHeader] ?? '').trim().toUpperCase()
    const employeeId = ids.get(code) ?? null, person = employeeId === null ? undefined : personOf.get(employeeId)
    const base: ReviewRow = { rowNumber, employeeCode: code || null, time: null, device: null, location: null, sourceLabel: null, direction: null, status: 'INVALID', message: '' }
    if (!code || code.length > 50) { review.push({ ...base, message: 'Employee code is missing or too long' }); continue }
    // Outside scope and unknown identities have the same response for a scoped importer. Never expose other staff.
    if ((employeeId !== null && (!person || !hasLevelAt(viewer, 'ATTENDANCE_SETUP', daysService.placementOf(person), 'WRITE'))) || (employeeId === null && !keepUnmatched)) {
      review.push({ ...base, employeeCode: null, status: 'BLOCKED', message: 'Employee cannot be imported within your access. Ask an authorised group operator to review this row.' }); continue
    }
    if (employeeId === null) { review.push({ ...base, status: 'UNMATCHED', message: 'No employee matches this code. Correct the source or employee record, then preview again. No time zone is guessed and this row will not be imported.' }); continue }
    const zone = person?.timezone ?? DEFAULT_ZONE
    let punchedAt: Date | null = null
    const cell = dateTimeHeader ? values[dateTimeHeader] : null
    if (cell instanceof Date && cell.getUTCFullYear() >= 2000) punchedAt = wallClockToInstant(cell, zone)
    else if (typeof cell === 'string') { const parsed = parseText(cell); punchedAt = parsed ? ('instant' in parsed ? parsed.instant : wallClockToInstant(parsed.wall, zone)) : null }
    if (!punchedAt && dateHeader && timeHeader) { const joined = joinDateTime(values[dateHeader] ?? null, values[timeHeader] ?? null); punchedAt = joined ? wallClockToInstant(joined.wall, zone) : null }
    if (!punchedAt || Number.isNaN(punchedAt.getTime()) || punchedAt.getUTCFullYear() < 2000 || punchedAt.getTime() > Date.now() + 10 * 60_000) {
      review.push({ ...base, message: 'Invalid date/time or a future punch. Dates use day/month/year; time uses hours:minutes.' }); continue
    }
    const calendarDay = localDay(punchedAt, zone)
    if ([addDays(calendarDay, -1), calendarDay, addDays(calendarDay, 1)].every(d => daysService.isLockedDay(d, lock))) {
      review.push({ ...base, status: 'BLOCKED', message: 'Punch belongs to a locked attendance period' }); continue
    }
    const raw = directionHeader ? String(values[directionHeader] ?? '').trim().toUpperCase() : ''
    const direction = raw === '' || raw === 'UNKNOWN' ? 'UNKNOWN' : raw === 'IN' ? 'IN' : raw === 'OUT' ? 'OUT' : null
    if (!direction) { review.push({ ...base, message: 'Attendance Type must be In, Out or blank. Numeric device codes need an explicit vendor mapping.' }); continue }
    const device = deviceHeader ? String(values[deviceHeader] ?? '').trim() || null : null
    if (device && device.length > 200) { review.push({ ...base, message: 'Device name must be 200 characters or less' }); continue }
    const location = locationHeader ? String(values[locationHeader] ?? '').trim() || null : null
    if (location && location.length > 200) { review.push({ ...base, message: 'Location must be 200 characters or less' }); continue }
    const sourceLabel = sourceHeader ? String(values[sourceHeader] ?? '').trim() || null : null
    if (sourceLabel && sourceLabel.length > 100) { review.push({ ...base, message: 'Source must be 100 characters or less' }); continue }
    let clock = clocks.get(zone)
    if (!clock) { clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); clocks.set(zone, clock) }
    candidates.push({ rowNumber, employeeId, employeeCode: code, punchedAt, device, direction, location, sourceLabel })
    review.push({ ...base, time: `${calendarDay.toISOString().slice(0, 10)} ${clock.format(punchedAt)} · ${zone}`, device, location, sourceLabel, direction, status: 'READY', message: direction === 'UNKNOWN' ? 'Unknown tap retained in history and ignored when calculating In/Out pairs.' : 'Ready to import' })
  }
  // before the stored punches are read: the duplicate check loads the people's punches across the file's span
  const span = spanOf(candidates.map(r => r.punchedAt.getTime()))
  if (candidates.length && span.max - span.min > 62 * DAY_MS) throw new ORPCError('BAD_REQUEST', { message: 'Use one attendance period per file (up to 62 days)' })
  const outcome = sortOutPunches(candidates, await punchesRepository.findExisting(candidates, db))
  const rowOf = new Map(review.map(r => [r.rowNumber, r])), rows: ImportRow[] = []
  for (const r of candidates) {
    const { status, first, beside } = outcome.get(r)!, item = rowOf.get(r.rowNumber)!
    const label = beside === 'IN' ? 'In' : 'Out'
    if (status === 'CONFLICT') { item.status = 'CONFLICT'; item.message = 'The same machine has this employee at this time with another In/Out or owner. Nothing is overwritten; reconcile the source.' }
    else if (status === 'STORED') { item.status = 'DUPLICATE'; item.message = beside ? `Blank In/Out beside a saved ${label} of the same machine and time; skipped` : 'Already stored; skipped' }
    else if (status === 'REPEATED') { item.status = 'DUPLICATE'; item.message = beside ? `Blank In/Out beside the ${label} of row ${first.rowNumber} (same machine and time); the ${label} is kept` : `Repeated in this file (first row ${first.rowNumber}); skipped` }
    else rows.push(r)
  }
  const daily = days ? await daysService.previewPunchDays(people, candidates.map(r => ({ employeeId: r.employeeId, punchedAt: r.punchedAt, rowNumber: r.rowNumber, conflict: rowOf.get(r.rowNumber)!.status === 'CONFLICT' })), rows, lock, db) : []
  const duplicates = review.filter(r => r.status === 'DUPLICATE').length
  const skipped = review.filter(r => ['INVALID', 'BLOCKED', 'CONFLICT', 'UNMATCHED'].includes(r.status)).length
  const decided = JSON.stringify({ rows: rows.map(r => [r.rowNumber, r.employeeId, r.punchedAt, r.direction]), decisions: review.map(r => [r.rowNumber, r.status]) })
  const token = createHash('sha256').update(bytes).update(JSON.stringify({ viewer: viewer.accountId, role: viewer.activeRoleId, rows: rows.map(r => [r.rowNumber, r.employeeId, r.punchedAt, r.direction]), decisions: review.map(r => [r.rowNumber, r.status]), daily })).digest('hex')
  const dates = candidates.map(r => rowOf.get(r.rowNumber)!.time!.slice(0, 10)).sort()
  return { rows, review, daily, decided, read: { bytes, sheet }, zoneOf: new Map(people.map(p => [p.id, p.timezone])), plantOf: new Map(people.map(p => [p.id, p.plantId])), summary: { rowCount: sheet.rows.length, ready: rows.length, duplicates, skipped, conflicts: review.filter(r => r.status === 'CONFLICT').length, unknownDirections: rows.filter(r => r.direction === 'UNKNOWN').length, unmatchedCodes: new Set(review.filter(r => r.status === 'UNMATCHED').map(r => r.employeeCode)).size, employees: new Set(candidates.filter(r => r.employeeId !== null).map(r => r.employeeId)).size, from: dates[0] ?? null, to: dates.at(-1) ?? null, deviceCount: new Set(candidates.map(r => r.device).filter(Boolean)).size, directionColumn: !!directionHeader, reviewToken: token } }
}

// Expand punch recomputation to all active employees in the uploaded plant(s) within the uploader's Edit scope
// so employees with zero biometric rows in that export are marked absent/weekly-off/holiday before Month Lock.
async function expandPlantEmployeeIds(matchedIds: number[], plantIds: number[], from: Date, to: Date, viewer: CurrentUser) {
  if (!plantIds.length) return matchedIds
  const scope = scopeOf(viewer, 'ATTENDANCE_SETUP', 'WRITE')
  const plantPeople = await employeesService.listAttendancePeople({ scope, plantIds, from, to })
  return [...new Set([...matchedIds, ...plantPeople.map(p => p.id)])]
}

export async function previewPunches(input: ImportInput, viewer: CurrentUser) {
  const prepared = await prepareImport(input, viewer)
  const issues = prepared.review.filter(r => r.status !== 'READY' || r.direction === 'UNKNOWN')
  const search = input.search?.toLowerCase() ?? ''
  const filtered = prepared.daily.filter(r => (!input.onlyReview || r.status === 'REVIEW') && (!search || `${r.employeeCode} ${r.employee}`.toLowerCase().includes(search)))
  const pages = Math.max(1, Math.ceil(filtered.length / 50)), page = Math.min(input.page ?? 1, pages)
  return { ...prepared.summary, daily: { items: filtered.slice((page - 1) * 50, page * 50).map(({ evidenceKey: _key, ...r }) => r), total: filtered.length, all: prepared.daily.length, needsReview: prepared.daily.filter(r => r.status === 'REVIEW').length, page, pages }, issues: issues.slice(0, 100), issueCount: issues.length, sample: prepared.review.filter(r => r.status === 'READY').slice(0, 20) }
}

export async function exportReview(input: ImportInput, viewer: CurrentUser) {
  const p = await prepareImport(input, viewer)
  return reportFile([reportSheet('Daily In and Out', p.daily, [
    { header: 'Employee code', value: r => r.employeeCode, text: true }, { header: 'Employee', value: r => r.employee, width: 28 },
    { header: 'Work date', value: r => r.date }, { header: 'Time zone', value: r => r.timezone }, { header: 'Shift', value: r => r.shift },
    { header: 'First In', value: r => r.inAt }, { header: 'Last Out', value: r => r.outAt }, { header: 'Out next day', value: r => r.outNextDay ? 'Yes' : 'No' },
    { header: 'Worked minutes (preview)', value: r => r.workedMinutes }, { header: 'Punches', value: r => r.punchCount },
    { header: 'Review status', value: r => r.status === 'READY' ? 'Complete pair' : 'Needs review' }, { header: 'Reason', value: r => r.reason, width: 36 }, { header: 'Attendance locked', value: r => r.locked ? 'Yes' : 'No' },
  ]), reportSheet('Punch review', p.review, [
    { header: 'Source row', value: r => r.rowNumber }, { header: 'Employee code', text: true, value: r => r.employeeCode },
    { header: 'Timestamp and zone', width: 42, value: r => r.time }, { header: 'Device', width: 28, value: r => r.device }, { header: 'Location', width: 20, value: r => r.location }, { header: 'Source', value: r => r.sourceLabel },
    { header: 'Direction', value: r => r.direction === 'IN' ? 'In' : r.direction === 'OUT' ? 'Out' : r.direction === 'UNKNOWN' ? 'Unknown' : '' }, { header: 'Result', value: r => ({ READY: 'Ready', UNMATCHED: 'Unmatched code', DUPLICATE: 'Duplicate', CONFLICT: 'Conflicting evidence', INVALID: 'Invalid row', BLOCKED: 'Blocked' })[r.status] }, { header: 'Review note', width: 75, value: r => r.message },
  ])], { title: 'Raw punch import review', preparedBy: `${viewer.name} (${viewer.employeeCode})`, coverage: 'All rows from this supplied file, revalidated against current Attendance setup Edit scope. Outside-scope identities and values are hidden. No punches are saved by this report.', filters: [{ label: 'File', value: input.file.name }] }, 'punch-import-review')
}

export async function uploadPunches(input: ImportInput, viewer: CurrentUser) {
  if (!input.reviewToken) throw new ORPCError('BAD_REQUEST', { message: 'Preview this file before importing it' })
  // The whole review again before the import lock - reading the file and the day-by-day review are the slow part (a
  // 76,000-row file ran past the transaction's 2 minutes, 2026-12-15) - then, under the lock, only each row's decision
  // again: whatever was saved in between (another file, the Kent feed, a month lock) shows there.
  const reviewed = await prepareImport(input, viewer)
  if (reviewed.summary.reviewToken !== input.reviewToken) throw new ORPCError('CONFLICT', { message: 'The import changed since preview. Review it again before saving.' })
  const prepared = await prisma.$transaction(async tx => {
    await punchesRepository.holdImport(tx)
    const p = await prepareImport(input, viewer, tx, { read: reviewed.read, days: false })
    if (p.decided !== reviewed.decided) throw new ORPCError('CONFLICT', { message: 'The import changed since preview. Review it again before saving.' })
    if (!p.rows.length) throw new ORPCError('BAD_REQUEST', { message: 'No new punches are ready to import' })
    const upload = await punchesRepository.createUpload({ fileName: input.file.name, rowCount: p.summary.rowCount }, viewer.employeeId, tx)
    const added = await punchesRepository.addPunches(p.rows.map(({ rowNumber: _row, ...r }) => ({ ...r, source: 'UPLOAD' as const, uploadId: upload.id })), viewer.employeeId, tx)
    if (added !== p.rows.length) throw new ORPCError('CONFLICT', { message: 'Punch evidence changed while importing. Preview the file again.' })
    await punchesRepository.finishUpload(upload.id, { addedCount: added, duplicateCount: p.summary.duplicates, unmatchedCount: 0 }, viewer.employeeId, tx)
    // the days of the file's people (and their plants') are worked out again - saved with the punches as a background run
    // for many people, at once after the save for a few (2026-12-15: a big file ran past the gateway's wait)
    const matched = p.rows.filter(r => r.employeeId !== null)
    let after: recalculationsService.Planned | null = null
    if (matched.length) {
      const matchedIds = [...new Set(matched.map(r => r.employeeId!))]
      const days = spanOf(matched.map(r => localDay(r.punchedAt, p.zoneOf.get(r.employeeId!) ?? DEFAULT_ZONE).getTime()))
      const from = addDays(new Date(days.min), -1)
      const to = addDays(new Date(days.max), 1)
      const plantIds = [...new Set(matchedIds.map(id => p.plantOf.get(id)).filter((id): id is number => id !== undefined))]
      const targetIds = await expandPlantEmployeeIds(matchedIds, plantIds, from, to, viewer)
      after = await recalculationsService.plan({ reason: `Punch file ${input.file.name}`, employeeIds: targetIds, from, to }, viewer.employeeId, tx)
    }
    return { ...p, uploadId: upload.id, added, after }
  }, { timeout: 120_000 })
  // Raw import is durable. A calculation failure must not encourage importing the file a second time.
  let recalculated = !prepared.after?.queued
  try { await prepared.after?.run() } catch { recalculated = false }
  return { ...reviewed.summary, uploadId: prepared.uploadId, added: prepared.added, recalculated, queued: !!prepared.after?.queued, errors: prepared.review.filter(r => ['INVALID', 'BLOCKED', 'CONFLICT', 'UNMATCHED'].includes(r.status)).slice(0, 50).map(r => `Row ${r.rowNumber}: ${r.message}`) }
}

// Explicit recovery for a durable raw upload whose subsequent calculation failed; never insert its punches again.
export async function recalculateUpload(uploadId: number, viewer: CurrentUser) {
  const upload = await punchesRepository.findUpload(uploadId)
  if (!upload || (upload.createdById !== viewer.employeeId && !groupAccess(viewer, 'WRITE'))) throw new ORPCError('NOT_FOUND', { message: 'No accessible punch upload found' })
  const [rows, total] = await Promise.all([punchesRepository.listUploadPunches(uploadId, scopeOf(viewer, 'ATTENDANCE_SETUP', 'WRITE')), punchesRepository.countUploadMatched(uploadId)])
  if (rows.length !== total) throw new ORPCError('FORBIDDEN', { message: 'Attendance setup Edit must cover every employee in this upload before recalculating it' })
  const ids = [...new Set(rows.flatMap(r => r.employeeId === null ? [] : [r.employeeId]))]
  if (ids.length) {
    const people = await employeesService.listAttendancePeople({ scope: scopeOf(viewer, 'ATTENDANCE_SETUP', 'WRITE'), ids, from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) })
    const zones = new Map(people.map(p => [p.id, p.timezone]))
    const dates = spanOf(rows.map(r => localDay(r.punchedAt, zones.get(r.employeeId!) ?? DEFAULT_ZONE).getTime()))
    const from = addDays(new Date(dates.min), -1)
    const to = addDays(new Date(dates.max), 1)
    const plantIds = [...new Set(people.map(p => p.plantId))]
    const targetIds = await expandPlantEmployeeIds(ids, plantIds, from, to, viewer)
    // at once for a few people, in the background for many (2026-12-15)
    const after = await recalculationsService.plan({ reason: `Punch file ${upload.fileName} (recalculation retried)`, employeeIds: targetIds, from, to }, viewer.employeeId, prisma)
    await after.run()
    return { recalculated: !after.queued, queued: after.queued }
  }
  return { recalculated: true, queued: false }
}

// Punches typed by hand for one employee on one day - for testing the attendance (the user, 2026-11-22). Never in
// production: there a punch comes only from the machines. Stored like an uploaded punch (the same punch is kept once),
// marked with the device "Manual entry (testing)"; the day is worked out again.
export async function addManualPunches({ employeeCode, date, times }: z.infer<typeof addManualPunchesInput>, viewer: CurrentUser) {
  if (env.NODE_ENV === 'production') throw new ORPCError('FORBIDDEN', { message: 'Punches can be typed by hand only on a test system' })
  const ids = await employeesService.mapCodesToIds([employeeCode])
  const employeeId = ids.get(employeeCode)
  const [person] = employeeId ? await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [employeeId], from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) }) : []
  if (!person) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  // Attendance setup Edit covering the employee (data access)
  daysService.assertAttendanceEdit(viewer, person, 'ATTENDANCE_SETUP')
  await daysService.assertOpenDays([date])
  const punchedAt = [...new Set(times)].map((minutes) => zonedInstant(date, minutes, person.timezone))
  if (punchedAt.some((t) => t.getTime() > Date.now() + 10 * 60_000)) throw new ORPCError('BAD_REQUEST', { message: 'A punch cannot be in the future' })
  const added = await punchesRepository.addPunches(
    punchedAt.map((t) => ({ employeeId: person.id, employeeCode: person.employeeCode, punchedAt: t, device: 'Manual entry (testing)', source: 'UPLOAD' as const, uploadId: null })),
    viewer.employeeId,
  )
  await daysService.recompute([person.id], addDays(date, -1), date)
  return { added, duplicates: punchedAt.length - added }
}

export async function listUploads(viewer: CurrentUser) {
  const rows = await punchesRepository.listUploads(30, groupAccess(viewer, 'READ') ? null : viewer.employeeId)
  const person = await employeesService.lookupPeople(rows.map((r) => r.createdById))
  return rows.map(({ createdById, ...row }) => ({ ...row, by: person(createdById) }))
}

export function listUnmatched(viewer: CurrentUser) {
  return groupAccess(viewer, 'READ') ? punchesRepository.listUnmatched() : Promise.resolve([])
}

// The punches of a code that matched no employee go to this employee; their days are worked out again
export async function linkUnmatched({ code, employeeCode }: { code: string; employeeCode: string }, viewer: CurrentUser) {
  assertGroupWide(viewer, 'ATTENDANCE_SETUP', 'Unmatched punch linking')
  const actorId = viewer.employeeId
  const employeeId = (await employeesService.mapCodesToIds([employeeCode])).get(employeeCode)
  if (!employeeId) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  // Attendance setup Edit covering the employee (data access)
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [employeeId], from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) })
  if (!person) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  daysService.assertAttendanceEdit(viewer, person, 'ATTENDANCE_SETUP')
  const times = await prisma.$transaction(async tx => { await punchesRepository.holdImport(tx); return punchesRepository.linkCode(code.toUpperCase(), employeeId, actorId, tx) })
  if (!times.length) throw new ORPCError('NOT_FOUND', { message: `No unmatched punches with code ${code}` })
  const span = spanOf(times.map((t) => t.getTime()))
  const from = new Date(span.min - DAY_MS)
  const to = new Date(span.max + DAY_MS)
  await daysService.recompute([employeeId], new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())), new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate())))
  return { linked: times.length }
}


// Where an employee stands for punching from the phone now: their location, its local day and the punch type that applies -
// their own, else their location's (Attendance setup > Geofencing, 2026-12-29). Null: not employed that day.
export async function mobileStanding(employeeId: number, now: Date, db?: DbClient) {
  const person = await punchesRepository.mobilePlacement(employeeId, db)
  if (!person) return null
  const site = person.workLocation
  const timezone = site?.timezone ?? DEFAULT_ZONE
  const day = localDay(now, timezone)
  if (!['ACTIVE', 'ON_NOTICE'].includes(person.status) || person.dateOfJoining > day || (person.dateOfLeaving && person.dateOfLeaving < day)) return null
  return { site, timezone, day, employeeCode: person.employeeCode, mode: person.punchMode?.mode ?? site?.punchMode ?? 'OFF' }
}

async function assignedSite(viewer: CurrentUser, now: Date, db?: DbClient) {
  const standing = await mobileStanding(viewer.employeeId, now, db)
  const site = standing?.site
  if (!site?.isActive || site.latitude === null || site.longitude === null || !site.radiusMeters || standing?.mode !== 'GEOFENCED') return null
  return { ...site, latitude: site.latitude, longitude: site.longitude, radiusMeters: site.radiusMeters, day: standing.day, employeeCode: standing.employeeCode }
}

export async function mobileSite(viewer: CurrentUser, now: Date) {
  if (viewer.activeRoleId !== null) return null
  const site = await assignedSite(viewer, now)
  return site && { name: site.name, radiusMeters: site.radiusMeters, timezone: site.timezone }
}

type Coordinates = { latitude: number; longitude: number }

// Great-circle distance. The entire reported accuracy circle must fit inside the site's radius.
function distanceBetween(a: Coordinates, b: Coordinates) {
  const rad = Math.PI / 180
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)))
}

// One punch from the phone at a time (the import and month locks), at the server's time, from a reading just taken
export async function holdMobilePunch(capturedAt: Date, tx: DbClient) {
  await punchesRepository.holdImport(tx)
  await locksRepository.holdState(tx)
  const punchedAt = new Date()
  const age = punchedAt.getTime() - capturedAt.getTime()
  if (age < -5000 || age > 60_000) throw new ORPCError('BAD_REQUEST', { message: 'Get a fresh location and check your phone clock.' })
  return punchedAt
}

// Saves the punch (never its coordinates) and works the days around it out again
export async function saveMobilePunch(
  punch: { employeeId: number; employeeCode: string; direction: 'IN' | 'OUT'; punchedAt: Date; day: Date; timezone: string; workLocationId: number | null; distanceMeters: number | null; accuracyMeters: number },
  tx: DbClient,
) {
  const { day, timezone, ...row } = punch
  await daysService.assertOpenDays([day], await daysService.loadLockState(tx))
  const recent = await punchesRepository.recentMobilePunch(row.employeeId, new Date(row.punchedAt.getTime() - 60_000), tx)
  if (recent?.direction === row.direction) throw new ORPCError('CONFLICT', { message: 'Already recorded this punch in the last minute.' })
  const added = await punchesRepository.addPunches([{ ...row, source: 'MOBILE' }], row.employeeId, tx)
  if (!added) throw new ORPCError('CONFLICT', { message: 'A punch already exists at this time.' })
  await daysService.recompute([row.employeeId], addDays(day, -1), addDays(day, 1), { db: tx, localToday: day })
  return { direction: row.direction, time: clockOf(row.punchedAt, timezone) }
}

export async function mobilePunch(input: z.infer<typeof mobilePunchInput>, viewer: CurrentUser) {
  assertSelfService(viewer)
  return prisma.$transaction(async tx => {
    const punchedAt = await holdMobilePunch(input.capturedAt, tx)
    const site = await assignedSite(viewer, punchedAt, tx)
    if (!site) throw new ORPCError('FORBIDDEN', { message: 'Mobile attendance is unavailable at your assigned work location.' })
    const distanceMeters = distanceBetween(site, input)
    if (distanceMeters > site.radiusMeters) throw new ORPCError('FORBIDDEN', { message: 'Outside your assigned site. Move inside or contact HR.' })
    if (distanceMeters + input.accuracyMeters > site.radiusMeters) throw new ORPCError('BAD_REQUEST', { message: 'Location is too uncertain. Enable precise location and try closer to the site centre.' })
    return saveMobilePunch({
      employeeId: viewer.employeeId, employeeCode: site.employeeCode, direction: input.direction, punchedAt, day: site.day, timezone: site.timezone,
      workLocationId: site.id, distanceMeters, accuracyMeters: input.accuracyMeters,
    }, tx)
  }, { timeout: 30_000 })
}
