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
import { cn, initialsOf } from '@/lib/utils'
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

// The Candidate card's photo: the picture, whether HR has checked it, and "Upload / Change photo" for HR
export function CandidatePhotoField({ candidate }: { candidate: Candidate }) {
  const queryClient = useQueryClient()
  const picker = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const canChange = useAccess().covers('ONBOARDING', 'WRITE', candidatePlace(candidate)) && PHOTO_OPEN.includes(candidate.status)
  const upload = useMutation(orpc.candidates.documents.upload.mutationOptions({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.candidates.key() }),
  }))
  const photo = candidate.photo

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
            <Button variant="secondary" size="sm" disabled={upload.isPending} onClick={() => picker.current?.click()}>
              <Camera /> {upload.isPending ? 'Uploading…' : photo ? 'Change photo' : 'Upload photo'}
            </Button>
            <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={selectPhoto} />
          </>
        )}
        {fileError && <p role="alert" className="text-xs text-negative-ink">{fileError}</p>}
        <FormError error={upload.error} />
      </div>
    </div>
  )
}
