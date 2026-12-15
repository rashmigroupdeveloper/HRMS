import { useQueryClient } from '@tanstack/react-query'
import { FileText, Image, Paperclip, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { FormError } from '@/components/FormError'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { FILE_TYPES, MAX_FILE_BYTES, MAX_FILES, fileSize, type AnnouncementFile, type AudienceRow, type ManagedAnnouncement } from '../announcement-labels'
import { AudienceRows } from './AudienceRows'

// Posting or changing an announcement (the user, 2026-12-16), in a drawer so unsaved input is never lost by accident.
// Saving sends the text first, then takes off and adds the files one at a time; when one of those fails the drawer stays
// open with what is still to do, so trying again never posts the announcement twice.

type Fields = { title: string; body: string; showFrom: string; showUntil: string; audience: AudienceRow[] }
const sameFields = (a: Fields, b: Fields) => JSON.stringify(a) === JSON.stringify(b)

export function AnnouncementDrawer({ announcement, onClose }: { announcement: ManagedAnnouncement | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { coversGroup } = useAccess()
  // what the server has: the fields as last saved, and the announcement once it exists
  const [saved, setSaved] = useState<{ fields: Fields; id: number | null; version: Date | null }>(() => ({
    fields: announcement
      ? {
          title: announcement.title,
          body: announcement.body,
          showFrom: toDateInput(announcement.showFrom),
          showUntil: toDateInput(announcement.showUntil),
          audience: announcement.audience.map(({ companyId, plantId, departmentId }) => ({ companyId, plantId, departmentId })),
        }
      : {
          title: '',
          body: '',
          showFrom: toDateInput(todayDay()),
          showUntil: '',
          audience: coversGroup('ANNOUNCEMENTS') ? [{ companyId: null, plantId: null, departmentId: null }] : [],
        },
    id: announcement?.id ?? null,
    version: announcement?.updatedAt ?? null,
  }))
  const [fields, setFields] = useState(saved.fields)
  const [files, setFiles] = useState<AnnouncementFile[]>(announcement?.files ?? [])
  const [removed, setRemoved] = useState<number[]>([])
  const [added, setAdded] = useState<File[]>([])
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  const set = (change: Partial<Fields>) => setFields((f) => ({ ...f, ...change }))
  const kept = files.filter((f) => !removed.includes(f.id))
  const dirty = !sameFields(fields, saved.fields) || removed.length > 0 || added.length > 0
  const ready = !!fields.title.trim() && !!fields.body.trim() && !!fields.showFrom && fields.audience.length > 0 && (!fields.showUntil || fields.showUntil >= fields.showFrom)
  const today = toDateInput(todayDay())

  function pick(list: FileList | null) {
    setFileProblem(null)
    const chosen = [...(list ?? [])]
    if (picker.current) picker.current.value = ''
    const wrong = chosen.find((f) => !FILE_TYPES.includes(f.type))
    if (wrong) return setFileProblem(`${wrong.name}: only PDF, JPG or PNG files can be attached.`)
    const big = chosen.find((f) => f.size > MAX_FILE_BYTES)
    if (big) return setFileProblem(`${big.name} is larger than 5 MB.`)
    if (kept.length + added.length + chosen.length > MAX_FILES) return setFileProblem(`An announcement has at most ${MAX_FILES} files.`)
    setAdded((a) => [...a, ...chosen])
  }

  async function save() {
    setBusy(true)
    setError(null)
    let { id, version } = saved
    try {
      if (id === null || !sameFields(fields, saved.fields)) {
        const input = {
          title: fields.title,
          body: fields.body,
          showFrom: fromDateInput(fields.showFrom)!,
          showUntil: fromDateInput(fields.showUntil) ?? null,
          audience: fields.audience,
        }
        const result = id === null ? await client.announcements.create(input) : await client.announcements.update({ ...input, id, expectedUpdatedAt: version! })
        id = result.id
        version = result.updatedAt
        setSaved({ fields, id, version })
      }
      for (const fileId of removed) {
        await client.announcements.removeFile({ id: fileId })
        setFiles((f) => f.filter((x) => x.id !== fileId))
        setRemoved((r) => r.filter((x) => x !== fileId))
      }
      for (const file of added) {
        const stored = await client.announcements.addFile({ announcementId: id, file })
        setFiles((f) => [...f, { id: stored.id, fileName: file.name, mimeType: file.type, sizeBytes: file.size }])
        setAdded((a) => a.filter((x) => x !== file))
      }
      setDone(true)
    } catch (problem) {
      setError(problem)
    } finally {
      setBusy(false)
      void queryClient.invalidateQueries({ queryKey: orpc.announcements.key() })
    }
  }

  return (
    <FormDrawer
      onClose={onClose}
      closed={done}
      dirty={dirty && !done}
      busy={busy}
      width={640}
      title={announcement ? 'Change announcement' : 'New announcement'}
      footer={
        <>
          <DrawerCancel disabled={busy} />
          <Button variant="gold" disabled={busy || !ready || (!dirty && saved.id !== null)} onClick={() => void save()}>
            {busy ? 'Saving…' : saved.id === null ? 'Post' : 'Save changes'}
          </Button>
        </>
      }
    >
      <fieldset disabled={busy} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="announcement-title">Title</Label>
          <Input id="announcement-title" value={fields.title} maxLength={150} placeholder="e.g. Plant closed on 25 December" onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <Label htmlFor="announcement-body">Message</Label>
            <InfoTip label="How the message is shown">Plain text, shown as typed: line breaks are kept, and web addresses (https://…) become links.</InfoTip>
          </div>
          <Textarea id="announcement-body" rows={8} maxLength={10_000} value={fields.body} onChange={(e) => set({ body: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Label htmlFor="announcement-from">First day</Label>
              <InfoTip label="When it shows">
                Employees see it on their self-service home and Announcements page from the first day to the last. Without a last day it shows until you
                withdraw it.
              </InfoTip>
            </div>
            <Input id="announcement-from" type="date" min={announcement ? undefined : today} value={fields.showFrom} onChange={(e) => set({ showFrom: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="announcement-until">Last day (optional)</Label>
            <Input id="announcement-until" type="date" min={fields.showFrom || today} value={fields.showUntil} onChange={(e) => set({ showUntil: e.target.value })} />
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <p className="text-sm font-medium">Who it is for</p>
            <InfoTip label="Who sees it">
              An employee sees it when the place they are employed at, or the place they work at (their OUMIS post or cost centre), fits one of the rows.
              &quot;All&quot; takes in every company, plant or department.
            </InfoTip>
          </div>
          <AudienceRows idPrefix="announcement-audience" rows={fields.audience} onChange={(audience) => set({ audience })} />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <p className="text-sm font-medium">Files</p>
            <InfoTip label="Which files">PDF, JPG or PNG, up to 5 MB each and {MAX_FILES} in all - a circular, a notice or a picture.</InfoTip>
          </div>
          {(kept.length > 0 || added.length > 0) && (
            <ul className="space-y-1">
              {kept.map((f) => (
                <FileRow key={f.id} name={f.fileName} type={f.mimeType} size={f.sizeBytes} onRemove={() => setRemoved((r) => [...r, f.id])} />
              ))}
              {added.map((f, i) => (
                <FileRow key={`new-${i}`} name={f.name} type={f.type} size={f.size} isNew onRemove={() => setAdded((a) => a.filter((x) => x !== f))} />
              ))}
            </ul>
          )}
          <input ref={picker} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" className="sr-only" aria-label="Attach files" onChange={(e) => pick(e.target.files)} />
          <Button variant="ghost" size="sm" className="text-xs" disabled={kept.length + added.length >= MAX_FILES} onClick={() => picker.current?.click()}>
            <Paperclip /> Attach files
          </Button>
          {fileProblem && <p role="alert" className="text-xs text-negative-ink">{fileProblem}</p>}
        </div>
        <FormError error={error} />
      </fieldset>
    </FormDrawer>
  )
}

function FileRow({ name, type, size, isNew = false, onRemove }: { name: string; type: string; size: number; isNew?: boolean; onRemove: () => void }) {
  const Icon = type === 'application/pdf' ? FileText : Image
  return (
    <li className="flex min-h-9 items-center gap-2 rounded-xl bg-surface-2 px-3 text-sm">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{isNew ? `${fileSize(size)} · to add` : fileSize(size)}</span>
      <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-negative-ink" aria-label={`Take off ${name}`} title="Take off" onClick={onRemove}>
        <X />
      </Button>
    </li>
  )
}
