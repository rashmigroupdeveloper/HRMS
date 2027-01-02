// Why a master record (a department, a cost centre, a position) cannot be deleted, or null when nothing uses it.
// `uses`: how many records of each kind name it; `labels`: each kind in HR's words. Says where it is used, never how many
// or whose - the person deleting it may not be allowed to see those records.
export function inUseMessage<K extends string>(name: string, uses: Record<K, number>, labels: Record<K, string>): string | null {
  const where = [...new Set((Object.keys(labels) as K[]).filter((kind) => uses[kind] > 0).map((kind) => labels[kind]))]
  if (!where.length) return null
  return `${name} is in use (${where.join(', ')}), so it cannot be deleted. Retire it instead: existing records keep it and it is no longer offered for new ones.`
}
