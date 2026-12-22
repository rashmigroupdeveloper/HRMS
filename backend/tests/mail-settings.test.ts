import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { enqueueMail, mailJobs, sendMail, type Mail } from '#core/mail/mailer'
import { withoutBlocked } from '#core/mail/switches'
import { mailSettingsService } from '#modules/mail-settings'
import { row, userWith } from './helpers/users.js'

// E-mail settings (the user, 2026-12-22): a kind of e-mail switched off is not sent, not kept for another try, and one
// already waiting is dropped; an address on the "never e-mail" list is taken out of every e-mail. One database for all
// the test files, one after another: the switches set here are removed at the end, and only kinds no other step of this
// file needs are switched.
const tag = Math.random().toString(36).slice(2, 8)
const outbox = resolve(env.STORAGE_DIR, 'outbox')
const KEYS = ['SHIFT_SWAPPED', 'APPROVAL_TO_APPROVE:OVERTIME', 'BACKGROUND_CHECKS_OPEN']
const address = (name: string) => `${name}-${tag}@example.com`

const groupAdmin = userWith({ id: 0, employeeCode: 'MAILADMIN' }, [{ access: { EMAIL_SETTINGS: 'WRITE' }, rows: [row(null, null, null)] }])
const groupViewer = userWith({ id: 0, employeeCode: 'MAILVIEW' }, [{ access: { EMAIL_SETTINGS: 'READ' }, rows: [row(null, null, null, 'READ')] }])
// Edit, but for one company only - the settings are the whole group's
const companyAdmin = userWith({ id: 0, employeeCode: 'MAILCO' }, [{ access: { EMAIL_SETTINGS: 'WRITE' }, rows: [row(1, null, null)] }])

const mailOf = (kind: Mail['kind'], to: string, subject: string): Mail => ({ kind, to, subject, text: 'Synthetic e-mail.' })
const outboxFiles = async () => new Set(await readdir(outbox).catch(() => [] as string[]))

afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  await prisma.mailSwitch.deleteMany({ where: { key: { in: KEYS } } })
  await prisma.mailBlockedAddress.deleteMany({ where: { email: { endsWith: `-${tag}@example.com` } } })
  await prisma.mailRetry.deleteMany({ where: { subject: { contains: tag } } })
})

describe('e-mail settings: who may see and change them', () => {
  it('needs the area for all companies - one company is not enough', async () => {
    await expect(mailSettingsService.getSettings(companyAdmin)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(mailSettingsService.setSwitches(companyAdmin, { keys: ['SHIFT_SWAPPED'], enabled: false })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(mailSettingsService.blockAddress(companyAdmin, { email: address('nobody') })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // View for all companies reads, and changes nothing
    expect((await mailSettingsService.getSettings(groupViewer)).mayChange).toBe(false)
    await expect(mailSettingsService.setSwitches(groupViewer, { keys: ['SHIFT_SWAPPED'], enabled: false })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('lists every kind, and refuses a switch for the sign-in e-mails or an unknown kind', async () => {
    const settings = await mailSettingsService.getSettings(groupAdmin)
    expect(settings.mayChange).toBe(true)
    expect(settings.types.find((t) => t.type === 'PASSWORD_RESET_CODE')).toMatchObject({ alwaysOn: true })
    expect(settings.types.find((t) => t.type === 'APPROVAL_TO_APPROVE')).toMatchObject({ perFeature: true })
    expect(settings.features.map((f) => f.feature)).toContain('HIRING')
    for (const key of ['PASSWORD_RESET_CODE', 'NEW_LOGIN', 'CANDIDATE_CODE', 'NOT_A_KIND', 'APPROVAL_TO_APPROVE', 'APPROVAL_TO_APPROVE:NOPE', 'SHIFT_SWAPPED:HIRING']) {
      await expect(mailSettingsService.setSwitches(groupAdmin, { keys: [key], enabled: false })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    }
    // one unknown key among several: none is switched
    await expect(mailSettingsService.setSwitches(groupAdmin, { keys: ['BACKGROUND_CHECKS_OPEN', 'NOT_A_KIND'], enabled: false })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await prisma.mailSwitch.findUnique({ where: { key: 'BACKGROUND_CHECKS_OPEN' } })).toBeNull()
  })
})

describe('a kind of e-mail switched off', () => {
  it('is not sent, not saved and not kept for another try - and goes out again once switched on', async () => {
    await mailSettingsService.setSwitches(groupAdmin, { keys: ['SHIFT_SWAPPED'], enabled: false })
    const subject = `Switched off ${tag}`
    const before = await outboxFiles()
    expect(await sendMail(mailOf('SHIFT_SWAPPED', address('swap'), subject))).toBe('SWITCHED_OFF')
    expect(await enqueueMail(mailOf('SHIFT_SWAPPED', address('swap'), subject), SYSTEM_ACTOR, prisma)).toBeNull()
    expect([...(await outboxFiles())].filter((name) => !before.has(name))).toHaveLength(0)
    expect(await prisma.mailRetry.count({ where: { subject } })).toBe(0)
    // another kind is not touched
    expect(await sendMail(mailOf('JOB_CHANGE_EFFECTIVE', address('swap'), `Other kind ${tag}`))).toBe('SAVED_TO_OUTBOX')

    await mailSettingsService.setSwitches(groupAdmin, { keys: ['SHIFT_SWAPPED'], enabled: true })
    expect(await sendMail(mailOf('SHIFT_SWAPPED', address('swap'), subject))).toBe('SAVED_TO_OUTBOX')
    const shown = (await mailSettingsService.getSettings(groupAdmin)).switches.find((s) => s.key === 'SHIFT_SWAPPED')
    expect(shown).toMatchObject({ enabled: true })
  })

  it('switches an approval notice for one kind of request only', async () => {
    await mailSettingsService.setSwitches(groupAdmin, { keys: ['APPROVAL_TO_APPROVE:OVERTIME'], enabled: false })
    expect(await sendMail(mailOf('APPROVAL_TO_APPROVE:OVERTIME', address('approver'), `To approve ${tag}`))).toBe('SWITCHED_OFF')
    expect(await sendMail(mailOf('APPROVAL_TO_APPROVE:LOANS', address('approver'), `To approve ${tag}`))).toBe('SAVED_TO_OUTBOX')
    expect(await sendMail(mailOf('APPROVAL_RESULT:OVERTIME', address('approver'), `Result ${tag}`))).toBe('SAVED_TO_OUTBOX')
  })

  it('drops an e-mail of that kind that was already waiting', async () => {
    const subject = `Waiting ${tag}`
    const kept = await enqueueMail(mailOf('BACKGROUND_CHECKS_OPEN', address('hr'), subject), SYSTEM_ACTOR, prisma)
    expect(kept).not.toBeNull()
    expect(await prisma.mailRetry.findUniqueOrThrow({ where: { id: kept!.id } })).toMatchObject({ mailKey: 'BACKGROUND_CHECKS_OPEN', status: 'PENDING' })
    await mailSettingsService.setSwitches(groupAdmin, { keys: ['BACKGROUND_CHECKS_OPEN'], enabled: false })
    // only this test's row goes to the worker - other waiting test data is never drained
    const waiting = await prisma.mailRetry.findUniqueOrThrow({ where: { id: kept!.id } })
    vi.spyOn(prisma.mailRetry, 'findMany').mockResolvedValueOnce([waiting])
    const before = await outboxFiles()
    expect(await mailJobs[0]!.run()).toContain('1 tried: 0 sent, 0 saved to outbox, 0 gave up; 1 dropped')
    expect(await prisma.mailRetry.findUnique({ where: { id: kept!.id } })).toBeNull()
    expect([...(await outboxFiles())].filter((name) => !before.has(name))).toHaveLength(0)
  })
})

describe('addresses that never get e-mail', () => {
  it('takes a listed address out of "to" and "cc", and sends nothing when nobody is left', async () => {
    const [ceo, hr, copied] = [address('ceo'), address('hr'), address('copied')]
    await mailSettingsService.blockAddress(groupAdmin, { email: ceo.toUpperCase(), note: 'Synthetic' })
    await expect(mailSettingsService.blockAddress(groupAdmin, { email: ceo })).rejects.toMatchObject({ code: 'CONFLICT' })

    // several addresses in one "to" (a probation reminder), in any case and with spaces
    expect(await withoutBlocked({ kind: 'PROBATION_REVIEW_DUE', to: `${ceo.toUpperCase()}, ${hr}`, cc: [ceo, copied] })).toMatchObject({ to: hr, cc: [copied] })
    // only copied people left: they become the "to"
    expect(await withoutBlocked({ kind: 'CANDIDATE_LETTER', to: ceo, cc: [copied] })).toEqual({ kind: 'CANDIDATE_LETTER', to: copied })
    expect(await withoutBlocked({ kind: 'PROBATION_REVIEW_DUE', to: ceo, cc: [ceo] })).toBeNull()
    // an e-mail kept before the switches came has no kind - the list still holds
    expect(await withoutBlocked({ to: `${ceo},${hr}` })).toMatchObject({ to: hr })

    const before = await outboxFiles()
    expect(await sendMail(mailOf('PROBATION_REVIEW_DUE', ceo, `Blocked ${tag}`))).toBe('BLOCKED')
    expect(await prisma.mailRetry.count({ where: { subject: `Blocked ${tag}` } })).toBe(0)
    expect(await sendMail(mailOf('PROBATION_REVIEW_DUE', `${ceo},${hr}`, `Partly blocked ${tag}`))).toBe('SAVED_TO_OUTBOX')
    const added = [...(await outboxFiles())].filter((name) => !before.has(name))
    expect(added).toHaveLength(1)
    const eml = await readFile(resolve(outbox, added[0]!), 'utf8')
    expect(eml).toContain(hr)
    expect(eml).not.toContain(ceo)

    // a sign-in e-mail still reaches a listed address
    expect(await sendMail(mailOf('PASSWORD_RESET_CODE', ceo, `Reset code ${tag}`))).toBe('SAVED_TO_OUTBOX')

    // taken off the list: e-mails go again
    const listed = (await mailSettingsService.getSettings(groupAdmin)).blocked.find((b) => b.email === ceo)
    expect(listed).toMatchObject({ note: 'Synthetic' })
    await mailSettingsService.unblockAddress(groupAdmin, { id: listed!.id })
    await expect(mailSettingsService.unblockAddress(groupAdmin, { id: listed!.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await sendMail(mailOf('PROBATION_REVIEW_DUE', ceo, `Unblocked ${tag}`))).toBe('SAVED_TO_OUTBOX')
  })
})
