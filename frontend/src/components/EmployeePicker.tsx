import { useQuery } from '@tanstack/react-query'
import { ORPCError } from '@orpc/client'
import { useEffect, useState } from 'react'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { orpc } from '@/lib/orpc'

// Picks an employee by name or code, searching on the server (a company can have thousands) - e.g. a reporting manager.
// `value`: the chosen employee's code, '' for none. People who have left are not offered. It searches the whole group
// (employees.search - code, name, designation, company only), so a manager can be picked from another plant. Without
// Employees: View it searches the company directory instead (employees.directory - the same people and basic fields,
// open to every employee): someone is always PICKED from the list, never typed in unchecked (the user, 2026-12-17 - the
// old typed-code box added whatever was typed, letter by letter, as a person).
export type PickedEmployee = { employeeCode: string; name: string }

export function EmployeePicker({
  id,
  value,
  onChange,
  initial,
  excludeCode,
  excludeCodes,
  hodsOnly = false,
  placeholder = 'Type a name or employee code…',
  className = 'h-9 w-full rounded-xl bg-card',
}: {
  id?: string
  value: string
  onChange: (employee: PickedEmployee | null) => void
  // the employee chosen before (shows their name until the list loads)
  initial?: PickedEmployee | null
  // not offered (e.g. the employee being edited - nobody reports to themselves)
  excludeCode?: string
  // not offered either (e.g. the people already chosen, where several are picked one after another)
  excludeCodes?: string[]
  // only people who head a department now - the picker of an employee's HOD (the user, 2026-12-23); needs Employees: View
  hodsOnly?: boolean
  placeholder?: string
  className?: string
}) {
  const [picked, setPicked] = useState<PickedEmployee | null>(initial ?? null)
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  // ask the server once typing pauses
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250)
    return () => clearTimeout(timer)
  }, [typed])
  const selected = value ? (picked?.employeeCode === value ? picked : { employeeCode: value, name: value }) : null
  const label = (e: PickedEmployee) => (e.name === e.employeeCode ? e.employeeCode : `${e.name} · ${e.employeeCode}`)
  // the text shown for the choice is not a search
  const query = selected && search === label(selected) ? '' : search
  const people = useQuery(orpc.employees.search.queryOptions({ input: { query: query || undefined, ...(hodsOnly && { hodsOnly }) } }))
  // without Employees: View (an employee in self-service): the company directory every employee may see
  // (never for the HODs alone: the directory would offer everyone)
  const noSearch = !hodsOnly && people.error instanceof ORPCError && people.error.code === 'FORBIDDEN'
  const directory = useQuery({ ...orpc.employees.directory.queryOptions({ input: { search: query || undefined, pageSize: 20 } }), enabled: noSearch })
  const results = noSearch ? directory : people
  const rows: PickedEmployee[] = noSearch ? (directory.data?.items ?? []) : (people.data ?? [])

  const found: PickedEmployee[] = rows.filter((e) => e.employeeCode !== excludeCode && !excludeCodes?.includes(e.employeeCode)).map((e) => ({ employeeCode: e.employeeCode, name: e.name }))
  const items = selected && !found.some((e) => e.employeeCode === selected.employeeCode) ? [selected, ...found] : found

  return (
    <Combobox<PickedEmployee>
      items={items}
      // the server already searched
      filter={null}
      value={selected}
      onValueChange={(employee) => {
        setPicked(employee)
        onChange(employee)
      }}
      onInputValueChange={setTyped}
      itemToStringLabel={label}
      itemToStringValue={(e) => e.employeeCode}
      isItemEqualToValue={(a, b) => a.employeeCode === b.employeeCode}
      autoHighlight
    >
      <ComboboxInput
        id={id}
        placeholder={placeholder}
        className={className}
        showClear={!!selected}
        // Esc with the list closed reaches the drawer (which asks before closing) instead of clearing the choice
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.getAttribute('aria-expanded') !== 'true') event.preventBaseUIHandler()
        }}
      />
      <ComboboxContent>
        <ComboboxEmpty>{results.isFetching ? 'Searching…' : results.isError ? 'People could not be loaded - try again.' : hodsOnly ? 'No HOD matches - HODs are appointed on Organization > Department heads.' : 'No employee matches.'}</ComboboxEmpty>
        <ComboboxList>
          {(employee: PickedEmployee) => (
            <ComboboxItem key={employee.employeeCode} value={employee}>
              <span className="min-w-0 truncate">{employee.name}</span>
              <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{employee.employeeCode}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
