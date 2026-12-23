import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Crop, Images, Upload } from 'lucide-react'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { ImagePickerSkeleton } from '@/components/skeletons/letter-templates/ImagePickerSkeleton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDoneBy } from '@/lib/utils'
import { CropImageDialog } from './CropImageDialog'
import type { Template } from './labels'
import { type ImagePart, useLetterheadImage } from './useLetterheadImage'

// The letterhead of a letter template: three images cut from the printed letterhead. A letter can only be sent from a
// template with all three. Letter templates: Edit to change. Every image ever uploaded is kept, so one can be picked
// again ("Choose uploaded") - also for a template that is not created yet (then it is saved with the template).
// The header and footer can be cropped here (the user, 2026-12-23): the crop is uploaded as a new image, the original
// stays to choose. Where they sit on the page is arranged on the paper itself (LetterEditor, "Arrange letterhead").

export type ImageIds = Template['imageIds']
type Field = keyof ImageIds

const PARTS: { part: ImagePart; field: Field; label: string; hint: string; height: string }[] = [
  { part: 'HEADER', field: 'header', label: 'Header', hint: 'Top of every page - logo, company name, office, CIN. A wide image, e.g. 2000 × 250 px.', height: 'h-14' },
  // optional (the user, 2026-12-14): several companies' own letters have no footer
  { part: 'FOOTER', field: 'footer', label: 'Footer (optional)', hint: 'Bottom of every page - e.g. the factory address. A wide, short image.', height: 'h-9' },
  { part: 'SIGNATURE', field: 'signature', label: 'Stamp + signature', hint: "The signatory's signature with the company stamp (white or transparent background).", height: 'h-20' },
  // The whole printed letterhead page behind every page (2026-12-22). No longer offered (the user, 2026-12-23: the header
  // and footer can be placed edge to edge now) - shown only on a template that still has one, to take it off.
  { part: 'FULL_PAGE', field: 'background', label: 'Full-page letterhead', hint: 'The whole A4 letterhead page, edge to edge, printed behind every page instead of the header and footer. An A4 image, e.g. 2480 × 3508 px.', height: 'h-40' },
]

// `templateId` null = a template not created yet: images can only be picked (`onPick`), uploading comes after creating
export function LetterheadImages({
  templateId,
  imageIds,
  canChange,
  onPick,
  onChanged,
  optional = false,
  companyHeader = false,
}: {
  templateId: number | null
  imageIds: ImageIds
  canChange: boolean
  onPick?: (field: Field, imageId: number | null) => void
  // a saved template got another image (uploaded, cropped, chosen or removed): the template as it is now
  onChanged?: (template: Template) => void
  // a payslip: none of the images is needed (payroll stage 6)
  optional?: boolean
  companyHeader?: boolean
}) {
  // ready to send: a header (its own or the company logo) and a stamp + signature - the footer is optional
  const lacks = [imageIds.header === null && !imageIds.background && !companyHeader && 'a header (custom or company logo)', imageIds.signature === null && 'a stamp + signature'].filter(Boolean)
  const ready = lacks.length === 0
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">Letterhead</p>
      {optional ? (
        <p className="rounded-xl bg-surface-2/60 px-3 py-2 text-xs">Uses the company logo, name and address by default. A custom header overrides them. The stamp is not used.</p>
      ) : !ready && (
        <p className="rounded-xl bg-gold-soft px-3 py-2 text-xs">
          {templateId === null
            ? 'Choose images uploaded before, or create the template first and then upload new ones.'
            : `Add ${lacks.join(' and ')} before letters can be sent.`}
        </p>
      )}
      {!optional && <p className="text-xs text-muted-foreground">Without a custom header, the company logo, name and address are used.</p>}
      {PARTS.filter((p) => p.part !== 'FULL_PAGE' || imageIds.background).map((p) => (
        <LetterheadImage key={p.part} templateId={templateId} imageId={imageIds[p.field] ?? null} canChange={canChange} onPick={onPick} onChanged={onChanged} imageIds={imageIds} {...p} />
      ))}
      <p className="text-xs text-muted-foreground">PNG or JPG, up to 2 MB each. Replaced images are kept.</p>
    </div>
  )
}

function LetterheadImage({
  templateId,
  imageId,
  canChange,
  onPick,
  onChanged,
  part,
  field,
  label,
  hint,
  height,
  imageIds,
}: (typeof PARTS)[number] & { templateId: number | null; imageId: number | null; canChange: boolean; onPick?: (field: Field, imageId: number | null) => void; onChanged?: ((template: Template) => void) | undefined; imageIds: ImageIds }) {
  const queryClient = useQueryClient()
  const url = useLetterheadImage(imageId)
  const [choosing, setChoosing] = useState(false)
  const [cropping, setCropping] = useState(false)
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.letterTemplates.key() })
  const changed = (template: Template) => {
    setChoosing(false)
    setCropping(false)
    onChanged?.(template)
    void refresh()
  }
  const upload = useMutation(orpc.letterTemplates.uploadImage.mutationOptions({ onSuccess: changed }))
  const setImage = useMutation(orpc.letterTemplates.setImage.mutationOptions({ onSuccess: changed }))
  const inputId = `template-image-${part}`
  // the header and footer of a saved template can be cropped (the crop is uploaded as its new image)
  const canCrop = canChange && templateId !== null && imageId !== null && (part === 'HEADER' || part === 'FOOTER')

  function pick(picked: number | null) {
    if (templateId === null) {
      onPick?.(field, picked)
      setChoosing(false)
    } else setImage.mutate({ id: templateId, part, imageId: picked })
  }

  return (
    <section className="space-y-1">
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-medium">{label}</span>
        {canChange && part !== 'FULL_PAGE' && (
          <div className="flex gap-0.5">
            <Button variant="ghost" size="sm" onClick={() => setChoosing(true)}>
              <Images /> Choose
            </Button>
            {templateId !== null && (
              <>
                <input
                  id={inputId}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) upload.mutate({ id: templateId, part, file })
                  }}
                />
                <Button variant="ghost" size="sm" disabled={upload.isPending} render={<label htmlFor={inputId} />} nativeButton={false}>
                  <Upload /> {upload.isPending ? 'Uploading…' : 'Upload'}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <div className={cn('flex items-center justify-center overflow-hidden rounded-xl border border-dashed bg-white p-1', height)} title={hint}>
        {imageId === null ? (
          <span className="text-xs text-muted-foreground">{part === 'HEADER' ? 'Company default' : 'None yet'}</span>
        ) : url ? (
          <img src={url} alt={label} className="max-h-full max-w-full object-contain" />
        ) : (
          <Skeleton role="status" aria-label={`Loading the ${label.toLowerCase()}`} className="size-full rounded-lg" />
        )}
      </div>
      {canChange && imageId !== null && (
        <div className="flex flex-wrap gap-0.5">
          {canCrop && (
            <Button variant="ghost" size="sm" className="max-sm:h-9" disabled={setImage.isPending || upload.isPending} onClick={() => { upload.reset(); setCropping(true) }}>
              <Crop /> Crop
            </Button>
          )}
          <Button variant="ghost" size="sm" className="max-sm:h-9" disabled={setImage.isPending || upload.isPending} onClick={() => pick(null)}>{part === 'HEADER' && !imageIds.background ? 'Use company default' : 'Remove image'}</Button>
        </div>
      )}
      {!cropping && <FormError error={upload.error ?? setImage.error} />}
      {cropping && canCrop && (
        <CropImageDialog
          imageId={imageId}
          part={part}
          label={label}
          pending={upload.isPending}
          error={upload.error}
          onSave={(file) => upload.mutate({ id: templateId, part, file })}
          onClose={() => setCropping(false)}
        />
      )}
      {choosing && (
        <ImagePicker
          part={part}
          label={label}
          currentId={imageId}
          pending={setImage.isPending}
          error={setImage.error}
          onPick={pick}
          onClose={() => setChoosing(false)}
        />
      )}
    </section>
  )
}

// Every image uploaded for this part (any template), newest first, to pick one
function ImagePicker({
  part,
  label,
  currentId,
  pending,
  error,
  onPick,
  onClose,
}: {
  part: ImagePart
  label: string
  currentId: number | null
  pending: boolean
  error: unknown
  onPick: (imageId: number | null) => void
  onClose: () => void
}) {
  const images = useQuery(orpc.letterTemplates.images.queryOptions({ input: { part } }))
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-3xl sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Choose a {label.toLowerCase()}</DialogTitle>
          <DialogDescription>Images uploaded before, for any template. Nothing is erased - an image can be used by several templates.</DialogDescription>
        </DialogHeader>
        <FormError error={error} />
        {images.isPending ? (
          <ImagePickerSkeleton label={`Loading the uploaded ${label.toLowerCase()} images`} />
        ) : images.error ? (
          <p className="text-sm text-negative-ink">{errorMessage(images.error)}</p>
        ) : images.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No {label.toLowerCase()} uploaded yet.</p>
        ) : (
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {images.data.map((image) => (
              <li key={image.id} className={cn('space-y-2 rounded-2xl border p-3', image.id === currentId && 'border-foreground/40 bg-surface-2')}>
                <Thumbnail imageId={image.id} />
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0 text-xs text-muted-foreground">
                    <p className="truncate font-medium text-foreground">{image.fileName}</p>
                    <p>Uploaded {formatDoneBy(image.createdAt, image.uploadedBy)}</p>
                    <p className="truncate">{image.usedBy.length ? `Used by ${image.usedBy.map((t) => t.name).join(', ')}` : 'Not used by any template'}</p>
                  </div>
                  {image.id === currentId ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-medium">
                      <Check className="size-4" /> In use
                    </span>
                  ) : (
                    <Button size="sm" variant="secondary" className="shrink-0" disabled={pending} onClick={() => onPick(image.id)}>
                      Use this
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Thumbnail({ imageId }: { imageId: number }) {
  const url = useLetterheadImage(imageId)
  return (
    <div className="flex h-20 items-center justify-center overflow-hidden rounded-xl border border-dashed bg-white p-1">
      {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : <Skeleton role="status" aria-label="Loading the image" className="size-full rounded-lg" />}
    </div>
  )
}
