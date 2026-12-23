import { prisma, type DbClient } from '../db/prisma.js'

// "When this e-mail is delivered, record it" (the user, 2026-12-23). An e-mail may carry a note naming an action and its
// data; the action runs once the mail server has accepted the e-mail (SENT) - on the first try (sendMail) or on a later
// one by the worker (retry.ts), however long the mail server was away. A module registers what its action does when it
// is loaded (core never imports a module); the API and the worker load the same modules, so both know every action.
// The note travels inside the e-mail - in the encrypted message of a kept e-mail - and never reaches the mail server.
// Saved to the outbox, switched off or blocked is not delivered: the action does not run.
// First user: offer letters - the letter's "e-mailed" time and the colleagues copied on it (OFFER_LETTER_EMAILED).

export type AfterSent = { action: string; data: unknown }

type Action = (data: unknown, db: DbClient) => Promise<void>

const actions = new Map<string, Action>()

export function registerAfterSent(action: string, run: Action) {
  actions.set(action, run)
}

// Runs the e-mail's action on `db`; throws when it fails. An action nobody registered is logged and skipped.
export async function performAfterSent(note: AfterSent | undefined, db: DbClient) {
  if (!note) return
  const run = actions.get(note.action)
  if (!run) {
    console.error(`[mail] an e-mail was delivered, but nothing is registered for its action ${note.action}`)
    return
  }
  await run(note.data, db)
}

// The same in a transaction of its own, never throwing: the e-mail is already delivered - a failure is logged, and the
// e-mail is never sent again for it (sendMail's first try).
export async function runAfterSent(note: AfterSent | undefined) {
  if (!note) return
  try {
    await prisma.$transaction((tx) => performAfterSent(note, tx))
  } catch (error) {
    console.error(`[mail] an e-mail was delivered, but recording it (${note.action}) failed:`, error)
  }
}
