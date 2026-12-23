import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, FileSignature, FileText, Link2, Mail, Send, TriangleAlert, X } from 'lucide-react'
import { useState } from 'react'
import { EmployeePicker, type PickedEmployee } from '@/components/EmployeePicker'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { client, orpc } from '@/lib/orpc'
import { formatDateTime, formatDoneBy, openPdf } from '@/lib/utils'
import { JOINING_TYPE, loiOut, SENT_KIND, type SentKind } from './labels'
import { SectionTitle } from '@/components/FormFields'
import type { Candidate, OfferLetter } from './labels'

// The offer letter on the candidate panel: opening a PDF, the link dialog after sending, accepting on paper, and the
// history of the letters sent.

export type LinkResult = { link: string; emailedTo: string | null; emailError: string | null; cc?: PickedEmployee[] }
type SendResult = Awaited<ReturnType<typeof client.candidates.send>>

// The colleagues copied on a letter's e-mail (the user, 2026-12-22): at most 5 (the server's MAX_LETTER_CC - change both
// together). This browser remembers, per signed-in employee, whom they copied last, so the next letter starts with them.
const MAX_CC = 5
const ccKey = (me: string) => `hrms:letter-cc:${me}`
function rememberedCc(me: string | undefined): PickedEmployee[] {
  if (!me) return []
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(ccKey(me)) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved
      .filter((p): p is PickedEmployee => typeof p?.employeeCode === 'string' && typeof p?.name === 'string')
      .slice(0, MAX_CC)
  } catch {
    return []
  }
}
function rememberCc(me: string | undefined, cc: PickedEmployee[]) {
  if (!me) return
  try {
    window.localStorage.setItem(ccKey(me), JSON.stringify(cc.map(({ employeeCode, name }) => ({ employeeCode, name }))))
  } catch {
    // storage full or blocked: the letter is sent all the same
  }
}

// The CC list of one send: what this browser remembers until HR changes it here
function useLetterCc() {
  const me = useCurrentUser().data?.employeeCode
  // null = not changed here: the colleagues this browser remembers for the signed-in employee
  const [picked, setPicked] = useState<PickedEmployee[] | null>(null)
  const list = picked ?? rememberedCc(me)
  return {
    list,
    set: setPicked,
    changed: picked !== null,
    // what the API takes - nothing when nobody is copied
    input: list.length > 0 ? { cc: list.map((c) => c.employeeCode) } : {},
    remember: () => rememberCc(me, list),
  }
}

// The colleagues copied on the candidate's letter e-mail - the first send and a new link alike
function LetterCcField({ cc }: { cc: ReturnType<typeof useLetterCc> }) {
  const { list, set } = cc
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1">
          <Label htmlFor="offer-cc" className="text-xs text-muted-foreground">
            CC
          </Label>
          <InfoTip label="About CC">
            Colleagues copied on the e-mail to the candidate - they get the same e-mail, with the letter and its pay attached. This browser remembers whom you
            copied last and offers them again next time.
          </InfoTip>
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          optional · {list.length}/{MAX_CC}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {list.map((c) => (
          <span key={c.employeeCode} className="inline-flex h-8 items-center gap-1 rounded-full bg-surface-2 pr-1 pl-3 text-xs font-medium">
            {c.name}
            <button
              type="button"
              aria-label={`Remove ${c.name}`}
              onClick={() => set(list.filter((x) => x.employeeCode !== c.employeeCode))}
              className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
        {list.length < MAX_CC && (
          <div className="min-w-52 flex-1">
            {/* a new picker after each choice, so it is empty again */}
            <EmployeePicker
              key={list.length}
              id="offer-cc"
              value=""
              excludeCodes={list.map((c) => c.employeeCode)}
              placeholder="Search a colleague by name or code…"
              className="h-10 w-full rounded-xl"
              onChange={(e) => e && !list.some((x) => x.employeeCode === e.employeeCode) && set([...list, e])}
            />
          </div>
        )}
      </div>
    </div>
  )
}

// "New link" while the letter is open (the user, 2026-12-22 - it used to send at once): says what will happen first,
// and offers CC as the first send does
export function NewLinkDialog({ candidate, onClose, onSent }: { candidate: Candidate; onClose: () => void; onSent: (result: LinkResult) => void }) {
  const queryClient = useQueryClient()
  const cc = useLetterCc()
  const newLink = useMutation(
    orpc.candidates.offerLetters.newLink.mutationOptions({
      onSuccess: (result) => {
        if (candidate.personalEmail) cc.remember()
        void queryClient.invalidateQueries({ queryKey: orpc.candidates.key() })
        onSent(result)
      },
    }),
  )
  // the newest letter - the one whose link changes
  const letter = loiOut(candidate) ? `Letter of Intent ${candidate.loiNumber ?? ''}`.trim() : `offer ${candidate.offerNumber ?? ''}`.trim()
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={cc.changed} busy={newLink.isPending} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Send a new link?</DialogTitle>
        <DialogDescription>For the {letter}. No new letter is written.</DialogDescription>
      </DialogHeader>
      <ul className="space-y-1.5 rounded-2xl bg-gold-soft px-4 py-3 text-sm">
        <li className="flex gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> The link sent earlier stops working at once, and any code the candidate asked for is
          cancelled.
        </li>
        <li className="flex gap-2">
          <Mail className="mt-0.5 size-4 shrink-0" aria-hidden />
          {candidate.personalEmail
            ? `The same letter is e-mailed again to ${candidate.personalEmail} with the new link.`
            : 'No personal e-mail on this offer, so nothing is e-mailed - share the new link yourself.'}
        </li>
      </ul>
      {candidate.personalEmail && <LetterCcField cc={cc} />}
      <FormError error={newLink.error} />
      <DialogFooter>
        <DialogCancel />
        <Button variant="gold" disabled={newLink.isPending} onClick={() => newLink.mutate({ id: candidate.id, ...(candidate.personalEmail ? cc.input : {}) })}>
          <Link2 /> {newLink.isPending ? 'Sending…' : 'Send new link'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}

// Sending the Letter of Intent or the offer: HR picks the letter template (its wording and letterhead - one suggested
// for the joining type), can preview the letter, then sends it
export function SendOfferDialog({
  candidate,
  kind,
  onClose,
  onSent,
}: {
  candidate: Candidate
  kind: SentKind
  onClose: () => void
  onSent: (result: SendResult) => void
}) {
  const queryClient = useQueryClient()
  const options = useQuery(orpc.candidates.offerLetters.templates.queryOptions({ input: { id: candidate.id, kind } }))
  const loi = kind === 'LETTER_OF_INTENT'
  const revised = loi ? !!candidate.loiNumber : !!candidate.offerNumber
  const [picked, setPicked] = useState<string | null>(null)
  // the LOI goes out from the template its hiring review was approved with (the user, 2026-12-13)
  const approvedId = options.data?.approvedTemplateId ?? null
  const templateId = approvedId !== null ? String(approvedId) : (picked ?? (options.data?.suggestedId ? String(options.data.suggestedId) : ''))
  const chosen = options.data?.templates.find((t) => String(t.id) === templateId)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const cc = useLetterCc()
  const send = useMutation(
    orpc.candidates.send.mutationOptions({
      onSuccess: (result) => {
        cc.remember()
        void queryClient.invalidateQueries({ queryKey: orpc.candidates.key() })
        onSent(result)
      },
    }),
  )
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={picked !== null || cc.changed} className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {loi ? (revised ? 'Send the revised Letter of Intent' : 'Send the Letter of Intent') : revised ? 'Send the revised offer' : candidate.loiAcceptedAt ? 'Send the full offer' : 'Send the offer'}
          </DialogTitle>
          <DialogDescription>
            Pick the letter template - its wording and letterhead are used for the letter.
            {loi && ' Once the candidate accepts it, send the full offer.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="offer-template" className="text-xs text-muted-foreground">
            Letter template<span className="text-negative-ink">*</span>
          </Label>
          <NativeSelect
            id="offer-template"
            className="w-full [&_select]:h-10 [&_select]:rounded-xl"
            value={templateId}
            disabled={options.isPending || approvedId !== null}
            onChange={(e) => setPicked(e.target.value)}
          >
            <NativeSelectOption value="">{options.isPending ? 'Loading…' : 'Choose a template'}</NativeSelectOption>
            {options.data?.templates.map((t) => (
              <NativeSelectOption key={t.id} value={String(t.id)} disabled={!t.ready}>
                {t.name}
                {t.joiningType ? ` (${JOINING_TYPE[t.joiningType]})` : ''}
                {t.ready ? '' : ' - not ready (header or stamp + signature missing)'}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {approvedId !== null && <p className="text-xs text-muted-foreground">The LOI its hiring review was approved with - another one needs a new review.</p>}
          {options.data && options.data.templates.length === 0 && (
            <p className="text-xs text-negative-ink">There is no active {SENT_KIND[kind].toLowerCase()} template - add one on the Letter templates page.</p>
          )}
          {options.data && options.data.templates.length > 0 && !options.data.suggestedId && (
            <p className="text-xs text-negative-ink">No template has its letterhead yet - upload it on the Letter templates page.</p>
          )}
        </div>
        <LetterCcField cc={cc} />
        {previewError && <p className="text-sm text-negative-ink">{previewError}</p>}
        <FormError error={send.error ?? options.error} />
        <DialogFooter>
          <DialogCancel />
          <Button
            variant="secondary"
            disabled={!chosen?.ready}
            onClick={() => {
              setPreviewError(null)
              void openPdf(() => client.candidates.offerLetters.preview({ id: candidate.id, templateId: Number(templateId) }), setPreviewError)
            }}
          >
            <FileText /> Preview
          </Button>
          <Button variant="gold" disabled={!chosen?.ready || send.isPending} onClick={() => send.mutate({ id: candidate.id, templateId: Number(templateId), ...cc.input })}>
            <Send /> {send.isPending ? 'Writing the letter…' : 'Send'}
          </Button>
        </DialogFooter>
    </FormDialog>
  )
}

// After sending (or a new link): the candidate's link - shown once, since only its fingerprint is kept - and
// whether the e-mail went out.
// `description` / `emailed`: the wording for another link than the offer's (the joining-form link)
export function LinkDialog({
  result,
  title,
  description = 'The candidate opens this link to read the letter and accept or decline it with a code sent to their e-mail.',
  emailed = 'Letter and link e-mailed to',
  onClose,
}: {
  result: LinkResult
  title: string
  description?: string
  emailed?: string
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    // the link is shown only once - a click outside does not close it
    <Dialog open disablePointerDismissal onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-3xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {result.emailedTo && (
          <p className="flex items-center gap-2 rounded-2xl bg-positive/10 px-4 py-3 text-sm text-positive-ink">
            <Mail className="size-4 shrink-0" /> {emailed} {result.emailedTo}
            {result.cc?.length ? `, copied to ${result.cc.map((c) => c.name).join(', ')}` : ''}.
          </p>
        )}
        {result.emailError && (
          <p className="flex items-center gap-2 rounded-2xl bg-gold-soft px-4 py-3 text-sm">
            <TriangleAlert className="size-4 shrink-0" /> {result.emailError} Share the link below yourself, or send a new link later.
          </p>
        )}
        {!result.emailedTo && !result.emailError && (
          <p className="flex items-center gap-2 rounded-2xl bg-gold-soft px-4 py-3 text-sm">
            <TriangleAlert className="size-4 shrink-0" /> No personal e-mail on this offer, so nothing was e-mailed. Share the link yourself (e.g. WhatsApp) or
            print the letter - the candidate can then accept on paper.
          </p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="offer-link" className="text-xs text-muted-foreground">
            Candidate's link (copy it now - it is not shown again)
          </Label>
          <div className="flex gap-2">
            <Input id="offer-link" readOnly value={result.link} className="h-10 rounded-xl font-mono text-xs" onFocus={(e) => e.target.select()} />
            <Button
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(result.link).then(() => setCopied(true))
              }}
            >
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="gold" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// The candidate answered on paper: upload the signed letter, then mark the offer (or the Letter of Intent) accepted
export function PaperAcceptDialog({ candidate, loi, onClose }: { candidate: Candidate; loi: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const accept = useMutation({
    mutationFn: async () => {
      await client.candidates.documents.upload({ candidateId: candidate.id, type: 'SIGNED_OFFER_LETTER', file: file! })
      return client.candidates.accept({ id: candidate.id })
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: orpc.candidates.key() }),
    onSuccess: onClose,
  })
  const tooBig = !!file && file.size > 5 * 1024 * 1024
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={!!file} className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{loi ? 'Letter of Intent accepted on paper' : 'Accepted on paper'}</DialogTitle>
          <DialogDescription>
            Upload the {loi ? 'Letter of Intent' : 'offer letter'} the candidate signed (scan or photo - PDF, JPG or PNG, up to 5 MB). It is kept as the proof of
            acceptance and moves to the employee's documents on joining.{loi && ' Then send the full offer.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="signed-letter" className="text-xs text-muted-foreground">
            {loi ? 'Signed Letter of Intent' : 'Signed offer letter'}
            <span className="text-negative-ink">*</span>
          </Label>
          <Input id="signed-letter" type="file" accept=".pdf,.jpg,.jpeg,.png" className="rounded-xl" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {tooBig && <p className="text-sm text-negative-ink">The file must be 5 MB or smaller.</p>}
        </div>
        <FormError error={accept.error} />
        <DialogFooter>
          <DialogCancel />
          <Button variant="gold" disabled={!file || tooBig || accept.isPending} onClick={() => accept.mutate()}>
            {accept.isPending ? 'Saving…' : 'Upload and mark accepted'}
          </Button>
        </DialogFooter>
    </FormDialog>
  )
}

const RESPONSE: Record<NonNullable<OfferLetter['response']>, { label: string; tone: 'positive' | 'negative' }> = {
  ACCEPTED: { label: 'Accepted online', tone: 'positive' },
  DECLINED: { label: 'Declined online', tone: 'negative' },
}

// Every letter sent for the offer, newest first, with the online answer and its proof
export function OfferLettersCard({ candidate }: { candidate: Candidate }) {
  const letters = useQuery(orpc.candidates.offerLetters.list.queryOptions({ input: { id: candidate.id } }))
  const [error, setError] = useState<string | null>(null)
  if (!letters.data?.length) return null
  // the revision among the letters of the same kind (the Letter of Intent and the offer are counted apart)
  const revisionOf = (letter: OfferLetter) => letters.data.filter((l) => l.kind === letter.kind && l.revision < letter.revision).length
  const numbers = [candidate.loiNumber && `Letter of Intent ${candidate.loiNumber}`, `offer number ${candidate.offerNumber ?? '—'}`].filter(Boolean).join(' · ')
  return (
    <section className="space-y-3 surface-card p-5 shadow-card">
      <SectionTitle title="Letters sent" description={`${numbers.charAt(0).toUpperCase()}${numbers.slice(1)}. A changed offer is sent again as a new revision.`} />
      {error && <p className="text-sm text-negative-ink">{error}</p>}
      <ul className="divide-y">
        {letters.data.map((letter) => (
          <li key={letter.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0 space-y-1 text-sm">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {SENT_KIND[letter.kind as SentKind] ?? 'Letter'}
                {revisionOf(letter) > 0 && ` · revision ${revisionOf(letter)}`}
                <span className="text-xs font-normal text-muted-foreground">· {letter.template.name}</span>
                {letter.isCurrent && <Pill tone="info">Current</Pill>}
                {letter.response && <Pill tone={RESPONSE[letter.response].tone}>{RESPONSE[letter.response].label}</Pill>}
              </p>
              <p className="text-xs text-muted-foreground">
                Sent {formatDoneBy(letter.sentAt, letter.sentBy)} · {letter.emailedAt ? `e-mailed ${formatDateTime(letter.emailedAt)}` : 'not e-mailed'}
              </p>
              {letter.respondedAt && (
                <p className="text-xs text-muted-foreground">
                  {letter.response === 'ACCEPTED' ? `Accepted as "${letter.responseName}"` : 'Declined'} on {formatDateTime(letter.respondedAt)} · IP {letter.responseIp ?? '—'}
                  {letter.declineReason && ` · "${letter.declineReason}"`}
                </p>
              )}
              {letter.respondedAt && <p className="truncate font-mono text-xs text-muted-foreground" title="SHA-256 fingerprint of the exact PDF the candidate answered">PDF fingerprint {letter.sha256}</p>}
              {letter.signedSha256 && <p className="truncate font-mono text-xs text-muted-foreground" title="SHA-256 fingerprint of the PDF with the candidate's signature">Signed fingerprint {letter.signedSha256}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {letter.signed && (
                <Button variant="secondary" size="sm" className="max-sm:h-9" onClick={() => void openPdf(() => client.candidates.offerLetters.download({ id: letter.id }), setError)}>
                  <FileSignature /> Signed letter
                </Button>
              )}
              <Button variant="ghost" size="sm" className="max-sm:h-9" onClick={() => void openPdf(() => client.candidates.offerLetters.download({ id: letter.id, original: true }), setError)}>
                <Download /> {letter.signed ? 'As sent' : 'PDF'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
