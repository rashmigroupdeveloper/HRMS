import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { FormDialog, DialogCancel } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { type client, orpc } from '@/lib/orpc'
import { fromDateInput, toDateInput } from '@/lib/utils'

export type GuestHouseCharge = Awaited<ReturnType<typeof client.guestHouses.list>>['items'][number]

export function GuestHouseChargeDialog({ charge, onClose, onSaved }: { charge?: GuestHouseCharge; onClose: () => void; onSaved: () => void }) {
  const [employeeCode, setEmployeeCode] = useState(charge?.employeeCode ?? '')
  const [bookingReference, setBookingReference] = useState(charge?.bookingReference ?? '')
  const [checkIn, setCheckIn] = useState(charge ? toDateInput(charge.checkIn) : '')
  const [checkOut, setCheckOut] = useState(charge ? toDateInput(charge.checkOut) : '')
  const [amount, setAmount] = useState(charge ? String(charge.amount) : '')
  const [dirty, setDirty] = useState(false)
  const [validation, setValidation] = useState('')
  const save = useMutation(orpc.guestHouses.save.mutationOptions({ onSuccess: onSaved }))

  return (
    <FormDialog dirty={dirty} onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
      <DialogHeader>
        <DialogTitle>{charge ? 'Edit guest-house charge' : 'Record guest-house charge'}</DialogTitle>
        <DialogDescription>Enter the employee’s approved share from the booking or bill.</DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onChange={() => { setDirty(true); setValidation('') }} onSubmit={(event) => {
        event.preventDefault()
        const from = fromDateInput(checkIn)
        const to = fromDateInput(checkOut)
        if (!from || !to || from > to) {
          setValidation('Enter a checkout date on or after check-in.')
          return
        }
        save.mutate({
          ...(charge && { existing: { id: charge.id, expectedUpdatedAt: charge.updatedAt } }),
          employeeCode, bookingReference, checkIn: from, checkOut: to, amount: Number(amount),
        })
      }}>
        <div className="space-y-1.5">
          <Label htmlFor="guest-house-employee">Employee code</Label>
          <Input id="guest-house-employee" required maxLength={40} value={employeeCode} onChange={(event) => setEmployeeCode(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="guest-house-reference">Booking reference</Label>
          <Input id="guest-house-reference" required maxLength={100} value={bookingReference} onChange={(event) => setBookingReference(event.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="guest-house-in">Check-in</Label>
            <Input id="guest-house-in" type="date" required value={checkIn} onChange={(event) => setCheckIn(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="guest-house-out">Checkout</Label>
            <Input id="guest-house-out" type="date" required min={checkIn || undefined} value={checkOut} onChange={(event) => setCheckOut(event.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="guest-house-amount">Employee deduction (₹)</Label>
          <Input id="guest-house-amount" type="number" inputMode="decimal" required min="0.01" max="1000000000" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </div>
        {validation && <p role="alert" className="text-sm text-negative-ink">{validation}</p>}
        <FormError error={save.error} />
        <DialogFooter>
          <DialogCancel disabled={save.isPending} />
          <Button variant="gold" type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save draft'}</Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}
