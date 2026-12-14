import './profile.css'
import { ArrowUpRight, Check, ChevronDown, Copy, Eye, EyeOff, Network, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { AddProfilePhoto } from '@/components/AddProfilePhoto'
import { type ProfileTab } from '@/components/skeletons/employees/EmployeeProfileSkeleton'
import { cn, initialsOf } from '@/lib/utils'
import { useMyPhoto } from '@/pages/home/components/useMyPhoto'
import { fullName, STATUS_LABEL, type EmployeeProfile } from './labels'
import { Landscape } from '@/components/layout/Landscape'

export function ProfileCover({ employee: e, tenure }: { employee: EmployeeProfile; tenure: string }) {
  const photo = useMyPhoto(e.documentsHidden ? undefined : e.employeeCode)
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const name = fullName(e)
  useEffect(() => {
    if (copy === 'idle') return
    const timer = setTimeout(() => setCopy('idle'), 2400)
    return () => clearTimeout(timer)
  }, [copy])
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(e.employeeCode)
      setCopy('copied')
    } catch {
      setCopy('failed')
    }
  }
  return (
    <header className="profile-cover">
      <Landscape profile />
      <div className="profile-who">
        <div className="profile-portrait">
          <div className="profile-frame">
            {photo.url ? <img src={photo.url} alt={name} /> : <span aria-hidden>{initialsOf(name)}</span>}
          </div>
          {!e.documentsHidden && !photo.pending && (photo.url
            ? <Link to="/ess/me?tab=documents">{photo.waitingForHr ? 'Pending review' : 'My photo'} <ArrowUpRight aria-hidden className="size-3" /></Link>
            : <AddProfilePhoto employeeCode={e.employeeCode} />)}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span>My profile</span>
            <span className="profile-status"><i data-status={e.status} />{STATUS_LABEL[e.status]}</span>
          </div>
          <h1>{name}</h1>
          <p>{[e.designation?.name, e.department?.name].filter(Boolean).join(' · ')}</p>
          <p className="mt-1 text-sm text-white/75">{e.company.name}</p>
          <div className="profile-actions">
            <button type="button" onClick={copyCode} aria-label={'Copy employee code ' + e.employeeCode}>
              {copy === 'copied' ? <Check aria-hidden /> : <Copy aria-hidden />}
              <span className="select-text">{e.employeeCode}</span>
            </button>
            <Link to={'/ess/employees?' + new URLSearchParams({ view: 'chart', code: e.employeeCode })}>
              <Network aria-hidden /> Reporting line
            </Link>
            <span role="status">{copy === 'copied' ? 'Copied' : copy === 'failed' ? 'Select the code to copy it' : ''}</span>
          </div>
        </div>
      </div>
      <p className="profile-tenure">{tenure}</p>
    </header>
  )
}

const keywords: Record<string, string> = {
  job: 'work overview manager designation plant cost centre location holiday joining email phone probation notice department',
  personal: 'birth birthday blood gender nationality marital',
  contact: 'address emergency permanent phone',
  background: 'qualification experience previous employer certifications',
  family: 'dependants spouse children nominee gratuity',
  ids: 'aadhaar pan passport ifsc account identity',
  statutory: 'epf uan esi pension',
  salary: 'compensation ctc pay earnings history',
  documents: 'photo upload proof verification',
  letters: 'appointment confirmation relieving',
  medical: 'health conditions',
  record: 'joining history created',
}

export function ProfileNavigator({ tabs, active, open }: { tabs: ProfileTab[]; active: string; open: (key: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const [search, setSearch] = useState('')
  const nav = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const match = search.trim().toLowerCase()
  const filtered = tabs.filter(t => (t.label + ' ' + keywords[t.value]).toLowerCase().includes(match))
  const current = tabs.find(t => t.value === active)
  function close() {
    setSearch('')
    setExpanded(false)
    if (expanded) toggle.current?.focus()
  }
  function select(value: string) {
    open(value)
    close()
    // Starting another section from a scrolled page should reveal its first row.
    requestAnimationFrame(() => {
      const profile = nav.current?.closest('.self-profile')
      const panel = profile?.querySelector<HTMLElement>('[data-slot="tabs-content"]:not([hidden])')
      if (!panel || !nav.current) return
      const narrow = toggle.current?.offsetHeight
      const offset = narrow ? nav.current.getBoundingClientRect().bottom : 96
      if (panel.getBoundingClientRect().top < offset - 2) {
        window.scrollBy({ top: panel.getBoundingClientRect().top - offset - 12, behavior: 'instant' })
      }
    })
  }
  return (
    <nav ref={nav} aria-label="Profile sections" className="profile-nav surface-card" onKeyDown={event => {
      if (event.key === 'Escape') close()
    }}>
      <button type="button" ref={toggle} className="profile-nav-toggle" aria-expanded={expanded} aria-controls="profile-options"
        onClick={() => expanded ? close() : setExpanded(true)}>
        {current && <current.icon aria-hidden />} {current?.label}
        <span className="ml-auto text-xs">All sections</span><ChevronDown aria-hidden />
      </button>
      <div id="profile-options" className={cn(!expanded && 'max-xl:hidden')}>
        <div className="profile-search">
          <Search aria-hidden />
          <input ref={input} type="text" placeholder="Find a section" aria-label="Find a profile section" value={search}
            onChange={event => setSearch(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && filtered.length === 1) select(filtered[0]!.value) }} />
          {search && <button type="button" aria-label="Clear search" onClick={() => { setSearch(''); input.current?.focus() }}><X aria-hidden /></button>}
        </div>
        {!filtered.length && <p role="status" className="p-3 text-sm text-muted-foreground">No matching section</p>}
        {filtered.map((t, index) => (
          <button key={t.value} type="button" className="profile-option" aria-current={active === t.value ? 'page' : undefined}
            data-divider={index > 0 && filtered[index - 1]?.group !== t.group} onClick={() => select(t.value)}>
            <t.icon aria-hidden />{t.value === 'job' ? 'Work overview' : t.label}
          </button>
        ))}
      </div>
    </nav>
  )
}

export function PrivateProfileSection({ self, label, children }: { self: boolean; label: string; children: React.ReactNode }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const hide = () => { if (document.hidden) setVisible(false) }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [])
  if (!self) return children
  return (
    <>
      <div className="profile-private">
        <div><h2>{label}</h2><p>{visible ? 'Visible until you leave this section or switch tabs.' : 'Hidden for privacy.'}</p></div>
        <button type="button" aria-expanded={visible} onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}{visible ? 'Hide' : 'Show'} details
        </button>
      </div>
      {visible && <div className="ess-reveal mt-4 space-y-4">{children}</div>}
    </>
  )
}
