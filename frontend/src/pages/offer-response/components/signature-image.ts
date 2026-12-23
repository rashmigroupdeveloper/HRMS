// Turns a photo or scan of a signature into clean ink on a transparent background, in the browser (the photo itself never
// leaves the device). `readInk` does the slow part once; `drawInk` applies the strength the candidate picks.
//
// 1. The paper: each colour channel is "closed" (local maximum, then local minimum) with a window wider than a pen stroke.
//    Strokes disappear, while shadows, folds, uneven light and a dark table stay - so they count as paper, not as ink.
// 2. How dark a pixel is against its own piece of paper, 0-1, by its strongest channel: blue ink on yellowish paper works.
// 3. A soft threshold relative to the pen's own darkness: ruled lines and grain are far lighter than the pen.
// 4. Specks, and shapes cut off by the edge of the picture, are removed.
// 5. One ink colour - the pen's own hue, white-balanced by the paper and darkened enough to read on the letter.

export type Pixels = { data: Uint8ClampedArray; width: number; height: number }
export type Ink = { dark: Float32Array; width: number; height: number; level: number; colour: [number, number, number] }
export type Cleaned = { ok: true; image: Pixels } | { ok: false; reason: 'BLANK' | 'TOO_DARK' }

// The longest side a photo is reduced to before cleaning
export const WORK_SIZE = 1200
// The largest picture sent (offer-letters.service.ts refuses more than 1200 x 600)
const OUTPUT = { width: 900, height: 300 }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

// Local maximum (or minimum) in a window of 2 x radius + 1, along rows, then columns; the same work for any radius
function extreme(source: Float32Array, width: number, height: number, radius: number, max: boolean): Float32Array {
  const sign = max ? 1 : -1
  const run = (from: Float32Array, length: number, lines: number, step: number, lineStep: number) => {
    const to = new Float32Array(from.length)
    const queue = new Int32Array(length)
    for (let line = 0; line < lines; line++) {
      const start = line * lineStep
      let head = 0
      let tail = 0
      for (let i = 0; i < length + radius; i++) {
        if (i < length) {
          const value = from[start + i * step]! * sign
          while (tail > head && from[start + queue[tail - 1]! * step]! * sign <= value) tail--
          queue[tail++] = i
        }
        const centre = i - radius
        if (centre < 0) continue
        while (queue[head]! < centre - radius) head++
        to[start + centre * step] = from[start + queue[head]! * step]!
      }
    }
    return to
  }
  return run(run(source, width, height, 1, width), height, width, width, 1)
}

// The average over a (2 x radius + 1) square: takes the grain out
function blur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const run = (from: Float32Array, length: number, lines: number, step: number, lineStep: number) => {
    const to = new Float32Array(from.length)
    for (let line = 0; line < lines; line++) {
      const start = line * lineStep
      const at = (i: number) => from[start + clamp(i, 0, length - 1) * step]!
      let sum = 0
      for (let i = -radius; i <= radius; i++) sum += at(i)
      for (let i = 0; i < length; i++) {
        to[start + i * step] = sum / (2 * radius + 1)
        sum += at(i + radius + 1) - at(i - radius)
      }
    }
    return to
  }
  return run(run(source, width, height, 1, width), height, width, width, 1)
}

export function readInk({ data, width, height }: Pixels): Ink {
  const size = width * height
  const radius = Math.max(6, Math.round(Math.max(width, height) * 0.022))
  const dark = new Float32Array(size)
  const balanced: Float32Array[] = []
  for (let channel = 0; channel < 3; channel++) {
    const values = new Float32Array(size)
    // a transparent picture lies on white paper
    for (let i = 0; i < size; i++) values[i] = 255 - ((255 - data[i * 4 + channel]!) * data[i * 4 + 3]!) / 255
    const smooth = blur(values, width, height, 1)
    const paper = blur(extreme(extreme(smooth, width, height, radius, true), width, height, radius, false), width, height, 3)
    const ratio = new Float32Array(size)
    for (let i = 0; i < size; i++) {
      ratio[i] = clamp(smooth[i]! / Math.max(paper[i]!, 1), 0, 1)
      // dark surroundings (a table, a deep shadow) only give noise
      if (paper[i]! > 45) dark[i] = Math.max(dark[i]!, 1 - ratio[i]!)
    }
    balanced.push(ratio)
  }

  // the pen's darkness: the level only the darkest 0.4% of the picture reaches
  const histogram = new Uint32Array(256)
  for (let i = 0; i < size; i++) histogram[Math.floor(dark[i]! * 255)]!++
  let level = 255
  for (let count = 0; level > 0; level--) if ((count += histogram[level]!) >= size * 0.004) break
  const penLevel = level / 255

  // the pen's colour: the average of its darkest pixels
  const sum = [0, 0, 0]
  let count = 0
  for (let i = 0; i < size; i++) {
    if (dark[i]! < penLevel * 0.8) continue
    count++
    for (let c = 0; c < 3; c++) sum[c]! += balanced[c]![i]! * 255
  }
  const average = sum.map((s) => s / Math.max(count, 1))
  const brightness = 0.3 * average[0]! + 0.59 * average[1]! + 0.11 * average[2]!
  const spread = Math.max(...average) - Math.min(...average)
  // nearly grey = a black pen or a pencil; a coloured pen keeps its hue, a little stronger
  const colour = average.map((value) => clamp((spread < 22 ? 24 : 46) + (value - brightness) * (spread < 22 ? 0.3 : 1.25), 0, 170)) as Ink['colour']
  return { dark, width, height, level: penLevel, colour }
}

// `strength`: -1 (thinner, less of the paper's marks) to 1 (a faint pen comes out stronger); 0 suits most photos
export function drawInk({ dark, width, height, level, colour }: Ink, strength: number): Cleaned {
  if (level < 0.12) return { ok: false, reason: 'BLANK' }
  const shift = 1.6 ** -strength
  const low = clamp(level * 0.34 * shift, 0.05, 0.9)
  const high = clamp(level * 0.62 * shift, low + 0.04, 0.95)
  const size = width * height
  const alpha = new Float32Array(size)
  for (let i = 0; i < size; i++) {
    const t = clamp((dark[i]! - low) / (high - low), 0, 1)
    alpha[i] = t * t * (3 - 2 * t)
  }

  // the connected shapes of the ink
  const shape = new Int32Array(size)
  const shapes: { area: number; edge: boolean; line: boolean }[] = [{ area: 0, edge: false, line: false }]
  const stack: number[] = []
  let total = 0
  for (let first = 0; first < size; first++) {
    if (shape[first] || alpha[first]! < 0.5) continue
    const id = shapes.length
    let area = 0
    let left = width
    let right = 0
    let top = height
    let bottom = 0
    shape[first] = id
    stack.push(first)
    while (stack.length) {
      const at = stack.pop()!
      const x = at % width
      const y = (at - x) / width
      area++
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx
          if (shape[next] || alpha[next]! < 0.5) continue
          shape[next] = id
          stack.push(next)
        }
      }
    }
    total += area
    shapes.push({
      area,
      edge: left <= 1 || top <= 1 || right >= width - 2 || bottom >= height - 2,
      // a ruled line or the paper's edge, right across the picture
      line: (right - left > width * 0.85 && bottom - top < height * 0.05) || (bottom - top > height * 0.85 && right - left < width * 0.05),
    })
  }
  if (total > size * 0.3) return { ok: false, reason: 'TOO_DARK' }
  const largest = Math.max(...shapes.map((s) => (s.line ? 0 : s.area)))
  const keep = shapes.map((s) => s.area >= Math.max(8, largest * 0.004) && !s.line && (!s.edge || s.area === largest))

  // the kept shapes with their soft edges (up to 2 pixels), and the box around them
  let left = width
  let right = -1
  let top = height
  let bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      if (!alpha[at]) continue
      let kept = keep[shape[at]!]!
      if (!shape[at]) {
        for (let ny = Math.max(0, y - 2); !kept && ny <= Math.min(height - 1, y + 2); ny++) {
          for (let nx = Math.max(0, x - 2); !kept && nx <= Math.min(width - 1, x + 2); nx++) kept = keep[shape[ny * width + nx]!]!
        }
      }
      if (!kept) {
        alpha[at] = 0
        continue
      }
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  // nothing, or no more than a dot
  if (Math.max(right - left, bottom - top) < Math.max(width, height) * 0.04) return { ok: false, reason: 'BLANK' }

  const pad = 3
  left = Math.max(0, left - pad)
  top = Math.max(0, top - pad)
  const outWidth = Math.min(width - 1, right + pad) - left + 1
  const outHeight = Math.min(height - 1, bottom + pad) - top + 1
  const data = new Uint8ClampedArray(outWidth * outHeight * 4)
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const to = (y * outWidth + x) * 4
      data[to] = colour[0]
      data[to + 1] = colour[1]
      data[to + 2] = colour[2]
      data[to + 3] = alpha[(y + top) * width + x + left]! * 255
    }
  }
  return { ok: true, image: { data, width: outWidth, height: outHeight } }
}

// --- In the browser ---

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('No canvas')
  context.imageSmoothingQuality = 'high'
  return { canvas, context }
}

// A chosen file as pixels, turned `quarterTurns` x 90 degrees; throws when the browser cannot read the picture (e.g. HEIC)
export async function readPhoto(file: File, quarterTurns: number): Promise<Pixels> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, WORK_SIZE / Math.max(bitmap.width, bitmap.height))
    const width = bitmap.width * scale
    const height = bitmap.height * scale
    const sideways = quarterTurns % 2 === 1
    const { canvas, context } = canvasOf(sideways ? height : width, sideways ? width : height)
    context.translate(canvas.width / 2, canvas.height / 2)
    context.rotate((quarterTurns * Math.PI) / 2)
    context.drawImage(bitmap, -width / 2, -height / 2, width, height)
    return context.getImageData(0, 0, canvas.width, canvas.height)
  } finally {
    bitmap.close()
  }
}

// The PNG that is sent and placed on the letter
export function toPng(image: Pixels): Promise<File> {
  const source = canvasOf(image.width, image.height)
  source.context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  const scale = Math.min(1, OUTPUT.width / image.width, OUTPUT.height / image.height)
  const target = canvasOf(image.width * scale, image.height * scale)
  target.context.drawImage(source.canvas, 0, 0, target.canvas.width, target.canvas.height)
  return new Promise((resolve, reject) =>
    target.canvas.toBlob((blob) => (blob ? resolve(new File([blob], 'signature.png', { type: 'image/png' })) : reject(new Error('No picture'))), 'image/png'),
  )
}

// The drawn part of the signature pad, cut out; null when nothing (or only a dot) is drawn
export function drawnPart(canvas: HTMLCanvasElement): Pixels | null {
  const context = canvas.getContext('2d')
  if (!context) return null
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
  let left = width
  let right = -1
  let top = height
  let bottom = -1
  for (let i = 0; i < width * height; i++) {
    if (!data[i * 4 + 3]) continue
    const x = i % width
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, (i - x) / width)
    bottom = Math.max(bottom, (i - x) / width)
  }
  if (Math.max(right - left, bottom - top) < width * 0.05) return null
  return context.getImageData(left, top, right - left + 1, bottom - top + 1)
}
