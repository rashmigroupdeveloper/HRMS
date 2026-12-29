import { fromDateInput, toDateInput } from '@/lib/utils'

// A form is described as a list of fields; values are kept as strings while editing and converted to/from the
// API's types (Date, number, boolean) at the edges.

export type Option = { value: string; label: string }
// adds a typed text to a 'search' field's master list and returns the new option (e.g. a new position - 2026-12-18)
export type CreateOption = { noun: string; run: (text: string) => Promise<Option> }

// { MALE: 'Male', ... } -> options for a select field
export const toOptions = <K extends string>(labels: Record<K, string>): Option[] =>
  Object.entries<string>(labels).map(([value, label]) => ({ value, label }))

// 'search': a dropdown you can type into to filter a long list (countries, states, banks...)
// 'checks': tick boxes, any number of the options (kept as "A,B" while editing, a list in the API)
// 'checkbox': one tick that must be given, e.g. a consent - its text is the field's placeholder
// 'notice': a notice period - a number and Months / Days beside it (Months unless chosen), kept as "1M" / "30D" (2026-12-23)
export type FieldType = 'text' | 'email' | 'number' | 'date' | 'select' | 'search' | 'yesno' | 'textarea' | 'checks' | 'checkbox' | 'notice'

export type FieldDef = {
  name: string
  label: string
  type?: FieldType
  options?: Option[]
  required?: boolean
  // takes the full row of the grid
  wide?: boolean
  placeholder?: string
  disabled?: boolean
  // starts a sub-heading inside a long form (shown when it differs from the previous field's group)
  group?: string
  // a number shown only as its last 4 digits in read-only summaries (Aadhaar, account number)
  sensitive?: boolean
  // a short note under the field
  hint?: string
  // an explanation behind an (i) next to the label (CLAUDE.md section 5 - never written into the form)
  info?: string
  // what is wrong with the value now, shown under the field in red
  error?: string
  // a date field's earliest / latest day (yyyy-mm-dd)
  min?: string
  max?: string
  // a 'search' field's text when no option fits
  empty?: string
  // shown for information only and never sent when saving (e.g. the candidate's e-mail from the offer)
  readOnly?: boolean
  // shown only when this returns true for the values being edited (e.g. the spouse's name only when married);
  // a hidden field is not sent, so an answer that no longer applies is cleared
  showIf?: (values: FormValues) => boolean
  // a 'search' field that also takes any text typed in when no option fits (e.g. a qualification not in the list)
  allowCustom?: boolean
  // with allowCustom: text typed and left without picking is kept, as in a text box (e.g. a village)
  keepTyped?: boolean
  // a 'search' field whose typed text, when no option fits, can be added to its master list (e.g. a new position)
  create?: CreateOption
  // other fields to set when this one changes, e.g. a nominee picked from the family details brings their relationship
  // and date of birth
  // (`values`: the form as it was before this change)
  fills?: (value: string, values: FormValues) => FormValues | undefined
}

export type FormValues = Record<string, string>

export const isShown = (field: FieldDef, values: FormValues) => !field.showIf || field.showIf(values)

// API object -> form strings
export function toFormValues(fields: FieldDef[], data: Record<string, unknown> | null | undefined): FormValues {
  const values: FormValues = {}
  for (const field of fields) {
    const value = data?.[field.name]
    if (value === null || value === undefined) values[field.name] = ''
    else if (Array.isArray(value)) values[field.name] = value.join(',')
    else if (value instanceof Date) values[field.name] = toDateInput(value)
    else if (typeof value === 'boolean') values[field.name] = value ? 'yes' : 'no'
    else values[field.name] = String(value)
  }
  return values
}

function convert(field: FieldDef, raw: string): unknown {
  const value = raw.trim()
  if (value === '') return undefined
  switch (field.type) {
    case 'date':
      return fromDateInput(value)
    case 'number':
      return Number(value)
    case 'yesno':
      return value === 'yes'
    case 'checks':
      return value.split(',').filter(Boolean)
    case 'checkbox':
      return value === 'yes' ? true : undefined
    default:
      return value
  }
}

// Form strings -> API object; empty fields are left out.
export function fromFormValues(fields: FieldDef[], values: FormValues): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.readOnly || !isShown(field, values)) continue
    const value = convert(field, values[field.name] ?? '')
    if (value !== undefined) out[field.name] = value
  }
  return out
}

// Only the fields that changed; a cleared field becomes null (for update APIs).
export function changedValues(fields: FieldDef[], initial: FormValues, values: FormValues): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.readOnly) continue
    // a field that no longer applies is cleared
    const value = isShown(field, values) ? (values[field.name] ?? '') : ''
    if (value === (initial[field.name] ?? '')) continue
    out[field.name] = convert(field, value) ?? null
  }
  return out
}

// ---- Salary breakup of an offer: component id -> monthly amount as typed ----

export type BreakupValues = Record<number, string>

// An amount as typed: whole, or with up to 2 decimals (paise - 2026-11-24); a half-typed "12." or ".5" counts as 12 / 0.5
export const AMOUNT_PATTERN = /^(\d+(\.\d{0,2})?|\.\d{1,2})$/

// The lines to save: components with an amount (0 is kept - e.g. "Reimbursement 0")
export function breakupLines(values: BreakupValues) {
  return Object.entries(values)
    .filter(([, v]) => v !== '' && AMOUNT_PATTERN.test(v))
    .map(([id, v]) => ({ salaryComponentId: Number(id), monthlyAmount: Number(v) }))
}

// ---- Employment stages (2026-12-12): the planned pay of the later stages ----
// Employment stages (approved by the user 2026-12-12): the planned pay of the stages after the one an offer starts at -
// probation (a trainee's offer only, optional) and after confirmation (required on the onboarding form - the user,
// 2026-12-27). Each stage's fixed CTC at least the one before (the backend checks it too). Edited with StagePayFields
// (an offer, and an employee's planned pay).
export type StageKey = 'PROBATION' | 'CONFIRMED'
export type StagePayValue = { annualCtc: string; performancePayAnnual: string; breakup: BreakupValues }
export type StagePayValues = Record<StageKey, StagePayValue>

export const EMPTY_STAGE: StagePayValue = { annualCtc: '', performancePayAnnual: '', breakup: {} }
export const STAGE_TITLE: Record<StageKey, string> = { PROBATION: 'Pay during probation', CONFIRMED: 'Pay after confirmation' }

type Saved = { stage: 'TRAINEE' | 'PROBATION' | 'CONFIRMED'; annualCtc: number; performancePayAnnual: number | null; lines: { monthlyAmount: number; salaryComponent: { id: number } }[] }
// The form's values from what the offer has saved
export function stagePayValuesOf(saved: Saved[] | undefined): StagePayValues {
  const of = (stage: StageKey): StagePayValue => {
    const row = saved?.find((s) => s.stage === stage)
    return row
      ? {
          annualCtc: String(row.annualCtc),
          performancePayAnnual: row.performancePayAnnual ? String(row.performancePayAnnual) : '',
          breakup: Object.fromEntries(row.lines.map((l) => [l.salaryComponent.id, String(l.monthlyAmount)])),
        }
      : EMPTY_STAGE
  }
  return { PROBATION: of('PROBATION'), CONFIRMED: of('CONFIRMED') }
}

// The stages an offer plans after its first: a trainee's offer probation and confirmed, any other confirmed alone
export const stagesAfterFirst = (trainee: boolean): StageKey[] => (trainee ? ['PROBATION', 'CONFIRMED'] : ['CONFIRMED'])
// A trainee's probation pay left unset - optional, shown with a warning (the user, 2026-12-13). Confirmed pay is required
// on the offer (the user, 2026-12-27), so it is not listed here.
export function unsetStages(o: { trainee: boolean; probationMonths: number | null; given: string[] }): StageKey[] {
  return o.trainee && !o.given.includes('PROBATION') ? ['PROBATION'] : []
}
// what an unset optional stage means, in a few words
export const UNSET_STAGE: Record<StageKey, string> = {
  PROBATION: 'Not set - stays at the training pay unless the training review changes it',
  CONFIRMED: 'Required on the offer',
}
// an offer still without confirmed pay (an older draft, or an ATS intake) - sending and the form need it
export const missingConfirmedPay = (given: string[]) => !given.includes('CONFIRMED')
// What the API takes: only the stages given, with a CTC typed
export function stagePaysInput(values: StagePayValues, stages: StageKey[]) {
  return stages
    .filter((stage) => Number(values[stage].annualCtc) > 0)
    .map((stage) => ({
      stage,
      annualCtc: Number(values[stage].annualCtc),
      performancePayAnnual: Number(values[stage].performancePayAnnual) > 0 ? Number(values[stage].performancePayAnnual) : null,
      salaryLines: breakupLines(values[stage].breakup),
    }))
}

