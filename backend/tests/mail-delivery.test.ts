import fs, { readFile, readdir } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { enqueueMail, mailJobs, sendMail, type Mail } from '#core/mail/mailer'
import { registerAfterSent } from '#core/mail/after-sent'
import { keepForRetry, retryDueMails } from '#core/mail/retry'

const outbox = resolve(env.STORAGE_DIR, 'outbox')
const mail: Mail = {
  kind: 'PROBATION_REVIEW_DUE',
  to: 'reminder-qa@example.com', subject: 'Synthetic probation reminder', text: 'Review the synthetic employee.',
  attachments: [{ filename: 'review.txt', content: Buffer.from('Synthetic attachment'), contentType: 'text/plain' }],
}

// Only this test's queue row is returned to the worker. Existing test data is never drained.
async function queueOne(m: Mail = mail) {
  // (never null here: this kind is not switched off)
  const { id } = (await enqueueMail(m, SYSTEM_ACTOR, prisma))!
  const row = await prisma.mailRetry.findUniqueOrThrow({ where: { id } })
  vi.spyOn(prisma.mailRetry, 'findMany').mockResolvedValueOnce([row])
  return id
}

afterEach(() => vi.restoreAllMocks())

describe('direct and queued mail delivery', () => {
  it('persists a readable direct email without claiming SMTP delivery', async () => {
    expect(env.SMTP_HOST).toBeUndefined()
    const before = new Set(await readdir(outbox).catch(() => [] as string[]))
    expect(await sendMail(mail)).toBe('SAVED_TO_OUTBOX')
    const added = (await readdir(outbox)).filter(name => !before.has(name))
    expect(added).toHaveLength(1)
    const eml = await readFile(resolve(outbox, added[0]!), 'utf8')
    expect(eml).toContain(mail.to)
    expect(eml).toContain(mail.subject)
    expect(eml).toContain(mail.text)
    expect(eml).toContain('review.txt')
  })

  it('saves queued reminders to the outbox before removing them, and counts saved separately', async () => {
    const id = await queueOne()
    const before = new Set(await readdir(outbox))
    expect(await mailJobs[0]!.run()).toContain('1 tried: 0 sent, 1 saved to outbox, 0 gave up')
    expect(await prisma.mailRetry.findUnique({ where: { id } })).toBeNull()
    const added = (await readdir(outbox)).filter(name => !before.has(name))
    expect(added).toHaveLength(1)
    const eml = await readFile(resolve(outbox, added[0]!), 'utf8')
    expect(eml).toContain(mail.to)
    expect(eml).toContain(mail.text)
    expect(eml).toContain('review.txt')
  })

  it('retains the encrypted reminder for retry when the outbox write fails', async () => {
    const id = await queueOne()
    // The test setup has already loaded the mailer. Update its live Node import without reloading the app.
    const write = vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(new Error('Synthetic outbox unavailable'))
    syncBuiltinESMExports()
    try {
      expect(await mailJobs[0]!.run()).toContain('1 tried: 0 sent, 0 saved to outbox, 0 gave up')
      expect(write).toHaveBeenCalledWith(expect.stringContaining(outbox), expect.any(Buffer))
    } finally {
      write.mockRestore()
      syncBuiltinESMExports()
    }
    const row = await prisma.mailRetry.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'Synthetic outbox unavailable' })
    expect(row.messageEncrypted).toBeTruthy()
    await prisma.mailRetry.delete({ where: { id } })
  })

  it('counts successful transport delivery as sent and removes the existing row', async () => {
    const id = await queueOne()
    const send = vi.fn(async () => 'SENT' as const)
    expect(await retryDueMails(send)).toContain('1 tried: 1 sent, 0 saved to outbox, 0 gave up')
    expect(send).toHaveBeenCalledWith(mail)
    expect(await prisma.mailRetry.findUnique({ where: { id } })).toBeNull()
  })

  it('keeps transport failures on the existing row without reporting success', async () => {
    const id = await queueOne()
    expect(await retryDueMails(async () => { throw new Error('Synthetic SMTP refusal') }))
      .toContain('1 tried: 0 sent, 0 saved to outbox, 0 gave up')
    expect(await prisma.mailRetry.findUniqueOrThrow({ where: { id } }))
      .toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'Synthetic SMTP refusal' })
    await prisma.mailRetry.delete({ where: { id } })
  })

  // the user, 2026-12-23: what the sender records about an e-mail follows its real delivery, on whichever try
  describe('the "when delivered" note', () => {
    const recorded: unknown[] = []
    registerAfterSent('TEST_DELIVERED', async (data) => { recorded.push(data) })
    registerAfterSent('TEST_BROKEN', async () => { throw new Error('Synthetic recording failure') })
    const noted = (action: string, data: unknown): Mail => ({ ...mail, afterSent: { action, data } })

    it('runs once a later try is delivered, and the note never reaches the mail server', async () => {
      recorded.length = 0
      const id = await queueOne(noted('TEST_DELIVERED', { letterId: 7 }))
      const send = vi.fn(async (_m: Mail) => 'SENT' as const)
      expect(await retryDueMails(send)).toContain('1 tried: 1 sent')
      expect(recorded).toEqual([{ letterId: 7 }])
      expect(await prisma.mailRetry.findUnique({ where: { id } })).toBeNull()
    })

    it('is kept with an e-mail the mail server refused, and runs when the worker delivers it', async () => {
      recorded.length = 0
      const before = await prisma.mailRetry.aggregate({ _max: { id: true } })
      await keepForRetry(noted('TEST_DELIVERED', { letterId: 11 }), new Error('Synthetic SMTP refusal'))
      const row = await prisma.mailRetry.findFirstOrThrow({ where: { id: { gt: before._max.id ?? 0 }, subject: mail.subject }, orderBy: { id: 'desc' } })
      vi.spyOn(prisma.mailRetry, 'findMany').mockResolvedValueOnce([row])
      expect(await retryDueMails(async () => 'SENT')).toContain('1 tried: 1 sent')
      expect(recorded).toEqual([{ letterId: 11 }])
      expect(await prisma.mailRetry.findUnique({ where: { id: row.id } })).toBeNull()
    })

    it('does not run when the e-mail is only saved to the outbox, or the try fails', async () => {
      recorded.length = 0
      await queueOne(noted('TEST_DELIVERED', { letterId: 8 }))
      expect(await mailJobs[0]!.run()).toContain('1 tried: 0 sent, 1 saved to outbox')
      const id = await queueOne(noted('TEST_DELIVERED', { letterId: 9 }))
      await retryDueMails(async () => { throw new Error('Synthetic SMTP refusal') })
      expect(recorded).toEqual([])
      await prisma.mailRetry.delete({ where: { id } })
    })

    it('still removes the delivered e-mail when recording it fails - it is never sent twice', async () => {
      const id = await queueOne(noted('TEST_BROKEN', {}))
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      expect(await retryDueMails(async () => 'SENT')).toContain('1 tried: 1 sent')
      expect(await prisma.mailRetry.findUnique({ where: { id } })).toBeNull()
      expect(log).toHaveBeenCalledWith(expect.stringContaining('recording it failed'), expect.any(Error))
    })

    it('the first try records nothing when the e-mail is only saved to the outbox', async () => {
      recorded.length = 0
      expect(await sendMail(noted('TEST_DELIVERED', { letterId: 10 }))).toBe('SAVED_TO_OUTBOX')
      expect(recorded).toEqual([])
    })
  })
})
