import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { FieldsGrid } from '@/components/FormFields'
import { INDIAN_STATE_NAME_OPTIONS } from '@/lib/choices'
import type { FieldDef, FormValues } from '@/lib/form-values'
import { citiesQuery, countriesQuery, findPin, isIndianPin, pinsQuery } from '@/lib/places'

const listOf = (names: string[]) => [...new Set(names)].map((name) => ({ value: name, label: name }))

// An address's fields with the place library behind them (2026-12-29): the state / province and city are lists for the
// chosen country, named as that country names them, and an Indian PIN code fills in the state, district and - when it is
// sure - the city. Anything can still be typed. The fields keep the API's names (countryCode, state, cityOrVillage...).
export function AddressFields({
  fields,
  values,
  onChange,
  disabled,
  idPrefix,
}: {
  fields: FieldDef[]
  values: FormValues
  onChange: (name: string, value: string) => void
  disabled?: boolean
  idPrefix?: string
}) {
  const queryClient = useQueryClient()
  // an address is in India unless another country is chosen (the server defaults the country to IN)
  const country = values.countryCode || 'IN'
  const india = country === 'IN'
  const pin = india && isIndianPin(values.postalCode ?? '') ? values.postalCode! : ''
  const facts = useQuery(countriesQuery()).data?.[country]
  const cities = useQuery({ ...citiesQuery(country), enabled: !disabled }).data
  const pins = useQuery({ ...pinsQuery(pin), enabled: !!pin && !disabled })
  const place = pin ? pins.data?.[pin] : undefined

  // the values now, for an answer that comes back after more typing
  const latest = useRef(values)
  useEffect(() => {
    latest.current = values
  }, [values])
  // what the last PIN code filled in: replaced by the next one, while anything the person typed is kept
  const filled = useRef<FormValues>({})

  const put = (name: string, value: string) => {
    latest.current = { ...latest.current, [name]: value }
    onChange(name, value)
  }
  async function fillFrom(code: string) {
    const found = await findPin(queryClient, code)
    if (!found || latest.current.postalCode !== code || (latest.current.countryCode || 'IN') !== 'IN') return
    put('state', found.state)
    put('district', found.district)
    const unsure = { cityOrVillage: found.city ?? '', postOffice: found.at.length === 1 ? found.at[0]! : '' }
    for (const [name, value] of Object.entries(unsure)) {
      const now = latest.current[name] ?? ''
      if (now !== '' && now !== filled.current[name]) continue
      filled.current[name] = value
      if (now !== value) put(name, value)
    }
  }
  function change(name: string, typed: string) {
    const value = name === 'postalCode' && india ? typed.replace(/\D/g, '').slice(0, 6) : typed
    put(name, value)
    // another country: the places of the old one no longer apply
    if (name === 'countryCode' && (value || 'IN') !== country) for (const other of ['state', 'district', 'cityOrVillage', 'postalCode', 'postOffice']) put(other, '')
    if (name === 'postalCode' && india) void fillFrom(value)
  }

  const state = values.state ?? ''
  const cityOptions = useMemo(() => {
    const here = place ? [...(place.city ? [place.city] : []), ...place.near, ...place.at] : []
    const known = cities?.[state]
    return listOf([...here, ...(known ? [...known, ...(cities[''] ?? [])] : Object.values(cities ?? {}).flat())])
  }, [place, cities, state])
  const stateOptions = useMemo(() => (india ? INDIAN_STATE_NAME_OPTIONS : listOf(facts?.states ?? [])), [india, facts])

  const withPlaces = (field: FieldDef): FieldDef => {
    switch (field.name) {
      case 'state':
        return {
          ...field,
          label: facts?.region ?? 'State / region',
          type: 'search',
          options: stateOptions,
          allowCustom: !india,
          keepTyped: !india,
          hint: place && state && place.state !== state ? `PIN code ${pin} is in ${place.state}` : undefined,
        }
      case 'postalCode':
        return {
          ...field,
          label: facts?.postal ?? 'PIN / postal code',
          placeholder: india ? '6 digits' : undefined,
          hint: place
            ? [...new Set([place.city, place.district, place.state])].filter(Boolean).join(', ')
            : pin && pins.isSuccess
              ? 'Not in our list. Check it, or fill in the rest yourself.'
              : undefined,
        }
      case 'cityOrVillage':
        return { ...field, type: 'search', options: cityOptions, allowCustom: true, keepTyped: true, empty: 'Type the name.' }
      case 'postOffice':
        return place ? { ...field, type: 'search', options: listOf(place.at), allowCustom: true, keepTyped: true } : field
      default:
        return field
    }
  }
  return <FieldsGrid fields={fields.map(withPlaces)} values={values} onChange={change} disabled={disabled} idPrefix={idPrefix} />
}
