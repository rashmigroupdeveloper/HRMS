import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { type ImagePart, useLetterheadImage } from './useLetterheadImage'

// Cropping a letterhead image (the user, 2026-12-23): a frame over the image is dragged, or pulled by an edge or a
// corner, to keep only a part of it. The part is cut in the browser at the image's own resolution (a PNG stays a PNG, a
// JPEG a JPEG) and handed to `onSave` as a new file - it is uploaded like any image, so the original stays under
// "Choose" and can be cropped again. Nothing is cut on the server.
// Keyboard: arrow keys move the focused edge, corner or the whole frame by 1% (Shift: 5%).

// the kept part, as shares of the image (0 - 1) from its left / top
type Frame = { left: number; top: number; right: number; bottom: number }
type Side = keyof Frame
const WHOLE: Frame = { left: 0, top: 0, right: 1, bottom: 1 }
// the frame keeps at least this share of each side
const LEAST = 0.02
// as the upload allows (letter-templates.schema.ts)
const MAX_BYTES = 2 * 1024 * 1024

const HANDLES: { sides: Side[]; name: string; className: string }[] = [
  { sides: ['left', 'top'], name: 'Top left corner', className: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize' },
  { sides: ['top'], name: 'Top edge', className: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize' },
  { sides: ['right', 'top'], name: 'Top right corner', className: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize' },
  { sides: ['right'], name: 'Right edge', className: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
  { sides: ['right', 'bottom'], name: 'Bottom right corner', className: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize' },
  { sides: ['bottom'], name: 'Bottom edge', className: 'bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 cursor-ns-resize' },
  { sides: ['left', 'bottom'], name: 'Bottom left corner', className: 'bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize' },
  { sides: ['left'], name: 'Left edge', className: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize' },
]

const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)

// The frame with `sides` moved by (dx, dy) shares of the image - no sides: the whole frame moves, keeping its size
function moved(from: Frame, sides: Side[], dx: number, dy: number): Frame {
  if (!sides.length) {
    const x = within(dx, -from.left, 1 - from.right)
    const y = within(dy, -from.top, 1 - from.bottom)
    return { left: from.left + x, right: from.right + x, top: from.top + y, bottom: from.bottom + y }
  }
  const next = { ...from }
  if (sides.includes('left')) next.left = within(from.left + dx, 0, from.right - LEAST)
  if (sides.includes('right')) next.right = within(from.right + dx, from.left + LEAST, 1)
  if (sides.includes('top')) next.top = within(from.top + dy, 0, from.bottom - LEAST)
  if (sides.includes('bottom')) next.bottom = within(from.bottom + dy, from.top + LEAST, 1)
  return next
}

export function CropImageDialog({
  imageId,
  part,
  label,
  pending,
  error,
  onSave,
  onClose,
}: {
  imageId: number
  part: ImagePart
  // "Header" / "Footer"
  label: string
  // the cropped copy is being uploaded
  pending: boolean
  error: unknown
  onSave: (file: File) => void
  onClose: () => void
}) {
  const url = useLetterheadImage(imageId)
  // the image's own file name, for the copy's name (the list the "Choose" dialog shows)
  const images = useQuery(orpc.letterTemplates.images.queryOptions({ input: { part } }))
  const picture = useRef<HTMLImageElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [frame, setFrame] = useState<Frame>(WHOLE)
  const [problem, setProblem] = useState<string | null>(null)
  const dirty = frame.left > 0 || frame.top > 0 || frame.right < 1 || frame.bottom < 1
  // ends a drag still running when the dialog closes
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  function startDrag(sides: Side[], event: React.PointerEvent<HTMLElement>) {
    const box = picture.current?.getBoundingClientRect()
    if (!box || !box.width || !box.height || event.button !== 0 || pending) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus()
    const from = frame
    const start = { x: event.clientX, y: event.clientY }
    const move = (e: PointerEvent) => setFrame(moved(from, sides, (e.clientX - start.x) / box.width, (e.clientY - start.y) / box.height))
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stop.current = null
    }
    stop.current?.()
    stop.current = end
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    setProblem(null)
  }

  function onKey(sides: Side[], event: React.KeyboardEvent) {
    const step = event.shiftKey ? 0.05 : 0.01
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const d = by[event.key]
    if (!d || pending) return
    event.preventDefault()
    setProblem(null)
    setFrame((current) => moved(current, sides, d[0], d[1]))
  }

  // the kept part in the image's own pixels
  const cut = size && {
    x: Math.round(frame.left * size.width),
    y: Math.round(frame.top * size.height),
    width: Math.max(1, Math.round((frame.right - frame.left) * size.width)),
    height: Math.max(1, Math.round((frame.bottom - frame.top) * size.height)),
  }

  async function save() {
    const image = picture.current
    if (!image || !cut || !url) return
    setProblem(null)
    const canvas = document.createElement('canvas')
    canvas.width = cut.width
    canvas.height = cut.height
    const context = canvas.getContext('2d')
    if (!context) return setProblem('This browser cannot crop images - crop the image before uploading it.')
    context.drawImage(image, cut.x, cut.y, cut.width, cut.height, 0, 0, cut.width, cut.height)
    const type = url.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png'
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.95))
    if (!blob) return setProblem('The image could not be cropped - try again, or crop it before uploading it.')
    if (blob.size > MAX_BYTES) return setProblem('The cropped copy is larger than 2 MB - keep a smaller part, or upload a smaller image.')
    const original = images.data?.find((i) => i.id === imageId)?.fileName ?? label.toLowerCase()
    onSave(new File([blob], `${original.replace(/\.[a-z0-9]+$/i, '')} (cropped).${type === 'image/jpeg' ? 'jpg' : 'png'}`, { type }))
  }

  const percent = (share: number) => `${share * 100}%`
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} busy={pending} className="rounded-3xl sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1">
          Crop the {label.toLowerCase()}
          <InfoTip label="How cropping works">
            Drag the frame, or pull its edges and corners, until it holds only the part to keep (arrow keys move the selected edge). The
            cropped copy is saved as a new image and used by this template; the original stays under Choose and can be cropped again.
          </InfoTip>
        </DialogTitle>
        <DialogDescription>{cut && size ? `Keeps ${cut.width} × ${cut.height} px of ${size.width} × ${size.height} px.` : 'The part inside the frame is kept.'}</DialogDescription>
      </DialogHeader>
      <FormError error={error} />
      {problem && (
        <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-medium text-negative-ink">
          {problem}
        </p>
      )}
      <div className="flex min-h-40 items-center justify-center rounded-2xl bg-surface-2 p-4">
        {url ? (
          <div className="relative w-fit max-w-full touch-none bg-white select-none">
            <img
              ref={picture}
              src={url}
              alt={`The ${label.toLowerCase()} image`}
              draggable={false}
              className="block max-h-[55vh] max-w-full"
              onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
            />
            {size && (
              // what is outside the frame is dimmed: the frame's shadow, cut off at the picture's own edge
              <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]" style={{ left: percent(frame.left), top: percent(frame.top), width: percent(frame.right - frame.left), height: percent(frame.bottom - frame.top) }} />
              </div>
            )}
            {size && (
              // the frame itself - not cut off, so its handles show on the picture's edge too
              <div
                role="button"
                tabIndex={0}
                aria-label="The part to keep. Drag to move it; arrow keys move it."
                className="absolute cursor-move outline-1 outline-foreground/70 focus-visible:outline-2"
                style={{ left: percent(frame.left), top: percent(frame.top), width: percent(frame.right - frame.left), height: percent(frame.bottom - frame.top) }}
                onPointerDown={(e) => startDrag([], e)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget) onKey([], e)
                }}
              >
                {HANDLES.map((handle) => (
                  <button
                    key={handle.name}
                    type="button"
                    aria-label={`${handle.name} of the part to keep - arrow keys move it`}
                    className={cn('absolute size-3 rounded-[3px] border border-foreground bg-card outline-none before:absolute before:-inset-2 focus-visible:ring-3 focus-visible:ring-ring/60', handle.className)}
                    onPointerDown={(e) => startDrag(handle.sides, e)}
                    onKeyDown={(e) => onKey(handle.sides, e)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <Skeleton role="status" aria-label={`Loading the ${label.toLowerCase()} image`} className="h-40 w-full rounded-xl" />
        )}
      </div>
      <DialogFooter>
        {dirty && (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setFrame(WHOLE)}>
            Whole image
          </Button>
        )}
        <DialogCancel disabled={pending} />
        <Button type="button" disabled={!dirty || pending || !cut} onClick={() => void save()}>
          {pending ? 'Saving…' : 'Save cropped copy'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
