import { Eraser, ImageUp, PenLine, RotateCw, Undo2 } from 'lucide-react'
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { drawInk, drawnPart, type Ink, readInk, readPhoto, toPng } from './signature-image'

// The candidate's signature for accepting online (the user, 2026-12-23): a photo or scan, cleaned here so only the ink is
// left (signature-image.ts), or drawn with a finger or mouse. Either way it is shown on the letter's own signature line -
// white paper in dark mode too - and given to `onChange` as the small PNG the server places on the letter.

type Mode = 'photo' | 'draw'
const MODES = [
  { value: 'photo', label: <span className="inline-flex items-center gap-1.5"><ImageUp className="size-3.5" aria-hidden /> Upload a photo</span> },
  { value: 'draw', label: <span className="inline-flex items-center gap-1.5"><PenLine className="size-3.5" aria-hidden /> Draw it</span> },
] as const satisfies readonly { value: Mode; label: ReactNode }[]

const MAX_PHOTO_BYTES = 20 * 1024 * 1024
const PROBLEM = {
  BLANK: 'We could not find a signature in this picture. Sign with a dark pen on plain white paper and take the photo from close by.',
  TOO_DARK: 'This picture is too dark to read. Take the photo in better light, with only the paper and your signature in it.',
}

export function SignatureField({ name, onChange }: { name: string; onChange: (signature: File | null) => void }) {
  const [mode, setMode] = useState<Mode>('photo')
  return (
    <div role="group" aria-label="Your signature" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center text-xs font-medium text-muted-foreground">
          Your signature
          <InfoTip label="How to add your signature">
            Sign on plain white paper with a dark pen and take a photo with only the signature in it. The paper, shadows and lines are removed here on
            your device - the photo itself is not sent. The signature is placed on your letter, as shown below.
          </InfoTip>
        </p>
        <SegmentedControl
          label="How to add your signature"
          value={mode}
          onChange={(next) => {
            setMode(next)
            onChange(null)
          }}
          options={MODES}
        />
      </div>
      {mode === 'photo' ? <PhotoSignature name={name} onChange={onChange} /> : <DrawnSignature name={name} onChange={onChange} />}
    </div>
  )
}

type PartProps = { name: string; onChange: (signature: File | null) => void }

// The end of the letter, as it will print: the signature on its line, the name under it
function Paper({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-white px-5 pt-3 pb-4 text-black sm:px-8">
      <div className="relative h-36 border-b border-black/50 sm:h-40">{children}</div>
      <p className="mt-1.5 text-xs text-black/60">Candidate's signature</p>
      <p className="text-sm font-semibold">{name}</p>
    </div>
  )
}

function PhotoSignature({ name, onChange }: PartProps) {
  const input = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<{ file: File; turns: number } | null>(null)
  const [ink, setInk] = useState<Ink | null>(null)
  const [strength, setStrength] = useState(0)
  const [shown, setShown] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // only the latest photo / strength counts
  const latest = useRef(0)

  useEffect(() => () => void (shown && URL.revokeObjectURL(shown)), [shown])

  async function show(from: Ink, at: number) {
    const run = ++latest.current
    const cleaned = drawInk(from, at)
    const png = cleaned.ok ? await toPng(cleaned.image) : null
    if (run !== latest.current) return
    setProblem(cleaned.ok ? null : PROBLEM[cleaned.reason])
    setShown(png && URL.createObjectURL(png))
    onChange(png)
  }

  async function read(file: File, turns: number) {
    const run = ++latest.current
    setPhoto({ file, turns })
    setProblem(null)
    setBusy(true)
    onChange(null)
    try {
      if (file.size > MAX_PHOTO_BYTES) throw new Error('too large')
      const pixels = await readPhoto(file, turns)
      if (run !== latest.current) return
      const next = readInk(pixels)
      setInk(next)
      await show(next, strength)
    } catch {
      if (run !== latest.current) return
      setInk(null)
      setShown(null)
      setProblem(
        file.size > MAX_PHOTO_BYTES
          ? 'This picture is larger than 20 MB. Please choose a smaller one.'
          : 'This picture could not be opened. Please choose a JPG or PNG photo, or draw your signature.',
      )
    } finally {
      setBusy(false)
    }
  }

  const choose = () => input.current?.click()
  return (
    <div className="space-y-3">
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label="Photo of your signature"
        onChange={(e) => {
          const file = e.target.files?.[0]
          // the same file can be chosen again
          e.target.value = ''
          if (file) void read(file, 0)
        }}
      />
      <Paper name={name}>
        {shown ? (
          <img
            src={shown}
            alt="Your signature as it will be on the letter"
            className={cn('absolute inset-x-0 bottom-0.5 mx-auto max-h-[92%] max-w-[92%] object-contain transition-opacity', busy && 'opacity-40')}
          />
        ) : (
          <button
            type="button"
            onClick={choose}
            disabled={busy}
            className="absolute inset-x-0 top-1 bottom-3 flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-black/30 text-sm font-medium outline-none hover:bg-black/[0.03] focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ImageUp className="size-5" aria-hidden />
            {busy ? 'Cleaning your signature…' : 'Choose or take a photo'}
            <span className="text-xs font-normal text-black/60">JPG or PNG, only the signature in it</span>
          </button>
        )}
      </Paper>
      {problem && (
        <p role="alert" className="text-sm text-negative-ink">
          {problem}
        </p>
      )}
      {photo && ink && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex min-w-52 flex-1 items-center gap-3 text-xs text-muted-foreground">
            Ink
            <input
              type="range"
              min={-1}
              max={1}
              step={0.1}
              value={strength}
              aria-label="Ink strength"
              aria-valuetext={strength < 0 ? 'Lighter' : strength > 0 ? 'Darker' : 'Normal'}
              className="h-9 min-w-0 flex-1 cursor-pointer accent-foreground"
              onChange={(e) => {
                const next = Number(e.target.value)
                setStrength(next)
                void show(ink, next)
              }}
            />
          </label>
          <div className="flex gap-1">
            <Button type="button" variant="ghost" size="sm" className="max-sm:h-9" disabled={busy} onClick={() => void read(photo.file, (photo.turns + 1) % 4)}>
              <RotateCw /> Turn
            </Button>
            <Button type="button" variant="ghost" size="sm" className="max-sm:h-9" disabled={busy} onClick={choose}>
              <ImageUp /> Another photo
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

type Point = { x: number; y: number }

// Points are kept as shares of the pad's width, so the drawing survives a turned phone
function DrawnSignature({ name, onChange }: PartProps) {
  const pad = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Point[][]>([])
  const drawing = useRef(false)
  const [count, setCount] = useState(0)

  function paint() {
    const canvas = pad.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const { width } = canvas
    context.clearRect(0, 0, width, canvas.height)
    context.strokeStyle = context.fillStyle = getComputedStyle(canvas).color
    context.lineCap = context.lineJoin = 'round'
    context.lineWidth = Math.max(2, width * 0.0055)
    for (const stroke of strokes.current) {
      const at = stroke.map((p) => ({ x: p.x * width, y: p.y * width }))
      const first = at[0]
      if (!first) continue
      context.beginPath()
      if (at.length === 1) {
        context.arc(first.x, first.y, context.lineWidth / 2, 0, Math.PI * 2)
        context.fill()
        continue
      }
      context.moveTo(first.x, first.y)
      // through the middle of each two points: a smooth line
      for (let i = 1; i < at.length - 1; i++) context.quadraticCurveTo(at[i]!.x, at[i]!.y, (at[i]!.x + at[i + 1]!.x) / 2, (at[i]!.y + at[i + 1]!.y) / 2)
      context.lineTo(at.at(-1)!.x, at.at(-1)!.y)
      context.stroke()
    }
  }

  // the canvas has the screen's own pixels, at least twice the size, so the printed ink is sharp
  useEffect(() => {
    const canvas = pad.current
    if (!canvas) return
    const observer = new ResizeObserver(() => {
      const scale = Math.max(2, window.devicePixelRatio)
      canvas.width = Math.round(canvas.clientWidth * scale)
      canvas.height = Math.round(canvas.clientHeight * scale)
      paint()
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  const pointOf = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.width }
  }
  async function give() {
    setCount(strokes.current.length)
    const image = pad.current && drawnPart(pad.current)
    const drawn = strokes.current
    const png = image ? await toPng(image) : null
    if (drawn === strokes.current) onChange(png)
  }
  function end() {
    if (!drawing.current) return
    drawing.current = false
    void give()
  }
  function change(next: Point[][]) {
    strokes.current = next
    paint()
    void give()
  }

  return (
    <div className="space-y-2">
      <Paper name={name}>
        {count === 0 && (
          <p aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-black/55">
            Sign here with your finger or mouse
          </p>
        )}
        <canvas
          ref={pad}
          role="img"
          aria-label={count ? 'Your drawn signature' : 'Signature pad, empty. Cannot draw? Upload a photo instead.'}
          className="absolute inset-0 size-full cursor-crosshair touch-none text-pen-ink"
          onPointerDown={(e) => {
            if (e.button !== 0 || drawing.current) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drawing.current = true
            strokes.current = [...strokes.current, [pointOf(e)]]
            setCount(strokes.current.length)
            paint()
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return
            strokes.current.at(-1)?.push(pointOf(e))
            paint()
          }}
          onPointerUp={end}
          onPointerCancel={end}
        />
      </Paper>
      <div className="flex justify-end gap-1">
        <Button type="button" variant="ghost" size="sm" className="max-sm:h-9" disabled={!count} onClick={() => change(strokes.current.slice(0, -1))}>
          <Undo2 /> Undo
        </Button>
        <Button type="button" variant="ghost" size="sm" className="max-sm:h-9" disabled={!count} onClick={() => change([])}>
          <Eraser /> Clear
        </Button>
      </div>
    </div>
  )
}
