import ExcelJS from 'exceljs'

// One bordered sheet in the look of HR's own circulated lists (2026-12-28): navy header, 7.5pt Calibri, thin borders, every
// second row tinted - and nothing else (no filters, frozen rows, print notes or review sheet, unlike writeReport).

export type SheetValue = string | number | Date | { formula: string; result: number }
export type SheetColumn = { header: string; align?: 'center' | 'right'; bold?: boolean; numFmt?: string }

const FONT = { name: 'Calibri', family: 2, size: 7.5 }
const thin = { style: 'thin', color: { argb: 'FF000000' } } as const
const solid = (argb: string) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } }) as const

export async function writeBorderedSheet(columns: SheetColumn[], rows: SheetValue[][]): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook()
  const ws = workbook.addWorksheet('Sheet1', { properties: { defaultRowHeight: 14.4 } })
  columns.forEach((column, i) => {
    const cell = ws.getCell(1, i + 1)
    cell.value = column.header
    cell.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = solid('FF1F3864')
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    const last = i === columns.length - 1
    cell.border = {
      top: thin,
      ...(i === 0 && { left: thin }),
      right: last ? thin : { style: 'medium', color: { argb: i === 0 ? 'FFA6A6A6' : 'FF000000' } },
    }
  })
  rows.forEach((values, r) =>
    columns.forEach((column, i) => {
      const cell = ws.getCell(r + 2, i + 1)
      cell.value = values[i] ?? null
      cell.font = { ...FONT, bold: column.bold ?? false, color: { argb: 'FF000000' } }
      if (r % 2 === 1) cell.fill = solid('FFF2F5FA')
      cell.alignment = { vertical: 'middle', wrapText: true, ...(column.align && { horizontal: column.align }) }
      cell.border = { top: thin, left: thin, bottom: thin, right: thin }
      if (column.numFmt) cell.numFmt = column.numFmt
    }),
  )
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}
