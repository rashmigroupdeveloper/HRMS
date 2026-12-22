import fs, { readFile, readdir } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { enqueueMail, mailJobs, sendMail, type Mail } from '#core/mail/mailer'
import { retryDueMails } from '#core/mail/retry'

const outbox = resolve(env.STORAGE_DIR, 'outbox')
const mail: Mail = {
  kind: 'PROBATION_REVIEW_DUE',
  to: 'reminder-qa@example.com', subject: 'Synthetic probation reminder', text: 'Review the synthetic employee.',
  attachments: [{ filename: 'review.txt', content: Buffer.from('Synthetic attachment'), contentType: 'text/plain' }],
}

// Only this test's queue row is returned to the worker. Existing test data is never drained.
async function queueOne() {
  // (never null here: this kind is not switched off)
  const { id } = (await enqueueMail(mail, SYSTEM_ACTOR, prisma))!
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
})
