import { useState } from 'react'

// A list that arrives whole, shown a page at a time (2027-01-02) - a run has up to some thousands of people, and none of its
// lists may draw them all at once. `of`: what the list is narrowed to - another filter or name starts at its first page; a
// list that got shorter stays on its last page. `pager` goes to RangePager as it is.
export function usePaged<T>(items: readonly T[], size: number, of = '') {
  const [at, setAt] = useState({ of, page: 1 })
  const page = Math.min(at.of === of ? at.page : 1, Math.max(1, Math.ceil(items.length / size)))
  return { rows: items.slice((page - 1) * size, page * size), pager: { page, size, total: items.length, onPage: (next: number) => setAt({ of, page: next }) } }
}

// whether a person is who was typed: a part of the name or of the code
export const isNamed = (person: { name?: string | null; employeeCode?: string | null }, text: string) => {
  const words = text.trim().toLowerCase()
  return !words || `${person.name ?? ''} ${person.employeeCode ?? ''}`.toLowerCase().includes(words)
}
