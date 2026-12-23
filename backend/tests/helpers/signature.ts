import { crc32, deflateSync } from 'node:zlib'

// A made-up signature as the candidate's page sends it: a transparent PNG with a blue bar across the middle
export function signaturePng(width = 120, height = 40): File {
  const chunk = (type: string, bytes: Buffer) => {
    const result = Buffer.alloc(bytes.length + 12)
    result.writeUInt32BE(bytes.length)
    result.write(type, 4)
    bytes.copy(result, 8)
    result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
    return result
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  const rows = Buffer.alloc(height * (width * 4 + 1))
  for (let y = Math.floor(height * 0.4); y < height * 0.6; y++) {
    for (let x = 0; x < width; x++) rows.set([10, 31, 115, 255], y * (width * 4 + 1) + 1 + x * 4)
  }
  const bytes = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
  return new File([new Uint8Array(bytes)], 'signature.png', { type: 'image/png' })
}
