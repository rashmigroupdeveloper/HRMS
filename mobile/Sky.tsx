import {memo,useEffect,useState} from "react"
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native'
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { tints, type Tint } from './theme'

import { PageSwap,useFloat } from './Motion'
import { Landscape } from './Landscapes'

function Trees({ x, y, size }: { x:number; y:number; size:number }) {
  return <G transform={`translate(${x} ${y}) scale(${size})`}>
    <Path d="M-1 1V-36H1V1ZM0-49L-4-34L-2-35L-7-24L-4-25L-10-14L-6-15L-12-6L0-10L12-6L6-15L10-14L4-25L7-24L2-35L4-34Z"/>
  </G>
}

function Marigold({ tint, active, scroll }: {tint: Tint; active:boolean; scroll:Animated.Value}) {
  const [,sky,light,mid,deep,shadow] = tints[tint]
  const breeze = useFloat(3000,active)
  const fly = useFloat(5200,active)
  const shimmer=useFloat(1550,active)
  const offset = scroll.interpolate({inputRange:[0,300],outputRange:[0,68],extrapolate:'clamp'})
  const zoom = scroll.interpolate({inputRange:[-180,0],outputRange:[1.58,1],extrapolate:'clamp'})
  return <View pointerEvents="none" style={StyleSheet.absoluteFill} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Animated.View style={[StyleSheet.absoluteFill,{transform:[{translateY:offset},{scale:zoom}]}]}>
      <Svg width="100%" height="100%" viewBox="0 0 400 360" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="sky" x2="0%" y2="100%">
            <Stop stopColor="#FFFCF5"/><Stop offset="31%" stopColor={sky}/><Stop offset="66%" stopColor={light}/><Stop offset="1" stopColor={mid}/>
          </LinearGradient>
          <LinearGradient id="sun" x2="0%" y2="100%"><Stop stopColor="#FFFFF8"/><Stop offset="1" stopColor="#FFF2BA"/></LinearGradient>
        </Defs>
        <Rect width="400" height="360" fill="url(#sky)"/>
        {[110,91,75,63].map((r,i)=><Circle key={r} cx="303" cy="207" r={r} fill="#fff" fillOpacity={.03+i*.044} stroke="#fff" strokeOpacity=".48" strokeWidth=".65"/>)}
        <Circle cx="303" cy="207" r="53" fill="url(#sun)"/>

        <G transform="translate(0 35) scale(1 .857)">
        <Path fill={mid} opacity=".32" d="M0 216L31 221L49 217L103 229L134 226L148 223L186 196L201 201L218 199L248 213L268 209L302 223L363 193L376 197L400 180V360H0Z"/>
        <Path fill={mid} opacity=".6" d="M0 226Q43 226 74 232L138 235L199 216L211 218L238 210L280 226L327 230L400 195V360H0Z"/>
        <Path fill={deep} opacity=".48" d="M0 238L65 230L94 235L132 230L166 241L214 237L250 228L326 243L378 217L400 212V360H0Z"/>
        </G>
        <Path fill={sky} d="M0 242H400V360H0Z"/>
        <Path fill={light} opacity=".6" d="M0 246H400V360H0Z"/>

      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill,{transform:[{translateX:Animated.multiply(fly,-48)}]}]}>
        <Svg width="100%" height="100%" viewBox="0 0 400 360" preserveAspectRatio="none">
        <Path fill="#fff" opacity=".55" d="M237 182h94q-6-4-16-3q-7-10-19-4q-14-17-32 1q-18-2-27 6M322 133h150v-12q-15-13-35 3q-11-4-19 5Z"/>
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill,{opacity:shimmer.interpolate({inputRange:[0,1],outputRange:[.45,1]}),transform:[{translateX:Animated.multiply(shimmer,-14)}]}]}>
        <Svg width="100%" height="100%" viewBox="0 0 400 360" preserveAspectRatio="none">
        {Array.from({length:18},(_,i)=><Line key={i} x1={286-(i*17)%41} x2={314+i*1.8+(i*23)%19} y1={244+i*3.5} y2={244+i*3.5} stroke="#FFFAE3" strokeWidth={i%3+1}/>)}
        </Svg>
      </Animated.View>
    </Animated.View>
    <Animated.View style={{position:'absolute',right:'10%',bottom:138,width:54,height:77,transform:[{translateX:Animated.multiply(fly,-32)},{translateY:Animated.multiply(breeze,-23)},{rotate:breeze.interpolate({inputRange:[0,1],outputRange:['-5deg','4deg']})}]}}>
      <Svg viewBox="0 0 64 90" width="100%" height="100%">
        <Path d="M27 72L22 57H42L37 72Z" fill="none" stroke={deep} strokeWidth="1.1"/>
        <Path d="M26 72H38L36 80H28Z" fill={shadow}/>
        <Path d="M32 3C9 3-4 23 9 42L24 62H40L55 42C68 23 55 3 32 3" fill={mid}/>
        <Path d="M32 3C18 4 6 21 16 42L27 62H37L48 42C58 21 46 4 32 3" fill="#FFF2CC"/>
        <Path d="M32 3C24 4 20 23 25 42L30 62H34L39 42C44 23 40 4 32 3" fill={light}/>
        <Path d="M32 3C55 3 68 23 55 42L40 62H26C47 39 51 18 32 3" fill={deep} opacity=".21"/>
        <Path d="M24 61H40L38 65H26Z" fill={shadow}/>
      </Svg>
    </Animated.View>
    <Animated.View style={{position:'absolute',bottom:102,left:'41%',width:80,height:50,transform:[{translateX:Animated.multiply(fly,62)},{translateY:Animated.multiply(fly,-21)}]}}>
      <Svg viewBox="0 0 80 50" width="100%" height="100%">
        <Path fill={shadow} d="M5 22Q12 21 16 26Q19 20 29 20Q20 22 16 30Q12 24 5 22M34 10Q38 9 42 12Q44 8 50 8Q45 10 42 15Q39 11 34 10M38 34Q46 33 50 37Q54 32 61 33Q53 35 50 41Q46 36 38 34"/>
      </Svg>
    </Animated.View>
    <Svg style={{position:'absolute',bottom:0}} viewBox="0 -45 400 180" width="100%" height={180} preserveAspectRatio="none">
      <Path fill={deep} d="M0 25Q42 28 92 40T239 53L140 60L0 94ZM400 4L324 36L278 48L400 49Z"/>
      <G fill={shadow}>
        <Path d="M0 37C90 55 154 88 244 76Q317 75 400 21V135H0Z"/>
        {[0,11,24,31,44,54,62,70,74,86,94,111,121,126,134].map((x,i)=><Trees key={x} x={x} y={41+x*.4} size={(1-x/175)*(.28+((i*13)%7)*.053)}/>)}
        {[326,337,346,351,363,369,380,390,399].map((x,i)=><Trees key={x} x={x} y={74-(x-320)*.53} size={.34+i*.085+(i%3)*.24}/>)}
      </G>
    </Svg>
  </View>
}

type ArtProps = { tint: Tint; active:boolean; scroll:Animated.Value }
function Artwork(props:ArtProps) {
  return props.tint==='Marigold' ? <Marigold {...props}/> : <Landscape {...props} tint={props.tint}/>
}

export const Sky=memo(function Sky(props:ArtProps){
  const [reduced,setReduced]=useState(false)
  useEffect(()=>{
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced)
    const sub=AccessibilityInfo.addEventListener('reduceMotionChanged',setReduced)
    return ()=>sub.remove()
  },[])
  const page=Object.keys(tints).indexOf(props.tint)
  return <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <PageSwap page={page} fill wrap={Object.keys(tints).length}><Artwork {...props} active={props.active&&!reduced}/></PageSwap>
  </View>
})
