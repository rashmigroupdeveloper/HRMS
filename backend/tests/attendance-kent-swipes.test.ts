import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { once } from 'node:events'
import { generateKeyPairSync, sign } from 'node:crypto'
import type { Server } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { cycleOf, loadLockState } from '../src/modules/attendance/days/days.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'

describe('signed Kent Lambda swipe API', () => {
  const keyPair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const apiId = 'test-kent-lambda'
  const previousId = env.KENT_SWIPE_API_ID
  const previousKey = env.KENT_SWIPE_PUBLIC_KEY_BASE64
  const previousSecret = env.KENT_WEBHOOK_SECRET
  const previousProfile = env.KENT_WEBHOOK_PROFILE
  const webhookSecret = 'synthetic-test-secret-for-kent-webhook-authentication'
  const webhookProfile = {
    accountId: '42',
    timestampFormat: 'iso',
    directionField: 'punchSelection',
    inValue: 'Entry',
    outValue: 'Exit',
    noSelectionValue: 2,
    missingDirectionIsUnselected: false,
  } as const
  const date = new Date('2026-05-04')
  let server: Server
  let url: string
  let webhookUrl: string
  let placement: { companyId: number; plantId: number }
  let employee: { id: number; employeeCode: string }

  beforeAll(async () => {
    const company = await createCompany()
    const plant = await createPlant(company.id)
    placement = { companyId: company.id, plantId: plant.id }
    env.KENT_SWIPE_API_ID = apiId
    env.KENT_SWIPE_PUBLIC_KEY_BASE64 = keyPair.publicKey
    server = createApp().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No test server address')
    url = `http://127.0.0.1:${address.port}/api/v2/attendance/asca/swipes`
    webhookUrl = `http://127.0.0.1:${address.port}/api/v2/attendance/kent/webhook`
  })

  beforeEach(async () => {
    employee = await createEmployee(placement)
    env.KENT_WEBHOOK_SECRET = webhookSecret
    env.KENT_WEBHOOK_PROFILE = webhookProfile
  })

  afterAll(async () => {
    env.KENT_SWIPE_API_ID = previousId
    env.KENT_SWIPE_PUBLIC_KEY_BASE64 = previousKey
    env.KENT_WEBHOOK_SECRET = previousSecret
    env.KENT_WEBHOOK_PROFILE = previousProfile
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await prisma.$disconnect()
  })

  const swipe = (time: string, direction: string) => `2026-05-04T${time}+05:30,${employee.employeeCode},Plant Door + A,${direction}`
  const signatureFor = (swipes: string) => sign('RSA-SHA1', Buffer.from(swipes), keyPair.privateKey).toString('base64')
  const send = (swipes: string, { id = apiId, signature = signatureFor(swipes) } = {}) => fetch(url, {
    method: 'POST',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    body: new URLSearchParams({ id, swipes, sign: signature }),
  })
  const stored = () => prisma.punch.findMany({
    where: { employeeId: employee.id },
    select: { direction: true, punchedAt: true, source: true, device: true, createdById: true, uploadId: true },
    orderBy: { punchedAt: 'asc' },
  })
  const day = () => prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: employee.id, date } } })
  const recognition = (time = '09:00:00.122', punchSelection?: string | number | null) => ({
    accountId: 42, empId: employee.employeeCode, deviceName: 'Plant Door + A',
    time: `2026-05-04T${time}+05:30`, punchSelection, employeeName: 'Synthetic employee',
  })
  const push = (body: unknown, secret = webhookSecret) => fetch(webhookUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  it('rejects an unconfigured endpoint, an unrelated caller and a tampered batch', async () => {
    const swipes = swipe('09:00:00.122', '1')
    env.KENT_SWIPE_API_ID = undefined
    try {
      expect((await send(swipes)).status).toBe(404)
    } finally {
      env.KENT_SWIPE_API_ID = apiId
    }
    expect((await send(swipes, { id: 'another-api' })).status).toBe(401)
    expect((await send(swipes, { signature: signatureFor(swipe('09:00:00.122', '0')) })).status).toBe(401)
    expect(await stored()).toEqual([])
  })

  it('stores only explicit selections, calculates the day and deduplicates concurrent retries', async () => {
    const inSwipe = swipe('09:00:00.122', '1')
    const outSwipe = swipe('18:00:00.781', '0')
    const swipes = [inSwipe, swipe('13:00:00.123', ''), swipe('14:00:00.123', '').slice(0, -1), outSwipe, inSwipe].join('\r\n')
    const responses = await Promise.all([send(swipes), send(swipes)])
    expect(responses.map(response => response.status)).toEqual([200, 200])
    expect(await Promise.all(responses.map(response => response.json()))).toEqual(expect.arrayContaining([
      { added: 2, duplicates: 1, ignored: 2 },
      { added: 0, duplicates: 3, ignored: 2 },
    ]))
    const firstIn = new Date('2026-05-04T03:30:00.122Z')
    const lastOut = new Date('2026-05-04T12:30:00.781Z')
    const source = { source: 'DEVICE', device: 'Plant Door + A', createdById: SYSTEM_ACTOR, uploadId: null }
    expect(await stored()).toEqual([
      { ...source, direction: 'IN', punchedAt: firstIn },
      { ...source, direction: 'OUT', punchedAt: lastOut },
    ])
    expect(await day()).toMatchObject({ firstIn, lastOut, punchCount: 2 })
    const ignored = await send(swipe('12:00:00.000', ''))
    expect(ignored.status).toBe(200)
    expect(await ignored.json()).toEqual({ added: 0, duplicates: 0, ignored: 1 })
  })

  it('rejects whole batches with invalid flags, unknown employee codes or conflicting evidence', async () => {
    expect((await send(swipe('09:00:00.122', '1'))).status).toBe(200)
    const newSwipe = swipe('12:00:00.000', '0')
    expect((await send([newSwipe, swipe('16:00:00.000', '2')].join('\n'))).status).toBe(400)
    const unmatched = '2026-05-04T16:00:00.000+05:30,UNMATCHED-KENT-TEST,Door,0'
    expect((await send([newSwipe, unmatched].join('\n'))).status).toBe(422)
    expect((await send([newSwipe, swipe('09:00:00.122', '0')].join('\n'))).status).toBe(409)
    expect(await stored()).toHaveLength(1)
  })

  it('saves another door\'s swipe of the same instant as a punch of its own (the user, 2026-12-15)', async () => {
    const otherDoor = `2026-05-04T09:00:00.122+05:30,${employee.employeeCode},Plant Door + B,1`
    const response = await send([swipe('09:00:00.122', '1'), otherDoor].join('\n'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ added: 2, duplicates: 0, ignored: 0 })
    expect((await stored()).map(punch => punch.device).sort()).toEqual(['Plant Door + A', 'Plant Door + B'])
    const retry = await send([swipe('09:00:00.122', '1'), otherDoor].join('\n'))
    expect(await retry.json()).toEqual({ added: 0, duplicates: 2, ignored: 0 })
  })

  it('retains late raw evidence while preserving saved locked attendance', async () => {
    expect((await send([swipe('09:00:00.122', '1'), swipe('18:00:00.781', '0')].join('\n'))).status).toBe(200)
    const snapshot = await day()
    const { startDay } = await loadLockState()
    const cycle = cycleOf(date, startDay)
    const lock = await prisma.attendanceMonthLock.create({
      data: { ...cycle, lockedAt: new Date(), lockedById: SYSTEM_ACTOR, createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR },
    })
    try {
      const response = await send(swipe('18:30:00.000', '0'))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ added: 1, duplicates: 0, ignored: 0 })
      expect(await stored()).toHaveLength(3)
      expect(await day()).toEqual(snapshot)
    } finally {
      await prisma.attendanceMonthLock.update({
        where: { id: lock.id },
        data: { unlockedAt: new Date(), unlockedById: SYSTEM_ACTOR, unlockReason: 'Test cleanup', updatedById: SYSTEM_ACTOR },
      })
    }
  })

  it('converts Kent JSON to the same swipe rows and deduplicates across transports', async () => {
    const response = await push([
      recognition('09:00:00.122', 'Entry'), recognition('18:00:00.781', 'Exit'),
      recognition('12:00:00.000', ''), recognition('13:00:00.000', null), recognition('14:00:00.000', 2),
    ])
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ added: 2, duplicates: 0, ignored: 3 })
    expect((await stored()).map(punch => punch.direction)).toEqual(['IN', 'OUT'])
    expect(await day()).toMatchObject({ punchCount: 2 })
    const retry = await send([swipe('09:00:00.122', '1'), swipe('18:00:00.781', '0')].join('\n'))
    expect(retry.status).toBe(200)
    expect(await retry.json()).toEqual({ added: 0, duplicates: 2, ignored: 0 })
  })

  it('fails closed for a missing profile, incorrect credentials or a different Kent account', async () => {
    const event = recognition('09:00:00.122', 'Entry')
    env.KENT_WEBHOOK_PROFILE = undefined
    expect((await push([event])).status).toBe(503)
    expect((await push([event], 'wrong-test-credential')).status).toBe(401)
    env.KENT_WEBHOOK_SECRET = undefined
    expect((await push([event])).status).toBe(404)
    env.KENT_WEBHOOK_SECRET = webhookSecret
    env.KENT_WEBHOOK_PROFILE = webhookProfile
    expect((await push([event], 'wrong-test-credential')).status).toBe(401)
    expect((await push([event, { ...event, accountId: 43 }])).status).toBe(403)
    expect(await stored()).toEqual([])
  })

  it('rejects missing and unfamiliar directions and malformed timestamps before saving any rows', async () => {
    const valid = recognition('09:00:00.122', 'Entry')
    expect((await push([valid, recognition('18:00:00.781')])).status).toBe(400)
    expect((await push([valid, recognition('18:00:00.781', 'Unknown')])).status).toBe(400)
    expect((await push([valid, { ...valid, time: `${valid.time},\n${swipe('13:00:00.000', '0')}` }])).status).toBe(400)
    expect(await stored()).toEqual([])
  })

  it('supports a confirmed epoch unit and omitted no-selection field', async () => {
    env.KENT_WEBHOOK_PROFILE = {
      ...webhookProfile, timestampFormat: 'unix-ms', inValue: 10, outValue: 20, missingDirectionIsUnselected: true,
    }
    const firstIn = new Date('2026-05-04T03:30:00.122Z')
    const lastOut = new Date('2026-05-04T12:30:00.781Z')
    const response = await push([
      { ...recognition('09:00:00.122', 10), time: firstIn.getTime() },
      { ...recognition('18:00:00.781', 20), time: String(lastOut.getTime()) },
      { ...recognition(), time: firstIn.getTime() },
    ])
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ added: 2, duplicates: 0, ignored: 1 })
    expect(await day()).toMatchObject({ firstIn, lastOut })
  })
})
