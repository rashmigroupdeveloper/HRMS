import { Column, Text } from '@expo/ui/jetpack-compose'
import { background, padding, fillMaxSize } from '@expo/ui/jetpack-compose/modifiers'
import { createWidget } from 'expo-widgets'
import { blank, type Snapshot, type Timer } from './GlanceData'
function Today(p: Snapshot) {
  'widget'
  return (
    <Column modifiers={[fillMaxSize(), background('#212220'), padding(15, 15, 15, 15)]}>
      <Text color="#FFCF49" style={{ fontSize: 13, fontWeight: 'bold' }}>
        {p.day}
      </Text>
      <Text color="#FFFFFF" style={{ fontSize: 20, fontWeight: 'bold' }}>
        {p.status}
      </Text>
      <Text color="#FFFFFF">{p.shift}</Text>
      <Text color="#FFFFFF">{p.attendance}</Text>
      <Text color="#FFFFFF">{p.leave}</Text>
      <Text color="#FFCF49">{p.requests}</Text>
      <Text color="#FFCF49">{p.holiday}</Text>
    </Column>
  )
}
const widget = createWidget('RashmiDay', Today, blank)
export const deviceReady = true
export function publish(value: Snapshot) {
  widget.updateSnapshot(value)
}
export async function track(_value?: Timer) {}
