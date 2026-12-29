import { addHingeListener, getHinge, type Hinge } from 'expo-hinge'
import { useEffect, useState } from 'react'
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

// `hinged`: this phone folds, so nothing may lie across its middle. `laptop`: it stands half open with the fold running
// across the screen, the upper half facing the person and the lower half lying on the table.
export function usePosture() {
  const { width, height } = useWindowDimensions()
  const [{ hinged, bent }, set] = useState(() => ({ hinged: !!getHinge(), bent: isHalfOpen() }))
  useEffect(() => {
    const read = (hinge: Hinge | null) =>
      set((old) => {
        const next = { hinged: !!hinge, bent: half(hinge) }
        if (old.hinged === next.hinged && old.bent === next.bent) return old
        if (old.bent !== next.bent && Platform.OS !== 'web')
          LayoutAnimation.configureNext(LayoutAnimation.create(260, 'easeInEaseOut', 'opacity'))
        return next
      })
    read(getHinge())
    const listener = addHingeListener((event) => read(event.hinge))
    return () => listener.remove()
  }, [])
  // An upright iPhone Duo and every flip phone fold across. A tall Android book phone folds down its middle instead, which
  // two columns already allow for, and the system does not say which way a wide one is turned.
  const across = height > width && (Platform.OS === 'ios' || width < 600)
  return { hinged, laptop: bent && across }
}
