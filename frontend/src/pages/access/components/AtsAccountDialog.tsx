import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { client, orpc } from '@/lib/orpc'
import type { Account } from './labels'

export function AtsAccountDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { employeeCode } = account
  const [password, setPassword] = useState('')
  const check = useQuery({ ...orpc.accounts.ats.inspect.queryOptions({ input: { employeeCode } }), retry: false, staleTime: 0, gcTime: 0 })
  const link = check.data
  const change = useMutation({
    mutationFn: async () => {
      if (!link) throw new Error('Check the ATS account first.')
      await client.accounts.confirmPassword({ password })
      return client.accounts.ats.change({ employeeCode, subject: link.subject, expectedLinkId: link.linkId, action: link.linkId ? 'unlink' : 'link' })
    },
    onSettled: () => setPassword(''),
  })
  return (
    <FormDialog onOpenChange={open => !open && onClose()} busy={change.isPending} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>ATS account</DialogTitle>
        <DialogDescription>{account.name} · {employeeCode}</DialogDescription>
      </DialogHeader>
      {change.data ? <p role="status">{change.data.linked ? 'Account linked. Open ATS from the workspace menu.' : 'Account unlinked. Connected sessions have ended.'}</p> : <>
        {check.isPending && <p role="status">Checking the employee code and work email…</p>}
        <FormError error={check.error ?? change.error} />
        {link && !check.error && <>
          <div className="rounded-2xl bg-surface-2 p-3 text-sm break-words">
            <p className="font-medium">{link.name ?? 'Linked account'} · ATS #{link.subject}</p>
            <p>{link.email ?? 'Unlinking ends connected ATS sessions.'}</p>
          </div>
          <p className="text-sm text-muted-foreground">ATS roles and permissions stay unchanged.</p>
          <label className="space-y-1 text-sm">Confirm your HRMS password
            <Input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
          </label>
        </>}
      </>}
      <DialogFooter>
        {change.data ? <Button onClick={onClose}>Done</Button> : <>
          <DialogCancel />
          {link && !check.error && <Button variant={link.linkId ? 'destructive' : 'default'} disabled={!password || check.isFetching || change.isPending} onClick={() => change.mutate()}>
            {link.linkId ? 'Unlink account' : 'Link account'}
          </Button>}
        </>}
      </DialogFooter>
    </FormDialog>
  )
}
