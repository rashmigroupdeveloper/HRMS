import { useState } from 'react'
import type { CreateOption } from '@/lib/form-values'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'

// A dropdown you can type into to filter (countries, states, time zones, companies...). Works with string values
// like a native <select>: `value` is the chosen option's value, '' for none. With `allowCustom` the typed text can
// be used as it is when no option fits (e.g. a qualification or bank that is not in the list). With `create` a typed
// text that fits no option can be added to the list itself (e.g. a new position - 2026-12-18); the new option is chosen.
export type SelectOption = { value: string; label: string }

type Item = SelectOption & { typed?: boolean }

// Case and spacing never tell two options apart for `create` (as the server refuses such a duplicate)
const nameKey = (v: string) => v.toLowerCase().replace(/\s+/g, '')

export function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Type to search…',
  disabled = false,
  allowCustom = false,
  className,
  onQuery,
  selectedOption,
  create,
  empty = 'Nothing matches.',
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  disabled?: boolean
  allowCustom?: boolean
  // for the input box (e.g. its height to match the other fields of a form)
  className?: string
  // the typed text, when the list itself comes from a search (the parent filters; this box does not hide those results)
  onQuery?: (text: string) => void
  // Keep a remote selection visible without adding it to unrelated results.
  selectedOption?: SelectOption | null
  create?: CreateOption
  // the list's text when no option fits
  empty?: string
}) {
  const [typed, setTyped] = useState('')
  const [creating, setCreating] = useState(false)
  // a saved value that is not in the list (typed in earlier) still shows
  const selected: Item | null = options.find((o) => o.value === value) ?? (selectedOption?.value === value ? selectedOption : null) ?? (allowCustom && value ? { value, label: value } : null)
  const text = typed.trim()
  const known = (v: string) => options.some((o) => (create ? nameKey(o.label) === nameKey(v) : o.label.toLowerCase() === v.toLowerCase()))
  const items: Item[] = [
    ...((allowCustom || create) && text && !known(text) ? [{ value: text, label: text, typed: true }] : []),
    // A remote result leaves the list when the query clears. Keep the choice in the list or the box drops it.
    ...(selected && !options.some((o) => o.value === selected.value) && selected.value !== text ? [selected] : []),
    ...options,
  ]
  return (
    <Combobox<Item>
      items={items}
      value={selected}
      onValueChange={(option) => {
        if (option?.typed && create) {
          setCreating(true)
          void create.run(option.label).then((made) => onChange(made.value), () => undefined).finally(() => setCreating(false))
          return
        }
        onChange(option?.value ?? '')
      }}
      onInputValueChange={(text, details) => {
        setTyped(text)
        onQuery?.(details.reason === 'input-change' ? text : '')
      }}
      {...(onQuery ? { filter: () => true } : {})}
      itemToStringLabel={(option) => option.label}
      itemToStringValue={(option) => option.value}
      isItemEqualToValue={(a, b) => a.value === b.value}
      autoHighlight
      disabled={disabled || creating}
    >
      <ComboboxInput
        id={id}
        placeholder={creating ? `Adding the ${create?.noun ?? 'option'}…` : placeholder}
        disabled={disabled || creating}
        className={className ?? 'w-full'}
        // Esc with the list closed would clear the choice (Base UI default); instead let it reach the drawer / dialog,
        // which closes (asking first if there are unsaved changes). With the list open, Esc still just closes the list.
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.getAttribute('aria-expanded') !== 'true') event.preventBaseUIHandler()
        }}
      />
      <ComboboxContent>
        <ComboboxEmpty>{empty}</ComboboxEmpty>
        <ComboboxList>
          {(option: Item) => (
            <ComboboxItem key={`${option.typed ? 'typed:' : ''}${option.value}`} value={option}>
              {option.typed ? (
                <span>
                  {create ? `Add new ${create.noun} ` : 'Use '}"<span className="font-medium">{option.label}</span>"
                </span>
              ) : (
                option.label
              )}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
