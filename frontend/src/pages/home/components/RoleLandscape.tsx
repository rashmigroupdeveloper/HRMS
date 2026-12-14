import { useContext, useId } from 'react'
import { TintContext } from '@/components/layout/tints'
import { Distance, Foreground } from './TintScenery'
import './role-landscape.css'

type Scene = 'river' | 'coast' | 'hills' | 'wind' | 'city'

function Bridge() {
  return <g fill="none" stroke="var(--ridge)">
    <path d="M45 98H503M151 111V35H155V111M337 111V35H341V111" strokeWidth="3"/>
    {[153,339].map(x=><g key={x}>
      {Array.from({length:9},(_,i)=><path key={i} d={'M'+(x-9*i-10)+' 97L'+x+' 39L'+(x+9*i+10)+' 97'} strokeWidth=".85"/>)}
    </g>)}
    <path d="M80 102h410" strokeWidth="1.5"/>
    <path className="rl-car" d="M96 95h10m3 0h5" strokeWidth="3"/>
  </g>
}

export function RoleLandscape({ scene }: { scene: Scene }) {
  const id=useId()
  const tint=useContext(TintContext)
  const water=scene==='coast'||scene==='river'
  return <svg viewBox="0 0 480 144" className="rl-scene" data-scenery={tint.name} preserveAspectRatio="xMidYMax slice" aria-hidden>
    <defs>
      <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="var(--sky)"/><stop offset=".75" stopColor="var(--light)"/>
      </linearGradient>
    </defs>
    <rect width="480" height="144" fill={'url(#'+id+')'}/>
    <Distance name={tint.name}/>
    {(scene==='city'||scene==='river') && <g fill="var(--far)">
      {Array.from({length:31},(_,i)=>{
        const h=12+(i*37)% (scene==='city'?64:28)
        return <g key={i} transform={'translate('+i*16+' '+(112-h)+')'}>
          <rect width="14" height={h}/><rect x="3" y="-3" width="7" height="4"/>
          <path d={'M4 4v'+(h-6)+' M9 4v'+(h-6)} stroke="var(--light)" opacity=".55" strokeWidth="2" strokeDasharray="2 4"/>
        </g>
      })}
    </g>}
    {scene==='river' && <Bridge/>}
    {scene==='wind' && [[114,96,.7],[206,107,1],[352,107,.8]].map(([x,y,s])=><g key={x} transform={'translate('+x+' '+y+') scale('+s+')'} fill="var(--ridge)">
      <path d="M-3 20L-1 -58H1L3 20Z"/>
      <g transform="translate(0 -57)"><g className="rl-rotor">
        {[0,120,240].map(angle=><path key={angle} transform={'rotate('+angle+')'} d="M0 0Q-6 -15 0 -36L2 -5Z"/>)}
        <circle r="3"/>
      </g></g>
    </g>)}
    {scene==='hills' && [[169,40,1],[363,60,.63]].map(([x,y,s])=><g key={x} transform={'translate('+x+' '+y+') scale('+s+')'}>
      <g className="rl-balloon"><path fill="var(--ridge)" d="M-5 21C-44 -27 44 -27 5 21Z"/><path fill="var(--light)" d="M-2 21C-18 -27 18 -27 2 21Z"/><path fill="var(--ridge)" d="M-4 24h8l-1 6h-6Z"/></g>
    </g>)}
    {water && <><rect y="111" width="480" height="33" fill="var(--water,var(--sky))"/>
      <path stroke="white" strokeWidth="2" opacity=".74" d="M232 114h114m-86 5h56m-75 6h89m-51 7h32m-69 5h41"/>
      <g className="rl-boat" fill="var(--ridge)"><path d="M186 126h37l-6 5h-26ZM201 123V103L188 123Z"/><path fill="white" d="M203 123V99L218 123Z"/></g></>}
    {scene==='coast' && <g fill="var(--ridge)"><path d="M336 107L342 43H357L364 107ZM338 42V30L350 21L361 30V42Z"/><path stroke="var(--light)" strokeWidth="7" d="M343 35h13m-15 27h18m-20 20h21"/></g>}
    <path d={water?'M0 91Q94 102 151 144H0ZM480 86Q393 78 307 144H480Z':'M0 97Q119 78 241 110T480 81V144H0Z'} fill="var(--far)"/>
    <path d={water?'M0 110Q89 116 109 144H0ZM480 117L365 144H480Z':'M0 110Q72 88 184 127T480 95V144H0Z'} fill="var(--ridge)"/>
    <Foreground name={tint.name}/>
    {!['Iris','Sky','Apricot'].includes(tint.name) && <g className="rl-birds"  stroke="var(--ridge)" fill="none" strokeWidth="1.6" strokeLinecap="round">
      <path d="M215 29q6-2 9 4q2-7 9-8m-36 14q4-1 7 3q2-5 7-6m30 7q4-1 6 3q2-4 6-5"/>
    </g>}
  </svg>
}
