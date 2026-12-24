import { Text, VStack, HStack } from '@expo/ui/swift-ui'
import { containerBackground, font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers'
import { createWidget, createLiveActivity } from 'expo-widgets'
import { blank, type Snapshot, type Timer } from './GlanceData'

function Today(p: Snapshot) {
  'widget'
  return (
    <VStack alignment="leading" spacing={5} modifiers={[containerBackground(p.sky, 'widget'), foregroundStyle('#212220')]}>
      <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(p.deep)]}>{p.day}</Text>
      <Text modifiers={[font({ size: 24, weight: 'bold' })]}>{p.status}</Text>
      <Text modifiers={[font({ size: 13, weight: 'semibold' })]}>{[p.times, p.shift].filter(Boolean).join('  ·  ')}</Text>
      {p.leave ? (
        <HStack spacing={18}>
          <Text modifiers={[font({ size: 13, weight: 'bold' })]}>{p.leave + ' leave'}</Text>
          <Text modifiers={[font({ size: 13, weight: 'bold' })]}>{p.need + ' ' + p.needName.toLowerCase()}</Text>
          <Text modifiers={[font({ size: 13, weight: 'bold' })]}>{p.holiday}</Text>
        </HStack>
      ) : null}
    </VStack>
  )
}
const widget = createWidget('RashmiDay', Today, blank)
function ShiftClock(p: Timer) {
  'widget'
  return {
    banner: (
      <HStack spacing={16} modifiers={[padding({ all: 16 })]}>
        <VStack alignment="leading">
          <Text modifiers={[font({ size: 16, weight: 'bold' })]}>Scheduled shift</Text>
          <Text>{p.until}</Text>
        </VStack>
        <Text
          timerInterval={{ lower: new Date(p.start), upper: new Date(p.end) }}
          countsDown={false}
          modifiers={[font({ size: 24, weight: 'bold' })]}
        />
      </HStack>
    ),
    compactLeading: <Text>Shift</Text>,
    compactTrailing: (
      <Text timerInterval={{ lower: new Date(p.start), upper: new Date(p.end) }} countsDown={true} />
    ),
    minimal: <Text>R</Text>,
    expandedCenter: <Text>{p.until}</Text>,
  }
}
const clock = createLiveActivity('ShiftClock', ShiftClock)
export function publish(value: Snapshot) {
  widget.updateTimeline([
    { date: new Date(), props: value },
    ...(value.until > Date.now()
      ? [{ date: new Date(value.until), props: { ...value, status: 'Open to update', times: 'A new day has started', shift: '' } }]
      : []),
  ])
}
export async function track(value?: Timer) {
  const instances = clock.getInstances()
  if (!value || Date.now() >= value.end || Date.now() < value.start) {
    await Promise.all(instances.map((a) => a.end('immediate')))
    return
  }
  if (instances.length) await instances[0].update(value, new Date(value.end))
  else clock.start(value, undefined, new Date(value.end))
}
