import { useState, useEffect } from 'react'
import { Text, TextInput, View } from 'react-native'
import { ChevronDown, ChevronUp, Plus } from 'lucide-react-native'
import { type Access, Action } from './RoleAccess'
import { Rise, Tap } from './Motion'
import { useRead } from './Live'
import { ui } from './Workspace'
import { ink, paper, type Tint, tints } from './theme'

type Component = { id: number; name: string; kind: string; enteredMonthly?: boolean }
type Line = { salaryComponentId: number; monthlyAmount: number }
export type Amounts = Record<number, string>
export const examples: Component[] = [
  'Basic',
  'House rent allowance',
  'Special allowance',
  'Employer PF',
  'Gratuity',
].map((name, i) => ({ id: i + 1, name, kind: i < 3 ? 'EARNING' : 'EMPLOYER_CONTRIBUTION' }))
export const amountsOf = (lines: Line[]) =>
  Object.fromEntries(lines.map((l) => [l.salaryComponentId, String(l.monthlyAmount)])) as Amounts
const cents = (s: string) => Math.round(Number(s) * 100)
const money = (value: number) =>
  (value / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function totals(values: Amounts, annual: number) {
  const lines = Object.entries(values)
    .filter(([, v]) => cents(v) > 0)
    .map(([id, v]) => ({ salaryComponentId: Number(id), monthlyAmount: cents(v) / 100 }))
  const target = Math.round((annual * 100) / 12),
    total = Object.values(values).reduce((s, v) => s + cents(v), 0)
  const error = Object.values(values).some((v) => v && !/^\d{1,9}(\.\d{0,2})?$/.test(v))
    ? 'Enter positive amounts with up to two decimals.'
    : total && total !== target
      ? 'Monthly components must equal ' + money(target) + '.'
      : ''
  return { lines, target, total, error }
}
export function Salary({
  access,
  name,
  annual,
  currency,
  tint,
  parts,
  values,
  mode,
  change,
  restore,
  useTotal,
  on,
}: {
  access?: Access
  name: string
  annual: number
  currency: string
  tint: Tint
  parts: Component[]
  values: Amounts
  mode: string
  change: (v: Amounts) => void
  restore: () => void
  useTotal: (v: number) => void
  on: Date
}) {
  const [open, toggle] = useState(false),
    [add, show] = useState(false),
    [search, query] = useState('')
  const [accent, soft, , mid, deep] = tints[tint]
  const { target, total, lines, error } = totals(values, annual)
  const eligible = parts.filter((p) => p.kind !== 'DEDUCTION' && !p.enteredMonthly)
  const visible = eligible.filter((p) => values[p.id] !== undefined)
  const hidden = eligible.filter(
    (p) => values[p.id] === undefined && p.name.toLowerCase().includes(search.toLowerCase()),
  )
  const gross = visible.reduce((n, p) => n + (p.kind === 'EARNING' ? cents(values[p.id]) : 0), 0)
  const key = JSON.stringify([lines, on])
  const [settled, settle] = useState('')
  useEffect(() => {
    const id = setTimeout(() => settle(key), 400)
    return () => clearTimeout(id)
  }, [key])
  const check = useRead(access && currency === 'INR' && lines.length && key === settled ? key : null, () =>
    access!.client.payroll.statutory.wageCheck({ lines, on }),
  )
  const r = check.data
  const implied = Math.round((total * 12) / 100),
    Icon = open ? ChevronUp : ChevronDown
  function field(p: Component) {
    const val = values[p.id] ?? '',
      other = total - cents(val)
    return (
      <View key={p.id} style={{ gap: 5 }}>
        <View style={ui.row}>
          <Text style={[ui.body, { flex: 1 }]}>{p.name}</Text>
          <TextInput
            accessibilityLabel={name + ' · ' + p.name}
            style={[ui.field, { width: '46%', backgroundColor: 'white', textAlign: 'right' }]}
            placeholder="0.00"
            value={val}
            keyboardType="decimal-pad"
            onChangeText={(s) => {
              const text = s.trim().replaceAll(',', '')
              if (/^\d{0,9}(\.\d{0,2})?$/.test(text))
                change({ ...values, [p.id]: text.startsWith('.') ? '0' + text : text })
            }}
          />
        </View>
        <View style={ui.row}>
          <Text style={ui.label}>{money(cents(val) * 12)} / year</Text>
          {other < target && total !== target && (
            <Tap
              label={'Balance ' + p.name}
              onPress={() => change({ ...values, [p.id]: ((target - other) / 100).toFixed(2) })}
            >
              <Text style={[ui.body, { paddingVertical: 9, color: deep }]}>Balance here</Text>
            </Tap>
          )}
        </View>
      </View>
    )
  }
  return (
    <View style={[ui.card, { backgroundColor: paper, padding: 13 }]}>
      <Tap label={name + ' breakdown'} onPress={() => toggle(!open)} selected={open}>
        <View style={{ gap: 6 }}>
          <View style={ui.row}>
            <Text style={ui.body}>
              {name} · {mode}
            </Text>
            <Icon size={18} color={ink} />
          </View>
          <Text style={ui.title}>
            {currency} {annual.toLocaleString('en-IN')}
          </Text>
          <View style={{ height: 9, flexDirection: 'row', gap: 2, overflow: 'hidden', borderRadius: 8 }}>
            {[gross, total - gross, Math.max(0, target - total)].map((n, i) =>
              n > 0 ? <View key={i} style={{ flex: n, backgroundColor: [accent, mid, '#DEDCD4'][i] }} /> : null,
            )}
          </View>
          <Text style={ui.label}>
            {!total
              ? 'Add monthly components'
              : total === target
                ? 'Balanced · ' + money(total) + ' / month'
                : money(Math.abs(target - total)) + (target > total ? ' left' : ' over') + ' / month'}
          </Text>
        </View>
      </Tap>
      {open && (
        <Rise>
          <View style={{ gap: 10 }}>
            <Text style={ui.label}>
              Monthly target · {currency} {money(target)}
            </Text>
            {visible.filter((p) => p.kind === 'EARNING').map(field)}
            <Text style={ui.body}>Gross · {money(gross)}</Text>
            {visible.filter((p) => p.kind === 'EMPLOYER_CONTRIBUTION').map(field)}
            <Text style={ui.body}>Employer contributions · {money(total - gross)}</Text>
            <Text style={ui.title}>Total · {money(total)}</Text>
            <Action label={add ? 'Close components' : 'Add component'} color={accent} run={() => show(!add)} />
            {add && (
              <Rise>
                <View style={{ gap: 4 }}>
                  {eligible.length > 6 && (
                    <TextInput
                      accessibilityLabel="Find component"
                      placeholder="Find component"
                      style={[ui.field, { backgroundColor: 'white' }]}
                      value={search}
                      onChangeText={query}
                    />
                  )}
                  {!hidden.length && <Text style={ui.label}>No other matching components</Text>}
                  {hidden.map((p) => (
                    <Tap
                      key={p.id}
                      label={'Add ' + p.name}
                      onPress={() => {
                        change({ ...values, [p.id]: '' })
                        show(false)
                        query('')
                      }}
                    >
                      <View style={[ui.inline, { paddingVertical: 10 }]}>
                        <Plus color={deep} size={18} />
                        <Text style={[ui.body, { flex: 1 }]}>{p.name}</Text>
                      </View>
                    </Tap>
                  ))}
                </View>
              </Rise>
            )}
            {!!error && <Text style={ui.body}>{error}</Text>}
            {total > 0 && total !== target && Math.round((implied * 100) / 12) === total && (
              <Action
                label={'Use annual CTC ' + implied.toLocaleString('en-IN')}
                color={soft}
                run={() => useTotal(implied)}
              />
            )}
            {mode === 'Manual' && <Action label="Restore original amounts" color="white" run={restore} />}
            {!!visible.length && <Action label="Clear breakdown" color="white" run={() => change({})} />}
          </View>
        </Rise>
      )}
      {check.error ? (
        <Text style={ui.label}>Wage check unavailable</Text>
      ) : r?.unclassified.length ? (
        <Text style={ui.label}>Unclassified · {r.unclassified.join(', ')}</Text>
      ) : r?.above && r.codeWages != null ? (
        <Text style={ui.body}>
          Outside-wage share above the configured limit. Adjusted wages · {r.codeWages.toLocaleString('en-IN')}
        </Text>
      ) : null}
    </View>
  )
}
