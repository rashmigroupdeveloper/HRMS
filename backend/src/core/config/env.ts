import { existsSync } from 'node:fs'
import { createPublicKey } from 'node:crypto'
import { z } from 'zod'

// Load backend/.env in development (Node built-in). In production the real environment is used. Not in the tests: vitest.config.ts
// has loaded it already and taken SMTP_HOST out so tests never send real e-mail - loading it again here put it back
// (found 2026-11-23: test runs were talking to the real mail server).
if (existsSync('.env') && process.env.NODE_ENV !== 'test') process.loadEnvFile('.env')

const kentDirectionValue = z.union([z.string().trim().min(1).max(64), z.number().int()])
const kentWebhookProfile = z.strictObject({
  accountId: z.string().trim().min(1).max(64),
  timestampFormat: z.enum(['iso', 'unix-seconds', 'unix-ms']),
  directionField: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),
  inValue: kentDirectionValue,
  outValue: kentDirectionValue,
  noSelectionValue: kentDirectionValue.optional(),
  missingDirectionIsUnselected: z.boolean().default(false),
}).refine((profile) =>
  profile.inValue !== profile.outValue &&
  profile.noSelectionValue !== profile.inValue &&
  profile.noSelectionValue !== profile.outValue &&
  !['accountId', 'empId', 'deviceName', 'time'].includes(profile.directionField),
{ message: 'Use a separate direction field and distinct selection values' })

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5200),
  // The one account permitted to use Master Control. Unset = disabled; the account's current work email must also
  // be core_developers@rashmigroup.com. Pinning the id prevents an editable email from granting this capability.
  MASTER_CONTROL_ACCOUNT_ID: z.coerce.number().int().positive().optional(),
  MASTER_BACKUP_DIR: z.string().trim().min(1).optional(),
  MASTER_PG_BIN: z.string().trim().min(1).optional(),
  APP_RELEASE: z.string().trim().min(1).max(100).optional(),
  ATS_SSO_ORIGIN: z.url().refine(value => {
    const u = new URL(value)
    return u.origin === value && (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)))
  }).optional(),
  ATS_SSO_CLIENT_ID: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
  ATS_SSO_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/).optional(),
  ATS_DRAFT_BRIDGE_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/).optional(),
  ATS_DRAFT_BRIDGE_ACCOUNT_ID: z.coerce.number().int().positive().optional(),
  ATS_DRAFT_BRIDGE_ROLE_ID: z.coerce.number().int().positive().optional(),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  // Only for the automated tests (vitest.config.ts runs them with DATABASE_URL set to this) - never read by the app.
  // Its database name must end in _test: the tests add their own data to it on every run.
  TEST_DATABASE_URL: z.string().min(1).optional(),
  CORS_ORIGIN: z.string().default('http://localhost:5180'),
  KENT_SWIPE_API_ID: z.string().trim().min(1).max(128).optional(),
  KENT_SWIPE_PUBLIC_KEY_BASE64: z.base64().transform((value, ctx) => {
    try {
      const key = createPublicKey({ key: Buffer.from(value, 'base64'), type: 'spki', format: 'der' })
      if (key.asymmetricKeyType === 'rsa' && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048) return key
    } catch {
      // Report bad configuration without printing the supplied value.
    }
    ctx.addIssue({ code: 'custom', message: 'Use a base64 DER SPKI RSA public key (2048 bits or larger)' })
    return z.NEVER
  }).optional(),
  KENT_WEBHOOK_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/).optional(),
  KENT_WEBHOOK_PROFILE: z.string().transform((value, ctx): unknown => {
    try {
      return JSON.parse(value)
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Use a JSON object for the Kent webhook profile' })
      return z.NEVER
    }
  }).pipe(kentWebhookProfile).optional(),
  // 32 random bytes, base64. Encrypts Aadhaar / PAN / passport / bank account numbers.
  // Losing it makes that data unreadable - back it up somewhere safe, never commit it.
  DATA_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded'),
  // Folder for uploaded files (documents), relative to the backend folder or absolute. Back it up with the database.
  STORAGE_DIR: z.string().min(1).default('storage'),
  // Address of the web app as candidates open it - links in e-mails: the offer APP_URL/offer/<token>, the joining form
  // APP_URL/joining-form/<token>
  APP_URL: z.url().default('http://localhost:5180'),
  // Outgoing e-mail (offer letters, one-time codes). Without SMTP_HOST, .eml files are saved in STORAGE_DIR/outbox
  // instead of being sent (development / until IT gives the mail server details).
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  // true = TLS from the start (port 465); false = STARTTLS (port 587)
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  // Sender shown to candidates, e.g. "Rashmi Group HR <hr@rashmigroup.com>"
  MAIL_FROM: z.string().min(1).default('RashmiOne <no-reply@localhost>'),
  // The pretend date - development only, read by core/clock/pretend-clock.ts before the app starts and set with
  // `npm run pretend:date -w backend`. Unset = the real clock.
  PRETEND_NOW: z.string().min(1).optional(),
  PRETEND_SET_AT: z.string().min(1).optional(),
}).refine((e) => e.NODE_ENV !== 'production' || !e.PRETEND_NOW, { message: 'PRETEND_NOW is for development only', path: ['PRETEND_NOW'] })
  .refine((e) => {
    const count = [e.ATS_SSO_ORIGIN, e.ATS_SSO_CLIENT_ID, e.ATS_SSO_SECRET].filter(Boolean).length
    return count === 0 || (count === 3 && e.ATS_SSO_SECRET !== e.ATS_DRAFT_BRIDGE_SECRET &&
      (e.NODE_ENV !== 'production' || (e.ATS_SSO_ORIGIN?.startsWith('https://') && e.APP_URL.startsWith('https://'))))
  }, { path: ['ATS_SSO_SECRET'], message: 'Use a separate sign-in secret, client ID and origin together, with HTTPS in production' })
  .refine((e) => {
    const count = [e.ATS_DRAFT_BRIDGE_SECRET, e.ATS_DRAFT_BRIDGE_ACCOUNT_ID, e.ATS_DRAFT_BRIDGE_ROLE_ID].filter(Boolean).length
    return count === 0 || count === 3
  }, { path: ['ATS_DRAFT_BRIDGE_SECRET'], message: 'Configure the ATS bridge secret, account and role together' })
  .refine((e) => Boolean(e.KENT_SWIPE_API_ID) === Boolean(e.KENT_SWIPE_PUBLIC_KEY_BASE64), {
    message: 'Configure both the Kent swipe API ID and public key, or leave both unset',
    path: ['KENT_SWIPE_API_ID'],
  })
  .refine((e) => !e.KENT_WEBHOOK_PROFILE || Boolean(e.KENT_WEBHOOK_SECRET), {
    message: 'Configure the Kent webhook secret before setting its field profile',
    path: ['KENT_WEBHOOK_PROFILE'],
  })

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error(`Invalid environment variables:\n${z.prettifyError(parsed.error)}`)
  process.exit(1)
}

export const env = parsed.data
export type KentWebhookProfile = z.infer<typeof kentWebhookProfile>
