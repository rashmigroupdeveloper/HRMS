import { LoaderCircle } from 'lucide-react'

// A save button's text while its save runs (2026-12-15 - the user saw no sign that Save was working): a turning circle
// and "Saving…"; otherwise the button's own text
export function SavingLabel({ busy, children, label = 'Saving…' }: { busy: boolean; children: React.ReactNode; label?: string }) {
  return busy ? (
    <>
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      {label}
    </>
  ) : (
    <>{children}</>
  )
}
