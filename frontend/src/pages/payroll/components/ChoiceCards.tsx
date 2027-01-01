import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Choice<T extends string> = { value: T; title: ReactNode; text: ReactNode; disabled?: boolean }

// A choice between a few ways of doing something, each with what it means (2026-12-31: how a salary is held, how a held
// one is paid) - radio buttons drawn as cards, one under the other. `label` names the group for screen readers.
export function ChoiceCards<T extends string>({ name, label, value, onChange, options }: { name: string; label: string; value: T; onChange: (value: T) => void; options: readonly Choice<T>[] }) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className={cn(
            'flex items-start gap-3 rounded-2xl border p-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
            o.disabled ? 'cursor-not-allowed text-muted-foreground' : value === o.value ? 'cursor-pointer border-foreground/60 bg-surface-2/50' : 'cursor-pointer hover:bg-surface-2/40',
          )}
        >
          <input type="radio" name={name} className="mt-0.5 size-4 shrink-0 accent-foreground outline-none" checked={value === o.value} disabled={o.disabled} onChange={() => onChange(o.value)} />
          <span className="min-w-0">
            <span className="block text-sm leading-5 font-medium">{o.title}</span>
            <span className="block text-xs leading-5 text-muted-foreground">{o.text}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
