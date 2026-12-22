import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers, Pencil, Plus, Search } from 'lucide-react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { CompanyLogo } from '@/components/CompanyLogo'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { SegmentedControl } from '@/components/SegmentedControl'
import { LetterTemplatesSkeleton } from '@/components/skeletons/letter-templates/LetterTemplatesSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, formatDoneBy } from '@/lib/utils'
import { useLetterheadImage } from './components/useLetterheadImage'
import { isLetterKind, JOINING_TYPE, KIND, KIND_GROUPS, KIND_HINT, KIND_ORDER, type LetterKind, type TemplateRow } from './components/labels'

// The wording of the letters the system writes, by kind: to candidates (Letter of Intent, offer letter) and to employees
// (appointment, confirmation, experience, relieving - 2026-11-16). Letter templates: View to read, Edit to change.
// A letter uses the active template of its joining type, else the one for every joining type. Each template opens on
// its own page (LetterTemplatePage).
//
// One kind at a time (the user, 2026-12-14 - one kind already holds dozens of templates, one per company and variant):
// the kinds down the side with their counts, the chosen kind's templates as one line each, and a search, a company and a
// status filter. The choices are kept in the address, so coming back from a template opens the same list.

type Show = 'all' | 'active' | 'letterhead' | 'retired'
const SHOWS: readonly { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'letterhead', label: 'Not ready to send' },
  { value: 'retired', label: 'Retired' },
]
const isShow = (value: string | null): value is Show => SHOWS.some((s) => s.value === value)

// an active letter that cannot go out yet: no header or no stamp + signature - the footer is optional (2026-12-14); a
// payslip needs none
const needsLetterhead = (t: TemplateRow) => t.isActive && t.kind !== 'PAYSLIP' && !t.ready
// what keeps it from going out, said as it is (the user, 2026-12-14 - "Letterhead missing" did not say what)
const MISSING_PART = { HEADER: 'Header', SIGNATURE: 'Stamp + signature' } as const
const missingText = (t: TemplateRow) => `${t.missing.map((part, i) => (i ? MISSING_PART[part].toLowerCase() : MISSING_PART[part])).join(' and ')} missing`
const shows = (t: TemplateRow, show: Show) =>
  show === 'all' || (show === 'active' ? t.isActive : show === 'retired' ? !t.isActive : needsLetterhead(t))
// the shared ones before the companies', by company code, then by name - a template retired stays where it was (its
// Re-activate under the hand that retired it)
const byPlace = (a: TemplateRow, b: TemplateRow) =>
  (a.company?.code ?? '').localeCompare(b.company?.code ?? '') || a.name.localeCompare(b.name)
// the day a template last changed, on this computer's clock (the time and who are in its tooltip)
const changedOn = (t: TemplateRow) => t.updatedAt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })

// Full-page A4 letterheads uploaded so far (2026-12-22): shown here on the list, because they are kept in the image
// library and only picked inside a template's editor ("Full-page letterhead (optional)").
function FullPageLetterheads() {
  const images = useQuery(orpc.letterTemplates.images.queryOptions({ input: { part: 'FULL_PAGE' } }))
  if (!images.data || images.data.length === 0) return null
  return (
    <section aria-labelledby="full-page-letterheads-title" className="space-y-2 surface-card p-4 shadow-card">
      <h2 id="full-page-letterheads-title" className="text-base font-medium">Full-page letterheads</h2>
      <p className="text-xs text-muted-foreground">Whole A4 letterhead pages, printed edge to edge behind every page. To use one, open a template (or create one) and pick it under Letterhead → Full-page letterhead (optional).</p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {images.data.map((image) => <FullPageLetterheadCard key={image.id} image={image} />)}
      </ul>
    </section>
  )
}

function FullPageLetterheadCard({ image }: { image: { id: number; fileName: string; usedBy: { id: number; name: string }[] } }) {
  const url = useLetterheadImage(image.id)
  return (
    <li className="flex gap-3 rounded-2xl border p-3">
      <div className="flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
        {url ? <img src={url} alt={image.fileName} className="max-h-full max-w-full object-contain" /> : <Skeleton role="status" aria-label="Loading the letterhead" className="size-full" />}
      </div>
      <div className="min-w-0 text-xs text-muted-foreground">
        <p className="truncate font-medium text-foreground">{image.fileName}</p>
        <p>Image #{image.id}</p>
        <p className="break-words">{image.usedBy.length ? 'Used by ' + image.usedBy.map((t) => t.name).join(', ') : 'Not used by any template yet'}</p>
      </div>
    </li>
  )
}

export function LetterTemplatesPage() {
  const queryClient = useQueryClient()
  const access = useAccess()
  const location = useLocation()
  const companies = useQuery(orpc.organization.companies.list.queryOptions({ input: {} }))
  const canChange = access.coversGroup('LETTER_TEMPLATES') || (companies.data ?? []).some(c => access.coversWhole('LETTER_TEMPLATES', 'WRITE', { companyId: c.id }))
  const templates = useQuery(orpc.letterTemplates.list.queryOptions())
  const toggle = useMutation(
    orpc.letterTemplates.update.mutationOptions({ onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.letterTemplates.key() }) }),
  )

  // what the list shows, from the address: the kind (Letter of Intent when none), the search, the company, the status
  const [params, setParams] = useSearchParams()
  const kindParam = params.get('kind')
  const kind: LetterKind | 'all' = kindParam === 'all' ? 'all' : isLetterKind(kindParam) ? kindParam : KIND_ORDER[0]!
  const q = params.get('q') ?? ''
  const company = params.get('company') ?? 'all'
  const showParam = params.get('show')
  const show: Show = isShow(showParam) ? showParam : 'all'
  const set = (key: string, value: string, empty: string) =>
    setParams((p) => { const next = new URLSearchParams(p); if (value === empty) next.delete(key); else next.set(key, value); return next }, { replace: true })
  const filtered = q.trim() !== '' || company !== 'all' || show !== 'all'
  const clear = () => setParams((p) => { const next = new URLSearchParams(); const k = p.get('kind'); if (k) next.set('kind', k); return next }, { replace: true })
  // where a template's page comes back to: this list as it is now
  const back = { back: `${location.pathname}${location.search}` }

  const all = templates.data ?? []
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  // the search and the company narrow every kind; the status comes after, so its counts stay visible
  const base = all.filter((t) => {
    if (company === 'shared' ? t.companyId !== null : company !== 'all' && t.companyId !== Number(company)) return false
    const text = [t.name, t.company?.code, t.company?.name, t.companyId === null && 'shared', KIND[t.kind], t.joiningType && JOINING_TYPE[t.joiningType]].filter(Boolean).join(' ').toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const inKind = (k: LetterKind | 'all') => base.filter((t) => k === 'all' || t.kind === k)
  const countOf = (k: LetterKind | 'all') => inKind(k).filter((t) => shows(t, show)).length
  const rows = inKind(kind).filter((t) => shows(t, show)).sort(byPlace)
  // a letter that cannot be written: no active template (its count turns amber; a template not ready shows on the
  // "Not ready to send" switch instead)
  const unwritable = (k: LetterKind) => !all.some((t) => t.kind === k && t.isActive)
  // the companies that own a template, for the filter
  const owners = [...new Map(all.flatMap((t) => (t.company ? [[t.company.id, t.company] as const] : []))).values()].sort((a, b) => a.code.localeCompare(b.code))

  // the screen's one gold action when one letter is shown; quieter when All templates shows one per letter
  const newTemplate = (k: LetterKind, className?: string) =>
    canChange && (
      <Button variant={kind === 'all' ? 'secondary' : 'gold'} size="sm" className={cn('max-sm:h-9', className)} aria-label={`New ${KIND[k].toLowerCase()} template`} nativeButton={false} render={<Link to={`/manage/letter-templates/new?kind=${k}`} state={back} />}>
        <Plus /> New template
      </Button>
    )
  // nothing yet: one line, with the way to make one
  const noTemplate = (k: LetterKind) => (
    <div className="u-hatch flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl px-4 py-2">
      <p className="text-sm">
        <span className="font-medium">No template yet</span>
        <span className="text-muted-foreground"> - this letter cannot be written until one is made.</span>
      </p>
      {newTemplate(k, kind === 'all' ? 'bg-card' : undefined)}
    </div>
  )
  // one line per template, grouped by company: the company's logo and name on its first template only, a firmer rule
  // between companies. On a phone: the name across, then the line under it beside the actions (no tile - the names
  // start with the company code)
  const list = (items: TemplateRow[]) => (
    <ul className="overflow-hidden surface-card shadow-card">
      {items.map((t, i) => {
        const canEdit = t.companyId === null ? access.coversGroup('LETTER_TEMPLATES') : access.coversWhole('LETTER_TEMPLATES', 'WRITE', { companyId: t.companyId })
        const first = i === 0 || items[i - 1]!.companyId !== t.companyId
        // (a payslip needs no letterhead; under "Not ready to send" every row still says what it lacks)
        const missing = t.kind !== 'PAYSLIP' && !t.ready
        const usage = t.kind === 'PAYSLIP' ? null : t.joiningType ? JOINING_TYPE[t.joiningType] : 'Any joining type'
        const meta = [usage, first && (t.company ? t.company.name : 'Shared · every company'), `Changed ${changedOn(t)}`].filter(Boolean).join(' · ')
        return (
          <li key={t.id} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 transition-colors hover:bg-surface-2/45 sm:flex sm:px-4', i > 0 && (first ? 'border-t border-border' : 'border-t border-border/30'), !t.isActive && 'bg-surface-2/30')}>
            {/* whose template: the company's logo (or code), a shared one a gold tile - on its first template */}
            {!first ? <span aria-hidden className="h-9 w-14 shrink-0 max-sm:hidden" /> : t.company ? <CompanyLogo companyId={t.company.id} code={t.company.code} className="h-9 w-14 max-sm:hidden" /> : (
              <span aria-hidden className="grid h-9 w-14 shrink-0 place-items-center rounded-xl bg-gold-soft max-sm:hidden"><Layers className="size-4" /></span>
            )}
            <div className="contents sm:block sm:min-w-0 sm:flex-1">
              <Link to={`/manage/letter-templates/${t.id}`} state={back} className={cn('col-span-2 line-clamp-2 text-sm leading-5 font-medium break-words hover:underline hover:underline-offset-4', !t.isActive && 'text-muted-foreground')}>{t.name}</Link>
              <p title={`Changed ${formatDoneBy(t.updatedAt, t.updatedBy)}`} className="truncate text-xs leading-4 text-muted-foreground">
                {/* on a phone the row's state leads this line (the pills are for wider screens) */}
                {!t.isActive && <span className="sm:hidden">Retired · </span>}
                {missing && <span className="text-warning-ink sm:hidden">{missingText(t)} · </span>}
                {meta}
              </p>
            </div>
            {/* only what needs attention - active with its letterhead is the normal state */}
            <div className="flex shrink-0 items-center justify-end gap-1.5">
              {!t.isActive && <Pill tone="neutral" className="py-0.5 max-sm:hidden">Retired</Pill>}
              {missing && <Pill tone="warning" className="py-0.5 max-sm:hidden">{missingText(t)}</Pill>}
              <Button variant="secondary" size="sm" className="max-sm:h-9" nativeButton={false} render={<Link to={`/manage/letter-templates/${t.id}`} state={back} />}>
                <Pencil /> {canEdit ? 'Edit' : 'View'}
              </Button>
              {canEdit && (
                <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground max-sm:h-9" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: t.id, isActive: !t.isActive })}>
                  {t.isActive ? 'Retire' : 'Re-activate'}
                </Button>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
  // the kinds that have what the search and filters ask for, when the chosen one has none
  const elsewhere = KIND_ORDER.filter((k) => k !== kind && countOf(k) > 0)
  // (clearing the filters is next to them, above)
  const nothing = (
    <EmptyState title="No templates match" hint={elsewhere.length > 0 ? 'Found under other letters:' : 'Try another word, company or status.'}>
      {elsewhere.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {elsewhere.map((k) => (
            <Button key={k} variant="secondary" size="sm" className="bg-card max-sm:h-9" onClick={() => set('kind', k, '')}>
              {KIND[k]} <span className="tabular-nums text-muted-foreground">{countOf(k)}</span>
            </Button>
          ))}
        </div>
      )}
    </EmptyState>
  )

  // a kind in the side list: its name and how many it shows - an amber count when that letter cannot be written
  const kindButton = (k: LetterKind | 'all') => {
    const chosen = k === kind
    const blocked = k !== 'all' && !!templates.data && unwritable(k)
    return (
      <button
        key={k}
        type="button"
        aria-current={chosen ? 'page' : undefined}
        onClick={() => set('kind', k, KIND_ORDER[0]!)}
        className={cn(
          'flex min-h-9 shrink-0 items-center gap-2 rounded-full px-3 text-left text-sm transition-colors lg:w-full lg:rounded-xl',
          chosen ? 'bg-foreground text-background' : cn('hover:bg-surface-2 max-lg:bg-card max-lg:shadow-card', blocked ? 'text-muted-foreground' : 'text-foreground'),
        )}
      >
        <span className="min-w-0 flex-1 truncate">{k === 'all' ? 'All templates' : KIND[k]}</span>
        {templates.data ? (
          <span className={cn('min-w-6 rounded-full px-1.5 text-center text-xs tabular-nums', blocked ? 'bg-warning/15 text-warning-ink' : chosen ? 'bg-background/15' : 'bg-surface-2 text-muted-foreground')}>
            {countOf(k)}
            {blocked && <span className="sr-only"> - no active template</span>}
          </span>
        ) : (
          <Skeleton className={cn('h-4 w-6 rounded-full', chosen && 'bg-background/20')} />
        )}
      </button>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="page-title mt-1 flex items-center gap-1.5">
          Letter templates
          <InfoTip label="About letter templates">
            The wording of the letters to candidates and employees, filled in with the person's details on the company's letterhead. Changes
            apply to letters written from now on - letters already sent never change. Shared templates serve every company; company templates
            serve their owner only.
          </InfoTip>
        </h1>
        <label className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={q} onChange={(e) => set('q', e.target.value, '')} aria-label="Search letter templates" placeholder="Search by name, company or letter" className="h-10 rounded-full bg-card pl-10" />
        </label>
      </div>
      <FullPageLetterheads />
      {templates.error && <FormError error={templates.error} />}
      <FormError error={toggle.error} />

      {/* (minmax(0, …): the row of letter chips scrolls inside the page on a phone, never widens it) */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        {/* the kinds: down the side, grouped; a row of chips on a smaller screen (relative: the screen-reader notes of
            the dots stay inside its scrolling, never widening the page) */}
        <nav aria-label="Letters" className="relative flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none] max-lg:-mx-1 max-lg:px-1 max-lg:pb-1 lg:sticky lg:top-24 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:surface-card lg:p-2 lg:shadow-card [&::-webkit-scrollbar]:hidden">
          {kindButton('all')}
          {KIND_GROUPS.map((group) => (
            <div key={group.title} className="contents lg:block lg:pt-2">
              <p className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase max-lg:hidden">{group.title}</p>
              {group.kinds.map(kindButton)}
            </div>
          ))}
        </nav>

        <section aria-labelledby="letter-list-title" className="min-w-0 space-y-3">
          {/* (min-h: as tall with its New template button as while that waits for the list) */}
          <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-2 sm:min-h-8">
            <h2 id="letter-list-title" className="text-xl leading-tight font-medium tracking-tight">{kind === 'all' ? 'All templates' : KIND[kind]}</h2>
            {kind !== 'all' && <InfoTip label={`About the ${KIND[kind].toLowerCase()}`}>{KIND_HINT[kind]}</InfoTip>}
            {kind !== 'all' && templates.data && all.some((t) => t.kind === kind) && newTemplate(kind, 'ml-auto')}
          </div>
          {/* (a letter with no template at all has nothing to filter) */}
          {!(kind !== 'all' && templates.data && !all.some((t) => t.kind === kind)) && <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Show"
              value={show}
              onChange={(value) => set('show', value, 'all')}
              // a count on each but All (the letter's own count is beside it in the side list) - held by a bar while the
              // list loads, so the switch keeps its width; templates without a letterhead in amber
              options={SHOWS.map((s) => {
                if (s.value === 'all') return { value: s.value, label: s.label }
                const n = inKind(kind).filter((t) => shows(t, s.value)).length
                return { value: s.value, label: <>{s.label} {templates.data ? <span className={cn('ml-0.5 tabular-nums', s.value === 'letterhead' && n > 0 ? 'text-warning-ink' : 'opacity-60')}>{n}</span> : <Skeleton className="ml-0.5 inline-block h-3 w-4 align-middle" />}</> }
              })}
            />
            <NativeSelect aria-label="Company" value={company} onChange={(e) => set('company', e.target.value, 'all')} className="w-full sm:w-60 [&_select]:h-9 [&_select]:truncate [&_select]:rounded-full [&_select]:bg-card">
              <NativeSelectOption value="all">All companies</NativeSelectOption>
              <NativeSelectOption value="shared">Shared (every company)</NativeSelectOption>
              {owners.map((c) => <NativeSelectOption key={c.id} value={String(c.id)}>{c.code} · {c.name}</NativeSelectOption>)}
            </NativeSelect>
            {filtered && <Button variant="ghost" size="sm" className="max-sm:h-9" onClick={clear}>Clear filters</Button>}
          </div>}

          {templates.isPending ? (
            <LetterTemplatesSkeleton />
          ) : !templates.data ? null : kind !== 'all' ? (
            !all.some((t) => t.kind === kind) ? noTemplate(kind) : rows.length > 0 ? list(rows) : nothing
          ) : rows.length === 0 && filtered ? (
            nothing
          ) : (
            // every kind, one after another - those without a template say so (unless a search or filter is on)
            <div className="space-y-5">
              {KIND_ORDER.map((k) => {
                const ofKind = rows.filter((t) => t.kind === k)
                const none = !all.some((t) => t.kind === k)
                if (ofKind.length === 0 && (filtered || !none)) return null
                return (
                  <div key={k} className="space-y-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="text-base font-medium">{KIND[k]}</h3>
                      {ofKind.length > 0 && <span className="text-sm text-muted-foreground tabular-nums">{ofKind.length}</span>}
                      <InfoTip label={`About the ${KIND[k].toLowerCase()}`}>{KIND_HINT[k]}</InfoTip>
                      {!none && newTemplate(k, 'ml-auto')}
                    </div>
                    {none ? noTemplate(k) : list(ofKind)}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
