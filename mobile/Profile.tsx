import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, BackHandler, Easing, PanResponder, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { ArrowLeft, ArrowUpRight, BadgeCheck, BriefcaseBusiness, Building2, CalendarDays, Check, ChevronRight, Eye, EyeOff, FileText, Landmark, Mail, MapPin, Palette, RotateCw, ShieldCheck, UserRound, Users, Wallet } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import { feedback, PrivateText, Rise, Tap, useFloat } from './Motion'

const tabs=['Overview','Career','Records'] as const
const employee={
  name:'Anoop Pratap Singh',role:'Team Lead · Technology',code:'DEMO-0214',
  company:'Rashmi Group',location:'Kolkata office',email:'anoop@example.com',
  joined:'15 Jun 2025',type:'Full-time',manager:'Riya Sen',team:'Digital Transformation',
}
const history=[
  ['Oct 2026','Team Lead','Digital Transformation'],
  ['Apr 2026','Senior Software Developer','Technology'],
  ['Jun 2025','Software Developer','Technology'],
]
type LinkTarget='Appearance'|'Team'|'Documents'|'Payslips'
type Props={tint:Tint;active:boolean;progress:Animated.Value;back:()=>void;go:(name:LinkTarget)=>void}

function Etching({tint,active}:{tint:Tint;active:boolean}){
  const [gold,pale,,mid,deep]=tints[tint]
  const wind=useFloat(6200,active)
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill,{overflow:'hidden',borderRadius:29}]}>
    <Svg width="100%" height="100%" viewBox="0 0 360 220" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="profileSky" x1="14%" y1="57%" x2="103%" y2="19%">
          <Stop stopColor="#212220"/><Stop offset="55%" stopColor={deep}/><Stop offset="100%" stopColor={gold}/>
        </LinearGradient>
        <LinearGradient id="orb" x2="0%" y2="100%"><Stop stopColor={pale}/><Stop offset="98%" stopColor={gold}/></LinearGradient>
      </Defs>
      <Rect width={360} height={220} fill="url(#profileSky)"/>
      {[53,66,82,101,124,151].map(r=><Circle key={r} cx={300} cy={78} r={r} fill="none" stroke={pale} strokeOpacity={.36} strokeWidth={.6}/>)}
      <Circle cx={300} cy={78} r={40} fill="url(#orb)"/>
      <Path d="M158 169L237 99L257 108L293 76L312 88L334 71L360 79V220H158Z" fill={mid}/>
      <Path d="M94 167Q210 157 300 105L362 86V222H94Z" fill={deep}/>
      <Path d="M0 65C165 73 210 115 360 96V220H0Z" fill="#212220"/>
      <G fill="none" stroke={gold} strokeWidth=".65">
        {Array.from({length:23},(_,i)=><Path key={i} opacity={.38-i*.013} d={`M${200+i*3} ${134+i*3}Q305 ${159+i*1.4} 364 ${102+i*4}`}/>)}
      </G>
    </Svg>
    <Animated.View style={{position:'absolute',right:81,top:35,transform:[{translateX:Animated.multiply(wind,22)},{translateY:Animated.multiply(wind,-9)}]}}>
      <Svg width={58} height={40}><Path fill={ink} d="M4 13Q11 12 15 17Q18 12 25 11Q18 15 15 20Q11 15 4 13 M26 26Q32 25 36 29Q40 24 47 24Q39 27 36 32Q32 28 26 26M30 6Q34 5 37 8Q40 4 46 5Q40 6 37 11Q34 8 30 6"/></Svg>
    </Animated.View>
  </View>
}

function PrivateRow({title,value,active}:{title:string;value:string;active:boolean}){
  const [shown,show]=useState(false)
  useEffect(()=>{
    if(!active){show(false);return}
    if(shown){const timer=setTimeout(()=>show(false),12000);return ()=>clearTimeout(timer)}
  },[shown,active])
  const visible=shown&&active
  const Icon=visible?EyeOff:Eye
  return <View style={s.row}>
    <View style={{flex:1,gap:4}}><Text style={s.caption}>{title}</Text>
      <PrivateText visible={visible} value={value} style={s.body}/>
    </View>
    <Tap label={(visible?'Hide ':'Show ')+title} onPress={()=>show(!shown)}><View style={[s.round,{backgroundColor:paper}]}><Icon size={18} color={ink}/></View></Tap>
  </View>
}

export function Profile({tint,active,progress,back,go}:Props){
  const {width}=useWindowDimensions()
  const size=Math.min(width,540)
  const edge=size<360?13:19
  const insets=useSafeAreaInsets()
  const top=Math.max(insets.top,16)
  const [accent,soft,,,deep]=tints[tint]
  const [index,select]=useState(0)
  const [flipped,flip]=useState(false)
  const [track,measure]=useState(0)
  const slider=useRef(new Animated.Value(0)).current
  const turn=useRef(new Animated.Value(0)).current
  const scroll=useRef(new Animated.Value(0)).current
  const travel=progress.interpolate({inputRange:[0,1],outputRange:[size,0]})
  const pageBack=useCallback(()=>{feedback();back()},[back])
  useEffect(()=>{
    const handler=BackHandler.addEventListener('hardwareBackPress',()=>{pageBack();return true})
    return ()=>handler.remove()
  },[pageBack])
  const edgeSwipe=PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>g.dx>7&&g.dx>Math.abs(g.dy)*2,
    onPanResponderMove:(_,g)=>progress.setValue(1-Math.max(0,Math.min(1,g.dx/size))),
    onPanResponderRelease:(_,g)=>{
      if(g.dx>size*.28||g.vx>.65)pageBack()
      else Animated.spring(progress,{toValue:1,damping:24,stiffness:270,overshootClamping:true,useNativeDriver:true}).start()
    },
    onPanResponderTerminate:()=>Animated.timing(progress,{toValue:1,duration:180,useNativeDriver:true}).start(),
  })
  const switchTab=(n:number)=>{
    select(n)
    Animated.spring(slider,{toValue:n,damping:22,stiffness:250,useNativeDriver:true}).start()
  }
  const turnCard=()=>{
    flip(!flipped)
    Animated.timing(turn,{toValue:flipped?0:1,duration:520,easing:Easing.inOut(Easing.cubic),useNativeDriver:true}).start()
  }
  const front=turn.interpolate({inputRange:[0,.495,.5,1],outputRange:[1,1,0,0]})
  const avatarX=progress.interpolate({inputRange:[0,1],outputRange:[size-edge*2-22-51,0]})
  const avatarY=progress.interpolate({inputRange:[0,1],outputRange:[-88,0]})
  return <Animated.View accessibilityViewIsModal style={[StyleSheet.absoluteFill,{backgroundColor:paper,transform:[{translateX:travel}]}]}>
    <View style={[s.line,{marginTop:top+5,paddingHorizontal:edge}]}>
      <Tap label="Back to Home" onPress={back}><View style={s.round}><ArrowLeft size={20} color={ink}/></View></Tap>
      <Text style={s.title}>My profile</Text>
      <Tap label="Change profile appearance" onPress={()=>go('Appearance')}><View style={s.round}><Palette size={20} color={ink}/></View></Tap>
    </View>
    <Animated.ScrollView contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}
      scrollEventThrottle={16} onScroll={Animated.event([{nativeEvent:{contentOffset:{y:scroll}}}],{useNativeDriver:Platform.OS!=='web'})}
      contentContainerStyle={{paddingHorizontal:edge,paddingBottom:insets.bottom+30,paddingTop:15}}>
      <Animated.View style={{transform:[{scale:scroll.interpolate({inputRange:[-100,0,170],outputRange:[1.06,1,.968],extrapolate:'clamp'})}]}}>
        <Tap label={flipped?'Show profile front':'Show employment card'} onPress={turnCard}>
          <View style={{height:222}}>
            <Animated.View accessibilityElementsHidden={flipped} importantForAccessibility={flipped?'no-hide-descendants':'auto'}
              style={[s.pass,{opacity:front,transform:[{perspective:950},{rotateY:turn.interpolate({inputRange:[0,1],outputRange:['0deg','180deg']})}]}]}>
              <Etching tint={tint} active={active&&!flipped}/>
              <View style={{height:65}}/>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[s.name,size<365&&{fontSize:22}]}>{employee.name}</Text>
              <Text style={s.role}>{employee.role}</Text>
              <View style={[s.line,s.foot]}><View style={s.inline}><BadgeCheck color={accent} size={18}/><Text style={s.code}>{employee.code}</Text></View>
                <View style={s.inline}><Text style={[s.code,{color:accent}]}>Work details</Text><RotateCw size={14} color={accent}/></View>
              </View>
            </Animated.View>
            <Animated.View accessibilityElementsHidden={!flipped} importantForAccessibility={!flipped?'no-hide-descendants':'auto'} style={[s.pass,{backgroundColor:soft,opacity:Animated.subtract(1,front),transform:[{perspective:950},{rotateY:turn.interpolate({inputRange:[0,1],outputRange:['-180deg','0deg']})}]}]}>
              <View style={s.line}><Text style={s.title}>{employee.company}</Text><RotateCw color={ink} size={18}/></View>
              {[['Employee ID',employee.code],['Team',employee.team],['Employed since',employee.joined],['Work location',employee.location]].map(([label,value])=>
                <View key={label} style={[s.line,{gap:12,marginTop:15}]}><Text style={s.caption}>{label}</Text><Text style={[s.body,{flexShrink:1,textAlign:'right'}]}>{value}</Text></View>)}
            </Animated.View>
          </View>
        </Tap>
        <Animated.View pointerEvents="none" style={[s.initials,{backgroundColor:accent,opacity:Animated.multiply(front,progress.interpolate({inputRange:[0,.12,1],outputRange:[0,1,1]})),transform:[{translateX:Animated.subtract(avatarX,travel)},{translateY:avatarY},{scale:progress.interpolate({inputRange:[0,1],outputRange:[.71,1]})}]}]}>
          <Text style={s.monogram}>AS</Text>
        </Animated.View>
      </Animated.View>
      <Rise delay={145}><View style={s.switch} onLayout={e=>measure((e.nativeEvent.layout.width-8)/3)}>
        {track>0&&<Animated.View pointerEvents="none" style={[s.thumb,{width:track,transform:[{translateX:Animated.multiply(slider,track)}]}]}/>}
        {tabs.map((name,i)=><Tap key={name} selected={index===i} label={name} style={{flex:1}} onPress={()=>switchTab(i)}>
          <View style={s.tab}><Text style={[s.tabText,{color:index===i?'white':muted}]}>{name}</Text></View>
        </Tap>)}
      </View></Rise>
      <Rise key={index} delay={index===0?170:0}>
        {index===0&&<>
          <View style={{flexDirection:'row',gap:11}}>
            <Tap label="Employment history" style={{flex:1}} onPress={()=>switchTab(1)}>
              <View style={[s.tile,{backgroundColor:soft}]}>
                <View style={s.line}><CalendarDays size={18} color={deep}/><ArrowUpRight size={16} color={ink}/></View>
                <Text style={s.metric}>1 yr 6 mo</Text><Text style={s.caption}>Since {employee.joined}</Text>
              </View>
            </Tap>
            <Tap label="Open team summary" style={{flex:1}} onPress={()=>go('Team')}>
              <View style={s.tile}><View style={s.line}><Users size={18} color={ink}/><ArrowUpRight size={16} color={ink}/></View>
                <Text style={s.metric}>11 people</Text><Text style={s.caption}>4 direct reports</Text>
              </View>
            </Tap>
          </View>
          <View style={s.group}>
            <Text style={s.heading}>At work</Text>
            {([[Building2,'Company',employee.company],[BriefcaseBusiness,'Team',employee.team],[UserRound,'Reporting manager',employee.manager],[MapPin,'Work location',employee.location],[Mail,'Work email',employee.email]] as const).map(([Icon,label,value])=>
              <View key={label} style={s.row}><Icon size={19} color={muted}/><View style={{flex:1,gap:2}}><Text style={s.caption}>{label}</Text><Text selectable style={s.body}>{value}</Text></View></View>)}
          </View>
        </>}
        {index===1&&<>
          <View style={s.group}>
            <Text style={s.heading}>My journey</Text>
            {history.map(([date,title,team],i)=><Rise key={date} delay={i*85}><View style={{flexDirection:'row',gap:15,minHeight:89}}>
              <View style={{alignItems:'center',width:20}}>{i<history.length-1&&<View style={{position:'absolute',top:18,bottom:-13,width:2,backgroundColor:soft}}/>}
                <View style={{borderRadius:12,marginTop:12,width:18,height:18,backgroundColor:i?soft:accent,alignItems:'center',justifyContent:'center'}}>{i===0&&<Check size={12} color={ink}/>}</View>
              </View>
              <View style={{flex:1,gap:3,marginTop:10}}><Text style={s.caption}>{date}{!i?' · Current':''}</Text><Text style={s.body}>{title}</Text><Text style={s.caption}>{team}</Text></View>
            </View></Rise>)}
          </View>
          <View style={s.group}><Text style={s.heading}>Compensation</Text>
            <PrivateRow title="Annual CTC" value="₹10,80,000" active={active}/>
            <Tap label="Open payslips" onPress={()=>go('Payslips')}><View style={s.row}><Wallet size={18} color={ink}/><Text style={[s.body,{flex:1}]}>Payslips</Text><ChevronRight size={18} color={ink}/></View></Tap>
          </View>
        </>}
        {index===2&&<>
          <View style={s.group}>
            <View style={s.inline}><ShieldCheck size={20} color={deep}/><Text style={s.heading}>IDs &amp; bank</Text></View>
            <PrivateRow title="PAN" value="SAMPLE PAN" active={active}/>
            <PrivateRow title="UAN" value="0000 0000 0000" active={active}/>
            <View style={s.row}><Landmark size={19} color={ink}/><Text style={s.body}>Sample Bank · Kolkata</Text></View>
            <PrivateRow title="Account number" value="0000 0000 1234" active={active}/>
          </View>
          <Tap label="Open documents" onPress={()=>go('Documents')}><View style={[s.group,s.line,{flexDirection:'row',gap:12,paddingVertical:18}]}>
            <FileText size={20} color={ink}/><Text style={[s.body,{flex:1}]}>My documents</Text><ArrowUpRight size={18} color={ink}/>
          </View></Tap>
        </>}
      </Rise>
      <Text style={[s.caption,{textAlign:'center',marginTop:18}]}>Sample profile · No live employee records</Text>
    </Animated.ScrollView>
    <View {...edgeSwipe.panHandlers} style={{position:'absolute',top:top+55,left:0,bottom:0,width:18}}/>
  </Animated.View>
}

const s=StyleSheet.create({
  line:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  inline:{flexDirection:'row',alignItems:'center',gap:7},
  round:{width:44,height:44,borderRadius:23,backgroundColor:'#fff',justifyContent:'center',alignItems:'center'},
  title:{fontFamily:fonts.bold,fontSize:19,color:ink,letterSpacing:-.65},
  pass:{position:"absolute",inset:0,borderRadius:29,padding:20,backgroundColor:ink,backfaceVisibility:'hidden'},
  initials:{position:'absolute',left:20,top:20,width:62,height:62,borderRadius:32,alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'#FFFFFF99'},
  monogram:{fontSize:21,letterSpacing:-1,fontFamily:fonts.heavy,color:ink},
  name:{fontFamily:fonts.bold,fontSize:26,letterSpacing:-1,color:'white',marginTop:10},
  role:{fontFamily:fonts.regular,fontSize:14,color:'#EAE8E3',marginTop:2},
  foot:{marginTop:'auto',borderTopWidth:1,borderColor:'#FFFFFF26',paddingTop:13},
  code:{fontFamily:fonts.bold,fontSize:12,color:'white'},
  switch:{flexDirection:'row',padding:4,borderRadius:32,backgroundColor:'#EAE8E1',marginVertical:15},
  thumb:{position:'absolute',top:4,bottom:4,left:4,borderRadius:28,backgroundColor:ink},
  tab:{alignItems:'center',justifyContent:'center',height:44},
  tabText:{fontFamily:fonts.bold,fontSize:13},
  group:{backgroundColor:'white',borderRadius:24,paddingHorizontal:18,paddingTop:15,paddingBottom:4,marginBottom:12},
  heading:{fontFamily:fonts.bold,fontSize:19,color:ink,letterSpacing:-.7,marginBottom:5},
  tile:{padding:16,borderRadius:23,backgroundColor:'white',marginBottom:12},
  metric:{fontFamily:fonts.bold,color:ink,fontSize:22,marginTop:14,letterSpacing:-.9,marginBottom:3},
  row:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:13,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#E8E7E1'},
  caption:{fontFamily:fonts.regular,fontSize:12,color:muted},
  body:{fontFamily:fonts.bold,fontSize:15,color:ink,letterSpacing:-.25},
})
