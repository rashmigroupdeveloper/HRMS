import { Box, Column, Image, LinearProgressIndicator, Row, Spacer, Text } from '@expo/ui/jetpack-compose'
import {
  background,
  cornerRadius,
  fillMaxSize,
  fillMaxWidth,
  height,
  openURL,
  padding,
  width,
} from '@expo/ui/jetpack-compose/modifiers'
import { createWidget } from 'expo-widgets'
import { blank, type Snapshot, type Timer } from './GlanceData'

// Each layout is turned into text and run on its own by the home screen, so it can use only its props and the imported
// components - no constants or helpers from this file. Android draws it again every half hour (widget-refresh.js), so it
// checks the clock itself: after `until` the day is over and it stops claiming the old status.
function Today(p: Snapshot) {
  'widget'
  const old = p.until > 0 && Date.now() > p.until
  return (
    <Box modifiers={[fillMaxSize(), background(p.sky), cornerRadius(28), openURL('rashmione://open?to=attendance')]}>
      {p.art ? (
        <Image source={{ uri: p.art }} contentScale="crop" contentDescription={null} modifiers={[fillMaxSize()]} />
      ) : null}
      <Column modifiers={[fillMaxSize(), padding(18, 15, 18, 0)]}>
        <Text color={p.deep} maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>
          {p.day}
        </Text>
        <Text color="#212220" maxLines={1} style={{ fontSize: 25, fontWeight: 'bold' }}>
          {old ? 'Open to update' : p.status}
        </Text>
        <Text color="#212220" maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>
          {old ? 'A new day has started' : [p.times, p.shift].filter(Boolean).join('  ·  ')}
        </Text>
      </Column>
      {p.leave ? (
        <Column verticalArrangement="bottom" modifiers={[fillMaxSize(), padding(10, 0, 10, 10)]}>
          <Row
            verticalAlignment="center"
            modifiers={[fillMaxWidth(), background('#212220'), cornerRadius(20), padding(15, 8, 12, 9)]}
          >
            <Column modifiers={[width(72), openURL('rashmione://open?to=leave')]}>
              <Text color={p.accent} maxLines={1} style={{ fontSize: 17, fontWeight: 'bold' }}>
                {p.leave}
              </Text>
              <Text color="#E9E8E2" maxLines={1} style={{ fontSize: 12 }}>
                Leave left
              </Text>
            </Column>
            <Column modifiers={[width(106), openURL('rashmione://open?to=' + p.needTo)]}>
              <Text color={p.accent} maxLines={1} style={{ fontSize: 17, fontWeight: 'bold' }}>
                {p.need}
              </Text>
              <Text color="#E9E8E2" maxLines={1} style={{ fontSize: 12 }}>
                {p.needName}
              </Text>
            </Column>
            <Column modifiers={[fillMaxWidth(), openURL('rashmione://open?to=holidays')]}>
              <Text color={p.accent} maxLines={1} style={{ fontSize: 17, fontWeight: 'bold' }}>
                {p.holiday}
              </Text>
              <Text color="#E9E8E2" maxLines={1} style={{ fontSize: 12 }}>
                {p.holidayName}
              </Text>
            </Column>
          </Row>
        </Column>
      ) : null}
    </Box>
  )
}

function Shift(p: Snapshot) {
  'widget'
  const now = Date.now()
  const old = p.until > 0 && now > p.until
  const done = p.start && p.end > p.start ? Math.min(1, Math.max(0, (now - p.start) / (p.end - p.start))) : 0
  return (
    <Box modifiers={[fillMaxSize(), background(p.sky), cornerRadius(28), openURL('rashmione://open?to=attendance')]}>
      {p.art ? (
        <Image source={{ uri: p.art }} contentScale="crop" contentDescription={null} modifiers={[fillMaxSize()]} />
      ) : null}
      <Column modifiers={[fillMaxSize(), padding(15, 14, 12, 0)]}>
        <Text color={p.deep} maxLines={1} style={{ fontSize: 12, fontWeight: 'bold' }}>
          {p.day}
        </Text>
        <Spacer modifiers={[height(2)]} />
        <Text color="#212220" maxLines={2} style={{ fontSize: 19, fontWeight: 'bold' }}>
          {old ? 'Open to update' : p.status}
        </Text>
        <Text color="#212220" maxLines={2} style={{ fontSize: 13, fontWeight: 'bold' }}>
          {old ? '' : p.times}
        </Text>
      </Column>
      {p.shift && !old ? (
        <Column verticalArrangement="bottom" modifiers={[fillMaxSize(), padding(9, 0, 9, 9)]}>
          <Column modifiers={[fillMaxWidth(), background('#212220'), cornerRadius(18), padding(12, 8, 12, 10)]}>
            <Text color={p.accent} maxLines={1} style={{ fontSize: 13, fontWeight: 'bold' }}>
              {p.shift}
            </Text>
            <Spacer modifiers={[height(6)]} />
            <LinearProgressIndicator
              progress={done}
              color={p.accent}
              trackColor="#4A4B46"
              modifiers={[fillMaxWidth(), height(4)]}
            />
          </Column>
        </Column>
      ) : null}
    </Box>
  )
}

const widgets = [createWidget('RashmiDay', Today, blank), createWidget('RashmiShift', Shift, blank)]
export function publish(value: Snapshot) {
  for (const widget of widgets) widget.updateSnapshot(value)
}
export async function track(_value?: Timer) {}
