import { useEffect, useRef, type ReactNode } from 'react'
import { Animated, Easing, Platform, Pressable, type StyleProp, type ViewStyle } from 'react-native'
import * as Haptics from 'expo-haptics'

export function feedback(confirm = false) {
  if (Platform.OS === 'web') return
  const response = confirm
    ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : Haptics.selectionAsync()
  void response.catch(() => {})
}

export function Tap({
  label,
  onPress,
  children,
  style,
  selected,
}: {
  label: string
  onPress: () => void
  children: ReactNode
  style?: StyleProp<ViewStyle>
  selected?: boolean
}) {
  const scale = useRef(new Animated.Value(1)).current
  const press = () =>
    Animated.timing(scale, {
      toValue: 0.93,
      duration: 92,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start()
  const release = () =>
    Animated.spring(scale, { toValue: 1, stiffness: 460, damping: 19, mass: 0.68, useNativeDriver: true }).start()
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={selected === undefined ? {} : { selected }}
        onPressIn={press}
        onPressOut={release}
        onPress={() => {
          feedback(label.startsWith('Confirm demo Punch'))
          onPress()
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  )
}

export function Rise({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const y = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const motion = Animated.timing(y, {
      toValue: 1,
      duration: 480,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [y, delay])
  return (
    <Animated.View
      style={{
        opacity: y,
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  )
}

// Animate a handful of composited layers, never redraw the landscape on each frame.
export function useFloat(ms: number, active: boolean) {
  const value = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!active) return
    const move = (toValue: number) =>
      Animated.timing(value, {
        toValue,
        duration: ms,
        easing: Easing.inOut(Easing.sin),
        useNativeDriver: true,
        isInteraction: false,
      })
    const loop = Animated.loop(Animated.sequence([move(1), move(0)]))
    loop.start()
    return () => loop.stop()
  }, [ms, active, value])
  return value
}

// Remove concealed values from the tree immediately, including accessibility text.
export function PrivateText({
  visible,
  value,
  style,
}: {
  visible: boolean
  value: string
  style: import('react-native').StyleProp<import('react-native').TextStyle>
}) {
  const reveal = useRef(new Animated.Value(0)).current
  useEffect(() => {
    reveal.setValue(0)
    const motion = Animated.timing(reveal, {
      toValue: 1,
      duration: visible ? 410 : 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    })
    motion.start()
    return () => motion.stop()
  }, [visible, value, reveal])
  return (
    <Animated.Text
      numberOfLines={1}
      adjustsFontSizeToFit
      accessibilityLabel={visible ? value : 'Hidden'}
      style={[
        style,
        {
          opacity: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }),
          transform: [
            { translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [visible ? 11 : -4, 0] }) },
            { scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.93, 1] }) },
          ],
        },
      ]}
    >
      {visible ? value : '•••• ••••'}
    </Animated.Text>
  )
}
