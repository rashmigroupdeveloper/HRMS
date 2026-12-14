import { useMutation, useQueryClient } from '@tanstack/react-query'
import { PhoneCall } from 'lucide-react'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { formatDate, formatDateTime } from '@/lib/utils'
import { FieldsGrid, SectionTitle } from '@/components/FormFields'
import { InfoTip } from '@/components/InfoTip'
import { type FieldDef, fromFormValues, toFormValues } from '@/lib/form-values'
import { type Candidate, candidatePlace, joiningDatePassed, joiningDayCome, MEDICAL_RESULT, toOptions } from './labels'
import { Pill } from '@/components/Pill'

type MedicalInput = Parameters<typeof client.candidates.recordMedical>[0]
type DeclareInput = Parameters<typeof client.candidates.declareMedical>[0]

// HR's fitness declaration from the joining form's medical answers (2026-12-14)
const DECLARATION_FIELDS: FieldDef[] = [
  { name: 'declaration', label: 'Declaration', type: 'select', required: true, options: toOptions(MEDICAL_RESULT) },
  { name: 'note', label: 'Restrictions, or why unfit (required for those two)', type: 'textarea', wide: true },
]

const MEDICAL_FIELDS: FieldDef[] = [
  { name: 'result', label: 'Result', type: 'select', required: true, options: toOptions(MEDICAL_RESULT) },
  { name: 'examDate', label: 'Exam date', type: 'date', required: true },
  { name: 'examiner', label: 'Doctor / clinic', required: true, wide: true },
  { name: 'restrictions', label: 'Restrictions (required for "fit with restrictions")', type: 'textarea', wide: true },
]

// Pre-employment medical + the "are you still joining?" call.
export function MedicalTab({ candidate }: { candidate: Candidate }) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.candidates.key() })
  // Changes only before joining, and only with edit access to onboarding
  const canChange = useAccess().covers('ONBOARDING', 'WRITE', candidatePlace(candidate))
  const editable = candidate.status === 'ACCEPTED' && canChange
  const seesMedical = useAccess().covers('MEDICAL', 'READ', candidatePlace(candidate))
  const [declared, setDeclared] = useState(() => toFormValues(DECLARATION_FIELDS, { declaration: candidate.medicalDeclaration, note: candidate.medicalDeclarationNote }))
  const declare = useMutation(orpc.candidates.declareMedical.mutationOptions({ onSuccess: () => void refresh() }))
  const [values, setValues] = useState(() =>
    toFormValues(MEDICAL_FIELDS, {
      result: candidate.medicalResult,
      examDate: candidate.medicalExamDate,
      examiner: candidate.medicalExaminer,
      restrictions: candidate.medicalRestrictions,
    }),
  )
  const record = useMutation(orpc.candidates.recordMedical.mutationOptions({ onSuccess: () => void refresh() }))
  const confirm = useMutation(orpc.candidates.confirmJoining.mutationOptions({ onSuccess: () => void refresh() }))
  const noMedical = candidate.joiningType === 'OVERSEAS'

  return (
    <div className="space-y-4">
      {!noMedical && (
        <section className="space-y-4 surface-card p-5 shadow-card">
          <div className="flex items-center gap-1.5">
            <SectionTitle title="Fitness declaration" />
            <InfoTip label="About the fitness declaration">
              Read the candidate's answers in the Joining form tab (Medical information), then declare them fit, fit with restrictions or unfit.
              Joining needs fit or fit with restrictions - unfit stops it. The doctor's report below can come later, even after joining.
            </InfoTip>
          </div>
          {candidate.medicalDeclaration ? (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
              <Pill tone={candidate.medicalDeclaration === 'FIT' ? 'positive' : candidate.medicalDeclaration === 'UNFIT' ? 'negative' : 'warning'}>
                {MEDICAL_RESULT[candidate.medicalDeclaration]}
              </Pill>
              <span>
                {formatDateTime(candidate.medicalDeclaredAt)}
                {candidate.medicalDeclaredBy && ` · ${candidate.medicalDeclaredBy.name}`}
              </span>
              {candidate.medicalDeclarationNote && <span className="text-muted-foreground">— {candidate.medicalDeclarationNote}</span>}
            </div>
          ) : (
            <p className="text-sm text-negative-ink">Not declared yet - joining waits for it.</p>
          )}
          {editable && !seesMedical && <p className="text-sm text-muted-foreground">Declaring needs the "Employee · Medical" access.</p>}
          {editable && seesMedical && (
            <>
              <FieldsGrid fields={DECLARATION_FIELDS} values={declared} onChange={(name, v) => setDeclared((s) => ({ ...s, [name]: v }))} />
              <FormError error={declare.error} />
              <div className="flex justify-end">
                <Button disabled={declare.isPending} onClick={() => declare.mutate({ id: candidate.id, ...fromFormValues(DECLARATION_FIELDS, declared) } as DeclareInput)}>
                  {declare.isPending ? 'Saving…' : candidate.medicalDeclaration ? 'Change declaration' : 'Declare'}
                </Button>
              </div>
            </>
          )}
        </section>
      )}

      <section className="space-y-4 surface-card p-5 shadow-card">
        <div className="flex items-center gap-1.5">
          <SectionTitle title="Medical report" description={noMedical ? 'Not needed for the Overseas joining pack.' : undefined} />
          {!noMedical && (
            <InfoTip label="About the medical report">
              The doctor's pre-employment medical. Not needed to join - it can also be recorded on the employee's profile after joining - but an
              Unfit report stops joining. If the doctor gives a certificate, upload it on the Documents tab as "Medical fitness certificate".
            </InfoTip>
          )}
        </div>
        {candidate.medicalResult ? (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm">
            <Pill tone={candidate.medicalResult === 'FIT' ? 'positive' : candidate.medicalResult === 'UNFIT' ? 'negative' : 'warning'}>
              {MEDICAL_RESULT[candidate.medicalResult]}
            </Pill>
            <span>
              {formatDate(candidate.medicalExamDate)} · {candidate.medicalExaminer}
            </span>
            {candidate.medicalRestrictions && <span className="text-muted-foreground">— {candidate.medicalRestrictions}</span>}
          </div>
        ) : (
          !noMedical && <Pill tone="warning">Awaiting medical report</Pill>
        )}
        {editable && (
          <>
            <FieldsGrid fields={MEDICAL_FIELDS} values={values} onChange={(name, v) => setValues((s) => ({ ...s, [name]: v }))} />
            <FormError error={record.error} />
            <div className="flex justify-end">
              <Button disabled={record.isPending} onClick={() => record.mutate({ id: candidate.id, ...fromFormValues(MEDICAL_FIELDS, values) } as MedicalInput)}>
                {record.isPending ? 'Saving…' : candidate.medicalResult ? 'Replace result' : 'Record result'}
              </Button>
            </div>
          </>
        )}
      </section>

      <section className="space-y-4 surface-card p-5 shadow-card">
        <SectionTitle
          title="Joining confirmation"
          description={
            candidate.status === 'JOINED'
              ? 'Joining completed. No pre-joining call is needed.'
              : candidate.joiningConfirmedAt
              ? 'The pre-joining call is recorded. Confirm again only if the joining arrangements change.'
              : joiningDatePassed(candidate)
                ? `The joining date (${formatDate(candidate.proposedJoiningDate)}) has passed. Call the candidate: if they are joining on another day, change the date with Edit - then confirm before that day.`
                : joiningDayCome(candidate)
                  ? `Today is the joining day - no confirmation call is needed now (it is not required to join). If the candidate is not coming today, change the date with Edit.`
                  : `A few days before ${formatDate(candidate.proposedJoiningDate)}, call the candidate and confirm they are still joining.`
          }
        />
        {candidate.joiningConfirmedAt ? (
          <Pill tone="positive">Confirmed on {formatDateTime(candidate.joiningConfirmedAt)}</Pill>
        ) : candidate.status === 'JOINED' ? (
          <Pill tone="positive">Joined</Pill>
        ) : (
          <Pill tone="neutral">Not confirmed yet</Pill>
        )}
        <FormError error={confirm.error} />
        {/* only before the joining day (the API refuses it from that day on) */}
        {editable && !joiningDayCome(candidate) && (
          <div className="flex justify-end">
            <Button disabled={confirm.isPending} onClick={() => confirm.mutate({ id: candidate.id })}>
              <PhoneCall /> {candidate.joiningConfirmedAt ? 'Confirmed again' : 'Candidate confirmed joining'}
            </Button>
          </div>
        )}
      </section>
    </div>
  )
}
