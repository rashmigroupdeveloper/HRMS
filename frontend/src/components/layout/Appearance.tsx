import { useLayoutEffect, useState, type ReactNode } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Landscape } from './Landscape'
import { TintContext, tints } from './tints'
import './appearance.css'

function readTint(key: string) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    return tints.find(t => t.name === value?.tint) ?? tints[0]
  } catch { return tints[0] }
}

export function Appearance({ employeeCode, open, onOpenChange, children }: {
  employeeCode?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  const key = 'rashmione.appearance.v1.' + employeeCode
  const [saved, setSaved] = useState(() => employeeCode ? readTint(key) : tints[0])
  const [draft, setDraft] = useState(saved)
  const [error, setError] = useState(false)
  const current = open ? draft : saved

  useLayoutEffect(() => {
    if (current === tints[0]) return
    const root = document.documentElement
    root.style.setProperty('--personal-accent', current.color)
    root.style.setProperty('--personal-ink', current.ink)
    root.style.setProperty('--personal-sky', current.sky)
    root.style.setProperty('--personal-haze', current.haze)
    root.dataset.tint = current.name
    return () => {
      root.style.removeProperty('--personal-accent')
      root.style.removeProperty('--personal-ink')
      root.style.removeProperty('--personal-sky')
      root.style.removeProperty('--personal-haze')
      delete root.dataset.tint
    }
  }, [current])

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ tint: draft.name }))
      setSaved(draft)
      setError(false)
      onOpenChange(false)
    } catch { setError(true) }
  }

  function cancel() {
    setDraft(saved)
    setError(false)
    onOpenChange(false)
  }

  return (
    <TintContext.Provider value={current}>
      {children}
      <Sheet open={open} onOpenChange={next => { if (!next) cancel() }}>
        <SheetContent className="appearance gap-0 border-0 bg-card data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader className="px-5 pt-6 pb-4">
            <SheetTitle className="text-2xl tracking-tight">Appearance</SheetTitle>
            <SheetDescription>Choose a colour tint for Home, My Profile and your workspaces on this browser.</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
            <fieldset>
              <legend className="mb-3 font-medium">Colour tint</legend>
              <div className="grid grid-cols-2 gap-3">
                {tints.map(t => (
                  <button key={t.name} className="tint-print flex flex-col" aria-pressed={draft === t} aria-label={t.name} onClick={() => setDraft(t)}>
                    <span className="relative isolate block aspect-[2/1] w-full overflow-hidden">
                      <Landscape tint={t} />
                      {draft === t && <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-white text-black shadow-sm"><Check className="size-4" /></span>}
                    </span>
                    <span className="flex items-center gap-2 px-2.5 py-2">
                      <span className="size-4 shrink-0 rounded-full" style={{ background: t.color }} />
                      <span>{t.name}<span className="block text-xs font-normal text-muted-foreground">{t.title}</span></span>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
          {error && <p role="alert" className="px-6 text-negative-ink">Allow site storage in this browser to save your choices.</p>}
          <div className="flex items-center gap-3 border-t px-5 py-4">
            <button className="mr-auto min-h-11" onClick={() => setDraft(tints[0])}><RotateCcw className="mr-1 inline size-4" /> Reset</button>
            <button className="min-h-11" onClick={cancel}>Cancel</button>
            <button className="min-h-11 rounded-full bg-gold px-5 font-semibold text-gold-foreground" onClick={save}>Save</button>
          </div>
        </SheetContent>
      </Sheet>
    </TintContext.Provider>
  )
}
