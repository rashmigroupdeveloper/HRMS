import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, errorMessage, initialsOf } from '@/lib/utils'
import { type Candidate, type CandidateDocument, type CandidateStatus, candidatePlace, fullName, VERIFICATION, VERIFICATION_TONE } from './labels'

// The candidate's photo (the user, 2026-12-19): only the approvers of the hiring review and Master Control see it
// (`seesPhoto` from the API); HR with Onboarding Edit may add or change it without seeing it. The backend checks the same.

// The photo can be added from the draft until joining (the backend allows the same)
const PHOTO_OPEN: CandidateStatus[] = ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED']
const MAX_BYTES = 5 * 1024 * 1024

// The photo when `visible` (there is one and the viewer may see it), else the initials.
// `className` sizes and shapes the box; `fallbackClassName` colours the initials.
export function CandidateAvatar({ candidateId, visible, name, className, fallbackClassName }: { candidateId: number; visible: boolean; name: string; className?: string; fallbackClassName?: string }) {
  const file = useQuery({ ...orpc.candidates.documents.photo.queryOptions({ input: { candidateId } }), enabled: visible, staleTime: Infinity, retry: false })
  const url = useMemo(() => (file.data ? URL.createObjectURL(file.data) : null), [file.data])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  if (visible && file.isPending) return <Skeleton className={cn('shrink-0', className)} />
  if (visible && url) return <img src={url} alt="" className={cn('shrink-0 object-cover', className)} />
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center font-semibold', className, fallbackClassName)}>
      {initialsOf(name)}
    </span>
  )
}

// The new-candidate form's photo: chosen here, uploaded once the candidate is created (OfferDialog)
export function NewCandidatePhoto({ file, onChange, disabled }: { file: File | null; onChange: (file: File | null) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!picked) return
    const problem = photoProblem(picked)
    setFileError(problem)
    if (!problem) onChange(picked)
  }

  return (
    <div className="flex items-center gap-4">
      {url
        ? <img src={url} alt="The candidate's photo" className="size-16 shrink-0 rounded-2xl object-cover" />
        : <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-2xl bg-surface-2 text-muted-foreground"><Camera className="size-5" /></span>}
      <div className="min-w-0 space-y-1.5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          Photo (optional)
          <InfoTip label="About the photo">JPG or PNG up to 5 MB, uploaded when the candidate is created (a saved draft keeps the form, not the photo). After that only the hiring review's approvers and Master Control can see it; it can be changed later on the candidate's page.</InfoTip>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
            <Camera /> {file ? 'Change photo' : 'Upload photo'}
          </Button>
          {file && <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(null)}>Remove</Button>}
        </div>
        <input ref={input} type="file" accept="image/jpeg,image/png" hidden onChange={selectPhoto} />
        {fileError && <p role="alert" className="text-xs text-negative-ink">{fileError}</p>}
      </div>
    </div>
  )
}

function photoProblem(file: File) {
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') return 'Choose a JPG or PNG photo.'
  if (file.size > MAX_BYTES) return 'The photo must be 5 MB or smaller.'
  return null
}

// Uploads a picked JPG / PNG as the candidate's photo; `picker` is the hidden file input to render
function usePhotoUpload(candidateId: number) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const upload = useMutation(orpc.candidates.documents.uploadPhoto.mutationOptions({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.candidates.key() }),
  }))

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    upload.reset()
    const problem = photoProblem(file)
    setFileError(problem)
    if (!problem) upload.mutate({ candidateId, file })
  }

  return {
    upload,
    error: fileError ?? (upload.error ? errorMessage(upload.error) : null),
    pick: () => input.current?.click(),
    picker: <input ref={input} type="file" accept="image/jpeg,image/png" hidden onChange={selectPhoto} />,
  }
}

// HR with Onboarding Edit covering the candidate, or someone who sees the photo; only before joining
function useMayChange(candidate: Candidate) {
  const { covers } = useAccess()
  return PHOTO_OPEN.includes(candidate.status) && (candidate.seesPhoto || covers('ONBOARDING', 'WRITE', candidatePlace(candidate)))
}

// The header's photo: for whoever may change it, a button with a camera badge (on every tab)
export function CandidateHeaderPhoto({ candidate }: { candidate: Candidate }) {
  const canChange = useMayChange(candidate)
  const { upload, error, pick, picker } = usePhotoUpload(candidate.id)
  const avatar = <CandidateAvatar candidateId={candidate.id} visible={candidate.seesPhoto && !!candidate.photo} name={fullName(candidate)} className="size-12 rounded-2xl bg-hero-foreground/10 text-base" />
  if (!canChange) return avatar
  return (
    <div className="relative shrink-0">
      <button type="button" disabled={upload.isPending} onClick={pick} title={candidate.photo ? 'Change photo' : 'Upload photo'}
        aria-label={upload.isPending ? 'Uploading the photo' : candidate.photo ? 'Change the candidate’s photo' : 'Upload the candidate’s photo'}
        className="group relative block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-wait">
        {avatar}
        <span aria-hidden className={cn('absolute -right-1.5 -bottom-1.5 grid size-6 place-items-center rounded-full bg-gold text-gold-foreground shadow-card transition-transform group-hover:scale-110', upload.isPending && 'animate-spin')}>
          <Camera className="size-3.5" />
        </span>
      </button>
      {picker}
      {error && <p role="alert" className="absolute top-full left-0 z-10 mt-2 w-56 rounded-xl bg-popover px-2.5 py-1.5 text-xs text-negative-ink shadow-card">{error}</p>}
    </div>
  )
}

// The Candidate card's photo: the picture (or "Photo added" for HR, who do not see it), whether it is checked, and
// "Upload / Change photo"
export function CandidatePhotoField({ candidate }: { candidate: Candidate }) {
  const canChange = useMayChange(candidate)
  return (
    <div className="mb-4 border-b border-dashed pb-4">
      <PhotoPanel candidateId={candidate.id} name={fullName(candidate)} verificationStatus={candidate.photo?.verificationStatus ?? null} seesPhoto={candidate.seesPhoto} canChange={canChange} />
    </div>
  )
}

// The photo with its state and the upload button - the Candidate card and the hiring review on the Approvals page
export function PhotoPanel({ candidateId, name, verificationStatus, seesPhoto, canChange }: {
  candidateId: number
  name: string
  verificationStatus: CandidateDocument['verificationStatus'] | null
  seesPhoto: boolean
  canChange: boolean
}) {
  const { upload, error, pick, picker } = usePhotoUpload(candidateId)
  const has = verificationStatus !== null
  return (
    <div className="flex items-center gap-4">
      <CandidateAvatar candidateId={candidateId} visible={seesPhoto && has} name={name} className="size-20 rounded-2xl text-lg" fallbackClassName="bg-gold-soft text-foreground" />
      <div className="min-w-0 space-y-1.5">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Photo
          <InfoTip label="About the photo">
            JPG or PNG up to 5 MB. Only the hiring review's approvers and Master Control can see it; HR can add or change it.
            It is printed on page 1 of the joining form and moves to the employee's profile on joining.
          </InfoTip>
        </p>
        {has
          ? <div className="flex flex-wrap items-center gap-2">
              {!seesPhoto && <span className="text-sm font-medium">Photo added</span>}
              <Pill tone={VERIFICATION_TONE[verificationStatus]}>{VERIFICATION[verificationStatus]}</Pill>
            </div>
          : <p className="text-sm text-muted-foreground">No photo yet</p>}
        {canChange && (
          <>
            <Button variant="secondary" size="sm" disabled={upload.isPending} onClick={pick}>
              <Camera /> {upload.isPending ? 'Uploading…' : has ? 'Change photo' : 'Upload photo'}
            </Button>
            {picker}
          </>
        )}
        {error && <p role="alert" className="text-xs text-negative-ink">{error}</p>}
      </div>
    </div>
  )
}
