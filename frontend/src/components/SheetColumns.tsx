import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SHEET_COLUMN_HEADS, SHEET_COLUMN_WIDTHS, componentChoice, type SheetChoice } from '@/lib/sheet-columns'
import { cn } from '@/lib/utils'

// The columns of a sheet somebody else made (HR's salary sheet, the old payroll's register - 2026-12-08), each with what
// it is: one of the plain uses, or a salary component. Shared by every screen that takes such a sheet; its headings and
// choices are in lib/sheet-columns (shared with the skeleton, skeletons/common/SheetColumnsSkeleton).

export function SheetColumns({
  columns,
  choices,
  uses,
  groups,
  disabled,
  onChoose,
}: {
  // the columns with values - an empty one needs no use
  columns: { index: number; heading: string; filled: number; numeric: number }[]
  choices: Record<number, SheetChoice>
  // the plain uses: key -> what the dropdown says
  uses: Record<string, string>
  // the salary components to choose from, in groups (earnings, deductions...)
  groups: { label: string; components: { id: number; name: string }[] }[]
  disabled?: boolean
  onChoose: (index: number, choice: SheetChoice) => void
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
      <Table aria-label="Columns of the sheet" className="min-w-[520px] table-fixed text-[13px]">
        <TableHeader className="bg-surface-2/50">
          <TableRow>{SHEET_COLUMN_HEADS.map((h, i) => <TableHead key={h} style={{ width: SHEET_COLUMN_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {columns.map((c) => (
            <TableRow key={c.index} className="h-11">
              <TableCell className="px-3 py-1.5"><p className="truncate font-medium" title={c.heading}>{c.heading}</p></TableCell>
              <TableCell className="px-3 py-1.5 text-muted-foreground tabular-nums">{c.filled.toLocaleString('en-IN')}{c.numeric === 0 && <span className="text-xs"> · text</span>}</TableCell>
              <TableCell className="px-3 py-1.5">
                <NativeSelect aria-label={`What "${c.heading}" is`} className={cn('w-full [&_select]:h-8 [&_select]:truncate', !choices[c.index] && '[&_select]:border-warning/60')} value={choices[c.index] ?? ''} disabled={disabled} onChange={(e) => onChoose(c.index, e.target.value)}>
                  <NativeSelectOption value="">Choose…</NativeSelectOption>
                  {Object.entries(uses).map(([use, label]) => <NativeSelectOption key={use} value={use}>{label}</NativeSelectOption>)}
                  {groups.filter((group) => group.components.length > 0).map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.components.map((component) => <NativeSelectOption key={component.id} value={componentChoice(component.id)}>{component.name}</NativeSelectOption>)}
                    </optgroup>
                  ))}
                </NativeSelect>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
