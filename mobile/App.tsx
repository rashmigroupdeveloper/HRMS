import {MorePass,BalanceArt} from './Portals'
import {Brief,Toolbox,type Task} from './Brief'
import {Controls,useDay,usePersonal,Preferences} from './Personal'
import { Dock, type Destination } from './Dock'
import { useLink } from './Links'
import { RoleDesk } from './Roles'
import {Shortcuts, defaults, isMain} from "./Shortcuts"
import {Services,available,ServicePage,type Service} from './Services'
import { InboxPage, Review, Waiting } from './Approvals'
import { DocumentSheet, Documents, type Sheet } from './Documents'
import { useLayoutEffect, useCallback, useEffect, useRef, useState } from 'react'
import { useWarmWallet } from './WalletSound'
import { Animated, AppState, Image, Modal, PanResponder, Platform, RefreshControl, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold } from '@expo-google-fonts/manrope'
import { ArrowUpRight, Bell, BookOpen, ChevronRight, Clock3, LayoutGrid, Palette, X } from 'lucide-react-native'
import { fonts, ink, muted, paper, tints } from './theme'
import { Appearance, palette } from './Appearance'
import { Sky, useFold } from './Sky'
import { isPaired, useHomeLayout, useSheet } from './layout'
import { MotionProvider, useReduced, type Origin, feedback, touchSize, useScrub,recedeStyle, Rise, Tap, usePush } from './Motion'
import { Calendar,calendarEntry,attendanceMarks,type Requests } from './Calendar'
import { Pay } from './Pay'
import { Member, Team, TeamToday, type Person } from './Team'
import { Workspace,ui, type Section } from './Workspace'
import { LeaveRequest, type ExampleLeave } from './LeaveRequest'
import { Portal,type LiveData } from './Live'
import { Shift,PunchTimes } from './Shift'
import { Profile } from './Profile'
import { action, blocked, punchSummary, record, sampleDay, sampleNow, scenarios, scheduledEnd, span, time } from './attendance'

function isTab(name:Section|null): name is Exclude<Destination,'Home'> {
  return name==='Team'||name==='Inbox'||name==='More'
}
// The sample calendar, punch timer and balances are device-local, not HRMS records.
// Keep a single continuous scrub track when it fits. Narrow panes get two independent tracks.
function WeekRow({ start, count, day, pick, children }: {
  start: number
  count: number
  day: number
  pick: (index: number) => void
  children: React.ReactNode
}) {
  const selected = day - start
  const { width, position, bind, dragging } = useScrub(count, selected, (index) => pick(start + index))
  const { tint } = usePersonal()
  const slot = width / count
  return (
    <View {...bind} style={[s.row, { minHeight: touchSize, ...(Platform.OS === 'web' && { touchAction: 'pan-y' as const }) }]}>
      {width > 0 && (dragging || (selected >= 0 && selected < count)) && (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', top: 0, bottom: 0, left: 1, width: slot - 2, borderRadius: 28,
          backgroundColor: tints[tint][0], transform: [{ translateX: Animated.multiply(position, slot) }],
        }} />
      )}
      {children}
    </View>
  )
}

const days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const records = ['09:02 – 18:12','09:08 · In progress','09:00 – 18:00','09:00 – 18:00','09:00 – 18:00','09:00 – 18:00','Weekly off']
type Panel = 'Preferences'|'Search'|'Help centre'|'Plan a break'|'Punch In' | 'Punch Out' | 'Preview settings' | 'Appearance'

export default function App(){
  const [demo,preview]=useState(false)
  const [ready,error] = useFonts({Manrope_500Medium,Manrope_600SemiBold,Manrope_700Bold,Manrope_800ExtraBold})
  if (!ready && !error) return <View style={{flex:1,backgroundColor:paper}}/>
  return <SafeAreaProvider><MotionProvider><StatusBar style="dark"/>{demo?<Preferences><Home signIn={()=>preview(false)}/></Preferences>:<Portal Home={Home} preview={()=>preview(true)}/>}</MotionProvider></SafeAreaProvider>
}

function Home({signIn,live}:{signIn:()=>void;live?:LiveData}){
  const reduced=useReduced()
  const frame=useRef<React.ComponentRef<typeof View>>(null)
  const widgets=useRef<Record<string,React.ComponentRef<typeof View>|null>>({})
  const [source,setSource]=useState<Origin>()
  const {choices,tint,setTint,pins:savedPins,savePins}=usePersonal()
  useWarmWallet()
  const briefing=useDay(live)
  const [task,intent]=useState<Task>()
  const work=live?.work
  const former=live?.me.isFormerEmployee
  const today=work?.overview.today
  const index=today?(today.date.getUTCDay()+6)%7:live?(new Date().getUTCDay()+6)%7:1
  const week=days.map((_,i)=>new Date((today?.date.getTime()??(live?Date.now():Date.UTC(2026,11,15)))+(i-index)*86400000))
  const results=week.map(d=>work?.cycle.days.find(v=>v.date.getTime()===d.getTime()))
  const marks=results.map((row,i)=>row?calendarEntry(row,week[i].getTime(),week[index].getTime()):undefined)
  const dayName=(i:number)=>{const record=marks[i];return record?.status==='Half day'?record.halves?.join(' / '):record?.status}

  const hours=new Date().getHours()
  const {width,height,fontScale}=useWindowDimensions()
  const insets=useSafeAreaInsets()
  const scroll=useRef(new Animated.Value(0)).current
  const feed=useRef<React.ComponentRef<typeof ScrollView>>(null)
  const [accent,soft]=tints[tint]
  const [panel,open]=useState<Panel|null>(null)
  const [day,pick]=useState(index)
  const [desk,setDesk]=useState(false)
  const deskMotion=usePush()
  const openDesk=()=>{transition.current++;setDesk(true)}
  const exitDesk=(visited:boolean,home:boolean)=>{
    setDesk(false)
    if(home || visited){stageMotion.stop();navigate(null);stage.setValue(0);setSource(undefined);setReturning(false);openService(undefined)}
    if(live&&visited)live.refresh()
  }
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
    setReturning(false)
    stage.setValue(0)
    navigate(null)
    setRequest(undefined)
    setDoc(undefined)
    setProfile(true)
  }
  useLayoutEffect(()=>{if(profile)profileMotion.play(1)},[profile,profileMotion])
  const [section,navigate]=useState<Section|null>(null)
  const [request,setRequest]=useState<{id:number;label:string}>()
  const [doc,setDoc]=useState<Sheet>()
  const [held,hold]=useState(false)
  const [stamp,restamp]=useState(0)
  const [notice,setNotice]=useState('')
  const lockReview=useCallback((v:boolean)=>hold(v),[])
  const transition=useRef(0)
  const offsets=useRef<Partial<Record<Section,number>>>({})
  const [retap,scrollToTop]=useState(0)
  const [returning,setReturning]=useState(false)
  const closeSection=useCallback(()=>{
    transition.current++
    setReturning(true)
    stageMotion.play(0,()=>{setReturning(false);navigate(null);openService(undefined);inspect(undefined);setRequest(undefined);setDoc(undefined);setSource(undefined)},!source&&isTab(section))
  },[stageMotion,section,source])
  const [examples,addExample]=useState<ExampleLeave[]>([{name:'Casual leave',period:'18 Dec 2026',status:'Pending'}])
  const [requests,update]=useState<Requests>({})
  const pins=[...new Set([...savedPins,...defaults,'Holidays' as const])].filter(n=>available(n,live)).slice(0,4)
  const [editingHome,editHome]=useState(false)
  const [service,openService]=useState<Service>()
  const [person,inspect]=useState<Person>()
  const [focus,setFocus]=useState(15)
  const covered=profile||!!section||desk
  // A page sliding away may still offer its next item; only the page on screen may open one.
  const onScreen=useRef(section)
  onScreen.current=section
  const drag=useRef(new Animated.Value(0)).current
  // A browser still reports a click after a swipe.
  const swiped=useRef(0)
  const swipe=PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>Math.abs(g.dx)>10&&Math.abs(g.dx)>Math.abs(g.dy)*1.7,
    onPanResponderMove:(_,g)=>!reduced&&drag.setValue(Math.max(-18,Math.min(18,g.dx*.16))),
    onPanResponderRelease:(_,g)=>{
      swiped.current=Date.now()
      if(Math.abs(g.dx)>52 || (Math.abs(g.vx)>.56 && Math.abs(g.dx)>20)){
        feedback()
        setTint(t=>palette[(palette.indexOf(t)+(g.dx<0?1:-1)+palette.length)%palette.length])
      }
      Animated.spring(drag,{toValue:0,stiffness:225,damping:21,useNativeDriver:true}).start()
    },
    onPanResponderTerminate:()=>drag.setValue(0),
  })
  // A simulated Tuesday, 15 December 2026, starting at 11:32:08. No real time punches.
  const [origin]=useState(Date.now)
  const now=useCallback(()=>sampleNow+Math.floor((Date.now()-origin)/1000),[origin])
  useEffect(()=>{
    const listener=AppState.addEventListener('change',s=>{setActive(s==='active')})
    return ()=>listener.remove()
  },[])
  const close=()=>open(null)
  // Measure on touch so scrolling, safe areas and the centred tablet frame are accounted for.
  const expand=(key:string,target:Section,date?:number,direct?:Service)=>{
    const view=widgets.current[key], parent=frame.current
    const ticket=++transition.current
    const enter=(start?:Origin)=>{
      if(ticket!==transition.current)return
      go(target,start)
      if(direct)openService(direct)
      if(date!==undefined)setFocus(date)
    }
    if(!view||!parent)return enter()
    // The two measurements are independent. Start them in the same frame.
    let rect:number[]|undefined,container:number[]|undefined
    const ready=()=>{
      if(!rect||!container)return
      const [left,top,w,h]=container,[x,y,width,height]=rect
      if(!w||!h||!width||!height)return enter()
      enter({x:x-left+(width-w)/2,y:y-top+(height-h)/2,width:width/w,height:height/h,shortcut:pins.find(name=>name===key)})
    }
    parent.measureInWindow((...box)=>{container=box;ready()})
    view.measureInWindow((...box)=>{rect=box;ready()})
  }
  const go=(target:Panel|'Profile'|Section,start?:Origin)=>{
    transition.current++
    intent(undefined)
    editHome(false)
    if(!canShow(target))return
    if(target==='Profile'){showProfile();return}
    if(target==='More'||target==='Attendance'||target==='Payslips'||target==='Team'||target==='Inbox'||target==='Leave'||target==='Documents'){
      setSource(start)
      if(target==='Inbox')markRead(true)
      setReturning(false)
      if(section===target){
        if(returning)stageMotion.play(1,undefined,true)
        else scrollToTop(n=>n+1)
        return
      }
      setRequest(undefined)
      setDoc(undefined)
      setFocus(today?.date.getTime()??15)
      open(null)
      inspect(undefined)
      navigate(target)
      if(!section||returning)stageMotion.play(1,undefined,!start&&isTab(target))
      return
    }
    open(target)
  }
  function run(task:Task){
    close()
    go(task.page)
    intent(task)
    if(task.service)openService(task.service)
  }
  // A tap on a home-screen widget. An open HR form or a review being decided stays as it is.
  useLink(place=>{
    if(desk||held||former)return
    run(place==='holidays'?{page:'More',service:'Holidays'}:place==='fix'?{page:'Attendance',review:true}:
      {page:({attendance:'Attendance',leave:'Leave',inbox:'Inbox'} as const)[place]})
  })
  const summary=!former&&<Brief day={briefing} run={run} live={live} tint={tint}/>
  const {wide,short,cover,rail,top,gutter,hero,overlap,columns,end,laptop}=useHomeLayout()
  const weekSpace=(wide?columns[1]:columns[0])-34
  const needed=7*Math.max(touchSize,Math.ceil(38*fontScale))
  const splitWeek=weekSpace+34<needed
  const weekBleed=splitWeek?0:Math.max(0,(needed-weekSpace)/2)
  const smallBalance=(wide?columns[1]:columns[0])<380
  const weekRows=splitWeek?[[0,4],[4,3]]:[[0,7]]
  const sheet=useSheet(540)
  const split=wide&&isPaired(section)
  const {fold,held:standing,toggle}=useFold(wide&&!short)
  const bookLabel=standing?'Open landscape fully':'Stand landscape up as a book'
  const turnBook=()=>{feedback();toggle()}
  const bottom=Math.max(insets.bottom,14)
  const first=attendance?.first,mobileSite=attendance?.mobileSite
  const canShow=(name:string)=>!live || (former ? ['Home','More','Documents','Payslips','Appearance'].includes(name) :
    name==='Attendance'?!!work:true)
  const hasDesk=!former&&(!live||live.me.availableRoles.length>0)
  const [demoDone,finishDemo]=useState(false)
  const selectTab=(name:Destination)=>{
    if(name!=='Home')return go(name)
    transition.current++
    if(section&&!returning)closeSection()
    else feed.current?.scrollTo({y:0,animated:!reduced})
  }
  const isPunch=panel==='Punch In'||panel==='Punch Out'
  const issue=attendance && blocked(attendance)
  return <View style={s.canvas}>
    <View ref={frame} collapsable={false} style={{width:'100%',flex:1,backgroundColor:paper,overflow:'hidden'}}>
    <Animated.View pointerEvents={desk?'none':'auto'} accessibilityElementsHidden={desk} importantForAccessibility={desk?'no-hide-descendants':'auto'}
      style={{flex:1,transform:reduced?[]:[{scale:deskMotion.progress.interpolate({inputRange:[0,1],outputRange:[1,.934]})}]}}>
      <Animated.View style={[{flex:1},reduced?null:source&&!profile?{transform:[{scale:stage.interpolate({inputRange:[0,1],outputRange:[1,.955]})}]}:recedeStyle(profile?page:stage)]}
        pointerEvents={covered?'none':'auto'} accessibilityElementsHidden={covered} importantForAccessibility={covered?'no-hide-descendants':'auto'}>
      <Animated.ScrollView refreshControl={live?<RefreshControl refreshing={false} onRefresh={live.refresh}/>:undefined} ref={feed} showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="never"
        scrollEventThrottle={16} onScroll={Animated.event([{nativeEvent:{contentOffset:{y:scroll}}}],{useNativeDriver:Platform.OS!=='web'})}
        contentContainerStyle={{paddingBottom:bottom+(rail?20:104)}}>
        <View style={{height:hero,backgroundColor:soft,overflow:'hidden'}}>
          <Sky tint={tint} active={active && !panel && !covered} scroll={scroll} drag={drag} fold={fold}/>
          <View {...swipe.panHandlers} style={[StyleSheet.absoluteFill,{top:top+52,...(Platform.OS==='web'&&{touchAction:'pan-y' as const})}]}>
            <Pressable disabled={short} accessible={!wide} accessibilityRole="button" accessibilityLabel={bookLabel} onPress={()=>{if(Date.now()-swiped.current>300)turnBook()}} style={{flex:1}}/>
          </View>
          <View style={[s.row,{zIndex:2,paddingTop:top+5,paddingLeft:gutter.left,paddingRight:gutter.right}]}>
            <Pressable disabled={!hasDesk} accessibilityRole={hasDesk?'button':undefined} accessibilityLabel={hasDesk?'Choose workspace':'RashmiOne'} onPress={()=>{feedback();openDesk()}} style={[s.inline,{minHeight:touchSize,flexShrink:1}]}>
              <Image source={require('./app-icon.png')} style={s.logo} accessible={false} />
              <Text style={[s.brand,{flexShrink:1}]} numberOfLines={1} adjustsFontSizeToFit>RashmiOne</Text>
              {hasDesk&&width>=365&&<ChevronRight size={15} color={ink} style={{transform:[{rotate:'90deg'}]}}/>}
            </Pressable>
            <View style={[s.inline,width<360&&{gap:4}]}>
              {wide&&!short&&<Tap label={bookLabel} selected={standing} onPress={turnBook}><View style={[s.circle,standing&&{backgroundColor:accent}]}>
                <BookOpen size={20} color={ink} strokeWidth={1.8}/>
              </View></Tap>}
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
          <Animated.View pointerEvents="none" style={{opacity:fold.interpolate({inputRange:[0,.5,.85,1],outputRange:[wide||laptop?1:0,wide||laptop?1:0,1,1]})}}><Rise>{cover?<View style={{marginLeft:gutter.left+3,marginRight:gutter.right,marginTop:4}}>
            <Text style={s.inlineGreeting} numberOfLines={1} adjustsFontSizeToFit>{!live||hours<12?'Good morning, ':hours<17?'Good afternoon, ':'Good evening, '}{live?live.me.name.trim().split(/\s+/)[0]:'Anoop'}</Text>
          </View>:<View style={short?{height:44,marginTop:-44,marginLeft:gutter.left+172,marginRight:gutter.right+168,justifyContent:'center'}:{paddingLeft:gutter.left,paddingRight:wide?Math.max(gutter.right,width-gutter.left-(width<780?204:244)):gutter.right,marginTop:wide?(hero-top<350?5:17):hero<280?5:11,alignItems:'flex-start'}}>
            <Text numberOfLines={1} style={[s.date,short&&{marginBottom:0}]}>{week[index].toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})}</Text>
            <View style={short&&{flexDirection:'row',alignItems:'center',gap:6}}><Text numberOfLines={1} adjustsFontSizeToFit style={[s.greeting,(width<365||hero<290||(wide&&width<780))&&{fontSize:28,lineHeight:34},short&&s.inlineGreeting]}>{!live||hours<12?'Good morning,':hours<17?'Good afternoon,':'Good evening,'}</Text>
            <Text style={[s.name,(width<365||hero<290||(wide&&width<780))&&{fontSize:36,lineHeight:42},short&&[s.inlineGreeting,{flexShrink:1}]]} numberOfLines={1} adjustsFontSizeToFit>{live?live.me.name.trim().split(/\s+/)[0]:'Anoop'}</Text></View>
          </View>}</Rise></Animated.View>
        </View>
        <View style={[{paddingLeft:gutter.left,paddingRight:gutter.right,marginTop:-overlap},wide&&{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',paddingRight:0}]}>
          <View style={wide&&{width:columns[0]}}>
          <Rise delay={70}><View collapsable={false} ref={v=>{widgets.current.today=v}}>{live?today?<><PunchTimes plan={today.shiftHours&&today.employed&&!today.notTracked?{from:today.shiftHours.startsAt.getTime(),to:today.shiftHours.endsAt.getTime(),start:today.shiftHours.start,end:today.shiftHours.end}:undefined} active={active&&!covered&&!panel} accent={accent} title={work?.cycle.locked?'Day locked':today.notTracked?'Not tracked':today.status==='MISSED_PUNCH'?'Missing punch':work?.overview.trackedDuty?(work.overview.trackedDuty.session?'On tracked duty':'Tracked duty'):work?.overview.mobileSite?.name??'Attendance'} start={today.inAt} end={today.outAt} button={live.button} punch={live.ask} details={()=>expand('today','Attendance')}/></>:former?null:<View style={s.card}><Text style={s.body}>Attendance unavailable</Text><Tap label="Retry" onPress={live.refresh}><Text style={s.body}>Retry</Text></Tap></View>:attendance&&<Shift origin={origin} accent={accent} active={active&&!covered&&!panel} day={attendance}
            details={()=>expand('today','Attendance')} punch={()=>open(action(attendance))}/>}</View></Rise>
          {choices.brief&&summary}
          <Rise delay={90}><View style={{marginTop:14,marginBottom:wide&&choices.brief?0:14}}>
            <Shortcuts names={pins} tint={tint} measure={(key,v)=>{widgets.current[key]=v}} open={name=>{
              if(isMain(name))expand(name,name)
              else expand(name,'More',undefined,name)
            }}/>
          </View></Rise>
          {!choices.brief&&summary}
          </View>
          <View style={wide&&{width:columns[1],marginRight:end}}>
          {(!live||work)&&<Rise delay={120}><View collapsable={false} ref={v=>{widgets.current.week=v}} style={[s.card,splitWeek&&{paddingTop:4,paddingBottom:7},wide&&{minHeight:179+(touchSize-44)*2,justifyContent:'space-between'}]}>
            <View style={[s.row,{flexWrap:'wrap'}]}>
              <Text style={s.heading}>This week</Text>
              <Tap label="Open attendance" onPress={()=>expand('week','Attendance',live?week[day].getTime():14+day)}><View style={s.link}><Text style={s.sub}>{week[0].getUTCDate()} – {week[6].toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}</Text><ArrowUpRight size={16} color={ink}/></View></Tap>
            </View>
            <View style={{marginVertical:splitWeek?0:6,marginHorizontal:-weekBleed}}>
              {weekRows.map(([start,count])=><WeekRow key={start} start={start} count={count} day={day} pick={pick}>
                {Array.from({length:count},(_,n)=>{
                  const i=start+n
                  return <Tap key={days[i]} selected={day===i} label={week[i].toLocaleDateString('en-GB',{dateStyle:'full',timeZone:'UTC'})+(live?' · '+(dayName(i)??'Outside cycle'):'')} onPress={()=>pick(i)} style={{flex:1}}>
                <View style={[s.day,splitWeek&&{paddingVertical:1,gap:0,minHeight:touchSize,justifyContent:'center'}]}>
                  <Text style={[s.sub,day===i&&{color:ink}]}>{days[i]}</Text>
                  <Text style={[s.number,i===6 && day!==i && {color:muted}]}>{week[i].getUTCDate()}</Text>
                  {live?attendanceMarks(marks[i]?.halves??[marks[i]?.status??'Scheduled',marks[i]?.status??'Scheduled']):<View style={{width:5,height:5,borderRadius:3,backgroundColor:i===0||(i===1&&first)?'#397155':i===4?'#D07F2C':'transparent'}}/>}
                </View></Tap>
                })}
              </WeekRow>)}
            </View>
            <Rise key={day}><View style={[s.row,{borderTopWidth:1,borderColor:'#EEEDE7',paddingTop:splitWeek?3:10,flexWrap:'wrap',gap:6}]}>
              <View style={[s.inline,{maxWidth:'100%'}]}><Clock3 size={16} color={muted}/><Text style={[s.body,{flexShrink:1}]}>{live?(results[day]?(results[day]?.inAt??'—')+' – '+(results[day]?.outAt??'—'):'Outside cycle'):day===1?punchSummary(attendance!):records[day]}</Text></View>
              <Text style={[s.sub,{flexShrink:1,textAlign:'right'}]}>{live?dayName(day):['Present','Today','General shift','General shift','Leave pending','General shift','Sunday'][day]}</Text>
            </View></Rise>
          </View></Rise>
          }
          <Rise delay={155}><View style={[s.row,{gap:12,marginTop:14}]}>
            {(['Leave','Payslips'] as const).map((title,i)=>canShow(title)&&<Tap label={title+' summary'} key={title} style={{flex:1}} onPress={()=>expand(title+' summary',title)}>
              <Animated.View collapsable={false} ref={v=>{widgets.current[title+' summary']=v}} style={[s.card,{backgroundColor:i?ink:soft,padding:smallBalance?13:17,paddingBottom:smallBalance?40:17,gap:7,overflow:'hidden',minHeight:wide?150+(touchSize-44):smallBalance?136:114}]}>
                <BalanceArt compact={smallBalance} tint={tint} active={active&&!covered&&!panel} pay={!!i}/>
                <View style={s.row}><Text style={[s.body,{color:i?accent:ink}]}>{i?'Latest pay':'Leave left'}</Text><ArrowUpRight size={17} color={i?accent:ink}/></View>
                <Text numberOfLines={1} adjustsFontSizeToFit style={[s.heading,{color:i?paper:ink}]}>{choices.private?'••••':live?(i?live.slip?.toLocaleDateString('en-GB',{month:'long',timeZone:'UTC'})??'—':live.leave==null?'—':live.leave+' days'):i?'November':'15 days'}</Text>
                <Text style={[s.sub,{maxWidth:smallBalance?'100%':'65%',color:i?paper:muted}]}>{choices.private?'Tap to view':live?(i?'Released payslips':'View balances'):i?'Payslip ready':examples.length+' pending'}</Text>
              </Animated.View>
            </Tap>)}
          </View></Rise>
          </View>
        </View>
        <View style={{paddingLeft:gutter.left,paddingRight:end,marginTop:14,gap:10,flexDirection:wide?'row':'column',justifyContent:'space-between'}}>
          {!former&&<Tap style={wide?{width:columns[0]}:undefined} label="Edit Home shortcuts" onPress={()=>{offsets.current.More=0;go('More');editHome(true)}}><View style={[s.row,s.setting]}>
            <View style={s.inline}><LayoutGrid size={18} color={ink}/><Text style={s.body}>Edit Home shortcuts</Text></View>
            <ChevronRight color={ink} size={17}/>
          </View></Tap>}
          <Tap style={wide?{width:columns[1]}:undefined} label="Choose colour tint" onPress={()=>go('Appearance')}><View style={[s.row,s.setting]}>
            <View style={s.inline}><Palette color={ink} size={18}/><Text style={s.body}>Colour tint</Text></View>
            <View style={s.inline}><Animated.View style={{width:16,height:16,borderRadius:8,backgroundColor:accent}}/><Text style={s.sub}>{tint}</Text><ChevronRight color={ink} size={16}/></View>
          </View></Tap>
        </View>
        <Text style={[s.sub,{textAlign:'center',marginTop:14,paddingLeft:gutter.left,paddingRight:end}]}>{live?live.me.employeeCode:'RashmiOne preview · Sample records only'}</Text>
      </Animated.ScrollView>
      </Animated.View>
      {profile && <Animated.View style={[StyleSheet.absoluteFill,recedeStyle(stage)]} pointerEvents={section?'none':'auto'} accessibilityElementsHidden={!!section} importantForAccessibility={section?'no-hide-descendants':'auto'}>
        <Profile career={task?.career} live={live} active={active&&!panel&&!section} tint={tint} progress={page} back={back} go={go} covered={!!section} stop={profileMotion.stop} claim={profileMotion.claim}/>
      </Animated.View>}
      {section&&<Workspace offsets={offsets.current} retap={retap} live={!!live} section={section} tint={tint} exit={closeSection} appearance={()=>open('Appearance')} motion={stageMotion} origin={source} locked={held}
        coverKey={service??(person?person.code??person.name:null)??(request?'approval-'+request.id:null)??(doc?'doc-'+doc.key:null)}
        coverTitle={service??person?.name??request?.label??doc?.title}
        onCoverClose={()=>{if(held)return;if(section==="More"&&source?.shortcut&&service){closeSection();return}intent(undefined);openService(undefined);inspect(undefined);setRequest(undefined);setDoc(undefined)}}
        idle={section==='Team'&&(!live||!!work?.overview.teamSize)?<TeamToday live={live} tint={tint} inspect={inspect}/>:section==='Inbox'?<Waiting live={live} tint={tint} open={(id,label)=>{setNotice('');setRequest({id,label})}}/>:section==='More'&&!former?<Toolbox mode="Plan a break" day={briefing} run={run} live={live} tint={tint}/>:undefined}
        active={active&&!panel&&!desk} cover={service?<ServicePage device={task?.device} key={service} name={service} live={live} tint={tint} active={active&&!panel}/>:person?<Member key={person.code??person.name} live={live} person={person} tint={tint} day={attendance} active={active&&!panel}/>:request?<Review key={request.id} id={request.id} live={live} tint={tint} onLock={lockReview} saved={(action)=>{
          if(!live)finishDemo(true)
          setNotice((live?'':'Sample · ')+{Approve:'Approval recorded',Reject:'Request rejected','Send back':'Sent back for changes'}[action])
          restamp(n=>n+1)
          setRequest(undefined)
        }}/>:doc?<DocumentSheet key={doc.key} live={live} item={doc} tint={tint}/>:null}>
        {section==='Attendance'?<Calendar review={task?.review} live={live} tint={tint} day={attendance} initial={focus} active={active&&!panel}
          requests={requests} update={update} settings={()=>open('Preview settings')} punch={()=>attendance&&open(action(attendance))}/>:
          section==='Inbox'?<InboxPage live={live} tint={tint} active={active&&!panel} done={demoDone} stamp={stamp} notice={notice} selected={split?request?.id:undefined} onOpen={(id,label,next)=>{if(onScreen.current!=='Inbox')return;if(!next)setNotice('');setDoc(undefined);setRequest({id,label})}}/>:
          section==='More'?<>
            <MorePass tint={tint} active={active&&!panel&&!desk&&!service} name={live?live.me.name:'Anoop Pratap Singh'} code={live?live.me.employeeCode:'Sample account'} former={!!former} roles={hasDesk?(live?.me.availableRoles.length??1):0} open={go} switchRole={openDesk}/>
            {former?<Shortcuts names={pins} tint={tint} open={n=>{if(isMain(n))go(n)}}/>:<Services key={editingHome?'edit':'normal'} live={live} tint={tint} pins={pins} save={savePins} initialEdit={editingHome} open={name=>isMain(name)?go(name):openService(name)}/>}
            {live&&<Tap label="Refresh records" onPress={live.refresh}><View style={ui.button}><Text style={s.body}>Refresh records</Text></View></Tap>}
            <Tap label={live?'Sign out':'Employee sign-in'} onPress={signIn}><View style={[ui.button,{backgroundColor:ink}]}><Text style={[ui.body,{color:'white'}]}>{live?'Sign out':'Employee sign-in'}</Text></View></Tap>
          </>:section==='Team'?live&&!work?.overview.teamSize?<View style={ui.card}><Text style={ui.title}>{work?'No reporting employees':'Team unavailable'}</Text><Text style={ui.body}>{work?'Your direct and indirect reports will appear here.':'Refresh records from More to try again.'}</Text></View>:<Team selected={split?person:undefined} live={live} inspect={inspect} tint={tint} active={active&&!panel}/>:section==='Payslips'?<Pay initial={task?.month} loans={former?undefined:()=>openService('Loans')} live={live} tint={tint} active={active&&!panel&&!service}/>:section==='Documents'?<Documents selected={split?doc?.key:undefined} live={live} tint={tint} active={active&&!panel} onOpen={(item)=>{if(onScreen.current!=='Documents')return;setRequest(undefined);setDoc(item)}}/>:<LeaveRequest range={task} live={live} tint={tint} active={active&&!panel} examples={examples} add={entry=>addExample(old=>[entry,...old])} ideas={use=><Toolbox mode="Plan a break" day={briefing} run={use} live={live} tint={tint}/>}/>}
      </Workspace>}
      {!profile&&(split||!person&&!service&&!request&&!doc)&&(!section||isTab(section))&&<View pointerEvents={held?'none':'box-none'} style={StyleSheet.absoluteFill}>
      {!rail&&<View pointerEvents="none" style={{position:'absolute',bottom:0,width:'100%',height:bottom+66}}>
        <Svg width="100%" height="100%">
          <Defs><LinearGradient id="dock-fade" x2="0%" y2="100%">
            <Stop stopColor={paper} stopOpacity={0}/><Stop offset="56%" stopColor={paper}/>
          </LinearGradient></Defs>
          <Rect width="100%" height="100%" fill="url(#dock-fade)"/>
        </Svg>
      </View>}
      <Dock rail={rail} active={returning?'Home':section??'Home'} former={!!former} select={selectTab} accent={accent} bottom={bottom} gutter={gutter}/>
      </View>}
    </Animated.View>
      {live?.notice}
      {panel==='Appearance'&&<Appearance tint={tint} close={close} apply={name=>{
        setTint(name);close()
        if(!covered)feed.current?.scrollTo({y:0,animated:!reduced})
      }}/>}
      <Modal visible={!!panel&&panel!=='Appearance'} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
        <View style={[s.backdrop,sheet.side]}><Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={close}/>
          <View style={{maxHeight:Math.min(height*.86,sheet.tallest),width:'100%',maxWidth:540}}>
            <Rise><ScrollView keyboardShouldPersistTaps="handled" style={[s.sheet,{maxHeight:Math.min(height*.86,sheet.tallest)}]} contentContainerStyle={{paddingBottom:bottom+12}}>
              <View style={s.row}><Text style={s.heading}>{isPunch?panel+'?':panel}</Text>
                <Tap label="Close" onPress={close}><View style={s.circle}><X size={20} color={ink}/></View></Tap>
              </View>
              {panel==='Preferences'&&<Controls live={live} error={briefing.error} tint={tint} appearance={()=>open('Appearance')} edit={()=>{close();offsets.current.More=0;go('More');editHome(true)}}/>}
              {(panel==='Search'||panel==='Help centre'||panel==='Plan a break')&&<Toolbox mode={panel} key={panel} day={briefing} run={run} live={live} tint={tint}/>}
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
                  pick(1)
                  close()
                }}><View style={[s.confirm,{backgroundColor:accent}]}><Text style={s.body}>{issue?'Back to attendance':'Confirm demo '+panel}</Text></View></Tap>
              </>}
              {!live&&panel==='Preview settings'&&scenarios.map(mode=><Tap key={mode} label={mode} onPress={()=>{
                setAttendance(sampleDay(mode)); pick(1); close()
              }}><View style={s.item}><Text style={s.body}>{mode}</Text><ChevronRight size={18} color={ink}/></View></Tap>)}
            </ScrollView></Rise>
          </View>
        </View>
      </Modal>
    </View>
    {desk&&!former&&<RoleDesk tint={tint} live={live} motion={deskMotion} exit={exitDesk}/>}
  </View>
}
const s=StyleSheet.create({
  canvas:{flex:1,alignItems:'center',backgroundColor:'#E9E6DE'},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  inline:{flexDirection:'row',alignItems:'center',gap:8},
  circle:{width:touchSize,height:touchSize,borderRadius:24,backgroundColor:'#FFFFFFBA',alignItems:'center',justifyContent:'center'},
  newDot:{position:'absolute',top:11,right:12,width:8,height:8,borderRadius:5,borderWidth:1.2,borderColor:'white',backgroundColor:'#F08040'},
  logo:{width:34,height:34,borderRadius:9},
  brand:{fontSize:17,fontFamily:fonts.heavy,letterSpacing:-.95,color:ink},
  date:{fontSize:13,fontFamily:fonts.medium,color:'#655646',marginBottom:5},
  greeting:{fontSize:34,fontFamily:fonts.regular,lineHeight:41,letterSpacing:-1.9,color:ink},
  name:{fontSize:43,fontFamily:fonts.heavy,lineHeight:50,letterSpacing:-2.4,color:ink},
  inlineGreeting:{fontSize:20,lineHeight:26,letterSpacing:-.8},
  card:{backgroundColor:'#FFFFFF',borderRadius:25,paddingHorizontal:17,paddingTop:10,paddingBottom:17,boxShadow:'0 4px 16px rgba(50,40,10,.045)'},
  heading:{fontSize:21,fontFamily:fonts.bold,color:ink,letterSpacing:-.9},
  body:{fontFamily:fonts.bold,fontSize:14,color:ink,letterSpacing:-.28},
  sub:{fontSize:12,color:muted,fontFamily:fonts.medium},
  link:{flexDirection:'row',alignItems:'center',gap:6,minHeight:touchSize},
  setting:{paddingHorizontal:16,minHeight:52,backgroundColor:'white',borderRadius:22},
  day:{borderRadius:24,gap:3,marginHorizontal:1,paddingVertical:7,alignItems:'center'},
  number:{color:ink,fontFamily:fonts.heavy,fontSize:16},
  backdrop:{flex:1,backgroundColor:'rgba(25,23,20,.43)',justifyContent:'flex-end',alignItems:'center'},
  sheet:{borderTopLeftRadius:30,borderTopRightRadius:30,backgroundColor:paper,paddingHorizontal:23,paddingTop:16},
  item:{flexDirection:'row',gap:12,alignItems:'center',justifyContent:'space-between',paddingVertical:17,borderBottomWidth:1,borderColor:'#E6E4DF'},
  confirm:{minHeight:52,borderRadius:32,alignItems:'center',justifyContent:'center',marginVertical:6},
})

