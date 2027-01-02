import { Confirm, TaskLayout } from './HrControls'
import { IntakeDraftAction, useIntakeDraft, type IntakeDetails } from './IntakeDraft'
import { Journey, DayField, Counter } from './Journey'
import { Salary, totals, amountsOf, examples, type Amounts } from './Salary'
import { useLayoutEffect, useState, useRef, type RefObject } from 'react'
import { Animated, Text, TextInput, View } from 'react-native'
import { type rpc } from './hrms'
import { useRead, words, Bar, type LiveData } from './Live'
import { InrLine } from './InrRate'
import { Tap, Rise, feedback, PageSwap, Unfold, useSettle } from './Motion'
import { type Access, type Entry, Action, Problem, verify, editable } from './RoleAccess'
import { Panorama, ui } from './Workspace'
import { ink, muted, paper, tints, type Tint } from './theme'

type Offer = Parameters<typeof rpc.candidates.create>[0]
const kinds: Record<Offer['joiningType'], Offer['employmentType'][]> = {
  REGULAR: ['PERMANENT', 'CONTRACT'],
  CONSULTANT_INTERN: ['CONSULTANT', 'TRAINEE', 'APPRENTICE'],
  OVERSEAS: ['PERMANENT', 'CONTRACT', 'CONSULTANT', 'TRAINEE'],
}
const intakeFields = {
  Salutation: 'salutation', 'Joining link': 'joiningFormOnAcceptance',
  'First name': 'firstName', 'Middle name': 'middleName', 'Last name': 'lastName', Mobile: 'mobile',
  'Personal email': 'personalEmail', Address: 'address', Vacancy: 'approvedPositionId', Designation: 'designationId',
  'Work location': 'workLocationId', Position: 'positionId',
  Reason: 'hiringReason', 'Employee code': 'replacementEmployeeCode', 'Joining type': 'joiningType',
  Employment: 'employmentType', Workforce: 'workforceCategory', 'Joining date': 'proposedJoiningDate',
  'Contract end': 'contractEndDate', 'Valid until': 'offerValidUntil', 'Annual fixed CTC': 'annualCtc',
  'Performance pay': 'performancePayAnnual', 'Confirmed CTC': 'confirmedCtc', 'Same pay': 'confirmedSameAsProbation', 'Probation CTC': 'probationCtc',
  'Probation months': 'probationMonths', 'Training months': 'trainingMonths', 'Notice during training': 'noticeMonthsTraining',
  'Notice during probation': 'noticeMonthsProbation', 'Notice after confirmation': 'noticeMonthsConfirmed',
  'Date of birth': 'dateOfBirth', 'Total experience (years)': 'totalExperienceYears', 'Last company': 'lastCompany',
  'Existing CTC per year': 'existingAnnualCtc', 'Final interviewer': 'finalInterviewer', 'Recruiter name': 'recruiterName',
}
// the background at the interview (2026-12-28): optional, a record only - for the "LOI pending" export on the website
const background = ['Date of birth', 'Total experience (years)', 'Last company', 'Existing CTC per year'] as const
const intakeSteps = ['candidate', 'position', 'pay', 'stages'] as const
const iso = (v: string) => new Date(v + 'T00:00:00Z')
const dateOK = (v: string) => Number.isFinite(+iso(v)) && iso(v).toISOString().slice(0, 10) === v
const money = (n: number) => n.toLocaleString('en-IN')
// A notice period in months or days (2026-12-22): saved as "1M" / "30D" (a bare number is months); here a count and its unit
const NOTICES = ['Notice during probation', 'Notice after confirmation', 'Notice during training']
const noticeCount = (n: string | null) => (n === null ? '' : (/^\s*(\d+)/.exec(n)?.[1] ?? ''))
const noticeUnit = (n: string | null) => (/d\s*$/i.test(n ?? '') ? 'DAYS' : 'MONTHS')
// A contract's length, both days included (whole months, then the days left) - copies of periodEnd / periodLength in
// backend/src/shared/utils/dates.ts, change them together. Used to remind HR when the joining date moves (2026-12-22)
function periodEnd(start: Date, months: number) {
  const month = start.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(start.getUTCFullYear(), month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(start.getUTCFullYear(), month, Math.min(start.getUTCDate(), lastDay)) - 86_400_000)
}
function periodLength(start: Date, end: Date) {
  if (end < start) return null
  let months = 0
  while (periodEnd(start, months + 1) <= end) months++
  return { months, days: Math.round((end.getTime() - periodEnd(start, months).getTime()) / 86_400_000) }
}
const periodText = (p: { months: number; days: number }) => {
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  return !p.months ? part(p.days, 'day') : p.days ? `${part(p.months, 'month')} ${part(p.days, 'day')}` : part(p.months, 'month')
}
export function Options({
  items,
  value,
  set,
  tint,
}: {
  items: string[]
  value: string
  set: (s: string) => void
  tint: Tint
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
      {items.map((item) => (
        <Tap key={item} label={words(item)} selected={item === value} onPress={() => set(item)}>
          <View
            style={{
              paddingVertical: 11,
              paddingHorizontal: 14,
              borderRadius: 24,
              backgroundColor: item === value ? tints[tint][0] : paper,
            }}
          >
            <Text style={ui.body}>{words(item)}</Text>
          </View>
        </Tap>
      ))}
    </View>
  )
}
// Where the pay sits inside the approved range.
function PayRange({ low, high, pay, currency, tint }: { low: number; high: number; pay: number; currency: string; tint: Tint }) {
  const [accent, soft, , , deep] = tints[tint]
  const [width, measure] = useState(0)
  const out = pay > 0 && (pay < low || pay > high)
  const at = useSettle(pay > 0 ? Math.min(1, Math.max(0, high === low ? 1 : (pay - low) / (high - low))) : 0)
  return (
    <View style={{ gap: 8 }}>
      <View onLayout={(e) => measure(e.nativeEvent.layout.width)} style={{ height: 26, justifyContent: 'center' }}>
        <View style={{ height: 10, borderRadius: 6, backgroundColor: soft }} />
        {pay > 0 && !!width && (
          <Animated.View
            style={{
              position: 'absolute', width: 26, height: 26, borderRadius: 13, borderWidth: 5, borderColor: 'white',
              backgroundColor: out ? '#9D3628' : deep, boxShadow: '0 1px 6px rgba(50,40,10,.28)',
              transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [0, width - 26] }) }],
            }}
          />
        )}
      </View>
      <View style={ui.row}>
        <Text style={ui.label}>{money(low)}</Text>
        <Text style={ui.label}>{money(high)}</Text>
      </View>
      <Text style={[ui.body, { color: out ? '#9D3628' : pay > 0 ? deep : muted }]}>
        {!pay ? 'Pay not entered yet' : currency + ' ' + money(pay) + (pay < low ? ' · below the approved range' : pay > high ? ' · above the approved range' : ' · within the approved range')}
      </Text>
    </View>
  )
}
type Draft = Awaited<ReturnType<typeof rpc.candidates.get>>
// the saved confirmed pay equals the probation pay - a trainee's planned one, else the offer's own (2026-12-28)
function samePayOf(c: Draft) {
  const confirmed = c.stagePays.find((p) => p.stage === 'CONFIRMED')
  const planned = c.stagePays.find((p) => p.stage === 'PROBATION')
  const probation = c.employmentType !== 'TRAINEE' ? { ...c, lines: c.salaryLines } : planned
  const key = (p: { annualCtc: number; performancePayAnnual: number | null; lines: { monthlyAmount: number; salaryComponent: { id: number } }[] }) =>
    JSON.stringify([p.annualCtc, p.performancePayAnnual ?? 0, p.lines.map((l) => [l.salaryComponent.id, l.monthlyAmount]).sort((a, b) => a[0] - b[0])])
  return !!confirmed && !!probation && key(confirmed) === key(probation)
}
function defaults(c: Draft): Record<string, string> {
  const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? ''
  const stage = (name: string) => String(c.stagePays.find((p) => p.stage === name)?.annualCtc ?? '')
  return {
    Salutation: c.salutation ?? '',
    'Joining link': c.joiningFormOnAcceptance ? 'yes' : '',
    'First name': c.firstName,
    'Middle name': c.middleName ?? '',
    'Last name': c.lastName ?? '',
    Mobile: c.mobile,
    'Personal email': c.personalEmail ?? '',
    Address: c.address ?? '',
    'Date of birth': day(c.dateOfBirth),
    'Total experience (years)': String(c.totalExperienceYears ?? ''),
    'Last company': c.lastCompany ?? '',
    'Existing CTC per year': String(c.existingAnnualCtc ?? ''),
    'Final interviewer': c.finalInterviewer ?? '',
    'Recruiter name': c.recruiterName ?? '',
    Vacancy: String(c.approvedPositionId ?? ''),
    Designation: String(c.designation?.id ?? ''),
    'Work location': String(c.workLocation?.id ?? ''),
    Position: String(c.position?.id ?? ''),
    Reason: c.hiringReason ?? 'NEW_POSITION',
    'Employee code': c.replacementEmployee?.employeeCode ?? '',
    'Joining type': c.joiningType,
    Employment: c.employmentType,
    Workforce: c.workforceCategory,
    'Joining date': day(c.proposedJoiningDate),
    'Contract end': day(c.contractEndDate),
    'Valid until': day(c.offerValidUntil),
    'Annual fixed CTC': String(c.annualCtc),
    'Performance pay': String(c.performancePayAnnual ?? ''),
    'Confirmed CTC': stage('CONFIRMED'),
    'Same pay': samePayOf(c) ? 'yes' : '',
    'Probation CTC': stage('PROBATION'),
    'Probation months': String(c.probationMonths ?? ''),
    'Training months': String(c.trainingMonths ?? ''),
    'Notice during training': noticeCount(c.noticeMonthsTraining),
    'Notice during probation': noticeCount(c.noticeMonthsProbation),
    'Notice after confirmation': noticeCount(c.noticeMonthsConfirmed),
    'Notice during training unit': noticeUnit(c.noticeMonthsTraining),
    'Notice during probation unit': noticeUnit(c.noticeMonthsProbation),
    'Notice after confirmation unit': noticeUnit(c.noticeMonthsConfirmed),
  }
}
async function choices(access: Access, draft?: Draft) {
  const me = await verify(access),
    grants = me.dataAccess.ONBOARDING?.WRITE
  const [positions, jobs, requirements, locations, posts] = await Promise.all([
    access.client.candidates.approvedPositions.list({ includeClosed: !!draft }),
    access.client.organization.designations.list(),
    access.client.candidates.documents.requirements(),
    access.client.organization.workLocations.list(),
    access.client.organization.positions.list(),
  ])
  return {
    positions: positions.filter(
      (p) =>
        // a full vacancy still takes drafts, as on the web: the seat is taken when the LOI is sent
        (!p.closedAt || p.id === draft?.approvedPositionId) &&
        (grants === 'ALL' ||
          grants?.some(
            (g) =>
              (g.companyId === null || g.companyId === p.companyId) &&
              (g.plantId === null || g.plantId === p.plantId) &&
              (g.departmentId === null || g.departmentId === p.departmentId),
          )),
    ),
    jobs,
    requirements,
    locations: locations.map((l) => ({ id: l.id, name: l.name })),
    // the candidate's own position stays choosable when it was retired since
    posts: [...posts, ...(draft?.position && !posts.some((p) => p.id === draft.position!.id) ? [draft.position] : [])],
  }
}
const sample = {
  jobs: [
    { id: 1, name: 'Design engineer' },
    { id: 2, name: 'Senior engineer' },
  ],
  locations: [
    { id: 1, name: 'Kharagpur' },
    { id: 2, name: 'Jamshedpur' },
  ],
  posts: [
    { id: 1, name: 'Plant design engineer' },
    { id: 2, name: 'Process engineer' },
  ],
}
// Case and spacing never tell two positions apart (as the server refuses such a duplicate)
const postKey = (v: string) => v.toLowerCase().replace(/\s+/g, '')
export function Candidate({
  access,
  live,
  tint,
  guard,
  close,
  created,
  top,
  draft,
  approved,
  vacancyId,
  samplePositions,
  recordVacancy,
}: {
  recordVacancy?: (done: (id?: number) => void) => React.ReactNode
  vacancyId?: number
  samplePositions?: typeof import('./Vacancies').initialVacancies
  draft?: Draft
  // the CEO approved it: its position may differ from the vacancy's (2027-01-02)
  approved?: boolean
  access?: Access
  live?: LiveData
  tint: Tint
  guard: RefObject<null | (() => void)>
  close: () => void
  created: (e: Entry) => void
  top: () => void
}) {
  const [accent, soft, , , deep] = tints[tint]
  const [rev, bump] = useState(0),
    [stage, move] = useState(0),
    [busy, wait] = useState(false),
    [discard, ask] = useState(false),
    [error, fail] = useState('')
  const saved = useIntakeDraft(draft ? undefined : access, { kind: 'CANDIDATE' }, close, fail)
  const [webFields, setWebFields] = useState<Record<string, string>>({})
  const [initial] = useState<Record<string, string>>(() =>
    draft ? defaults(draft) : { Salutation: 'MR', 'Recruiter name': live?.me.name ?? '', ...(vacancyId && { Vacancy: String(vacancyId) }) },
  )
  const [extras, request] = useState<NonNullable<Offer['extraRequiredDocuments']>>(
    () => (draft?.extraRequiredDocuments as NonNullable<Offer['extraRequiredDocuments']>) ?? [],
  )
  const [values, put] = useState<Record<string, string>>({}),
    lock = useRef(false)
  const { data, error: problem } = useRead(access ? 'add' + rev : null, () => choices(access!, draft))
  const source = access ? data : { ...sample, positions: samplePositions ?? [] }
  const v = (key: string, fallback = '') => values[key] ?? (initial[key] || fallback)
  const set = (key: string, value: string) => {
    fail('')
    // "same as the HOD" follows the vacancy
    const next = key === 'Vacancy' && position && v('Final interviewer') === position.hod.name ? source?.positions.find((p) => p.id === +value) : undefined
    put((old) => ({ ...old, [key]: value, ...(next && { 'Final interviewer': next.hod.name }) }))
  }
  const position = source?.positions.find((p) => p.id === +v('Vacancy')),
    job = source?.jobs.find((j) => j.id === +v('Designation'))
  // compulsory (2026-12-18): the vacancy's when it names them, else chosen here
  const workLocationId = position?.workLocationId ?? (+v('Work location') || undefined),
    postOfVacancy = approved && position?.id === draft?.approvedPositionId ? null : position?.positionId,
    postId = postOfVacancy ?? (+v('Position') || undefined)
  const [addedPosts, addPost] = useState<{ id: number; name: string }[]>([])
  const posts = [...(source?.posts ?? []), ...addedPosts.filter((a) => !source?.posts.some((p) => p.id === a.id))]
  async function newPosition(name: string) {
    if (!access) {
      // sample mode stays on this device
      const made = { id: -Date.now(), name }
      addPost((old) => [...old, made])
      return set('Position', String(made.id))
    }
    wait(true)
    try {
      const made = await access.client.organization.positions.create({ name })
      addPost((old) => [...old, made])
      set('Position', String(made.id))
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not add the position.')
    } finally {
      wait(false)
    }
  }
  const joiningType = v('Joining type', 'REGULAR') as Offer['joiningType'],
    employmentType = v('Employment', kinds[joiningType]?.[0] ?? 'PERMANENT') as Offer['employmentType']
  const workforceCategory = v('Workforce', 'WHITE_COLLAR') as Offer['workforceCategory']
  const replacement = v('Reason') === 'REPLACEMENT',
    trainee = employmentType === 'TRAINEE',
    contract = ['CONTRACT', 'APPRENTICE'].includes(employmentType),
    // as on the web (the user, 2026-12-22 - a consultant's end date was hidden here and wiped on save): every kind but
    // permanent and trainee has a contract end date - required for a contract / apprentice, optional for the rest
    hasEnd = !['PERMANENT', 'TRAINEE'].includes(employmentType)
  // the joining date moved and the contract end did not (the user, 2026-12-22): remind HR and offer the end date that keeps
  // the length - an option only, never applied by itself
  const contractShift = (() => {
    const was0 = initial['Joining date'], end0 = initial['Contract end'], now0 = v('Joining date')
    if (!draft || !was0 || !end0 || !dateOK(now0) || now0 === was0 || v('Contract end') !== end0) return null
    const was = periodLength(iso(was0), iso(end0))
    if (!was) return null
    const keeps = new Date(periodEnd(iso(now0), was.months).getTime() + was.days * 86_400_000).toISOString().slice(0, 10)
    return { was, now: periodLength(iso(now0), iso(end0)), keeps }
  })()
  const annualCtc = +v('Annual fixed CTC'),
    // "same as during probation" (the user, 2026-12-28): the confirmed pay follows the probation pay
    samePay = v('Same pay') === 'yes',
    confirmedCtc = samePay ? v(employmentType === 'TRAINEE' ? 'Probation CTC' : 'Annual fixed CTC') : v('Confirmed CTC'),
    final = +confirmedCtc || 0
  const name = [v('First name'), v('Middle name'), v('Last name')].map((part) => part.trim()).filter(Boolean).join(' ')
  const [adding, add] = useState(false)
  const [extra, more] = useState(!!(draft?.middleName || draft?.address || background.some((label) => initial[label]))),
    [periodsOpen, expand] = useState(false)
  const [manual, editPay] = useState<Record<string, Amounts>>({})
  const readIntake = (): IntakeDetails => ({
    section: intakeSteps[stage] ?? 'candidate',
    values: {
      ...webFields,
      ...Object.fromEntries(Object.entries(intakeFields).map(([label, field]) => [field, v(label)])),
      confirmedCtc,
      joiningType, employmentType, workforceCategory,
      hiringReason: v('Reason', 'NEW_POSITION'),
      companyId: String(position?.companyId ?? ''), plantId: String(position?.plantId ?? ''),
      departmentId: String(position?.departmentId ?? ''),
      extraRequiredDocuments: extras.join(','),
    },
    pay: {
      ...(manual.FIXED && { FIRST: manual.FIXED }),
      ...(manual.PROBATION && { PROBATION: manual.PROBATION }),
      ...(manual.CONFIRMED && { CONFIRMED: manual.CONFIRMED }),
    },
  })
  const restoreIntake = ({ values: fields, pay, section }: IntakeDetails) => {
    setWebFields(fields)
    put(Object.fromEntries(Object.entries(intakeFields).map(([label, field]) => [label, fields[field] ?? ''])))
    request((fields.extraRequiredDocuments ?? '').split(',').filter(Boolean) as NonNullable<Offer['extraRequiredDocuments']>)
    editPay(Object.fromEntries(Object.entries({ FIXED: pay?.FIRST, PROBATION: pay?.PROBATION, CONFIRMED: pay?.CONFIRMED }).filter((entry): entry is [string, Amounts] => entry[1] !== undefined)))
    more(!!(fields.middleName || fields.address || background.some((label) => fields[intakeFields[label]])))
    const step = intakeSteps.findIndex(item => item === section)
    move(step < 0 ? ({ approved: 1, dates: 2, documents: 2, after: 3 }[section] ?? 0) : step)
    top()
  }
  const dirty =
    Object.keys(manual).length > 0 ||
    !!Object.keys(values).length ||
    JSON.stringify(extras) !== JSON.stringify(draft?.extraRequiredDocuments ?? [])
  const go = (n: number) => {
    move(n)
    fail('')
    top()
  }
  useLayoutEffect(() => {
    if (adding) return
    guard.current = busy || saved.busy ? () => {} : stage ? () => go(stage - 1) : dirty ? () => ask(true) : draft ? close : null
    return () => {
      guard.current = null
    }
  })
  useLayoutEffect(() => {
    if (adding || !access || !live || !dirty) return
    live.resumeJoining.current = async () => {
      const me = await verify(access)
      return draft
        ? editable(me, draft) &&
            (await access.client.candidates.get({ id: draft.id })).updatedAt.getTime() ===
              draft.updatedAt.getTime()
        : me.access.ONBOARDING === 'WRITE'
    }
    return () => {
      live.resumeJoining.current = null
    }
  }, [access, live, dirty, adding])
  function field(label: string, placeholder = '', numeric = false, initial = '') {
    return (
      <View key={label} style={{ gap: 5 }}>
        <Text style={ui.label}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          value={v(label, initial)}
          editable={!busy}
          style={ui.field}
          placeholderTextColor={muted}
          placeholder={placeholder}
          keyboardType={
            label === 'Total experience (years)'
              ? 'decimal-pad'
              : numeric
              ? 'number-pad'
              : label === 'Personal email'
                ? 'email-address'
                : label === 'Mobile'
                  ? 'phone-pad'
                  : 'default'
          }
          autoCapitalize={label === 'Personal email' ? 'none' : 'sentences'}
          onChangeText={(text) => set(label, text)}
        />
      </View>
    )
  }
  function option(label: string, items: string[], fallback = items[0]) {
    return (
      <>
        <Text style={ui.label}>{label}</Text>
        <Options
          tint={tint}
          items={items}
          value={v(label, fallback)}
          set={(item) => {
            set(label, item)
            if (label === 'Joining type') set('Employment', kinds[item as Offer['joiningType']][0])
          }}
        />
      </>
    )
  }
  function picker(label: string, items: { id: number; text: string }[]) {
    const selected = items.find((i) => i.id === +v(label)),
      matches = items.filter((i) =>
        i.text.toLowerCase().includes(
          v('Find ' + label)
            .trim()
            .toLowerCase(),
        ),
      )
    return (
      <View style={{ gap: 8 }}>
        <Text style={ui.body}>{label}</Text>
        {!selected && items.length > 5 && field('Find ' + label, 'Type to search')}
        {(selected ? [selected] : matches.slice(0, +v(label + 'Limit', '6'))).map((i) => (
          <Tap
            key={i.id}
            label={i.text}
            selected={!!selected}
            onPress={() => set(label, selected ? '' : String(i.id))}
          >
            <View style={{ gap: 4, padding: 13, borderRadius: 16, backgroundColor: selected ? soft : paper }}>
              <Text style={ui.body}>{i.text.split(' · ')[0]}</Text>
              {i.text.includes(' · ') && <Text style={ui.label}>{i.text.split(' · ').slice(1).join(' · ')}</Text>}
              {selected && <Text style={[ui.label, { color: deep }]}>Selected · Tap to change</Text>}
            </View>
          </Tap>
        ))}
        {!selected && matches.length > +v(label + 'Limit', '6') && (
          <Action label="More results" run={() => set(label + 'Limit', String(+v(label + 'Limit', '6') + 12))} />
        )}
        {!matches.length && !selected && (
          <Text style={ui.label}>{items.length ? 'No matches' : 'No available options for this role'}</Text>
        )}
      </View>
    )
  }
  const periods = [
    'Probation months',
    'Notice during probation',
    'Notice after confirmation',
    ...(trainee ? ['Training months', 'Notice during training'] : []),
  ]
  const months = (label: string) => (label.includes('months') ? '6' : '1')
  // a notice's unit and its longest count: 24 months or 730 days
  const unitOf = (label: string) => v(label + ' unit', 'MONTHS')
  const most = (label: string) => (label === 'Training months' ? 36 : NOTICES.includes(label) && unitOf(label) === 'DAYS' ? 730 : 24)
  const notice = (label: string, fallback = '1') => +v(label, fallback) + (unitOf(label) === 'DAYS' ? 'D' : 'M')
  const stages: NonNullable<Offer['stagePays']> = []
  if (trainee && v('Probation CTC')) stages.push({ stage: 'PROBATION', annualCtc: +v('Probation CTC'), performancePayAnnual: Number(webFields.probationPerformance) || undefined })
  const confirmedPerformance = !samePay ? webFields.confirmedPerformance : trainee ? (webFields.probationPerformance ?? draft?.stagePays.find((p) => p.stage === 'PROBATION')?.performancePayAnnual) : v('Performance pay')
  if (confirmedCtc) stages.push({ stage: 'CONFIRMED', annualCtc: +confirmedCtc, performancePayAnnual: Number(confirmedPerformance) || undefined })
  const pay = { annualCtc, joiningType, employmentType, workforceCategory }
  const recalc =
    !draft ||
    annualCtc !== draft.annualCtc ||
    workforceCategory !== draft.workforceCategory ||
    joiningType !== draft.joiningType ||
    employmentType !== draft.employmentType
  const plans = [{ stage: 'FIXED', annualCtc }, ...stages]
  const breakup = useRead(access && stage === 3 ? JSON.stringify([pay, stages, rev]) : null, async () => {
    const org = access!.client.organization
    const [parts, amounts] = await Promise.all([
      org.salaryComponents.list(),
      Promise.all(
        plans.map(async (plan, i) => {
          const old = draft?.stagePays.find((p) => p.stage === plan.stage)
          const saved =
            !recalc && draft
              ? i === 0
                ? draft.salaryLines
                : old && old.annualCtc === plan.annualCtc
                  ? old.lines
                  : undefined
              : undefined
          if (saved)
            return {
              mode: 'Saved',
              values: amountsOf(
                saved.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount })),
              ),
            }
          const result = await org.salaryStructures.calculate({ ...pay, annualCtc: plan.annualCtc })
          return {
            mode: result.structure ? 'Structure' : 'Optional',
            values: amountsOf(result.structure ? result.lines.filter((l) => l.monthlyAmount > 0) : []),
          }
        }),
      ),
    ])
    const used = [...(draft?.salaryLines ?? []), ...(draft?.stagePays.flatMap((s) => s.lines) ?? [])].map(
      (l) => l.salaryComponent,
    )
    return { amounts, parts: Array.from(new Map([...used, ...parts].map((c) => [c.id, c])).values()) }
  })
  const salaries = plans.map((p, i) => {
    // the same pay has the same breakup
    const from = samePay && p.stage === 'CONFIRMED' ? (trainee ? 'PROBATION' : 'FIXED') : p.stage
    const base = breakup.data?.amounts[from === p.stage ? i : plans.findIndex((plan) => plan.stage === from)],
      values = manual[from] ?? base?.values ?? {}
    return {
      ...p,
      values,
      mode: manual[from] ? 'Manual' : (base?.mode ?? 'Optional'),
      ...totals(values, p.annualCtc),
    }
  })
  const invalid = salaries.find((s) => s.error)
  async function next() {
    if (saved.busy || lock.current) return
    if (
      stage === 0 &&
      (!v('First name').trim() ||
        !/^\+?[0-9]{10,15}$/.test(v('Mobile').trim()) ||
        !/^\S+@\S+\.\S+$/.test(v('Personal email').trim()))
    )
      return fail('Enter a first name, mobile with country code or 10 digits, and email.')
    if (stage === 0) {
      const born = v('Date of birth').trim(), years = v('Total experience (years)').trim(), earns = v('Existing CTC per year').trim()
      if (born && (!dateOK(born) || +iso(born) >= Date.now())) return fail('Use YYYY-MM-DD for the date of birth. It must be in the past.')
      if (years && (!/^\d{1,2}(\.\d)?$/.test(years) || +years > 60)) return fail('Enter the total experience in years, e.g. 5.5.')
      if (earns && (!/^\d+$/.test(earns) || +earns <= 0)) return fail('Enter the existing CTC as a whole annual amount.')
    }
    if (stage === 1 && (!position || !job || !workLocationId || !postId || (replacement && !v('Employee code').trim())))
      return fail('Choose a vacancy, designation, work location and position. Replacements also need an employee code.')
    if (stage === 2) {
      if (
        !dateOK(v('Joining date')) ||
        (hasEnd && (contract || !!v('Contract end')) && (!dateOK(v('Contract end')) || v('Contract end') <= v('Joining date'))) ||
        (v('Valid until') && !dateOK(v('Valid until')))
      )
        return fail('Use YYYY-MM-DD for dates. The contract must end after joining.')
      if (v('Valid until') && v('Valid until') > v('Joining date'))
        return fail('"Valid until" must be on or before the joining date.')
      if (!Number.isInteger(final) || final <= 0)
        return fail(samePay && trainee ? 'Enter the probation CTC.' : 'Enter the confirmed CTC.')
      if (
        !position ||
        !Number.isInteger(annualCtc) ||
        annualCtc <= 0 ||
        stages.some(
          (s, i) => !Number.isInteger(s.annualCtc) || s.annualCtc < (i ? stages[0].annualCtc : annualCtc),
        ) ||
        final < position.annualCtcMin ||
        final > position.annualCtcMax
      )
        return fail('Use whole annual amounts, increasing or equal at each stage. Final pay must be in range.')
      if (
        periods.some(
          (k) =>
            !/^\d+$/.test(v(k, months(k))) ||
            +v(k, months(k)) > most(k) ||
            (k === 'Training months' && !+v(k, months(k))),
        )
      )
        return fail('Use 0–24 whole months (notice: 0–24 months or 0–730 days), or 1–36 months for training.')
    }
    if (stage < 3) return go(stage + 1)
    if (!position || !job || !workLocationId || !postId || (access && !breakup.data)) return
    if (invalid) return fail(words(invalid.stage) + ' · ' + invalid.error)
    lock.current = true
    wait(true)
    fail('')
    try {
      let id = -Date.now()
      if (access) {
        const p = data?.positions.find((p) => p.id === position.id)
        if (!p || (await verify(access)).access.ONBOARDING !== 'WRITE')
          throw Error('Refresh the approved vacancies.')
        const input: Offer = {
          draftRevision: saved.revision,
          salutation: (v('Salutation') || undefined) as Offer['salutation'],
          middleName: v('Middle name').trim() || undefined,
          extraRequiredDocuments: extras,
          ...pay,
          approvedPositionId: p.id,
          hiringReason: replacement ? 'REPLACEMENT' : 'NEW_POSITION',
          replacementEmployeeCode: replacement ? v('Employee code').trim() : undefined,
          firstName: v('First name').trim(),
          lastName: v('Last name').trim() || undefined,
          mobile: v('Mobile').trim(),
          personalEmail: v('Personal email').trim(),
          address: v('Address').trim() || undefined,
          dateOfBirth: v('Date of birth').trim() ? iso(v('Date of birth').trim()) : undefined,
          totalExperienceYears: v('Total experience (years)').trim() ? +v('Total experience (years)') : undefined,
          lastCompany: v('Last company').trim() || undefined,
          existingAnnualCtc: +v('Existing CTC per year') || undefined,
          finalInterviewer: v('Final interviewer').trim() || undefined,
          recruiterName: v('Recruiter name').trim() || undefined,
          companyId: p.companyId,
          plantId: p.plantId,
          departmentId: p.departmentId,
          gradeId: p.gradeId ?? (Number(webFields.gradeId) || undefined),
          workLocationId,
          positionId: postId,
          designationId: job.id,
          ctcCurrency: p.currency,
          proposedJoiningDate: iso(v('Joining date')),
          contractEndDate: hasEnd && v('Contract end') ? iso(v('Contract end')) : undefined,
          offerValidUntil: v('Valid until') ? iso(v('Valid until')) : undefined,
          joiningFormOnAcceptance: v('Joining link') === 'yes',
          performancePayAnnual: +v('Performance pay') || undefined,
          probationMonths: +v(periods[0], '6'),
          noticeMonthsProbation: notice(periods[1]),
          noticeMonthsConfirmed: notice(periods[2]),
          trainingMonths: trainee ? +v(periods[3], '6') : undefined,
          noticeMonthsTraining: trainee ? notice(periods[4]) : undefined,
          salaryLines: salaries[0].lines,
          stagePays: stages.map((s, i) => ({ ...s, salaryLines: salaries[i + 1].lines })),
        }
        if (draft) {
          const fresh = await access.client.candidates.get({ id: draft.id })
          if (fresh.status !== draft.status || fresh.updatedAt.getTime() !== draft.updatedAt.getTime())
            throw Error('This candidate changed. Reopen the record to review the latest terms.')
          const period = (i: number, old: number | null) =>
            values[periods[i]] === undefined ? old : +v(periods[i])
          // a notice unchanged (neither its count nor its unit touched) stays as saved
          const noticeOf = (i: number, old: string | null) =>
            values[periods[i]] === undefined && values[periods[i] + ' unit'] === undefined ? old : notice(periods[i], '')
          // Placement and pay are sent only when one changed: the server checks them against the vacancy again, and a
          // closed vacancy would then refuse a corrected phone number too.
          const placed =
            input.approvedPositionId !== draft.approvedPositionId || input.designationId !== draft.designation.id ||
            input.workLocationId !== draft.workLocation?.id || input.positionId !== draft.position?.id ||
            input.companyId !== draft.company.id || input.plantId !== draft.plant.id || input.departmentId !== draft.department?.id ||
            input.annualCtc !== draft.annualCtc || input.ctcCurrency !== draft.ctcCurrency || input.hiringReason !== draft.hiringReason ||
            (p.gradeId ?? null) !== (p.gradeId ? (draft.grade?.id ?? null) : null) ||
            (input.replacementEmployeeCode ?? null) !== (draft.replacementEmployee?.employeeCode ?? null)
          const kept = placed ? {} : {
            approvedPositionId: undefined, companyId: undefined, plantId: undefined, departmentId: undefined, designationId: undefined,
            gradeId: undefined, workLocationId: undefined, positionId: undefined, annualCtc: undefined, ctcCurrency: undefined,
            hiringReason: undefined, replacementEmployeeCode: undefined,
          }
          await access.client.candidates.update({
            ...input,
            id: draft.id,
            expectedUpdatedAt: draft.updatedAt,
            middleName: input.middleName ?? null,
            lastName: input.lastName ?? null,
            address: input.address ?? null,
            dateOfBirth: input.dateOfBirth ?? null,
            totalExperienceYears: input.totalExperienceYears ?? null,
            lastCompany: input.lastCompany ?? null,
            existingAnnualCtc: input.existingAnnualCtc ?? null,
            finalInterviewer: input.finalInterviewer ?? null,
            recruiterName: input.recruiterName ?? null,
            contractEndDate: input.contractEndDate ?? null,
            offerValidUntil: input.offerValidUntil ?? null,
            performancePayAnnual: input.performancePayAnnual ?? null,
            replacementEmployeeCode: input.replacementEmployeeCode ?? null,
            gradeId: p.gradeId ?? (p.id === draft.approvedPositionId ? draft.grade?.id : null),
            probationMonths: period(0, draft.probationMonths),
            noticeMonthsProbation: noticeOf(1, draft.noticeMonthsProbation),
            noticeMonthsConfirmed: noticeOf(2, draft.noticeMonthsConfirmed),
            trainingMonths: trainee ? input.trainingMonths : null,
            noticeMonthsTraining: trainee ? input.noticeMonthsTraining : null,
            salaryLines: recalc || manual.FIXED ? (input.salaryLines ?? []) : undefined,
            stagePays: input.stagePays?.map((s) => {
              const old = draft.stagePays.find((p) => p.stage === s.stage)
              return {
                ...s,
                performancePayAnnual: samePay && s.stage === 'CONFIRMED' ? (s.performancePayAnnual ?? null) : old?.performancePayAnnual,
              }
            }),
            ...kept,
          })
          id = draft.id
        } else id = (await access.client.candidates.create(input)).id
      }
      feedback(true)
      created({
        id,
        name,
        job: job.name,
        site: position.plant.name,
        company: position.company.code,
        date: iso(v('Joining date')),
        status: 'DRAFT',
        createdBy: live?.me.name ?? 'Ira Shah',
        vacancyBy: position?.createdBy?.name ?? null,
      })
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not save. Check the candidate list before retrying.')
    } finally {
      wait(false)
      lock.current = false
    }
  }
  if (adding && recordVacancy)
    return recordVacancy((id) => {
      add(false)
      top()
      if (id) {
        set('Vacancy', String(id))
        bump(rev + 1)
      }
    })
  if (problem) return <Problem message={problem} retry={() => bump(rev + 1)} />
  if (!source)
    return (
      <View style={ui.card}>
        <Bar width={160} height={28} />
        {[1, 2, 3, 4].map((n) => (
          <Bar key={n} height={44} width={240} />
        ))}
      </View>
    )
  return (
    <Rise>
      <View style={{ gap: 12 }}>
        <TaskLayout context={<>
        <Rise key={stage}>
        <View style={[ui.card, { backgroundColor: soft, overflow: 'hidden' }]}>
          <Panorama subject={(['account', 'city', 'records', 'papers'] as const)[stage]} active tint={tint} />
          <Text style={[ui.label, { color: deep }]}>
            {draft ? 'Edit candidate' : 'New candidate'} · {stage + 1} of 4
          </Text>
          <Text style={[ui.title, { width: '64%' }]}>
            {['Contact details', 'Placement', 'Offer terms', 'Check details'][stage]}
          </Text>
          <Text style={[ui.label, { width: '62%' }]}>{name || (position?.title ?? 'Draft · No email sent')}</Text>
        </View>
        </Rise>
        <View pointerEvents={busy ? 'none' : 'auto'}>
          <Journey at={stage} steps={['Contact', 'Role', 'Terms', 'Review']} back={go} tint={tint} />
        </View>
        </>} aside={
        <View style={[ui.card, { gap: 9 }]}>
          <Text style={ui.title}>The offer so far</Text>
          {(
            [
              ['Candidate', name],
              ['Contact', [v('Mobile'), v('Personal email')].filter((x) => x.trim()).join(' · ')],
              ['Vacancy', position && position.title + ' · ' + position.approvalReference],
              ['Place', position && position.company.code + ' · ' + position.plant.name + ' · ' + position.department.name],
              ['Designation', job?.name],
              ['Joining', dateOK(v('Joining date')) ? iso(v('Joining date')).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }) : ''],
            ] as const
          ).map(([label, text]) => (
            <View key={label} style={[ui.row, ui.rule, { paddingTop: 9, alignItems: 'flex-start', gap: 12 }]}>
              <Text style={ui.label}>{label}</Text>
              {text ? (
                <View style={{ flex: 1 }}>
                  <Rise key={label === 'Vacancy' || label === 'Place' || label === 'Designation' ? text : 'typed'}>
                    <Text style={[ui.body, { textAlign: 'right' }]}>{text}</Text>
                  </Rise>
                </View>
              ) : (
                <Text style={ui.label}>To add</Text>
              )}
            </View>
          ))}
          {position && (
            <View style={[ui.rule, { gap: 6 }]}>
              <Text style={ui.label}>{final !== annualCtc ? 'Final fixed pay a year' : 'Fixed pay a year'}, against the approval</Text>
              <PayRange low={position.annualCtcMin} high={position.annualCtcMax} pay={final || 0} currency={position.currency} tint={tint} />
            </View>
          )}
        </View>
        }>
        <PageSwap page={stage}>
        <View style={ui.card} pointerEvents={busy ? 'none' : 'auto'}>
          {stage === 0 ? (
            <>
              {option('Salutation', ['MR', 'MS', 'MRS', 'DR'], '')}
              <View style={ui.inline}>
                <View style={{ flex: 1 }}>{field('First name')}</View>
                <View style={{ flex: 1 }}>{field('Last name', 'Optional')}</View>
              </View>
              {field('Mobile')}
              {field('Personal email', 'For letters and acceptance')}
              <Action
                label={extra ? 'Hide optional details' : 'Middle name, address & background · Optional'}
                color={paper}
                run={() => more(!extra)}
              />
              <Unfold open={extra}>
                  <View style={{ gap: 10 }}>
                    {field('Middle name', 'Optional')}
                    {field('Address', 'Postal address for the letter')}
                    <DayField
                      label="Date of birth"
                      value={v('Date of birth')}
                      change={(x) => set('Date of birth', x)}
                      tint={tint}
                      maximum={new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}
                    />
                    {field('Total experience (years)', 'e.g. 5.5', true)}
                    {field('Last company', 'Optional')}
                    {field('Existing CTC per year', 'In the offer’s currency', true)}
                    {field('Recruiter name', draft?.createdBy?.name ?? 'Whoever enters the candidate')}
                  </View>
              </Unfold>
              <Text style={ui.label}>
                Use the candidate’s own email for secure offer and joining links. Nothing is sent when you save the
                draft.
              </Text>
            </>
          ) : stage === 1 ? (
            <>
              {picker(
                'Vacancy',
                source.positions.map((p) => ({
                  id: p.id,
                  text: [
                    p.title,
                    p.company.code,
                    p.plant.name,
                    p.department.name,
                    p.approvalReference,
                    p.closedAt ? 'Closed' : p.available > 0 ? p.available + ' open' : 'Full',
                  ].join(' · '),
                })),
              )}
              {position && !draft && position.available <= 0 && (
                <Text style={ui.label}>No open seat now. You can save a draft; the LOI can be sent once a seat is free.</Text>
              )}
              {!position && recordVacancy && (
                <Action
                  label="Record a new vacancy"
                  color={soft}
                  run={() => {
                    add(true)
                    top()
                  }}
                />
              )}
              {position && (
                <Text style={ui.label}>
                  Manager · {position.manager.name}
                  {'\n'}HOD · {position.hod.name}
                </Text>
              )}
              {/* 2026-12-28: here, not with the background, as the HOD comes with the vacancy */}
              {position && (
                <Tap
                  label="Final interviewer is the HOD"
                  selected={v('Final interviewer') === position.hod.name}
                  onPress={() => set('Final interviewer', v('Final interviewer') === position.hod.name ? '' : position.hod.name)}
                >
                  <View style={[ui.inline, { padding: 12, borderRadius: 16, backgroundColor: v('Final interviewer') === position.hod.name ? soft : paper }]}>
                    <Text style={ui.body}>{v('Final interviewer') === position.hod.name ? '✓' : '＋'}</Text>
                    <Text style={[ui.body, { flex: 1 }]}>Final interviewer is the HOD</Text>
                  </View>
                </Tap>
              )}
              {v('Final interviewer') !== position?.hod.name && field('Final interviewer', 'Optional')}
              {picker(
                'Designation',
                source.jobs.map((j) => ({ id: j.id, text: j.name })),
              )}
              {position?.workLocationId ? (
                <Text style={ui.label}>
                  Work location · {source.locations.find((l) => l.id === position.workLocationId)?.name ?? 'set by the vacancy'}
                </Text>
              ) : (
                picker('Work location', source.locations.map((l) => ({ id: l.id, text: l.name })))
              )}
              {postOfVacancy ? (
                <Text style={ui.label}>
                  Position · {posts.find((p) => p.id === postOfVacancy)?.name ?? 'set by the vacancy'}
                </Text>
              ) : (
                <>
                  {picker('Position', posts.map((p) => ({ id: p.id, text: p.name })))}
                  {!v('Position') &&
                    v('Find Position').trim() &&
                    !posts.some((p) => postKey(p.name) === postKey(v('Find Position'))) && (
                      <Action
                        label={`Add new position "${v('Find Position').trim()}"`}
                        color={soft}
                        run={() => newPosition(v('Find Position').trim())}
                      />
                    )}
                </>
              )}
              {option('Reason', ['NEW_POSITION', 'REPLACEMENT'])}
              {replacement && field('Employee code', 'Person being replaced')}
              {option('Joining type', Object.keys(kinds))}
              {option('Employment', kinds[joiningType])}
              {option('Workforce', ['WHITE_COLLAR', 'BLUE_COLLAR'])}
            </>
          ) : stage === 2 ? (
            <>
              {
                <DayField
                  label="Joining date"
                  value={v('Joining date')}
                  change={(x) => set('Joining date', x)}
                  tint={tint}
                />
              }
              {hasEnd && (
                <DayField
                  label={contract ? 'Contract end' : 'Contract end (optional)'}
                  value={v('Contract end')}
                  change={(x) => set('Contract end', x)}
                  tint={tint}
                />
              )}
              {hasEnd && contractShift && (
                <View style={[ui.card, { gap: 8 }]}>
                  <Text accessibilityRole="alert" style={ui.body}>
                    {contractShift.now ? 'With the new joining date the contract runs ' + periodText(contractShift.now) : 'The contract now ends before the joining date'} - it was {periodText(contractShift.was)}.
                  </Text>
                  <Action label={'Keep ' + periodText(contractShift.was) + ': end on ' + contractShift.keeps} color={paper} run={() => set('Contract end', contractShift.keeps)} />
                </View>
              )}
              {
                <DayField
                  label="Valid until"
                  value={v('Valid until')}
                  change={(x) => set('Valid until', x)}
                  tint={tint}
                />
              }
              {position && (
                <Text style={ui.body}>
                  Approved fixed pay · {position.currency} {money(position.annualCtcMin)} –{' '}
                  {money(position.annualCtcMax)}
                </Text>
              )}
              {field('Annual fixed CTC', 'Whole units', true)}
              {annualCtc > 0 && (
                <InrLine amount={annualCtc} currency={position?.currency ?? draft?.ctcCurrency ?? 'INR'} color={ink} />
              )}
              {field('Performance pay', 'Optional · annual', true)}
              {trainee && field('Probation CTC', 'Optional · annual', true)}
              <Tap
                label="Confirmed pay is the same as during probation"
                selected={samePay}
                onPress={() => {
                  // unticked: the pay it had stays, to change from there
                  if (samePay) set('Confirmed CTC', confirmedCtc)
                  set('Same pay', samePay ? '' : 'yes')
                }}
              >
                <View style={[ui.inline, { padding: 12, borderRadius: 16, backgroundColor: samePay ? soft : paper }]}>
                  <Text style={ui.body}>{samePay ? '✓' : '＋'}</Text>
                  <Text style={[ui.body, { flex: 1 }]}>
                    Confirmed pay is the same as during probation{samePay && final > 0 ? ` · ${money(final)}` : ''}
                  </Text>
                </View>
              </Tap>
              {!samePay && field('Confirmed CTC', 'Required · annual', true)}
              <Action
                label={periodsOpen ? 'Hide service periods' : 'Review service periods'}
                run={() => expand(!periodsOpen)}
                color={soft}
              />
              <Unfold open={periodsOpen}>
                  {periods.map((label) => (
                    <View key={label} style={{ gap: 6 }}>
                      <Counter
                        tint={tint}
                        label={label}
                        value={v(label, draft && initial[label] === '' ? '' : months(label))}
                        change={(s) => set(label, s)}
                        max={most(label)}
                        min={label === 'Training months' ? 1 : 0}
                      />
                      {NOTICES.includes(label) && (
                        <Options items={['MONTHS', 'DAYS']} value={unitOf(label)} set={(u) => set(label + ' unit', u)} tint={tint} />
                      )}
                    </View>
                  ))}
              </Unfold>
              {!periodsOpen && (
                <Text style={ui.label}>
                  {periods
                    .map(
                      (label) =>
                        label + ' · ' + v(label, draft && initial[label] === '' ? 'Unset' : months(label)),
                    )
                    .join('  /  ')}
                </Text>
              )}
              {data && (
                <>
                  <Text style={ui.body}>Joining documents</Text>
                  <Text style={ui.label}>
                    Standard pack · {data.requirements.compulsory[joiningType].map(words).join(', ')}
                  </Text>
                  {data.requirements.requestable
                    .filter((d) => !data.requirements.compulsory[joiningType].includes(d.type))
                    .map((d) => (
                      <Tap
                        key={d.type}
                        selected={extras.includes(d.type)}
                        label={d.label}
                        onPress={() =>
                          request((old) =>
                            old.includes(d.type) ? old.filter((t) => t !== d.type) : [...old, d.type],
                          )
                        }
                      >
                        <View style={[ui.button, { backgroundColor: extras.includes(d.type) ? soft : paper }]}>
                          <Text style={ui.body}>
                            {extras.includes(d.type) ? '✓  ' : '＋  '}
                            {d.label}
                          </Text>
                        </View>
                      </Tap>
                    ))}
                </>
              )}
            </>
          ) : (
            <>
              <Text style={ui.title}>{(v('Salutation') ? words(v('Salutation')) + ' ' : '') + name}</Text>
              <Text style={ui.body}>
                {[v('Mobile'), v('Personal email'), v('Address')].filter(Boolean).join('\n')}
              </Text>
              <Text style={ui.body}>
                {job?.name} · {position?.plant.name}
                {'\n'}
                {position?.approvalReference} · {replacement ? 'Replacing ' + v('Employee code') : 'New position'}
              </Text>
              <Text style={ui.label}>
                {[joiningType, employmentType, workforceCategory].map(words).join(' · ')}
              </Text>
              <Text style={ui.body}>
                Joining {v('Joining date')}
                {hasEnd && v('Contract end') ? ' through ' + v('Contract end') : ''}
                {v('Valid until') ? ' · Valid until ' + v('Valid until') : ''}
              </Text>
              {(!access || breakup.data) &&
                salaries.filter((s) => !(samePay && s.stage === 'CONFIRMED')).map((s) => (
                  <Salary
                    key={s.stage}
                    access={access}
                    tint={tint}
                    name={words(s.stage)}
                    annual={s.annualCtc}
                    currency={position?.currency ?? 'INR'}
                    parts={breakup.data?.parts ?? examples}
                    mode={s.mode}
                    values={s.values}
                    on={iso(v('Joining date'))}
                    change={(next) => {
                      editPay({ ...manual, [s.stage]: next })
                      fail('')
                    }}
                    restore={() => {
                      const next = { ...manual }
                      delete next[s.stage]
                      editPay(next)
                      fail('')
                    }}
                    useTotal={(n) => {
                      set(s.stage === 'FIXED' ? 'Annual fixed CTC' : words(s.stage) + ' CTC', String(n))
                      go(2)
                    }}
                  />
                ))}
              {samePay && <Text style={ui.body}>After confirmation · the same pay as during probation</Text>}
              <Text style={ui.body}>Joining form</Text>
              <Tap
                label="Email the joining form link on acceptance"
                selected={v('Joining link') === 'yes'}
                onPress={() => set('Joining link', v('Joining link') === 'yes' ? '' : 'yes')}
              >
                <View style={[ui.inline, { padding: 12, borderRadius: 16, backgroundColor: v('Joining link') === 'yes' ? soft : paper }]}>
                  <Text style={ui.body}>{v('Joining link') === 'yes' ? '✓' : '＋'}</Text>
                  <Text style={[ui.body, { flex: 1 }]}>Email the link when the candidate accepts</Text>
                </View>
              </Tap>
              {!!extras.length && (
                <Text style={ui.label}>Additional documents · {extras.map(words).join(', ')}</Text>
              )}
              {!!v('Performance pay') && <Text style={ui.body}>Performance pay · {v('Performance pay')}</Text>}
              {periods.map((label) => (
                <Text key={label} style={ui.label}>
                  {label.replace(' months', '')} ·{' '}
                  {draft && initial[label] === '' && values[label] === undefined
                    ? 'Unset'
                    : v(label, months(label)) +
                      (NOTICES.includes(label) && unitOf(label) === 'DAYS'
                        ? v(label, months(label)) === '1' ? ' day' : ' days'
                        : v(label, months(label)) === '1' ? ' month' : ' months')}
                </Text>
              ))}
              <Text style={ui.label}>
                {draft
                  ? 'Changing terms may require a fresh approval. Check each pay stage before saving.'
                  : 'Saving creates a draft. Letters require approval.' + (v('Joining link') === 'yes' ? '' : ' HR sends the joining form link after acceptance.')}
              </Text>
              {access &&
                !breakup.data &&
                (breakup.error ? (
                  <Problem message={breakup.error} retry={() => bump(rev + 1)} />
                ) : (
                  <Bar width={180} />
                ))}
            </>
          )}
          {access && !draft && !busy && <IntakeDraftAction draft={saved} read={readIntake} restore={restoreIntake} dirty={dirty} />}
          {!!error && (
            <Text accessibilityRole="alert" style={[ui.body, { color: '#9D3628' }]}>
              {error}
            </Text>
          )}
          {!(stage === 3 && access && !breakup.data) && (
            <Action
              color={accent}
              label={busy ? 'Saving…' : stage === 3 ? (draft ? 'Save changes' : 'Create candidate') : 'Continue'}
              run={next}
            />
          )}
          {stage > 0 && !busy && !saved.busy && <Action color={paper} label="Previous step" run={() => go(stage - 1)} />}
        </View>
        </PageSwap>
        </TaskLayout>
        {discard && (
          <Confirm
            title={draft ? 'Discard changes?' : 'Discard this candidate?'}
            detail="These details haven’t been saved."
            no={() => ask(false)}
            yes={close}
          />
        )}
      </View>
    </Rise>
  )
}
