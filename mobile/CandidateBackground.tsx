import { Text, View } from 'react-native'
import type { rpc } from './hrms'
import { dateText } from './Live'
import { ink, tints, type Tint } from './theme'
import { ui } from './Workspace'

// The website's CandidateBackground (2026-12-29): existing pay against the pay the offer finally reaches, and the
// background facts. Change both together.
export function CandidateBackground({ existing, agreed, currency, facts, tint }: { existing: number | null; agreed: number; currency: string; facts: (readonly [label: string, value: string | null])[]; tint: Tint }) {
  const [accent, soft, , , deep] = tints[tint]
  const change = existing ? (agreed - existing) / existing : null
  const top = Math.max(existing ?? 0, agreed)
  const percent = change === null ? '' : (Math.abs(change) * 100).toLocaleString('en-IN', { maximumFractionDigits: Math.abs(change) < 0.1 ? 1 : 0 }) + '%'
  const bars = [['Existing CTC', existing, accent], ['Agreed CTC', agreed, ink]] as const
  return (
    <View style={ui.card}>
      <Text accessibilityRole="header" style={ui.title}>Current pay and background</Text>
      {bars.map(([label, value, color]) => (
        <View key={label} style={{ gap: 6 }}>
          <View style={[ui.row, { flexWrap: 'wrap' }]}>
            <Text style={ui.label}>{label}</Text>
            <Text style={[ui.body, { fontVariant: ['tabular-nums'] }]}>
              {value ? currency + ' ' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' a year' : 'Not recorded'}
            </Text>
          </View>
          <View style={{ height: 9, borderRadius: 9, backgroundColor: soft, overflow: 'hidden' }}>
            {!!value && <View style={{ height: 9, borderRadius: 9, backgroundColor: color, width: `${(value / top) * 100}%` }} />}
          </View>
        </View>
      ))}
      {change !== null && (
        <View style={{ alignSelf: 'flex-start', backgroundColor: soft, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={[ui.label, { color: deep }]}>
            {change === 0 ? 'Same as now' : (change > 0 ? '↑ ' : '↓ ') + percent + (change > 0 ? ' more than now' : ' less than now')}
          </Text>
        </View>
      )}
      <View style={[ui.rule, { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }]}>
        {facts.map(([label, value]) => (
          <View key={label} style={{ width: '50%', paddingRight: 10, gap: 2 }}>
            <Text style={ui.label}>{label}</Text>
            <Text style={value === null ? ui.label : ui.body}>{value ?? 'Not recorded'}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

// The same block for a candidate's own page, once HR filled any of it
export function BackgroundOf({ c, tint }: { c: Awaited<ReturnType<typeof rpc.candidates.get>>; tint: Tint }) {
  if ([c.dateOfBirth, c.totalExperienceYears, c.lastCompany, c.existingAnnualCtc, c.finalInterviewer, c.recruiterName].every((v) => v === null)) return null
  const final = c.stagePays.find((p) => p.stage === 'CONFIRMED') ?? c.stagePays.find((p) => p.stage === 'PROBATION') ?? c
  return (
    <CandidateBackground
      tint={tint}
      existing={c.existingAnnualCtc}
      agreed={final.annualCtc + (final.performancePayAnnual ?? 0)}
      currency={c.ctcCurrency}
      facts={[
        ['Last company', c.lastCompany],
        ['Total experience', c.totalExperienceYears === null ? null : c.totalExperienceYears + ' years'],
        ['Date of birth', c.dateOfBirth && dateText(c.dateOfBirth)],
        ['Final interviewer', c.finalInterviewer],
        ['Recruiter', c.recruiterName ?? c.createdBy?.name ?? null],
      ]}
    />
  )
}
