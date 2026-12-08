// The columns of a sheet somebody else made (HR's salary sheet, the old payroll's register - 2026-12-08): the texts and
// the choices of the shared table (components/SheetColumns) - also used by its skeleton and by the screens that send
// the choices to the API.

export const SHEET_COLUMN_HEADS = ['Column in the sheet', 'Rows with a value', 'What it is'] as const
export const SHEET_COLUMN_WIDTHS = ['42%', '18%', '40%'] as const

// What a column is: a plain use (its key), a salary component ("c:<id>"), or '' = not said yet
export type SheetChoice = string
export const componentChoice = (id: number): SheetChoice => `c:${id}`
// A choice as the APIs take it: the use, with the component's id for a component column
export function columnOf<U extends string>(index: number, choice: SheetChoice) {
  return choice.startsWith('c:') ? { index, use: 'COMPONENT' as const, salaryComponentId: Number(choice.slice(2)) } : { index, use: choice as Exclude<U, 'COMPONENT'> }
}
