import { fileFields } from './RpcFile'
import { NativeModules, Platform, Alert, Linking } from 'react-native'
import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import type { RouterClient } from '@orpc/server'
import type { AppRouter } from '../backend/src/router'

// The phone loads this app from the Mac's Wi-Fi address. localhost on that phone is the phone,
// so development calls the API on the same computer, port 5200. The simulator still uses localhost.
function devOrigin() {
  // The new React Native architecture gives scriptURL only through getConstants().
  const source = (
    NativeModules as { SourceCode?: { scriptURL?: string; getConstants?: () => { scriptURL?: string } } }
  ).SourceCode
  const script = source?.getConstants?.().scriptURL ?? source?.scriptURL
  let host = ''
  if (script) {
    try {
      host = new URL(script).hostname
    } catch {
      host = ''
    }
  }
  if (host && host !== 'localhost' && host !== '127.0.0.1') return `http://${host}:5200`
  return Platform.OS === 'android' ? 'http://10.0.2.2:5200' : 'http://localhost:5200'
}

// Use the same HttpOnly employee session as the website. Only an explicit role selection gets a scoped client.
const explicit = process.env.EXPO_PUBLIC_HRMS_URL?.replace(/\/$/, '')
const base = explicit || (__DEV__ ? devOrigin() : '')
export const preferenceOrigin = base
export const configured = !!base && (base.startsWith('https://') || (__DEV__ && base.startsWith('http://')))
export function roleClient(role?: number): RouterClient<AppRouter> {
  return createORPCClient(
    new RPCLink({
      url: (configured ? base : 'https://invalid.invalid') + '/api/rpc',
      headers: role ? { 'x-hrms-role': String(role) } : {},
      fetch: async (request) => {
        const response = await fetch(request, { credentials: 'include' })
        if (Platform.OS !== 'web' && response.headers.get('content-type')?.startsWith('multipart/form-data')) {
          Object.defineProperty(response, 'formData', { value: () => fileFields(response) })
        }
        return response
      },
    }),
  )
}
export const rpc = roleClient()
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

// Never put an API session, credentials or employee identifiers into browser links.
const web = process.env.EXPO_PUBLIC_HRMS_WEB_URL?.replace(/\/$/, '')
export const webOrigin = web?.startsWith('https://')
  ? web
  : __DEV__ && !explicit
    ? devOrigin().replace(/:5200$/, ':5180')
    : null
export function openWeb(path: string) {
  if (!webOrigin)
    return Alert.alert('Website unavailable', 'Set EXPO_PUBLIC_HRMS_WEB_URL to your HTTPS HRMS website.')
  void Linking.openURL(webOrigin + (path.startsWith('/') ? path : '/ess/' + path)).catch(() =>
    Alert.alert('Could not open the HRMS website'),
  )
}
