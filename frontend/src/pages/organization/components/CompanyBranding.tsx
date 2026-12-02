import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus } from 'lucide-react'
import { FormDialog, DialogCancel } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import type { Company } from './company-facts'

export function CompanyBranding({ company }: { company: Company }) {
  const [open, setOpen] = useState(false)
  const access = useAccess()
  if (!access.coversWhole('ORGANIZATION', 'WRITE', { companyId: company.id })) return null
  return <>
    <Button variant="secondary" size="sm" className="max-sm:h-9" onClick={() => setOpen(true)}><ImagePlus /> Company logo</Button>
    {open && <LogoForm company={company} onClose={() => setOpen(false)} />}
  </>
}
function LogoForm({ company, onClose }: { company: Company; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const queryClient = useQueryClient()
  const done = () => { void queryClient.invalidateQueries({ queryKey: orpc.organization.companies.key() }); onClose() }
  const upload = useMutation(orpc.organization.companies.uploadLogo.mutationOptions({ onSuccess: done }))
  const remove = useMutation(orpc.organization.companies.removeLogo.mutationOptions({ onSuccess: done }))
  const pending = upload.isPending || remove.isPending
  const revision = { id: company.id, expectedUpdatedAt: company.updatedAt }
  return <FormDialog dirty={file !== null} onOpenChange={open => { if (!open && !pending) onClose() }}>
    <DialogTitle>Company logo</DialogTitle>
    <DialogDescription>{company.name} · Used on dashboards and default document headers. Custom letterheads are configured in Letter templates.</DialogDescription>
    <div className="space-y-2 py-2">
      <Label htmlFor="company-logo-file">PNG or JPEG · up to 512 KB</Label>
      <Input id="company-logo-file" type="file" accept="image/png,image/jpeg" disabled={pending} onChange={event => setFile(event.target.files?.[0] ?? null)} />
      <p className="text-xs text-muted-foreground">A square or landscape logo with clear space around it works best.</p>
      <FormError error={upload.error ?? remove.error} />
    </div>
    <DialogFooter className="flex-wrap">
      {company.hasLogo && <Button variant="ghost" disabled={pending} onClick={() => remove.mutate(revision)}>Remove logo</Button>}
      <DialogCancel disabled={pending} />
      <Button disabled={!file || pending} onClick={() => { if (file) upload.mutate({ ...revision, file }) }}>{pending ? 'Saving…' : 'Save logo'}</Button>
    </DialogFooter>
  </FormDialog>
}
