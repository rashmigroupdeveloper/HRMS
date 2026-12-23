import { useQuery } from '@tanstack/react-query'
import { AtSign, BriefcaseBusiness, CalendarClock, Mail, Phone, Smartphone, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useAccess } from '@/hooks/useAccess'
import { type client, orpc } from '@/lib/orpc'
import { cn, costCentreLabel, formatDate, formatLastDay, formatMoment, noticeText, relativeDay } from '@/lib/utils'
import { EMPLOYMENT_TYPE, JOINING_TYPE, WORKFORCE, SALES_CLASSIFICATION } from '@/lib/choices'
import { HodPlacesDrawer } from '@/pages/organization/components/HodDialogs'
import { HodChoiceDialog } from './HodChoiceDialog'
import { InfoCard, Lines, type LineRow } from './ProfileCards'
import { HolidayListValueSkeleton } from './skeletons/employees/EmployeeProfileSkeleton'

// The profile's Job tab (redesigned 2026-11-17, compact): the position as label-value rows in two columns, the contact
// lines beside it, and the dates as a timeline (joined -> probation ends -> confirmed -> contract ends / left) whose
// gold line fills up to today, with the notice period.

type Employee = Awaited<ReturnType<typeof client.employees.getByCode>>

export function JobOverview({ employee: e, self }: { employee: Employee; self: boolean }) {
  const { covers } = useAccess()
  const [configuringHod, setConfiguringHod] = useState(false)
  const [choosingHod, setChoosingHod] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const manager = e.reportingManager
  const functional = e.functionalManager
  // their HOD: the one HR chose for them while that person heads a department (the user, 2026-12-23), else the head of
  // their working OUMIS or legal plant + department (BACKLOG 3e) - none when nobody heads it (HR approves)
  const hod = e.hod
  const headsOwnPlace = !!hod?.holder && hod.holder.employeeCode === e.employeeCode
  const hodWhere = e.oumis
    ? { companyId: e.oumis.company.id, plantId: e.oumis.plant.id, departmentId: e.oumis.department.id }
    : { companyId: e.company.id, plantId: e.plant.id, departmentId: e.department?.id ?? null }
  const canConfigureHod = !self && !!hod && covers('HOD_APPOINTMENTS', 'WRITE', hodWhere)
  // choosing an employee's HOD: Employee · Directory & job Edit covering where they are (legally), never one's own
  const canChooseHod = !self && !!hod && e.status !== 'EXITED' && covers('EMPLOYEES', 'WRITE', { companyId: e.company.id, plantId: e.plant.id, departmentId: e.department?.id ?? null })
  // the holiday list they follow (the user, 2026-11-25 - its name only; HR changes it on Attendance setup > Schedules)
  const holidayList = useQuery({
    ...orpc.attendance.holidayLists.ofEmployee.queryOptions({ input: { employeeCode: e.employeeCode } }),
    enabled: self || e.legalView,
  })
  const placement: LineRow[] = [
    ['Employee code', <span key="code" className="tabular-nums">{e.employeeCode}</span>],
    ['Company', `${e.company.name} (${e.company.code})`],
    ['Plant', `${e.plant.plantCode} · ${e.plant.name}`],
    ['Work location', e.workLocation && `${e.workLocation.name} (${e.workLocation.countryCode})`],
    ['Region', e.workLocation?.region?.name],
    ['Location address', e.workLocation?.address && [e.workLocation.address, e.workLocation.postalCode].filter(Boolean).join(' - ')],
    ['Department', e.department?.name],
    ['Designation', e.designation?.name],
    ['Grade', e.grade?.name],
    ['Position', e.position?.name],
    ['Cost centre', e.costCenter && costCentreLabel(e.costCenter)],
    ['OUMIS (working)', e.oumis && `${e.oumis.company.code} · ${e.oumis.plant.plantCode} ${e.oumis.plant.name} · ${e.oumis.department.name}`],
    ...(self || e.legalView
      ? ([
          [
            'Holiday list',
            holidayList.isPending ? (
              <HolidayListValueSkeleton key="holidays" />
            ) : (
              (holidayList.data?.holidayList?.name ?? (holidayList.data ? <span key="holidays" className="font-normal text-muted-foreground">None - no holidays</span> : null))
            ),
          ],
        ] satisfies LineRow[])
      : []),
    [
      'Reports to',
      manager &&
        (self ? (
          <Link key="manager" className="underline decoration-gold underline-offset-4" to={'/ess/employees?' + new URLSearchParams({ view: 'chart', code: manager.employeeCode })}>{manager.name}</Link>
        ) : (
          <Link key="manager" to={`/manage/employees/${manager.employeeCode}`} className="underline-offset-4 hover:underline">
            {manager.name} <span className="font-normal text-muted-foreground">{manager.employeeCode}</span>
          </Link>
        )),
    ],
    [
      'Functional manager',
      functional &&
        (self ? (
          <Link key="functional" className="underline decoration-gold underline-offset-4" to={'/ess/employees?' + new URLSearchParams({ view: 'chart', code: functional.employeeCode })}>{functional.name}</Link>
        ) : (
          <Link key="functional" to={`/manage/employees/${functional.employeeCode}`} className="underline-offset-4 hover:underline">
            {functional.name} <span className="font-normal text-muted-foreground">{functional.employeeCode}</span>
          </Link>
        )),
    ],
    [
      'HOD',
      // who heads it now (until a planned end) and who is appointed next
      <span key="hod">
        {!hod?.holder ? (
          'None yet - HR approves'
        ) : headsOwnPlace ? (
          `${self ? 'You head' : 'Heads'} ${hod.department} here`
        ) : (
          <>
            {hod.holder.name} <span className="font-normal text-muted-foreground">{hod.holder.employeeCode}</span>
          </>
        )}
        {hod?.holder?.until && <span className="font-normal text-muted-foreground"> · until {formatLastDay(hod.holder.until, true)}</span>}
        {hod?.chosen && (
          <span className="block text-xs font-normal text-muted-foreground">
            Chosen for {self ? 'you' : 'them'} · department&apos;s HOD: {hod.departmentHod?.name ?? 'none'}
          </span>
        )}
        {hod?.lapsedChoice && (
          <span className="block text-xs font-normal text-warning-ink">
            {hod.lapsedChoice.name} was chosen as HOD but heads no department now
          </span>
        )}
        {hod?.next && !hod.chosen && (
          <span className="block text-xs font-normal text-muted-foreground">
            Next: {hod.next.employeeCode === e.employeeCode ? (self ? 'you' : 'themselves') : hod.next.name} from{' '}
            {formatMoment(hod.next.from, true)}
          </span>
        )}
        {canChooseHod && (
          <button
            type="button"
            onClick={() => setChoosingHod(true)}
            className="ml-2 inline-flex rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            Change HOD
          </button>
        )}
        {canConfigureHod && hod && (
          <button
            type="button"
            onClick={() => setConfiguringHod(true)}
            className="ml-2 inline-flex rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            Configure
          </button>
        )}
      </span>,
    ],
    ['Joining type', JOINING_TYPE[e.joiningType]],
    ['Employment type', EMPLOYMENT_TYPE[e.employmentType]],
    ['Workforce', WORKFORCE[e.workforceCategory]],
    ['Sales classification', SALES_CLASSIFICATION[e.salesClassification ?? 'NONE']],
  ]
  const populated = placement.filter(([, value]) => value !== null && value !== undefined && value !== '')
  const missing = placement.length - populated.length
  return (
    <div className={cn('grid gap-4 lg:grid-cols-5', self && 'profile-job')}>
      <InfoCard icon={BriefcaseBusiness} title="Job & placement" className="lg:col-span-3"
        aside={self && missing > 0 && (
          <button type="button" className="profile-fields" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Hide empty fields' : 'All fields'}
          </button>
        )}>
        <Lines columns={2} rows={self && !showAll ? populated : placement} />
      </InfoCard>

      <InfoCard icon={Mail} title="Contact" className="lg:col-span-2">
          <ul className="space-y-1">
            <ContactLine self={self} icon={Mail} label="Work e-mail" value={e.workEmail} />
            <ContactLine self={self} icon={AtSign} label="Personal e-mail" value={e.personalEmail} />
            <ContactLine self={self} icon={Phone} label="Mobile" value={e.mobile} />
            <ContactLine self={self} icon={Smartphone} label="Alternate mobile" value={e.alternateMobile} />
          </ul>
        </InfoCard>

      <InfoCard
        icon={CalendarClock}
        title="Dates and terms"
        className="lg:col-span-5"
        aside={
          <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs text-muted-foreground">
            Notice period: <span className="font-medium text-foreground">{notice(e.noticeMonthsProbation, e.noticeMonthsConfirmed)}</span>
          </span>
        }
      >
        <Timeline steps={milestones(e)} />
      </InfoCard>
      {choosingHod && hod && (
        <HodChoiceDialog
          people={[{ employeeCode: e.employeeCode, name: [e.firstName, e.lastName].filter(Boolean).join(' ') }]}
          stored={hod.chosen ? 'CHOSEN' : hod.lapsedChoice ? 'LAPSED' : 'NONE'}
          chosen={hod.chosen && hod.holder ? { employeeCode: hod.holder.employeeCode, name: hod.holder.name } : null}
          departmentHod={hod.departmentHod?.name ?? null}
          onClose={() => setChoosingHod(false)}
        />
      )}
      {configuringHod && hod && (
        <HodPlacesDrawer preselect={[hod.postId]} focusPlantId={hodWhere.plantId} onClose={() => setConfiguringHod(false)} />
      )}
    </div>
  )
}

function ContactLine({ self, icon: Icon, label, value }: { self: boolean; icon: LucideIcon; label: string; value: string | null }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl px-1 py-1.5">
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground">
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        {self && value ? (
          <a className="text-sm font-medium [overflow-wrap:anywhere] hover:underline" href={(value.includes('@') ? 'mailto:' : 'tel:') + value}>{value}</a>
        ) : <p className={cn('truncate text-sm', value ? 'font-medium' : 'text-muted-foreground')}>{value ?? 'Not given'}</p>}
      </div>
    </li>
  )
}

type Step = { label: string; date: Date | null; pending?: string }
type Dates = Pick<Employee, 'dateOfJoining' | 'probationEndDate' | 'confirmationDate' | 'contractEndDate' | 'dateOfLeaving'>

// The milestones as a timeline - for the Pay & career page's charcoal header (`dark`)
export function EmploymentTimeline({ employee, dark }: { employee: Dates; dark?: boolean }) {
  return <Timeline steps={milestones(employee)} dark={dark} />
}

// The notice period in words ("1 month in probation · 3 months after")
export function NoticePeriod({ probation, confirmed }: { probation: string | null; confirmed: string | null }) {
  return <>{notice(probation, confirmed)}</>
}

// The milestones of an employment: joined -> probation ends -> confirmed -> contract ends / left (also the Pay & career
// page's header, 2026-11-21)
function milestones(e: Dates): Step[] {
  return [
    { label: 'Joined', date: e.dateOfJoining },
    ...(e.probationEndDate ? [{ label: 'Probation ends', date: e.probationEndDate }] : []),
    // "not yet" only means something when there is a probation to finish
    ...(e.confirmationDate || e.probationEndDate ? [{ label: 'Confirmed', date: e.confirmationDate, pending: 'Not yet' }] : []),
    ...(e.contractEndDate ? [{ label: 'Contract ends', date: e.contractEndDate }] : []),
    ...(e.dateOfLeaving ? [{ label: 'Left', date: e.dateOfLeaving }] : []),
  ]
}

// The milestones left to right (top to bottom on a phone): a filled dot once the day has come, the line between two
// dates filled as far as today. `dark`: on a charcoal header (the Pay & career page, 2026-11-21)
function Timeline({ steps, dark = false }: { steps: Step[]; dark?: boolean }) {
  // today, read once when the tab opens
  const [now] = useState(() => Date.now())
  const time = (d: Date | null) => (d ? new Date(d).getTime() : null)
  return (
    <ol className="grid gap-x-3 gap-y-4 pt-1 sm:auto-cols-fr sm:grid-flow-col">
      {steps.map((step, i) => {
        const at = time(step.date)
        const reached = at !== null && at <= now
        const next = steps[i + 1]
        const nextAt = next ? time(next.date) : null
        // how much of the line to the next step is behind us
        const fill = at === null || !next ? 0 : nextAt === null ? (reached ? 0.5 : 0) : Math.min(1, Math.max(0, (now - at) / Math.max(1, nextAt - at)))
        return (
          <li key={step.label} className="flex gap-3 sm:block">
            <div className="flex flex-col items-center sm:flex-row">
              <span
                aria-hidden
                className={cn(
                  'size-3 shrink-0 rounded-full border-2',
                  reached ? 'border-gold bg-gold' : dark ? 'border-hero-foreground/30 bg-hero' : 'border-border bg-card',
                  at === null && 'border-dashed',
                )}
              />
              {next && (
                <span aria-hidden className={cn('relative my-1 w-0.5 flex-1 overflow-hidden rounded-full sm:mx-1.5 sm:my-0 sm:h-0.5 sm:w-auto', dark ? 'bg-hero-foreground/15' : 'bg-border')}>
                  <Fill fraction={fill} />
                </span>
              )}
            </div>
            <div className="min-w-0 pb-1 sm:pt-2">
              <p className={cn('text-xs', dark ? 'text-hero-foreground/60' : 'text-muted-foreground')}>{step.label}</p>
              <p className={cn('text-sm', at === null ? (dark ? 'text-hero-foreground/60' : 'text-muted-foreground') : 'font-medium')}>
                {step.date ? formatDate(step.date) : (step.pending ?? '—')}
              </p>
              {at !== null && <p className={cn('text-xs', dark ? 'text-hero-foreground/60' : 'text-muted-foreground')}>{relativeDay(at, now)}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

// The filled part of a timeline line: down on a phone (height), across from sm (width)
function Fill({ fraction }: { fraction: number }) {
  const percent = `${Math.round(fraction * 100)}%`
  return (
    <>
      <span className="absolute inset-x-0 top-0 bg-gold sm:hidden" style={{ height: percent }} />
      <span className="absolute inset-y-0 left-0 hidden bg-gold sm:block" style={{ width: percent }} />
    </>
  )
}

// "1 month in probation · 30 days after" - months or days (2026-12-22)
function notice(probation: string | null, confirmed: string | null) {
  if (probation === null && confirmed === null) return 'not set'
  if (probation !== null && noticeText(probation) === noticeText(confirmed)) return noticeText(probation)
  return [probation !== null && `${noticeText(probation)} in probation`, confirmed !== null && `${noticeText(confirmed)} after`].filter(Boolean).join(' · ')
}
