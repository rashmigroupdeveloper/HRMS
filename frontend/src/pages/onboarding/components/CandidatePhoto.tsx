import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, errorMessage, initialsOf } from '@/lib/utils'
import { type Candidate, type CandidateStatus, candidatePlace, fullName, VERIFICATION, VERIFICATION_TONE } from './labels'

// The photo can be added from the draft until joining (the backend allows the same)
const PHOTO_OPEN: CandidateStatus[] = ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED']
const MAX_BYTES = 5 * 1024 * 1024

// The candidate's photo (the newest PHOTO document not deleted or rejected), or their initials without one.
// `className` sizes and shapes the box; `fallbackClassName` colours the initials.
export function CandidateAvatar({ photoId, name, className, fallbackClassName }: { photoId: number | null; name: string; className?: string; fallbackClassName?: string }) {
  const file = useQuery({ ...orpc.candidates.documents.download.queryOptions({ input: { id: photoId ?? 0 } }), enabled: photoId !== null, staleTime: Infinity })
  const url = useMemo(() => (file.data ? URL.createObjectURL(file.data) : null), [file.data])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  if (photoId !== null && file.isPending) return <Skeleton className={cn('shrink-0', className)} />
  if (url) return <img src={url} alt="" className={cn('shrink-0 object-cover', className)} />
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
    if (picked.type !== 'image/jpeg' && picked.type !== 'image/png') return setFileError('Choose a JPG or PNG photo.')
    if (picked.size > MAX_BYTES) return setFileError('The photo must be 5 MB or smaller.')
    setFileError(null)
    onChange(picked)
  }

  return (
    <div className="flex items-center gap-4">
      {url
        ? <img src={url} alt="The candidate's photo" className="size-16 shrink-0 rounded-2xl object-cover" />
        : <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-2xl bg-surface-2 text-muted-foreground"><Camera className="size-5" /></span>}
      <div className="min-w-0 space-y-1.5">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          Photo (optional)
          <InfoTip label="About the photo">JPG or PNG up to 5 MB, uploaded when the candidate is created (a saved draft keeps the form, not the photo). It can also be added or changed later on the candidate's page.</InfoTip>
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

// HR picks a JPG / PNG and it is uploaded as the candidate's PHOTO; `picker` is the hidden file input to render
function usePhotoUpload(candidate: Candidate) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const canChange = useAccess().covers('ONBOARDING', 'WRITE', candidatePlace(candidate)) && PHOTO_OPEN.includes(candidate.status)
  const upload = useMutation(orpc.candidates.documents.upload.mutationOptions({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.candidates.key() }),
  }))

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    upload.reset()
    if (file.type !== 'image/jpeg' && file.type !== 'image/png') return setFileError('Choose a JPG or PNG photo.')
    if (file.size > MAX_BYTES) return setFileError('The photo must be 5 MB or smaller.')
    setFileError(null)
    upload.mutate({ candidateId: candidate.id, type: 'PHOTO', file })
  }

  return {
    canChange,
    upload,
    fileError,
    pick: () => input.current?.click(),
    picker: <input ref={input} type="file" accept="image/jpeg,image/png" hidden onChange={selectPhoto} />,
  }
}

// The header's photo: for HR, a button with a camera badge that uploads / changes it (on every tab)
export function CandidateHeaderPhoto({ candidate }: { candidate: Candidate }) {
  const { canChange, upload, fileError, pick, picker } = usePhotoUpload(candidate)
  const avatar = <CandidateAvatar photoId={candidate.photo?.id ?? null} name={fullName(candidate)} className="size-12 rounded-2xl bg-hero-foreground/10 text-base" />
  if (!canChange) return avatar
  const failed = fileError ?? (upload.error ? errorMessage(upload.error) : null)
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
      {failed && <p role="alert" className="absolute top-full left-0 z-10 mt-2 w-56 rounded-xl bg-popover px-2.5 py-1.5 text-xs text-negative-ink shadow-card">{failed}</p>}
    </div>
  )
}

// The Candidate card's photo: the picture, whether HR has checked it, and "Upload / Change photo" for HR
export function CandidatePhotoField({ candidate }: { candidate: Candidate }) {
  const { canChange, upload, fileError, pick, picker } = usePhotoUpload(candidate)
  const photo = candidate.photo

  return (
    <div className="mb-4 flex items-center gap-4 border-b border-dashed pb-4">
      <CandidateAvatar photoId={photo?.id ?? null} name={fullName(candidate)} className="size-20 rounded-2xl text-lg" fallbackClassName="bg-gold-soft text-foreground" />
      <div className="min-w-0 space-y-1.5">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Photo
          <InfoTip label="About the photo">
            JPG or PNG up to 5 MB. It is printed on page 1 of the joining form and moves to the employee's profile on joining.
            HR verifies it on the Documents tab before joining.
          </InfoTip>
        </p>
        {photo ? <Pill tone={VERIFICATION_TONE[photo.verificationStatus]}>{VERIFICATION[photo.verificationStatus]}</Pill> : <p className="text-sm text-muted-foreground">No photo yet</p>}
        {canChange && (
          <>
            <Button variant="secondary" size="sm" disabled={upload.isPending} onClick={pick}>
              <Camera /> {upload.isPending ? 'Uploading…' : photo ? 'Change photo' : 'Upload photo'}
            </Button>
            {picker}
          </>
        )}
        {fileError && <p role="alert" className="text-xs text-negative-ink">{fileError}</p>}
        <FormError error={upload.error} />
      </div>
    </div>
  )
}
