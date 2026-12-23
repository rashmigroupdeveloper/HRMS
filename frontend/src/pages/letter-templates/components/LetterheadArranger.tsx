import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { fitPlacement, type ImageBox, type ImagePlacement, type ImageSize, PAGE, PLACED, type PlacedPart, PX } from './letter-pages'

// Arranging the letterhead (the user, 2026-12-23): over the first page, the header and the footer image each get a
// frame that is dragged to move the image and pulled by a corner to resize it (its proportions kept); the sheets below
// draw the image at that place on every page, and the letter's text follows (LetterEditor). Only the frames take the
// pointer - the letter stays editable around them. A place is always one the server accepts (fitPlacement): on the
// page, the header in the top 300 pt, the footer below 540 pt.
// Keyboard: arrow keys move the focused image by 1 pt (Shift: 10 pt), + and - resize it. Alt while dragging: no snapping.

export type ArrangedPart = { box: ImageBox; size: ImageSize }
type Corner = 'nw' | 'ne' | 'sw' | 'se'

const NAME: Record<PlacedPart, string> = { HEADER: 'Header', FOOTER: 'Footer' }
const CORNERS: { corner: Corner; className: string }[] = [
  { corner: 'nw', className: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize' },
  { corner: 'ne', className: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize' },
  { corner: 'sw', className: 'bottom-0 left-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize' },
  { corner: 'se', className: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize' },
]
// an edge within 4 pt of the page's edge, a side margin or the centre goes there
const SNAP = 4
const SNAP_X = [0, PAGE.side, PAGE.width - PAGE.side, PAGE.width]
const near = (value: number, to: number[]) => to.find((t) => Math.abs(value - t) <= SNAP)
// the edges that stay while a corner is pulled
const stays = (corner: Corner) => ({ rightStays: corner === 'nw' || corner === 'sw', bottomStays: corner === 'nw' || corner === 'ne' })

function snapMove(part: PlacedPart, asked: ImagePlacement, ratio: number): ImagePlacement {
  const centre = (PAGE.width - asked.width) / 2
  const left = near(asked.x, SNAP_X)
  const right = near(asked.x + asked.width, SNAP_X)
  const x = Math.abs(asked.x - centre) <= SNAP ? centre : left !== undefined ? left : right !== undefined ? right - asked.width : asked.x
  // the header's top to the page's top or the standard 18 pt; the footer's foot to the page's foot
  const top = part === 'HEADER' ? near(asked.y, [0, 18]) : undefined
  const foot = part === 'FOOTER' ? near(asked.y + asked.width * ratio, [PAGE.height]) : undefined
  return { x, y: top !== undefined ? top : foot !== undefined ? foot - asked.width * ratio : asked.y, width: asked.width }
}

export function LetterheadArranger({
  parts,
  onPlace,
  onReset,
}: {
  // the images that can be arranged, where each is drawn now
  parts: Partial<Record<PlacedPart, ArrangedPart>>
  onPlace: (part: PlacedPart, placement: ImagePlacement) => void
  // back to the standard place
  onReset: (part: PlacedPart) => void
}) {
  // the image being dragged or focused: its limit line shows
  const [dragging, setDragging] = useState<PlacedPart | null>(null)
  const [focused, setFocused] = useState<PlacedPart | null>(null)
  // ends a drag that is still running when the frames go away
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  function startDrag(part: PlacedPart, corner: Corner | null, event: React.PointerEvent<HTMLElement>) {
    const arranged = parts[part]
    if (!arranged || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.closest<HTMLElement>('[data-part]')?.focus()
    const { box: from, size } = arranged
    const ratio = size.height / size.width
    const start = { x: event.clientX, y: event.clientY }
    const move = (e: PointerEvent) => {
      // screen pixels -> points
      const dx = (e.clientX - start.x) / PX
      const dy = (e.clientY - start.y) / PX
      if (!corner) {
        const asked = { x: from.x + dx, y: from.y + dy, width: from.width }
        return onPlace(part, fitPlacement(part, e.altKey ? asked : snapMove(part, asked, ratio), size))
      }
      const pulled = stays(corner)
      // the pointer's longer way decides the new width
      const byX = pulled.rightStays ? -dx : dx
      const byY = (pulled.bottomStays ? -dy : dy) / ratio
      let width = Math.max(1, from.width + (Math.abs(byX) >= Math.abs(byY) ? byX : byY))
      const right = from.x + from.width
      if (!e.altKey) {
        const edge = near(pulled.rightStays ? right - width : from.x + width, SNAP_X)
        if (edge !== undefined) width = Math.max(1, pulled.rightStays ? right - edge : edge - from.x)
      }
      onPlace(part, fitPlacement(part, { x: pulled.rightStays ? right - width : from.x, y: pulled.bottomStays ? from.y + from.height - width * ratio : from.y, width }, size, pulled))
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stop.current = null
      setDragging(null)
    }
    stop.current?.()
    stop.current = end
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    setDragging(part)
  }

  function onKey(part: PlacedPart, event: React.KeyboardEvent) {
    const arranged = parts[part]
    if (!arranged) return
    const { box, size } = arranged
    const step = event.shiftKey ? 10 : 1
    const moved: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const grown: Record<string, number> = { '+': step, '=': step, '-': -step, _: -step }
    const by = moved[event.key]
    const grow = grown[event.key]
    if (!by && grow === undefined) return
    event.preventDefault()
    if (by) onPlace(part, fitPlacement(part, { x: box.x + by[0], y: box.y + by[1], width: box.width }, size))
    // the top-left corner stays
    else onPlace(part, fitPlacement(part, { x: box.x, y: box.y, width: Math.max(1, box.width + grow!) }, size, { rightStays: false, bottomStays: false }))
  }

  const shown = dragging ?? focused
  const limit = shown === 'HEADER' ? PLACED.headerBottomMax : shown === 'FOOTER' ? PLACED.footerTopMin : null
  const centred = dragging !== null && parts[dragging] !== undefined && Math.abs(parts[dragging].box.x + parts[dragging].box.width / 2 - PAGE.width / 2) < 0.02

  return (
    // After the letter's text in the paper, so it lies over it without a z-index of its own - and so under the sticky
    // toolbar. (A mouse press here is not "type at the end of the letter" - the paper's own handler.)
    <div role="group" aria-label="Arrange the letterhead" className="pointer-events-none absolute top-0 left-0 select-none" style={{ width: `${PAGE.width}pt`, height: PAGE.height * PX }} onMouseDown={(e) => e.stopPropagation()}>
      {limit !== null && (
        <div aria-hidden className="absolute inset-x-0 border-t border-dashed border-foreground/40" style={{ top: `${limit}pt` }}>
          <span className={cn('absolute right-2 rounded-md bg-hero px-1.5 py-0.5 text-xs text-hero-foreground', shown === 'HEADER' ? 'top-1' : 'bottom-1')}>
            {shown === 'HEADER' ? 'The header ends above this line' : 'The footer starts below this line'}
          </span>
        </div>
      )}
      {centred && <div aria-hidden className="absolute inset-y-0 left-1/2 border-l border-dashed border-foreground/40" />}
      {(['HEADER', 'FOOTER'] as const).map((part) => {
        const arranged = parts[part]
        if (!arranged) return null
        const { box } = arranged
        return (
          <div key={part} className="absolute" style={{ left: `${box.x}pt`, top: `${box.y}pt`, width: `${box.width}pt`, height: `${box.height}pt` }}>
            <div
              data-part={part}
              role="button"
              tabIndex={0}
              aria-label={`${NAME[part]} image, ${Math.round(box.width)} by ${Math.round(box.height)} points, ${Math.round(box.x)} from the left and ${Math.round(box.y)} from the top. Drag to move it, pull a corner to resize it; arrow keys move it, plus and minus resize it.`}
              className="pointer-events-auto absolute inset-0 cursor-move touch-none outline-1 outline-foreground/60 hover:outline-foreground focus-visible:outline-2 focus-visible:outline-foreground"
              onPointerDown={(e) => startDrag(part, null, e)}
              onKeyDown={(e) => onKey(part, e)}
              onFocus={() => setFocused(part)}
              onBlur={() => setFocused((current) => (current === part ? null : current))}
            >
              {CORNERS.map(({ corner, className }) => (
                // (a larger area than the square takes the pointer - a finger finds it)
                <span
                  key={corner}
                  aria-hidden
                  className={cn('absolute size-3 rounded-[3px] border border-foreground bg-card before:absolute before:-inset-2', className)}
                  onPointerDown={(e) => startDrag(part, corner, e)}
                />
              ))}
            </div>
            {/* its label, at the right end where a letter's text seldom reaches: below the header, above the footer -
                always on the page - with the way back to the standard place */}
            <span className={cn('pointer-events-auto absolute right-0 flex items-center gap-1.5 rounded-md bg-hero px-1.5 py-0.5 text-xs whitespace-nowrap text-hero-foreground', part === 'HEADER' ? 'top-full mt-2' : 'bottom-full mb-2')}>
              <span aria-hidden>
                {NAME[part]} · {Math.round(box.width)} × {Math.round(box.height)} pt{box.placed ? '' : ' · standard place'}
              </span>
              {box.placed && (
                <button type="button" aria-label={`Put the ${NAME[part].toLowerCase()} back in its standard place`} className="rounded-sm underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-hero-foreground/60" onClick={() => onReset(part)}>
                  Reset
                </button>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}
