import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import { Landscape } from '@/components/layout/Landscape'
import { TintContext } from '@/components/layout/tints'
import { type ReactNode, useContext, useState } from 'react'
import type { Shortcut } from './QuickLink'
import './role-brief.css'

export type Focus = {
  title: string
  label: string
  value: number | string | undefined
  action: string
  to: string
  note?: string
  message?: string
  panel?: ReactNode
  content?: ReactNode
  insight?: ReactNode
  rows: [string, number | string | undefined, string][]
}

const display = (n: Focus['value']) => n?.toLocaleString('en-IN') ?? '—'

// Layered contour lines stay sharp at any density and inherit the employee's tint.
export function Horizon({ variant = 0 }: {variant?: number}) {
  const tint = useContext(TintContext)
  if (tint.name !== 'Marigold') return <span className="rb-landscape" aria-hidden><Landscape /></span>
  return <svg className="rb-art"  viewBox="0 0 380 240" fill="none" aria-hidden>
    <circle cx="262" cy="95" r="53" fill="currentColor"/>
    {[66,80,94].map(r=><circle key={r} cx="262" cy="95" r={r} stroke="currentColor" opacity=".18" strokeDasharray="1 4"/>)}
    {Array.from({length:34},(_,i)=>{
      const y=3.6*i
      const curve=[
        'M0 235 Q95 '+(110+y)+' 152 '+(148+y)+' T290 '+(110+y)+' T420 '+(95+y),
        'M0 210 L115 '+(140+y)+' L180 '+(175+y)+' L312 '+(76+y)+' L420 '+(110+y),
        'M0 210 C140 '+(260-y)+' 195 '+(30+y)+' 288 '+(122+y)+' S380 '+(72+y)+' 420 '+(74+y),
      ][variant%3]
      return <path key={i} d={i===0 ? curve+' V320 H0 Z' : curve} stroke="currentColor" strokeWidth=".95" opacity={.82-i*.018} fill={i===0?'var(--hero)':'none'}/>
    })}
  </svg>
}

export function RoleBrief({ groups, tools = [], selection, onSelect }: { groups: Focus[], tools?: Shortcut[], selection?: string, onSelect?: (title:string)=>void }) {
  const [choice, choose] = useState('')
  const active = groups.find(g=>g.title===(selection ?? choice)) ?? groups[0]
  if (!active) return null
  const landscapes: Record<string,number> = { Payroll:1, Decisions:2, Hiring:0, Attendance:2, Administration:1, 'My department':0, Joining:1 }
  return <div className="rb">
    {groups.length>1 && <div className="rb-switch" role="group" aria-label="Work areas">
      {groups.map(g=><button key={g.title} aria-pressed={g===active} onClick={()=>(onSelect ?? choose)(g.title)}>{g.title}</button>)}
    </div>}
    {active.panel ?? <div className={active.insight ? "rb-grid ri-grid" : "rb-grid"} key={active.title}>
      {active.content ?? <>
      <section className="rb-feature">
        <Horizon variant={landscapes[active.title] ?? 2}/>
        <h2>{active.title}</h2>
        <div>{active.message ? <span className="text-2xl tracking-tight">{active.message}</span> : <><strong>{display(active.value)}</strong><p>{active.label}</p></>}</div>
        <Link to={active.to}>{active.action}<ArrowRight/></Link>
      </section>
      <section className="rb-list">
        <h2>{active.note ?? 'Today'}</h2>
        {active.rows.map(([label,n,to])=><Link key={label} to={to}><span>{label}</span><b>{display(n)}</b><ArrowUpRight/></Link>)}
      </section>
      </>}
      {active.insight}
      {!active.insight && !!tools.length && <nav className="rb-tools" aria-label="Quick access">
        <h2>Quick access</h2>
        {tools.map(({title,to,icon:Icon})=><Link key={to} to={to}><Icon/><span>{title}</span><ArrowUpRight/></Link>)}
      </nav>}
    </div>}
    {(active.panel || active.insight) && tools.length>0 && <nav className="ri-links" aria-label="Quick access">
      {tools.map(({title,to,icon:Icon})=><Link key={to} to={to}><Icon/>{title}<ArrowUpRight/></Link>)}
    </nav>}
  </div>
}
