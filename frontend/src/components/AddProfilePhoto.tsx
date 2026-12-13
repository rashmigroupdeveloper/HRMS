import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { FormError } from '@/components/FormError'
import { orpc } from '@/lib/orpc'

export function AddProfilePhoto({ employeeCode }: { employeeCode: string }) {
  const picker = useRef<HTMLInputElement>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const upload = useMutation(orpc.employees.documents.upload.mutationOptions({
    onSuccess: () => queryClient.invalidateQueries({
      queryKey: orpc.employees.documents.list.queryKey({ input: { employeeCode } }),
    }),
  }))

  function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return

    upload.reset()
    if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
      setFileError('Choose a JPG or PNG photo.')
      return
    }

    setFileError(null)
    upload.mutate({ employeeCode, type: 'PHOTO', file })
  }

  return (
    <div className="min-w-0 space-y-2">
      <button type="button" disabled={upload.isPending} onClick={() => picker.current?.click()} className="home-me-glass inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait">
        <Camera aria-hidden className="size-3.5" />{upload.isPending ? 'Uploading…' : 'Add your photo'}
      </button>
      <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={selectPhoto} />
      {fileError && <p role="alert" className="text-xs text-negative-ink">{fileError}</p>}
      <FormError error={upload.error} />
    </div>
  )
}
