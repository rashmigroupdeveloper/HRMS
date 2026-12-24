import { useState } from 'react'
import { Text, View } from 'react-native'
import { ArrowDown, ArrowUp, GitBranch, Trash2 } from 'lucide-react-native'
import { type Me, type rpc } from './hrms'
import { useRead, dateText, words } from './Live'
import { Action, Problem, verify } from './RoleAccess'
import { type Desk, Field, Picker, Placeholder, useEditor } from './HrControls'
import { Options } from './Candidate'
import { Rise, Tap, Done, Turn, Unfold } from './Motion'
import { ui } from './Workspace'
import { ink, paper, tints } from './theme'

type Chains = typeof rpc.approvals.chains
type Save = Parameters<Chains['save']>[0]
type Step = Save['steps'][number]
type Catalog = Awaited<ReturnType<Chains['list']>>
type Kind = Catalog['kinds'][number]
type Chain = { companyId: number | null; isActive: boolean; steps: Step[]; updatedAt: Date; by?: string }
const types: Step['approverType'][] = ['REPORTING_MANAGER', 'FUNCTIONAL_MANAGER', 'HOD', 'ROLE', 'ACCESS']
const fixed: Step['approverType'][] = ['REPORTING_MANAGER', 'HOD', 'ROLE', 'ROLE']
const blank = (approverType: Step['approverType']): Step => ({
  approverType,
  onBreach: 'WAIT',
  slaHours: null,
  allowDelegation: false,
  seesConfidential: false,
})
function normalize(c: Kind['chains'][number]): Chain {
  return {
    companyId: c.companyId,
    isActive: c.isActive,
    updatedAt: c.updatedAt,
    by: c.updatedBy?.name,
    steps: c.steps.map(
      ({
        approverType,
        roleId,
        accessArea,
        approverId,
        allowDelegation,
        seesConfidential,
        slaHours,
        onBreach,
        escalateRoleId,
      }) => ({
        approverType: approverType as Step['approverType'],
        roleId,
        accessArea,
        approverId,
        allowDelegation,
        seesConfidential,
        slaHours,
        onBreach,
        escalateRoleId,
      }),
    ),
  }
}
function allowed(me: Me, id: number | null) {
  const grants = me.dataAccess.APPROVAL_CHAINS?.WRITE
  return (
    me.access.APPROVAL_CHAINS === 'WRITE' &&
    (grants === 'ALL' ||
      !!grants?.some(
        (g) => (g.companyId === null || g.companyId === id) && g.plantId === null && g.departmentId === null,
      ))
  )
}
const sampleRoles = ['HR Head', 'CEO', 'Operations lead'].map((name, i) => ({
  id: i + 1,
  name,
  holders: [
    {
      employeeId: i + 1,
      employeeCode: 'D0' + (i + 1),
      name: ['Ira Shah', 'Aaron Sen', 'Mira Bose'][i],
      everyCompany: true,
      companyIds: [] as number[],
    },
  ],
}))
const sampleKinds: { kind: Save['kind']; label: string; confidential: string | null; chains: Chain[] }[] = [
  {
    kind: 'HIRING',
    label: 'Hiring / LOI',
    confidential: 'Proposed compensation',
    chains: [
      {
        companyId: null,
        isActive: true,
        updatedAt: new Date(),
        steps: fixed.map((t, i) => ({ ...blank(t), roleId: i > 1 ? i - 1 : null })),
      },
    ],
  },
  {
    kind: 'LEAVE',
    label: 'Leave',
    confidential: null,
    chains: [{ companyId: null, isActive: true, updatedAt: new Date(), steps: [blank('REPORTING_MANAGER')] }],
  },
]
export function Rules(props: Desk) {
  const { access, tint, top } = props,
    [accent, soft, , , deep] = tints[tint]
  const [rev, bump] = useState(0),
    [demo, update] = useState(sampleKinds),
    [kindId, select] = useState<Save['kind']>('HIRING'),
    [companyId, scope] = useState<number | null>(null)
  const [draft, set] = useState<Step[]>(),
    [enabled, enable] = useState(true),
    [index, focus] = useState(0),
    [notice, say] = useState('')
  const result = useRead(access ? 'rules' + rev : null, async () => {
    const me = await verify(access!)
    const [catalog, companies] = await Promise.all([
      access!.client.approvals.chains.list(),
      access!.client.organization.companies.list(),
    ])
    return {
      me,
      ...catalog,
      companies,
      kinds: catalog.kinds.map((k) => ({ ...k, chains: k.chains.map(normalize) })),
    }
  })
  const editor = useEditor(
    props,
    !!draft,
    draft
      ? () => {
          set(undefined)
          editor.fail('')
          top()
        }
      : undefined,
    async () => allowed(await verify(access!), companyId),
  )
  if (result.error) return <Problem message={result.error} retry={() => bump(rev + 1)} />
  if (access && !result.data) return <Placeholder />
  const data = result.data,
    kinds = data?.kinds ?? demo,
    kind = kinds.find((k) => k.kind === kindId)
  if (!kind) return <Text style={ui.body}>Request type unavailable.</Text>
  const roles = data?.roles ?? sampleRoles,
    areas: Catalog['areas'] = data?.areas ?? [
      { area: 'ONBOARDING', label: 'Onboarding', holders: sampleRoles[0].holders },
    ]
  const companies = data?.companies ?? [{ id: 1, name: 'Demo' }]
  const company = companies.find((c) => c.id === companyId)?.name ?? 'Every company'
  const own = kind.chains.find((c) => c.companyId === companyId),
    shared = kind.chains.find((c) => c.companyId === null),
    source = own ?? shared
  const hiring = kindId === 'HIRING',
    pay = kindId === 'PAY_RUN' || kindId === 'REGISTER_COMPARISON',
    write = !access || (!!data && allowed(data.me, companyId))
  const steps = draft ?? source?.steps ?? []
  const title = (s: Step) =>
    s.approverType === 'ROLE'
      ? (roles.find((r) => r.id === s.roleId)?.name ?? 'Choose role')
      : s.approverType === 'ACCESS'
        ? (areas.find((a) => a.area === s.accessArea)?.label ?? 'Choose access')
        : s.approverType === 'HOD'
          ? 'Department HOD'
          : words(s.approverType)
  function holders(s: Step) {
    const pool =
      s.approverType === 'ROLE' ? roles.find((r) => r.id === s.roleId) : areas.find((a) => a.area === s.accessArea)
    return (pool?.holders ?? [])
      .filter((p) => p.everyCompany || (companyId !== null && p.companyIds.includes(companyId)))
      .map((p) => ({ id: p.employeeId, name: p.name + ' · ' + p.employeeCode }))
  }
  function start() {
    const initial = hiring
      ? fixed.map((t, i) =>
          steps[i]?.approverType === t
            ? { ...steps[i], allowDelegation: false, onBreach: 'WAIT' as const, escalateRoleId: null }
            : blank(t),
        )
      : steps.length
        ? steps
        : [blank(pay ? 'ROLE' : 'REPORTING_MANAGER')]
    set(initial)
    enable(source?.isActive ?? true)
    focus(0)
    say('')
    editor.fail('')
    top()
  }
  function change(patch: Partial<Step>) {
    const s = { ...steps[index], ...patch }
    if (hiring || s.seesConfidential || ['ROLE', 'ACCESS'].includes(s.approverType)) s.allowDelegation = false
    set(steps.map((v, i) => (i === index ? s : v)))
    editor.fail('')
  }
  function move(to: number) {
    const list = [...steps]
    list.splice(index, 1)
    if (to >= 0) list.splice(to, 0, steps[index])
    set(list)
    focus(to < 0 ? Math.max(0, index - 1) : to)
  }
  function commit(remove = false) {
    if (!write) return
    if (!remove) {
      for (const [i, s] of steps.entries()) {
        const invalid =
          (s.approverType === 'ROLE' && !s.roleId) ||
          (s.approverType === 'ACCESS' && !s.accessArea) ||
          (s.approverId && !holders(s).some((p) => p.id === s.approverId)) ||
          (s.slaHours != null && (!Number.isInteger(s.slaHours) || s.slaHours < 1 || s.slaHours > 2160)) ||
          (s.onBreach === 'ESCALATE' &&
            ((pay && !s.escalateRoleId) || (!!s.roleId && s.escalateRoleId === s.roleId)))
        if (invalid) {
          focus(i)
          return editor.fail('Check the reviewer and time limit at step ' + (i + 1) + '.')
        }
      }
      if (hiring && steps[2].roleId === steps[3].roleId) return editor.fail('Choose two distinct final roles.')
    }
    const description = remove
      ? 'This removes the company rule. New requests use the shared configuration.'
      : (enabled ? 'New requests follow these steps.' : 'New requests will be blocked.') +
        '\n' +
        steps
          .map(
            (s, i) =>
              i +
              1 +
              '. ' +
              title(s) +
              (s.approverId ? ' · ' + holders(s).find((p) => p.id === s.approverId)?.name : '') +
              (s.slaHours ? ' · ' + words(s.onBreach ?? 'WAIT') + ' after ' + s.slaHours + 'h' : ''),
          )
          .join('\n')
    editor.confirm(
      remove ? 'Remove company rule?' : 'Save approval rule?',
      kind!.label + ' · ' + company + '\n' + description,
      async () => {
        if (access) {
          const me = await verify(access)
          if (!allowed(me, companyId)) throw Error('Approval rule access changed.')
          const api = access.client.approvals.chains
          const latest = (await api.list()).kinds
            .find((k) => k.kind === kindId)
            ?.chains.find((c) => c.companyId === companyId)
          if (latest?.updatedAt.getTime() !== own?.updatedAt.getTime())
            throw Error('This rule changed. Reopen approval rules before saving.')
          if (remove && companyId !== null) await api.remove({ kind: kindId, companyId })
          else await api.save({ kind: kindId, companyId, isActive: enabled, steps })
        } else
          update(
            demo.map((k) =>
              k.kind !== kindId
                ? k
                : {
                    ...k,
                    chains: [
                      ...k.chains.filter((c) => c.companyId !== companyId),
                      ...(remove ? [] : [{ companyId, isActive: enabled, steps, updatedAt: new Date() }]),
                    ],
                  },
            ),
          )
        set(undefined)
        say(remove ? 'Company rule removed.' : 'Rule saved. Existing requests keep their route.')
        bump(rev + 1)
        top()
      },
    )
  }
  const timer = (s: Step) =>
    s.onBreach === 'WAIT' ? (s.slaHours == null ? 'NO_REMINDER' : 'REMIND') : (s.onBreach ?? 'NO_REMINDER')
  function edit(s: Step) {
    const pool = s.approverType === 'ROLE' || s.approverType === 'ACCESS'
    return (
        <View style={{ gap: 11, paddingTop: 6 }}>
          {!hiring && !pay && (
            <Options
              tint={tint}
              items={types}
              value={s.approverType}
              set={(v) =>
                change({
                  approverType: v as Step['approverType'],
                  roleId: null,
                  accessArea: null,
                  approverId: null,
                })
              }
            />
          )}
          {s.approverType === 'ROLE' && (
            <Picker
              label="Approver role"
              items={roles}
              id={s.roleId ?? undefined}
              choose={(p) => change({ roleId: p?.id, approverId: null })}
              tint={tint}
            />
          )}
          {s.approverType === 'ACCESS' && (
            <Picker
              label="Access area"
              items={areas.map((a, i) => ({ id: i + 1, name: a.label }))}
              id={areas.findIndex((a) => a.area === s.accessArea) + 1}
              choose={(p) => change({ accessArea: p ? areas[p.id - 1].area : null, approverId: null })}
              tint={tint}
            />
          )}
          {pool && !!(s.roleId || s.accessArea) && (
            <>
              <Picker
                label="Named approver"
                optional
                items={holders(s)}
                id={s.approverId ?? undefined}
                choose={(p) => change({ approverId: p?.id ?? null })}
                tint={tint}
              />
              <Text style={ui.label}>
                {!s.approverId
                  ? 'Any eligible holder can decide.'
                  : holders(s).some((p) => p.id === s.approverId)
                    ? 'Only this holder can decide.'
                    : 'This reviewer no longer qualifies. Clear or replace the selection.'}
              </Text>
            </>
          )}
          {!!kind?.confidential && !hiring && (
            <Action
              label={(s.seesConfidential ? 'Visible · ' : 'Hidden · ') + kind.confidential}
              color={s.seesConfidential ? accent : paper}
              run={() => change({ seesConfidential: !s.seesConfidential })}
            />
          )}
          {!pool && !hiring && !s.seesConfidential && (
            <Action
              label={'Dated delegation · ' + (s.allowDelegation ? 'On' : 'Off')}
              color={paper}
              run={() => change({ allowDelegation: !s.allowDelegation })}
            />
          )}
          <Text style={ui.label}>If still pending</Text>
          <Options
            tint={tint}
            value={timer(s)}
            items={[
              'NO_REMINDER',
              'REMIND',
              ...(hiring ? [] : ['ESCALATE', 'EXPIRE', 'AUTO_REJECT', ...(pay ? [] : ['AUTO_APPROVE'])]),
            ]}
            set={(v) =>
              change({
                slaHours: v === 'NO_REMINDER' ? null : s.slaHours || 48,
                onBreach: v === 'REMIND' || v === 'NO_REMINDER' ? 'WAIT' : (v as Step['onBreach']),
                escalateRoleId: null,
              })
            }
          />
          {s.slaHours != null && (
            <Field
              label="Hours · 1 to 2160"
              number
              value={String(s.slaHours || '')}
              change={(v) => change({ slaHours: Number(v) })}
            />
          )}
          {s.onBreach === 'ESCALATE' && (
            <Picker
              label="Escalate to role"
              tint={tint}
              optional={!pay}
              items={roles.filter((r) => r.id !== s.roleId)}
              id={s.escalateRoleId ?? undefined}
              choose={(p) => change({ escalateRoleId: p?.id ?? null })}
            />
          )}
          {s.onBreach?.startsWith('AUTO') && (
            <Text style={ui.body}>The system decides this step without a reviewer after the time limit.</Text>
          )}
          {!hiring && steps.length > 1 && (
            <View style={ui.inline}>
              {[
                [ArrowUp, 'Move earlier', index - 1],
                [ArrowDown, 'Move later', index + 1],
                [Trash2, 'Remove step', -1],
              ].map(([Icon, label, to], i) =>
                (i === 0 && !index) || (i === 1 && index === steps.length - 1) ? null : (
                  <Tap key={i} label={String(label)} onPress={() => move(Number(to))}>
                    <View style={[ui.round, { backgroundColor: paper }]}>
                      {i === 0 ? (
                        <ArrowUp size={18} color={ink} />
                      ) : i === 1 ? (
                        <ArrowDown size={18} color={ink} />
                      ) : (
                        <Trash2 size={18} color={ink} />
                      )}
                    </View>
                  </Tap>
                ),
              )}
            </View>
          )}
        </View>
    )
  }
  return (
    <Rise key={draft ? 'edit' : 'view'}>
      <View style={{ gap: 12 }} pointerEvents={editor.busy ? 'none' : 'auto'}>
        <View style={[ui.card, { backgroundColor: ink }]}>
          <View style={ui.row}>
            <Text style={[ui.label, { color: accent }]}>
              {draft
                ? 'Editing'
                : own
                  ? companyId
                    ? 'Company rule'
                    : 'Shared rule'
                  : source
                    ? 'Using shared rule'
                    : 'No rule configured'}
            </Text>
            <GitBranch color={accent} size={22} />
          </View>
          <Text style={[ui.title, { color: paper }]}>{kind.label}</Text>
          <Text style={[ui.body, { color: paper }]}>
            {company} ·{' '}
            {(draft ? enabled : source?.isActive) ? 'Active' : source || draft ? 'Off' : 'Unconfigured'}
          </Text>
          {!!steps.length && (
            <View style={ui.inline}>
              {steps.map((s, i) => (
                <View
                  key={i}
                  style={{
                    flex: 1,
                    height: 6,
                    borderRadius: 5,
                    backgroundColor: draft && i !== index ? '#65645F' : accent,
                  }}
                />
              ))}
            </View>
          )}
        </View>
        {!!notice && <Done text={notice} tint={tint} />}
        {!draft ? (
          <View style={ui.card}>
            <Picker
              tint={tint}
              label="Request type"
              items={kinds.map((k, i) => ({ id: i + 1, name: k.label }))}
              id={kinds.indexOf(kind) + 1}
              choose={(p) => {
                if (p) select(kinds[p.id - 1].kind)
                say('')
                editor.fail('')
              }}
            />
            <Picker
              tint={tint}
              label="Applies to"
              items={[
                { id: 0, name: 'Every company' },
                ...companies.map((c) => ({
                  id: c.id,
                  name: c.name + (kind.chains.some((x) => x.companyId === c.id) ? ' · Own rule' : ''),
                })),
              ]}
              id={companyId ?? 0}
              choose={(p) => {
                scope(p?.id || null)
                say('')
                editor.fail('')
              }}
            />
            {source && (
              <Text style={ui.label}>
                Updated {dateText(source.updatedAt)} {source.by ? '· ' + source.by : ''}
              </Text>
            )}
          </View>
        ) : (
          <Options
            tint={tint}
            items={['ACTIVE', 'OFF']}
            value={enabled ? 'ACTIVE' : 'OFF'}
            set={(v) => enable(v === 'ACTIVE')}
          />
        )}
        {hiring && (
          <Text style={ui.body}>
            Four required steps. Reviewers see proposed pay. Reminders never approve a hire.
          </Text>
        )}
        {pay && (
          <Text style={ui.body}>
            Roles need Payroll and Salary view access. Escalation requires another eligible role.
          </Text>
        )}
        <Rise key={kindId + companyId}>
          <View style={[ui.card, { gap: 0 }]}>
            {steps.map((s, i) => (
              <View key={i} style={{ paddingVertical: 7 }}>
                <Tap
                  label={'Step ' + (i + 1) + ' · ' + title(s)}
                  selected={!!draft && index === i}
                  onPress={() => focus(i)}
                >
                  <View style={[ui.inline, { paddingVertical: 3 }]}>
                    <View style={[ui.round, { backgroundColor: !draft || index === i ? accent : soft }]}>
                      <Text style={ui.body}>{i + 1}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={ui.body}>{title(s)}</Text>
                      <Text style={ui.label}>
                        {s.approverId
                          ? (holders(s).find((h) => h.id === s.approverId)?.name ?? 'Check holder') + ' · '
                          : ''}
                        {words(timer(s))}
                        {s.slaHours ? ' · ' + s.slaHours + 'h' : ''}
                      </Text>
                    </View>
                    {draft && <Turn open={index === i} color={deep} />}
                  </View>
                </Tap>
                <Unfold open={!!draft && index === i} gap={0}>{draft && index === i && edit(s)}</Unfold>
              </View>
            ))}
            {!steps.length && (
              <Text style={ui.body}>
                {hiring ? 'Configure a hiring rule before submitting an LOI.' : 'No steps configured.'}
              </Text>
            )}
            {draft && !hiring && steps.length < 10 && (
              <Action
                label="Add step"
                color={soft}
                run={() => {
                  set([...steps, blank('ROLE')])
                  focus(steps.length)
                }}
              />
            )}
          </View>
        </Rise>
        {editor.alerts}
        {write && (
          <Action
            label={
              draft ? 'Review rule' : own ? 'Edit rule' : companyId ? 'Create company rule' : 'Create shared rule'
            }
            color={accent}
            run={draft ? () => commit() : start}
          />
        )}
        {write && !draft && companyId !== null && own && (
          <Action label="Remove company rule" run={() => commit(true)} />
        )}
        <Action label={draft ? 'Cancel edit' : 'Back to workspace'} run={editor.exit} color={paper} />
      </View>
    </Rise>
  )
}
