import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { REQUEST_KINDS } from './request-kinds'

export function RequestTypeFilter({ counts, total, chosen, onKind }: {
  counts: Map<string, number>
  total?: number
  chosen: string | null
  onKind: (kind: string | null) => void
}) {
  return (
    <NativeSelect aria-label="Request type" value={chosen ?? ''} onChange={e => onKind(e.target.value || null)}
      className="w-full min-w-0 rounded-full bg-card shadow-card sm:w-56 [&_select]:h-10 [&_select]:rounded-full [&_select]:border-0 [&_select]:pl-4">
      <NativeSelectOption value="">All request types{total !== undefined && ' · ' + total}</NativeSelectOption>
      {REQUEST_KINDS.map(({ feature, tab }) => (
        <NativeSelectOption key={feature} value={feature}>
          {tab}{total !== undefined && ' · ' + (counts.get(feature) ?? 0)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}
