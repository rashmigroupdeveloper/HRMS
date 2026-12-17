import type { Shortcut } from './Shortcuts'
import type { Tint } from './theme'
import type { Dispatch, SetStateAction } from 'react'
import { createContext, useContext } from 'react'
export const defaults = {
  quiet: false,
  haptics: true,
  sound: true,
  private: false,
  hindi: false,
  brief: true,
  widget: false,
  activity: false,
  reminder: false,
}
type Choices = typeof defaults
export const Context = createContext({
  choices: defaults,
  tint: 'Marigold' as Tint,
  setTint: (() => {}) as Dispatch<SetStateAction<Tint>>,
  pins: [] as Shortcut[],
  savePins: (_next: Shortcut[]) => {},
  storageError: false,
  change: (_key: keyof Choices, _on: boolean) => {},
})
export const usePersonal = () => useContext(Context)
let haptics = true
export function buzz(v: boolean) {
  haptics = v
}
export function canBuzz() {
  return haptics
}
