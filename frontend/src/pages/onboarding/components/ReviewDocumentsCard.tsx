import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileText, Trash2, TriangleAlert, Upload } from 'lucide-react'
import { useState } from 'react'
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
import { errorMessage } from '@/lib/utils'
import { type Candidate, candidatePlace, type CandidateDocument, DOCUMENT_TYPE } from './labels'
import { ReasonDialog } from './ReasonDialog'

type DocumentType = CandidateDocument['type']
// The hiring review's documents (the user, 2026-12-18) - the same list as REVIEW_DOCUMENT_TYPES on the server (change both together)
export const REVIEW_DOCUMENT_TYPES: DocumentType[] = ['PREVIOUS_PAYSLIP', 'CLASS_X_MARKSHEET', 'CLASS_XII_MARKSHEET', 'GRADUATION_CERTIFICATE', 'POST_GRADUATION_CERTIFICATE', 'EDUCATION_CERTIFICATE', 'OTHER_DOCUMENT']
const EDUCATION: DocumentType[] = ['CLASS_X_MARKSHEET', 'CLASS_XII_MARKSHEET', 'GRADUATION_CERTIFICATE', 'POST_GRADUATION_CERTIFICATE', 'EDUCATION_CERTIFICATE']
const MAX_BYTES = 5 * 1024 * 1024
const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png']
const OPEN_STATUSES: Candidate['status'][] = ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED']

const labelOf = (type: DocumentType | '') => (type === 'OTHER_DOCUMENT' ? 'What is this document?' : EDUCATION.includes(type as DocumentType) ? 'Qualification' : 'Months covered (optional)')
const placeholderOf = (type: DocumentType | '') => (type === 'OTHER_DOCUMENT' ? 'e.g. Previous offer letter' : EDUCATION.includes(type as DocumentType) ? 'e.g. B.Tech Mechanical' : 'e.g. Sep–Nov 2026')

// HR attaches the hiring review's documents on the Offer tab, from the draft on: the last 3 months' payslips (one file or
// several at once), education documents with the qualification written, and any other document. The review's HR Head
// approves each before the CEO step.
export function ReviewDocumentsCard({ candidate, missing }: { candidate: Candidate; missing: string | null | undefined }) {
  const cache = useQueryClient()
  const documents = useQuery(orpc.candidates.documents.list.queryOptions({ input: { candidateId: candidate.id } }))
  const canChange = useAccess().covers('ONBOARDING', 'WRITE', candidatePlace(candidate)) && OPEN_STATUSES.includes(candidate.status)
  const [type, setType] = useState<DocumentType | ''>('PREVIOUS_PAYSLIP')
  const [label, setLabel] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [inputKey, setInputKey] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<CandidateDocument | null>(null)
  const refresh = () => Promise.all([cache.invalidateQueries({ queryKey: orpc.candidates.documents.key() }), cache.invalidateQueries({ queryKey: orpc.candidates.recruitment.key() })])
  const remove = useMutation(orpc.candidates.documents.delete.mutationOptions({ onSuccess: () => { setDeleting(null); void refresh() } }))
  const rows = (documents.data ?? []).filter((d) => !d.isDeleted && REVIEW_DOCUMENT_TYPES.includes(d.type))
  const needsLabel = type === 'OTHER_DOCUMENT' || EDUCATION.includes(type as DocumentType)

  const pick = (list: FileList | null) => {
    const chosen = [...(list ?? [])]
    const bad = chosen.find((f) => !ALLOWED.includes(f.type) || f.size > MAX_BYTES)
    setProblem(bad ? `${bad.name}: only PDF, JPG or PNG files of 5 MB or less` : null)
    setFiles(bad ? [] : chosen)
  }
  // several files go up one after another; a failure stops there and says which
  const upload = async () => {
    if (!type || !files.length) return
    setBusy(true)
    setProblem(null)
    try {
      for (const file of files) {
        try {
          await client.candidates.documents.upload({ candidateId: candidate.id, type, file, ...(label.trim() && { label: label.trim() }) })
        } catch (error) {
          throw new Error(`${file.name}: ${errorMessage(error)}`)
        }
      }
      setFiles([])
      setLabel('')
      setInputKey((k) => k + 1)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not upload')
    } finally {
      setBusy(false)
      void refresh()
    }
  }
  const download = async (d: CandidateDocument) => {
    try {
      const file = await client.candidates.documents.download({ id: d.id })
      const url = URL.createObjectURL(file)
      window.open(url, '_blank', 'noopener')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (error) {
      setProblem(errorMessage(error))
    }
  }

  return (
    <section aria-labelledby={`review-docs-${candidate.id}`} className="surface-card p-4 shadow-card sm:p-5">
      <h2 id={`review-docs-${candidate.id}`} className="flex items-center gap-1.5 text-base font-medium">
        Hiring review documents
        <InfoTip label="About the hiring review documents">Every approver of the hiring review can open these. The HR Head approves each one before the CEO step. Attach the last 3 months' payslips, an education document with its qualification, or both; anything else under "Other document".</InfoTip>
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
              <Button variant="ghost" size="icon" className="size-9" aria-label={`Open ${d.fileName}`} onClick={() => void download(d)}><Download aria-hidden /></Button>
              {canChange && d.verificationStatus !== 'VERIFIED' && <Button variant="ghost" size="icon" className="size-9" aria-label={`Remove ${d.fileName}`} onClick={() => setDeleting(d)}><Trash2 aria-hidden /></Button>}
            </li>
          ))}
        </ul>
      )}
      <FormError error={documents.error} />
      {canChange && (
        <div className="mt-3 grid items-end gap-3 rounded-2xl border border-border/55 bg-surface-2/55 p-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`review-doc-type-${candidate.id}`} className="text-xs text-muted-foreground">Document</Label>
            <NativeSelect id={`review-doc-type-${candidate.id}`} className="w-full [&_select]:h-9 [&_select]:rounded-xl" value={type} onChange={(e) => setType(e.target.value as DocumentType)}>
              {REVIEW_DOCUMENT_TYPES.map((t) => <NativeSelectOption key={t} value={t}>{DOCUMENT_TYPE[t]}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`review-doc-label-${candidate.id}`} className="text-xs text-muted-foreground">{labelOf(type)}{needsLabel && <span className="text-negative-ink">*</span>}</Label>
            <Input id={`review-doc-label-${candidate.id}`} className="h-9 rounded-xl" maxLength={150} value={label} placeholder={placeholderOf(type)} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor={`review-doc-file-${candidate.id}`} className="text-xs text-muted-foreground">Files (PDF / JPG / PNG, 5 MB each)</Label>
            <Input key={inputKey} id={`review-doc-file-${candidate.id}`} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" className="h-9 rounded-xl" onChange={(e) => pick(e.target.files)} />
          </div>
          <Button className="h-9 rounded-xl" disabled={!files.length || busy || (needsLabel && !label.trim())} onClick={() => void upload()}>
            <Upload aria-hidden />{busy ? 'Uploading…' : files.length > 1 ? `Upload ${files.length} files` : 'Upload'}
          </Button>
        </div>
      )}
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
    </section>
  )
}
