import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { DrawerCancel, FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { JoiningFormSections, type JoiningFormSection } from '@/components/JoiningFormSections'
import { SectionRowsSkeleton } from '@/components/skeletons/employees/SectionRowsSkeleton'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { type client, orpc } from '@/lib/orpc'
import { errorMessage } from '@/lib/utils'
import { refreshAfterDecision } from '@/pages/approvals/components/request-kinds'
import type { ProfileChangeDetail } from './ProfileChangeDiffView'

type SubmitInput = Parameters<typeof client.employees.profileRequests.submit>[0]

export function RequestProfileChangeDrawer({
  section,
  returned,
  onClose,
}: {
  section: 'FAMILY' | 'NOMINEES'
  returned?: ProfileChangeDetail
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const mineQuery = orpc.employees.profileRequests.mine.queryOptions()
  const mine = useQuery(mineQuery)

  const [initialReason] = useState(() => returned?.reason ?? '')
  const [reason, setReason] = useState(initialReason)
  const [draftOverride, setDraftOverride] = useState<Record<string, unknown> | null>(null)
  const [stagedSections, setStagedSections] = useState<JoiningFormSection[]>(() =>
    returned
      ? section === 'FAMILY'
        ? ['familyMembers']
        : ['nominees', ...(returned.draftProposed?.gratuity ? ['gratuity' as const] : [])]
      : [],
  )
  const [openSections, setOpenSections] = useState<JoiningFormSection[]>([])
  const [localError, setLocalError] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)

  const baseReturnedDraft =
    returned?.draftProposed && mine.data?.draftForm
      ? {
          ...mine.data.draftForm,
          ...(section === 'FAMILY'
            ? { familyMembers: returned.draftProposed.familyMembers }
            : {
                nominees: returned.draftProposed.nominees,
                ...(returned.draftProposed.gratuity ? { gratuity: returned.draftProposed.gratuity } : {}),
              }),
        }
      : mine.data?.draftForm
        ? { ...mine.data.draftForm }
        : null
  const draft = draftOverride ?? baseReturnedDraft

  const submit = useMutation(
    orpc.employees.profileRequests.submit.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.employees.profileRequests.key() })
        void queryClient.invalidateQueries({ queryKey: orpc.approvals.key() })
        setClosed(true)
      },
    }),
  )
  const resubmit = useMutation(
    orpc.approvals.resubmit.mutationOptions({
      onSuccess: () => {
        refreshAfterDecision(queryClient)
        setClosed(true)
      },
    }),
  )
  const pending = submit.isPending || resubmit.isPending

  const regular = mine.data?.joiningType === 'REGULAR'
  const shownSections: JoiningFormSection[] =
    section === 'FAMILY' ? ['familyMembers'] : regular ? ['nominees', 'gratuity'] : ['nominees']
  const initialOpenSections: JoiningFormSection[] = section === 'FAMILY' ? ['familyMembers'] : ['nominees']

  const isDirty = returned
    ? reason.trim() !== initialReason.trim() || draftOverride !== null || openSections.length > 0
    : reason.trim().length > 0 || stagedSections.length > 0 || openSections.length > 0

  const handleSubmit = () => {
    setLocalError(null)
    if (reason.trim().length < 10) {
      setLocalError('Please enter a reason of at least 10 characters so HR understands why this change is needed.')
      return
    }
    if (openSections.length > 0) {
      setLocalError('Click "Apply to request" in the open form section below before submitting.')
      return
    }
    if (stagedSections.length === 0) {
      setLocalError('Edit your details and click "Apply to request" below before submitting.')
      return
    }
    if (!draft) return

    const payload: SubmitInput =
      section === 'FAMILY'
        ? {
            section: 'FAMILY',
            reason: reason.trim(),
            familyMembers: (draft.familyMembers ?? []) as SubmitInput['familyMembers'],
          }
        : {
            section: 'NOMINEES',
            reason: reason.trim(),
            nominees: (draft.nominees ?? []) as SubmitInput['nominees'],
            ...(regular && stagedSections.includes('gratuity')
              ? { gratuity: draft.gratuity as SubmitInput['gratuity'] }
              : {}),
          }
    if (returned) resubmit.mutate({ id: returned.approvalRequestId, correction: payload })
    else submit.mutate(payload)
  }

  return (
    <FormDrawer
      onClose={onClose}
      closed={closed}
      dirty={isDirty}
      width={880}
      title={
        returned
          ? section === 'FAMILY'
            ? 'Correct & resubmit family details'
            : 'Correct & resubmit nominees & Form F'
          : section === 'FAMILY'
            ? 'Request family details change'
            : 'Request nominees & Form F change'
      }
      description={
        returned
          ? 'Every approval step will restart from step 1. Edit details, click "Apply to request", then resubmit.'
          : section === 'FAMILY'
            ? 'HR reviews updates before replacing saved records. Saved Aadhaar digits stay masked — leave blank to keep them, click "Apply to request", then submit with your reason.'
            : 'HR reviews updates to your nominees and Gratuity Form F before replacing saved records. Click "Apply to request" in each edited section, then submit with your reason.'
      }
      footer={
        <>
          {openSections.length > 0 && (
            <span className="mr-auto text-xs text-muted-foreground">Click &ldquo;Apply to request&rdquo; below first</span>
          )}
          <DrawerCancel />
          <Button
            variant="gold"
            onClick={handleSubmit}
            disabled={mine.isPending || !mine.data?.canSubmit || pending}
          >
            <Check /> {pending ? 'Submitting…' : returned ? 'Resubmit for approval' : 'Submit for approval'}
          </Button>
        </>
      }
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="profile-change-reason">
            Reason for change <span className="text-negative-ink">*</span>
          </Label>
          <span className="text-xs text-muted-foreground tabular-nums">{reason.trim().length}/500</span>
        </div>
        <Textarea
          id="profile-change-reason"
          rows={2}
          maxLength={500}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value)
            if (localError) setLocalError(null)
          }}
          placeholder={
            section === 'FAMILY'
              ? 'e.g. Adding newborn daughter and updating dependent parent details for ESIC'
              : 'e.g. Updating Gratuity Form F share percentages and guardian details'
          }
          disabled={pending}
        />
      </div>

      {localError ? <FormError error={localError} /> : <FormError error={submit.error ?? resubmit.error} />}

      {mine.isPending || !draft ? (
        <SectionRowsSkeleton sections={shownSections} label="Loading current details" />
      ) : mine.error ? (
        <p className="text-sm text-negative-ink">{errorMessage(mine.error)}</p>
      ) : (
        <JoiningFormSections
          form={draft}
          sections={shownSections}
          initialOpenSections={initialOpenSections}
          saveButtonText="Apply to request"
          masked
          forCandidate={false}
          allowNoFamily={false}
          pack={mine.data.joiningType}
          disabled={pending}
          note={(s) => (stagedSections.includes(s) ? 'Ready in draft — click Submit below' : undefined)}
          state={(s) => ({
            pending: false,
            error: null,
            saved: stagedSections.includes(s),
          })}
          onEditingChange={(s, editing) =>
            setOpenSections((curr) => (editing ? [...curr.filter((x) => x !== s), s] : curr.filter((x) => x !== s)))
          }
          onSave={(s, value, done) => {
            setDraftOverride((curr) => ({ ...(curr ?? baseReturnedDraft ?? {}), [s]: value }))
            setStagedSections((curr) => [...curr.filter((x) => x !== s), s])
            setLocalError(null)
            done()
          }}
        />
      )}
    </FormDrawer>
  )
}
