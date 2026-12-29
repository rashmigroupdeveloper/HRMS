import type { Tint } from '@/components/layout/tints'

type Name = Tint['name']

function Pines({ x, y, size }: { x:number; y:number; size:number }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}>
    <path d="M-1 0v-8h-10l7-12h-4l6-11h-3l5-13 5 13H2l6 11H4l7 12H1v8Z"/>
  </g>
}

// The distant scenery sits behind each role's landmark.
export function Distance({ name }: { name:Name }) {
  if (name==='Iris') return <>
    <g fill="#fffbef">
      {Array.from({length:64},(_,i)=><circle key={i} cx={(i*113)%480} cy={(i*37)%76} r={i%5===0?1.1:.55}/>)}
      <circle cx="281" cy="45" r="42" opacity=".09"/><circle cx="281" cy="45" r="33" opacity=".12"/>
      <path d="M287 21a25 25 0 1 0 17 39a28 28 0 0 1-17-39"/>
      <path className="rl-glint" d="M246 26l1.5 6 6 1-6 1.5-1.5 6-1-6-6-1.5 6-1Z"/>
      <path className="rl-star" stroke="white" d="M408 8L354 37"/>
    </g>
    <path fill="#916cb6" d="M0 109L78 39 124 68 179 49 248 97 300 72 338 88 402 42 480 94V144H0Z"/>
    <path fill="#eedbff" d="M55 60L78 39 109 59 84 52 79 58 73 53ZM378 59L402 42 430 61 404 53 395 56 393 52Z"/>
    <path fill="#57478f" d="M0 102L108 70 182 94 224 69 281 103 366 74 422 92 480 68V144H0Z"/>
  </>
  if (name==='Rashmi') return <>
    <g transform="translate(287 60)">
      <circle r="58" fill="#fff" opacity=".18"/><circle r="46" fill="#fff" opacity=".18"/>
      <g className="rl-sunburst" fill="#f08a4b">{Array.from({length:12},(_,i)=><path key={i} transform={'rotate('+i*30+')'} d="M-7-22L0-43L7-22Z"/>)}</g>
      <circle r="25" fill="#fffae9"/><circle r="21" fill="#eb242a"/>
    </g>
    <path fill="#e9835f" d="M0 101Q120 78 240 99T480 86V144H0ZM52 100l3-54h6l3 54ZM78 100l3-38h6l3 38ZM112 100q16-24 9-46h26q-7 22 9 46ZM402 96l3-62h7l3 62ZM426 96l3-42h6l3 42Z"/>
    <path fill="#8d191d" d="M0 112V96l17 9v-9l17 9v-9l17 9v7ZM166 112V92l18 10V92l18 10V92l18 10v10ZM334 112V92l18 10V92l18 10V92l18 10v10ZM226 112l3-52h7l3 52ZM318 112l3-66h8l3 66Z"/>
    <path fill="#fffae9" d="M229 64h7v5h-7zm0 10h7v5h-7zM321 50h8v6h-8zm0 11h8v6h-8z"/>
    <path fill="#ffd98a" d="M172 105h5v5h-5zm11 0h5v5h-5zm11 0h5v5h-5zm11 0h5v5h-5zM340 105h5v5h-5zm11 0h5v5h-5zm11 0h5v5h-5zm11 0h5v5h-5z"/>
    <g className="rl-cloud" fill="#fffae9"><circle cx="236" cy="53" r="5" opacity=".7"/><circle cx="244" cy="45" r="7" opacity=".5"/><circle cx="328" cy="38" r="6" opacity=".7"/><circle cx="338" cy="28" r="9" opacity=".5"/><circle cx="352" cy="20" r="11" opacity=".32"/></g>
  </>
  return <>
    <g fill="#fffcef"><circle cx="287" cy="74" r="68" opacity=".13"/><circle cx="287" cy="74" r="53" opacity=".22"/><circle cx="287" cy="74" r="39" opacity=".94"/></g>
    {name==='Sky' ? <>
      <g className="rl-cloud" fill="white">
        {Array.from({length:33},(_,i)=><circle key={i} cx={i*17-32} cy={92-i*7%21} r={14+i*19%22} opacity=".8"/>)}
      </g>
      <g className="rl-plane"><path fill="none" stroke="white" strokeDasharray="4 4" d="M146 33Q222 66 263 35"/>
        <path fill="white" d="M234 25L306 12 274 46 264 31Z"/><path fill="#226294" d="M264 31L306 12 254 30 256 42Z"/></g>
    </> : <g className="rl-cloud" stroke="white" strokeLinecap="round" opacity=".62">
      <path d="M68 46h90m-20-6h32m157 23h86m-65-7h36" strokeWidth="3"/>
      <path d="M99 52h26m117-20h43m48 39h41" />
    </g>}
    {name==='Apricot' ? <>
      <path fill="#ed9961" d="M0 72Q70 42 158 81T331 74T480 53V144H0Z"/>
      <path fill="#c85e40" d="M0 88Q74 122 194 73Q234 56 334 96L480 63V144H0Z"/>
      <path fill="#ffbc73" d="M206 69Q161 86 95 109H244Q185 86 206 69M480 63Q380 87 359 106H480Z"/>
      <g className="rl-lift" fill="#bd4832"><path d="M244 53C206 9 283 9 250 53Z"/><path fill="#ffe4a5" d="M246 53C229 9 263 9 248 53Z"/><path d="M244 55h6v4h-6Z"/></g>
    </> : name==='Lagoon' ? <>
      <path fill="#479996" d="M0 79Q59 86 93 57T169 81Q216 90 253 106Q302 78 356 76T480 46V144H0Z"/>
      <path fill="#21b9b4" d="M0 86H480V144H0Z"/>
      <path className="rl-glint" stroke="white" strokeWidth="2" d="M211 89h108m-79 5h58m-82 6h97"/>
    </> : <>
      <path fill="var(--mid)" opacity=".65" d="M0 95L70 70L111 84L192 60L258 89L311 81L360 93L460 56L480 59V144H0Z"/>
      <path fill="var(--mid)" d="M0 81Q65 91 112 103T238 96T368 94T480 75V144H0Z"/>
    </>}
    {name==='Jade' && <g fill="#467262">
      {Array.from({length:43},(_,i)=><Pines key={i} x={i*12} y={107-i%5} size={.46+(i*17%30)/45}/>)}
      <path className="rl-cloud" stroke="#f5ffef" opacity=".38" strokeWidth="8" strokeLinecap="round" d="M42 80h127m45 10h174"/>
    </g>}
    {name==='Lime' && <g fill="none" stroke="#67883c" strokeWidth="4">
      {Array.from({length:5},(_,i)=><path key={i} transform={'translate(0 '+i*6+')'} d="M0 84Q95 57 192 86T347 84T480 77"/>)}
    </g>}
  </>
}

export function Foreground({name}:{name:Name}) {
  switch(name) {
    case 'Rose': return <>
      <path fill="#60263d" d="M480 0Q424 26 357 34Q390 36 409 30L383 53Q418 33 435 25L480 16Z"/>
      {Array.from({length:34},(_,i)=>{
        const x=362+i*29%122
        return <g key={i} transform={`translate(${x} ${36-(x-362)*.24+i*17%26-12}) scale(${.44+i%4*.13})`} fill={['#ffe8e7','#f96790','#ffb6bd'][i%3]}>
          {[0,72,144,216,288].map(a=><ellipse key={a} cy="-5" rx="4" ry="6" transform={'rotate('+a+')'}/>)}
          <circle r="2" fill="#ab305b"/>
        </g>
      })}
      <g fill="#f06990">{[327,354,368,391,421,446].map((x,i)=><ellipse className="rl-petal" key={x} cx={x} cy={26+i*6} rx="3.5" ry="1.7" style={{animationDelay:-i*1.25+'s'}}/>)}</g>
    </>
    case 'Jade': return <g fill="var(--ridge)">{[32,64,88,408,426,445,466].map((x,i)=><Pines key={x} x={x} y={133} size={.8+i%3*.46}/>)}</g>
    case 'Lagoon': return <g fill="#113f43">
      {[40,422].map((x,i)=><g key={x} transform={`translate(${x} 126) scale(${i?1:-.8} 1)`}>
        <path d="M-3 0Q-3-23-17-49Q1-33 3 0Z"/>
        <path className="rl-frond" d="M-16-48Q-40-66-52-38Q-35-49-16-48Q-40-45-36-24Q-25-41-16-48Q-4-30-4-22Q3-41-16-48Q8-54 15-44Q3-67-16-48Q-14-72-33-69Z"/>
      </g>)}
    </g>
    case 'Lime': return <g fill="#fffac9">{[110,155,202,241,308,366].map((x,i)=><ellipse key={x} className="rl-seed" style={{animationDelay:-i+'s'}} cx={x} cy={110-i%3*8} rx="3" ry="1.3"/>)}</g>
    case 'Rashmi': return <g>{[[22,132],[40,132],[58,132],[31,117],[49,117],[40,102],[436,132],[454,132],[472,132],[445,117],[463,117]].map(([x,y])=><g key={x+'-'+y}><circle cx={x} cy={y} r="8.6" fill="#eb242a"/><circle cx={x} cy={y} r="5" fill="var(--ridge)"/></g>)}</g>
    default:return null
  }
}
