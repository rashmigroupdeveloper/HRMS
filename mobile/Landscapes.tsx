import { memo,useEffect, useRef } from 'react'
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native'
import Svg, { Circle, Defs, Filter,FeGaussianBlur,G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { tints, type Tint } from './theme'
import { useFloat } from './Motion'

type Scene = Exclude<Tint,'Marigold'>
const cream='#FFFAE9'
const range=(n:number)=>Array.from({length:n},(_,i)=>i)

// Anchoring each plate to the bottom keeps the horizon clear of the name on notched phones.
const plate={width:'100%',height:296,viewBox:'0 0 400 296',preserveAspectRatio:'none'} as const
const anchored={position:'absolute',bottom:0,width:'100%',height:296} as const

function Horizon({tint}:{tint:Tint}) {
  const [,sky,light,mid,deep,ink]=tints[tint]
  switch(tint){
    case 'Marigold': return <>
      <Path d="M0 182L134 233L254 172L310 204L400 161V296H0Z" fill={mid}/>
      <Path d="M0 225L212 244L400 188V296H0Z" fill={ink}/>
      <Path d="M257 98Q257 49 305 49Q353 49 353 98Q353 116 315 158H295Q257 116 257 98" fill={deep}/>
      <Path d="M305 49Q266 82 302 158H308Q344 82 305 49" fill={sky}/>
      <Rect x={296} y={165} width={18} height={14} fill={ink}/>
    </>
    case 'Apricot': return <>
      <Path fill={light} d="M0 210L81 178H98L116 196L192 180L215 157L238 149L243 122H278L290 160L343 174L372 106H400V264H0Z"/>
      <Path fill={mid} d="M0 199L128 212L193 191L213 164L243 157L243 122L252 151L263 159L271 178L350 193L400 167V290H0Z"/>
      <Path fill={deep} d="M0 208L118 225L217 210L277 201L346 171L363 133H400V296H0Z"/>
      <G fill={ink} transform="translate(0 16)">
        <Rect x={0} y={180} width={400} height={6}/>
        {range(10).map(i=><Path key={i} d="M0 0H44V71H40V27C40 0 4 0 4 27V71H0Z" transform={`translate(${i*44-10} 184)`}/>)}
        <Path d="M0 196Q110 217 210 239L400 180V296H0Z"/>
      </G>
      {range(56).map(i=><Line key={i} x1={i*8} x2={i*8} y1={193} y2={198} stroke={ink}/>)}
      <Line x2={400} y1={193} y2={193} stroke={ink}/>
    </>
    case 'Rose':return <>
      <Path fill={light} d="M0 210L119 192Q211 186 249 124Q260 118 269 124Q307 185 400 180V296H0Z"/>
      <Path fill={cream} d="M218 158Q239 140 249 124Q259 118 269 124L292 154L266 141L262 149L250 137L241 146L240 141Z"/>
      <Path fill={mid} d="M0 205Q99 168 196 207Q240 190 304 171T420 180V296H0Z"/>
      <Path fill={deep} d="M0 211Q75 198 175 223L404 168V296H0Z"/>
      <G fill={ink} transform="translate(330 118)">
        <Path d="M0 -33L3 -6H-3ZM-11 0H11L20 93H-20Z"/>
        {[0,20,42,66].map((y,i)=><G key={i} transform={`translate(0 ${y}) scale(${1+i*.24} 1)`}>
          <Path d="M0 -11Q-11 4 -25 -1L-19 5H19L25 -1Q9 4 0 -11"/><Rect x={-11} y={6} width={22} height={12}/>
          {[-7,-2,3].map(x=><Rect key={x} x={x} y={8} width={3} height={6} fill={sky}/>)}
        </G>)}
      </G>
      <Path fill={ink} d="M0 197Q114 237 228 226L400 175V296H0Z"/>
      {[0,16,43,62,86,102,385,397,373,357].map((x,i)=><G key={x} transform={`translate(${x} ${x<200?189+x*.34:167+(400-x)*.7})`}>
        {range(10).map(j=><Circle key={j} cx={Math.sin(j*5)*14} cy={Math.cos(j*5)*9} r={8+(j%4)} fill={[deep,mid,light,sky][(j+i)%4]}/>)}
      </G>)}
    </>
    case 'Iris': return <>
      <Path fill={cream} d="M322 67A42 42 0 1 0 365 125A46 46 0 0 1 322 67"/>
      <Path fill={mid} d="M0 208L90 179L157 199L221 153L243 167L289 135L351 173L400 122V296H0Z"/>
      <Path fill={deep} d="M0 196L154 215L234 189L301 202L400 158V296H0Z"/>
      <G fill={ink}>
        <Path d="M0 219Q174 254 247 212T400 176V296H0Z"/>
        <Path d="M273 208V174H326V202ZM270 171A29 29 0 0 1 328 171Z"/>
        <Path d="M294 171Q291 145 308 143L314 146Q303 149 304 171" fill={mid}/>
        <Path d="M304 152L331 132L336 140L307 156Z"/>
        {[280,294,308].map(x=><Rect key={x} x={x} y={180} width={7} height={9} rx={2} fill={sky}/>)}
      </G>
    </>
    case 'Sky': return <>
      <Path fill={mid} d="M0 210L77 180L102 201L191 157L215 170L298 98L335 145L368 130L400 168V296H0Z"/>
      <Path fill="#FEFEFE" d="M225 161L298 98L335 145L368 130L400 168L373 150L358 159L335 153L305 128L313 148L291 133L271 162L272 141Z"/>
      <Path fill={deep} d="M298 98L339 151L315 143L328 165L304 154L298 123L287 145ZM0 218L90 191L131 207L190 177L241 211L365 163L400 174V296H0Z"/>
      <Path fill={sky} d="M0 235Q40 186 89 215Q111 184 148 212Q164 201 184 211Q222 178 249 205Q271 194 284 213Q350 170 400 199V296H0Z"/>
      <Path fill={ink} d="M0 189L67 209L222 243L348 203L400 172V296H0Z"/>
    </>
    case 'Lagoon':return <>
      <Path fill={mid} d="M0 197L94 180L156 197L183 185L270 193L400 137V296H0Z"/>
      <Rect y={190} width={400} height={106} fill={light}/>
      {range(28).map(i=><Rect key={i} x={(i*53)%400} y={190+(i*11)%47} width={10+i%7*4} height={1.2} fill={cream} opacity={.76}/>)}
      <G fill={ink}>
        <Path d="M275 193L324 174L365 172L400 147V195Z"/>
        <Path fill={cream} d="M332 176L340 110H354L363 176Z"/>
        <Path d="M340 110L335 113V106H359V113L354 110ZM339 105V91H355V105ZM333 91L347 79L361 91ZM338 122H355L357 136H336ZM334 150H359L361 164H333Z"/>
        <Rect x={342} y={94} width={10} height={9} fill="#FFDB62"/>
        <Path d="M0 206Q65 211 127 238L400 220V296H0Z"/>
      </G>
    </>
    case 'Jade':return <>
      <Path fill={mid} d="M0 225L135 203Q159 196 164 160Q175 133 188 163L206 182Q236 161 248 115Q266 64 282 134L304 171L342 122L400 97V296H0Z"/>
      <Path fill={deep} d="M0 222L187 215L211 181L229 172L241 130L258 108L256 164L290 193L300 120L350 122L400 83V296H0Z"/>
      <Path fill={sky} d="M313 121Q323 169 294 224H357Q331 188 345 121Z"/>
      <Path fill="#FFF" d="M320 121L325 121Q330 161 310 214Q322 157 320 121M340 121Q328 152 338 196Q323 152 340 121"/>
      <Path fill={ink} d="M0 178L74 201L184 217L252 195L276 230L363 201L370 149L400 126V296H0Z"/>
      <Path fill={light} d="M137 220Q182 204 230 219Q264 195 283 211Q315 189 339 208Q361 197 379 218L307 230Z"/>
      {range(14).map(i=><G key={i} fill={ink} transform={`translate(${i<8?i*11:396-(i-8)*8} ${i<8?188+i*4:145+i*4}) scale(${.4+i%4*.2})`}><Path d="M-4 31L0 -34L4 31ZM0 -39L-15 -8L-8 -12L-19 9L0 3L19 9L8 -12L15 -8Z"/></G>)}
    </>
    case 'Lime':return <>
      <Path fill={mid} d="M0 197Q95 165 205 203Q311 129 400 164V296H0Z"/>
      <Path fill={deep} d="M0 212Q67 182 211 218Q341 159 400 194V296H0Z"/>
      <Path fill={cream} d="M287 184L297 118H315L325 184Z"/>
      <Path fill={ink} d="M288 122L306 103L324 122ZM302 183V167Q307 158 312 167V183ZM303 138H310V147H303Z"/>
      <Path fill={light} d="M0 223Q207 228 280 190Q347 166 400 185V296H0Z"/>
      <Path fill={ink} d="M0 190Q120 215 202 235Q292 207 400 206V296H0Z"/>
      {range(60).map(i=><Circle key={i} cx={(i*47)%400} cy={211+i%11*2} r={i%3+1} fill={i%4===0?'#FFBE32':cream}/>)}
    </>
  }
}

function MotionLayer({tint,active}:{tint:Scene;active:boolean}){
  const [,sky,light,mid,,ink]=tints[tint]
  const canvas=Math.min(useWindowDimensions().width,540)
  const cycle=useRef(new Animated.Value(0)).current
  useEffect(()=>{
    if(!active)return
    cycle.setValue(0)
    const duration=tint==='Sky'?6900:tint==='Apricot'||tint==='Lagoon'?10500:tint==='Jade'?1050:6100
    const loop=Animated.loop(Animated.timing(cycle,{toValue:1,duration,easing:Easing.linear,useNativeDriver:true,isInteraction:false}))
    loop.start()
    return ()=>loop.stop()
  },[active,tint,cycle])
  const drift=useFloat(2300,active && (tint==='Lagoon'||tint==='Iris'))
  const spin=cycle.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']})
  const fade=cycle.interpolate({inputRange:[0,.045,.82,1],outputRange:[0,1,1,0]})
  switch(tint){
    case 'Lime':return <Animated.View style={{position:'absolute',left:'76.5%',bottom:120,width:108,height:108,marginLeft:-54,transform:[{rotate:spin}]}}>
      <Svg width={108} height={108} viewBox="-54 -54 108 108">
        {[0,90,180,270].map(r=><G key={r} rotation={r}><Path d="M0 0V-49H-9V-14H0" stroke={ink} strokeWidth={2} fill={sky}/>
          {range(6).map(i=><Line key={i} x1={-9} x2={0} y1={-17-5*i} y2={-17-5*i} stroke={ink}/>)}</G>)}
        <Circle r={5} fill={ink}/>
      </Svg></Animated.View>
    case 'Jade':return <Animated.View style={[anchored,{transform:[{translateY:Animated.multiply(cycle,59)}],opacity:fade}]}>
      <Svg {...plate}>{range(19).map(i=><Line key={i} stroke="#FFF" strokeWidth={2.4} x1={318+i%6*4} x2={317+i%6*4} y1={121+i%8*4} y2={130+i%8*4}/>)}</Svg>
    </Animated.View>
    case 'Lagoon':return <Animated.View style={[anchored,{transform:[{translateX:cycle.interpolate({inputRange:[0,1],outputRange:[-canvas*.59,canvas*.59]})},{translateY:Animated.multiply(drift,6)}]}]}>
      <Svg {...plate}><Path fill={ink} d="M174 206H224L216 213H183ZM201 156V206H199V156Z"/><Path fill={cream} d="M196 159L196 201H168Q183 191 196 159M204 171L224 201H204Z"/><Path fill={mid} d="M206 177L219 199H206Z"/></Svg>
    </Animated.View>
    case 'Iris':return <>
      <Animated.View style={[anchored,{opacity:Animated.add(.24,Animated.multiply(drift,.76))}]}>
        <Svg {...plate}>{range(22).map(i=><Path key={i} fill="white" d="M0 -6L1 -1L5 0L1 1L0 6L-1 1L-5 0L-1 -1Z" transform={`translate(${242+i*37%153} ${53+i*31%92}) scale(${.4+i%4*.26})`}/>)}</Svg>
      </Animated.View>
      <Animated.View style={[anchored,{opacity:cycle.interpolate({inputRange:[0,.04,.19,.44,1],outputRange:[0,0,1,0,0]}),transform:[{translateX:Animated.multiply(cycle,-320)},{translateY:Animated.multiply(cycle,190)}]}]}>
        <Svg width="110%" height={296} viewBox="0 0 440 296" preserveAspectRatio="none"><Path fill="white" d="M354 60L426 15L356 63Z"/></Svg>
      </Animated.View></>
    case 'Rose':return <Animated.View style={[anchored,{opacity:fade,transform:[{translateX:Animated.multiply(cycle,-101)},{translateY:Animated.multiply(cycle,117)}]}]}>
      <Svg {...plate}>{range(30).map(i=><Path key={i} fill={[cream,mid,light][i%3]} d="M0 0Q10 -10 10 -3Q6 3 0 0" transform={`translate(${233+i*31%220} ${30+i*47%133}) rotate(${i*57}) scale(${.45+i%4*.2})`}/>)}</Svg>
    </Animated.View>
    case 'Sky':return <Animated.View style={[anchored,{opacity:fade,transform:[{translateX:cycle.interpolate({inputRange:[0,1],outputRange:[canvas*.01,canvas*.72]})},{translateY:cycle.interpolate({inputRange:[0,1],outputRange:[0,-94]})}]}]}>
      <Svg {...plate}><G transform="translate(193 137) rotate(-20)">
        <Path fill="white" d="M0 2L-75 0L0 -2Z"/>
        <Path fill={ink} d="M0 0L-6 -11L-2 -11L7 -4H20L12 -22H18L34 -4Q56 -4 54 0Q53 4 34 4L18 21H12L20 4H6L-2 10H-6Z"/>
      </G></Svg>
    </Animated.View>
    case 'Apricot':return <Animated.View style={[anchored,{transform:[{translateY:16},{translateX:cycle.interpolate({inputRange:[0,1],outputRange:[-canvas*.78,canvas*.78]})}]}]}>
      <Svg {...plate}>
        <G fill={ink}>{range(4).map(i=><G key={i} transform={`translate(${i*39+101} 162)`}><Rect width={36} height={16} rx={3}/>{range(4).map(j=><Rect key={j} x={4+j*8} y={4} width={5} height={6} fill={sky}/>)}</G>)}
          <Path d="M258 177V154H274V162H285V152H292V163H297V177Z"/><Rect x={262} y={158} width={7} height={7} fill={light}/></G>
        {range(8).map(i=><Circle key={i} cx={288-i*8} cy={149-Math.sqrt(i)*5} r={2+i*.72} fill={cream} opacity={1-i*.11}/>)}
      </Svg>
    </Animated.View>
  }
}

export function Landscape({tint,active,scroll}:{tint:Scene;active:boolean;scroll:Animated.Value}){
  const [,sky,light,mid]=tints[tint]
  const wind=useFloat(5100,active)
  return <View style={[StyleSheet.absoluteFill,{backgroundColor:sky,overflow:'hidden'}]}>
    <Svg width="100%" height="100%">
      <Defs><LinearGradient id={'sky'+tint} x2="0%" y2="100%">
        <Stop stopColor="#FFFCF6"/><Stop offset="36%" stopColor={sky}/><Stop offset="69%" stopColor={light}/><Stop offset="100%" stopColor={mid}/>
      </LinearGradient></Defs><Rect width="100%" height="100%" fill={`url(#sky${tint})`}/>
    </Svg>
    {tint==='Iris' && <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs><LinearGradient id="twilight" x1="18%" x2="97%" y1="65%" y2="27%"><Stop stopColor={sky} stopOpacity={0}/><Stop offset="60%" stopColor={light} stopOpacity={.45}/><Stop offset="1" stopColor="#7762BA"/></LinearGradient></Defs>
      <Rect width="100%" height="100%" fill="url(#twilight)"/>
    </Svg>}
    <Animated.View style={[anchored,{transform:[{translateY:scroll.interpolate({inputRange:[0,270],outputRange:[0,48],extrapolate:'clamp'})}]}]}>
      <Svg {...plate}>{tint!=='Iris' && <G>{[76,59,46].map(r=><Circle key={r} cx={tint==='Rose'?274:293} cy={147} r={r} stroke="white" strokeOpacity={.44} fill={cream} fillOpacity={r===46 ? .93 : .14}/>)}</G>}</Svg>
    </Animated.View>
    <Animated.View style={[anchored,{opacity:tint==='Iris' ? .12 : .85,transform:[{translateX:Animated.multiply(wind,-51)}]}]}>
      <Svg {...plate}><Path fill="#FFF" opacity=".58" d="M238 122Q248 115 260 117Q274 100 288 115Q302 112 310 122ZM335 87Q351 79 362 81Q384 56 398 82L438 87Z"/></Svg>
    </Animated.View>
    <Svg {...plate} style={anchored}><Horizon tint={tint}/></Svg>
    <MotionLayer tint={tint} active={active}/>
  </View>
}

// A static out-of-focus plate. Only opacity changes as the live scene moves into focus.
export const SoftScene=memo(function SoftScene({tint}:{tint:Tint}){
  const [,sky,light]=tints[tint]
  return <View style={StyleSheet.absoluteFill}>
    <Svg width="100%" height="100%" viewBox="0 0 400 296" preserveAspectRatio="none">
      <Defs><Filter id={'mist'+tint}><FeGaussianBlur stdDeviation={5}/></Filter><LinearGradient id={'tile'+tint} x2="0%" y2="100%">
        <Stop stopColor={sky}/><Stop offset="100%" stopColor={light}/>
      </LinearGradient></Defs>
      <Rect width={400} height={296} fill={`url(#tile${tint})`}/>
      <G filter={'url(#mist'+tint+')'}>
      {tint!=='Iris'&&<Circle cx={253} cy={137} r={50} fill={cream}/>}
      <Horizon tint={tint}/>
      {tint==='Apricot'&&<Path fill={tints.Apricot[5]} d="M103 192V166H207V192ZM212 192V156H232V164H251V152H259V180H268V192Z"/>}
      {tint==='Sky'&&<Path fill={tints.Sky[5]} d="M0 0L-6 -11L-2 -11L7 -4H20L12 -22H18L34 -4Q56 -4 54 0Q53 4 34 4L18 21H12L20 4H6L-2 10H-6Z" transform="translate(187 116) rotate(-23) scale(1.44)"/>}
      {tint==='Lagoon'&&<Path fill={cream} d="M177 207L222 135V207ZM229 149V207H263Z"/>}
      {tint==='Lime' && <Path d="M306 122L266 86M306 122L346 158M306 122L266 158M306 122L346 86" stroke={tints.Lime[5]} strokeWidth={9}/>}
    </G></Svg>
  </View>
})
