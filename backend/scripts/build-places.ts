// Builds the place lists the address forms use (countries' states / provinces, cities, Indian PIN codes), as small static
// files in frontend/public/places/ - no table and no API, so the candidate's page and the mobile app read them too.
//
//   npm run places:build -w backend
//
// Source: GeoNames (https://www.geonames.org), licensed CC BY 4.0 - credited in frontend/public/places/README.md.
// Run again to refresh (new districts, new PIN codes), then check the diff and commit it.
//   countries.json       { "AE": { name, region: "Emirate", postal: "Postal code", states: ["Abu Dhabi", ...] } }
//   cities/<country>.json { "<state>": ["Kolkata", ...] } - the largest first; "" = the source names no state
//   pin/<3 digits>.json  { "721301": { state, district, city?, at: post offices, near: towns within 30 km } }
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = fileURLToPath(new URL('../../frontend/public/places/', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'places-'))

async function text(path: string) {
  const response = await fetch(`https://download.geonames.org/export/${path}`)
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  if (!path.endsWith('.zip')) return response.text()
  const zip = join(work, 'file.zip')
  writeFileSync(zip, Buffer.from(await response.arrayBuffer()))
  const name = path.split('/').at(-1)!.replace('.zip', '.txt')
  return execFileSync('unzip', ['-p', zip, name], { maxBuffer: 200 * 1024 * 1024, encoding: 'utf8' })
}
const rowsOf = (raw: string) => raw.split('\n').filter(Boolean).map((line) => line.split('\t'))

// The Indian state names as the forms store them (frontend lib/choices.ts INDIAN_STATES)
const INDIA: Record<string, string> = {
  'Andaman and Nicobar': 'Andaman and Nicobar Islands',
  'Andaman & Nicobar Islands': 'Andaman and Nicobar Islands',
  'Jammu & Kashmir': 'Jammu and Kashmir',
  Pondicherry: 'Puducherry',
}
const indian = (state: string) => INDIA[state] ?? state

// What a country calls its first division and its postal code, for the field labels (others: "State / region")
const REGION: Record<string, string> = Object.fromEntries(
  Object.entries({
    State: 'IN US DE AT BR MX MY NG VE SS SD MM',
    'State / territory': 'AU',
    'Province / territory': 'CA',
    Province: 'CN NP PK LK ID VN TH ZA ZM TR KR IR NL BE CU MZ AO LA KH AF',
    Emirate: 'AE',
    Governorate: 'OM KW BH EG IQ JO LB SY YE TN',
    Municipality: 'QA',
    Region: 'SA FR IT PH GH TZ ET NZ RU MW',
    Division: 'BD',
    District: 'BT MU',
    Prefecture: 'JP',
    Canton: 'CH',
    County: 'KE NO SE HU HR RO',
    Nation: 'GB',
  }).flatMap(([word, codes]) => codes.split(' ').map((code) => [code, word])),
)
const POSTAL: Record<string, string> = { IN: 'PIN code', US: 'ZIP code', GB: 'Postcode', AU: 'Postcode', NZ: 'Postcode', IE: 'Eircode' }

// The source writes names of non-Latin scripts with scholars' marks (Medinīpur): plain letters there, as people type them.
// Names whose own spelling has accents (São Paulo, Zürich) stay.
const readable = (name: string, ascii: string, country: string) =>
  !['LV', 'LT', 'VN'].includes(country) && /[\u0304\u0323\u0331\u02bb-\u02bf‘`]|[hdtz]\u0327/i.test(name.normalize('NFD')) ? ascii : name

type Place = { name: string; state: string; people: number; lat: number; lng: number }

const states: Record<string, string[]> = {}
const stateName = new Map<string, string>()
for (const [code, name, ascii] of rowsOf(await text('dump/admin1CodesASCII.txt'))) {
  const country = code!.split('.')[0]!
  const shown = country === 'IN' ? indian(ascii!) : readable(name!, ascii!, country)
  stateName.set(code!, shown)
  ;(states[country] ??= []).push(shown)
}
for (const list of Object.values(states)) list.sort((a, b) => a.localeCompare(b))

const places = new Map<string, Place[]>()
for (const r of rowsOf(await text('dump/cities1000.zip'))) {
  // PPLX: a section of a city, PPLH / PPLQ / PPLW: no longer lived in
  if (['PPLX', 'PPLH', 'PPLQ', 'PPLW'].includes(r[7]!)) continue
  const place = { name: r[8] === 'IN' ? r[2]! : readable(r[1]!, r[2]!, r[8]!), state: stateName.get(`${r[8]}.${r[10]}`) ?? '', people: Number(r[14]), lat: Number(r[4]), lng: Number(r[5]) }
  places.set(r[8]!, [...(places.get(r[8]!) ?? []), place])
}

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111.2
const plain = (name: string) => name.toLowerCase().replace(/\b(g\.?p\.?o|h\.?o|s\.?o|b\.?o)\b\.?/g, '').replace(/[^a-z]/g, '')

type Pin = { state: string; district: string; city?: string; at: string[]; near: string[] }
const offices = new Map<string, { state: string; district: string; name: string; lat: number; lng: number }[]>()
for (const r of rowsOf(await text('zip/IN.zip'))) {
  // the source still files Ladakh (PIN 194...) under Jammu & Kashmir
  const state = r[1]!.startsWith('194') ? 'Ladakh' : indian(r[3]!)
  offices.set(r[1]!, [...(offices.get(r[1]!) ?? []), { state, district: r[5]!, name: r[2]!, lat: Number(r[9]), lng: Number(r[10]) }])
}
const mostUsed = (values: string[]) => {
  const count = new Map<string, number>()
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]![0]
}
const towns = (places.get('IN') ?? []).sort((a, b) => b.people - a.people)
const pins = new Map<string, Record<string, Pin>>()
for (const [pin, list] of offices) {
  const state = mostUsed(list.map((o) => o.state))
  const district = mostUsed(list.map((o) => o.district))
  // the middle one: a single office placed wrongly does not move the area
  const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!
  const centre = { lat: middle(list.map((o) => o.lat)), lng: middle(list.map((o) => o.lng)) }
  const near = towns.filter((t) => t.state === state && km(t, centre) <= 30)
  // The city is filled in only when it is sure: the district is itself a city (Kolkata), or a post office of the PIN
  // has the name of a town nearby (Kharagpur). Otherwise the person picks - a village is never called its nearest town.
  const names = new Set(list.map((o) => plain(o.name)))
  const city = near.find((t) => plain(t.name) === plain(district)) ?? near.find((t) => names.has(plain(t.name)))
  const file = pins.get(pin.slice(0, 3)) ?? {}
  file[pin] = {
    state,
    district,
    ...(city && { city: city.name }),
    at: [...new Set(list.map((o) => o.name))].sort((a, b) => a.localeCompare(b)),
    near: [...new Set(near.map((t) => t.name))].slice(0, 12),
  }
  pins.set(pin.slice(0, 3), file)
}

rmSync(join(OUT, 'cities'), { recursive: true, force: true })
rmSync(join(OUT, 'pin'), { recursive: true, force: true })
mkdirSync(join(OUT, 'cities'), { recursive: true })
mkdirSync(join(OUT, 'pin'), { recursive: true })
const countries: Record<string, object> = {}
for (const r of rowsOf(await text('dump/countryInfo.txt'))) {
  const code = r[0]!
  if (code.startsWith('#')) continue
  countries[code] = {
    name: r[4]!,
    region: REGION[code] ?? 'State / region',
    postal: POSTAL[code] ?? 'Postal code',
    states: states[code] ?? [],
  }
}
writeFileSync(join(OUT, 'countries.json'), JSON.stringify(countries))
for (const [country, list] of places) {
  const byState: Record<string, string[]> = {}
  for (const p of list.sort((a, b) => b.people - a.people)) (byState[p.state] ??= []).push(p.name)
  for (const state of Object.keys(byState)) byState[state] = [...new Set(byState[state])]
  writeFileSync(join(OUT, 'cities', `${country}.json`), JSON.stringify(byState))
}
for (const [prefix, file] of pins) writeFileSync(join(OUT, 'pin', `${prefix}.json`), JSON.stringify(file))
rmSync(work, { recursive: true, force: true })

const known = new Set(states.IN)
const unknown = [...new Set([...pins.values()].flatMap((f) => Object.values(f).map((p) => p.state)))].filter((s) => !known.has(s))
const all = [...pins.values()].flatMap((f) => Object.values(f))
console.log(`${Object.keys(states).length} countries with states, ${places.size} with cities, ${offices.size} PIN codes (${all.filter((p) => p.city).length} name their city)`)
if (unknown.length) throw new Error(`PIN states not in the list of states: ${unknown.join(', ')}`)
