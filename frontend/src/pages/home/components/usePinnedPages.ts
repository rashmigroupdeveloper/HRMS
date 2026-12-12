import { useState } from 'react'

// The saved values only order shortcuts already allowed in this role.
export function usePinnedPages(role?: number | null) {
  const key = 'hrms.manage.pages.' + role
  const [saved, setSaved] = useState<Record<string, string[]>>({})
  let pins = saved[key]
  if (!pins) {
    try {
      const urls: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      pins = Array.isArray(urls) ? urls.filter((v): v is string => typeof v === 'string').slice(0,2) : []
    } catch { pins = [] }
  }
  function toggle(url: string) {
    const next = pins.includes(url) ? pins.filter(p => p !== url) : [url, ...pins].slice(0,2)
    setSaved({ ...saved, [key]: next })
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Session-only preference. */ }
  }
  return { pins, toggle }
}
