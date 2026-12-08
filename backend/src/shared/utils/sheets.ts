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
