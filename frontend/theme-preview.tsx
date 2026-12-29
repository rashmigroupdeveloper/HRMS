import { createRoot } from 'react-dom/client'
import '@/index.css'
import '@/components/layout/appearance.css'
import '@/pages/employees/components/profile.css'
import { Landscape } from '@/components/layout/Landscape'
import { TintContext, tints } from '@/components/layout/tints'
import { RoleLandscape } from '@/pages/home/components/RoleLandscape'
import { Button } from '@/components/ui/button'
const t = tints.find(v => v.name === 'Rashmi')!
const s = document.documentElement
s.dataset.tint = t.name
for (const [k, v] of [['accent', t.color], ['ink', t.ink], ['sky', t.sky], ['haze', t.haze]]) s.style.setProperty('--personal-' + k, v)
createRoot(document.getElementById('root')!).render(<TintContext.Provider value={t}><div className="grid gap-4 p-5" style={{ width: 1200, zoom: Number(new URLSearchParams(location.search).get('z') ?? 1) }}>
  <div className="profile-cover relative isolate h-56 overflow-hidden rounded-3xl"><Landscape profile /><div className="profile-who"><h1 className="text-3xl">Anoop Singh</h1><p>Software developer</p></div></div>
  <div className="grid grid-cols-[300px_1fr_260px] gap-4">
    <div className="ess-grid"><div className="home-me relative isolate h-80 overflow-hidden rounded-3xl"><Landscape /></div></div>
    <div className="grid gap-4">
      <div className="h-40 overflow-hidden rounded-3xl"><RoleLandscape scene="river" /></div>
      <div className="surface-card grid gap-3 p-5"><h1 className="page-title">Good morning, Anoop</h1>
        <div className="flex flex-wrap gap-2"><Button className="bg-gold text-gold-foreground">Approve</Button><Button>Open</Button><Button variant="outline">Cancel</Button><Button variant="destructive">Delete</Button><span className="text-destructive">Error: date is required</span></div>
        <div className="flex gap-2"><span className="rounded-full bg-gold-soft px-3 py-1 text-sm">Pending 3</span><span className="rounded-full bg-hero px-3 py-1 text-sm text-gold">Selected</span><span className="text-sm text-muted-foreground">Metadata text</span></div></div>
    </div>
    <div className="grid content-start gap-3">{[t, tints[1], tints[6]].map(v => <span key={v.name} className="tint-print relative isolate block aspect-[2/1] overflow-hidden"><Landscape tint={v} /></span>)}</div>
  </div>
  <div className="grid grid-cols-2 gap-4">{(['city', 'coast', 'hills', 'wind'] as const).map(v => <div key={v} className="h-36 overflow-hidden rounded-3xl"><RoleLandscape scene={v} /></div>)}</div>
</div></TintContext.Provider>)
