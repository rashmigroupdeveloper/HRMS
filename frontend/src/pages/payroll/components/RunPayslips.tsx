import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { type client, orpc } from '@/lib/orpc'
import { RELEASE_LABEL, RELEASE_NOTE } from './payroll-labels'

type Run = Awaited<ReturnType<typeof client.payroll.get>>
type Payslips = NonNullable<Run['payslips']>

// Releasing a final run's payslips with a template (stage 6) - asked from the run's steps
export function ReleaseDialog({ runId, templates, close }: { runId: number; templates: Payslips['templates']; close: () => void }) {
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? 0)
  const queryClient = useQueryClient()
  const release = useMutation({
    ...orpc.payroll.payslips.release.mutationOptions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })
      close()
    },
  })
  return (
    <FormDialog onOpenChange={close} className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{RELEASE_LABEL}?</DialogTitle>
        <DialogDescription>{RELEASE_NOTE}</DialogDescription>
      </DialogHeader>
      {templates.length ? (
        <div className="space-y-1.5">
          <Label htmlFor="ps-template">Payslip template</Label>
          <NativeSelect id="ps-template" className="w-full [&_select]:h-10" value={String(templateId)} onChange={(e) => setTemplateId(Number(e.target.value))} disabled={release.isPending}>
            {templates.map((t) => <NativeSelectOption key={t.id} value={String(t.id)}>{t.name}</NativeSelectOption>)}
          </NativeSelect>
        </div>
      ) : (
        <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning-ink">
          There is no active payslip template yet. <Link to="/manage/letter-templates/new?kind=PAYSLIP" className="underline underline-offset-4">Add one on Letter templates</Link>, then release.
        </p>
      )}
      <FormError error={release.error} />
      <DialogFooter>
        <DialogCancel />
        <Button disabled={!templates.length || release.isPending} onClick={() => release.mutate({ runId, templateId })}>{release.isPending ? 'Releasing…' : RELEASE_LABEL}</Button>
      </DialogFooter>
    </FormDialog>
  )
}
