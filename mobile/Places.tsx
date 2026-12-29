import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Field, Picker, type PickItem } from './HrControls'
import { webOrigin } from './hrms'
import type { Tint } from './theme'
import { ui } from './Workspace'

// The website's place library (frontend/public/places: states, cities, Indian PIN codes), read from the website itself.
// Suggestions only: without it every field is a plain text box.
type Country = { name: string; region: string; postal: string; states: string[] }
type Pin = { state: string; district: string; city?: string; at: string[]; near: string[] }
type Address = Record<string, unknown>

const kept = new Map<string, Promise<unknown>>()
function read<T>(file: string): Promise<T | null> {
  if (!webOrigin) return Promise.resolve(null)
  const known = kept.get(file)
  if (known) return known as Promise<T | null>
  const asked = fetch(webOrigin + '/places/' + file)
    .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? (r.json() as Promise<T>) : null))
    .catch(() => {
      // tried again the next time it is needed
      kept.delete(file)
      return null
    })
  kept.set(file, asked)
  return asked
}
function usePlaces<T>(file: string | null) {
  const [found, keep] = useState<{ file: string; data: T | null }>()
  useEffect(() => {
    let on = true
    if (file) void read<T>(file).then((data) => on && keep({ file, data }))
    return () => {
      on = false
    }
  }, [file])
  return found?.file === file ? found.data : null
}
const text = (v: unknown) => String(v ?? '')
const isPin = (v: string) => /^[1-9]\d{5}$/.test(v)

// One name out of a long list, or any other text typed in the search box (unless `strict`)
function NamePicker({ label, names, value, set, tint, strict }: {
  label: string
  names: string[]
  value: string
  set: (v: string) => void
  tint: Tint
  strict?: boolean
}) {
  const [query, find] = useState('')
  const typed = query.trim(),
    all = [...new Set(names)],
    list = all.filter((n) => n.toLowerCase().includes(typed.toLowerCase()))
  const items: PickItem[] = list.map((name, id) => ({ id, name }))
  if (!strict && typed && !all.some((n) => n.toLowerCase() === typed.toLowerCase())) items.push({ id: list.length, name: 'Use “' + typed + '”' })
  return (
    <Picker
      label={label}
      items={items}
      id={value ? -1 : undefined}
      selectedItem={value ? { id: -1, name: value } : undefined}
      query={query}
      search={find}
      tint={tint}
      choose={(item) => {
        if (item) set(list[item.id] ?? typed)
        find('')
      }}
    />
  )
}

export const placeFields = ['countryCode', 'postalCode', 'state', 'cityOrVillage', 'postOffice']

// One of an address's place fields. `patch` sets fields of this address; `fill` does so from the address as it is when a
// PIN code's answer comes back.
export function PlaceField({ name, title, row, patch, fill, tint }: {
  name: string
  title: string
  row: Address
  patch: (values: Address) => void
  fill: (from: (now: Address) => Address) => void
  tint: Tint
}) {
  const country = text(row.countryCode).trim().toUpperCase() || 'IN',
    india = country === 'IN',
    code = text(row.postalCode),
    star = title.endsWith(' *') ? ' *' : ''
  const countries = usePlaces<Record<string, Country>>('countries.json'),
    facts = countries?.[country]
  const cities = usePlaces<Record<string, string[]>>(name === 'cityOrVillage' && /^[A-Z]{2}$/.test(country) ? 'cities/' + country + '.json' : null)
  const pins = usePlaces<Record<string, Pin>>(india && isPin(code) ? 'pin/' + code.slice(0, 3) + '.json' : null),
    place = pins?.[code]
  // what the last PIN code filled in: replaced by the next one, while anything typed is kept
  const filled = useRef<Record<string, string>>({})

  if (name === 'countryCode' && countries)
    return (
      <NamePicker
        strict
        label="Country"
        tint={tint}
        names={['India', ...Object.values(countries).map((c) => c.name).sort()]}
        value={facts?.name ?? country}
        set={(chosen) => {
          const next = Object.keys(countries).find((c) => countries[c]!.name === chosen)
          if (!next || next === country) return
          patch({ countryCode: next, state: '', district: '', cityOrVillage: '', postalCode: '', postOffice: '' })
        }}
      />
    )
  if (name === 'postalCode')
    return (
      <View style={{ gap: 6 }}>
        <Field
          label={facts?.postal ?? title}
          value={code}
          change={(raw) => {
            const value = india ? raw.replace(/\D/g, '').slice(0, 6) : raw
            patch({ postalCode: value })
            if (!india || !isPin(value)) return
            void read<Record<string, Pin>>('pin/' + value.slice(0, 3) + '.json').then((list) => {
              const found = list?.[value]
              if (!found) return
              fill((now) => {
                if (now.postalCode !== value || (text(now.countryCode) || 'IN').toUpperCase() !== 'IN') return {}
                const next: Record<string, string> = { state: found.state, district: found.district }
                const unsure = { cityOrVillage: found.city ?? '', postOffice: found.at.length === 1 ? found.at[0]! : '' }
                for (const [k, v] of Object.entries(unsure))
                  if (!text(now[k]) || now[k] === filled.current[k]) next[k] = filled.current[k] = v
                return next
              })
            })
          }}
        />
        {place && <Text style={ui.label}>{[...new Set([place.city, place.district, place.state])].filter(Boolean).join(', ')}</Text>}
      </View>
    )
  if (name === 'state' && facts?.states.length)
    return <NamePicker strict={india} label={facts.region} tint={tint} names={facts.states} value={text(row.state)} set={(state) => patch({ state })} />
  if (name === 'cityOrVillage' && (cities || place)) {
    const known = cities?.[text(row.state)]
    const names = [
      ...(place ? [...(place.city ? [place.city] : []), ...place.near, ...place.at] : []),
      ...(known ? [...known, ...(cities?.[''] ?? [])] : Object.values(cities ?? {}).flat()),
    ]
    return <NamePicker label={'City or village' + star} tint={tint} names={names} value={text(row.cityOrVillage)} set={(cityOrVillage) => patch({ cityOrVillage })} />
  }
  if (name === 'postOffice' && place)
    return <NamePicker label={title} tint={tint} names={place.at} value={text(row.postOffice)} set={(postOffice) => patch({ postOffice })} />
  return <Field label={title} value={text(row[name])} change={(v) => patch({ [name]: v })} />
}
