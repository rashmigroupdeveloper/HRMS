import { FileText, Image } from 'lucide-react'
import { useState } from 'react'
import { client } from '@/lib/orpc'
import { cn, openPdf } from '@/lib/utils'
import { fileSize, type AnnouncementFile } from '@/pages/announcements/announcement-labels'

// An announcement's files as small cards - a tap opens the file in a new tab (the API checks the reader may open it).
// Used by the announcements pages and the new-announcement popup of the app frame; `dark` on the charcoal notice block.
const KIND: Record<string, string> = { 'application/pdf': 'PDF', 'image/jpeg': 'JPG', 'image/png': 'PNG' }

export function AnnouncementFiles({ files, dark = false, className }: { files: AnnouncementFile[]; dark?: boolean; className?: string }) {
  const [problem, setProblem] = useState<string | null>(null)
  if (!files.length) return null
  return (
    <div className={cn('space-y-1', className)}>
      <ul className="flex flex-wrap gap-2">
        {files.map((file) => {
          const Icon = file.mimeType === 'application/pdf' ? FileText : Image
          return (
            <li key={file.id} className="min-w-0">
              <button
                type="button"
                className={cn(
                  'flex min-h-12 max-w-72 items-center gap-2.5 rounded-2xl py-1.5 pr-3.5 pl-1.5 text-left outline-none transition-colors focus-visible:ring-2',
                  dark
                    ? 'bg-hero-foreground/10 text-hero-foreground hover:bg-hero-foreground/15 focus-visible:ring-gold'
                    : 'bg-surface-2 hover:bg-gold-soft focus-visible:ring-ring',
                )}
                onClick={() => {
                  setProblem(null)
                  void openPdf(() => client.announcements.file({ id: file.id }), setProblem)
                }}
              >
                <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-xl', dark ? 'bg-gold text-gold-foreground' : 'bg-card shadow-card')}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{file.fileName}</span>
                  <span className={cn('block text-xs', dark ? 'text-hero-muted' : 'text-muted-foreground')}>
                    {KIND[file.mimeType] ?? 'File'} · {fileSize(file.sizeBytes)}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {problem && <p role="alert" className={cn('text-xs', dark ? 'text-gold' : 'text-negative-ink')}>{problem}</p>}
    </div>
  )
}
