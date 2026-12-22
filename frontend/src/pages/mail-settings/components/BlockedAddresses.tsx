import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { BLOCKED_HEADINGS, BLOCKED_TITLE, type MailSettings } from '../mail-settings-labels'

type Blocked = MailSettings['blocked'][number]

// The addresses that never get e-mail, whatever the kind (only the sign-in e-mails still reach them)
export function BlockedAddresses({ settings }: { settings: MailSettings }) {
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Blocked | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.mailSettings.key() })
  const remove = useMutation(
    orpc.mailSettings.unblockAddress.mutationOptions({
      onSuccess: () => {
        setRemoving(null)
        void refresh()
      },
    }),
  )
  return (
    <section className="surface-card min-w-0 overflow-hidden p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-0.5">
          <h2 className="text-sm font-medium">{BLOCKED_TITLE}</h2>
          <InfoTip label="How the list works">
            An address on this list is taken out of every e-mail the system sends - as the person it is for, or as a copy. An e-mail left with nobody to go
            to is not sent and not tried again. Only the sign-in e-mails (a password reset code, a new login) still reach it. The person keeps everything in
            the app: their approvals, reminders and pages are unchanged.
          </InfoTip>
        </div>
        {settings.mayChange && (
          <Button variant="gold" className="min-h-10 rounded-full" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add address
          </Button>
        )}
      </div>
      {settings.blocked.length === 0 ? (
        <EmptyState className="mt-3" title="No address on the list" hint="Every address gets the e-mails that are switched on." />
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                {BLOCKED_HEADINGS.map((heading) => (
                  <th key={heading} scope="col" className="px-2 py-2 font-medium">
                    {heading}
                  </th>
                ))}
                <th scope="col" className="px-2 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {settings.blocked.map((b) => (
                <tr key={b.id} className="border-t border-border/60">
                  <td className="px-2 py-2 font-medium break-all">{b.email}</td>
                  <td className="px-2 py-2 text-muted-foreground">{b.note ?? '-'}</td>
                  <td className="px-2 py-2 text-xs whitespace-nowrap text-muted-foreground">
                    {formatDate(b.addedAt)}
                    {b.addedBy && ` · ${b.addedBy.name}`}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {settings.mayChange && (
                      <Button size="sm" variant="ghost" className="h-9 rounded-full px-3 text-negative-ink hover:text-negative-ink" onClick={() => setRemoving(b)}>
                        <Trash2 aria-hidden />
                        Remove
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && (
        <BlockAddressDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false)
            void refresh()
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Take this address off the list?"
          description={`${removing.email} gets e-mails again from now on. What was not sent meanwhile is not sent later.`}
          confirm="Take it off"
          pending={remove.isPending}
          feedback={<FormError error={remove.error} />}
          onConfirm={() => remove.mutate({ id: removing.id })}
          onClose={() => {
            setRemoving(null)
            remove.reset()
          }}
        />
      )}
    </section>
  )
}

function BlockAddressDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  const save = useMutation(orpc.mailSettings.blockAddress.mutationOptions({ onSuccess: onSaved }))
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={!!email.trim() || !!note.trim()} busy={save.isPending} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Add an address that never gets e-mail</DialogTitle>
      </DialogHeader>
      <form
        id="block-address"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ email: email.trim(), note: note.trim() || undefined })
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="block-email" className="text-xs font-medium text-muted-foreground">
            E-mail address
          </Label>
          <Input id="block-email" type="email" required autoFocus className="rounded-xl" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="block-note" className="text-xs font-medium text-muted-foreground">
            Why (optional)
          </Label>
          <Input id="block-note" maxLength={200} className="rounded-xl" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </form>
      <FormError error={save.error} />
      <DialogFooter>
        <DialogCancel />
        <Button type="submit" form="block-address" variant="gold" disabled={save.isPending || !email.trim()}>
          {save.isPending ? 'Saving…' : 'Add to the list'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
