import { inflateSync } from 'node:zlib'
import { PDFDocument } from 'pdf-lib'
import { detectFileType } from '#shared/utils/file-type'

export class InvalidLetterImageError extends Error {
  constructor(cause?: unknown) {
    super('This document image is damaged or unsupported. Upload a valid PNG or JPG image again.', { cause })
    this.name = 'InvalidLetterImageError'
  }
}

// png-js (used by PDFKit) throws from its asynchronous inflate/filter callback, outside the PDF promise.
// Check that exact pixel stream before handing bytes to it, including old retained artwork and company logos.
// This is validation only: it never changes artwork, strips alpha or rewrites retained assets.
function checkPng(bytes: Uint8Array) {
  const data = Buffer.from(bytes)
  if (data.toString('ascii', 12, 16) !== 'IHDR' || data.readUInt32BE(8) !== 13) throw new Error('Missing PNG header')
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20)
  const depth = data[24]!, color = data[25]!, interlace = data[28]!
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[color]
  const depths = color === 0 ? [1, 2, 4, 8, 16] : color === 3 ? [1, 2, 4, 8] : [8, 16]
  if (!width || !height || width * height > 16_000_000 || !channels || !depths.includes(depth)
    || data[26] !== 0 || data[27] !== 0 || interlace > 1) throw new Error('Unsupported PNG header')
  // png-js consumes a filter for empty Adam7 passes on narrow images, unlike the PNG specification.
  // Refuse these rather than passing valid-but-incompatible data into a callback that can throw.
  if (interlace && width < 5) throw new Error('Narrow interlaced PNG is unsupported by the renderer')
  const compressed: Buffer[] = []
  let ended = false
  for (let offset = 8; offset < data.length;) {
    if (offset + 12 > data.length) throw new Error('Truncated PNG chunk')
    const length = data.readUInt32BE(offset), end = offset + 12 + length
    if (end > data.length) throw new Error('Truncated PNG data')
    const type = data.toString('ascii', offset + 4, offset + 8)
    if (type === 'IHDR' && offset !== 8) throw new Error('Duplicate PNG header')
    if (type === 'IDAT') compressed.push(data.subarray(offset + 8, end - 4))
    if (type === 'IEND') {
      if (length || end !== data.length) throw new Error('Invalid PNG end')
      ended = true
      break
    }
    offset = end
  }
  if (!ended || !compressed.length) throw new Error('Incomplete PNG')
  const pixels = inflateSync(Buffer.concat(compressed), { maxOutputLength: 64 * 1024 * 1024 })
  // PNG scanlines, including the seven Adam7 passes. Each row starts with a filter byte, followed by packed samples.
  const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]]
  let offset = 0
  for (const [x = 0, y = 0, dx = 1, dy = 1] of passes) {
    const w = Math.max(0, Math.ceil((width - x) / dx)), h = Math.max(0, Math.ceil((height - y) / dy))
    if (!w || !h) continue
    const stride = 1 + Math.ceil(w * channels * depth / 8)
    for (let row = 0; row < h; row++) {
      if (offset + stride > pixels.length || pixels[offset]! > 4) throw new Error('Invalid PNG scanline')
      offset += stride
    }
  }
  if (offset !== pixels.length) throw new Error('Invalid PNG pixel length')
}

// The image's type and its size in pixels, once it has passed the checks
async function readLetterImage(bytes: Uint8Array) {
  try {
    const type = detectFileType(bytes)
    if (type === 'image/png') checkPng(bytes)
    else if (type !== 'image/jpeg') throw new Error('Not a PNG or JPEG')
    // The existing PDF library also checks image structure/dimensions before the PDFKit renderer sees it.
    // Its JPEG reader uses the entire backing ArrayBuffer, so detach pooled Buffers/subarrays first.
    const source = new Uint8Array(bytes)
    const pdf = await PDFDocument.create()
    const image = type === 'image/png' ? await pdf.embedPng(source) : await pdf.embedJpg(source)
    if (!image.width || !image.height || image.width * image.height > 16_000_000) throw new Error('Invalid image dimensions')
    if (type === 'image/jpeg' && (bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9)) throw new Error('Incomplete JPEG')
    return { type, width: image.width, height: image.height }
  } catch (cause) {
    throw new InvalidLetterImageError(cause)
  }
}

export async function validateLetterImage(bytes: Uint8Array): Promise<'image/png' | 'image/jpeg'> {
  return (await readLetterImage(bytes)).type
}

// The image's size in pixels (checked like validateLetterImage) - a placed header / footer's height follows from it
export async function letterImageSize(bytes: Uint8Array): Promise<{ width: number; height: number }> {
  const { width, height } = await readLetterImage(bytes)
  return { width, height }
}
