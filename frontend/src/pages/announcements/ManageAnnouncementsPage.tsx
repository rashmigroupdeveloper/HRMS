import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Factory, Globe, Pencil, Plus, Undo2, Users } from 'lucide-react'
import { useState } from 'react'
import { AnnouncementFiles } from '@/components/AnnouncementFiles'
import { DayBlock, Poster } from '@/components/AnnouncementParts'
import { AnnouncementText } from '@/components/AnnouncementText'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { ManageAnnouncementsSkeleton } from '@/components/skeletons/announcements/ManageAnnouncementsSkeleton'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { formatDateTime } from '@/lib/utils'
import { ANNOUNCEMENTS_TITLE, STATUS, audienceText, shownDays, type AnnouncementStatus, type ManagedAnnouncement } from './announcement-labels'
import { AnnouncementDrawer } from './components/AnnouncementDrawer'

// The role portal's announcements (the user, 2026-12-16): every announcement the active role's Announcements View covers
// in full, by status; posting, changing and withdrawing with Edit over the whole audience (the backend checks each).
type Filter = 'ALL' | AnnouncementStatus
// the filter chips, in this order (they stay usable while the list loads)
const ANNOUNCEMENT_FILTERS: { value: Filter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'SHOWING', label: STATUS.SHOWING[0] },
  { value: 'UPCOMING', label: STATUS.UPCOMING[0] },
  { value: 'ENDED', label: STATUS.ENDED[0] },
  { value: 'WITHDRAWN', label: STATUS.WITHDRAWN[0] },
]

export function ManageAnnouncementsPage() {
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const list = useQuery(orpc.announcements.list.queryOptions())
  const [filter, setFilter] = useState<Filter>('ALL')
  const [editing, setEditing] = useState<ManagedAnnouncement | 'new' | null>(null)
  const [withdrawing, setWithdrawing] = useState<ManagedAnnouncement | null>(null)
  const withdraw = useMutation(
    orpc.announcements.withdraw.mutationOptions({
      onSuccess: () => {
        setWithdrawing(null)
        void queryClient.invalidateQueries({ queryKey: orpc.announcements.key() })
      },
    }),
  )
  const count = (value: Filter) => list.data?.filter((a) => value === 'ALL' || a.status === value).length
  const shown = list.data?.filter((a) => filter === 'ALL' || a.status === filter) ?? []

  return (
    <div className="space-y-4">
      <header className="flex min-h-12 flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div className="flex items-center gap-1">
          <h1 className="page-title">{ANNOUNCEMENTS_TITLE}</h1>
          <InfoTip label="How announcements work">
            A notice for the whole group, a company, a plant or a department. Employees see it on their self-service home and Announcements page from its
            first day to its last. You post and change only for places your active role&apos;s Announcements access covers in full; a withdrawn one stays
            listed here.
          </InfoTip>
        </div>
        {can('ANNOUNCEMENTS', 'WRITE') && (
          <Button variant="gold" className="min-h-10 rounded-full" onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            New announcement
          </Button>
        )}
      </header>
      <SegmentedControl
        label="Show"
        value={filter}
        onChange={setFilter}
        options={ANNOUNCEMENT_FILTERS.map((f) => ({ value: f.value, label: count(f.value) === undefined ? f.label : `${f.label} ${count(f.value)}` }))}
      />
      <FormError error={list.error} />
      {list.isPending ? (
        <ManageAnnouncementsSkeleton label="Loading announcements" />
      ) : (
        list.data &&
        (shown.length === 0 ? (
          <EmptyState title={filter === 'ALL' ? 'No announcements yet' : `No ${STATUS[filter][0].toLowerCase()} announcements`} />
        ) : (
          <ul className="space-y-2">
            {shown.map((a) => (
              <Row key={a.id} announcement={a} onChange={() => setEditing(a)} onWithdraw={() => setWithdrawing(a)} />
            ))}
          </ul>
        ))
      )}
      {editing && <AnnouncementDrawer announcement={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {withdrawing && (
        <ConfirmDialog
          title="Withdraw this announcement?"
          description={`"${withdrawing.title}" stops showing to employees at once. It stays listed here as withdrawn and cannot be changed again.`}
          confirm="Withdraw"
          pending={withdraw.isPending}
          feedback={<FormError error={withdraw.error} />}
          onConfirm={() => withdraw.mutate({ id: withdrawing.id, expectedUpdatedAt: withdrawing.updatedAt })}
          onClose={() => {
            setWithdrawing(null)
            withdraw.reset()
          }}
        />
      )}
    </div>
  )
}

type AudienceItem = ManagedAnnouncement['audience'][number]
// the narrowest level a row names: the whole group, a company, a plant or a department
const audienceIcon = (row: AudienceItem) => (row.department ? Users : row.plant ? Factory : row.companyId !== null ? Building2 : Globe)

function Row({ announcement: a, onChange, onWithdraw }: { announcement: ManagedAnnouncement; onChange: () => void; onWithdraw: () => void }) {
  const [open, setOpen] = useState(false)
  const [label, tone] = STATUS[a.status]
  const over = a.status === 'ENDED' || a.status === 'WITHDRAWN'
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 surface-card p-4 shadow-card sm:p-5">
      <DayBlock date={a.showFrom} tone={a.status === 'SHOWING' ? 'gold' : 'light'} className={over ? 'opacity-60' : undefined} />
      <div className="min-w-0 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-lg leading-snug tracking-tight">{a.title}</h2>
              <Pill tone={tone}>{label}</Pill>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {shownDays(a.showFrom, a.showUntil)}
              {a.files.length > 0 && ` · ${a.files.length} ${a.files.length === 1 ? 'file' : 'files'}`}
            </p>
          </div>
          {a.canChange && (
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" variant="secondary" className="h-9 rounded-full px-3.5" onClick={onChange}>
                <Pencil aria-hidden />
                Change
              </Button>
              <Button size="sm" variant="ghost" className="h-9 rounded-full px-3 text-negative-ink hover:text-negative-ink" onClick={onWithdraw}>
                <Undo2 aria-hidden />
                Withdraw
              </Button>
            </div>
          )}
        </div>
        <ul aria-label="Who it is for" className="flex flex-wrap gap-1.5">
          {a.audience.map((row, i) => {
            const Icon = audienceIcon(row)
            return (
              <li key={i} className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-xs">
                <Icon aria-hidden className="size-3.5 text-muted-foreground" />
                {audienceText(row)}
              </li>
            )
          })}
        </ul>
        <AnnouncementText text={a.body} className={open ? 'text-foreground/85' : 'line-clamp-2 text-foreground/85'} />
        {open && <AnnouncementFiles files={a.files} />}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
          <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
            {a.postedBy && <Poster name={a.postedBy.name} className="text-foreground" />}
            <span>· posted {formatDateTime(a.postedAt)}</span>
            {a.withdrawnAt && <span className="text-negative-ink">· withdrawn by {a.withdrawnBy?.name}, {formatDateTime(a.withdrawnAt)}</span>}
          </p>
          <Button size="sm" variant="ghost" className="h-9 rounded-full text-xs" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Show less' : a.files.length ? 'Show all and the files' : 'Show all'}
          </Button>
        </div>
      </div>
    </li>
  )
}
