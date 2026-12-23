import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFPage, PDFString, rgb, StandardFonts } from 'pdf-lib'
import type { Content } from 'pdfmake'
import { PEN_INK, printable } from './fill-pdf.js'

// The reader's signature on a letter (the user, 2026-12-23): letter-pdf.ts leaves a box for it beside the sender's stamp,
// and signPdf later places the signature there on a copy of the finished PDF. Knows nothing about whose letter it is.
//
// Where the box is travels inside the PDF: two named destinations (invisible, nothing to click) mark its caption and its
// date line, so the signature lands in it whatever the template's wording and page. A PDF without them (written before)
// gets a signed page of its own at the end.

const CAPTION_MARK = 'signature-caption'
const DATE_MARK = 'signature-date'

// In points. The signature stands on the line, in the free space above it
const BOX_WIDTH = 190
const SPACE = 52
const LINE_GAP = 4
const DATE_LABEL = 'Date: '
const CAPTION_SIZE = 9

export type SignatureBox = { caption: string; name: string }

// The empty box, as a column at the right of the sender's stamp
export function signatureBoxContent({ caption, name }: SignatureBox): Content {
  return {
    width: BOX_WIDTH,
    stack: [
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: BOX_WIDTH, y2: 0, lineWidth: 0.7, lineColor: '#555555' }], margin: [0, SPACE, 0, LINE_GAP] },
      { text: caption, id: CAPTION_MARK, fontSize: CAPTION_SIZE, color: '#555555' },
      { text: name, bold: true },
      { text: DATE_LABEL, id: DATE_MARK, fontSize: CAPTION_SIZE, color: '#555555' },
    ],
  } as Content
}

type Mark = { page: PDFPage; x: number; y: number }

// The named destinations of the PDF: name -> page and position (from the bottom-left corner)
function marksOf(pdf: PDFDocument): Map<string, Mark> {
  const marks = new Map<string, Mark>()
  const names = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.lookupMaybe(PDFName.of('Dests'), PDFDict)?.lookupMaybe(PDFName.of('Names'), PDFArray)
  for (let i = 0; names && i + 1 < names.size(); i += 2) {
    const name = names.lookup(i)
    const target = names.lookup(i + 1)
    const place = target instanceof PDFDict ? target.lookup(PDFName.of('D')) : target
    if (!(name instanceof PDFString || name instanceof PDFHexString) || !(place instanceof PDFArray)) continue
    const page = pdf.getPages().find((p) => p.ref === place.get(0))
    const x = place.lookup(2)
    const y = place.lookup(3)
    if (page && x instanceof PDFNumber && y instanceof PDFNumber) marks.set(name.decodeText(), { page, x: x.asNumber(), y: y.asNumber() })
  }
  return marks
}

export type Signing = {
  // PNG with a transparent background, checked by the caller
  signature: Uint8Array
  name: string
  // "23 Dec 2026, 11:10 IST"
  signedAt: string
  // the page added to a PDF without a signature box
  page: { title: string; lines: string[]; caption: string }
}

// A copy of the PDF with the signature and the date on it; the given bytes are not changed
export async function signPdf(original: Uint8Array, { signature, name, signedAt, page: added }: Signing): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original)
  const image = await pdf.embedPng(new Uint8Array(signature))
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const ink = rgb(...PEN_INK)

  // fitted into the free space, in proportion, centred over the line and standing on it
  const place = (page: PDFPage, x: number, lineY: number) => {
    const scale = Math.min((BOX_WIDTH - 16) / image.width, (SPACE - 4) / image.height)
    const width = image.width * scale
    page.drawImage(image, { x: x + (BOX_WIDTH - width) / 2, y: lineY + 1, width, height: image.height * scale })
  }

  const marks = marksOf(pdf)
  const caption = marks.get(CAPTION_MARK)
  const date = marks.get(DATE_MARK)
  if (caption && date) {
    place(caption.page, caption.x, caption.y + LINE_GAP)
    date.page.drawText(`${signedAt} - signed online`, { x: date.x + font.widthOfTextAtSize(DATE_LABEL, CAPTION_SIZE) + 1, y: date.y - CAPTION_SIZE, size: 8.5, font, color: ink })
    return pdf.save()
  }

  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const page = pdf.addPage([595.28, 841.89])
  const left = 50
  let y = 760
  const write = (text: string, size = 10.5, face = font, color = rgb(0.11, 0.11, 0.12)) => {
    // wrapped to the text width
    let row = ''
    const flush = () => {
      if (row) page.drawText(row, { x: left, y, size, font: face, color })
      y -= size * 1.5
      row = ''
    }
    for (const word of printable(text).split(' ')) {
      if (row && face.widthOfTextAtSize(`${row} ${word}`, size) > 495) flush()
      row = row ? `${row} ${word}` : word
    }
    flush()
  }
  write(added.title, 15, bold)
  y -= 10
  for (const line of added.lines) write(line)
  y -= SPACE + 20
  page.drawLine({ start: { x: left, y }, end: { x: left + BOX_WIDTH, y }, thickness: 0.7, color: rgb(0.33, 0.33, 0.33) })
  place(page, left, y)
  y -= 14
  write(added.caption, CAPTION_SIZE, font, rgb(0.33, 0.33, 0.33))
  write(name, 10.5, bold)
  write(`${DATE_LABEL}${signedAt} - signed online`, CAPTION_SIZE, font, ink)
  return pdf.save()
}
