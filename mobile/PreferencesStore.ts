import { Platform } from 'react-native'
import { defaults } from './Choices'
import { groups, defaults as shortcuts, type Shortcut } from './Shortcuts'
import { tints, type Tint } from './theme'
import { preferenceOrigin } from './hrms'

export const initial = { choices: defaults, tint: 'Marigold' as Tint, pins: [...shortcuts] as Shortcut[] }
export type Settings = typeof initial

function store(employee: string) {
  // Encode complete code points so distinct employee codes cannot alias on a case-insensitive filesystem.
  const key =
    'rashmione-' + Array.from(preferenceOrigin + '\0' + employee, (c) => c.codePointAt(0)!.toString(36)).join('-')
  if (Platform.OS === 'web')
    return {
      read: () => localStorage.getItem(key),
      write: (text: string) => localStorage.setItem(key, text),
    }
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system')
  const file = new File(Paths.document, key + '.json')
  return {
    read: () => (file.exists ? file.textSync() : null),
    write: (text: string) => {
      if (!file.exists) file.create()
      file.write(text)
    },
  }
}
export function loadSettings(employee?: string) {
  try {
    const raw = employee && store(employee).read()
    if (!raw) return { settings: initial, error: false }
    const saved = JSON.parse(raw)
    const choices = { ...defaults }
    for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
      if (typeof saved.choices?.[key] === 'boolean') choices[key] = saved.choices[key]
    }
    const allowed = new Set<string>([...shortcuts, ...groups.flatMap((g) => [...g[1]])])
    const pins: Shortcut[] =
      Array.isArray(saved.pins) &&
      saved.pins.length === 4 &&
      new Set(saved.pins).size === 4 &&
      saved.pins.every((n: string) => allowed.has(n))
        ? saved.pins
        : initial.pins
    const tint: Tint =
      typeof saved.tint === 'string' && Object.hasOwn(tints, saved.tint) ? saved.tint : initial.tint
    return { settings: { choices, tint, pins }, error: false }
  } catch {
    return { settings: initial, error: true }
  }
}
export function saveSettings(employee: string, settings: Settings) {
  store(employee).write(JSON.stringify(settings))
}
