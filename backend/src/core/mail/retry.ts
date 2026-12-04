import { outsideTransaction } from '../audit/capture.js'
import { decrypt, encrypt } from '../crypto/encryption.js'
import { createdBy, prisma, SYSTEM_ACTOR, updatedBy, type ActorId, type DbClient } from '../db/prisma.js'
import type { Job } from '../jobs/scheduler.js'
import type { Mail, MailDelivery } from './mailer.js'

// Trying a failed e-mail again (2026-11-16, inspired by the old HRMS's mail queue): an e-mail the mail server refused
// is kept (encrypted - it may hold a temporary password or a code) and tried again by the worker after 1, 5, 15 and 60
// minutes - 5 tries in all. Sent or saved to the local outbox: the row goes only after delivery completes.
// After the last try: FAILED, the message wiped, kept 30 days for the record. The callers still tell HR the e-mail could not be sent now (and that it will be tried again).

export const MAX_TRIES = 5
const WAIT_MINUTES = [1, 5, 15, 60]
const KEEP_FAILED_DAYS = 30

type StoredMail = Omit<Mail, 'attachments'> & { attachments?: { filename: string; content: string; contentType: string }[] }

const nextAttempt = (tries: number) => new Date(Date.now() + (WAIT_MINUTES[tries - 1] ?? 60) * 60_000)

// Keeps an e-mail that failed on its first try. Saved on its own (not undone with the step that sent it).
export async function keepForRetry(mail: Mail, error: unknown) {
  const stored: StoredMail = { ...mail, attachments: mail.attachments?.map((a) => ({ ...a, content: a.content.toString('base64') })) }
  await outsideTransaction(() =>
    prisma.mailRetry.create({
      data: {
        recipient: mail.to,
        subject: mail.subject.slice(0, 300),
        messageEncrypted: encrypt(JSON.stringify(stored)),
        status: 'PENDING',
        attempts: 1,
        nextAttemptAt: nextAttempt(1),
        lastError: String((error as Error)?.message ?? error).slice(0, 500),
        ...createdBy(SYSTEM_ACTOR),
      },
    }),
  )
}

// Durable enqueue for workflow reminders. The owning workflow saves its checkpoint in the same transaction;
// the existing mail worker owns delivery/retries, so a transient SMTP failure cannot enqueue the reminder twice.
export async function enqueueMail(mail: Mail, actorId: ActorId, db: DbClient) {
  const stored: StoredMail = { ...mail, attachments: mail.attachments?.map(a => ({ ...a, content: a.content.toString('base64') })) }
  return db.mailRetry.create({ data: { recipient: mail.to, subject: mail.subject.slice(0, 300), messageEncrypted: encrypt(JSON.stringify(stored)), status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), ...createdBy(actorId) }, select: { id: true } })
}

// The worker: tries the waiting e-mails that are due; removes old failed ones. `send` is the real sending (mailer).
export async function retryDueMails(send: (mail: Mail) => Promise<MailDelivery>) {
  const due = await prisma.mailRetry.findMany({
    where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
    orderBy: { nextAttemptAt: 'asc' },
    take: 50,
    select: { id: true, attempts: true, messageEncrypted: true },
  })
  let sent = 0
  let saved = 0
  let failed = 0
  for (const row of due) {
    const stored = JSON.parse(decrypt(row.messageEncrypted!)) as StoredMail
    const mail: Mail = { ...stored, attachments: stored.attachments?.map((a) => ({ ...a, content: Buffer.from(a.content, 'base64') })) }
    try {
      const delivery = await send(mail)
      await prisma.mailRetry.delete({ where: { id: row.id } })
      if (delivery === 'SENT') sent++
      else saved++
    } catch (error) {
      const attempts = row.attempts + 1
      const last = attempts >= MAX_TRIES
      if (last) failed++
      await prisma.mailRetry.update({
        where: { id: row.id },
        data: {
          attempts,
          lastError: String((error as Error)?.message ?? error).slice(0, 500),
          ...(last ? { status: 'FAILED', messageEncrypted: null } : { nextAttemptAt: nextAttempt(attempts) }),
          ...updatedBy(SYSTEM_ACTOR),
        },
      })
    }
  }
  const cleared = await prisma.mailRetry.deleteMany({ where: { status: 'FAILED', updatedAt: { lt: new Date(Date.now() - KEEP_FAILED_DAYS * 86_400_000) } } })
  return `${due.length} tried: ${sent} sent, ${saved} saved to outbox, ${failed} gave up${cleared.count ? `; ${cleared.count} old failed removed` : ''}`
}

export function mailJobs(send: (mail: Mail) => Promise<MailDelivery>): Job[] {
  return [{ name: 'mail.retryFailedMails', schedule: { everyMinutes: 1 }, run: () => retryDueMails(send) }]
}
