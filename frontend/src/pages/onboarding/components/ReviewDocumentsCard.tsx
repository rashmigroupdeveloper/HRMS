import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Eye, FileText, Paperclip, Plus, Trash2, TriangleAlert, Upload } from 'lucide-react'
import { useId, useState } from 'react'
import { DocumentViewer, type ViewedDocument } from '@/components/DocumentViewer'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { RowsSkeleton } from '@/components/skeletons/common/RowsSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, downloadFile } from '@/lib/utils'
import { type Candidate, candidatePlace, type CandidateDocument, DOCUMENT_TYPE } from './labels'
import { ReasonDialog } from './ReasonDialog'
import { fileProblem, labelPlaceholder, labelTitle, needsLabel, REVIEW_DOCUMENT_TYPES, type ReviewDocumentChoice, type ReviewDocumentType, uploadReviewDocuments } from './review-documents'

const OPEN_STATUSES: Candidate['status'][] = ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED']

// The row that picks a review document: its type, its label (the qualification, what an "Other document" is) and one or
// several files - on the Offer tab (uploaded at once) and in the new-candidate form (uploaded once the candidate exists)
export function ReviewDocumentPicker({ onChoose, busy = false, action }: { onChoose: (choice: ReviewDocumentChoice) => Promise<boolean> | boolean; busy?: boolean; action: 'upload' | 'add' }) {
  const id = useId()
  const [type, setType] = useState<ReviewDocumentType>('PREVIOUS_PAYSLIP')
  const [label, setLabel] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [inputKey, setInputKey] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const labelled = needsLabel(type)
  const choose = async () => {
    if (!files.length || (labelled && !label.trim())) return
    if (!(await onChoose({ type, label: label.trim(), files }))) return
    setFiles([])
    setLabel('')
    setInputKey((k) => k + 1)
  }
  return (
    <div>
      <div className="grid items-end gap-3 rounded-2xl border border-border/55 bg-surface-2/55 p-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-type`} className="text-xs text-muted-foreground">Document</Label>
          <NativeSelect id={`${id}-type`} className="w-full [&_select]:h-9 [&_select]:rounded-xl" value={type} onChange={(e) => setType(e.target.value as ReviewDocumentType)}>
            {REVIEW_DOCUMENT_TYPES.map((t) => <NativeSelectOption key={t} value={t}>{DOCUMENT_TYPE[t]}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-label`} className="text-xs text-muted-foreground">{labelTitle(type)}{labelled && <span className="text-negative-ink">*</span>}</Label>
          <Input id={`${id}-label`} className="h-9 rounded-xl" maxLength={150} value={label} placeholder={labelPlaceholder(type)} onChange={(e) => setLabel(e.target.value)} />
        </div>
        {/* relative: the sr-only input must sit here, inside the drawer's scrolling body - positioned by the drawer's own
            box (overflow hidden) it lay far below, and focusing it scrolled that box, leaving the drawer blank */}
        <div className="relative min-w-0 space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Files, 5 MB each</p>
          <input key={inputKey} id={`${id}-file`} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" className="peer sr-only" onChange={(e) => {
            const chosen = [...(e.target.files ?? [])]
            const bad = fileProblem(chosen)
            setProblem(bad)
            setFiles(bad ? [] : chosen)
          }} />
          <label htmlFor={`${id}-file`} className="flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-input bg-card px-3 text-sm transition-colors hover:border-foreground/25 peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50">
            <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className={cn('min-w-0 truncate', !files.length && 'text-muted-foreground')}>
              {files.length === 0 ? 'PDF, JPG or PNG' : files.length === 1 ? files[0]!.name : `${files.length} files chosen`}
            </span>
          </label>
        </div>
        <Button type="button" className="h-9 rounded-xl" variant={action === 'add' ? 'secondary' : 'default'} disabled={!files.length || busy || (labelled && !label.trim())} onClick={() => void choose()}>
          {action === 'add' ? <Plus aria-hidden /> : <Upload aria-hidden />}
          {busy ? 'Uploading…' : action === 'add' ? 'Add' : files.length > 1 ? `Upload ${files.length} files` : 'Upload'}
        </Button>
      </div>
      {problem && <p role="alert" className="mt-2 text-sm text-negative-ink">{problem}</p>}
    </div>
  )
}

// HR attaches the hiring review's documents on the Offer tab, from the draft on: the last 3 months' payslips (one file or
// several at once), education documents with the qualification written, and any other document. The review's HR Head
// approves each before the CEO step.
export function ReviewDocumentsCard({ candidate, missing }: { candidate: Candidate; missing: string | null | undefined }) {
  const cache = useQueryClient()
  const documents = useQuery(orpc.candidates.documents.list.queryOptions({ input: { candidateId: candidate.id } }))
  const canChange = useAccess().covers('ONBOARDING', 'WRITE', candidatePlace(candidate)) && OPEN_STATUSES.includes(candidate.status)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<CandidateDocument | null>(null)
  const refresh = () => Promise.all([cache.invalidateQueries({ queryKey: orpc.candidates.documents.key() }), cache.invalidateQueries({ queryKey: orpc.candidates.recruitment.key() })])
  const remove = useMutation(orpc.candidates.documents.delete.mutationOptions({ onSuccess: () => { setDeleting(null); void refresh() } }))
  const rows = (documents.data ?? []).filter((d) => !d.isDeleted && REVIEW_DOCUMENT_TYPES.includes(d.type))

  const upload = async (choice: ReviewDocumentChoice) => {
    setBusy(true)
    setProblem(null)
    const failed = await uploadReviewDocuments(candidate.id, [choice])
    setBusy(false)
    void refresh()
    setProblem(failed.length ? failed.join(' · ') : null)
    return !failed.length
  }
  const [viewing, setViewing] = useState<ViewedDocument | null>(null)
  const load = (d: CandidateDocument) => () => client.candidates.documents.download({ id: d.id })
  const view = (d: CandidateDocument) =>
    setViewing({ title: `${DOCUMENT_TYPE[d.type]}${d.label ? ` · ${d.label}` : ''}`, fileName: d.fileName, fileKey: `candidate-document-${d.id}`, load: load(d) })

  return (
    <section aria-labelledby={`review-docs-${candidate.id}`} className="surface-card p-4 shadow-card sm:p-5">
      <h2 id={`review-docs-${candidate.id}`} className="flex items-center gap-1.5 text-base font-medium">
        Hiring review documents
        <InfoTip label="About the hiring review documents">Every approver of the hiring review can open these. The HR Head approves each one before the CEO step. Attach at least one: the last 3 months' payslips, an education document with its qualification, or any other document under "Other document" saying what it is.</InfoTip>
      </h2>
      {missing && <p role="alert" className="mt-2 flex items-start gap-2 rounded-xl bg-gold-soft/55 px-3 py-2 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{missing} before the hiring review can be sent.</p>}
      {documents.isPending ? <RowsSkeleton rows={2} rowClassName="h-12 rounded-xl" label="Loading the review documents" className="mt-3" /> : (
        <ul className="mt-3 divide-y divide-border/55">
          {rows.length === 0 && <li className="py-2 text-sm text-muted-foreground">Nothing attached yet.</li>}
          {rows.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{DOCUMENT_TYPE[d.type]}{d.label && <> · {d.label}</>}</span>
                <span className="block truncate text-xs text-muted-foreground">{d.fileName}</span>
                {d.verificationStatus === 'REJECTED' && d.rejectionReason && <span className="block text-xs text-negative-ink">Rejected: {d.rejectionReason}</span>}
              </span>
              <Pill tone={d.verificationStatus === 'VERIFIED' ? 'positive' : d.verificationStatus === 'REJECTED' ? 'negative' : 'warning'}>
                {d.verificationStatus === 'VERIFIED' ? `Approved${d.reviewedBy ? ` · ${d.reviewedBy.name}` : ''}` : d.verificationStatus === 'REJECTED' ? 'Rejected' : 'Waiting for HR Head'}
              </Pill>
              <Button variant="secondary" size="sm" className="rounded-full" onClick={() => view(d)}><Eye aria-hidden /> View</Button>
              <Button variant="ghost" size="icon" className="size-9" aria-label={`Download ${d.fileName}`} onClick={() => void downloadFile(load(d), setProblem)}><Download aria-hidden /></Button>
              {canChange && d.verificationStatus !== 'VERIFIED' && <Button variant="ghost" size="icon" className="size-9" aria-label={`Remove ${d.fileName}`} onClick={() => setDeleting(d)}><Trash2 aria-hidden /></Button>}
            </li>
          ))}
        </ul>
      )}
      <FormError error={documents.error} />
      {canChange && <div className="mt-3"><ReviewDocumentPicker action="upload" busy={busy} onChoose={upload} /></div>}
      {problem && <p role="alert" className="mt-2 text-sm text-negative-ink">{problem}</p>}
      <ReasonDialog
        open={!!deleting}
        onOpenChange={(open) => { if (!open) setDeleting(null) }}
        title="Remove this document?"
        description={deleting ? `${DOCUMENT_TYPE[deleting.type]} · ${deleting.fileName}. It is kept under Deleted on the Documents tab and can be restored.` : ''}
        confirmLabel="Remove"
        reasonRequired
        destructive
        pending={remove.isPending}
        error={remove.error}
        onConfirm={(reason) => deleting && remove.mutate({ id: deleting.id, reason: reason! })}
      />
      <DocumentViewer doc={viewing} onClose={() => setViewing(null)} />
    </section>
  )
}
