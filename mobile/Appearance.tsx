import { useLayoutEffect, useRef, useState } from 'react'
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, X } from 'lucide-react-native'
import { Swatch } from './Landscapes'
import { Tap } from './Motion'
import { ink, paper, tints, type Tint } from './theme'
import { ui } from './Workspace'

export const palette = Object.keys(tints) as Tint[]
const scenes: Record<Tint, string> = {
  Marigold: 'Sunrise lake',
  Apricot: 'Canyon rail',
  Rose: 'Blossom hill',
  Iris: 'Moonrise',
  Sky: 'Alpine flight',
  Lagoon: 'Sailing cove',
  Jade: 'Hidden falls',
  Lime: 'Windmill fields',
}

export function Appearance({ tint, apply, close }: { tint: Tint; apply: (t: Tint) => void; close: () => void }) {
  const { height } = useWindowDimensions()
  const { top, bottom } = useSafeAreaInsets()
  const offset = useRef(new Animated.Value(height)).current
  const rise = () =>
    Animated.spring(offset, { toValue: 0, damping: 32, stiffness: 270, mass: 1, useNativeDriver: true }).start()
  useLayoutEffect(() => {
    rise()
  }, [offset])
  const dismiss = (name?: Tint) => {
    Animated.timing(offset, { toValue: height, duration: 245, useNativeDriver: true }).start(({ finished }) => {
      if (finished) name ? apply(name) : close()
    })
  }
  const [drag] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 5 && g.dy > Math.abs(g.dx),
      onPanResponderGrant: () => offset.stopAnimation(),
      onPanResponderMove: (_, g) => offset.setValue(Math.max(g.dy, 0)),
      onPanResponderRelease: (_, g) => (g.dy > 95 || g.vy > 1 ? dismiss() : rise()),
      onPanResponderTerminate: rise,
    }),
  )
  return (
    <Modal visible transparent statusBarTranslucent onRequestClose={() => dismiss()}>
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: ink, opacity: offset.interpolate({ inputRange: [0, height], outputRange: [0.42, 0] }) },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            style={StyleSheet.absoluteFill}
            onPress={() => dismiss()}
          />
        </Animated.View>
        <Animated.View
          style={{
            width: '100%',
            maxWidth: 540,
            maxHeight: height - top - 10,
            backgroundColor: paper,
            borderTopLeftRadius: 34,
            borderTopRightRadius: 34,
            overflow: 'hidden',
            transform: [{ translateY: offset }],
          }}
        >
          <View {...drag.panHandlers} style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
            <View
              style={{
                width: 38,
                height: 4,
                borderRadius: 4,
                backgroundColor: '#29292140',
                alignSelf: 'center',
                marginTop: 10,
              }}
            />
            <View style={[ui.row, { marginTop: 8 }]}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={ui.title}>Appearance</Text>
                <Text style={ui.label}>Choose a scene or swipe the sky on Home.</Text>
              </View>
              <Tap label="Close appearance" onPress={() => dismiss()}>
                <View style={ui.round}>
                  <X size={19} color={ink} />
                </View>
              </Tap>
            </View>
          </View>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: 14,
              paddingBottom: Math.max(14, bottom),
              flexDirection: 'row',
              flexWrap: 'wrap',
              rowGap: 8,
            }}
          >
            {palette.map((name) => (
              <Tap
                key={name}
                style={{ width: '50%', paddingHorizontal: 4 }}
                label={name}
                selected={tint === name}
                onPress={() => dismiss(name)}
              >
                <View
                  style={{
                    padding: 4,
                    borderWidth: 2,
                    borderRadius: 21,
                    borderColor: tint === name ? ink : 'transparent',
                    backgroundColor: tint === name ? tints[name][1] : 'white',
                  }}
                >
                  <Swatch tint={name} />
                  <View style={[ui.row, { paddingHorizontal: 6, marginTop: 5, marginBottom: 4 }]}>
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text numberOfLines={1} style={ui.body}>
                        {name}
                      </Text>
                      <Text numberOfLines={1} adjustsFontSizeToFit style={ui.label}>
                        {scenes[name]}
                      </Text>
                    </View>
                    <View
                      style={{
                        borderRadius: 12,
                        width: 22,
                        height: 22,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: tints[name][0],
                      }}
                    >
                      {tint === name && <Check color={ink} size={14} />}
                    </View>
                  </View>
                </View>
              </Tap>
            ))}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  )
}
