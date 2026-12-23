import { lookup } from 'node:dns/promises'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import nodemailer from 'nodemailer'
import { env } from '../config/env.js'
import { runAfterSent, type AfterSent } from './after-sent.js'
import { keepForRetry, mailJobs as retryJobs, MAX_TRIES } from './retry.js'
import { isSwitchedOff, withoutBlocked } from './switches.js'
import type { MailKind } from './types.js'

// Outgoing e-mail. With SMTP_HOST set, e-mails go out through that mail server. Without it (development, or until
// IT gives the mail server details) nothing is sent: each e-mail is saved as an .eml file in <STORAGE_DIR>/outbox/
// (open it with any mail program) and a line is logged - so every flow can still be tested end to end.
// sendMail says which happened, so callers never tell HR an e-mail went out when it was only saved. When the mail
// server refuses an e-mail, it is kept and tried again by the worker (retry.ts, 2026-11-16); sendMail still fails, with
// a message saying so.
// Switches (the user, 2026-12-22): every e-mail names its kind. A kind switched off on the E-mail settings page is not
// sent, not saved and not kept for another try (SWITCHED_OFF); an address on the "never e-mail" list is taken out of the
// e-mail, and one left with nobody is not sent either (BLOCKED). Both are read at every send (the API and the worker are
// two processes), on the first try and on each later one - so an e-mail already waiting stops too.
// Delivered (2026-12-23): an e-mail's `afterSent` note runs once the mail server accepted it, on whichever try that is
// (after-sent.ts) - so what a module records about the e-mail ("e-mailed at") follows the real delivery.

export type MailDelivery = 'SENT' | 'SAVED_TO_OUTBOX' | 'SWITCHED_OFF' | 'BLOCKED'

export type MailAttachment = { filename: string; content: Buffer; contentType: string }

export type Mail = {
  // which kind of e-mail it is - the key of its switch (types.ts)
  kind: MailKind
  // one address, or several with commas between them
  to: string
  // copied on it (2026-12-17 - an approval request's first e-mail, to the colleagues its raiser named)
  cc?: string[]
  subject: string
  // Plain text body (every mail program can show it)
  text: string
  attachments?: MailAttachment[]
  // what to record once it is delivered (after-sent.ts) - kept with the e-mail for a later try, never sent
  afterSent?: AfterSent
}

const OUTBOX = resolve(env.STORAGE_DIR, 'outbox')

const outboxTransport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' })

// The mail server is found with the operating system's lookup (the one browsers use), not nodemailer's own DNS
// queries: on a PC whose DNS list holds a server that never answers (2026-11-20: Windows Internet Connection Sharing
// on 127.0.0.1), nodemailer's queries time out before its own fallback runs, and no e-mail leaves. Looked up on every
// send, so a changed address is picked up; the certificate is still checked against SMTP_HOST (servername).
async function smtpTransport(smtpHost: string) {
  const { address } = await lookup(smtpHost)
  return nodemailer.createTransport({
    host: address,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    tls: { servername: smtpHost },
    ...(env.SMTP_USER && { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } }),
  })
}

const transport = () => (env.SMTP_HOST ? smtpTransport(env.SMTP_HOST) : Promise.resolve(outboxTransport))

// Both direct sends and queued retries must finish the same delivery step. A stream alone is not an outbox.
// (an e-mail kept before the switches came has no kind: it is sent as before, less the addresses on the list)
async function deliverMail(mail: Mail): Promise<MailDelivery> {
  if (await isSwitchedOff(mail.kind)) {
    console.info(`[mail] ${mail.kind} e-mails are switched off - "${mail.subject}" not sent`)
    return 'SWITCHED_OFF'
  }
  const open = await withoutBlocked(mail)
  if (!open) {
    console.info(`[mail] "${mail.subject}" not sent - every address it was for is on the "never e-mail" list`)
    return 'BLOCKED'
  }
  const { kind: _kind, afterSent: _afterSent, ...message } = open
  const info = await (await transport()).sendMail({ from: env.MAIL_FROM, ...message })
  if (env.SMTP_HOST) return 'SENT'
  // Not sent: keep it in the outbox folder
  await mkdir(OUTBOX, { recursive: true })
  const file = join(OUTBOX, `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}.eml`)
  await writeFile(file, (info as unknown as { message: Buffer }).message)
  console.info(`[mail] SMTP_HOST is not set - e-mail to ${open.to} ("${mail.subject}") saved to ${file}`)
  return 'SAVED_TO_OUTBOX'
}

// What went wrong, in words HR can read (the user, 2026-12-14: the mail server's own text is too technical). The
// server's message stays in the log and as the error's cause, for IT.
function plainReason(error: unknown) {
  const code = (error as { code?: string } | null)?.code
  if (code === 'EAUTH') return 'the mail server did not accept the sign-in set up for sending e-mails (IT needs to check it)'
  if (code === 'EENVELOPE') return "the mail server did not accept the e-mail address it was sent to"
  if (code && ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EDNS'].includes(code)) {
    return 'the mail server could not be reached'
  }
  return 'the mail server refused it'
}

export async function sendMail(mail: Mail): Promise<MailDelivery> {
  let delivery: MailDelivery
  try {
    delivery = await deliverMail(mail)
  } catch (error) {
    console.error(`[mail] e-mail to ${mail.to} ("${mail.subject}") failed:`, error)
    if (!env.SMTP_HOST) throw error
    // kept with its afterSent note: the worker records the delivery when a later try goes through
    await keepForRetry(mail, error).catch((keepError: unknown) => console.error('[mail] could not keep the e-mail for a retry:', keepError))
    throw new Error(`${plainReason(error)}. It will be tried again automatically (up to ${MAX_TRIES} times).`, { cause: error })
  }
  // outside the try above: the e-mail is delivered - a failure to record it never keeps it to be sent again
  if (delivery === 'SENT') await runAfterSent(mail.afterSent)
  return delivery
}

// Why an e-mail did not go out, in words for the person who asked for it (HR sending a letter): shown instead of
// "e-mailed to ...", so they pass it on another way.
export function notSentReason(delivery: Exclude<MailDelivery, 'SENT'>) {
  if (delivery === 'SWITCHED_OFF') return 'E-mails of this kind are switched off (E-mail settings), so nothing was e-mailed.'
  if (delivery === 'BLOCKED') return 'The address is on the "never e-mail" list (E-mail settings), so nothing was e-mailed.'
  return 'E-mail is not set up on the server, so nothing was e-mailed (saved in the outbox folder).'
}

// Retries use delivery directly: failures update the existing row, never enqueue a duplicate.
export const mailJobs = retryJobs(deliverMail)

export { enqueueMail } from './retry.js'
export { registerAfterSent, type AfterSent } from './after-sent.js'

// Connection and authentication only. No envelope or message is sent.
export async function verifyTransport(){
 if(!env.SMTP_HOST)return 'Local outbox'
 try{await (await smtpTransport(env.SMTP_HOST)).verify();return 'SMTP connection verified'}
 catch{return 'SMTP verification failed'}
}
