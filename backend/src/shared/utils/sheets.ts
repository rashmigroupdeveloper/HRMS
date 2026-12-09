// Reading a sheet somebody else made - HR's salary sheet, the old payroll's monthly register (2026-12-08): what a cell
// holds, and whom an employee number means. Pure rules, shared by every feature that takes such a sheet - one copy.

// A cell as the Excel reader gives it
export type SheetCell = string | number | Date | null

export const cellText = (cell: SheetCell | undefined) => (cell === null || cell === undefined || cell instanceof Date ? '' : String(cell).trim())

// A heading without its "- Monthly" / "- Annually" ending, case and punctuation: "MEDICAL ALLOWANCE - Monthly" -> "medical allowance"
export const plainHeading = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/\s*-\s*(monthly|annually|yearly|annual|id|name)\s*$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

// A cell as an amount in paise: empty = 0; a number, or text like "12,500.50" - anything else, or more than 2 decimals,
// is a problem (never rounded here). An amount below zero is a problem too unless `signed` (a register writes some
// deductions with a minus sign).
export function amountOf(cell: SheetCell, signed = false): { paise: number } | { problem: string } {
  if (cell === null) return { paise: 0 }
  if (cell instanceof Date) return { problem: 'is a date, not an amount' }
  const text = typeof cell === 'number' ? '' : cell.replace(/[,\s₹]/g, '')
  if (typeof cell !== 'number' && (text === '' || text === '-')) return { paise: 0 }
  const value = typeof cell === 'number' ? cell : /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
  if (!Number.isFinite(value)) return { problem: `"${String(cell).slice(0, 30)}" is not an amount` }
  if (value < 0 && !signed) return { problem: 'is below zero' }
  if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return { problem: 'has more than 2 decimals - round it in the sheet' }
  return { paise: Math.round(value * 100) }
}

// A cell as a number of days (26, 25.5): empty = nothing given
export function daysOf(cell: SheetCell): { days: number | null } | { problem: string } {
  if (cell === null) return { days: null }
  const value = typeof cell === 'number' ? cell : cell instanceof Date ? NaN : /^\d+(\.\d+)?$/.test(cell.replace(/\s/g, '')) ? Number(cell.replace(/\s/g, '')) : NaN
  if (!Number.isFinite(value) || value < 0 || value > 31) return { problem: `"${cell instanceof Date ? 'a date' : String(cell).slice(0, 30)}" is not a number of days` }
  return { days: value }
}

// An employee number as letters + number with the leading zeros apart: "rml-012345" and "RML12345" give the same key
export function codeKey(code: string) {
  const match = /^([A-Z]+)0*(\d+)$/.exec(code.toUpperCase().replace(/[^A-Z0-9]/g, ''))
  return match ? `${match[1]}:${match[2]}` : null
}

// Whether a name in the sheet is the name on record: the words of one are all among the words of the other (a middle
// name left out, initials), or the sheet's first and last words are both on record - case, dots and single letters apart
const nameWords = (name: string) => name.toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter((word) => word.length > 1)
export function sameName(inSheet: string, onRecord: string) {
  const [sheet, record] = [nameWords(inSheet), nameWords(onRecord)]
  if (!sheet.length || !record.length) return false
  const within = (some: string[], all: string[]) => some.every((word) => all.includes(word))
  return within(sheet, record) || within(record, sheet) || (sheet.length > 1 && record.includes(sheet[0]!) && record.includes(sheet.at(-1)!))
}

// Whom a number written in a sheet means, among these people: as written (or by another code of theirs - one retired by
// a company transfer), else - sheets write RML12345 for RML012345 - by the same letters and the same number with the
// leading zeros apart, when exactly one of them has it. `byNumber`: found that second way - the caller then asks the
// NAME to agree (`sameName`) before trusting it: nothing lands on someone on the number alone.
export function numberMatcher<P extends { employeeCode: string }>(people: P[], otherCodes: { employeeCode: string; person: P }[] = []) {
  const exact = new Map<string, P>([...otherCodes.map((c) => [c.employeeCode.toUpperCase(), c.person] as const), ...people.map((p) => [p.employeeCode.toUpperCase(), p] as const)])
  const byKey = new Map<string, P[]>()
  for (const person of people) {
    const key = codeKey(person.employeeCode)
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), person])
  }
  return (typed: string): { found: P; byNumber: boolean } | { found: null; several: boolean } => {
    const asWritten = exact.get(typed.trim().toUpperCase())
    if (asWritten) return { found: asWritten, byNumber: false }
    const same = byKey.get(codeKey(typed) ?? '') ?? []
    return same.length === 1 ? { found: same[0]!, byNumber: true } : { found: null, several: same.length > 1 }
  }
}

// Whether a heading names the employee number, or the employee's name
export const isNumberHeading = (heading: string) => /^(employee|emp) ?(no|number|code|id)( |$)/.test(plainHeading(heading)) || ['ecode', 'employeeno', 'empcode'].includes(plainHeading(heading))
export const isNameHeading = (heading: string) => /^((employee|emp) )?name$/.test(plainHeading(heading))

// How many rows have a value, and a number, in each column of a sheet read by position - what the "say what each column
// is" table shows (one copy: the opening salaries, the register comparison, the opening tax figures, the loans)
export function columnsOf(grid: { headings: string[]; rows: { cells: SheetCell[] }[] }) {
  const width = Math.max(grid.headings.length, ...grid.rows.map((row) => row.cells.length))
  return Array.from({ length: width }, (_, index) => {
    const cells = grid.rows.map((row) => row.cells[index] ?? null).filter((cell) => cell !== null)
    return { index, heading: grid.headings[index] || `Column ${index + 1}`, filled: cells.length, numeric: cells.filter((cell) => typeof cell === 'number').length }
  })
}

// A cell as a whole number that counts something (instalments): empty = nothing given
export function wholeOf(cell: SheetCell): { whole: number | null } | { problem: string } {
  if (cell === null) return { whole: null }
  const text = typeof cell === 'string' ? cell.replace(/[,\s]/g, '') : ''
  const value = typeof cell === 'number' ? cell : cell instanceof Date ? NaN : /^\d+$/.test(text) ? Number(text) : NaN
  if (!Number.isInteger(value) || value < 0) return { problem: `"${cell instanceof Date ? 'a date' : String(cell).slice(0, 30)}" is not a whole number` }
  return { whole: value }
}

// A cell as a number with decimals (a rate): empty = nothing given
export function numberOf(cell: SheetCell): { number: number | null } | { problem: string } {
  if (cell === null) return { number: null }
  const text = typeof cell === 'string' ? cell.replace(/[,\s%]/g, '') : ''
  const value = typeof cell === 'number' ? cell : cell instanceof Date ? NaN : /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
  if (!Number.isFinite(value) || value < 0) return { problem: `"${cell instanceof Date ? 'a date' : String(cell).slice(0, 30)}" is not a number` }
  return { number: value }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const utcDay = (year: number, month: number, date: number) => {
  const day = new Date(Date.UTC(year, month, date))
  return year >= 1990 && year <= 2100 && day.getUTCFullYear() === year && day.getUTCMonth() === month && day.getUTCDate() === date ? day : null
}
const monthIndex = (name: string) => MONTHS.indexOf(name.toLowerCase().slice(0, 3))

// A cell as a calendar day (midnight UTC): a date cell, or text that can only be read one way - 2026-11-30, 30-Nov-2026,
// 30 November 2026. Text like 05/06/2026 is refused: it reads as 5 June or 6 May depending on who wrote it. Empty =
// nothing given.
export function dayOf(cell: SheetCell): { day: Date | null } | { problem: string } {
  if (cell === null) return { day: null }
  if (cell instanceof Date) {
    const day = utcDay(cell.getUTCFullYear(), cell.getUTCMonth(), cell.getUTCDate())
    return day ? { day } : { problem: 'is not a date between 1990 and 2100' }
  }
  if (typeof cell === 'number') return { problem: `${cell} is a number, not a date - format the column as a date` }
  const text = cell.trim()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  const named = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{4})$/.exec(text)
  const day = iso ? utcDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : named && monthIndex(named[2]!) >= 0 ? utcDay(Number(named[3]), monthIndex(named[2]!), Number(named[1])) : null
  if (day) return { day }
  if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(text)) return { problem: `"${text}" can be read two ways - format the column as a date, or write it like 30-Nov-2026` }
  return { problem: `"${text.slice(0, 30)}" is not a date` }
}

// A cell as a month (its first day, midnight UTC): a date cell (any day of the month), or text like 2026-11, Nov 2026,
// November 2026, Nov-26 is refused (which century). Empty = nothing given.
export function monthOf(cell: SheetCell): { month: Date | null } | { problem: string } {
  if (cell === null) return { month: null }
  if (cell instanceof Date) {
    const month = utcDay(cell.getUTCFullYear(), cell.getUTCMonth(), 1)
    return month ? { month } : { problem: 'is not a month between 1990 and 2100' }
  }
  if (typeof cell === 'number') return { problem: `${cell} is a number, not a month - format the column as a date` }
  const text = cell.trim()
  const iso = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(text)
  const named = /^([A-Za-z]{3,9})[\s,-]+(\d{4})$/.exec(text)
  const month = iso ? utcDay(Number(iso[1]), Number(iso[2]) - 1, 1) : named && monthIndex(named[1]!) >= 0 ? utcDay(Number(named[2]), monthIndex(named[1]!), 1) : null
  return month ? { month } : { problem: `"${text.slice(0, 30)}" is not a month - write it like Nov 2026, or format the column as a date` }
}

// What is wrong with HR's choice of columns for a sheet read by position - while anything is, no row is checked:
// a column outside the sheet or with two uses; a use that must be there exactly once, or at most once; and every
// column with values needs a use, or "not used" (a column left out by mistake is then seen). `names`: each use in words.
export function columnUseProblems<U extends string>(
  grid: { headings: string[]; rows: { cells: SheetCell[] }[] },
  columns: { index: number; use: U }[],
  rules: { once: U[]; atMostOnce: U[]; names: Record<U, string> },
): string[] {
  const problems: string[] = []
  const all = columnsOf(grid)
  const count = (use: U) => columns.filter((c) => c.use === use).length
  if (columns.some((c) => c.index >= all.length)) problems.push('A chosen column is not in this sheet - read the file again')
  if (new Set(columns.map((c) => c.index)).size !== columns.length) problems.push('A column is given two uses')
  for (const use of rules.once) if (count(use) !== 1) problems.push(`Choose exactly one column as the ${rules.names[use]}`)
  for (const use of rules.atMostOnce) if (count(use) > 1) problems.push(`Only one column can be the ${rules.names[use]}`)
  const said = new Set(columns.map((c) => c.index))
  for (const column of all) if (column.filled > 0 && !said.has(column.index)) problems.push(`"${column.heading}" has values in ${column.filled} ${column.filled === 1 ? 'row' : 'rows'} and no use - say what it is, or "not used"`)
  return problems
}

// Whom each row of a sheet means: the employee number as written, else with its leading zeros apart when exactly one
// person fits AND the name in the sheet agrees with the name on record (the rule of the opening salaries, 2026-12-08 -
// a figure never lands on someone on the number alone). `rows` in the sheet's order; `name`: the row's name cell, null
// when the sheet has no name column. Returns, per row, the person or why not - and `needNames`: how many numbers were
// found only with their zeros apart while no name column is chosen (the caller then asks for it before checking rows).
// `sees`: whom the uploader may see - everyone else is left out before matching, so someone outside their access reads
// exactly as nobody (never "found as <code>", "several" or "choose the name column" because of them - 2026-12-09).
export type SheetMatch<P> = { person: P; byNumber: boolean } | { person: null; why: 'NO_NUMBER' | 'NOBODY' | 'SEVERAL' | 'OTHER_NAME'; as?: string; near?: P }
export function whomRowsMean<P extends { employeeCode: string }>(rows: { typed: string; name: string | null }[], people: P[], formerCodes: { employeeCode: string; person: P }[], nameOf: (person: P) => string, sees?: (person: P) => boolean): { matches: SheetMatch<P>[]; needNames: number } {
  const whom = sees ? numberMatcher(people.filter(sees), formerCodes.filter((f) => sees(f.person))) : numberMatcher(people, formerCodes)
  let needNames = 0
  const matches = rows.map((row): SheetMatch<P> => {
    if (!row.typed) return { person: null, why: 'NO_NUMBER' }
    const match = whom(row.typed)
    if (!('byNumber' in match)) return { person: null, why: match.several ? 'SEVERAL' : 'NOBODY' }
    if (match.byNumber && row.name === null) needNames++
    if (match.byNumber && row.name !== null && !sameName(row.name, nameOf(match.found))) return { person: null, why: 'OTHER_NAME', as: match.found.employeeCode, near: match.found }
    return { person: match.found, byNumber: match.byNumber }
  })
  return { matches, needNames }
}
