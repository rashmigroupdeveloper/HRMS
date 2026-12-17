import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { CycleStartSkeleton } from '@/components/skeletons/attendance/CycleStartSkeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { CYCLE_HINT, CYCLE_LABEL, SETUP_ICONS } from './labels'
import { SetupCard } from './SetupCard'

// The day an attendance month starts (1 = the calendar month; RML: 26) - Attendance setup Edit for every company. It was
// the foot of the Month lock card until the lock moved to Payroll (the user, 2026-12-17); it cannot change while a month
// is locked (the server says so - the locks are read on Payroll now).
export function CycleStartSetup() {
  const canChange = useAccess().coversGroup('ATTENDANCE_SETUP')
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  return (
    <SetupCard icon={SETUP_ICONS.month} title="Attendance month" summary="The day each attendance month starts - the muster, the month views, the late count, the lock and payroll follow it" hint={CYCLE_HINT}>
      <FormError error={overview.error} />
      {overview.isPending && <CycleStartSkeleton label="Loading the attendance month" />}
      {overview.data && <CycleStart key={overview.data.cycleStartDay} current={overview.data.cycleStartDay} canChange={canChange} />}
    </SetupCard>
  )
}

function CycleStart({ current, canChange }: { current: number; canChange: boolean }) {
  const queryClient = useQueryClient()
  const [day, setDay] = useState(String(current))
  const save = useMutation(orpc.attendance.locks.setCycleStart.mutationOptions({ onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() }) }))
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label htmlFor="cycle-start" className="text-sm font-medium">
          {CYCLE_LABEL}
        </label>
        <Input id="cycle-start" type="number" min={1} max={28} className="h-9 w-20 rounded-xl" value={day} disabled={!canChange} onChange={(e) => setDay(e.target.value)} />
        {canChange && (
          <Button variant="secondary" size="sm" disabled={save.isPending || Number(day) === current || !(Number(day) >= 1 && Number(day) <= 28)} onClick={() => save.mutate({ cycleStartDay: Number(day) })}>
            Save
          </Button>
        )}
        {!canChange && <span className="text-xs text-muted-foreground">Changing it needs Attendance setup: Edit for all companies.</span>}
      </div>
      <FormError error={save.error} />
    </div>
  )
}
