import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { EmployeePicker, type PickedEmployee } from '@/components/EmployeePicker'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { orpc } from '@/lib/orpc'

// "Change HOD" (the user, 2026-12-23): HR types the HOD's name or code, picks the person and saves - nothing else. HR
// never chooses between "the department's HOD" and "another HOD", nor a company -> plant -> department: the backend
// decides (employees.hods.assign) - the head of the employee's own department is followed as the department's HOD
// (nothing stored), anyone else becomes their chosen HOD. One employee on the profile's Job tab, or the employees ticked
// in the list; only people who head a department now can be picked.

export function HodChoiceDialog({
  people,
  current,
  lapsed = false,
  onClose,
  onDone,
}: {
  // whose HOD is set
  people: { employeeCode: string; name: string }[]
  // one employee: their HOD now - offered first; saving the same person again changes nothing
  current?: PickedEmployee | null
  // one employee: a chosen HOD who heads nothing any more is still stored - picking anyone, their HOD now too, replaces it
  lapsed?: boolean
  onClose: () => void
  onDone?: () => void
}) {
  const queryClient = useQueryClient()
  const one = people.length === 1 ? people[0] : undefined
  // never the employee themselves (one who heads their own department)
  const start = current && !people.some((p) => p.employeeCode === current.employeeCode) ? current : null
  const [code, setCode] = useState(start?.employeeCode ?? '')
  const save = useMutation(
    orpc.employees.hods.assign.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.employees.key() })
        void queryClient.invalidateQueries({ queryKey: orpc.employees.hods.key() })
        onDone?.()
        onClose()
      },
    }),
  )
  const same = !!one && !lapsed && code === start?.employeeCode
  const dirty = !!code && code !== (start?.employeeCode ?? '')

  return (
    <FormDialog dirty={dirty && !save.isSuccess} busy={save.isPending} className="rounded-3xl sm:max-w-md" onOpenChange={(open) => !open && onClose()}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1">
          {one ? `HOD of ${one.name}` : `HOD of ${people.length} employees`}
          <InfoTip label="How the HOD is set">
            <p>The HOD approves the employee&apos;s requests after the reporting manager and sees them in &quot;My department&quot;.</p>
            <p className="mt-2">
              Pick the person the employee works for - an IT engineer serving the Production head, for example. When that person heads the
              employee&apos;s own department, the employee simply follows their department&apos;s HOD.
            </p>
            <p className="mt-2">
              Only people who head a department now can be picked. If the person stops heading any department, or the employee is moved to another
              plant or department, the employee goes back to their department&apos;s HOD.
            </p>
          </InfoTip>
        </DialogTitle>
      </DialogHeader>
      <div className="space-y-1">
        <Label htmlFor="chosen-hod" className="text-xs text-muted-foreground">
          HOD *
        </Label>
        <EmployeePicker
          id="chosen-hod"
          hodsOnly
          value={code}
          initial={start}
          excludeCodes={people.map((p) => p.employeeCode)}
          placeholder="Type the HOD's name or code…"
          onChange={(picked) => setCode(picked?.employeeCode ?? '')}
        />
      </div>
      <FormError error={save.error} />
      <DialogFooter>
        <DialogCancel disabled={save.isPending} />
        <Button variant="gold" disabled={!code || same || save.isPending} onClick={() => save.mutate({ employeeCodes: people.map((p) => p.employeeCode), hodCode: code })}>
          {save.isPending ? 'Saving…' : 'Save HOD'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
