import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, AppState, Easing, Modal, PanResponder, Platform, RefreshControl, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope'
import { ArrowUpRight, Bell, CalendarDays, Check, ChevronRight, Clock3, FileText, House, Inbox, LayoutGrid, Palette, Palmtree, Users, Wallet, X } from 'lucide-react-native'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import { Swatch } from './Landscapes'
import { Sky } from './Sky'
import { feedback, Rise, Tap } from './Motion'
import { Calendar, type Requests } from './Calendar'
import { Pay } from './Pay'
import { Team, type Person } from './Team'
import { Workspace, type Section } from './Workspace'
import { LeaveRequest } from './LeaveRequest'
import { Portal,words,dateText,type LiveData } from './Live'
import { Shift,PunchTimes } from './Shift'
import { Profile } from './Profile'
import { action, blocked, punchSummary, record, sampleDay, sampleNow, scenarios, scheduledEnd, span, time } from './attendance'

const actions = [
  ['Leave',Palmtree],['Payslips',Wallet],['Attendance',CalendarDays],['Documents',FileText],
] as const
const tabs = [['Home',House],['Team',Users],['Inbox',Inbox],['More',LayoutGrid]] as const
// The sample calendar, punch timer and balances are device-local, not HRMS records.
const palette = Object.keys(tints) as Tint[]
const sceneName:Record<Tint,string> = {
  Marigold:'Sunrise lake', Apricot:'Canyon rail', Rose:'Blossom hill', Iris:'Moonrise',
  Sky:'Alpine flight', Lagoon:'Sailing cove', Jade:'Hidden falls', Lime:'Windmill fields',
}
const days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const records = ['09:02 – 18:12','09:08 · In progress','09:00 – 18:00','09:00 – 18:00','09:00 – 18:00','09:00 – 18:00','Weekly off']
const entries = {
  Leave:[['Earned leave','8 days'],['Casual leave','3 days'],['Sick leave','4 days'],['18 Dec · Casual leave','Pending']],
  Documents:[['Appointment letter','Verified'],['Identity documents','Verified'],['Bank details','Verified']],
  Inbox:[['Casual leave · 18 Dec','Pending'],['November payslip','Available']],
} as const
type Panel = keyof typeof entries | 'More' | 'Punch In' | 'Punch Out' | 'Preview settings' | 'Appearance'

function rowsFor(panel:keyof typeof entries,live:LiveData):string[][]{
  const empty=(rows:string[][]|undefined,title:string)=>rows?.length?rows:[[title,rows?'None':'Unavailable']]
  if(panel==='Documents')return empty(live.documents?.filter(d=>!d.isDeleted).map(d=>[words(d.type),d.locked?'Restricted':words(d.verificationStatus)]),'Documents')
  if(panel==='Leave')return [
    ...empty(live.balances?.map(b=>[b.leaveType.name,b.available===null?'Unpaid':b.available+' days']),'Balances'),
    ...empty(live.applications?.map(r=>[r.leaveType.name+' · '+dateText(r.fromDate)+' – '+dateText(r.toDate),words(r.status)]),'Applications')]
  return [
    ...empty(live.waiting?.map(r=>['For review · '+r.summary,words(r.status)]),'Awaiting my decision'),
    ...empty(live.mine?.map(r=>[r.summary,words(r.status)]),'My requests')]
}

export default function App(){
  const [demo,preview]=useState(false)
  const [ready,error] = useFonts({Manrope_500Medium,Manrope_600SemiBold,Manrope_700Bold,Manrope_800ExtraBold})
  if (!ready && !error) return <View style={{flex:1,backgroundColor:paper}}/>
  return <SafeAreaProvider><StatusBar style="dark"/>{demo?<Home signIn={()=>preview(false)}/>:<Portal Home={Home} preview={()=>preview(true)}/>}</SafeAreaProvider>
}

function Home({signIn,live}:{signIn:()=>void;live?:LiveData}){
  const work=live?.work
  const former=live?.me.isFormerEmployee
  const today=work?.overview.today
  const index=today?(today.date.getUTCDay()+6)%7:live?(new Date().getUTCDay()+6)%7:1
  const week=days.map((_,i)=>new Date((today?.date.getTime()??(live?Date.now():Date.UTC(2026,11,15)))+(i-index)*86400000))
  const results=week.map(d=>work?.cycle.days.find(v=>v.date.getTime()===d.getTime()))
  const hours=new Date().getHours()
  const {width,height}=useWindowDimensions()
  const insets=useSafeAreaInsets()
  const scroll=useRef(new Animated.Value(0)).current
  const feed=useRef<React.ComponentRef<typeof ScrollView>>(null)
  const [sampleTint,setSampleTint]=useState<Tint>('Marigold')
  const tint=live?.tint??sampleTint,setTint=live?.setTint??setSampleTint
  const [accent,soft]=tints[tint]
  const [panel,open]=useState<Panel|null>(null)
  const [day,pick]=useState(index)
  const [weekWidth,setWeekWidth]=useState(0)
  const cursor=useRef(new Animated.Value(index)).current
  const drag=useRef(new Animated.Value(0)).current
  const selectDay=(index:number)=>{
    pick(index)
    Animated.spring(cursor,{toValue:index,stiffness:290,damping:23,mass:.86,useNativeDriver:true}).start()
  }
  const [swipe]=useState(()=>PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>Math.abs(g.dx)>10&&Math.abs(g.dx)>Math.abs(g.dy)*1.7,
    onPanResponderMove:(_,g)=>drag.setValue(Math.max(-18,Math.min(18,g.dx*.16))),
    onPanResponderRelease:(_,g)=>{
      if(Math.abs(g.dx)>52 || (Math.abs(g.vx)>.56 && Math.abs(g.dx)>20)){
        feedback()
        setTint(t=>palette[(palette.indexOf(t)+(g.dx<0?1:-1)+palette.length)%palette.length])
      }
      Animated.spring(drag,{toValue:0,stiffness:225,damping:21,useNativeDriver:true}).start()
    },
    onPanResponderTerminate:()=>drag.setValue(0),
  }))
  const [read,markRead]=useState(false)
  const [active,setActive]=useState(true)
  const [attendance,setAttendance]=useState(()=>live?undefined:sampleDay('Biometric only'))
  const [profile,setProfile]=useState(false)
  const page=useRef(new Animated.Value(0)).current
  const back=useCallback(()=>{
    Animated.timing(page,{toValue:0,duration:300,easing:Easing.out(Easing.cubic),useNativeDriver:true}).start(({finished})=>{
      if(finished)setProfile(false)
    })
  },[page])
  function showProfile(){
    open(null)
    setProfile(true)
    Animated.timing(page,{toValue:1,duration:440,easing:Easing.bezier(.2,.8,.22,1),useNativeDriver:true}).start()
  }
  const [section,navigate]=useState<Section|null>(null)
  const [requests,update]=useState<Requests>({})
  const [person,inspect]=useState<Person>()
  const [focus,setFocus]=useState(15)
  const covered=profile||!!section
  // A simulated Tuesday, 15 December 2026, starting at 11:32:08. No real time punches.
  const [origin]=useState(Date.now)
  const now=useCallback(()=>sampleNow+Math.floor((Date.now()-origin)/1000),[origin])
  useEffect(()=>{
    const listener=AppState.addEventListener('change',s=>{setActive(s==='active')})
    return ()=>listener.remove()
  },[])
  const close=()=>open(null)
  const go=(target:Panel|'Profile'|Section)=>{
    if(!canShow(target))return
    if(target==='Profile'){showProfile();return}
    if(target==='Attendance'||target==='Payslips'||target==='Team'){
      setFocus(today?.date.getTime()??15)
      open(null)
      navigate(target)
      return
    }
    if(target==='Inbox')markRead(true)
    open(target)
  }
  const top=Math.max(insets.top,16)
  const bottom=Math.max(insets.bottom,14)
  const gutter=width<360?13:19
  const first=attendance?.first,mobileSite=attendance?.mobileSite
  const sheetRows = panel && panel in entries ? live ? rowsFor(panel as keyof typeof entries,live) : entries[panel as keyof typeof entries] : []
  const canShow=(name:string)=>!live || (former ? ['Home','More','Documents','Payslips','Appearance'].includes(name) :
    name==='Team'?!!work?.overview.teamSize:name==='Attendance'?!!work:true)
  const isPunch=panel==='Punch In'||panel==='Punch Out'
  const issue=attendance && blocked(attendance)
  return <View style={s.canvas}>
    <View style={{width:'100%',maxWidth:540,flex:1,backgroundColor:paper,overflow:'hidden',marginLeft:insets.left,marginRight:insets.right}}>
      <Animated.View style={{flex:1,opacity:page.interpolate({inputRange:[0,1],outputRange:[1,.5]}),transform:[{scale:page.interpolate({inputRange:[0,1],outputRange:[1,.94]})},{translateX:Animated.multiply(page,-35)}]}}
        pointerEvents={covered?'none':'auto'} accessibilityElementsHidden={covered} importantForAccessibility={covered?'no-hide-descendants':'auto'}>
      <Animated.ScrollView refreshControl={live?<RefreshControl refreshing={false} onRefresh={live.refresh}/>:undefined} ref={feed} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never"
        scrollEventThrottle={16} onScroll={Animated.event([{nativeEvent:{contentOffset:{y:scroll}}}],{useNativeDriver:Platform.OS!=='web'})}
        contentContainerStyle={{paddingBottom:bottom+104}}>
        <View {...swipe.panHandlers} style={{height:top+296,backgroundColor:soft,overflow:'hidden'}}>
          <Animated.View style={[StyleSheet.absoluteFill,{transform:[{translateX:drag},{scale:drag.interpolate({inputRange:[-18,0,18],outputRange:[1.11,1,1.11]})}]}]}>
            <Sky tint={tint} active={active && !panel && !covered} scroll={scroll}/>
          </Animated.View>
          <View style={[s.row,{paddingTop:top+5,paddingHorizontal:gutter}]}>
            <View style={s.inline}>
              <View style={s.logo}><Text style={s.letter}>R</Text><View style={[s.brandDot,{backgroundColor:accent}]}/></View>
              <Text style={s.brand}>RashmiOne</Text>
            </View>
            <View style={s.inline}>
              <Tap label="Change landscape" onPress={()=>go('Appearance')}><View style={s.circle}>
                <Palette size={20} color={ink} strokeWidth={1.8}/><View style={[s.newDot,{backgroundColor:accent}]}/>
              </View></Tap>
              {!former&&<Tap label="Notifications" onPress={()=>go('Inbox')}><View style={s.circle}>
                <Bell size={20} color={ink} strokeWidth={1.8}/>{!read && (!live||!!live.waiting?.length) && <View style={s.newDot}/>}
              </View></Tap>}
              {!former&&<Tap label="My profile and appearance" onPress={showProfile}><View style={[s.circle,{backgroundColor:ink}]}><Text style={{fontFamily:fonts.bold,fontSize:14,color:accent}}>{live?live.me.name.trim().split(/\s+/).slice(0,2).map(v=>v[0]).join(''):'AS'}</Text></View></Tap>}
            </View>
          </View>
          <Rise><View style={{paddingHorizontal:gutter+4,marginTop:11,alignItems:'flex-start'}}>
            <Text style={s.date}>{week[index].toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})}</Text>
            <Text style={[s.greeting,width<365&&{fontSize:28,lineHeight:34}]}>{!live||hours<12?'Good morning,':hours<17?'Good afternoon,':'Good evening,'}</Text>
            <Text style={[s.name,width<365&&{fontSize:36,lineHeight:42}]} numberOfLines={1} adjustsFontSizeToFit>{live?live.me.name.trim().split(/\s+/)[0]:'Anoop'}</Text>
          </View></Rise>
        </View>
        <View style={{paddingHorizontal:gutter,marginTop:-64}}>
          <Rise delay={70}>{live?today?<><PunchTimes active={active&&!covered&&!panel} accent={accent} title={work?.cycle.locked?'Day locked':today.notTracked?'Not tracked':today.status==='MISSED_PUNCH'?'Missing punch':work?.overview.mobileSite?.name??'Attendance'} start={today.inAt} end={today.outAt} button={live.button} punch={live.ask} details={()=>go('Attendance')}/></>:former?null:<View style={s.card}><Text style={s.body}>Attendance unavailable</Text><Tap label="Retry" onPress={live.refresh}><Text style={s.body}>Retry</Text></Tap></View>:attendance&&<Shift accent={accent} active={active&&!covered&&!panel} day={attendance}
            details={()=>go('Attendance')} punch={()=>open(action(attendance))}/>}</Rise>
          <Rise delay={135}><View style={[s.row,{marginVertical:17}]}>
            {actions.filter(([name])=>canShow(name)).map(([label,Icon])=><Tap key={label} label={label} onPress={()=>go(label)} style={{flex:1}}>
              <View style={{alignItems:'center',gap:7}}>
                <View style={s.action}><View style={{position:'absolute',width:17,height:17,borderRadius:9,backgroundColor:accent,opacity:.75,right:10,top:10}}/><Icon size={23} color={ink} strokeWidth={1.8}/></View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[s.actionLabel,width<375&&{fontSize:11}]}>{label}</Text>
              </View>
            </Tap>)}
          </View></Rise>
          {(!live||work)&&<Rise delay={190}><View style={s.card}>
            <View style={s.row}>
              <Text style={s.heading}>This week</Text>
              <Tap label="Open attendance" onPress={()=>{setFocus(live?week[day].getTime():14+day);navigate('Attendance')}}><View style={s.link}><Text style={s.sub}>{week[0].getUTCDate()} – {week[6].toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}</Text><ArrowUpRight size={16} color={ink}/></View></Tap>
            </View>
            <View onLayout={e=>setWeekWidth(e.nativeEvent.layout.width)} style={[s.row,{marginVertical:6}]}>
              {!!weekWidth && <Animated.View pointerEvents="none" style={{position:'absolute',top:0,bottom:0,left:1,width:weekWidth/7-2,borderRadius:28,backgroundColor:accent,transform:[{translateX:Animated.multiply(cursor,weekWidth/7)}]}}/>}
              {days.map((d,i)=><Tap key={d} selected={day===i} label={d+' '+week[i].getUTCDate()} onPress={()=>selectDay(i)} style={{flex:1}}>
                <View style={s.day}>
                  <Text style={[s.sub,day===i&&{color:ink}]}>{d}</Text>
                  <Text style={[s.number,i===6 && day!==i && {color:muted}]}>{week[i].getUTCDate()}</Text>
                  <View style={{width:5,height:5,borderRadius:3,backgroundColor:live?(results[i]?.status==='MISSED_PUNCH'?'#D07F2C':results[i]?.inAt?'#397155':'transparent'):i===0||(i===1&&first)?'#397155':i===4?'#D07F2C':'transparent'}}/>
                </View></Tap>)}
            </View>
            <Rise key={day}><View style={[s.row,{borderTopWidth:1,borderColor:'#EEEDE7',paddingTop:10}]}>
              <View style={s.inline}><Clock3 size={16} color={muted}/><Text style={s.body}>{live?(results[day]?(results[day]?.inAt??'—')+' – '+(results[day]?.outAt??'—'):'Outside cycle'):day===1?punchSummary(attendance!):records[day]}</Text></View>
              <Text style={s.sub}>{live?(results[day]?.status==='MISSED_PUNCH'?'Missing punch':day===index?'Today':results[day]?.status?.replaceAll('_',' ')??''):['Present','Today','General shift','General shift','Leave pending','General shift','Sunday'][day]}</Text>
            </View></Rise>
          </View></Rise>
          }
          <Rise delay={235}><View style={[s.row,{gap:12,marginTop:14}]}>
            {(['Leave','Payslips'] as const).map((title,i)=>canShow(title)&&<Tap label={title+' summary'} key={title} style={{flex:1}} onPress={()=>go(title)}>
              <View style={[s.card,{backgroundColor:i?'white':soft,padding:16,gap:8}]}>
                <View style={s.row}><Text style={s.body}>{i?'Latest pay':'Leave left'}</Text><ArrowUpRight size={17} color={ink}/></View>
                <Text style={s.heading}>{live?(i?live.slip?.toLocaleDateString('en-GB',{month:'long',timeZone:'UTC'})??'—':live.leave==null?'—':live.leave+' days'):i?'November':'15 days'}</Text>
                <Text style={s.sub}>{live?(i?'Released payslips':'View balances'):i?'Payslip ready':'1 request pending'}</Text>
              </View>
            </Tap>)}
          </View></Rise>
          <Tap label="Choose colour tint" onPress={()=>go('Appearance')}><View style={[s.row,{paddingHorizontal:6,minHeight:62}]}>
            <View style={s.inline}><Palette color={ink} size={18}/><Text style={s.body}>Colour tint</Text></View>
            <View style={s.inline}><View style={{width:16,height:16,borderRadius:8,backgroundColor:accent}}/><Text style={s.sub}>{tint}</Text><ChevronRight color={ink} size={16}/></View>
          </View></Tap>
          <Text style={[s.sub,{textAlign:'center'}]}>{live?live.me.employeeCode:'RashmiOne preview · Sample records only'}</Text>
        </View>
      </Animated.ScrollView>
      <View pointerEvents="none" style={{position:'absolute',bottom:0,width:'100%',height:bottom+66}}>
        <Svg width="100%" height="100%">
          <Defs><LinearGradient id="dock-fade" x2="0%" y2="100%">
            <Stop stopColor={paper} stopOpacity={0}/><Stop offset="56%" stopColor={paper}/>
          </LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#dock-fade)"/>
        </Svg>
      </View>
      <View style={[s.dock,{bottom,left:gutter,right:gutter}]}>
        {tabs.filter(([name])=>canShow(name)).map(([label,Icon],i)=><Tap key={label} selected={!i} style={{flex:i?1:1.42}} label={label} onPress={()=>label==='Home'?feed.current?.scrollTo({y:0,animated:true}):go(label)}>
          <View style={[s.tab,!i&&{backgroundColor:accent,flexDirection:'row',gap:7}]}>
            <Icon color={i?'#FFF':ink} size={20} strokeWidth={1.8}/>
            <Text style={{color:i?'#F5F4F1':ink,fontFamily:fonts.bold,fontSize:i?10:13}}>{label}</Text>
          </View>
        </Tap>)}
      </View>
      </Animated.View>
      {profile && <View style={StyleSheet.absoluteFill} pointerEvents={section?'none':'auto'} accessibilityElementsHidden={!!section} importantForAccessibility={section?'no-hide-descendants':'auto'}>
        <Profile live={live} active={active&&!panel&&!section} tint={tint} progress={page} back={back} go={go}/>
      </View>}
      {section&&<Workspace live={!!live} section={section} tint={tint} exit={()=>navigate(null)} appearance={()=>open('Appearance')} detailBack={person?()=>inspect(undefined):undefined}>
        {section==='Attendance'?<Calendar live={live} tint={tint} day={attendance} initial={focus} active={active&&!panel}
          requests={requests} update={update} settings={()=>open('Preview settings')} punch={()=>attendance&&open(action(attendance))}/>:
          section==='Team'?<Team live={live} person={person} inspect={inspect} tint={tint} day={attendance} active={active&&!panel}/>:<Pay live={live} tint={tint} active={active&&!panel}/>}
      </Workspace>}
      {live?.notice}
      <Modal visible={!!panel} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
        <View style={s.backdrop}><Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={close}/>
          <View style={{maxHeight:height*.86,width:'100%',maxWidth:540}}>
            <Rise><ScrollView style={[s.sheet,{maxHeight:height*.86}]} contentContainerStyle={{paddingBottom:bottom+12}}>
              <View style={s.row}><Text style={s.heading}>{isPunch?panel+'?':panel}</Text>
                <Tap label="Close" onPress={close}><View style={s.circle}><X size={20} color={ink}/></View></Tap>
              </View>
              {!live&&attendance&&isPunch && <>
                <Text style={[s.body,{marginVertical:15}]}>General shift · 09:00 – 18:00</Text>
                {panel==='Punch Out'&&now()<scheduledEnd&&<Text style={[s.body,{padding:14,borderRadius:16,backgroundColor:soft,marginBottom:12}]}>
                  {span(scheduledEnd-now())} before shift end. Leaving early may affect your attendance.
                </Text>}
                {mobileSite&&<View style={s.item}><Text style={s.body}>{mobileSite.name}</Text><Text style={s.sub}>{mobileSite.radiusMeters} m radius</Text></View>}
                <Text style={[s.body,{marginVertical:12}]}>{issue??'Simulated site check · No GPS or live punch will be sent.'}</Text>
                <Tap label={issue?'Back to attendance':'Confirm demo '+panel} onPress={()=>{
                  if(issue){go('Attendance');return}
                  const at=now()
                  setAttendance(day=>day&&record(day,panel,at))
                  selectDay(1)
                  close()
                }}><View style={[s.confirm,{backgroundColor:accent}]}><Text style={s.body}>{issue?'Back to attendance':'Confirm demo '+panel}</Text></View></Tap>
              </>}
              {!live&&panel==='Preview settings'&&scenarios.map(mode=><Tap key={mode} label={mode} onPress={()=>{
                setAttendance(sampleDay(mode)); selectDay(1); close()
              }}><View style={s.item}><Text style={s.body}>{mode}</Text><ChevronRight size={18} color={ink}/></View></Tap>)}
              {panel==='Appearance' && <><Text style={s.sub}>Swipe the landscape on Home to change scenes.</Text><View style={s.palette}>{palette.map(name=><Tap key={name} selected={tint===name} label={name} style={{width:'50%',paddingHorizontal:3}} onPress={()=>{setTint(name);close();if(!covered)feed.current?.scrollTo({y:0,animated:true})}}>
                <View style={{padding:4,borderRadius:18,borderWidth:1.5,borderColor:tint===name?ink:'transparent'}}>
                  <Swatch tint={name}/>
                  <View style={[s.row,{paddingHorizontal:5,paddingTop:4}]}>
                    <Text style={s.body}>{name}</Text>
                    <View style={{width:20,height:20,borderRadius:10,backgroundColor:tints[name][0],alignItems:'center',justifyContent:'center'}}>{tint===name&&<Check size={13} color={ink}/>}</View>
                  </View>
                  <Text style={[s.sub,{paddingLeft:5}]}>{sceneName[name]}</Text>
                </View>
              </Tap>)}</View></>}
              {sheetRows.map(([title,value],idx)=><View key={idx} style={s.item}><Text style={[s.body,{flexShrink:1}]}>{title}</Text><Text style={s.sub}>{value}</Text></View>)}
              {panel==='Leave'&&!!live?.balances?.length&&<LeaveRequest balances={live.balances} tint={tint} done={()=>{close();live.refresh()}}/>}
              {panel==='More'&&live&&<Tap label="Refresh records" onPress={live.refresh}><View style={s.item}><Text style={s.body}>Refresh records</Text></View></Tap>}
              {panel==='More'&&<Tap label={live?'Sign out':'Employee sign-in'} onPress={()=>{close();signIn()}}><View style={[s.confirm,{backgroundColor:accent}]}><Text style={s.body}>{live?'Sign out':'Employee sign-in'}</Text></View></Tap>}
              {panel==='More' && (['Profile','Appearance','Attendance','Leave','Payslips','Documents'] as const).filter(canShow).map(name=><Tap key={name} label={name} onPress={()=>go(name)}><View style={s.item}><Text style={s.body}>{name}</Text><ChevronRight size={18} color={ink}/></View></Tap>)}
              {!live&&<Text style={[s.sub,{marginTop:16}]}>Preview only · No live HRMS data</Text>}
            </ScrollView></Rise>
          </View>
        </View>
      </Modal>
    </View>
  </View>
}
const s=StyleSheet.create({
  canvas:{flex:1,alignItems:'center',backgroundColor:'#E9E6DE'},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  inline:{flexDirection:'row',alignItems:'center',gap:8},
  circle:{width:44,height:44,borderRadius:24,backgroundColor:'#FFFFFFBA',alignItems:'center',justifyContent:'center'},
  newDot:{position:'absolute',top:11,right:12,width:8,height:8,borderRadius:5,borderWidth:1.2,borderColor:'white',backgroundColor:'#F08040'},
  logo:{width:34,height:34,borderRadius:18,backgroundColor:ink,alignItems:'center',justifyContent:'center'},
  letter:{color:'white',fontFamily:fonts.heavy,fontSize:17,marginRight:3},
  brandDot:{position:'absolute',bottom:7,right:6,width:6,height:6,borderRadius:3},
  brand:{fontSize:17,fontFamily:fonts.heavy,letterSpacing:-.95,color:ink},
  date:{fontSize:13,fontFamily:fonts.medium,color:'#655646',marginBottom:5},
  greeting:{fontSize:34,fontFamily:fonts.regular,lineHeight:41,letterSpacing:-1.9,color:ink},
  name:{fontSize:43,fontFamily:fonts.heavy,lineHeight:50,letterSpacing:-2.4,color:ink},
  action:{width:54,height:54,borderRadius:20,backgroundColor:'white',justifyContent:'center',alignItems:'center',boxShadow:'0 3px 10px rgba(51,41,22,.055)'},
  actionLabel:{fontSize:12,fontFamily:fonts.bold,color:ink,letterSpacing:-.25},
  card:{backgroundColor:'#FFFFFF',borderRadius:25,paddingHorizontal:17,paddingTop:10,paddingBottom:17,boxShadow:'0 4px 16px rgba(50,40,10,.045)'},
  heading:{fontSize:21,fontFamily:fonts.bold,color:ink,letterSpacing:-.9},
  body:{fontFamily:fonts.bold,fontSize:14,color:ink,letterSpacing:-.28},
  sub:{fontSize:12,color:muted,fontFamily:fonts.medium},
  link:{flexDirection:'row',alignItems:'center',gap:6,minHeight:44},
  day:{borderRadius:24,gap:3,marginHorizontal:1,paddingVertical:7,alignItems:'center'},
  number:{color:ink,fontFamily:fonts.heavy,fontSize:16},
  dock:{position:'absolute',backgroundColor:ink,borderRadius:40,padding:7,flexDirection:'row',alignItems:'center',boxShadow:'0 6px 16px rgba(30,27,20,.20)'},
  tab:{height:49,borderRadius:30,gap:2,alignItems:'center',justifyContent:'center'},
  backdrop:{flex:1,backgroundColor:'rgba(25,23,20,.43)',justifyContent:'flex-end',alignItems:'center'},
  sheet:{borderTopLeftRadius:30,borderTopRightRadius:30,backgroundColor:paper,paddingHorizontal:23,paddingTop:16},
  item:{flexDirection:'row',gap:12,alignItems:'center',justifyContent:'space-between',paddingVertical:17,borderBottomWidth:1,borderColor:'#E6E4DF'},
  confirm:{minHeight:52,borderRadius:32,alignItems:'center',justifyContent:'center',marginVertical:6},
  palette:{flexDirection:'row',flexWrap:'wrap',rowGap:2,marginVertical:10},
})

