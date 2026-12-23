import { useRecruitmentApproval } from '@/hooks/useRecruitmentApproval'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, CircleX, FileText, ListChecks, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { EmployeePicker } from '@/components/EmployeePicker'
import { InfoTip } from '@/components/InfoTip'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { SALES_CLASSIFICATION } from '@/lib/choices'
import { orpc } from '@/lib/orpc'
import { cn, errorMessage, fromDateInput, toDateInput } from '@/lib/utils'
import { JoiningChecklistSkeleton } from '@/components/skeletons/onboarding/JoiningChecklistSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { kindHint } from '@/pages/joining-tasks/components/labels'
import { type Candidate, CHECK_GROUPS, fullName } from './labels'
import { PrintFormsButton } from './PrintForms'
import { IntakeDraftActions } from './IntakeDraftActions'
import { useIntakeDraft, useProtectIntakeDraft } from './useIntakeDraft'

// The joining day: the checklist (joining form, medical, required documents verified) and what HR types in
// (employee code, actual joining date, work e-mail, reporting manager, holiday list, probation end) and who does each joining task (2026-11-16 - the
// task's default person, changeable). Completing it creates the employee, their joining tasks and the appointment letter.
export function JoiningDialog({ candidate, onClose }: { candidate: Candidate; onClose: () => void }) {
  return <JoiningForm candidate={candidate} onClose={onClose} />
}

// End of probation for an offer of `months` months: the day before the same date that many months after joining
// (01 Sep + 6 months -> 28 Feb / 29 Feb). None when the offer has no probation.
function probationEnd(dateOfJoining: string, months: number | null): string {
  if (!dateOfJoining || !months) return ''
  const start = new Date(`${dateOfJoining}T00:00:00Z`)
  const year = start.getUTCFullYear()
  const month = start.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const end = new Date(Date.UTC(year, month, Math.min(start.getUTCDate(), lastDay)))
  end.setUTCDate(end.getUTCDate() - 1)
  return toDateInput(end)
}

function JoiningForm({ candidate, onClose }: { candidate: Candidate; onClose: () => void }) {
  const queryClient = useQueryClient()
  const draft = useIntakeDraft({ kind: 'JOINING', candidateId: candidate.id }, true, onClose)
  const checklist = useQuery({ ...orpc.candidates.joining.checklist.queryOptions({ input: { candidateId: candidate.id } }), staleTime: 0 })
  const today = checklist.data?.localToday
  const proposed = toDateInput(candidate.proposedJoiningDate)
  // who the new employee reports to (their employee code)
  const approved = useRecruitmentApproval(candidate.id)
  const approvedManager = approved.data?.row?.status === 'APPROVED' ? approved.data.row.manager : null
  const [chosenManager, setManagerCode] = useState<string | null>(null)
  const managerCode = candidate.approvedPosition?.manager.employeeCode ?? chosenManager ?? approvedManager?.code ?? ''
  const [salesClassification, setSalesClassification] = useState<'SALES' | 'NON_SALES' | ''>('')
  // the holiday list followed from the date of joining (the user, 2026-11-24): the plant's default, until HR picks another
  // ('' = none - no holidays until HR gives one); the lists in use of the candidate's company or of every company
  const holidayLists = useQuery(orpc.attendance.holidayLists.list.queryOptions({ input: {} }))
  const usableLists = (holidayLists.data ?? []).filter((l) => l.companyId === null || l.companyId === candidate.company.id)
  const plantDefault = usableLists.find((l) => l.defaultPlants.some((p) => p.id === candidate.plant.id))
  const [listPicked, setListPicked] = useState<string | null>(null)
  const holidayListId = listPicked ?? (plantDefault ? String(plantDefault.id) : '')
  const startDate = today && proposed > today ? today : proposed
  const [chosenDate, setDateOfJoining] = useState<string | null>(null)
  const dateOfJoining = chosenDate ?? startDate
  const [workEmail, setWorkEmail] = useState('')
  // the appointment letter HR picks (the user, 2026-12-14 - a company can have several): pre-selected from the offer
  // (trainee, percentage or full), or issued later from the profile
  const appointment = useQuery(orpc.candidates.offerLetters.templates.queryOptions({ input: { id: candidate.id, kind: 'APPOINTMENT_LETTER' } }))
  const [appointmentPicked, setAppointmentPicked] = useState<string | null>(null)
  const appointmentValue = appointmentPicked ?? (appointment.data?.suggestedId ? String(appointment.data.suggestedId) : 'later')
  // a trainee's offer starts with training (employment stages, 2026-12-12): its planned end from the offer's training months,
  // then probation from the day after
  const trainee = candidate.employmentType === 'TRAINEE' && candidate.trainingMonths !== null
  const [trainingTyped, setTrainingTyped] = useState<string | null>(null)
  const trainingEndDate = trainee ? (trainingTyped ?? probationEnd(dateOfJoining, candidate.trainingMonths)) : ''
  const probationStart = trainee && trainingEndDate ? toDateInput(new Date(Date.parse(`${trainingEndDate}T00:00:00Z`) + 86_400_000)) : dateOfJoining
  // suggested from the offer's probation months and the joining date (a trainee's: the training end), until HR types another
  const [probationTyped, setProbationTyped] = useState<string | null>(null)
  const probationEndDate = probationTyped ?? probationEnd(probationStart, candidate.probationMonths)
  // the joining tasks this employee gets (the active ones for the joining type) and who does each: someone of the task's
  // team (role) whose data access covers the new employee - the default person, until HR picks another. Each task starts
  // ticked; HR unticks the ones this employee does not need. Every ticked task needs a person; with no task type at all HR
  // ticks "No joining tasks" (the user, 2026-11-20).
  const taskTypes = useQuery(orpc.joiningTasks.types.list.queryOptions())
  const teams = useQuery(
    orpc.joiningTasks.assignees.queryOptions({
      input: { placement: { companyId: candidate.company.id, plantId: candidate.plant.id, departmentId: candidate.department?.id ?? null } },
    }),
  )
  const tasks = (taskTypes.data ?? []).filter((t) => !t.joiningTypes.length || t.joiningTypes.includes(candidate.joiningType))
  const [picked, setPicked] = useState<Record<number, string>>({})
  const [noTasks, setNoTasks] = useState(false)
  // the tasks HR unticked (not needed for this employee)
  const [skipped, setSkipped] = useState<Set<number>>(() => new Set())
  const toggleTask = (id: number) =>
    setSkipped((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  // (a unit from stock - a laptop, a card - only goes to someone whose same role lets them issue it to this employee, 2026-12-17)
  const peopleFor = (t: (typeof tasks)[number]) => (teams.data?.find((team) => team.id === t.role.id)?.people ?? []).filter((p) => t.kind !== 'ASSET' || p.issuesAssets)
  // a work e-mail typed here leaves IT nothing to record: its task starts unticked (HR can tick it again)
  const typeWorkEmail = (next: string) => {
    const had = !!workEmail.trim()
    const has = !!next.trim()
    setWorkEmail(next)
    if (had === has) return
    setSkipped((current) => {
      const changed = new Set(current)
      for (const t of tasks) {
        if (t.kind !== 'WORK_EMAIL') continue
        if (has) changed.add(t.id)
        else changed.delete(t.id)
      }
      return changed
    })
  }
  // (a default person who no longer holds the role covering this employee is not offered)
  const personOf = (t: (typeof tasks)[number]) =>
    picked[t.id] ?? (peopleFor(t).some((p) => p.employeeCode === t.defaultAssignee?.employeeCode) ? t.defaultAssignee!.employeeCode! : '')
  const tasksReady = taskTypes.isSuccess && teams.isSuccess && (tasks.length ? tasks.every((t) => skipped.has(t.id) || personOf(t)) : noTasks)
  const complete = useMutation(
    orpc.candidates.joining.complete.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.candidates.key() })
        void queryClient.invalidateQueries({ queryKey: orpc.employees.key() })
      },
    }),
  )
  const busy = complete.isPending || draft.busy
  const dirty = !!salesClassification || chosenManager !== null || listPicked !== null || appointmentPicked !== null ||
    chosenDate !== null || !!workEmail || trainingTyped !== null || probationTyped !== null ||
    Object.keys(picked).length > 0 || noTasks || skipped.size > 0
  useProtectIntakeDraft(!complete.data && dirty && !busy, draft.busy)

  const readDraft = () => ({
    section: 'joining',
    values: {
      salesClassification, workEmail, noJoiningTasks: noTasks ? 'yes' : 'no',
      ...(chosenManager !== null && { reportingManagerCode: chosenManager }),
      ...(chosenDate !== null && { dateOfJoining: chosenDate }),
      ...(listPicked !== null && { holidayListId: listPicked }),
      ...(appointmentPicked !== null && { appointmentTemplateId: appointmentPicked }),
      ...(trainingTyped !== null && { trainingEndDate: trainingTyped }),
      ...(probationTyped !== null && { probationEndDate: probationTyped }),
      ...Object.fromEntries(Object.entries(picked).map(([id, code]) => ['task:' + id, code])),
      ...Object.fromEntries(Array.from(skipped, id => ['task:' + id, '-'])),
    },
  })

  if (complete.data) {
    return (
      <FormDrawer
        onClose={onClose}
        width={640}
        title={<>Joined</>}
        description={
          <>
            {fullName(candidate)} is now employee <strong className="text-foreground">{complete.data.employeeCode}</strong>. The joining
            form, documents and IDs moved to the employee record.
            {complete.data.joiningTasks > 0 && ` ${complete.data.joiningTasks} joining task(s) were given out.`}
          </>
        }
        footer={
          <>
            <DrawerCancel>Close</DrawerCancel>
            <Button variant="gold" nativeButton={false} render={<Link to={`/manage/employees/${complete.data.employeeCode}`} />}>
              Open employee profile
            </Button>
          </>
        }
      >
        {/* the appointment letter, issued automatically - or why not (HR issues it from the profile's Letters tab) */}
        {complete.data.appointmentLetter.issued ? (
          <p className="flex items-start gap-2 rounded-2xl bg-positive/10 px-4 py-3 text-sm text-positive-ink">
            <FileText className="mt-0.5 size-4 shrink-0" />
            <span>
              Appointment letter <strong>{complete.data.appointmentLetter.letterNumber}</strong> issued
              {complete.data.appointmentLetter.emailedTo ? ` and e-mailed to ${complete.data.appointmentLetter.emailedTo}.` : ' - not e-mailed; download it from the profile’s Letters tab.'}
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-2 rounded-2xl bg-warning/15 px-4 py-3 text-sm text-warning-ink">
            <FileText className="mt-0.5 size-4 shrink-0" />
            <span>The appointment letter was not issued: {complete.data.appointmentLetter.reason}. Issue it from the profile&apos;s Letters tab.</span>
          </p>
        )}
        {/* the employee's login, created with them: e-mailed, or the temporary password to hand over (shown once) */}
        {complete.data.attendancePending && <p role="status" className="text-sm text-warning-ink">Employee created. Attendance is pending recalculation.</p>}
        {complete.data.login.emailedTo ? (
          <p className="flex items-start gap-2 rounded-2xl bg-positive/10 px-4 py-3 text-sm text-positive-ink">
            <CircleCheck className="mt-0.5 size-4 shrink-0" />
            <span>
              Their login - employee code and a temporary password - was e-mailed to <strong>{complete.data.login.emailedTo}</strong>. They choose their
              own password the first time they sign in.
            </span>
          </p>
        ) : (
          <div className="space-y-2 rounded-2xl bg-warning/15 px-4 py-3 text-sm text-warning-ink">
            <p className="font-medium">The login could not be e-mailed (no personal e-mail, or the e-mail failed). Give them these - shown only now:</p>
            <p className="font-mono text-base text-foreground">
              {complete.data.employeeCode} · {complete.data.login.temporaryPassword}
            </p>
            <p>They choose their own password the first time they sign in. Lost it? Reset it on the Roles & access page.</p>
          </div>
        )}
      </FormDrawer>
    )
  }

  const items = checklist.data?.items ?? []
  const ready = checklist.data?.ready ?? false
  // what keeps "Complete joining" disabled, named for the person (the button's own condition, spelled out)
  const blockers: string[] = []
  if (checklist.data) {
    const open = items.filter((i) => i.required && !i.ok)
    if (open.length) blockers.push(`${open.length} red checklist item${open.length > 1 ? 's' : ''} still to do: ${open.slice(0, 3).map((i) => i.label).join(', ')}${open.length > 3 ? '…' : ''}`)
  }
  if (!salesClassification) blockers.push('Choose Sales or Non-sales')
  if (!dateOfJoining) blockers.push('Enter the date of joining')
  else if (today && dateOfJoining > today) blockers.push('The date of joining cannot be in the future')
  if (taskTypes.isSuccess && teams.isSuccess) {
    const unhandled = tasks.filter((t) => !skipped.has(t.id) && !personOf(t))
    if (unhandled.length) blockers.push(`Give a person to, or untick, ${unhandled.length === 1 ? `the task "${unhandled[0]!.name}"` : `${unhandled.length} joining tasks`}`)
    else if (!tasks.length && !noTasks) blockers.push('Tick "No joining tasks" to continue')
  }
  if (holidayLists.isPending) blockers.push('Waiting for the holiday lists to load')
  else if (!holidayLists.isSuccess) blockers.push('The holiday lists did not load')
  // (the saved draft: the button also waits for it - useIntakeDraft's canSave)
  if (draft.loading) blockers.push('Checking for a saved draft')
  else if (draft.pendingResume) blockers.push('Resume or discard the saved draft first')
  return (
    <FormDrawer
      onClose={onClose}
      dirty={dirty}
      busy={busy}
      width={640}
      title={<>Complete joining</>}
      description={
        <>
          {fullName(candidate)} becomes an employee. The items in red must be done first; the ones in amber (the medical report, verified
          documents) and the background checks can still be done later.
        </>
      }
      footer={
        <>
          {blockers.length > 0 && !busy && (
            <p role="status" className="mr-auto max-w-[60%] text-left text-xs text-negative-ink">
              {blockers.length === 1 ? blockers[0] : `To continue: ${blockers.join(' · ')}`}
            </p>
          )}
          <IntakeDraftActions part="save" draft={draft} read={readDraft} disabled={busy} />
          <DrawerCancel disabled={busy} />
          <Button
            variant="gold"
            // (the holiday lists loaded: the plant's default is chosen, never "no list" by a slow or failed load)
            disabled={!salesClassification || !ready || !today || !dateOfJoining || dateOfJoining > today || !tasksReady || !holidayLists.isSuccess || appointment.isPending || busy || !draft.canSave}
            onClick={() =>
              salesClassification && complete.mutate({
                salesClassification,
                candidateId: candidate.id,
                draftRevision: draft.revision,
                reportingManagerCode: managerCode || undefined,
                holidayListId: holidayListId ? Number(holidayListId) : undefined,
                dateOfJoining: fromDateInput(dateOfJoining)!,
                workEmail: workEmail.trim() || undefined,
                trainingEndDate: trainee ? (fromDateInput(trainingEndDate) ?? undefined) : undefined,
                probationEndDate: fromDateInput(probationEndDate) ?? undefined,
                taskAssignees: tasks.filter((t) => !skipped.has(t.id) && personOf(t)).map((t) => ({ taskTypeId: t.id, assigneeCode: personOf(t) })),
                skipTaskTypeIds: tasks.filter((t) => skipped.has(t.id)).map((t) => t.id),
                noJoiningTasks: tasks.length ? undefined : noTasks,
                appointmentTemplateId: appointmentValue === 'later' ? null : Number(appointmentValue),
              })
            }
          >
            <UserPlus /> {complete.isPending ? 'Creating employee…' : 'Complete joining'}
          </Button>
        </>
      }
    >
      <IntakeDraftActions part="resume" draft={draft} read={readDraft} disabled={busy} dirty={dirty}
        restore={({ values }) => {
          setSalesClassification(values.salesClassification === 'SALES' || values.salesClassification === 'NON_SALES' ? values.salesClassification : '')
          setWorkEmail(values.workEmail ?? '')
          setManagerCode(values.reportingManagerCode ?? null)
          setDateOfJoining(values.dateOfJoining ?? null)
          setListPicked(values.holidayListId ?? null)
          setAppointmentPicked(values.appointmentTemplateId ?? null)
          setTrainingTyped(values.trainingEndDate ?? null)
          setProbationTyped(values.probationEndDate ?? null)
          setNoTasks(values.noJoiningTasks === 'yes')
          const taskChoices = Object.entries(values).filter(([key]) => /^task:[1-9]\d*$/.test(key))
          setSkipped(new Set(taskChoices.filter(([, code]) => code === '-').map(([key]) => Number(key.slice(5)))))
          setPicked(Object.fromEntries(taskChoices.filter(([, code]) => code !== '-').map(([key, code]) => [key.slice(5), code])))
        }} />
      <section className="space-y-2">
        <p className="text-sm font-medium">Checklist</p>
        {checklist.isPending ? (
          <JoiningChecklistSkeleton label="Checking the joining checklist" />
        ) : checklist.error ? (
          <p className="text-sm text-negative-ink">{errorMessage(checklist.error)}</p>
        ) : (
          <div className="space-y-4">
            {CHECK_GROUPS.map((group) => {
              const mine = items.filter((i) => i.who === group.who)
              if (!mine.length) return null
              const done = mine.filter((i) => i.ok).length
              return (
                <div key={group.who} className="space-y-1.5">
                  <p className="flex items-baseline justify-between gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {group.title}
                    <span className="tabular-nums normal-case">
                      {done} of {mine.length} done
                    </span>
                  </p>
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-xs text-muted-foreground">{group.help}</p>
                    {group.who === 'HR' && <PrintFormsButton candidate={candidate} />}
                  </div>
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {mine.map((i) => (
                      <li
                        key={i.key}
                        className={cn('flex items-start gap-2 rounded-2xl px-3 py-2 text-sm', i.ok ? 'bg-positive/10' : i.required ? 'bg-destructive/10' : 'bg-warning/15')}
                      >
                        {i.ok ? (
                          <CircleCheck className="mt-0.5 size-4 shrink-0 text-positive-ink" />
                        ) : !i.required ? (
                          <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-ink" />
                        ) : (
                          <CircleX className="mt-0.5 size-4 shrink-0 text-negative-ink" />
                        )}
                        <span>
                          {i.label}
                          {i.detail && <span className="block text-xs text-muted-foreground">{i.detail}</span>}
                          {!i.ok && !i.required && <span className="block text-xs text-warning-ink">Not needed to join - can be done later</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="join-sales">Sales classification *</Label>
          <NativeSelect id="join-sales" className="w-full" value={salesClassification} onChange={e => setSalesClassification(e.target.value as typeof salesClassification)}>
            <NativeSelectOption value="">Select Sales or Non-sales</NativeSelectOption>
            {(['SALES', 'NON_SALES'] as const).map(key => <NativeSelectOption key={key} value={key}>{SALES_CLASSIFICATION[key]}</NativeSelectOption>)}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">Used for dedicated HR and payroll reports.</p>
        </div>
        <div className="space-y-1.5">
          <Label>Employee code</Label>
          {/* the next of the company's series, given when joining is completed */}
          <p className="flex h-9 items-center rounded-xl bg-surface-2/80 px-3 text-sm tabular-nums">
            {checklist.data?.nextEmployeeCode ?? <span className="text-muted-foreground">No code series - see the checklist</span>}
          </p>
          <p className="text-xs text-muted-foreground">The next code of {candidate.company.code}&apos;s series.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="join-date">Date of joining *</Label>
          <Input id="join-date" disabled={!today} type="date" value={dateOfJoining} max={today} onChange={(e) => setDateOfJoining(e.target.value)} />
          {checklist.data && <p className="text-xs text-muted-foreground">
            {checklist.data.siteName ?? 'No work location'} · {checklist.data.timezone} · {checklist.data.radiusMeters ? `Mobile punches within ${checklist.data.radiusMeters} m` : 'Mobile punches off'}
          </p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="join-email">Work e-mail</Label>
          <Input id="join-email" type="email" value={workEmail} onChange={(e) => typeWorkEmail(e.target.value)} placeholder="optional" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="join-manager">Reporting manager</Label>
          {candidate.approvedPosition ? <Input id="join-manager" readOnly value={`${approvedManager?.name ?? 'Approved manager'} · ${managerCode}`} className="bg-surface-2/80" /> : <EmployeePicker id="join-manager" value={managerCode} initial={approvedManager ? { employeeCode: approvedManager.code, name: approvedManager.name } : null} onChange={(picked) => setManagerCode(picked?.employeeCode ?? '')} />}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="join-hod" className="flex items-center gap-1">
            HOD
            <InfoTip label="Who the new employee's HOD is">
              The HOD named for this hire - on the hiring review, else on the approved vacancy - becomes the employee&apos;s HOD when that person
              heads a department now. Otherwise it is the head of the employee&apos;s own department. Change it later on the profile (Change HOD).
            </InfoTip>
          </Label>
          {checklist.isPending ? (
            <Skeleton className="h-9 w-full rounded-xl" />
          ) : (
            <Input
              id="join-hod"
              readOnly
              className="bg-surface-2/80"
              value={checklist.data?.hod ? `${checklist.data.hod.name} · ${checklist.data.hod.employeeCode}${checklist.data.hod.fromHiring ? ' · named in hiring' : ''}` : 'None - nobody heads the department'}
            />
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="join-holidays">Holiday list</Label>
          <NativeSelect id="join-holidays" className="w-full" value={holidayListId} disabled={holidayLists.isPending} onChange={(e) => setListPicked(e.target.value)}>
            <NativeSelectOption value="">{holidayLists.isPending ? 'Loading…' : 'No holiday list'}</NativeSelectOption>
            {usableLists.map((l) => (
              <NativeSelectOption key={l.id} value={String(l.id)}>
                {l.name}
                {l.id === plantDefault?.id ? ` (${candidate.plant.plantCode}'s default)` : ''}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <p className={cn('text-xs', holidayListId ? 'text-muted-foreground' : 'text-warning-ink')}>
            {holidayListId ? 'From the date of joining - HR can change it later on Attendance setup > Schedules.' : 'No holidays until HR gives a list.'}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="join-appointment" className="flex items-center gap-1.5">
            Appointment letter
            <InfoTip label="About the appointment letter">Issued and e-mailed on joining from the template chosen here. It is pre-selected from the offer: a trainee letter for a trainee, a percentage letter when the confirmed pay is above the joining pay, else a full one.</InfoTip>
          </Label>
          <NativeSelect id="join-appointment" className="w-full" value={appointmentValue} disabled={appointment.isPending} onChange={(e) => setAppointmentPicked(e.target.value)}>
            <NativeSelectOption value="later">{appointment.isPending ? 'Loading…' : 'Issue later from the profile'}</NativeSelectOption>
            {(appointment.data?.templates ?? []).map((t) => (
              <NativeSelectOption key={t.id} value={String(t.id)} disabled={!t.ready}>
                {t.name}
                {t.ready ? '' : ' - not ready (header or stamp + signature missing)'}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {appointmentValue === 'later' && !appointment.isPending && <p className="text-xs text-warning-ink">No appointment letter goes out on joining.</p>}
        </div>
        {trainee && (
          <div className="space-y-1.5">
            <Label htmlFor="join-training" className="flex items-center gap-1.5">
              Training ends
              <InfoTip label="About the training end">
                Suggested from the offer: {candidate.trainingMonths} months from the date of joining. It is the planned end - the move
                into probation is a training review's decision.
              </InfoTip>
            </Label>
            <Input id="join-training" type="date" value={trainingEndDate} onChange={(e) => setTrainingTyped(e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="join-probation" className="flex items-center gap-1.5">
            Probation ends
            {candidate.probationMonths ? (
              <InfoTip label="About the probation end">
                Suggested from the offer: {candidate.probationMonths} months from {trainee ? 'the day after the training ends' : 'the date of joining'}.
              </InfoTip>
            ) : null}
          </Label>
          <Input id="join-probation" type="date" value={probationEndDate} onChange={(e) => setProbationTyped(e.target.value)} />
        </div>
      </section>

      {/* no task for this joining type: HR says so before the joining can be completed (the user, 2026-11-20) */}
      {taskTypes.isSuccess && tasks.length === 0 && (
        <section className="space-y-2 rounded-2xl bg-warning/15 px-4 py-3 text-sm text-warning-ink">
          <p className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              No joining tasks are set up{taskTypes.data.length ? ' for this joining type' : ''} - nobody (IT, Admin...) will be given work for this
              employee. Add them on{' '}
              <Link to="/manage/joining-tasks" className="underline underline-offset-2">
                Joining checklist &gt; Task types
              </Link>
              , or confirm:
            </span>
          </p>
          <label className="flex items-center gap-2 pl-6 font-medium text-foreground">
            <Checkbox checked={noTasks} onCheckedChange={(checked) => setNoTasks(checked === true)} />
            No joining tasks for this employee
          </label>
        </section>
      )}

      {/* who does each joining task - someone of its team (role) covering this employee; every task needs one */}
      {tasks.length > 0 && (
        <section className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-medium">
            <ListChecks className="size-4" /> Joining tasks
          </p>
          <p className="text-xs text-muted-foreground">
            Untick a task this employee does not need; give each ticked task to someone of its team - they see it on their Joining checklist page.
            {tasks.length > 0 && skipped.size === tasks.length && ' No task will be made for this employee.'}
          </p>
          <ul className="space-y-1.5">
            {tasks.map((t) => {
              const people = peopleFor(t)
              const off = skipped.has(t.id)
              return (
                <li
                  key={t.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 text-sm',
                    off ? 'bg-surface-2/40 text-muted-foreground' : personOf(t) ? 'bg-surface-2/70' : 'bg-warning/15',
                  )}
                >
                  <label className="flex items-center gap-2">
                    <Checkbox checked={!off} onCheckedChange={() => toggleTask(t.id)} aria-label={`${t.name} - needed for this employee`} />
                    <span className={cn(off && 'line-through')}>
                      {t.name}{' '}
                      <span className="text-xs text-muted-foreground">
                        · {t.team}
                        {kindHint(t) && ` · ${kindHint(t)}`}
                      </span>
                    </span>
                  </label>
                  {off ? (
                    <span className="text-xs">Not needed</span>
                  ) : teams.isSuccess && !people.length ? (
                    <span className="text-xs text-negative-ink">
                      {t.kind === 'ASSET' && teams.data?.find((team) => team.id === t.role.id)?.people.length
                        ? `Nobody with the "${t.team}" role has IT & workplace assets: Edit covering this employee (Roles & access)`
                        : `Nobody with the "${t.team}" role covers this employee (Roles & access)`}
                    </span>
                  ) : (
                    <NativeSelect
                      aria-label={`Who does: ${t.name}`}
                      className="[&_select]:h-8 [&_select]:rounded-xl [&_select]:text-xs"
                      value={personOf(t)}
                      disabled={teams.isPending}
                      onChange={(e) => setPicked((current) => ({ ...current, [t.id]: e.target.value }))}
                    >
                      <NativeSelectOption value="">Pick who does it…</NativeSelectOption>
                      {people.map((p) => (
                        <NativeSelectOption key={p.employeeCode} value={p.employeeCode}>
                          {p.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <FormError error={complete.error ?? taskTypes.error ?? teams.error ?? holidayLists.error} />
    </FormDrawer>
  )
}
