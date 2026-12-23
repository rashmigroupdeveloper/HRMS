import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { JSONContent } from '@tiptap/react'
import { ArrowLeft, FileText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { LetterEditorSkeleton } from '@/components/skeletons/letter-templates/LetterEditorSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useCompanyLogo } from '@/hooks/useCompanyLogo'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { errorMessage, formatDoneBy } from '@/lib/utils'
import { NEW_PAYSLIP, payslipName, isLetterKind, JOINING_TYPE, type JoiningType, KIND, type LetterDocument, type LetterKind, type Template, type TemplateRow } from './components/labels'
import { LetterEditor } from './components/LetterEditor'
import type { ImagePlacement } from './components/letter-pages'
import { type ImageIds, LetterheadImages } from './components/LetterheadImages'
import { useLetterheadImage } from './components/useLetterheadImage'

// One letter template on its own page: /letter-templates/new?kind=APPOINTMENT_LETTER and /letter-templates/:id.
// The letter is edited on an A4 "paper" with the company's letterhead, like a Word document (LetterEditor); a PDF
// preview shows it with example values. Letter templates: View to read, Edit to change. Leaving with unsaved changes
// asks first.

// A new template starts with a short example letter
const NEW_LETTER: LetterDocument = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      attrs: { textAlign: 'left' },
      content: [
        { type: 'text', text: 'Dear ' },
        { type: 'field', attrs: { name: 'name' } },
        { type: 'text', text: ',' },
      ],
    },
    { type: 'paragraph', attrs: { textAlign: 'justify' }, content: [{ type: 'text', text: 'Write the letter here.' }] },
    { type: 'letterBlock', attrs: { name: 'signature' } },
  ],
}

type Lists = Pick<TemplateRow, 'placeholders' | 'blocks'>

// Where the header / footer image sits when it was moved on the paper (null = the standard place)
type Placements = { header: ImagePlacement | null; footer: ImagePlacement | null }
const STANDARD_PLACES: Placements = { header: null, footer: null }
const samePlace = (a: ImagePlacement | null, b: ImagePlacement | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width)

export function LetterTemplatePage() {
  const queryClient = useQueryClient()
  const companies = useQuery(orpc.organization.companies.list.queryOptions({ input: {} }))
  const { id } = useParams()
  const isNew = id === undefined
  const kindParam = useSearchParams()[0].get('kind')
  const newKind: LetterKind = isLetterKind(kindParam) ? kindParam : 'OFFER_LETTER'
  const template = useQuery({ ...orpc.letterTemplates.get.queryOptions({ input: { id: Number(id) } }), enabled: !isNew })
  // a new template gets the field / block lists of its kind
  const list = useQuery({ ...orpc.letterTemplates.kinds.queryOptions(), enabled: isNew })
  // the editor's toolbar shows only for those who may change templates (as in TemplateForm)
  const canChange = useAccess().can('LETTER_TEMPLATES', 'WRITE')

  // back to the list as it was left (its letter, search and filters - LetterTemplatesPage passes them), else the list
  const from: unknown = (useLocation().state as { back?: unknown } | null)?.back
  const backTo = typeof from === 'string' && from.startsWith('/manage/letter-templates') ? from : '/manage/letter-templates'
  const back = (
    <Link to={backTo} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> Letter templates
    </Link>
  )
  if (companies.isPending || (!isNew && template.isPending) || (isNew && list.isPending)) {
    // a new template's title and kind are known from the address
    const heading = isNew ? { title: `New ${KIND[newKind].toLowerCase()} template`, kind: KIND[newKind] } : undefined
    return <LetterEditorSkeleton back={back} canChange={canChange} heading={heading} kind={isNew ? newKind : queryClient.getQueryData(orpc.letterTemplates.list.queryKey())?.find(t => t.id === Number(id))?.kind} label="Loading the letter template" />
  }
  const error = companies.error ?? (isNew ? list.error : template.error)
  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <FormError error={error} />
      </div>
    )
  }
  const lists: Lists = isNew ? (list.data!.find((k) => k.kind === newKind) ?? { placeholders: [], blocks: [] }) : template.data!
  // a fresh form per template (moving from /new to the created one starts again)
  return (
    <TemplateForm
      key={isNew ? `new-${newKind}` : template.data!.id}
      template={isNew ? 'new' : template.data!}
      kind={isNew ? newKind : template.data!.kind}
      lists={lists}
      companies={companies.data!}
      back={back}
    />
  )
}

function TemplateForm({ template, kind, lists, companies, back }: { template: Template | 'new'; kind: LetterKind; lists: Lists; companies: Awaited<ReturnType<typeof client.organization.companies.list>>; back: React.ReactNode }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const access = useAccess()
  const isNew = template === 'new'
  // what is saved - anything different is an unsaved change (the letter: the editor's own form of it, set when ready)
  const [start, setStart] = useState(() => ({ name: isNew ? '' : template.name, joiningType: isNew ? '' : (template.joiningType ?? ''), companyId: isNew ? '' : String(template.companyId ?? '') }))
  const [startDoc, setStartDoc] = useState<string | null>(null)
  const [values, setValues] = useState(start)
  const canOwn = (companyId: string) => companyId ? access.coversWhole('LETTER_TEMPLATES', 'WRITE', { companyId: Number(companyId) }) : access.coversGroup('LETTER_TEMPLATES')
  const canChange = canOwn(values.companyId) && (isNew || canOwn(String(template.companyId ?? '')))
  // Whose it may become (the user, 2026-12-23): anyone's while no letter was written from it; a shared template used
  // in one company only, that company's; else its company is fixed. The server decides (`ownerChoices`).
  const ownerChoices = isNew ? 'ANY' : template.ownerChoices
  const mayOwn = (companyId: number | null) => (!isNew && companyId === template.companyId) || ownerChoices === 'ANY' || (companyId !== null && ownerChoices.includes(companyId))
  const companyFixed = ownerChoices !== 'ANY' && ownerChoices.length === 0
  const onlyCompany = ownerChoices !== 'ANY' && ownerChoices.length === 1 ? companies.find((c) => c.id === ownerChoices[0]) : undefined
  const [doc, setDoc] = useState<JSONContent>(() => (isNew ? (kind === 'PAYSLIP' ? NEW_PAYSLIP : NEW_LETTER) : template.body) as JSONContent)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [saved, setSaved] = useState(false)
  // after creating: the new template's id - the page moves there (that is not "leaving with unsaved changes")
  const [createdId, setCreatedId] = useState<number | null>(null)
  // a new template: the letterhead images picked from the ones uploaded before (saved with the template)
  const [picked, setPicked] = useState<ImageIds>({ header: null, footer: null, signature: null, background: null })
  const imageIds = isNew ? picked : template.imageIds
  // where the header / footer image sits: moved on the paper ("Arrange letterhead"), saved with the template
  const [startPlaces, setStartPlaces] = useState<Placements>(() => (isNew ? STANDARD_PLACES : template.placement))
  const [places, setPlaces] = useState(startPlaces)
  // a saved template got another image: the place the server kept for it, or - when the new image does not fit there -
  // the standard place again, said once
  const [placeNote, setPlaceNote] = useState<string | null>(null)
  function imagesChanged(updated: Template) {
    const lost = (['header', 'footer'] as const).filter((part) => updated.imageIds[part] !== null && startPlaces[part] !== null && updated.placement[part] === null)
    setPlaceNote(lost.length ? `The new ${lost.join(' and ')} image does not fit where the old one was placed - it is back in its standard place.` : null)
    // a place moved here and not saved yet stays, unless its image is gone or no longer fits there
    setPlaces((current) => ({
      header: samePlace(current.header, startPlaces.header) || lost.includes('header') || updated.imageIds.header === null ? updated.placement.header : current.header,
      footer: samePlace(current.footer, startPlaces.footer) || lost.includes('footer') || updated.imageIds.footer === null ? updated.placement.footer : current.footer,
    }))
    setStartPlaces(updated.placement)
  }
  const dirty =
    !samePlace(places.header, startPlaces.header) ||
    !samePlace(places.footer, startPlaces.footer) ||
    values.companyId !== start.companyId ||
    values.name !== start.name ||
    values.joiningType !== start.joiningType ||
    (startDoc !== null && JSON.stringify(doc) !== startDoc) ||
    (isNew && Object.values(picked).some((id) => id !== null))

  // the template's letterhead on the paper (a new template: the images picked for it)
  const company = companies.find(c => c.id === Number(values.companyId))
  const companyLogo = useCompanyLogo(company?.id ?? null)
  const companyIdentity = company && imageIds.header === null && !imageIds.background ? { name: company.name, address: [company.address, company.region, company.postalCode].filter(Boolean).join(', '), logo: companyLogo, hasLogo: company.hasLogo } : undefined
  const headerImage = useLetterheadImage(imageIds.header)
  const footerImage = useLetterheadImage(imageIds.footer)
  const signatureImage = useLetterheadImage(imageIds.signature)
  const backgroundImage = useLetterheadImage(imageIds.background ?? null)
  // for the API: only the picked ones
  const pickedIds = Object.fromEntries(Object.entries(picked).filter(([, id]) => id !== null)) as { header?: number; footer?: number; signature?: number }

  // leaving the page (link, back button) with unsaved changes asks first; so does closing the tab
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => createdId === null && dirty && currentLocation.pathname !== nextLocation.pathname,
  )
  useEffect(() => {
    // (keeping where "back" goes)
    if (createdId !== null) void navigate(`/manage/letter-templates/${createdId}`, { replace: true, state: location.state })
  }, [createdId, navigate, location.state])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.letterTemplates.key() })
  const create = useMutation(
    orpc.letterTemplates.create.mutationOptions({
      onSuccess: (created) => {
        void refresh()
        setCreatedId(created.id)
      },
    }),
  )
  const update = useMutation(
    orpc.letterTemplates.update.mutationOptions({
      onSuccess: (updated) => {
        // what was saved is the new starting point
        const now = { name: updated.name, joiningType: updated.joiningType ?? '', companyId: String(updated.companyId ?? '') }
        setStart(now)
        setValues(now)
        setStartPlaces(updated.placement)
        setPlaces(updated.placement)
        setStartDoc(JSON.stringify(doc))
        setSaved(true)
        void refresh()
      },
    }),
  )
  const pending = create.isPending || update.isPending

  function save() {
    const joiningType = (values.joiningType || null) as JoiningType | null
    const body = doc as LetterDocument
    setSaved(false)
    setPlaceNote(null)
    const placed = { headerPlacement: places.header, footerPlacement: places.footer }
    if (isNew) create.mutate({ kind, companyId: values.companyId ? Number(values.companyId) : null, name: values.name, body, imageIds: pickedIds, ...placed, ...(joiningType && { joiningType }) })
    else update.mutate({ id: template.id, companyId: values.companyId ? Number(values.companyId) : null, name: values.name, body, joiningType, ...placed })
  }

  async function preview() {
    setPreviewError(null)
    setPreviewing(true)
    try {
      const blob = await client.letterTemplates.preview({
        kind,
        companyId: values.companyId ? Number(values.companyId) : null,
        body: doc as LetterDocument,
        ...(isNew ? { imageIds: pickedIds } : { id: template.id }),
        // as arranged on the paper just now, saved or not
        headerPlacement: places.header,
        footerPlacement: places.footer,
      })
      window.open(URL.createObjectURL(blob), '_blank', 'noopener')
    } catch (error) {
      setPreviewError(errorMessage(error))
    } finally {
      setPreviewing(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* one compact row: where you are + the two actions */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {back}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="page-title">
              {isNew ? `New ${KIND[kind].toLowerCase()} template` : values.name || template.name}
            </h1>
            <Pill tone="info">{KIND[kind]}</Pill>
            {!isNew && <Pill tone={template.isActive ? 'positive' : 'neutral'}>{template.isActive ? 'Active' : 'Retired'}</Pill>}
            {!canChange && <Pill tone="neutral">View only</Pill>}
          </div>
          <p className="text-xs text-muted-foreground">
            {isNew
              ? 'Letters already sent never change - they are kept as PDFs.'
              : `Last changed ${formatDoneBy(template.updatedAt, template.updatedBy)}. Letters already sent never change.`}
          </p>
          <p className="text-xs text-muted-foreground">Shared templates serve every company. Company templates serve their owner only.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={previewing} onClick={() => void preview()}>
            <FileText /> {previewing ? 'Writing…' : 'Preview PDF'}
          </Button>
          {canChange && (
            <Button variant="gold" disabled={pending || !dirty || !values.name.trim()} onClick={save}>
              {pending ? 'Saving…' : isNew ? 'Create template' : 'Save changes'}
            </Button>
          )}
        </div>
      </header>

      {blocker.state === 'blocked' && (
        <div
          role="alertdialog"
          aria-label="Discard changes"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gold-soft px-5 py-3"
        >
          <p className="text-sm font-medium">You have unsaved changes. Leave this page and discard them?</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => blocker.reset()}>
              Keep editing
            </Button>
            <Button variant="destructive" onClick={() => blocker.proceed()}>
              Discard
            </Button>
          </div>
        </div>
      )}
      {saved && !dirty && (
        <p className="rounded-2xl bg-positive/10 px-4 py-2 text-sm text-positive-ink">Saved. Letters written from now on use this wording.</p>
      )}
      {placeNote && (
        <p role="status" className="rounded-2xl bg-gold-soft px-4 py-2 text-sm">
          {placeNote}
        </p>
      )}
      <FormError error={create.error ?? update.error} />
      {previewError && (
        <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm font-medium text-negative-ink">
          {previewError}
        </p>
      )}

      {/* the pages are A4 at their real size: on a narrow screen their own area scrolls sideways (LetterEditor) */}
      <p className="text-xs text-muted-foreground lg:hidden">The letter is shown at its real size - scroll sideways, or edit on a computer.</p>
      <LetterEditor
        initial={doc}
        editable={canChange}
        placeholders={lists.placeholders}
        blocks={lists.blocks}
        onChange={setDoc}
        onReady={(ready) => {
          setDoc(ready)
          setStartDoc(JSON.stringify(ready))
        }}
        letterhead={{ header: imageIds.header !== null || !!companyIdentity, footer: imageIds.footer !== null, background: !!imageIds.background }}
        companyIdentity={companyIdentity}
        header={headerImage}
        footer={footerImage}
        background={backgroundImage}
        placement={places}
        onPlacement={canChange ? (part, placement) => setPlaces((current) => ({ ...current, [part === 'HEADER' ? 'header' : 'footer']: placement })) : undefined}
        signature={signatureImage}
        candidateSigns={kind === 'LETTER_OF_INTENT' || kind === 'OFFER_LETTER'}
        // the template's settings, level with the paper (stays in view, below the toolbar, while scrolling the letter).
        // Never taller than the screen there: it scrolls by itself, so its lower part - the letterhead images - is
        // reached at once, not only at the letter's end (the user, 2026-12-23).
        aside={
          <aside className="space-y-4 surface-card p-5 shadow-card lg:sticky lg:top-[8.5rem] lg:max-h-[calc(100dvh-9.5rem)] lg:overflow-y-auto">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <Label htmlFor="tpl-company">Company</Label>
                <InfoTip label="When a template's company can change">
                  A template&apos;s company can be changed until a letter is written from it. A shared template used for one company only can be
                  made that company&apos;s own. After that it is fixed - create a separate template for another company.
                </InfoTip>
              </div>
              <NativeSelect id="tpl-company" value={values.companyId} disabled={!isNew && (companyFixed || !canOwn(String(template.companyId ?? '')))} onChange={event => {
                const companyId = event.target.value
                const next = companies.find(c => String(c.id) === companyId)
                setValues(v => ({
                  ...v, companyId,
                  ...(kind === 'PAYSLIP' && (!v.name.trim() || v.name === payslipName(company?.name)) && { name: payslipName(next?.name) }),
                }))
              }}>
                <NativeSelectOption value="" disabled={!access.coversGroup('LETTER_TEMPLATES') || !mayOwn(null)}>{access.coversGroup('LETTER_TEMPLATES') ? 'Shared · all companies' : 'Choose a company'}</NativeSelectOption>
                {companies.filter(c => (canOwn(String(c.id)) && mayOwn(c.id)) || (!isNew && c.id === template.companyId)).map(c => <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>)}
              </NativeSelect>
              {companyFixed && <p className="text-xs text-muted-foreground">{!isNew && template.companyId === null ? 'Used for more than one company - it stays shared.' : 'Letters have been written from it - its company can no longer change.'}</p>}
              {onlyCompany && <p className="text-xs text-muted-foreground">Used for {onlyCompany.name} only - it can be made that company&apos;s own.</p>}
              <p className="text-xs text-muted-foreground">Logo and address: {company && access.coversWhole('ORGANIZATION', 'READ', { companyId: company.id }) ? <Link to="/manage/organization" className="underline underline-offset-2">Organization → Companies</Link> : 'Organization → Companies'}.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tpl-name">
                Name<span className="text-negative-ink">*</span>
              </Label>
              <Input
                id="tpl-name"
                className="h-10 rounded-xl"
                value={values.name}
                disabled={!canChange}
                onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
              />
            </div>
            {/* (a payslip is picked when releasing a pay run's payslips - no joining type) */}
            {kind !== 'PAYSLIP' && <div className="space-y-1.5">
              <Label htmlFor="tpl-type">
                Suggested for
              </Label>
              <NativeSelect
                id="tpl-type"
                className="w-full [&_select]:h-10 [&_select]:rounded-xl"
                value={values.joiningType}
                disabled={!canChange}
                onChange={(e) => setValues((v) => ({ ...v, joiningType: e.target.value }))}
              >
                <NativeSelectOption value="">Any joining type</NativeSelectOption>
                {Object.entries(JOINING_TYPE).map(([value, label]) => (
                  <NativeSelectOption key={value} value={value}>
                    Suggested for {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>}
            <div className="border-t pt-4">
              <LetterheadImages
                templateId={isNew ? null : template.id}
                imageIds={imageIds}
                optional={kind === 'PAYSLIP'}
                companyHeader={!!company?.hasLogo}
                canChange={canChange}
                onPick={(field, imageId) => {
                  setPicked((current) => ({ ...current, [field]: imageId }))
                  // (a new template: an image taken away has no place any more)
                  if (imageId === null && (field === 'header' || field === 'footer')) setPlaces((current) => ({ ...current, [field]: null }))
                }}
                onChanged={imagesChanged}
              />
            </div>
            {canChange && (
              <div className="space-y-1.5 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
                <p className="font-semibold tracking-[0.08em] uppercase">How to edit</p>
                <p>Type on the page like in Word.</p>
                <p>
                  Blue tags such as <span className="letter-field">Full name</span> are filled in for each person - add them with{' '}
                  <strong>+ Insert field</strong>.
                </p>
                <p>
                  <strong>Numbered points</strong> for 1, 2, 3; the indent button makes sub-points 4.1, 4.2.
                </p>
                <p>
                  Select text, then pick a <strong>font</strong> and <strong>size</strong> - the PDF prints the same. Only the default font
                  can print the ₹ sign.
                </p>
              </div>
            )}
          </aside>
        }
      />
    </div>
  )
}
