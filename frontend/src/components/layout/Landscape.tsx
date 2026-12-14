import { useContext, useId } from 'react'
import { Sunrise } from '@/pages/home/components/Sunrise'
import { Riverfront } from '@/pages/employees/components/Riverfront'
import { TintContext, type Tint } from './tints'

function Balloon({ x, y, scale }: { x: number; y: number; scale: number }) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <g className="balloon-rise">
    <path fill="#ab4029" d="M-6 28C-13 18-30 7-30-11a30 30 0 0 1 60 0Q30 6 6 28Z"/>
    <path fill="#ffdf9d" d="M-4 28C-24-8-22-41 0-41S24-8 4 28Z"/>
    <path fill="#e86236" d="M-2 28Q-10-41 0-41T2 28Z"/>
    <path stroke="#622c25" fill="#622c25" d="M-6 28l2 8h8l2-8M-4 36h8v6h-8z"/>
    </g>
  </g>
}

function Desert() {
  return <>
    <circle className="landscape-sun" cx="438" cy="128" r="50" fill="#fff5ca"/>
    <g className="balloons"><Balloon x={535} y={99} scale={1}/><Balloon x={610} y={116} scale={.48}/><Balloon x={355} y={81} scale={.6}/></g>
    <path fill="#efa365" d="M0 110Q214 195 371 148T578 158Q645 124 720 145V300H0Z"/>
    <path fill="#d3673e" d="M0 166Q180 103 399 169T720 125V300H0Z"/>
    <path fill="#ffbc76" d="M720 125Q550 149 509 195L720 226Z"/>
    <path fill="#9a4133" d="M0 154Q120 240 293 178T720 228V300H0Z"/>
    <path fill="#632a29" d="M0 226Q206 161 407 218Q541 250 720 170V300H0Z"/>
  </>
}

function Blossom() {
  return <>
    <circle className="landscape-sun" cx="521" cy="115" r="57" fill="#fff7da"/>
    <path fill="#df8298" d="M0 120Q235 175 307 124T502 160Q631 117 720 140V300H0Z"/>
    <path fill="#954566" d="M0 148Q317 98 480 177L720 143V300H0Z"/>
    <path fill="#ffc1be" d="M0 168H720V300H0Z"/>
    <path className="ripples" stroke="#fff7dc" strokeWidth="3" d="M469 174h100m-72 7h49m-78 7h108m-80 9h56"/>
    <path fill="#592740" d="M0 192Q335 158 487 228L720 185V300H0ZM720 20Q650 105 543 81Q602 101 640 84L591 132Q658 97 720 61Z"/>
    {Array.from({ length: 52 }, (_,i) => {
      const x = 546 + i * 37 % 179
      const y = 84 - (x-546)*.32 + (i*23%55) - 27
      return <g key={i} transform={`translate(${x} ${y}) scale(${.5+i%5*.2})`} fill={['#ffe6e1','#f67295','#ffb4c0'][i%3]}>
        {[0,72,144,216,288].map(a => <ellipse key={a} cy="-6" rx="5" ry="7" transform={`rotate(${a})`}/>)}
        <circle r="2.8" fill="#c54166"/>
      </g>
    })}
    <g className="petals" fill="#eb6484">{[406,445,492,544,570,620].map((x,i) => <ellipse key={x} cx={x} cy={75+i*41%86} rx="5" ry="2.4" transform={`rotate(-30 ${x} ${75+i*41%86})`}/>)}</g>
  </>
}

function Moon() {
  return <>
    <g fill="#fff4ff">
      {Array.from({ length: 74 }, (_,i) => <circle key={i} cx={i*197%720} cy={i*i*37%146} r={i%4===0 ? 1.45 : .7}/>)}
      <circle className="moon-halo" cx="501" cy="92" r="65" opacity=".07"/><circle className="moon-halo" cx="501" cy="92" r="50" opacity=".1"/>
      <path d="M518 58A38 38 0 1 0 539 111A39 39 0 0 1 518 58Z"/>
      <path className="starlight" d="M587 38l2 10 9 2-9 2-2 10-2-10-9-2 9-2ZM422 102l1 6 6 1-6 1-1 6-1-6-6-1 6-1Z"/>
    </g>
    <path className="meteor" opacity="0" stroke="white" strokeLinecap="round" strokeWidth="1.6" d="M568 29 495 64"/>
    <path fill="#926bc1" d="M0 145 260 81 382 165 432 124 489 166 589 96 720 160V300H0Z"/>
    <path fill="#efd6ff" d="M541 130 589 96 645 123 606 114 598 122 578 116Z"/>
    <path fill="#543887" d="M0 153 257 191 388 102 536 197 666 118 720 148V300H0Z"/>
    <path fill="#bca1ed" d="M388 102 448 141 399 125 390 135 364 119Z"/>
    <path fill="#291e52" d="M0 200 340 154 476 211 600 163 720 188V300H0Z"/>
  </>
}

function Clouds() {
  return <>
    {[0,1,2].map(i => <g key={i} className="cloud-bank" fill={['#ffffffaa','#fff','#95c6f2'][i]} transform={`translate(${-i*45} ${i*35})`}>
      {Array.from({ length: 22 }, (_,j) => <circle key={j} cx={j*41} cy={172+j*17%51} r={34+j*27%41}/>)}
      <path d="M0 206H820V310H0Z"/>
    </g>)}
    <g className="glider">
      <path d="M273 112Q424 210 509 104" fill="none" stroke="#4985bb" strokeDasharray="5 6" strokeWidth="2"/>
      <path fill="#f7fcff" d="M469 89 591 54 540 131 523 103Z"/>
      <path fill="#2b66a1" d="M523 103 591 54 508 99 506 126Z"/>
      <path fill="#88b7e4" d="M506 126 523 103 529 113Z"/>
    </g>
    <path fill="#528cc9" d="M0 197Q316 155 474 236T720 185V300H0Z"/>
  </>
}

function Islands() {
  return <>
    <circle className="landscape-sun" cx="492" cy="119" r="47" fill="#fff8cf"/>
    <path fill="#33878a" d="M0 158Q240 88 378 132T490 158Q580 136 621 110T720 99V300H0Z"/>
    <path fill="#43cabb" d="M0 153H720V300H0Z"/>
    <path fill="#0c888c" d="M0 174Q254 152 482 183T720 159V300H0Z"/>
    <g className="sailboat">
      <path fill="#fff9df" d="M536 91V161H494ZM540 106 565 161H540Z"/>
      <path fill="#15404b" d="M492 165H570L559 173H502Z"/>
    </g>
    <path className="ripples" stroke="#b1f9e5" strokeWidth="2" d="M435 160h48m-86 12h51m36 9h92m-58 7h33m-117 8h76"/>
    <path fill="#16464b" d="M0 174Q367 149 458 234T720 179V300H0Z"/>
    <g fill="#125358" transform="translate(619 82)">
      <path d="M-4 0Q35 49 27 146H42Q42 45 0 0Z"/>
      {[0,35,76,143,171,215].map(a => <path key={a} transform={`rotate(${a})`} d="M0 0Q32-41 92-7Q50-15 42-5L47-16 34-6 34-13Z"/>)}
    </g>
  </>
}

function Pines() {
  return <>
    <circle className="landscape-sun" cx="546" cy="107" r="43" fill="#faffdc"/>
    {['#79af97','#478577','#245c53','#103a39'].map((fill,i) => <g key={fill} fill={fill}>
      {Array.from({ length: 52 }, (_,j) => {
        const x = j*15
        const y = 138+i*34+Math.sin(x/57+i)*23
        const h = (18+j*19%34)*(1+i*.28)
        return <path key={j} transform={`translate(${x} ${y}) scale(${h/80})`} d="M0-82 -12-43 -7-46 -18-22 -11-26 -24 4H24L11-26 18-22 7-46 12-43Z"/>
      })}
      <path d={`M${Array.from({length:52},(_,j)=>[j*15,136+i*34+Math.sin(j*15/57+i)*23].join(' ')).join(' L')}V300H0Z`}/>
    </g>)}
    <path className="pine-mist" fill="#e7ffec" opacity=".16" d="M0 140Q220 168 450 138T780 131Q601 128 433 151T0 140Z"/>
    <g className="forest-birds" fill="none" stroke="#284e46" strokeWidth="2"><path d="M457 69q8-2 13 5 4-10 14-11m-4 22q5 0 8 4 3-6 9-8"/></g>
  </>
}

function Gardens() {
  return <>
    <circle className="landscape-sun" cx="455" cy="109" r="51" fill="#fffad7"/>
    <g className="meadow-seeds" fill="white">
      {[0,1,2,3,4,5,6].map(i => <ellipse key={i} cx={402+i*32} cy={151-i*31%54} rx="3.1" ry="1.6"/>)}
    </g>
    <path fill="#adca5e" d="M0 126Q132 82 318 145T540 127Q659 86 720 146V300H0Z"/>
    {[0,1,2,3,4].map(i => <g key={i} transform={`translate(0 ${i*22})`}>
      <path fill={['#94b844','#729933','#527b35','#3c612f','#233e27'][i]} stroke="#d6ec77" strokeWidth="4" d={i%2 ? 'M0 130Q281 68 471 155T720 139V300H0Z' : 'M0 149Q355 229 544 144T720 142V300H0Z'}/>
    </g>)}
    <g fill="#345226"><path d="M570 136 574 70 579 132Z"/><ellipse cx="574" cy="76" rx="16" ry="40"/><ellipse cx="596" cy="92" rx="10" ry="28"/><path d="M594 126V95H598V126Z"/></g>
    <g className="meadow-cloud" stroke="#fff" strokeWidth="5" strokeLinecap="round"><path d="M378 87h70m-28-10h43m-6 17h26"/></g>
  </>
}

const scenes = { Apricot: Desert, Rose: Blossom, Iris: Moon, Sky: Clouds, Lagoon: Islands, Jade: Pines, Lime: Gardens }

export function Landscape({ tint, profile = false }: { tint?: Tint; profile?: boolean }) {
  const active = useContext(TintContext)
  const theme = tint ?? active
  const id = useId()
  if (theme.name === 'Marigold') return profile ? <Riverfront /> : <Sunrise />
  const Scene = scenes[theme.name]
  return (
    <svg key={theme.name} data-landscape={theme.name} aria-hidden className={profile ? 'profile-river' : 'absolute inset-0 -z-10 size-full'}
      viewBox={profile ? '0 0 720 260' : tint ? '320 18 400 200' : '360 0 320 300'}
      preserveAspectRatio={profile ? 'xMaxYMid slice' : 'xMidYMid slice'}>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={theme.sky}/><stop offset=".54" stopColor={theme.haze}/><stop offset="1" stopColor={theme.ink}/>
        </linearGradient>
        <pattern id={id+'-grain'} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".6" fill="white"/></pattern>
      </defs>
      <path fill={`url(#${id})`} d="M0 0H720V300H0Z"/>
      <Scene />
      <path fill={`url(#${id}-grain)`} opacity=".15" d="M0 0H720V300H0Z"/>
    </svg>
  )
}
