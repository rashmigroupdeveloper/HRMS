import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FieldsGrid } from '@/components/FormFields'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { type FieldDef, fromFormValues, toFormValues, toOptions } from '@/lib/form-values'
import { client, orpc } from '@/lib/orpc'
import { MEDICAL_RESULT } from './labels'

// The doctor's pre-employment medical report when it comes after joining (2026-12-14) - Employee · Medical Edit; a
// later report replaces the earlier one.

type ReportInput = Parameters<typeof client.employees.recordMedicalReport>[0]
type Report = { medicalResult: string | null; medicalExamDate: Date | null; medicalExaminer: string | null; medicalRestrictions: string | null }

const FIELDS: FieldDef[] = [
  { name: 'result', label: 'Result', type: 'select', required: true, options: toOptions(MEDICAL_RESULT) },
  { name: 'examDate', label: 'Exam date', type: 'date', required: true },
  { name: 'examiner', label: 'Doctor / clinic', required: true, wide: true },
  { name: 'restrictions', label: 'Restrictions (required for "fit with restrictions")', type: 'textarea', wide: true },
]

export function MedicalReportDialog({ employeeCode, current, onClose }: { employeeCode: string; current: Report | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [initial] = useState(() =>
    toFormValues(FIELDS, { result: current?.medicalResult, examDate: current?.medicalExamDate, examiner: current?.medicalExaminer, restrictions: current?.medicalRestrictions }),
  )
  const [values, setValues] = useState(initial)
  const save = useMutation(
    orpc.employees.recordMedicalReport.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.employees.key() })
        onClose()
      },
    }),
  )
  const dirty = JSON.stringify(values) !== JSON.stringify(initial)

  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} className="rounded-3xl sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Medical report</DialogTitle>
      </DialogHeader>
      <FieldsGrid fields={FIELDS} values={values} onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} />
      <FormError error={save.error} />
      <DialogFooter>
        <DialogCancel />
        <Button disabled={save.isPending || !dirty} onClick={() => save.mutate({ employeeCode, ...fromFormValues(FIELDS, values) } as ReportInput)}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
