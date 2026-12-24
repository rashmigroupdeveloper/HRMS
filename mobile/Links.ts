import { useEffect, useRef } from 'react'
import { Linking } from 'react-native'

// Where a tap on a home-screen widget leads: rashmione://open?to=leave. Only these names are followed.
const places = ['attendance', 'fix', 'leave', 'inbox', 'holidays'] as const
export type Place = (typeof places)[number]
let wanted: Place | undefined
const waiting = new Set<() => void>()
function receive(url?: string | null) {
  const name = url?.match(/[?&]to=([a-z]+)/)?.[1]
  const place = places.find((p) => p === name)
  if (!place) return
  wanted = place
  waiting.forEach((follow) => follow())
}
Linking.getInitialURL().then(receive, () => {})
Linking.addEventListener('url', (e) => receive(e.url))

// Kept until Home is on screen (after sign-in), and a moment longer: coming back after a long time reloads Home, which
// would otherwise lose the page it had just opened.
export function useLink(open: (place: Place) => void) {
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const follow = () => {
      if (!wanted) return
      latest.current(wanted)
      clearTimeout(timer)
      timer = setTimeout(() => (wanted = undefined), 1500)
    }
    waiting.add(follow)
    follow()
    return () => {
      waiting.delete(follow)
      clearTimeout(timer)
    }
  }, [])
}
