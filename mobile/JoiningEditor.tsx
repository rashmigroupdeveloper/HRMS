import { useEffect, useRef, useState } from 'react'
import { View, Text } from 'react-native'
import { Check, ChevronRight, PenLine } from 'lucide-react-native'
import { type Desk, Banner, Progress, Field, Placeholder, current, medical, useEditor } from './HrControls'
import { type Access, Action, Problem, verify, editable } from './RoleAccess'
import { Options } from './Candidate'
import { PlaceField, placeFields } from './Places'
import { useRead, dateText, words } from './Live'
import { Rise, Tap } from './Motion'
import { ui } from './Workspace'
import { tints, ink, paper } from './theme'

type Save = Parameters<Access['client']['candidates']['joiningForm']['save']>[0]
export type SampleForm = Omit<Save, 'candidateId' | 'loadedAt'>
type Key = Exclude<keyof SampleForm, 'noFamilyMembers'>
type Fields<K extends Key> = NonNullable<Save[K]> extends (infer R)[] ? keyof R : keyof NonNullable<Save[K]>
type Section<K extends Key> = {
  title: string
  check?: string
  max?: number
  fields: Fields<K>[]
  required?: Fields<K>[]
}
const sections: { [K in Key]: Section<K> } = {
  personal: {
    title: 'Personal details',
    check: 'personal',
    fields: [
      'firstName',
      'middleName',
      'lastName',
      'mobile',
      'alternateMobile',
      'gender',
      'dateOfBirth',
      'placeOfBirth',
      'fatherName',
      'motherName',
      'maritalStatus',
      'spouseName',
      'marriageDate',
      'countryOfOrigin',
      'nationality',
      'religion',
      'category',
      'bloodGroup',
      'heightCm',
      'weightKg',
      'identificationMark',
      'hobbies',
      'isPhysicallyDisabled',
      'disabilityType',
      'disabilityPercent',
    ],
  },
  addresses: {
    title: 'Addresses',
    check: 'addresses',
    max: 8,
    required: ['type', 'houseNo', 'cityOrVillage'],
    fields: [
      'type',
      'countryCode',
      'postalCode',
      'state',
      'district',
      'cityOrVillage',
      'postOffice',
      'houseNo',
      'locality',
      'policeStation',
      'subDivision',
    ],
  },
  emergencyContacts: {
    title: 'Emergency contacts',
    check: 'emergency',
    max: 5,
    required: ['name', 'relationship', 'mobile'],
    fields: ['name', 'relationship', 'mobile', 'alternateMobile', 'address'],
  },
  identityDocuments: {
    title: 'Identity documents',
    check: 'identity',
    max: 6,
    required: ['type', 'number'],
    fields: ['type', 'number', 'nameOnDocument', 'issuingCountry', 'validFrom', 'validUntil'],
  },
  bankAccount: {
    title: 'Bank account',
    check: 'bank',
    required: ['bankName', 'accountHolderName', 'accountNumber', 'accountType'],
    fields: ['bankName', 'branch', 'accountHolderName', 'accountNumber', 'accountType', 'ifsc'],
  },
  qualifications: {
    title: 'Education',
    check: 'education',
    max: 15,
    required: ['qualification', 'institute', 'yearOfPassing'],
    fields: ['qualification', 'institute', 'yearOfPassing', 'specialization', 'score'],
  },
  certifications: {
    title: 'Certifications',
    max: 15,
    required: ['name', 'issuedBy'],
    fields: ['name', 'issuedBy', 'certifiedOn', 'specialization', 'score'],
  },
  previousJobs: {
    title: 'Previous employment',
    max: 15,
    required: ['employerName', 'designation', 'fromDate', 'toDate'],
    fields: ['employerName', 'designation', 'fromDate', 'toDate', 'reasonForLeaving'],
  },
  familyMembers: {
    title: 'Family',
    check: 'family',
    max: 15,
    required: ['name', 'relationship'],
    fields: [
      'name',
      'relationship',
      'gender',
      'dateOfBirth',
      'aadhaar',
      'preExistingDisease',
      'livesWithEmployee',
      'residenceTown',
      'residenceState',
    ],
  },
  nominees: {
    title: 'Nominees',
    check: 'nominees',
    max: 10,
    required: ['name', 'scheme', 'relationship'],
    fields: [
      'scheme',
      'name',
      'relationship',
      'dateOfBirth',
      'address',
      'sharePercent',
      'guardianName',
      'guardianAddress',
    ],
  },
  gratuity: {
    title: 'Gratuity declarations',
    check: 'gratuity',
    fields: ['gratuityParentsNotDependent', 'gratuityHusbandsParentsNotDependent', 'gratuityHusbandExcludedOn'],
  },
  statutory: {
    title: 'PF & ESIC',
    check: 'statutory',
    fields: [
      'pfApplicable',
      'uan',
      'epfRelative',
      'aadhaarMobile',
      'isInternationalWorker',
      'wasEpfMember',
      'wasEpsMember',
      'previousPfNumber',
      'previousExitDate',
      'schemeCertificateNumber',
      'ppoNumber',
      'firstEpfEnrolledOn',
      'firstEpfWages',
      'isEpfMemberBeforeSep2014',
      'epfWithdrawn',
      'epsWithdrawn',
      'epsWithdrawnAfterSep2014',
      'esicApplicable',
      'esicIpNumber',
      'esicBranchOffice',
      'esicDispensary',
      'previousEsicIpNumber',
      'previousEmployerCode',
      'previousEmployerName',
      'previousEmployerAddress',
      'previousEmployerContact',
    ],
  },
  medical: {
    title: 'Medical information',
    check: 'medicalInfo',
    fields: [
      'conditions',
      'otherConditions',
      'takesMedication',
      'medications',
      'hasPhysicalLimitations',
      'physicalLimitations',
      'hadSurgery',
      'surgeries',
      'hasAllergies',
      'allergies',
      'familyHeartDisease',
      'familyDiabetes',
      'familyHighBloodPressure',
      'familyCancer',
      'familyStroke',
      'familyMentalHealth',
      'familyGeneticDisorders',
      'familyOther',
      'hasHereditaryCondition',
      'hereditaryCondition',
      'needsHealthLeave',
      'healthLeave',
      'smokes',
      'drinksAlcohol',
      'exercisesRegularly',
      'exerciseFrequency',
      'needsEmergencyCare',
      'emergencyCare',
      'sports',
      'otherSports',
      'sportsFrequency',
    ],
  },
}
const choices: Record<string, string> = {
  gender: 'MALE FEMALE TRANSGENDER',
  maritalStatus: 'SINGLE MARRIED WIDOWED DIVORCED SEPARATED',
  category: 'GENERAL EWS OBC SC ST',
  bloodGroup: 'A_POSITIVE A_NEGATIVE B_POSITIVE B_NEGATIVE AB_POSITIVE AB_NEGATIVE O_POSITIVE O_NEGATIVE',
  accountType: 'SAVINGS CURRENT',
  epfRelative: 'FATHER SPOUSE',
  conditions: 'ASTHMA DIABETES HEART_DISEASE HIGH_BLOOD_PRESSURE EPILEPSY MENTAL_HEALTH',
  sports: 'TENNIS PADDLE_BALL BADMINTON FOOTBALL BASKETBALL OTHER',
}
const dates =
  'dateOfBirth marriageDate validFrom validUntil previousExitDate firstEpfEnrolledOn gratuityHusbandExcludedOn certifiedOn fromDate toDate'.split(
    ' ',
  )
const amounts = 'heightCm weightKg disabilityPercent firstEpfWages yearOfPassing sharePercent'.split(' ')
const sensitive =
  'number accountNumber aadhaar uan previousPfNumber esicIpNumber previousEsicIpNumber ppoNumber'.split(' ')
const boolean =
  'isPhysicallyDisabled livesWithEmployee gratuityParentsNotDependent gratuityHusbandsParentsNotDependent pfApplicable isInternationalWorker wasEpfMember wasEpsMember isEpfMemberBeforeSep2014 epfWithdrawn epsWithdrawn epsWithdrawnAfterSep2014 esicApplicable takesMedication hasPhysicalLimitations hadSurgery hasAllergies hasHereditaryCondition needsHealthLeave smokes drinksAlcohol exercisesRegularly needsEmergencyCare'.split(
    ' ',
  )
const depends: Record<string, string> = {
  medications: 'takesMedication',
  physicalLimitations: 'hasPhysicalLimitations',
  surgeries: 'hadSurgery',
  allergies: 'hasAllergies',
  hereditaryCondition: 'hasHereditaryCondition',
  healthLeave: 'needsHealthLeave',
  exerciseFrequency: 'exercisesRegularly',
  emergencyCare: 'needsEmergencyCare',
  disabilityType: 'isPhysicallyDisabled',
  disabilityPercent: 'isPhysicallyDisabled',
}
const labels: Record<string, string> = {
  houseNo: 'House or building',
  ifsc: 'IFSC',
  uan: 'UAN',
  countryOfOrigin: 'Country of origin · ISO code',
  nationality: 'Nationality · ISO code',
  issuingCountry: 'Issuing country · ISO code',
  countryCode: 'Country · ISO code',
  hadSurgery: 'Surgery or major treatment in the past 5 years?',
  smokes: 'Smoke or use tobacco?',
  needsHealthLeave: 'Condition requiring unplanned leave?',
  hasPhysicalLimitations: 'Physical limitations affecting work?',
  needsEmergencyCare: 'Specific emergency care required?',
  gratuityParentsNotDependent: 'Parents are not dependent',
  gratuityHusbandsParentsNotDependent: 'Husband’s parents are not dependent',
  gratuityHusbandExcludedOn: 'Husband exclusion notice date',
  isEpfMemberBeforeSep2014: 'EPF member before September 2014?',
  isPhysicallyDisabled: 'Physical disability?',
  sharePercent: 'Share (%)',
  heightCm: 'Height (cm)',
  weightKg: 'Weight (kg)',
}
const label = (key: string) =>
  labels[key] ??
  words(key.replace(/([A-Z])/g, ' $1')).replace(/\b(epf|eps|pf|esic|ppo|ip)\b/gi, (x) => x.toUpperCase())
type Row = Record<string, unknown>
function visible(k: string, r: Row) {
  if (depends[k]) return r[depends[k]] === true
  if (k === 'spouseName') return ['MARRIED', 'SEPARATED', 'WIDOWED'].includes(String(r.maritalStatus))
  if (k === 'marriageDate') return ['MARRIED', 'SEPARATED'].includes(String(r.maritalStatus))
  if (k === 'validFrom' || k === 'validUntil')
    return r.type === 'PASSPORT' || r.type === 'DRIVING_LICENCE' || !!r[k]
  if (k === 'residenceTown' || k === 'residenceState') return !r.livesWithEmployee
  return true
}
function prepare(row: Row, required: string[], health: boolean) {
  const clean: Row = { ...row }
  for (const [k, raw] of Object.entries(row)) {
    if (!visible(k, row) || raw == null || String(raw).trim() === '') {
      delete clean[k]
      continue
    }
    if (typeof raw !== 'string') continue
    const s = raw.trim()
    if (dates.includes(k)) {
      const d = new Date(s + 'T00:00:00Z')
      if (isNaN(+d) || d.toISOString().slice(0, 10) !== s)
        throw Error(label(k) + ' needs a valid YYYY-MM-DD date.')
      clean[k] = d
    } else if (amounts.includes(k)) {
      if (!Number.isFinite(Number(s))) throw Error('Check ' + label(k))
      clean[k] = Number(s)
    } else
      clean[k] = ['countryOfOrigin', 'countryCode', 'nationality', 'issuingCountry', 'ifsc'].includes(k)
        ? s.toUpperCase()
        : s
  }
  for (const k of required) if (clean[k] == null) throw Error('Complete ' + label(k) + '.')
  if (health) {
    for (const k of sections.medical.fields)
      if (visible(k, row) && (boolean.includes(k) || depends[k]) && clean[k] == null)
        throw Error('Complete ' + label(k) + '.')
    clean.consent = true
  }
  return clean
}
type Props = Desk & {
  target?: string
  candidateId: number
  name: string
  sample: SampleForm
  update: (v: SampleForm) => void
}
export function JoiningEditor(props: Props) {
  const { candidateId, access, name, tint, sample, update, top } = props,
    [accent, soft] = tints[tint]
  const [rev, bump] = useState(0),
    [key, choose] = useState<Key>(),
    [notice, say] = useState(''),
    [pending, filter] = useState(false)
  const [rows, set] = useState<Row[]>([]),
    [active, focus] = useState(0),
    [dirty, mark] = useState(false),
    [none, declare] = useState(false),
    [consent, agree] = useState(false)
  const { data, error } = useRead(access ? candidateId + ':' + rev : null, async () => {
    const me = await verify(access!),
      api = access!.client.candidates,
      c = await api.get({ id: candidateId })
    if (c.status !== 'ACCEPTED')
      throw Error('Joining form edits are available only before joining on an accepted offer.')
    const [loaded, check] = await Promise.all([
      api.joiningForm.get({ candidateId }),
      api.joining.checklist({ candidateId }),
    ])
    return {
      c,
      loaded,
      check,
      edit: editable(me, c),
      see: medical(me, c, 'READ'),
      health: medical(me, c, 'WRITE'),
    }
  })
  const form = access ? (data?.loaded.form ?? {}) : sample,
    regular = !access || data?.c.joiningType === 'REGULAR'
  const write = !access || (data?.edit && (key !== 'medical' || data.health))
  function reset() {
    choose(undefined)
    mark(false)
    set([])
    agree(false)
    editor.fail('')
    top()
  }
  const editor = useEditor(props, dirty, key ? reset : undefined, async () => {
    await current(access!, data!.c, key === 'medical')
    return true
  })
  const arrived = useRef(false)
  useEffect(() => {
    if (!data || arrived.current || !props.target) return
    arrived.current = true
    const destination = keys.find((k) => sections[k].check === props.target)
    if (destination) open(destination)
    else say('This section is outside your access.')
  }, [data, props.target])
  if (error) return <Problem message={error} retry={() => bump(rev + 1)} />
  if (access && !data) return <Placeholder />
  function open(k: Key) {
    const source = form[k],
      c = data?.c
    const initial =
      k === 'personal'
        ? {
            ...(!form.personal?.firstName
              ? c
                ? { firstName: c.firstName, lastName: c.lastName, middleName: c.middleName }
                : { firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' ') }
              : {}),
            mobile: c?.mobile,
            ...form.personal,
          }
        : source
    set(Array.isArray(initial) ? initial : sections[k].max ? [] : [{ ...initial }])
    declare(!!form.noFamilyMembers)
    focus(0)
    choose(k)
    say('')
    top()
  }
  const keys = (Object.keys(sections) as Key[]).filter((k) =>
    k === 'medical'
      ? !access || (data?.see && data.c.joiningType !== 'OVERSEAS')
      : regular || !['statutory', 'gratuity'].includes(k),
  )
  const check = (k: Key) => data?.check.items.find((i) => i.key === sections[k].check)
  const filled = (k: Key) =>
    (!access && k === 'personal'
      ? !!form.personal?.gender && !!form.personal.dateOfBirth
      : !access && k === 'addresses'
        ? ['PERMANENT', 'PRESENT'].every((type) => form.addresses?.some((a) => a.type === type))
        : check(k)?.ok) ??
    ((k === 'familyMembers' && form.noFamilyMembers) || !!(Array.isArray(form[k]) ? form[k].length : form[k]))
  const required = access ? keys.filter((k) => check(k)?.required) : keys.filter((k) => sections[k].check)
  if (!key)
    return (
      <Rise>
        <View style={{ gap: 12 }}>
          <Banner
            kind="form"
            label={name}
            title="Joining form"
            caption={
              required.filter(filled).length +
              ' / ' +
              required.length +
              (access ? ' required sections' : ' sample sections')
            }
            tint={tint}
          />
          <View style={ui.card}>
            {!!required.length && (
              <Progress value={required.filter(filled).length / required.length} tint={tint} />
            )}
            <Text style={ui.body}>
              {data?.c.joiningFormSubmittedAt
                ? 'Signed by ' + data.c.joiningFormSignedName + ' · ' + dateText(data.c.joiningFormSubmittedAt)
                : data?.c.joiningFormReturnedAt
                  ? 'Returned · ' + data.c.joiningFormReturnReason
                  : 'Awaiting candidate signature'}
            </Text>
            <Text style={ui.label}>{data?.edit && data.c.joiningFormSubmittedAt
              ? 'HR can correct details. Joining uses the corrected form and keeps the candidate submission.'
              : 'Only the candidate can sign online. Save each section separately.'}</Text>
            {!!notice && (
              <Text accessibilityLiveRegion="polite" style={ui.body}>
                {notice}
              </Text>
            )}
            <Options
              items={['ALL', 'STILL NEEDED']}
              tint={tint}
              value={pending ? 'STILL NEEDED' : 'ALL'}
              set={(s) => filter(s !== 'ALL')}
            />
          </View>
          <Rise key={String(pending)}>
            <View style={[ui.card, { gap: 3 }]}>
              {pending && required.every(filled) && (
                <Text style={ui.body}>All visible required sections are complete.</Text>
              )}
              {keys.map((k, i) => {
                if (pending && (!required.includes(k) || filled(k))) return null
                const change = data?.loaded.changes[k],
                  detail = check(k)?.detail
                return (
                  <Tap key={k} label={sections[k].title} onPress={() => open(k)}>
                    <View style={[ui.row, !!i && ui.rule, { gap: 10, paddingVertical: 8 }]}>
                      <View style={[ui.round, { backgroundColor: filled(k) ? accent : paper }]}>
                        {filled(k) ? (
                          <Check color={ink} size={18} />
                        ) : (
                          <Text style={ui.body}>{String(i + 1).padStart(2, '0')}</Text>
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={ui.body}>{sections[k].title}</Text>
                        <Text style={ui.label}>
                          {(!filled(k) && detail) ||
                            (change
                              ? (change.by?.name ?? 'Updated') + ' · ' + dateText(change.at)
                              : filled(k)
                                ? 'Recorded'
                                : required.includes(k)
                                  ? 'Required'
                                  : 'Optional')}
                        </Text>
                      </View>
                      <ChevronRight size={16} color={ink} />
                    </View>
                  </Tap>
                )
              })}
            </View>
          </Rise>
          <Action label="Back to candidate" run={editor.exit} />
        </View>
      </Rise>
    )
  const section = sections[key],
    many = !!section.max,
    row = rows[active],
    needed: string[] = section.required ?? []
  const allocation = rows.filter((r) => r.scheme === 'GRATUITY')
  const total = allocation.reduce((s, r) => s + Number(r.sharePercent || 0), 0)
  function change(next: Row[], index = active) {
    mark(true)
    set(next)
    focus(index)
    editor.fail('')
  }
  const patch = (k: string, value: unknown) =>
    change(rows.map((r, i) => (i === active ? { ...r, [k]: value } : r)))
  function save() {
    if (key === 'familyMembers' && none && form.personal?.maritalStatus === 'MARRIED')
      return editor.fail('Add the spouse listed in Personal details.')
    if (key === 'medical' && !consent) return editor.fail('Confirm the candidate’s consent first.')
    if (
      key === 'nominees' &&
      allocation.length &&
      (total !== 100 || allocation.some((r) => !Number(r.sharePercent)))
    )
      return editor.fail('Gratuity shares must add up to 100%.')
    if (key === 'addresses' || key === 'identityDocuments' || key === 'nominees') {
      const counts = new Map<string, number>()
      for (const r of rows) {
        const kind = String(r.type || r.scheme || '')
        if (!kind || kind === 'GRATUITY') continue
        const count = (counts.get(kind) ?? 0) + 1
        if (count > (kind === 'OTHER' ? 3 : 1)) return editor.fail('Too many entries for ' + words(kind) + '.')
        counts.set(kind, count)
      }
    }
    const clean: Row[] = []
    for (const [i, r] of rows.entries()) {
      try {
        clean.push(prepare(r, needed, key === 'medical'))
      } catch (e) {
        focus(i)
        return editor.fail(
          (many ? 'Entry ' + (i + 1) + ' · ' : '') + (e instanceof Error ? e.message : 'Check answers.'),
        )
      }
    }
    const payload: SampleForm = {
      [key!]: many ? clean : clean[0],
      ...(key === 'familyMembers' ? { noFamilyMembers: none } : {}),
    }
    editor.confirm(
      'Save ' + section.title.toLowerCase() + '?',
      name +
        ' · This replaces this section' +
        (many ? ' with ' + rows.length + ' entries' : '') +
        '. Other sections stay unchanged.',
      async () => {
        if (access) {
          await current(access, data!.c, key === 'medical')
          await access.client.candidates.joiningForm.save({
            candidateId,
            loadedAt: data!.loaded.loadedAt,
            ...payload,
          })
        } else update({ ...sample, ...payload })
        reset()
        say(section.title + ' saved.')
        bump(rev + 1)
      },
    )
  }
  function input(k: string) {
    if (!visible(k, row)) return null
    const value = row[k],
      title = label(k) + (needed.includes(k) ? ' *' : '')
    const options =
      k === 'type'
        ? key === 'addresses'
          ? 'PERMANENT PRESENT CONTACT EMERGENCY SPOUSE OTHER'
          : 'AADHAAR PAN FOREIGN_TAX_ID PRAN PASSPORT DRIVING_LICENCE'
        : k === 'relationship' && key === 'familyMembers'
          ? 'SPOUSE SON DAUGHTER FATHER MOTHER BROTHER SISTER FATHER_IN_LAW MOTHER_IN_LAW OTHER'
          : k === 'scheme'
            ? regular
              ? 'GENERAL GRATUITY ESIC'
              : 'GENERAL'
            : boolean.includes(k)
              ? 'YES NO'
              : choices[k]
    if (key === 'addresses' && write && placeFields.includes(k)) {
      const at = active
      return (
        <PlaceField
          key={k}
          name={k}
          title={title}
          row={row}
          tint={tint}
          patch={(values) => change(rows.map((r, i) => (i === at ? { ...r, ...values } : r)))}
          fill={(from) => set((now) => now.map((r, i) => (i === at ? { ...r, ...from(r) } : r)))}
        />
      )
    }
    const multi = k === 'conditions' || k === 'sports'
    const selected = typeof value === 'boolean' ? (value ? 'YES' : 'NO') : String(value ?? '')
    if (!write && options)
      return (
        <View key={k}>
          <Text style={ui.label}>{title}</Text>
          <Text style={ui.body}>
            {Array.isArray(value) ? value.map(words).join(', ') : words(selected) || '—'}
          </Text>
        </View>
      )
    if (options)
      return (
        <View key={k} style={{ gap: 6 }}>
          <Text style={ui.label}>{title}</Text>
          {multi ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {options.split(' ').map((o) => {
                const list = Array.isArray(value) ? value : [],
                  on = list.includes(o)
                return (
                  <Tap
                    key={o}
                    label={words(o)}
                    selected={on}
                    onPress={() => patch(k, on ? list.filter((x) => x !== o) : [...list, o])}
                  >
                    <View style={{ padding: 12, borderRadius: 22, backgroundColor: on ? accent : paper }}>
                      <Text style={ui.body}>{words(o)}</Text>
                    </View>
                  </Tap>
                )
              })}
            </View>
          ) : (
            <Options
              items={options.split(' ')}
              tint={tint}
              value={selected}
              set={(v) => patch(k, v === selected ? undefined : boolean.includes(k) ? v === 'YES' : v)}
            />
          )}
        </View>
      )
    return (
      <Field
        readOnly={!write}
        key={k}
        label={title}
        value={value instanceof Date ? value.toISOString().slice(0, 10) : selected}
        change={(v) => patch(k, v)}
        number={amounts.includes(k)}
        secret={sensitive.includes(k)}
        hint={dates.includes(k) ? 'YYYY-MM-DD' : undefined}
      />
    )
  }
  const permanent = rows.find((r) => r.type === 'PERMANENT')
  return (
    <Rise key={key}>
      <View pointerEvents={editor.busy ? 'none' : 'auto'} style={{ gap: 12 }}>
        <Banner
          tint={tint}
          kind="form"
          title={section.title}
          label={name}
          caption={write ? (dirty ? 'Unsaved changes' : 'Review & edit') : 'View only'}
        />
        {key === 'personal' && (
          <Text style={ui.body}>
            Name and mobile corrections apply to the employee record. The issued offer stays unchanged.
          </Text>
        )}
        {key === 'nominees' && !!allocation.length && (
          <View style={[ui.card, { backgroundColor: soft }]}>
            <Text style={ui.body}>Gratuity · {total}% of 100% allocated</Text>
            <View
              style={{
                height: 6,
                width: (Math.min(100, Math.max(0, total || 0)) + '%') as `${number}%`,
                backgroundColor: ink,
                borderRadius: 6,
              }}
            />
          </View>
        )}
        {many && (
          <View style={ui.card}>
            {rows.map((r, i) => (
              <Tap key={i} selected={active === i} label={'Entry ' + (i + 1)} onPress={() => focus(i)}>
                <View
                  style={[ui.row, { padding: 12, backgroundColor: i === active ? soft : paper, borderRadius: 16 }]}
                >
                  <Text style={[ui.body, { flex: 1 }]}>
                    {i + 1} ·{' '}
                    {String(
                      r.name ||
                        r.qualification ||
                        r.employerName ||
                        words(String(r.type || r.scheme || 'New entry')),
                    )}
                  </Text>
                  <PenLine size={16} color={ink} />
                </View>
              </Tap>
            ))}
            {!rows.length && (
              <Text style={ui.body}>
                {key === 'familyMembers' && none ? 'No family members declared' : 'No entries'}
              </Text>
            )}
            {write && (
              <>
                {key === 'familyMembers' && !rows.length && (
                  <Action
                    label={none ? 'Undo declaration' : 'Declare no family members'}
                    color={soft}
                    run={() => {
                      declare(!none)
                      mark(true)
                    }}
                  />
                )}
                {rows.length < section.max! && (
                  <Action
                    label="Add entry"
                    color={accent}
                    run={() => {
                      declare(false)
                      change([...rows, {}], rows.length)
                    }}
                  />
                )}
                {key === 'addresses' && permanent && !rows.some((r) => r.type === 'PRESENT') && (
                  <Action
                    label="Copy permanent to present"
                    run={() => change([...rows, { ...permanent, type: 'PRESENT' }], rows.length)}
                  />
                )}
              </>
            )}
          </View>
        )}
        {key === 'nominees' && (
          <Text style={ui.label}>Give each gratuity nominee a share. Include guardian details for minors.</Text>
        )}
        {row && (
          <Rise key={active}>
            <View style={ui.card}>
              {many && <Text style={ui.title}>Entry {active + 1}</Text>}
              {!!needed.length && <Text style={ui.label}>* Required for this entry</Text>}
              <View style={{ gap: 15 }}>{section.fields.map(input)}</View>
              {write && many && (
                <Action
                  label="Remove entry"
                  color={paper}
                  run={() =>
                    editor.confirm('Remove this entry?', 'Save the section to apply this change.', async () =>
                      change(
                        rows.filter((_, i) => i !== active),
                        Math.max(0, active - 1),
                      ),
                    )
                  }
                />
              )}
            </View>
          </Rise>
        )}
        {key === 'medical' && write && (
          <View style={ui.card}>
            <Text style={ui.body}>
              I agree that the company keeps this medical information for my employment. Only HR with medical
              access can see it.
            </Text>
            <Action
              label={consent ? 'Consent confirmed · Undo' : 'Confirm candidate gave consent'}
              color={consent ? accent : paper}
              run={() => {
                agree(!consent)
                mark(true)
              }}
            />
          </View>
        )}
        {editor.alerts}
        {write && <Action label="Save section" color={accent} run={save} />}
        <Action label="Back to sections" color={paper} run={editor.exit} />
      </View>
    </Rise>
  )
}
