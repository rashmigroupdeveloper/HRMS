import { Platform } from 'react-native'
import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import type { RouterClient } from '@orpc/server'
import type { AppRouter } from '../backend/src/router'

// Use the same HttpOnly employee session as the website. Never attach an elevated role.
const local = Platform.OS === 'android' ? 'http://10.0.2.2:5200' : 'http://localhost:5200'
const base = process.env.EXPO_PUBLIC_HRMS_URL || (__DEV__ ? local : '')
export const configured = !!base && (base.startsWith('https://') || (__DEV__ && base === local))
export const rpc: RouterClient<AppRouter> = createORPCClient(
  new RPCLink({
    url: (configured ? base : 'https://invalid.invalid') + '/api/rpc',
    fetch: (request) => fetch(request, { credentials: 'include' }),
  }),
)
export async function login(login: string, password: string) {
  if (!configured) throw new Error('Set EXPO_PUBLIC_HRMS_URL to the HTTPS server.')
  const user = await rpc.accounts.login({ login: login.trim(), password })
  if (user.mustChangePassword) {
    await rpc.accounts.logout()
    throw new Error('Change your temporary password on the HRMS website before signing in here.')
  }
  const me = await rpc.accounts.me()
  if (!me || me.employeeCode !== user.employeeCode)
    throw new Error('Session not established. Please sign in again.')
  return me
}
export type Me = Awaited<ReturnType<typeof login>>
export type Overview = Awaited<ReturnType<typeof rpc.attendance.overview>>
export type Cycle = Awaited<ReturnType<typeof rpc.attendance.days.myMonth>>
