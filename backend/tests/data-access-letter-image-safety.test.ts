import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { crc32, deflateSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'
import { env } from '#core/config/env'
import { prisma } from '#core/db/prisma'
import { InvalidLetterImageError, validateLetterImage } from '#core/pdf/letter-images'
import { renderLetterPdf } from '#core/pdf/letter-pdf'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService } from '#modules/organization'
import { createCompany } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Synthetic two-pixel RGBA artwork; valid chunk checksums keep corruption probes specific to their pixel data.
function chunk(type: string, bytes: Buffer) {
  const result = Buffer.alloc(bytes.length + 12)
  result.writeUInt32BE(bytes.length)
  result.write(type, 4)
  bytes.copy(result, 8)
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
  return result
}
function png(filter = 0, damaged = false, interlaced = false) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(interlaced ? 8 : 2); header.writeUInt32BE(interlaced ? 8 : 1, 4); header[8] = 8; header[9] = 6; header[12] = interlaced ? 1 : 0
  const rows: number[] = []
  if (interlaced) {
    for (const [x, y, dx, dy] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const) {
      for (let row = y; row < 8; row += dy) {
        rows.push(filter)
        for (let col = x; col < 8; col += dx) rows.push(190, 60, 45, 128)
      }
    }
  } else rows.push(filter, 190, 60, 45, 255, 240, 190, 50, 128)
  const pixels = deflateSync(Buffer.from(rows))
  if (damaged) pixels[0] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))])
}
const valid = png()
const damaged = png(0, true)
const narrowHeader = Buffer.from(valid.subarray(16, 29))
narrowHeader[12] = 1
// Valid 2x1 Adam7 PNG: png-js mishandles its empty passes, so it must fail safely as unsupported.
const narrowInterlaced = Buffer.concat([valid.subarray(0, 8), chunk('IHDR', narrowHeader), chunk('IDAT', deflateSync(Buffer.from([0, 190, 60, 45, 255, 0, 240, 190, 50, 128]))), chunk('IEND', Buffer.alloc(0))])
// Synthetic 2x2 JPEG, generated from solid RGB pixels.
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDAooorxT7s/9k=', 'base64')
const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Synthetic letter preview' }] }] }
const file = (bytes: Uint8Array) => new File([new Uint8Array(bytes)], 'qa-artwork.png', { type: 'image/png' })

afterAll(() => prisma.$disconnect())

describe('letter image safety', () => {
  it('rejects signatures without image data, truncated PNGs, bad zlib and invalid row filters', async () => {
    for (const bytes of [valid.subarray(0, 8), valid.subarray(0, -4), damaged, png(5), narrowInterlaced, Buffer.from([255, 216, 255, 217])]) {
      await expect(validateLetterImage(bytes)).rejects.toBeInstanceOf(InvalidLetterImageError)
    }
    expect(await validateLetterImage(valid)).toBe('image/png')
    expect(await validateLetterImage(png(0, false, true))).toBe('image/png')
    expect(await validateLetterImage(jpeg)).toBe('image/jpeg')
    expect((await renderLetterPdf({ doc: body, title: 'JPEG and interlaced PNG', header: jpeg, footer: png(0, false, true) })).subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('rejects bad header, footer, company logo and signature bytes before PDFKit runs', async () => {
    for (const input of [
      { header: damaged }, { footer: damaged }, { companyIdentity: { name: 'QA', address: 'Synthetic address', logo: damaged } },
      { blocks: { signature: { kind: 'image' as const, data: damaged, width: 50 } } },
    ]) await expect(renderLetterPdf({ doc: body, title: 'Bad artwork', ...input })).rejects.toBeInstanceOf(InvalidLetterImageError)
    expect((await renderLetterPdf({ doc: body, title: 'Valid artwork', header: valid, footer: valid })).subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('keeps a child process alive after the PNG failure that previously escaped the PDF promise', async () => {
    const source = `
      import { renderLetterPdf } from './src/core/pdf/letter-pdf.ts';
      for (const data of ${JSON.stringify([damaged, png(5), narrowInterlaced].map(bytes => bytes.toString('base64')))}) {
        try { await renderLetterPdf({ doc: ${JSON.stringify(body)}, title: 'Bad', header: Buffer.from(data, 'base64') }); process.exit(2); }
        catch (error) { if (error.name !== 'InvalidLetterImageError') throw error; }
      }
      const good = await renderLetterPdf({ doc: ${JSON.stringify(body)}, title: 'Good', header: Buffer.from('${valid.toString('base64')}', 'base64') });
      await new Promise(resolve => setTimeout(resolve, 100));
      if (good.subarray(0,5).toString() !== '%PDF-') process.exit(3);
      console.log('recovered');
    `
    const result = await promisify(execFile)(process.execPath, ['--conditions=development', '--import', 'tsx', '--input-type=module', '-e', source], { cwd: resolve('.') })
    expect(result.stdout).toContain('recovered')
  })

  it('preserves template scope, refuses damaged uploads/reuse and returns a recoverable preview error for retained damage', async () => {
    const company = await createCompany(), other = await createCompany()
    const hr = userWith({ id: 0, employeeCode: 'QA' }, [{ access: { LETTER_TEMPLATES: 'WRITE', ORGANIZATION: 'WRITE' }, rows: [row(company.id, null, null)] }])
    const system = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
    const template = await letterTemplatesService.createTemplateFor(hr, { companyId: company.id, name: `Image QA ${company.id}`, kind: 'LETTER_OF_INTENT', body })
    const outside = await letterTemplatesService.createTemplateFor(system, { companyId: other.id, name: `Outside QA ${company.id}`, kind: 'LETTER_OF_INTENT', body })
    await expect(letterTemplatesService.uploadImageFor(hr, { id: outside.id, part: 'HEADER', file: file(valid) })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(letterTemplatesService.previewTemplateFor(hr, { id: outside.id, kind: 'LETTER_OF_INTENT', body })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    for (const part of ['HEADER', 'FOOTER', 'SIGNATURE'] as const) {
      await expect(letterTemplatesService.uploadImageFor(hr, { id: template.id, part, file: file(damaged) })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    }
    expect((await letterTemplatesService.getTemplateFor(hr, template.id))).toMatchObject({ ready: false, missing: ['HEADER', 'SIGNATURE'] })
    // the footer is optional (the user, 2026-12-14): a header and a stamp + signature make it ready
    await letterTemplatesService.uploadImageFor(hr, { id: template.id, part: 'HEADER', file: file(valid) })
    expect((await letterTemplatesService.getTemplateFor(hr, template.id))).toMatchObject({ ready: false, missing: ['SIGNATURE'] })
    await letterTemplatesService.uploadImageFor(hr, { id: template.id, part: 'SIGNATURE', file: file(valid) })
    expect((await letterTemplatesService.getTemplateFor(hr, template.id))).toMatchObject({ ready: true, missing: [], images: { footer: false } })
    await letterTemplatesService.uploadImageFor(hr, { id: template.id, part: 'FOOTER', file: file(valid) })
    const ready = await letterTemplatesService.getTemplateFor(hr, template.id)
    expect(ready.ready).toBe(true)
    const image = await prisma.letterheadImage.findUniqueOrThrow({ where: { id: ready.imageIds.header! } })
    // Simulate damaged historical storage on this test's own asset; restore it even if the assertion fails.
    const path = resolve(env.STORAGE_DIR, image.storageKey)
    await writeFile(path, damaged)
    try {
      await expect(letterTemplatesService.previewTemplateFor(hr, { id: template.id, kind: 'LETTER_OF_INTENT', body }))
        .rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('Upload a valid PNG or JPG') })
      await expect(letterTemplatesService.setImageFor(hr, { id: template.id, part: 'HEADER', imageId: image.id })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    } finally { await writeFile(path, valid) }
    const preview = await letterTemplatesService.previewTemplateFor(hr, { id: template.id, kind: 'LETTER_OF_INTENT', body })
    expect(Buffer.from(await preview.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')
    const current = await companiesService.getCompany(company.id)
    await expect(companiesService.uploadLogoFor(hr, { id: company.id, expectedUpdatedAt: current.updatedAt, file: file(damaged) })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect((await companiesService.getCompany(company.id)).hasLogo).toBe(false)
  })
})
