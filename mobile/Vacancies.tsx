import { IntakeDraftAction, useIntakeDraft } from './IntakeDraft'
import { Journey, DayField, Counter } from './Journey'
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Check, ChevronRight, Clock3, UserRound } from 'lucide-react-native'
import { type Desk, TaskLayout, Banner, Field, Picker, type PickItem, Placeholder, covers, useEditor } from './HrControls'
import { type Access, Action, Problem, verify } from './RoleAccess'
import { Options } from './Candidate'
import { dateText, useRead } from './Live'
import { Done, PageSwap, Pop, Rise, Roll, Tap, Turn, Unfold } from './Motion'
import { chosen, ui } from './Workspace'
import { Leaves, type Spread } from './layout'
import { ink, muted, paper, tints, type Tint } from './theme'
type Api = Access['client']['candidates']['approvedPositions']
type Input = Parameters<Api['create']>[0]
type Vacancy = Input & {
  id: number
  updatedAt: Date
  closedAt: Date | null
  editable: boolean
  available: number
  filled: number
  reserved: number
  openings: number
  currency: string
  company: { code: string }
  plant: { name: string }
  department: { name: string }
  manager: PickItem
  hod: PickItem
  createdAt?: Date
  createdBy?: { employeeCode: string | null; name: string } | null
}
const demo = {
  company: { code: 'Demo' },
  plant: { name: 'Kharagpur' },
  department: { name: 'Design' },
  manager: { id: 1, name: 'Ira Shah' },
  hod: { id: 2, name: 'Aaron Sen' },
}
export const initialVacancies: Vacancy[] = [
  {
    ...demo,
    id: 1,
    title: 'Design engineer',
    approvalReference: 'DEMO-12',
    approvedOn: new Date('2026-11-01'),
    updatedAt: new Date(),
    closedAt: null,
    companyId: 1,
    plantId: 1,
    departmentId: 1,
    managerId: 1,
    hodId: 2,
    annualCtcMin: 300000,
    annualCtcMax: 1800000,
    currency: 'INR',
    available: 2,
    openings: 3,
    filled: 0,
    reserved: 1,
    editable: false,
    createdAt: new Date('2026-11-02'),
    createdBy: { employeeCode: 'DEMO01', name: 'Ira Shah' },
  },
]
type Props = Desk & { sample: Vacancy[]; update: (rows: Vacancy[]) => void; start: (id: number) => void; spread: Spread; wide: boolean }
const band = (v: Input) =>
  v.currency + ' ' + v.annualCtcMin.toLocaleString('en-IN') + ' – ' + v.annualCtcMax.toLocaleString('en-IN')
export function Vacancies(props: Props) {
  const { access, tint, sample, top, spread, wide } = props,
    [accent, soft] = tints[tint]
  const [recent, last] = useState<{ id: number; text: string }>()
  const [rev, bump] = useState(0),
    [expanded, expand] = useState<number>(),
    [filter, select] = useState('OPEN'),
    [query, search] = useState(''),
    [editing, edit] = useState<Vacancy | null>(),
    [limit, more] = useState(16)
  const { data, error } = useRead(access ? 'vacancies' + rev : null, async () => ({
    me: await verify(access!),
    rows: await access!.client.candidates.approvedPositions.list({ includeClosed: true }),
  }))
  const rows: Vacancy[] = access ? (data?.rows ?? []) : sample
  const list = rows.filter(
    (r) =>
      (filter === 'ALL' ||
        (filter === 'CLOSED'
          ? !!r.closedAt
          : !r.closedAt && (filter === 'OPEN' ? r.available > 0 : !r.available))) &&
      [r.title, r.approvalReference, r.company.code, r.department.name, r.plant.name, r.manager.name]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  if (recent) list.sort((a, b) => Number(b.id === recent.id) - Number(a.id === recent.id))
  const done = (id?: number, text = 'Vacancy saved') => {
    edit(undefined)
    top()
    if (id) {
      last({ id, text: (access ? '' : 'Sample · ') + text })
      bump(rev + 1)
      select('ALL')
      search('')
      expand(id)
      more(16)
    }
  }
  // One tree for a closed and an open screen: folding must not rebuild the page and lose what was typed.
  const whole = (page: React.ReactNode) => <Leaves spread={spread}>{page}</Leaves>
  // Beside the list one vacancy is always open: the first until another is chosen. Folding keeps it open.
  const shown = list.find((v) => v.id === expanded) ?? list[0]
  const first = wide ? shown?.id : undefined
  useEffect(() => {
    if (first !== undefined) expand(first)
  }, [first])
  if (editing !== undefined) return whole(<VacancyEditor {...props} row={editing} done={done} />)
  if (error) return whole(<Problem message={error} retry={() => bump(rev + 1)} />)
  if (access && !data) return whole(<Placeholder />)
  const active = rows.filter((x) => !x.closedAt).length
  const seats = rows.reduce((n, r) => n + (r.closedAt ? 0 : r.available), 0)
  const context = (
    <>
        <Banner
          kind="vacancy"
          label="Approved headcount"
          title={seats + ' open seat' + (seats === 1 ? '' : 's')}
          caption={active + (active === 1 ? ' active vacancy' : ' active vacancies')}
          tint={tint}
        />
        {(!access || data?.me.access.ONBOARDING === 'WRITE') && (
          <Action
            label="Record vacancy"
            color={accent}
            run={() => {
              top()
              edit(null)
            }}
          />
        )}
        <View style={[ui.card, { padding: 12, gap: 6 }]}>
          <Field label="Find a vacancy" value={query} change={search} hint="Title, ref, site or manager" />
          <Options items={['OPEN', 'FULL', 'CLOSED', 'ALL']} value={filter} set={select} tint={tint} />
        </View>
    </>
  )
  const count = (
    <Text accessibilityLiveRegion="polite" style={ui.body}>
      {list.length} {list.length === 1 ? 'vacancy' : 'vacancies'} · {filter === 'FULL' ? 'No available seats' : filter === 'OPEN' ? 'Accepting candidates' : filter === 'ALL' ? 'All statuses' : 'Closed'}
    </Text>
  )
  const saved = !!recent && <Done key={recent.id + recent.text} text={recent.text} tint={tint} />
  const further = list.length > limit && <Action label="More vacancies" run={() => more(limit + 16)} />
  const card = (v: Vacancy) => (
    <VacancyCard
      {...props}
      v={v}
      write={!access || (!!data && covers(data.me, 'ONBOARDING', 'WRITE', v))}
      override={!!data && (data.me.isSuperAdmin || data.me.canMasterControl)}
      open={wide || expanded === v.id}
      toggle={wide ? undefined : () => expand(expanded === v.id ? undefined : v.id)}
      edit={() => {
        top()
        edit(v)
      }}
      done={done}
    />
  )
  return (
    <Leaves
        spread={spread}
        turn={recent && recent.id + recent.text}
        left={
          wide ? (
          <>
            {context}
            <View style={ui.card}>
              {count}
              {list.slice(0, limit).map((v) => {
                const on = v.id === shown?.id
                return (
                  <Tap
                    key={v.id}
                    label={[v.title, v.company.code, v.plant.name, v.closedAt ? 'Closed' : v.available + ' seats available'].join(', ')}
                    selected={on}
                    onPress={() => {
                      expand(v.id)
                      top()
                    }}
                  >
                    <View style={[ui.rule, ui.inline, on && chosen(soft)]}>
                      <View style={[ui.round, { backgroundColor: on ? accent : soft }]}>
                        <Text style={[ui.body, { fontVariant: ['tabular-nums'] }]}>{v.closedAt ? '–' : v.available}</Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <Text style={ui.body}>{v.title}</Text>
                        <Text style={ui.label}>
                          {v.company.code} · {v.plant.name}
                        </Text>
                        <Text style={ui.label}>
                          {v.closedAt ? 'Closed' : v.available + ' of ' + v.openings + ' open'} · {v.department.name}
                        </Text>
                      </View>
                      <ChevronRight size={18} color={muted} />
                    </View>
                  </Tap>
                )
              })}
              {further}
            </View>
          </>
          ) : undefined
        }
      >
        {!wide && context}
        {saved}
        <View style={{ gap: 10 }}>
          {!wide && count}
          {!list.length && <Text style={ui.body}>No matching vacancies.</Text>}
          {(wide ? list.filter((v) => v === shown) : list.slice(0, limit)).map((v, i) => (
            <Rise key={v.id} delay={Math.min(i, 6) * 45}>
              {card(v)}
            </Rise>
          ))}
          {!wide && further}
        </View>
    </Leaves>
  )
}
function VacancyCard(
  props: Props & {
    v: Vacancy
    open: boolean
    toggle?: () => void
    write: boolean
    override: boolean
    edit: () => void
    done: (id: number, text?: string) => void
  },
) {
  const { v, open, toggle, write, edit, start, tint } = props,
    [accent, soft] = tints[tint]
  const summary = (
        <View style={{ gap: 8 }}>
          <View style={ui.row}>
            <Text style={[ui.label, { flex: 1 }]}>
              {v.company.code} · {v.plant.name} · {v.approvalReference}
            </Text>
            {!!toggle && <Turn open={open} />}
          </View>
          <Text style={[ui.title, { fontSize: 22 }]}>{v.title}</Text>
          <Seats counts={[v.available, v.reserved, v.filled]} tint={tint} />
          {v.closedAt && <Text style={ui.label}>Closed vacancy</Text>}
          <View style={[ui.row, { alignItems: 'flex-start', flexWrap: 'wrap' }]}>
            {([['Available', v.available], ['Reserved', v.reserved], ['Filled', v.filled]] as const).map(([label, count], i) => (
              <View key={label} style={{ flexGrow: 1, flexBasis: 73, gap: 3 }}>
                <View style={[ui.inline, { gap: 5 }]}>
                  <View style={[seatLook(i, tint), { width: 9, height: 9, borderRadius: 5 }]} />
                  <Text style={ui.label}>{label}</Text>
                </View>
                <Roll value={count} style={[ui.title, { fontVariant: ['tabular-nums'] }]} />
              </View>
            ))}
          </View>
        </View>
  )
  return (
    <View style={ui.card}>
      {toggle ? (
        <Tap label={[v.title, v.approvalReference, v.company.code, v.plant.name, v.closedAt ? 'Closed' : v.available + ' seats available', v.reserved + ' reserved', v.filled + ' filled'].join(', ')} expanded={open} onPress={toggle}>
          {summary}
        </Tap>
      ) : (
        summary
      )}
      <Unfold open={open}>
          <View style={[ui.rule, { gap: 9 }]}>
            <Text style={ui.label}>
              Approved {dateText(v.approvedOn)} · {v.department.name}
            </Text>
            <Text style={ui.label}>
              Recorded by {v.createdBy?.name ?? '—'}
              {v.createdAt ? ' · ' + dateText(v.createdAt) : ''}
            </Text>
            <Text style={ui.body}>{band(v)} annually</Text>
            <Text style={ui.body}>
              Manager · {v.manager.name}
              {'\n'}HOD · {v.hod.name}
            </Text>
            {write && (
              <>
                {!v.closedAt && v.available > 0 && (
                  <Action label="Add candidate here" color={accent} run={() => start(v.id)} />
                )}
                {v.editable || props.override ? (
                  <Action label="Edit vacancy" color={soft} run={edit} />
                ) : (
                  <Text style={ui.label}>Linked candidates lock the approved terms.</Text>
                )}
                {v.reserved ? (
                  <Text style={ui.label}>Resolve reserved seats before closing.</Text>
                ) : (
                  <CloseVacancy {...props} />
                )}
              </>
            )}
          </View>
      </Unfold>
    </View>
  )
}
const seatLook = (state: number, tint: Tint) => {
  const [accent, soft, , mid, deep] = tints[tint]
  return { backgroundColor: [soft, accent, deep][state], borderWidth: state ? 0 : 1.5, borderColor: mid }
}
// One seat per approved opening. A long list of openings reads better as one bar.
function Seats({ counts, tint }: { counts: number[]; tint: Tint }) {
  const seats = counts.flatMap((n, state) => Array.from({ length: Math.max(0, n) }, () => state))
  if (seats.length > 12)
    return (
      <View style={{ flexDirection: 'row', height: 12, borderRadius: 8, overflow: 'hidden', gap: 2 }}>
        {counts.map((n, i) => (n > 0 ? <View key={i} style={[seatLook(i, tint), { flex: n, borderRadius: 4 }]} /> : null))}
      </View>
    )
  return (
    <View accessible={false} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {seats.map((state, i) => (
        <Pop key={i + ':' + state} delay={260 + i * 45}>
          <View style={[seatLook(state, tint), { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }]}>
            {state === 1 ? <Clock3 size={15} color={ink} /> : state === 2 ? <Check size={16} color={tints[tint][1]} /> : <UserRound size={16} color={tints[tint][4]} />}
          </View>
        </Pop>
      ))}
    </View>
  )
}
function CloseVacancy(props: Props & { v: Vacancy; done: (id: number, text?: string) => void }) {
  const { v, access, sample, update, done } = props,
    editor = useEditor(props, false)
  const closed = !v.closedAt,
    label = closed ? 'Close vacancy' : 'Reopen vacancy'
  return (
    <>
      {editor.alerts}
      <Action
        label={label}
        run={() =>
          editor.confirm(label + '?', v.title + ' · ' + v.approvalReference, async () => {
            if (access) {
              await verify(access)
              await access.client.candidates.approvedPositions.close({
                id: v.id,
                expectedUpdatedAt: v.updatedAt,
                closed,
              })
            } else update(sample.map((x) => (x.id === v.id ? { ...x, closedAt: closed ? new Date() : null } : x)))
            done(v.id, closed ? 'Vacancy closed' : 'Vacancy reopened')
          })
        }
      />
    </>
  )
}
const day = (date: Date) => date.toISOString().slice(0, 10)
const single = (name: string) => [{ id: 1, name }]
export function VacancyEditor(props: Omit<Props, 'start' | 'spread' | 'wide'> & { row: Vacancy | null; done: (id?: number) => void }) {
  const { access, tint, row, done, top, sample, update } = props,
    [accent, soft] = tints[tint]
  const today = day(new Date(Date.now() + 330 * 60000))
  const [page, go] = useState(0),
    [dirty, mark] = useState(false),
    [query, search] = useState(''),
    [term, find] = useState(''),
    [hodQuery, setHodQuery] = useState(''),
    [hodTerm, setHodTerm] = useState(''),
    [hodTouched, touchHod] = useState(!!row),
    [manager, appoint] = useState<PickItem | undefined>(row?.manager),
    [hodPick, chooseHod] = useState<PickItem | undefined>(row?.hod)
  const [v, set] = useState<Partial<Input>>(() => ({
    companyId: row?.companyId,
    plantId: row?.plantId,
    departmentId: row?.departmentId,
    costCenterId: row?.costCenterId,
    oumisPostId: row?.oumisPostId,
    workLocationId: row?.workLocationId,
    positionId: row?.positionId,
    gradeId: row?.gradeId,
  }))
  const [fields, put] = useState({
    title: row?.title ?? '',
    reference: row?.approvalReference ?? '',
    date: row ? day(row.approvedOn) : today,
    count: String(row?.openings ?? 1),
    min: String(row?.annualCtcMin ?? ''),
    max: String(row?.annualCtcMax ?? ''),
    currency: row?.currency ?? '',
  })
  const [advanced, details] = useState(
    !!(row?.costCenterId || row?.oumisPostId || row?.workLocationId || row?.positionId),
  )
  const [revision, reload] = useState(0)
  const draft = useIntakeDraft(row ? undefined : access, { kind: 'VACANCY' }, () => done(), message => editor.fail(message))
  const editor = useEditor(
    props,
    dirty,
    () => done(),
    async () => {
      const me = await verify(access!)
      return (
        me.access.ONBOARDING === 'WRITE' &&
        (!v.companyId ||
          covers(me, 'ONBOARDING', 'WRITE', {
            companyId: v.companyId,
            plantId: v.plantId,
            departmentId: v.departmentId,
          }))
      )
    },
    draft.busy,
  )
  const sections = ['approval', 'placement', 'reviewers', 'pay']
  const { companyId, plantId, departmentId, costCenterId, oumisPostId } = v
  useEffect(() => {
    const t = setTimeout(() => find(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])
  useEffect(() => {
    const t = setTimeout(() => setHodTerm(hodQuery.trim()), 300)
    return () => clearTimeout(t)
  }, [hodQuery])
  const org = access?.client.organization,
    api = access?.client.candidates.approvedPositions
  const base = useRead(access ? 'masters' + revision : null, async () => {
    const me = await verify(access!)
    const [companies, costs, grades, positions, locations] = await Promise.all([
      org!.companies.list(),
      org!.costCenters.list({}),
      org!.grades.list(),
      org!.positions.list(),
      org!.workLocations.list(),
    ])
    return {
      me,
      companies: companies
        .filter((c) => covers(me, 'ONBOARDING', 'WRITE', { companyId: c.id }))
        .map((c) => ({ ...c, name: c.code + ' · ' + c.name })),
      costs: costs.map((c) => ({ id: c.id, name: c.code + ' · ' + c.name + ' · ' + c.company.code })),
      grades: grades.map((g) => ({ id: g.id, name: g.code + ' · ' + g.name })),
      positions,
      locations,
    }
  })
  const plants = useRead(access && companyId && base.data ? 'plant' + companyId : null, async () =>
    (await org!.plants.list({ companyId: companyId! })).filter((p) =>
      covers(base.data!.me, 'ONBOARDING', 'WRITE', { companyId: companyId!, plantId: p.id }),
    ),
  )
  const deps = useRead(access && plantId && base.data ? 'dept' + plantId : null, async () =>
    (await org!.departments.list({ plantId: plantId! })).filter((d) =>
      covers(base.data!.me, 'ONBOARDING', 'WRITE', {
        companyId: companyId!,
        plantId: plantId!,
        departmentId: d.id,
      }),
    ),
  )
  const people = useRead(
    access && departmentId
      ? JSON.stringify([companyId, plantId, departmentId, costCenterId, oumisPostId, term, hodTerm, revision])
      : null,
    () =>
      api!.people({
        companyId: companyId!,
        plantId: plantId!,
        departmentId: departmentId!,
        costCenterId: costCenterId ?? undefined,
        oumisPostId: oumisPostId ?? undefined,
        search: term,
        hodSearch: hodTerm,
      }),
  )
  const suggestedHod = access ? people.data?.hod : departmentId ? demo.hod : undefined
  const hodSeen = useRef<number | null>(null)
  useEffect(() => {
    if (hodTouched || !suggestedHod || hodSeen.current === suggestedHod.id) return
    hodSeen.current = suggestedHod.id
    chooseHod({
      id: suggestedHod.id,
      name: 'employeeCode' in suggestedHod ? suggestedHod.name + ' · ' + suggestedHod.employeeCode : suggestedHod.name,
    })
  }, [suggestedHod, hodTouched, companyId, plantId, departmentId, costCenterId, oumisPostId])
  const managers = access
    ? people.data?.people.map((p) => ({ id: p.id, name: p.name + ' · ' + p.employeeCode }))
    : [demo.manager]
  const country =
    base.data?.locations.find((l) => l.id === v.workLocationId)?.countryCode ??
    base.data?.companies.find((c) => c.id === companyId)?.countryCode ??
    'IN'
  const currency = fields.currency.trim().toUpperCase() || (country === 'IN' ? 'INR' : '')
  const error = base.error || plants.error || deps.error || people.error
  function field(key: keyof typeof fields, label: string, number = false, hint?: string) {
    return (
      <Field
        label={label}
        value={fields[key]}
        number={number}
        limit={key === 'title' ? 100 : key === 'reference' ? 150 : key === 'currency' ? 3 : 10}
        hint={hint}
        change={(s) => {
          mark(true)
          editor.fail('')
          put({ ...fields, [key]: s })
        }}
      />
    )
  }
  function pick(key: keyof Input, label: string, items?: PickItem[], demoName?: string, optional = false) {
    return (
      <Picker
        key={key}
        tint={tint}
        label={label}
        items={access ? items : single(demoName ?? label)}
        id={Number(v[key]) || undefined}
        optional={optional}
        choose={(item) => {
          if (v[key] === item?.id) return
          const next = { ...v, [key]: item?.id }
          if (key === 'companyId' || key === 'workLocationId') put({ ...fields, currency: '' })
          if (key === 'companyId') {
            next.plantId = undefined
            next.workLocationId = undefined
            next.costCenterId = undefined
          }
          if (key === 'plantId' || key === 'companyId') {
            next.departmentId = undefined
          }
          if (['companyId', 'plantId', 'departmentId', 'costCenterId', 'oumisPostId'].includes(key)) {
            appoint(undefined)
            search('')
            touchHod(false)
            hodSeen.current = null
            chooseHod(undefined)
            setHodQuery('')
          }
          if (['plantId', 'companyId', 'departmentId', 'costCenterId'].includes(key)) next.oumisPostId = undefined
          set(next)
          mark(true)
          editor.fail('')
        }}
      />
    )
  }
  const title = fields.title.trim(),
    approvalReference = fields.reference.trim(),
    approvedOn = new Date(fields.date + 'T00:00:00Z'),
    openings = Number(fields.count),
    annualCtcMin = Number(fields.min),
    annualCtcMax = Number(fields.max)
  function next() {
    if (draft.busy) return
    if (!title || title.length > 100) return editor.fail('Enter the approved vacancy title, up to 100 characters.')
    if (!approvalReference || approvalReference.length > 150)
      return editor.fail('Enter the approval reference, up to 150 characters.')
    if (!Number.isFinite(+approvedOn) || day(approvedOn) !== fields.date || fields.date > today)
      return editor.fail('Use an approval date on or before today in YYYY-MM-DD format.')
    if (!Number.isInteger(openings) || openings < 1 || openings > 1000)
      return editor.fail('Enter between 1 and 1,000 openings.')
    if (page > 0 && access && companyId && plantId && !error && (!base.data || !plants.data || !deps.data))
      return editor.fail('Wait for the placement details to load.')
    if (page > 0 && access && companyId && plantId && departmentId && !error && (!base.data?.companies.some(c => c.id === companyId) ||
      !plants.data?.some(p => p.id === plantId) || !deps.data?.some(d => d.id === departmentId)))
      return editor.fail('Return to Placement and choose an available company, plant and department.')
    if (page > 0 && (!companyId || !plantId || !departmentId || error))
      return editor.fail('Choose a valid company, plant and department.')
    if (page > 1 && (!manager || !hodPick)) return editor.fail('Choose a reporting manager and an appointed HOD.')
    if (page < 3) {
      go(page + 1)
      top()
      editor.fail('')
      return
    }
    if (!/^[A-Z]{3}$/.test(currency)) return editor.fail('Use the three-letter currency on the approval.')
    if (![annualCtcMin, annualCtcMax].every((n) => Number.isInteger(n) && n > 0 && n <= 2000000000))
      return editor.fail('Enter both annual amounts as whole numbers between 1 and 2,000,000,000.')
    if (annualCtcMax < annualCtcMin) return editor.fail('Maximum annual pay cannot be lower than the minimum.')
    const input: Input = {
      ...v,
      costCenterId: v.costCenterId ?? null,
      oumisPostId: v.oumisPostId ?? null,
      workLocationId: v.workLocationId ?? null,
      positionId: v.positionId ?? null,
      gradeId: v.gradeId ?? null,
      title,
      approvalReference,
      approvedOn,
      openings,
      companyId: companyId!,
      plantId: plantId!,
      departmentId: departmentId!,
      managerId: manager!.id,
      hodId: hodPick!.id,
      annualCtcMin,
      annualCtcMax,
      currency,
    }
    editor.confirm(
      row ? 'Update approved terms?' : 'Record approved vacancy?',
      [
        title,
        approvalReference,
        fields.date,
        access
          ? [
              base.data?.companies.find((c) => c.id === companyId)?.name,
              plants.data?.find((p) => p.id === plantId)?.name,
              deps.data?.find((d) => d.id === departmentId)?.name,
            ]
              .filter(Boolean)
              .join(' · ')
          : 'Demo · Kharagpur · Design',
        openings + (openings === 1 ? ' seat' : ' seats'),
        band(input),
        'Manager · ' + manager!.name,
        'HOD · ' + hodPick!.name,
      ].join('\n'),
      async () => {
        if (access) {
          const me = await verify(access)
          if (!covers(me, 'ONBOARDING', 'WRITE', input)) throw Error('Placement access changed.')
          const saved = row
            ? await api!.update({ ...input, id: row.id, expectedUpdatedAt: row.updatedAt })
            : await api!.create({ ...input, draftRevision: draft.revision })
          done(saved.id)
        } else {
          const id = row?.id ?? Date.now()
          update([
            {
              ...demo,
              ...input,
              id,
              openings,
              currency,
              available: openings,
              filled: 0,
              reserved: 0,
              closedAt: row?.closedAt ?? null,
              editable: true,
              updatedAt: new Date(),
              createdAt: row?.createdAt ?? new Date(),
              createdBy: row?.createdBy ?? { employeeCode: null, name: 'Ira Shah' },
            },
            ...sample.filter((r) => r.id !== id),
          ])
          done(id)
        }
      },
    )
  }
  const steps = ['Approval', 'Placement', 'Reviewers', 'Pay']
  return (
    <View pointerEvents={editor.busy ? 'none' : 'auto'}>
      <TaskLayout context={<>
      <Banner
        kind="vacancy"
        label={'Step ' + (page + 1) + ' of 4 · ' + steps[page]}
        title={title || 'New vacancy'}
        caption={
          (fields.count || '0') +
          (openings === 1 ? ' seat · ' : ' seats · ') +
          (approvalReference || 'Approved terms')
        }
        tint={tint}
      />
      <Journey
        steps={steps}
        at={page}
        back={(i) => {
          go(i)
          top()
          editor.fail('')
        }}
        tint={tint}
      />
      </>}>
      <PageSwap page={page}>
        <View style={ui.card}>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={ui.title}>
            {['Approval details', 'Where is the role based?', 'Who reviews this role?', 'Approved pay range'][page]}
          </Text>
          {page === 0 ? (
            <>
              <Text style={ui.label}>Copy these details from the signed approval. Each issued letter of intent reserves one seat.</Text>
              {field('title', 'Vacancy title')}
              {field('reference', 'Approval reference')}
              <DayField
                label="Approval date"
                value={fields.date}
                maximum={today}
                tint={tint}
                change={(date) => {
                  put({ ...fields, date })
                  mark(true)
                  editor.fail('')
                }}
              />
              <Counter
                label="Openings"
                value={fields.count}
                tint={tint}
                min={1}
                max={1000}
                change={(count) => {
                  put({ ...fields, count })
                  mark(true)
                  editor.fail('')
                }}
              />
            </>
          ) : page === 1 ? (
            <>
              <Text style={ui.label}>Changing the legal placement, cost centre or working post resets the reviewers.</Text>
              {pick('companyId', 'Legal company', base.data?.companies, 'Demo')}
              {!!companyId && pick('plantId', 'Legal plant', plants.data, 'Kharagpur')}
              {!!plantId && pick('departmentId', 'Legal department', deps.data, 'Design')}
              {!!departmentId && (
                <Action
                  label={advanced ? 'Hide working details' : 'Working post & cost centre · Optional'}
                  color={soft}
                  run={() => details(!advanced)}
                />
              )}
              <Unfold open={!!departmentId && advanced}>
                  <View style={{ gap: 12 }}>
                    {pick('costCenterId', 'Cost centre', base.data?.costs, 'Design studio', true)}
                    {pick(
                      'oumisPostId',
                      'Working post',
                      people.data?.workingPosts.map((p) => ({
                        id: p.id,
                        name: p.plant.company.code + ' · ' + p.plant.name + ' · ' + p.department.name,
                      })),
                      'Kharagpur · Design',
                      true,
                    )}
                    {pick('workLocationId', 'Work location', base.data?.locations, 'Kharagpur', true)}
                    {pick('positionId', 'Position master', base.data?.positions, 'Engineer', true)}
                  </View>
              </Unfold>
            </>
          ) : page === 2 ? (
            <>
              <Picker
                label="Reporting manager"
                items={query.trim() === term ? managers : undefined}
                selectedItem={manager}
                id={manager?.id}
                choose={(m) => {
                  appoint(m)
                  search('')
                  mark(true)
                  editor.fail('')
                }}
                tint={tint}
                search={access ? search : undefined}
                query={query}
              />
              <Picker
                label="Approving head of department"
                items={
                  access
                    ? hodQuery.trim() === hodTerm
                      ? people.data?.hods.map((p) => ({ id: p.id, name: p.name + ' · ' + p.employeeCode }))
                      : undefined
                    : [demo.hod]
                }
                selectedItem={hodPick}
                id={hodPick?.id}
                choose={(person) => {
                  touchHod(true)
                  chooseHod(person)
                  setHodQuery('')
                  mark(true)
                  editor.fail('')
                }}
                tint={tint}
                search={access ? setHodQuery : undefined}
                query={hodQuery}
              />
            </>
          ) : (
            <>
              {pick('gradeId', 'Grade', base.data?.grades, 'G2', true)}
              {field('currency', 'Currency', false, country === 'IN' ? 'INR' : 'Confirm currency')}
              <Text style={ui.label}>
                Use the annual fixed pay range on the approval. Exclude performance pay.
              </Text>
              {field('min', 'Minimum annual fixed CTC', true)}
              {field('max', 'Maximum annual fixed CTC', true)}
              {annualCtcMin > 0 && annualCtcMax >= annualCtcMin && (
                <Text style={ui.body}>{currency} {annualCtcMin.toLocaleString('en-IN')} – {annualCtcMax.toLocaleString('en-IN')} a year</Text>
              )}
            </>
          )}
          {error && <Problem message={error} retry={() => reload(revision + 1)} />}
          {editor.alerts}
          {access && !row && !editor.busy && <IntakeDraftAction draft={draft} dirty={dirty}
            read={() => ({ section: sections[page] ?? 'approval', values: {
              ...Object.fromEntries(Object.entries(v).map(([key, value]) => [key, String(value ?? '')])),
              title: fields.title, approvalReference: fields.reference, approvedOn: fields.date,
              openings: fields.count, annualCtcMin: fields.min, annualCtcMax: fields.max, currency: fields.currency,
              managerId: String(manager?.id ?? ''), managerLabel: manager?.name ?? '',
              hodId: String(hodPick?.id ?? ''), hodLabel: hodPick?.name ?? '',
            } })}
            restore={({ values, section }) => {
              set(Object.fromEntries(['companyId', 'plantId', 'departmentId', 'costCenterId', 'oumisPostId',
                'workLocationId', 'positionId', 'gradeId'].map(key => [key, Number(values[key]) || undefined])))
              put({ title: values.title ?? '', reference: values.approvalReference ?? '', date: values.approvedOn ?? today,
                count: values.openings ?? '1', min: values.annualCtcMin ?? '', max: values.annualCtcMax ?? '', currency: values.currency ?? '' })
              appoint(values.managerId ? { id: Number(values.managerId), name: values.managerLabel ?? '' } : undefined)
              chooseHod(values.hodId ? { id: Number(values.hodId), name: values.hodLabel ?? '' } : undefined)
              hodSeen.current = null
              touchHod(!!values.hodId)
              details(!!(values.costCenterId || values.oumisPostId || values.workLocationId || values.positionId))
              mark(true)
              go(Math.max(0, sections.indexOf(section)))
              top()
            }} />}
          <Action label={page === 3 ? 'Review vacancy' : 'Continue to ' + steps[page + 1].toLowerCase()} color={accent} run={next} />
          {page > 0 && !draft.busy && (
            <Action
              label="Previous step"
              color={paper}
              run={() => {
                go(page - 1)
                editor.fail('')
                top()
              }}
            />
          )}
          <Action label="Cancel" color={paper} run={editor.exit} />
        </View>
      </PageSwap>
      </TaskLayout>
    </View>
  )
}
