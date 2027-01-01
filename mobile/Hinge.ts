import { addHingeListener, getHinge, type Hinge } from 'expo-hinge'
import { useReduced } from './Motion'
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import { LayoutAnimation, Platform, useWindowDimensions, type Animated } from 'react-native'

// The hinge moves the scenery and says when the phone stands half open. How wide a page is comes from the window alone:
// the angle arrives at the system's own pace, and most phones have none.
const half = (hinge: Hinge | null) => hinge?.status === 'partiallyOpen'

// The pop-up landscape opens with the phone: flat pages when closed, a standing book half way, a panorama when open.
const stops = [
  [38, 0],
  [90, 0.5],
  [118, 0.5],
  [172, 1],
]
export function openness(angle: number) {
  const next = stops.findIndex(([at]) => angle <= at)
  if (next === 0) return 0
  if (next < 0) return 1
  const [a, from] = stops[next - 1],
    [b, to] = stops[next]
  return from + ((angle - a) / (b - a)) * (to - from)
}

// Hands `fold` to the hinge while the phone is being opened or closed. `rest` finishes the movement once it lies flat.
export function followHinge(fold: Animated.Value, rest: () => void) {
  let led = false
  const follow = (hinge: Hinge | null) => {
    if (half(hinge)) {
      led = true
      fold.stopAnimation()
      fold.setValue(openness(hinge!.angle))
    } else if (led) {
      led = false
      rest()
    }
  }
  follow(getHinge())
  const listener = addHingeListener((event) => follow(event.hinge))
  return () => listener.remove()
}
export const isHalfOpen = () => half(getHinge())

// Only the scenery needs continuous angles. Share one status subscription across
// the page, dialogs and sheets, and schedule a single transition per change.
const Posture = createContext<Hinge['status'] | null>(null)
export function PostureProvider({ children }: { children: ReactNode }) {
  const reduced = useReduced()
  const [status, set] = useState(() => getHinge()?.status ?? null)
  useEffect(() => {
    let previous = status
    const read = (hinge: Hinge | null) => {
      const next = hinge?.status ?? null
      if (next === previous) return
      if (!reduced && (previous === 'partiallyOpen') !== half(hinge) && Platform.OS !== 'web')
        LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
      previous = next
      set(next)
    }
    const listener = addHingeListener((event) => read(event.hinge))
    read(getHinge())
    return () => listener.remove()
  }, [reduced])
  return createElement(Posture.Provider, { value: status }, children)
}

export function usePosture() {
  const { width, height } = useWindowDimensions()
  const status = useContext(Posture)
  // Android also reports the angle on the cover. Only a spanning window has a known folding state.
  const spanning = status === 'partiallyOpen' || status === 'fullyOpen'
  const across = height > width && (Platform.OS === 'ios' || width < 600)
  return { book: spanning && !across, laptop: status === 'partiallyOpen' && across }
}
