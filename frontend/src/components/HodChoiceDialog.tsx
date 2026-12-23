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
import { cn } from '@/lib/utils'

// "Change HOD" (the user, 2026-12-23): gives one employee - or the employees ticked in the list - an HOD picked as a
// PERSON, by name or code, among the people who head a department now (HR knows who the HOD is, never the company ->
// plant -> department structure), or puts them back with their own department's HOD. Used by the profile's Job tab and
// the employees list. The backend checks every rule again (employees.hods.assign).

type Mode = 'OWN' | 'CHOSEN'

export function HodChoiceDialog({
  people,
  stored,
  chosen,
  departmentHod,
  onClose,
  onDone,
}: {
  // whose HOD is set
  people: { employeeCode: string; name: string }[]
  // what the caller knows is stored for the one employee: nothing chosen, a chosen HOD (`chosen`), or a chosen HOD who
  // heads nothing any more (`LAPSED` - saving "Department's HOD" clears it). Not given (the ticked employees of the
  // list): unknown, so any complete choice can be saved
  stored?: 'NONE' | 'CHOSEN' | 'LAPSED'
  // the HOD chosen for the one employee now (with `stored` CHOSEN)
  chosen?: PickedEmployee | null
  // one employee: who heads their own department now, shown beside "Department's HOD"
  departmentHod?: string | null
  onClose: () => void
  onDone?: () => void
}) {
  const queryClient = useQueryClient()
  const one = people.length === 1 ? people[0] : undefined
  const [mode, setMode] = useState<Mode>(chosen ? 'CHOSEN' : 'OWN')
  const [code, setCode] = useState(chosen?.employeeCode ?? '')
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
  // the choice is what is stored already - only when the caller knows what is stored
  const same = stored !== undefined && (mode === 'OWN' ? stored === 'NONE' : stored === 'CHOSEN' && code === chosen?.employeeCode)
  const ready = mode === 'OWN' || !!code
  const dirty = stored !== undefined ? !same && ready : mode === 'CHOSEN' && !!code

  return (
    <FormDialog dirty={dirty && !save.isSuccess} busy={save.isPending} className="rounded-3xl sm:max-w-md" onOpenChange={(open) => !open && onClose()}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-1">
          {one ? `HOD of ${one.name}` : `HOD of ${people.length} employees`}
          <InfoTip label="How a chosen HOD works">
            <p>The HOD approves the employee&apos;s requests after the reporting manager and sees them in &quot;My department&quot;.</p>
            <p className="mt-2">
              Normally that is the head of the employee&apos;s own department. Pick another HOD when the employee works for that person - an IT engineer
              serving the Production head, for example.
            </p>
            <p className="mt-2">
              Only people who head a department now can be picked. If that person stops heading any department, or the employee is moved to another
              plant or department, the employee goes back to their department&apos;s HOD.
            </p>
          </InfoTip>
        </DialogTitle>
      </DialogHeader>
      <div className="grid gap-2" role="radiogroup" aria-label="Whose HOD">
        <Choice checked={mode === 'OWN'} onSelect={() => setMode('OWN')} title="Department's HOD" detail={one ? (departmentHod ?? 'Nobody heads their department now') : 'Each one\'s own department head'} />
        <Choice checked={mode === 'CHOSEN'} onSelect={() => setMode('CHOSEN')} title="Another HOD" detail="Someone who heads a department now" />
      </div>
      {mode === 'CHOSEN' && (
        <div className="space-y-1">
          <Label htmlFor="chosen-hod" className="text-xs text-muted-foreground">
            HOD *
          </Label>
          <EmployeePicker
            id="chosen-hod"
            hodsOnly
            value={code}
            initial={chosen}
            excludeCodes={people.map((p) => p.employeeCode)}
            placeholder="Type the HOD's name or code…"
            onChange={(picked) => setCode(picked?.employeeCode ?? '')}
          />
        </div>
      )}
      <FormError error={save.error} />
      <DialogFooter>
        <DialogCancel disabled={save.isPending} />
        <Button
          variant="gold"
          disabled={!ready || same || save.isPending}
          onClick={() => save.mutate({ employeeCodes: people.map((p) => p.employeeCode), hodCode: mode === 'OWN' ? null : code })}
        >
          {save.isPending ? 'Saving…' : 'Save HOD'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}

function Choice({ checked, onSelect, title, detail }: { checked: boolean; onSelect: () => void; title: string; detail: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        'flex min-h-11 items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        checked ? 'border-foreground/40 bg-surface-2' : 'border-border hover:bg-surface-2/60',
      )}
    >
      <span aria-hidden className={cn('grid size-4 shrink-0 place-items-center rounded-full border', checked ? 'border-foreground' : 'border-muted-foreground/50')}>
        {checked && <span className="size-2 rounded-full bg-foreground" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{detail}</span>
      </span>
    </button>
  )
}
