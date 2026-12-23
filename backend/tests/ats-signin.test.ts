import { createHash, randomBytes, randomInt } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { jwtVerify } from 'jose'
import { expect, it } from 'vitest'
import { env } from '#core/config/env'
import { createdBy, prisma, updatedBy } from '#core/db/prisma'
import * as ats from '../src/modules/accounts/ats-signin.service.js'
import { createCompany, createPlant, createEmployee } from './helpers/organization.js'
import { giveLogin } from './helpers/approvals.js'
import { userWith, row } from './helpers/users.js'

it('binds a verified ATS account to one live session, consumes codes once and revokes on unlink', async ({ onTestFinished }) => {
  const company = await createCompany()
  const plant = await createPlant(company.id)
  const place = { companyId: company.id, plantId: plant.id }
  const manager = await createEmployee(place)
  const admin = userWith(await createEmployee(place), [{ access: { ACCESS: 'WRITE' }, rows: [row(null, null, null)] }])
  const account = await giveLogin(manager.id, [])
  const opaque = () => randomBytes(32).toString('base64url')
  const session = await prisma.session.create({
    data: { accountId: account.id, tokenHash: opaque(), expiresAt: new Date(Date.now() + 600000), ...createdBy(manager.id) },
    select: { id: true },
  })
  const viewer = { ...userWith(manager, []), accountId: account.id, sessionId: session.id }
  const employeeCode = manager.employeeCode
  const email = employeeCode.toLowerCase() + '@example.invalid'
  await prisma.employee.update({ where: { id: manager.id }, data: { workEmail: email, ...updatedBy(0) } })
  const secret = opaque()
  const subject = String(randomInt(1000000, 2000000000))
  const server = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer ' + secret) res.writeHead(401)
    res.end(JSON.stringify({ employeeCode, email, subject, name: 'Manager' }))
  }).listen(0, '127.0.0.1')
  const previous = { ATS_SSO_SECRET: env.ATS_SSO_SECRET, ATS_SSO_ORIGIN: env.ATS_SSO_ORIGIN, ATS_SSO_CLIENT_ID: env.ATS_SSO_CLIENT_ID }
  onTestFinished(() => { server.close(); Object.assign(env, previous) })
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Missing test server')
  const origin = 'http://127.0.0.1:' + address.port
  Object.assign(env, { ATS_SSO_SECRET: secret, ATS_SSO_ORIGIN: origin, ATS_SSO_CLIENT_ID: 'ats-test' })
  const request = { employeeCode, subject, action: 'link' as const, expectedLinkId: null }
  await expect(ats.inspect(viewer, employeeCode)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await expect(ats.change({ ...admin, passwordConfirmedUntil: null }, request)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  await ats.change(admin, request)
  const client = { clientId: 'ats-test', redirectUri: origin + '/api/hrms/sso/callback' }
  const verifier = opaque()
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const input = { ...client, state: opaque(), challenge }
  await expect(ats.authorize(viewer, { ...input, redirectUri: origin + '/wrong' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const url = new URL((await ats.authorize(viewer, input)).redirect)
  const token = { ...client, verifier, code: url.searchParams.get('code')! }
  await expect(ats.token({ ...token, verifier: opaque() })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const { assertion } = await ats.token(token)
  await expect(ats.token(token)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  const { payload } = await jwtVerify(assertion, Buffer.from(secret), { issuer: env.APP_URL, audience: client.clientId })
  const parent = { sid: String(payload.hrmsSession), linkId: Number(payload.linkId), linkNonce: String(payload.linkNonce) }
  expect(await ats.introspect(parent)).toMatchObject({ active: true, subject })
  await ats.change(admin, { ...request, action: 'unlink', expectedLinkId: parent.linkId })
  expect(await ats.introspect(parent)).toEqual({ active: false, subject: null })
})
