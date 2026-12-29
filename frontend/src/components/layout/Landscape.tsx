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

const spikes = (inner: number, outer: number) => 'M' + Array.from({ length: 24 }, (_, i) => {
  const r = i % 2 ? inner : outer
  const a = i * Math.PI / 12
  return (Math.sin(a) * r).toFixed(1) + ' ' + (-Math.cos(a) * r).toFixed(1)
}).join('L') + 'Z'

// The Rashmi Group logo as a place: its spiked sun over the steelworks, its black stripes as the railway bank.
function Steelworks() {
  const id = useId()
  return <>
    <defs><radialGradient id={id}><stop stopColor="#ffc24a" stopOpacity=".85"/><stop offset=".45" stopColor="#ff7a2e" stopOpacity=".34"/><stop offset="1" stopColor="#ff5a2e" stopOpacity="0"/></radialGradient></defs>
    <g transform="translate(532 88)">
      <circle r="84" fill="#fff" opacity=".16"/><circle r="66" fill="#fff" opacity=".16"/>
      <g className="steel-rays"><path fill="#f6a461" opacity=".4" transform="rotate(15)" d={spikes(38, 78)}/><path fill="#f6a461" d={spikes(33, 59)}/></g>
      <circle r="31" fill="#fffae9"/><circle r="26" fill="#eb242a"/>
    </g>
    <path fill="#ee8d67" d="M0 158Q160 128 330 158T720 142V300H0ZM60 160 64 78h9l4 82ZM96 160l4-58h8l4 58ZM180 160q22-34 12-62h34q-10 28 12 62ZM372 164l3-46h7l3 46ZM394 164l3-60h7l3 60ZM336 164v-14l16 9v-9l16 9v-9l16 9v5ZM672 160l4-82h10l4 82ZM700 160l3-60h9l3 60Z"/>
    {[[446,102,11],[640,58,14],[668,80,12],[140,74,14]].map(([x,y,w]) => <g key={x}>
      <path fill="#7a1518" d={`M${x-w/2} 186 ${x-w*.32} ${y}h${w*.64}L${x+w/2} 186Z`}/>
      {[5,19,33].map(d => <path key={d} fill="#fffae9" d={`M${x-w*.34} ${y+d}h${w*.68}v7h${-w*.68}Z`}/>)}
      <path fill="#090f10" d={`M${x-w*.46} ${y-2}h${w*.92}v4h${-w*.92}Z`}/>
    </g>)}
    <g className="steel-smoke" fill="#fffae9">
      {[[640,50,1],[668,73,.8],[140,66,1],[446,96,.7]].map(([x,y,s]) => <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
        <circle r="6" opacity=".8"/><circle cx="9" cy="-10" r="9" opacity=".62"/><circle cx="24" cy="-19" r="12" opacity=".42"/>
      </g>)}
    </g>
    <path fill="#a81d22" stroke="#f6a461" strokeWidth="1" d="M344 186V166l19 10v-10l19 10v-10l19 10v-10l19 10v10ZM682 186v-24l20 12v-12l20 12v12ZM20 186v-24l24 13v-13l24 13v-13l24 13v11Z"/>
    <path fill="#ffd98a" d="M350 179h5v6h-5zm11 0h5v6h-5zm11 0h5v6h-5zm11 0h5v6h-5zm11 0h5v6h-5zm11 0h5v6h-5zM30 178h5v7h-5zm12 0h5v7h-5zm12 0h5v7h-5zm12 0h5v7h-5z"/>
    {[474,491,508].map(x => <g key={x}><path fill="#a81d22" d={`M${x-7} 186v-46a7 8 0 0 1 14 0v46Z`}/><path stroke="#f6a461" opacity=".7" d={`M${x+4} 142v43`}/></g>)}
    <g fill="none" stroke="#090f10">
      <path strokeWidth="2" d="M466 134h72M474 130v-6h50v6M536 186l42-94m-34 94 40-90"/>
      <path strokeWidth="1.2" d="M540 178h7m-3-9h7m-2-9h6m-2-9h6m-2-9h6m-2-9h6m-2-9h6m-2-9h6m-2-9h6"/>
    </g>
    <path fill="#7a1518" d="M564 186l-3-36 7-34 9-19h18l9 19 7 34-3 36Z"/>
    <path fill="#eb242a" d="M564 186l-3-36 7-34 9-19h6l-8 21-6 32 2 36Z"/>
    <g fill="none" stroke="#090f10" strokeWidth="2">
      <path d="M558 151h56m-51-17h46m-40-18h34m-45 35v-5m56 5v-5m-51-12v-5m46 5v-5"/>
      <path strokeWidth="5" strokeLinejoin="round" d="M586 98V73h14q9 0 12 12l9 52"/>
    </g>
    <path fill="#a81d22" d="M613 136h16v26l-5 9v15h-6v-15l-5-9Z"/>
    <circle className="steel-heat" cx="586" cy="178" r="42" fill={`url(#${id})`}/>
    <path fill="#090f10" d="M574 187v-12q12-12 24 0v12Z"/><path fill="#ffb52e" d="M578 187v-9q8-9 16 0v9Z"/><path fill="#fff3b8" d="M582 187v-6q4-4 8 0v6Z"/>
    <path fill="#4a1012" d="M0 184H720v7H0Z"/>
    <path fill="#fbc79b" d="M0 190H720V300H0Z"/>
    <path className="ripples" stroke="#fffae9" strokeWidth="2" d="M494 195h70m-52 5h62m-92 5h78M354 197h48m-20 6h52M90 198h70m30 6h50"/>
    <path className="ripples" stroke="#ff8a2e" strokeWidth="2" d="M574 194h27m-20 5h24m-29 5h20"/>
    <g className="steel-train">
      {[402,522].map(x => <g key={x} transform={`translate(${x} 193)`}>
        {[[8,12],[19,12],[30,12],[41,12],[13.5,3],[24.5,3],[35.5,3]].map(([cx,cy]) => <g key={cx}><circle cx={cx} cy={cy} r="5.2" fill="#eb242a"/><circle cx={cx} cy={cy} r="2.8" fill="#090f10"/></g>)}
        <path fill="#090f10" d="M0 17h49v4H0ZM0-2h1.6v20H0ZM47.4-2H49v20h-1.6Z"/><circle cx="9" cy="23" r="3.4" fill="#090f10"/><circle cx="40" cy="23" r="3.4" fill="#090f10"/>
      </g>)}
      <g transform="translate(456 193)"><path fill="#7a1518" d="M4 2h46l-7 16H11Z"/><ellipse cx="27" cy="2" rx="22" ry="3.4" fill="#ffb52e"/><ellipse cx="27" cy="1.5" rx="13" ry="1.6" fill="#fff3b8"/><path fill="#090f10" d="M0 17h56v4H0Z"/><circle cx="11" cy="23" r="3.4" fill="#090f10"/><circle cx="43" cy="23" r="3.4" fill="#090f10"/></g>
      <g transform="translate(577 193)"><path fill="#eb242a" d="M0 21V5h19v-9h22v9h11q6 2 7 16Z"/><path fill="#090f10" d="M17-6h26v3H17ZM0 14h58v3H0Z"/><path fill="#ffd98a" d="M22-1h6v7h-6zm10 0h6v7h-6z"/><circle cx="10" cy="23" r="3.4" fill="#090f10"/><circle cx="29" cy="23" r="3.4" fill="#090f10"/><circle cx="48" cy="23" r="3.4" fill="#090f10"/></g>
    </g>
    <path fill="#ffe3cf" d="M0 219H720V300H0Z"/>
    <path stroke="#090f10" strokeWidth="4.4" d="M0 221H720M0 230H720M0 239H720M0 248H720M0 257H720"/>
    <path fill="#090f10" d="M0 226Q190 238 380 260T720 236V300H0Z"/>
    {[[646,240],[666,238],[686,236],[706,234],[656,223],[676,221],[696,219],[666,206],[686,204]].map(([x,y]) => <g key={x+'-'+y}><circle cx={x} cy={y} r="9.6" fill="#eb242a"/><path d={`M${x-8} ${y-3}a8.6 8.6 0 0 1 12-5`} fill="none" stroke="#f6a461" strokeWidth="1.5"/><circle cx={x} cy={y} r="5.6" fill="#090f10"/></g>)}
  </>
}

const scenes = { Apricot: Desert, Rose: Blossom, Iris: Moon, Sky: Clouds, Lagoon: Islands, Jade: Pines, Lime: Gardens, Rashmi: Steelworks }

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
