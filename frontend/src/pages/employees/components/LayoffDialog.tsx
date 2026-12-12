import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAccess } from '@/hooks/useAccess'
import { type client, orpc } from '@/lib/orpc'
import { formatDate, fromDateInput, toDateInput } from '@/lib/utils'
import { LAYOFF_STATUS } from './layoffs-labels'

export type LayoffRegisterItem = Awaited<ReturnType<typeof client.employees.layoffs.register>>['items'][number]
type ScopedEmployee = Awaited<ReturnType<typeof client.employees.list>>['items'][number]

type PickedTarget = {
  employeeCode: string
  name: string
  dateOfJoining: Date
  companyCode: string
  plantName: string
}

export type LayoffDialogState =
  | { mode: 'create' }
  | { mode: 'edit'; row: LayoffRegisterItem; focusReturn?: boolean }

export function LayoffDialog({ state, onClose }: { state: LayoffDialogState; onClose: () => void }) {
  const editing = state.mode === 'edit' ? state.row : null
  const focusReturn = state.mode === 'edit' ? Boolean(state.focusReturn) : false

  const queryClient = useQueryClient()
  const { covers } = useAccess()

  // Employee picker state (only used in create mode; searches Employees within Directory View & filters to Employees Edit)
  const [picked, setPicked] = useState<PickedTarget | null>(null)
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 250)
    return () => clearTimeout(t)
  }, [typed])

  const initialStart = editing ? toDateInput(editing.startDate) : ''
  const initialRejoin = editing ? toDateInput(editing.rejoinDate) : ''
  const initialReason = editing ? editing.reason : ''

  const [startDate, setStartDate] = useState(initialStart)
  const [rejoinDate, setRejoinDate] = useState(initialRejoin)
  const [reason, setReason] = useState(initialReason)
  const [validationError, setValidationError] = useState<string | null>(null)

  const candidatesQuery = useQuery({
    ...orpc.employees.list.queryOptions({
      input: { search: search || undefined, status: 'WORKING', pageSize: 20 },
    }),
    enabled: state.mode === 'create',
  })

  const candidateItems: PickedTarget[] = (candidatesQuery.data?.items ?? [])
    .filter((emp: ScopedEmployee) =>
      covers('EMPLOYEES', 'WRITE', {
        companyId: emp.company.id,
        plantId: emp.plant.id,
        departmentId: emp.department?.id ?? null,
      }),
    )
    .map((emp: ScopedEmployee) => ({
      employeeCode: emp.employeeCode,
      name: emp.name,
      dateOfJoining: emp.dateOfJoining,
      companyCode: emp.company.code,
      plantName: emp.plant.name,
    }))

  const pickerItems = picked && !candidateItems.some((e) => e.employeeCode === picked.employeeCode) ? [picked, ...candidateItems] : candidateItems
  const labelFor = (e: PickedTarget) => `${e.name} · ${e.employeeCode}`

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: orpc.employees.layoffs.key() })
  }

  const createMutation = useMutation(
    orpc.employees.layoffs.create.mutationOptions({
      onSuccess: () => {
        refresh()
        onClose()
      },
    }),
  )

  const updateMutation = useMutation(
    orpc.employees.layoffs.update.mutationOptions({
      onSuccess: () => {
        refresh()
        onClose()
      },
    }),
  )

  const pending = createMutation.isPending || updateMutation.isPending
  const dirty = editing
    ? startDate !== initialStart || rejoinDate !== initialRejoin || reason.trim() !== initialReason
    : picked !== null || startDate !== '' || rejoinDate !== '' || reason.trim() !== ''

  const doj = editing ? editing.employee.dateOfJoining : picked?.dateOfJoining ?? null
  const isExited = editing?.employee.status === 'EXITED'

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setValidationError(null)
    createMutation.reset()
    updateMutation.reset()

    const start = fromDateInput(startDate)
    const rejoin = rejoinDate ? fromDateInput(rejoinDate) : null
    const cleanReason = reason.trim()

    if (!editing && !picked) {
      setValidationError('Choose an employee to record a lay off.')
      return
    }
    if (!start) {
      setValidationError('Enter the first day laid off.')
      return
    }
    if (doj && start < doj) {
      setValidationError(`First day laid off cannot be before the joining date (${formatDate(doj)}).`)
      return
    }
    if (rejoin && rejoin <= start) {
      setValidationError('The day back at work must be after the first day laid off.')
      return
    }
    if (isExited && !rejoin) {
      setValidationError('This employee has left — a return-to-work date is required.')
      return
    }
    if (!cleanReason) {
      setValidationError('Give the reason for the lay off.')
      return
    }

    if (editing) {
      const payload: Parameters<typeof updateMutation.mutate>[0] = { id: editing.id }
      if (startDate !== initialStart) payload.startDate = start
      if (rejoinDate !== initialRejoin) payload.rejoinDate = rejoin
      if (cleanReason !== initialReason) payload.reason = cleanReason
      if (Object.keys(payload).length === 1) {
        onClose()
        return
      }
      updateMutation.mutate(payload)
      return
    }

    createMutation.mutate({
      employeeCode: picked!.employeeCode,
      startDate: start,
      ...(rejoin ? { rejoinDate: rejoin } : {}),
      reason: cleanReason,
    })
  }

  return (
    <FormDialog dirty={dirty} onOpenChange={(open) => !open && onClose()} className="rounded-3xl sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing ? (focusReturn ? 'Mark return to work' : 'Edit lay off') : 'Record lay off'}</DialogTitle>
        <DialogDescription>
          {editing
            ? 'Update dates or record when the employee returned to work.'
            : 'Record a temporary lay off for an active or on-notice employee inside your edit scope.'}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {editing ? (
          <div className="rounded-2xl bg-surface-2/75 px-3.5 py-2.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{editing.employee.name}</p>
              <Pill tone={LAYOFF_STATUS[editing.status].tone}>{LAYOFF_STATUS[editing.status].label}</Pill>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {editing.employee.employeeCode} · {editing.employee.company.code} · {editing.employee.plant.name} · Joined {formatDate(editing.employee.dateOfJoining)}
            </p>
            {isExited && <p className="mt-1 text-xs font-medium text-warning-ink">Employee has exited — a return-to-work date is required.</p>}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="layoff-employee">Employee</Label>
            <Combobox<PickedTarget>
              items={pickerItems}
              filter={null}
              value={picked}
              onValueChange={(next) => {
                setPicked(next)
                setValidationError(null)
              }}
              onInputValueChange={setTyped}
              itemToStringLabel={labelFor}
              itemToStringValue={(item) => item.employeeCode}
              isItemEqualToValue={(a, b) => a.employeeCode === b.employeeCode}
              autoHighlight
            >
              <ComboboxInput
                id="layoff-employee"
                placeholder="Type employee name or code…"
                className="h-9 w-full rounded-xl bg-card"
                showClear={!!picked}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && event.currentTarget.getAttribute('aria-expanded') !== 'true') event.preventBaseUIHandler()
                }}
              />
              <ComboboxContent>
                <ComboboxEmpty>{candidatesQuery.isFetching ? 'Searching…' : 'No writable active employees match.'}</ComboboxEmpty>
                <ComboboxList>
                  {(emp: PickedTarget) => (
                    <ComboboxItem key={emp.employeeCode} value={emp}>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{emp.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {emp.employeeCode} · {emp.companyCode} · {emp.plantName}
                        </p>
                      </div>
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            {picked && (
              <p className="text-xs text-muted-foreground">
                {picked.companyCode} · {picked.plantName} · Joined {formatDate(picked.dateOfJoining)}
              </p>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="layoff-start">First day laid off</Label>
            <Input
              id="layoff-start"
              type="date"
              className="h-9 rounded-xl bg-card"
              min={doj ? toDateInput(doj) : undefined}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="layoff-rejoin">Day back at work</Label>
              {editing && rejoinDate && !isExited && (
                <button
                  type="button"
                  onClick={() => setRejoinDate('')}
                  className="text-xs font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Clear date
                </button>
              )}
            </div>
            <Input
              id="layoff-rejoin"
              type="date"
              autoFocus={focusReturn}
              className="h-9 rounded-xl bg-card"
              min={startDate || undefined}
              value={rejoinDate}
              onChange={(e) => setRejoinDate(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{isExited ? 'Required for exited employees.' : 'Leave empty if still laid off.'}</p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="layoff-reason">Reason</Label>
          <Textarea
            id="layoff-reason"
            rows={3}
            maxLength={500}
            className="rounded-xl bg-card"
            placeholder="Reason for temporary lay off (up to 500 characters)…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        {validationError && <p role="alert" className="text-sm text-negative-ink">{validationError}</p>}
        <FormError error={createMutation.error ?? updateMutation.error} />

        <DialogFooter>
          <DialogCancel disabled={pending} />
          <Button type="submit" variant={editing ? 'default' : 'gold'} disabled={pending}>
            {pending ? 'Saving…' : editing ? (focusReturn && rejoinDate && rejoinDate !== initialRejoin ? 'Save return date' : 'Save changes') : 'Record lay off'}
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}
