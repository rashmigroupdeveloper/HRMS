import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'
import { afterAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { placementProblem, renderLetterPdf } from '#core/pdf/letter-pdf'
import { letterTemplatesService } from '#modules/letter-templates'
import { createCompany } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// A header / footer image placed by hand (the user, 2026-12-23): what fits the page, where the PDF draws it and how the
// text follows, and what the template keeps when its image changes. Made-up artwork only.

function chunk(type: string, bytes: Buffer) {
  const result = Buffer.alloc(bytes.length + 12)
  result.writeUInt32BE(bytes.length)
  result.write(type, 4)
  bytes.copy(result, 8)
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
  return result
}
// a plain RGBA picture of `width` x `height` pixels
function png(width: number, height: number) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  const rows: number[] = []
  for (let y = 0; y < height; y++) {
    rows.push(0)
    for (let x = 0; x < width; x++) rows.push(190, 60, 45, 255)
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))])
}
const wide = png(4, 2) // twice as wide as tall
const square = png(2, 2)
const file = (bytes: Uint8Array, name: string) => new File([new Uint8Array(bytes)], name, { type: 'image/png' })

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const body = { type: 'doc', content: [paragraph('Made-up letter')] }
const longLetter = { type: 'doc', content: Array.from({ length: 70 }, (_, i) => paragraph(`Line ${i + 1}`)) }
const PAGE_HEIGHT = 841.89

// Each page of the PDF: where its images are drawn (points from the page's top-left corner) and where its first text
// sits (its baseline, from the top)
async function layoutOf(pdfBytes: Uint8Array) {
  const pdf = await PDFDocument.load(pdfBytes)
  return pdf.getPages().map((page) => {
    const contents = page.node.Contents()
    const streams = (contents instanceof PDFArray ? contents.asArray().map((ref) => pdf.context.lookup(ref)) : [contents]).filter((s) => s instanceof PDFRawStream)
    const text = streams.map((stream) => inflateSync(Buffer.from(stream.contents)).toString('latin1')).join('\n')
    // PDFKit draws an image as "w 0 0 -h x bottom cm /I1 Do", measured from the top of the page
    const images = [...text.matchAll(/([-\d.]+) 0 0 ([-\d.]+) ([-\d.]+) ([-\d.]+) cm\s*\/I\d+ Do/g)].map((m) => {
      const [width, minusHeight, x, bottom] = m.slice(1, 5).map(Number) as [number, number, number, number]
      return { x, y: bottom + minusHeight, width, height: -minusHeight }
    })
    const firstText = text.match(/1 0 0 1 ([-\d.]+) ([-\d.]+) Tm/)
    return { images, firstTextTop: firstText ? PAGE_HEIGHT - Number(firstText[2]) : null }
  })
}

afterAll(() => prisma.$disconnect())

describe('a header / footer image placed by hand', () => {
  it('fits only on the page: the header in the top 300 pt, the footer below 540 pt, at least 40 pt wide', () => {
    const size = { width: 4, height: 2 }
    expect(placementProblem('HEADER', { x: 0, y: 0, width: 595.28 }, size)).toBeNull()
    expect(placementProblem('HEADER', { x: 50, y: 18, width: 495.28 }, size)).toBeNull()
    expect(placementProblem('FOOTER', { x: 0, y: 544.25, width: 595.28 }, size)).toBeNull()
    // off the page
    expect(placementProblem('HEADER', { x: 200, y: 0, width: 500 }, size)).toContain('does not fit on the page')
    expect(placementProblem('FOOTER', { x: 0, y: 700, width: 400 }, size)).toContain('does not fit on the page')
    // on the page, but taking the letter's room
    expect(placementProblem('HEADER', { x: 0, y: 100, width: 500 }, size)).toContain('too far down')
    expect(placementProblem('FOOTER', { x: 0, y: 400, width: 200 }, size)).toContain('too far up')
    expect(placementProblem('HEADER', { x: 0, y: 0, width: 20 }, size)).toContain('too small')
  })

  it('is drawn where it was placed on every page, the text starting just below the header', async () => {
    const standard = await layoutOf(await renderLetterPdf({ doc: longLetter, title: 'Standard', header: wide, footer: wide }))
    // fitted into 495 x 78 pt, 18 pt from the top / 495 x 34 pt at the bottom, the text from 118 pt
    expect(standard[0]!.images).toEqual([{ x: 219.64, y: 18, width: 156, height: 78 }, { x: 263.64, y: 771.89, width: 68, height: 34 }])
    const standardTextTop = standard[0]!.firstTextTop!

    const placed = await layoutOf(await renderLetterPdf({
      doc: longLetter, title: 'Placed', header: wide, footer: wide,
      headerPlacement: { x: 0, y: 0, width: 595.28 }, footerPlacement: { x: 100, y: 700, width: 200 },
    }))
    expect(placed.length).toBeGreaterThan(standard.length) // less room a page: more pages
    for (const page of placed) expect(page.images).toEqual([{ x: 0, y: 0, width: 595.28, height: 297.64 }, { x: 100, y: 700, width: 200, height: 100 }])
    // the text's top: 22 pt below the header (297.64 + 22) instead of 118 pt
    expect(placed[0]!.firstTextTop! - standardTextTop).toBeCloseTo(297.64 + 22 - 118, 1)
    // from page 2 the first text is ":: 2 ::", 4 pt below the header
    expect(placed[1]!.firstTextTop!).toBeGreaterThan(297.64 + 4)
    expect(placed[1]!.firstTextTop!).toBeLessThan(297.64 + 22)

    // one of the two placed: the other stays in its standard place
    const headerOnly = await layoutOf(await renderLetterPdf({ doc: longLetter, title: 'Header placed', header: wide, footer: wide, headerPlacement: { x: 60, y: 30, width: 100 } }))
    expect(headerOnly[0]!.images).toEqual([{ x: 60, y: 30, width: 100, height: 50 }, { x: 263.64, y: 771.89, width: 68, height: 34 }])
    expect(headerOnly[0]!.firstTextTop! - standardTextTop).toBeCloseTo(30 + 50 + 22 - 118, 1)

    // a place that does not fit its image (it cannot be saved so) and a full-page letterhead: never used
    const ignored = await layoutOf(await renderLetterPdf({ doc: body, title: 'Ignored', header: wide, headerPlacement: { x: 0, y: 200, width: 500 } }))
    expect(ignored[0]!.images).toEqual([{ x: 219.64, y: 18, width: 156, height: 78 }])
    const fullPage = await layoutOf(await renderLetterPdf({ doc: body, title: 'Full page', header: wide, background: square, headerPlacement: { x: 60, y: 30, width: 100 } }))
    expect(fullPage[0]!.images).toEqual([{ x: 0, y: 0, width: 595.28, height: 841.89 }])
  })

  it('is saved with the template, refused off the page, and kept or reset when the image changes', async () => {
    const company = await createCompany()
    const hr = userWith({ id: 0, employeeCode: 'QA' }, [{ access: { LETTER_TEMPLATES: 'WRITE' }, rows: [row(company.id, null, null)] }])
    const template = await letterTemplatesService.createTemplateFor(hr, { companyId: company.id, name: `Placement QA ${company.id}`, kind: 'LETTER_OF_INTENT', body })
    expect(template.placement).toEqual({ header: null, footer: null })

    // no image: nothing to place
    await expect(letterTemplatesService.updateTemplateFor(hr, { id: template.id, headerPlacement: { x: 0, y: 0, width: 300 } })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('Choose a header image') })
    await letterTemplatesService.uploadImageFor(hr, { id: template.id, part: 'HEADER', file: file(wide, 'header.png') })
    await letterTemplatesService.uploadImageFor(hr, { id: template.id, part: 'FOOTER', file: file(wide, 'footer.png') })

    await expect(letterTemplatesService.updateTemplateFor(hr, { id: template.id, headerPlacement: { x: 0, y: 200, width: 500 } })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('too far down') })
    await expect(letterTemplatesService.updateTemplateFor(hr, { id: template.id, footerPlacement: { x: 0, y: 300, width: 200 } })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('too far up') })
    // (a preview of an unsaved place is checked the same)
    await expect(letterTemplatesService.previewTemplateFor(hr, { id: template.id, kind: 'LETTER_OF_INTENT', body, headerPlacement: { x: 400, y: 0, width: 400 } })).rejects.toMatchObject({ code: 'BAD_REQUEST', message: expect.stringContaining('does not fit on the page') })

    const header = { x: 0, y: 0, width: 400 } // 400 x 200 pt with the wide image
    const footer = { x: 100, y: 700, width: 200 }
    const saved = await letterTemplatesService.updateTemplateFor(hr, { id: template.id, headerPlacement: header, footerPlacement: footer })
    expect(saved.placement).toEqual({ header, footer })
    // another edit leaves the places alone
    expect((await letterTemplatesService.updateTemplateFor(hr, { id: template.id, name: `Placement QA ${company.id} b` })).placement).toEqual({ header, footer })

    // the preview draws the saved place - or the one sent with it, saved or not
    const pdfOf = async (input: object) => Buffer.from(await (await letterTemplatesService.previewTemplateFor(hr, { id: template.id, kind: 'LETTER_OF_INTENT', body, ...input })).arrayBuffer())
    expect((await layoutOf(await pdfOf({})))[0]!.images).toEqual([{ x: 0, y: 0, width: 400, height: 200 }, { x: 100, y: 700, width: 200, height: 100 }])
    expect((await layoutOf(await pdfOf({ headerPlacement: { x: 10, y: 10, width: 100 }, footerPlacement: null })))[0]!.images).toEqual([{ x: 10, y: 10, width: 100, height: 50 }, { x: 263.64, y: 771.89, width: 68, height: 34 }])

    // a new header that still fits where the old one was (400 wide: 400 tall - too tall; so first one that fits)
    const narrowed = await letterTemplatesService.updateTemplateFor(hr, { id: template.id, headerPlacement: { x: 0, y: 0, width: 250 } })
    const fits = await letterTemplatesService.uploadImageFor(hr, { id: template.id, part: 'HEADER', file: file(square, 'header-square.png') })
    expect(fits.placement).toEqual({ header: { x: 0, y: 0, width: 250 }, footer }) // 250 x 250 pt: inside the top 300 pt
    expect(fits.imageIds.header).not.toBe(narrowed.imageIds.header)

    // back to the wide one, moved lower: the square one does not fit there -> the standard place again, the footer untouched
    await letterTemplatesService.setImageFor(hr, { id: template.id, part: 'HEADER', imageId: narrowed.imageIds.header! })
    await letterTemplatesService.updateTemplateFor(hr, { id: template.id, headerPlacement: { x: 0, y: 100, width: 300 } }) // 300 x 150 pt, ends at 250
    const reset = await letterTemplatesService.setImageFor(hr, { id: template.id, part: 'HEADER', imageId: fits.imageIds.header! })
    expect(reset.placement).toEqual({ header: null, footer })

    // null = back to the standard place; taking the image away forgets its place
    expect((await letterTemplatesService.updateTemplateFor(hr, { id: template.id, footerPlacement: null })).placement.footer).toBeNull()
    await letterTemplatesService.updateTemplateFor(hr, { id: template.id, footerPlacement: footer })
    expect((await letterTemplatesService.setImageFor(hr, { id: template.id, part: 'FOOTER', imageId: null })).placement.footer).toBeNull()

    // a new template: the place of a picked image is saved with it, and checked against that image
    const pickedIds = { header: narrowed.imageIds.header! }
    await expect(letterTemplatesService.createTemplateFor(hr, { companyId: company.id, name: `Placement QA ${company.id} c`, kind: 'LETTER_OF_INTENT', body, imageIds: pickedIds, headerPlacement: { x: 0, y: 250, width: 300 } })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const created = await letterTemplatesService.createTemplateFor(hr, { companyId: company.id, name: `Placement QA ${company.id} c`, kind: 'LETTER_OF_INTENT', body, imageIds: pickedIds, headerPlacement: header })
    expect(created.placement).toEqual({ header, footer: null })
  })

  it('is changed only by someone who may change the template', async () => {
    const company = await createCompany(), other = await createCompany()
    const owner = userWith({ id: 0, employeeCode: 'QA' }, [{ access: { LETTER_TEMPLATES: 'WRITE' }, rows: [row(company.id, null, null)] }])
    const outsider = userWith({ id: 0, employeeCode: 'QB' }, [{ access: { LETTER_TEMPLATES: 'WRITE' }, rows: [row(other.id, null, null)] }])
    const viewer = userWith({ id: 0, employeeCode: 'QC' }, [{ access: { LETTER_TEMPLATES: 'READ' }, rows: [row(company.id, null, null, 'READ')] }])
    const template = await letterTemplatesService.createTemplateFor(owner, { companyId: company.id, name: `Placement scope ${company.id}`, kind: 'LETTER_OF_INTENT', body })
    await letterTemplatesService.uploadImageFor(owner, { id: template.id, part: 'HEADER', file: file(wide, 'header.png') })
    const place = { headerPlacement: { x: 0, y: 0, width: 300 } }
    // another company's template reads as not there; View alone may not change
    await expect(letterTemplatesService.updateTemplateFor(outsider, { id: template.id, ...place })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(letterTemplatesService.updateTemplateFor(viewer, { id: template.id, ...place })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect((await letterTemplatesService.getTemplateFor(owner, template.id)).placement.header).toBeNull()
    expect((await letterTemplatesService.updateTemplateFor(owner, { id: template.id, ...place })).placement.header).toEqual(place.headerPlacement)
  })
})
