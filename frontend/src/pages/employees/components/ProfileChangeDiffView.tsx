import { ArrowRight, Lock, ShieldCheck, Users } from 'lucide-react'
import { Pill, type Tone } from '@/components/Pill'
import type { client } from '@/lib/orpc'
import { cn, formatDate } from '@/lib/utils'
import { FAMILY_RELATIONSHIP, GENDER, NOMINATION_SCHEME } from './labels'

export type ProfileChangeDetail = Awaited<ReturnType<typeof client.employees.profileRequests.get>>

const DIFF_TONE: Record<'ADDED' | 'REMOVED' | 'UPDATED' | 'UNCHANGED', { pill: Tone; label: string; border: string; bg: string }> = {
  ADDED: { pill: 'positive', label: 'Added', border: 'border-positive/35', bg: 'bg-positive/[0.06]' },
  REMOVED: { pill: 'negative', label: 'Removed', border: 'border-destructive/30', bg: 'bg-destructive/[0.04]' },
  UPDATED: { pill: 'gold', label: 'Updated', border: 'border-gold/45', bg: 'bg-gold-soft/35' },
  UNCHANGED: { pill: 'neutral', label: 'Unchanged', border: 'border-border/70', bg: 'bg-surface-2/40' },
}

const formatIsoDay = (iso: string) => {
  const date = new Date(iso.includes('T') ? iso : `${iso}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) ? iso : formatDate(date)
}

function FamilySnapshotFacts({
  member,
  muted = false,
}: {
  member: NonNullable<NonNullable<ProfileChangeDetail['familyDiff']>['items'][number]['proposed']>
  muted?: boolean
}) {
  const details = [
    member.gender && GENDER[member.gender],
    member.dateOfBirth && `born ${formatIsoDay(member.dateOfBirth)}`,
    member.aadhaarLast4 && `Aadhaar •••• •••• ${member.aadhaarLast4}`,
    member.livesWithEmployee === true
      ? 'Lives with employee'
      : member.livesWithEmployee === false
        ? `Lives in ${[member.residenceTown, member.residenceState].filter(Boolean).join(', ') || '—'}`
        : null,
    member.preExistingDisease && `Pre-existing: ${member.preExistingDisease}`,
  ].filter(Boolean)

  if (details.length === 0) return null
  return (
    <div className={cn('mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs', muted ? 'text-muted-foreground/80 line-through' : 'text-muted-foreground')}>
      {details.map((text, idx) => (
        <span key={idx}>{text}</span>
      ))}
    </div>
  )
}

function NomineeSnapshotFacts({
  nominee,
  muted = false,
}: {
  nominee: NonNullable<NonNullable<ProfileChangeDetail['nomineeDiff']>['nomineeItems'][number]['proposed']>
  muted?: boolean
}) {
  const details = [
    nominee.relationship,
    nominee.sharePercent != null && `Share ${nominee.sharePercent}%`,
    nominee.dateOfBirth && `born ${formatIsoDay(nominee.dateOfBirth)}`,
    nominee.address,
    nominee.guardianName && `Guardian: ${nominee.guardianName}${nominee.guardianAddress ? ` (${nominee.guardianAddress})` : ''}`,
  ].filter(Boolean)

  if (details.length === 0) return null
  return (
    <div className={cn('mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs', muted ? 'text-muted-foreground/80 line-through' : 'text-muted-foreground')}>
      {details.map((text, idx) => (
        <span key={idx}>{text}</span>
      ))}
    </div>
  )
}

function FieldChangeTable({ changes }: { changes: { field: string; label: string; before: string | null; after: string | null }[] }) {
  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-border/60 bg-card/80">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-border/60 bg-surface-2/60 text-muted-foreground">
            <th className="px-2.5 py-1.5 font-medium">Field</th>
            <th className="px-2.5 py-1.5 font-medium">Before</th>
            <th className="px-2.5 py-1.5 font-medium">Proposed</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {changes.map((c) => {
            const isDateField = c.field === 'dateOfBirth' || c.field === 'gratuityHusbandExcludedOn'
            const fmt = (val: string | null) => (val ? (isDateField ? formatIsoDay(val) : val) : '—')
            return (
              <tr key={c.field}>
                <td className="px-2.5 py-1.5 font-medium text-foreground">{c.label}</td>
                <td className="px-2.5 py-1.5 text-muted-foreground">{fmt(c.before)}</td>
                <td className="px-2.5 py-1.5 font-medium text-foreground">
                  <span className="inline-flex items-center gap-1">
                    <ArrowRight aria-hidden className="size-3 shrink-0 text-gold" />
                    <span>{fmt(c.after)}</span>
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function ProfileChangeDiffView({
  request,
  showReason = true,
  compact = false,
}: {
  request: ProfileChangeDetail
  showReason?: boolean
  compact?: boolean
}) {
  const familyChanged = request.familyDiff?.items.filter((i) => i.kind !== 'UNCHANGED') ?? []
  const familyUnchangedCount = (request.familyDiff?.items.length ?? 0) - familyChanged.length
  const nomineeChanged = request.nomineeDiff?.nomineeItems.filter((i) => i.kind !== 'UNCHANGED') ?? []
  const nomineeUnchangedCount = (request.nomineeDiff?.nomineeItems.length ?? 0) - nomineeChanged.length
  const gratuityChanges = request.nomineeDiff?.gratuityChanges ?? []

  return (
    <div className="space-y-3">
      {showReason && (
        <p className="rounded-xl bg-surface-2/60 px-3 py-2 text-sm text-foreground">
          <span className="font-medium text-muted-foreground">Reason: </span>
          {request.reason}
        </p>
      )}

      {request.diffLocked ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-border/70 bg-surface-2/60 px-3.5 py-3 text-sm text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium text-foreground">Details protected by access rules</p>
            <p className="mt-0.5 text-xs">
              Viewing the proposed family or nominee snapshot requires <span className="font-medium">Employees: View</span> and{' '}
              <span className="font-medium">Personal details: View</span> covering this employee.
            </p>
          </div>
        </div>
      ) : request.section === 'FAMILY' && request.familyDiff ? (
        <section className="space-y-2.5">
          {!compact && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                <Users className="size-3.5" /> Family details changes
              </h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {request.familyDiff.beforeCount} → {request.familyDiff.proposedCount} members
              </span>
            </div>
          )}
          {familyChanged.length === 0 ? (
            <p className="rounded-xl bg-surface-2/50 px-3 py-2 text-xs text-muted-foreground">No field differences found.</p>
          ) : (
            <div className="space-y-2">
              {familyChanged.map((item, idx) => {
                const style = DIFF_TONE[item.kind]
                return (
                  <div key={`${item.name}-${idx}`} className={cn('rounded-2xl border px-3.5 py-2.5', style.border, style.bg)}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className={cn('text-sm font-semibold', item.kind === 'REMOVED' && 'line-through text-muted-foreground')}>{item.name}</span>
                        <span className="rounded-full bg-card px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border/70">
                          {FAMILY_RELATIONSHIP[item.relationship]}
                        </span>
                      </div>
                      <Pill tone={style.pill}>{style.label}</Pill>
                    </div>
                    {item.kind === 'ADDED' && item.proposed && <FamilySnapshotFacts member={item.proposed} />}
                    {item.kind === 'REMOVED' && item.before && <FamilySnapshotFacts member={item.before} muted />}
                    {item.kind === 'UPDATED' && item.changes.length > 0 && <FieldChangeTable changes={item.changes} />}
                  </div>
                )
              })}
            </div>
          )}
          {familyUnchangedCount > 0 && (
            <p className="text-xs text-muted-foreground tabular-nums">
              + {familyUnchangedCount} unchanged family {familyUnchangedCount === 1 ? 'member' : 'members'} preserved as saved (masked Aadhaar kept encrypted).
            </p>
          )}
        </section>
      ) : request.nomineeDiff ? (
        <section className="space-y-2.5">
          {!compact && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                <ShieldCheck className="size-3.5" /> Nominees &amp; Form F changes
              </h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {request.nomineeDiff.beforeCount} → {request.nomineeDiff.proposedCount} nominees
              </span>
            </div>
          )}
          <div className="space-y-2">
            {nomineeChanged.map((item, idx) => {
              const style = DIFF_TONE[item.kind]
              return (
                <div key={`${item.scheme}-${item.name}-${idx}`} className={cn('rounded-2xl border px-3.5 py-2.5', style.border, style.bg)}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className={cn('text-sm font-semibold', item.kind === 'REMOVED' && 'line-through text-muted-foreground')}>{item.name}</span>
                      <span className="rounded-full bg-card px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border/70">
                        {NOMINATION_SCHEME[item.scheme]}
                      </span>
                    </div>
                    <Pill tone={style.pill}>{style.label}</Pill>
                  </div>
                  {item.kind === 'ADDED' && item.proposed && <NomineeSnapshotFacts nominee={item.proposed} />}
                  {item.kind === 'REMOVED' && item.before && <NomineeSnapshotFacts nominee={item.before} muted />}
                  {item.kind === 'UPDATED' && item.changes.length > 0 && <FieldChangeTable changes={item.changes} />}
                </div>
              )
            })}
          </div>
          {gratuityChanges.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">Gratuity Form F declarations</p>
              <FieldChangeTable changes={gratuityChanges} />
            </div>
          )}
          {nomineeUnchangedCount > 0 && (
            <p className="text-xs text-muted-foreground tabular-nums">
              + {nomineeUnchangedCount} unchanged {nomineeUnchangedCount === 1 ? 'nominee' : 'nominees'} kept as saved.
            </p>
          )}
        </section>
      ) : null}
    </div>
  )
}
