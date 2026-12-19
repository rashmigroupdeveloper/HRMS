import { useQuery } from '@tanstack/react-query'
import { Download, ExternalLink } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/utils'

export type ViewedDocument = {
  // what the file is and its name, shown above it
  title: string
  fileName: string
  // the same key opens the same file again without loading it twice (e.g. "candidate-document-12")
  fileKey: string
  load: () => Promise<Blob>
}

// A stored document shown in place - a PDF in the browser's own viewer, an image fitted to the window - with
// "Open in new tab" and "Download". `doc` null = closed.
export function DocumentViewer({ doc, onClose }: { doc: ViewedDocument | null; onClose: () => void }) {
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="flex h-[min(90dvh,60rem)] flex-col gap-3 rounded-3xl p-4 sm:max-w-5xl sm:p-5">
        {doc && <ViewerBody doc={doc} />}
      </DialogContent>
    </Dialog>
  )
}

function ViewerBody({ doc }: { doc: ViewedDocument }) {
  const file = useQuery({ queryKey: ['document-viewer', doc.fileKey], queryFn: doc.load, staleTime: Infinity, retry: false })
  const url = useMemo(() => (file.data ? URL.createObjectURL(file.data) : null), [file.data])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const type = file.data?.type ?? ''

  function download() {
    if (!url) return
    Object.assign(document.createElement('a'), { href: url, download: doc.fileName }).click()
  }

  return (
    <>
      <DialogHeader className="min-w-0 pr-10">
        <DialogTitle className="truncate">{doc.title}</DialogTitle>
        <DialogDescription className="truncate">{doc.fileName}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-surface-2">
        {file.isPending ? (
          <Skeleton role="status" aria-label={`Loading ${doc.fileName}`} className="size-full rounded-2xl" />
        ) : file.error ? (
          <p role="alert" className="p-4 text-sm text-negative-ink">{errorMessage(file.error)}</p>
        ) : type.startsWith('image/') ? (
          <img src={url!} alt={doc.title} className="size-full object-contain" />
        ) : type === 'application/pdf' ? (
          <iframe src={url!} title={doc.title} className="size-full border-0" />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">This file cannot be shown here - download it to open it.</p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={!url} onClick={() => url && window.open(url, '_blank', 'noopener')}>
          <ExternalLink aria-hidden /> Open in new tab
        </Button>
        <Button size="sm" disabled={!url} onClick={download}>
          <Download aria-hidden /> Download
        </Button>
      </div>
    </>
  )
}
