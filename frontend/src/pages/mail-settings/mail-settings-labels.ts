import type { client } from '@/lib/orpc'

// E-mail settings (the user, 2026-12-22): the texts and helpers the page, its parts and its skeleton share.

export type MailSettings = Awaited<ReturnType<typeof client.mailSettings.get>>
export type MailTypeInfo = MailSettings['types'][number]

export const MAIL_SETTINGS_TITLE = 'E-mail settings'

export type MailTab = 'kinds' | 'approvals' | 'blocked'
// the page's tabs, in this order (they stay usable while the settings load)
export const MAIL_TABS: { value: MailTab; label: string }[] = [
  { value: 'kinds', label: 'E-mails' },
  { value: 'approvals', label: 'Approval notices' },
  { value: 'blocked', label: 'Never e-mail' },
]

// the approval notices' table (the skeleton draws the same headings)
export const REQUEST_TYPE_HEADING = 'Request type'
export const ALL_HEADING = 'All'
export const EVERY_REQUEST_TYPE = 'Every request type'
// the "never e-mail" list
export const BLOCKED_TITLE = 'Addresses that never get e-mail'
export const BLOCKED_HEADINGS = ['Address', 'Why', 'Added']

// An approval notice's switch is per request type: "<notice>:<feature>"
export const approvalKey = (type: string, feature: string) => `${type}:${feature}`

// A kind without a saved switch is on
export function switchReader(settings: Pick<MailSettings, 'switches'>) {
  const byKey = new Map(settings.switches.map((s) => [s.key, s]))
  return { isOn: (key: string) => byKey.get(key)?.enabled !== false, of: (key: string) => byKey.get(key) }
}
