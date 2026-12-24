import { useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { CornerUpLeft, Users } from 'lucide-react-native'
import { rpc } from './hrms'
import { Rise, Tap } from './Motion'
import { ui as s } from './Workspace'
import { ink, paper, tints, type Tint } from './theme'

export type Colleague = {
  code: string
  name: string
  role: string | null
  unit?: string
  company: string
  parent: string | null
  issue?: 'REPORTING_LOOP' | 'MANAGER_UNAVAILABLE' | null
}
export type Org = { people: Map<string, Colleague>; reports: Map<string, Colleague[]> }
// The whole group is one large answer, so a page reads it only when someone asks for the structure, and keeps it.
export type OrgRead = { data?: Org; error?: string; ask: () => void; retry: () => void }

export function orgOf(list: Colleague[]): Org {
  const reports = new Map<string, Colleague[]>()
  for (const p of list) {
    if (!p.parent) continue
    const team = reports.get(p.parent)
    if (team) team.push(p)
    else reports.set(p.parent, [p])
  }
  for (const team of reports.values()) team.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return { people: new Map(list.map((p) => [p.code, p])), reports }
}

export async function loadOrg() {
  const { items } = await rpc.employees.orgChart()
  return orgOf(
    items.map((p) => ({
      code: p.employeeCode,
      name: p.name,
      role: p.designation,
      unit: p.department?.name,
      company: p.company.code,
      parent: p.parentCode,
      issue: p.issue,
    })),
  )
}

const FIRST = 6
const count = (n: number) => (n === 1 ? '1 direct report' : n + ' direct reports')

// Everyone above a person, the person, then who reports to them. Tapping anyone moves the structure to them.
export function Reporting({ start, org, tint }: { start: string; org: OrgRead; tint: Tint }) {
  const [focus, move] = useState(start)
  const [limit, extend] = useState(FIRST)
  const [accent, soft] = tints[tint]
  const { data, error } = org
  const chain = useMemo(() => {
    const line: Colleague[] = []
    for (let p = data?.people.get(focus); p && !line.includes(p); p = p.parent ? data?.people.get(p.parent) : undefined)
      line.unshift(p)
    return line
  }, [data, focus])
  const go = (code: string) => {
    move(code)
    extend(FIRST)
  }
  const person = chain[chain.length - 1]
  if (error)
    return (
      <View style={{ gap: 10 }}>
        <Text style={s.body}>{error}</Text>
        <Tap label="Retry reporting structure" onPress={org.retry}>
          <View style={[s.button, { backgroundColor: 'white' }]}>
            <Text style={s.body}>Retry</Text>
          </View>
        </Tap>
      </View>
    )
  if (!data)
    return (
      <View accessibilityLabel="Loading reporting structure" style={{ gap: 8 }}>
        <Text style={s.title}>Reporting structure</Text>
        {[0, 1, 2].map((n) => (
          <View key={n} style={{ height: 56, borderRadius: 16, backgroundColor: paper }} />
        ))}
      </View>
    )
  if (!person) return <Text style={s.body}>Not in the current reporting structure.</Text>
  const team = data.reports.get(focus) ?? []
  const top = chain[0]
  const gap =
    top.issue === 'REPORTING_LOOP'
      ? 'The managers saved for ' + top.name + ' lead back to the same person. HR needs to correct this.'
      : top.issue === 'MANAGER_UNAVAILABLE'
        ? 'The manager saved for ' + top.name + ' is not a current employee. HR needs to correct this.'
        : top === person
          ? 'No reporting manager is recorded.'
          : ''
  const row = (p: Colleague, here: boolean) => {
    const below = data.reports.get(p.code)?.length ?? 0
    return (
      <Tap key={p.code} label={p.name + (here ? ', shown now' : ', show reporting structure')} selected={here} onPress={() => go(p.code)}>
        <View
          style={{
            minHeight: 56,
            justifyContent: 'center',
            gap: 2,
            paddingHorizontal: 13,
            paddingVertical: 9,
            borderRadius: 16,
            backgroundColor: here ? ink : 'white',
          }}
        >
          <View style={s.row}>
            <Text style={[s.body, { flex: 1, color: here ? 'white' : ink }]}>{p.name}</Text>
            <Text style={[s.label, here && { color: accent }]}>{p.company}</Text>
          </View>
          <Text style={[s.label, here && { color: '#D4D5CD' }]}>
            {[p.role, p.unit, below && !here ? count(below) : ''].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </Tap>
    )
  }
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.title}>
        Reporting structure
      </Text>
      {focus !== start && (
        <Tap label="Back to the first person" onPress={() => go(start)}>
          <View style={[s.button, { backgroundColor: 'white' }]}>
            <CornerUpLeft size={15} color={ink} />
            <Text numberOfLines={1} style={[s.body, { flexShrink: 1 }]}>
              Back to {data.people.get(start)?.name ?? 'the first person'}
            </Text>
          </View>
        </Tap>
      )}
      {!!gap && <Text style={s.label}>{gap}</Text>}
      <Rise key={focus}>
        <View>
          {chain.map((p, i) => (
            <View key={p.code}>
              {i > 0 && <View style={{ width: 2, height: 12, marginLeft: 24, backgroundColor: ink }} />}
              {row(p, p === person)}
            </View>
          ))}
          <View style={[s.inline, { paddingTop: 14, paddingBottom: 8 }]}>
            <Users size={16} color={ink} />
            <Text style={[s.label, { flex: 1 }]}>{team.length ? count(team.length) : 'Nobody reports to ' + person.name}</Text>
          </View>
          {team.length > 0 && (
            <View style={{ gap: 7, marginLeft: 24, paddingLeft: 12, borderLeftWidth: 2, borderColor: ink }}>
              {team.slice(0, limit).map((p) => row(p, false))}
              {team.length > limit && (
                <Tap label="Show more direct reports" onPress={() => extend(limit + 20)}>
                  <View style={[s.button, { backgroundColor: soft, borderWidth: 1, borderColor: ink }]}>
                    <Text style={s.body}>Show {Math.min(20, team.length - limit)} more</Text>
                  </View>
                </Tap>
              )}
            </View>
          )}
        </View>
      </Rise>
    </View>
  )
}
