import {Services,ServicePage,type Service} from './Services'
import { InboxPage } from './Approvals'
import { useLayoutEffect, useCallback, useEffect, useRef, useState } from 'react'
import { Animated, AppState, Modal, PanResponder, Platform, RefreshControl, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope'
import { ArrowUpRight, Bell, CalendarDays, ChevronRight, Clock3, FileText, House, Inbox, LayoutGrid, Palette, Palmtree, Users, Wallet, X } from 'lucide-react-native'
import { fonts, ink, muted, paper, tints, type Tint } from './theme'
import { Appearance, palette } from './Appearance'
import { Sky } from './Sky'
import { feedback, PageSwap,recedeStyle, Rise, Tap, usePush } from './Motion'
import { Calendar, type Requests } from './Calendar'
import { Pay } from './Pay'
import { Member, Team, type Person } from './Team'
import { Workspace, Panorama,Segments,ui, type Section } from './Workspace'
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
const days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const records = ['09:02 – 18:12','09:08 · In progress','09:00 – 18:00','09:00 – 18:00','09:00 – 18:00','09:00 – 18:00','Weekly off']
const entries = {
  Leave:[['Earned leave','8 days'],['Casual leave','3 days'],['Sick leave','4 days']],
  Documents:[['Appointment letter','Verified'],['Identity documents','Verified'],['Bank details','Verified']],

} as const
type Panel = 'Punch In' | 'Punch Out' | 'Preview settings' | 'Appearance'

type RecordPage=keyof typeof entries
type RecordItem={title:string;value:string;detail?:string}

function Records({section,live,tint,active}:{section:RecordPage;live?:LiveData;tint:Tint;active:boolean}){
  const [tab,change]=useState(0)
  const [accent,soft,,,deep]=tints[tint]
  const leave=section==='Leave'
  const Icon=leave?Palmtree:FileText
  const labels=leave?['Balances','Applications']:['My documents']
  const first:RecordItem[]|undefined=!live?
    entries[section].map(([title,value])=>({title,value})):
    leave?live.balances?.map(b=>({title:b.leaveType.name,value:b.available===null?'Unpaid':b.available+' days'})):
    live.documents?.filter(d=>!d.isDeleted).map(d=>({title:words(d.type),value:d.locked?'Restricted':words(d.verificationStatus)}))
  const second:RecordItem[]|undefined=!live?[{title:'Casual leave',detail:'18 Dec',value:'Pending'}]:
    live.applications?.map(r=>({title:r.leaveType.name,detail:dateText(r.fromDate)+' – '+dateText(r.toDate),value:words(r.status)}))
  const rows=tab?second:first
  const count=first?.length
  const headline=leave?(live?live.leave==null?'—':live.leave+' days':'15 days'):count===1?'1 file':count+' files'
  return <>
    <View style={[ui.card,{backgroundColor:soft,overflow:'hidden',gap:6}]}>
      <Panorama tint={tint} active={active}/>
      <View style={[ui.inline,{gap:8}]}><Icon color={deep} size={17}/><Text style={[ui.label,{color:deep}]}>{leave?'Leave left':'My documents'}</Text></View>
      <Text style={[ui.big,{width:'66%'}]} numberOfLines={1} adjustsFontSizeToFit>{first?headline:'Unavailable'}</Text>
    </View>
    {labels.length>1&&<Segments items={labels} index={tab} select={change} tint={tint}/>}
    <PageSwap page={tab}>
      <View style={ui.card}>
        <View style={ui.row}><Text style={ui.title}>{leave?(tab?'Leave history':'Available days'):'Document status'}</Text><Text style={ui.label}>{rows?.length??'—'}</Text></View>
        {!rows?.length&&<Text style={ui.body}>{rows?'No records yet.':'Records unavailable. Refresh from More.'}</Text>}
        {rows?.map(({title,value,detail},i)=><View key={i} style={[ui.rule,{gap:6,paddingVertical:10}]}>
          <View style={ui.row}>
            <View style={[ui.round,{backgroundColor:soft,width:36,height:36}]}><Icon size={17} color={deep}/></View>
            <Text style={[ui.body,{flex:1}]}>{title}</Text>
            <View style={{borderRadius:16,paddingHorizontal:10,paddingVertical:6,backgroundColor:value==='Pending'?accent:paper}}><Text style={[ui.label,{color:ink}]}>{value}</Text></View>
          </View>
          {!!detail&&<Text style={[ui.body,{marginLeft:42,lineHeight:21}]}>{detail}</Text>}
        </View>)}
      </View>
    </PageSwap>
    {leave&&!!live?.balances?.length&&<LeaveRequest balances={live.balances} tint={tint} done={live.refresh}/>}
  </>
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
  const profileMotion=usePush()
  const stageMotion=usePush()
  const page=profileMotion.progress
  const stage=stageMotion.progress
  const back=useCallback(()=>{
    profileMotion.play(0,()=>setProfile(false))
  },[profileMotion])
  function showProfile(){
    open(null)
    stageMotion.stop()
    stage.setValue(0)
    navigate(null)
    setProfile(true)
  }
  useLayoutEffect(()=>{if(profile)profileMotion.play(1)},[profile,profileMotion])
  const [section,navigate]=useState<Section|null>(null)
  const closeSection=useCallback(()=>{
    stageMotion.play(0,()=>{navigate(null);inspect(undefined)})
  },[stageMotion])
  const [requests,update]=useState<Requests>({})
  const [service,openService]=useState<Service>()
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
    if(target==='More'||target==='Attendance'||target==='Payslips'||target==='Team'||target==='Inbox'||target==='Leave'||target==='Documents'){
      if(target==='Inbox')markRead(true)
      if(section===target)return
      setFocus(today?.date.getTime()??15)
      open(null)
      inspect(undefined)
      stageMotion.stop()
      stage.setValue(section?1:0)
      navigate(target)
      if(!section)stageMotion.play(1)
      return
    }
    open(target)
  }
  const top=Math.max(insets.top,16)
  const bottom=Math.max(insets.bottom,14)
  const gutter=width<360?13:19
  const first=attendance?.first,mobileSite=attendance?.mobileSite
  const canShow=(name:string)=>!live || (former ? ['Home','More','Documents','Payslips','Appearance'].includes(name) :
    name==='Attendance'?!!work:true)
  const visibleTabs=tabs.filter(([name])=>canShow(name))
  const selected=visibleTabs.findIndex(([name])=>name===(section??'Home'))
  const [dockWidth,measureDock]=useState(0)
  const slot=Math.max(0,dockWidth-14)/visibleTabs.length
  const marker=useRef(new Animated.Value(0)).current

  const [demoDone,finishDemo]=useState(false)
  useLayoutEffect(()=>{
    if(selected>=0)Animated.spring(marker,{toValue:selected,stiffness:270,damping:25,useNativeDriver:true}).start()
  },[marker,selected])
  const isPunch=panel==='Punch In'||panel==='Punch Out'
  const issue=attendance && blocked(attendance)
  return <View style={s.canvas}>
    <View style={{width:'100%',maxWidth:540,flex:1,backgroundColor:paper,overflow:'hidden',marginLeft:insets.left,marginRight:insets.right}}>
      <Animated.View style={[{flex:1},recedeStyle(profile?page:stage)]}
        pointerEvents={covered?'none':'auto'} accessibilityElementsHidden={covered} importantForAccessibility={covered?'no-hide-descendants':'auto'}>
      <Animated.ScrollView refreshControl={live?<RefreshControl refreshing={false} onRefresh={live.refresh}/>:undefined} ref={feed} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never"
        scrollEventThrottle={16} onScroll={Animated.event([{nativeEvent:{contentOffset:{y:scroll}}}],{useNativeDriver:Platform.OS!=='web'})}
        contentContainerStyle={{paddingBottom:bottom+104}}>
        <View style={{height:top+296,backgroundColor:soft,overflow:'hidden'}}>
          <Animated.View style={[StyleSheet.absoluteFill,{transform:[{translateX:drag},{scale:drag.interpolate({inputRange:[-18,0,18],outputRange:[1.11,1,1.11]})}]}]}>
            <Sky tint={tint} active={active && !panel && !covered} scroll={scroll}/>
          </Animated.View>
          <View {...swipe.panHandlers} style={[StyleSheet.absoluteFill,{top:top+52}]}/>
          <View style={[s.row,{zIndex:2,paddingTop:top+5,paddingHorizontal:gutter}]}>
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
              {!former&&<Pressable accessibilityRole="button" accessibilityLabel="My profile and appearance"
                style={({pressed})=>[s.circle,{backgroundColor:ink,opacity:pressed ? 0.76 : 1}]}
                hitSlop={4} onPress={()=>{feedback();go('Profile')}}>
                <Text pointerEvents="none" accessible={false} style={{fontFamily:fonts.bold,fontSize:14,color:accent}}>
                  {live?live.me.name.trim().split(/\s+/).slice(0,2).map(v=>v[0]).join(''):'AS'}
                </Text>
              </Pressable>}
            </View>
          </View>
          <View pointerEvents="none"><Rise><View style={{paddingHorizontal:gutter+4,marginTop:11,alignItems:'flex-start'}}>
            <Text style={s.date}>{week[index].toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})}</Text>
            <Text style={[s.greeting,width<365&&{fontSize:28,lineHeight:34}]}>{!live||hours<12?'Good morning,':hours<17?'Good afternoon,':'Good evening,'}</Text>
            <Text style={[s.name,width<365&&{fontSize:36,lineHeight:42}]} numberOfLines={1} adjustsFontSizeToFit>{live?live.me.name.trim().split(/\s+/)[0]:'Anoop'}</Text>
          </View></Rise></View>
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
              <Tap label="Open attendance" onPress={()=>{go('Attendance');setFocus(live?week[day].getTime():14+day)}}><View style={s.link}><Text style={s.sub}>{week[0].getUTCDate()} – {week[6].toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}</Text><ArrowUpRight size={16} color={ink}/></View></Tap>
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
      </Animated.View>
      {profile && <Animated.View style={[StyleSheet.absoluteFill,recedeStyle(stage)]} pointerEvents={section?'none':'auto'} accessibilityElementsHidden={!!section} importantForAccessibility={section?'no-hide-descendants':'auto'}>
        <Profile live={live} active={active&&!panel&&!section} tint={tint} progress={page} back={back} go={go} covered={!!section} stop={profileMotion.stop} claim={profileMotion.claim}/>
      </Animated.View>}
      {section&&<Workspace live={!!live} section={section} tint={tint} exit={closeSection} appearance={()=>open('Appearance')} motion={stageMotion}
        coverKey={service??(person?person.code??person.name:null)} coverTitle={service??person?.name} onCoverClose={()=>{openService(undefined);inspect(undefined)}}
        cover={service?<ServicePage key={service} name={service} live={live} tint={tint} active={active&&!panel}/>:person?<Member live={live} person={person} tint={tint} day={attendance} active={active&&!panel}/>:null}>
        {section==='Attendance'?<Calendar live={live} tint={tint} day={attendance} initial={focus} active={active&&!panel}
          requests={requests} update={update} settings={()=>open('Preview settings')} punch={()=>attendance&&open(action(attendance))}/>:
          section==='Inbox'?<InboxPage live={live} tint={tint} active={active&&!panel} done={demoDone} finish={()=>finishDemo(true)}/>:
          section==='More'?<>
            <View style={[ui.card,{backgroundColor:soft,overflow:'hidden'}]}>
              <Panorama tint={tint} active={active&&!panel}/>
              <Text style={ui.label}>{live?live.me.employeeCode:'Sample account'}</Text>
              <Text style={[ui.title,{width:'65%'}]}>{live?live.me.name:'Anoop Pratap Singh'}</Text>
            </View>
            <View style={[ui.card,{gap:0,paddingVertical:4}]}>
              {([['Profile',Users],...actions,['Appearance',Palette]] as const).filter(([name])=>canShow(name)).map(([name,Icon])=><Tap key={name} label={name} onPress={()=>go(name)}><View style={s.item}><Icon size={19} color={ink}/><Text style={[ui.body,{flex:1}]}>{name}</Text><ChevronRight size={16} color={muted}/></View></Tap>)}
              {live&&<Tap label="Refresh records" onPress={live.refresh}><View style={s.item}><Text style={ui.body}>Refresh records</Text></View></Tap>}
            </View>
            {!former&&<Services live={live} tint={tint} open={openService}/>}
            <Tap label={live?'Sign out':'Employee sign-in'} onPress={signIn}><View style={[ui.button,{backgroundColor:ink}]}><Text style={[ui.body,{color:'white'}]}>{live?'Sign out':'Employee sign-in'}</Text></View></Tap>
          </>:section==='Team'?live&&!work?.overview.teamSize?<View style={ui.card}><Text style={ui.title}>{work?'No reporting employees':'Team unavailable'}</Text><Text style={ui.body}>{work?'Your direct and indirect reports will appear here.':'Refresh records from More to try again.'}</Text></View>:<Team live={live} inspect={inspect} tint={tint} active={active&&!panel}/>:section==='Payslips'?<Pay live={live} tint={tint} active={active&&!panel}/>:<Records live={live} tint={tint} active={active&&!panel} section={section}/>}
      </Workspace>}
      {!profile&&!person&&!service&&selected>=0&&<>
      <View pointerEvents="none" style={{position:'absolute',bottom:0,width:'100%',height:bottom+66}}>
        <Svg width="100%" height="100%">
          <Defs><LinearGradient id="dock-fade" x2="0%" y2="100%">
            <Stop stopColor={paper} stopOpacity={0}/><Stop offset="56%" stopColor={paper}/>
          </LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#dock-fade)"/>
        </Svg>
      </View>
      <View onLayout={e=>measureDock(e.nativeEvent.layout.width)} style={[s.dock,{bottom,left:gutter,right:gutter}]}>
        <Animated.View pointerEvents="none" style={{position:'absolute',left:7,top:7,height:49,width:slot,borderRadius:28,backgroundColor:accent,transform:[{translateX:Animated.multiply(marker,slot)}]}}/>
        {visibleTabs.map(([label,Icon],i)=><Tap key={label} selected={selected===i} style={{flex:1}} label={label} onPress={()=>label==='Home'?section?closeSection():feed.current?.scrollTo({y:0,animated:true}):go(label)}>
          <View style={s.tab}>
            <Icon color={selected===i?ink:'white'} size={19} strokeWidth={1.8}/>
            <Text style={{color:selected===i?ink:'white',fontFamily:fonts.bold,fontSize:12}}>{label}</Text>
          </View>
        </Tap>)}
      </View></>}
      {live?.notice}
      {panel==='Appearance'&&<Appearance tint={tint} close={close} apply={name=>{
        setTint(name);close()
        if(!covered)feed.current?.scrollTo({y:0,animated:true})
      }}/>}
      <Modal visible={!!panel&&panel!=='Appearance'} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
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
})

