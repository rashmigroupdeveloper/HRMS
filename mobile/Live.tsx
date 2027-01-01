import { Preferences, askToNotify, clearDeviceUpdates, usePersonal } from './Personal'
import * as duty from './Duty'
import { useEffect, useRef, useState } from 'react'
import {
  Animated,
  AppState,
  Platform,
  Modal,
  ScrollView,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Location from 'expo-location'
import { rpc, type Me } from './hrms'
import { SignIn, restore } from './SignIn'
import { ink, paper,type Tint } from './theme'
import { Tap, Rise, feedback } from './Motion'
import { ui as s } from './Workspace'
import { Sky } from './Sky'
import { FOLD, useGutter, useHomeLayout, useSheet } from './layout'

const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not connect. Please retry.')
function Button({ name, run, color = ink }: { name: string; run: () => void; color?: string }) {
  return (
    <Tap label={name} onPress={run}>
      <View style={[s.button, { backgroundColor: color }]}>
        <Text style={[s.body, { color: color === ink ? 'white' : ink }]}>{name}</Text>
      </View>
    </Tap>
  )
}
const changed = 'Your session changed. Sign in again.'
// The server no longer accepts this sign-in. Anything else (no connection, maintenance) may pass.
const ended = (e: unknown) =>
  (e instanceof Error && e.message === changed) || (!!e && typeof e === 'object' && 'code' in e && e.code === 'UNAUTHORIZED')
// A failed optional read is unavailable, never a request to open the sample store.
async function optional<T>(read: Promise<T>) {
  try { return await read }
  catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'UNAUTHORIZED') throw e
    return undefined
  }
}
async function dashboard(me:Me) {
  const account = await rpc.accounts.me()
  if (!account || account.employeeCode !== me.employeeCode || account.mustChangePassword ||
      account.isFormerEmployee !== me.isFormerEmployee || account.activeRoleId != null)
    throw Error(changed)
  const employeeCode=account.employeeCode
  const active=!account.isFormerEmployee
  const [work,profile,history,balances,applications,slips,documents,waiting]=await Promise.all([
    active ? optional((async()=>{
      const overview=await rpc.attendance.overview()
      const cycle=await rpc.attendance.days.myMonth(overview.currentMonth)
      return {overview,cycle}
    })()) : undefined,
    active ? optional(rpc.employees.getByCode({employeeCode})) : undefined,
    active ? optional(rpc.employees.jobHistory.list({employeeCode})) : undefined,
    active ? optional(rpc.leave.balances.get()) : undefined,
    active ? optional(rpc.leave.applications.mine()) : undefined,
    optional(rpc.payroll.payslips.mine({breakdown:true})),
    optional(rpc.employees.documents.list({employeeCode})),
    active ? optional(rpc.approvals.listToDecide()) : undefined,
  ])
  const paid=balances?.balances.filter(b=>b.available!==null)
  return {me:account,work,profile,history,balances:balances?.balances,applications,slips,documents,waiting,
    leave:paid?.length?paid.reduce((sum,b)=>sum+(b.available??0),0):undefined,
    slip:slips?.find(p=>p.id)?.payMonth}
}
export type LiveData=Awaited<ReturnType<typeof dashboard>> & {
  foreground:boolean;resumeJoining:React.RefObject<null|(()=>Promise<boolean>)>
  refresh:()=>void;button:string|null;ask:()=>void;notice:React.ReactNode
}
export function words(v:string){return v.replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase())}
export function dateText(v:Date){return v.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}
type Shared={Home:React.ComponentType<{live?:LiveData;signIn:()=>void}>}
export function Portal({ preview,Home }: Shared & { preview: () => void }) {
  // undefined while the phone's last sign-in is being checked, null when there is none.
  const [me, setMe] = useState<Me | null>()
  const [notice, tell] = useState('')
  useEffect(() => {
    let current = true
    restore().then((found) => {
      if (!current) return
      setMe(found.me)
      tell(found.problem)
    })
    return () => {
      current = false
    }
  }, [])
  return (
    <View style={{ flex: 1, backgroundColor: paper, overflow: 'hidden' }}>
      {me ? (
        <Preferences key={me.employeeCode} employee={me.employeeCode}>
          <Session
            Home={Home}
            me={me}
            exit={(why = '') => {
              setMe(null)
              tell(why)
              clearDeviceUpdates()
            }}
          />
        </Preferences>
      ) : (
        <SignIn checking={me === undefined} notice={notice} done={setMe} preview={preview} />
      )}
    </View>
  )
}

export function useRead<T>(key: string | null, load: () => Promise<T>) {
  const [state, set] = useState<{ key: string; data?: T; error?: string }>({ key: '' })
  useEffect(() => {
    let current = true
    if(key===null)return
    set({ key })
    load()
      .then((data) => {
        if (current) set({ key, data })
      })
      .catch((e) => {
        if (current) set({ key, error: message(e) })
      })
    return () => {
      current = false
    }
  }, [key])
  return state.key === key ? state : { key, data:undefined,error:undefined }
}
export function Bar({width=90,height=15,dark=false}:{width?:number;height?:number;dark?:boolean}){
  return <View style={{width,height,borderRadius:8,backgroundColor:dark?'#484945':'#E6E5E0'}}/>
}
export function Loading({ error, retry,screen,tint }: { error?: string; retry: () => void;screen:'Home'|'Team'|'Attendance';tint:Tint }) {
  const scroll=useRef(new Animated.Value(0)).current
  const {wide,short,cover,top,gutter,hero,overlap,columns}=useHomeLayout()
  if(error)return <View style={s.card}><Text style={s.body}>{error}</Text><Button name="Retry" run={retry}/></View>
  const home=screen==='Home'
  const week=<View style={[s.card,home&&{minHeight:179,justifyContent:'space-between'}]}>{home?<Text style={s.title}>This week</Text>:<View style={{alignSelf:'center'}}><Bar width={140} height={24}/></View>}
    <View style={s.row}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(name=><View key={name} style={{alignItems:'center',gap:16}}><Text style={s.label}>{name}</Text>{Array.from({length:home?1:5},(_,i)=><Bar key={i} width={22} height={24}/>)}</View>)}</View>
    {home&&<Bar width={135}/>}
  </View>
  if(home)return <View accessibilityLabel="Loading Home">
    <View style={{height:hero,paddingTop:top+5,paddingLeft:gutter.left,paddingRight:gutter.right,overflow:'hidden'}}>
      <Sky tint={tint} scroll={scroll} active/>
      <View style={{height:44,justifyContent:'center'}}><Text style={s.title}>RashmiOne</Text></View>
      {cover?<View style={{paddingTop:5}}><Bar width={170} height={19}/></View>:short?<View style={{height:44,marginTop:-44,marginLeft:172,justifyContent:'center',gap:6}}><Bar width={110} height={12}/><Bar width={190} height={20}/></View>:
        <View style={{gap:15,paddingHorizontal:4,paddingTop:14}}><Bar width={130}/><Bar width={195} height={33}/><Bar width={165} height={43}/></View>}
    </View>
    <View style={[{paddingLeft:gutter.left,paddingRight:gutter.right,marginTop:-overlap,gap:14},wide&&{flexDirection:'row',alignItems:'flex-start',gap:FOLD}]}>
      <View style={[{gap:14},wide&&{width:columns[0]}]}>
        <View style={[s.card,{backgroundColor:ink,minHeight:179}]}><Text style={[s.body,{color:'white'}]}>Attendance</Text>
          <View style={s.row}>{['Punch In','Punch Out'].map(name=><View key={name} style={{flex:1,gap:8}}><Text style={[s.label,{color:paper}]}>{name}</Text><Bar dark height={36}/></View>)}</View></View>
        <View style={[s.card,{minHeight:58,justifyContent:'center'}]}><Bar width={120}/></View>
        <View style={s.row}>{['Leave','Payslips','Attendance','Documents'].map(name=><View key={name} style={{flex:1,alignItems:'center',gap:6}}><Bar width={52} height={52}/><Text style={s.label}>{name}</Text></View>)}</View>
      </View>
      <View style={[{gap:14},wide&&{width:columns[1]}]}>
        {week}
        <View style={s.row}>{['Leave left','Latest pay'].map(label=><View key={label} style={[s.card,{flex:1,minHeight:wide?150:130}]}><Text style={s.body}>{label}</Text><Bar height={25}/><Bar/></View>)}</View>
      </View>
    </View>
  </View>
  return <View accessibilityLabel={'Loading '+screen} style={{gap:14}}>
    {screen==='Team'?<View style={s.card}><Text style={s.title}>Attendance</Text>{[1,2,3,4].map(i=><View key={i} style={[s.row,s.rule]}><Bar width={40} height={40}/><View style={{flex:1,gap:6}}><Bar width={120}/><Bar/></View><Bar width={62}/></View>)}</View>:<>
      <View style={[s.card,{backgroundColor:ink}]}><View style={s.row}><View style={{gap:9}}><Text style={[s.label,{color:paper}]}>Attendance cycle</Text><Bar dark width={150} height={26}/></View><View style={{height:76,width:76,borderWidth:8,borderColor:'#414240',borderRadius:38}}/></View><View style={[s.row,{padding:16,borderRadius:20,backgroundColor:ink}]}>{['Present','On leave','Weekly off'].map(name=><View key={name} style={{alignItems:'center',gap:8}}><Bar dark width={35} height={24}/><Text style={[s.label,{color:paper}]}>{name}</Text></View>)}</View></View>
      {week}
    </>}
  </View>
}

// Coming back after a glance away changes nothing; after a while the records are read again behind the page on screen;
// after a long time the app starts again from Home, so nothing private is left open.
const GLANCE = 30_000
const LONG = 5 * 60_000
function Session({ me, exit, Home }: Shared & { me: Me; exit: (why?: string) => void }) {
  const {tint}=usePersonal()
  const [{ data, problem }, show] = useState<{ data?: Awaited<ReturnType<typeof dashboard>>; problem?: string }>({})
  const latest = useRef(0)
  const left = useRef(0)
  const [active, focus] = useState(true)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [confirm, ask] = useState(false)
  const [paused, pause] = useState(false)
  const punching = useRef(false)
  const resumeJoining=useRef<null|(()=>Promise<boolean>)>(null)
  const [logout, signingOut] = useState(false)
  const { bottom } = useSafeAreaInsets()
  const {top}=useHomeLayout()
  const side=useGutter(480,15,15)
  const sheet=useSheet(540)
  // `quiet` keeps Home, and the page open on it, on screen while the records are read.
  function load(quiet: boolean) {
    const ticket = ++latest.current
    if (!quiet) show({})
    dashboard(me)
      .then((data) => {
        if (ticket !== latest.current) return
        show({ data })
        // The phone's recording follows the server's tracked duty, never while a punch is changing it.
        if (data.work && !punching.current)
          duty.follow(me.employeeCode, data.work.overview.trackedDuty?.session)
            .then((stopped) => ticket === latest.current && pause(stopped))
            .catch((e) => console.warn('Tracked duty not checked', e))
      })
      .catch((e) => {
        if (ticket !== latest.current) return
        if (ended(e)) return exit('Your sign-in has ended. Sign in again.')
        show((old) => (old.data ? old : { problem: message(e) }))
      })
  }
  const refresh = () => {
    load(false)
    ask(false)
  }
  useEffect(() => {
    load(false)
    return () => {
      latest.current++
    }
  }, [])
  useEffect(() => {
    let generation=0
    const sub = AppState.addEventListener('change', async (state) => {
      const ticket=++generation
      if(state!=='active'){
        left.current ||= Date.now()
        focus(false)
        return
      }
      // Android also reports leaving and returning around its own questions (a permission), so a return alone must never
      // reload: the reload could ask again, without end.
      const away=left.current?Date.now()-left.current:0
      // Keep a joining draft mounted behind the privacy screen only while the
      // same editor can still read and change this candidate.
      const resume=resumeJoining.current
      const keep=resume ? await resume().catch(()=>false) : false
      if(ticket!==generation)return
      left.current=0
      if(!busy&&!keep){
        if(resume||away>=LONG)refresh()
        else if(away>=GLANCE)load(true)
      }
      focus(true)
    })
    return () => {generation++;sub.remove()}
  }, [busy])
  const o=data?.work?.overview
  const d = o?.today
  const tracked = o?.trackedDuty
  const direction = tracked?.session ? 'OUT' :
    (o?.mobileSite || tracked) && d?.employed && !d.notTracked && !data?.work?.cycle.locked && !d.outAt && (!d.punchCount || d.inAt)
      ? d.inAt
        ? 'OUT'
        : 'IN'
      : null
  const button = direction === 'IN' ? 'Punch In' : direction === 'OUT' ? 'Punch Out' : null
  async function punch() {
    if (busy || !direction || !confirm) return
    const route = !!tracked
    let recording = false
    punching.current = true
    wait(true)
    fail('')
    ask(false)
    try {
      const permission = await Location.requestForegroundPermissionsAsync()
      if (!permission.granted) throw Error('Location permission is required for a mobile punch.')
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      if (fix.mocked || !fix.coords.accuracy) throw Error('A reliable location could not be obtained.')
      if ((await rpc.accounts.me())?.employeeCode!==me.employeeCode) throw Error('Session changed. Sign in again.')
      const current = await rpc.attendance.overview()
      if (
        (route ? !current.trackedDuty || current.trackedDuty.session?.id !== tracked?.session?.id : !current.mobileSite) ||
        current.today.date.getTime() !== d?.date.getTime() ||
        current.today.punchCount !== d.punchCount ||
        current.today.inAt!==d.inAt || current.today.outAt!==d.outAt || current.today.notTracked
      )
        throw Error('Attendance changed. Check the updated times first.')
      const reading = {
        direction,
        latitude: fix.coords.latitude,
        longitude: fix.coords.longitude,
        accuracyMeters: fix.coords.accuracy,
        capturedAt: new Date(fix.timestamp),
      } as const
      if (!route) await rpc.attendance.punches.mobile(reading)
      else {
        if (direction === 'IN') {
          // Android shows the recording notification only when allowed; a refusal does not stop the duty.
          await askToNotify().catch(() => false)
          await duty.begin(me.employeeCode)
          recording = true
        }
        const { session } = await rpc.attendance.tracking.punch(reading)
        recording = false
        if (session) duty.started(session)
        // The punch out is saved: a problem while stopping must not read as a refused punch.
        else await duty.finish().catch((e) => console.warn('Route not finished', e))
      }
      feedback(true)
    } catch (e) {
      if (recording) await duty.cancel()
      fail(message(e))
    } finally {
      punching.current = false
      wait(false)
      refresh()
    }
  }
  async function resume() {
    if (busy || !tracked?.session) return
    pause(false)
    try {
      await duty.resume(me.employeeCode, tracked.session)
    } catch (e) {
      fail(message(e))
    }
  }
  async function leave() {
    if (busy) return
    signingOut(true)
    fail('')
    try {
      // Sent while this sign-in still counts; signing in again offers to go on recording.
      await duty.finish().catch((e) => console.warn('Route not finished', e))
      await rpc.accounts.logout()
      exit()
    } catch (e) {
      if (typeof e === 'object' && e && 'code' in e && e.code === 'UNAUTHORIZED') exit()
      else {
        fail('Sign-out not confirmed. Check your connection and retry.')
        signingOut(false)
      }
    }
  }
  const notice=<>
    {(busy||!!error)&&<View style={[s.card,{position:'absolute',bottom:bottom+75,left:side.left,right:side.right}]}><Text style={s.body}>{busy?'Checking location…':error}</Text>{!busy&&<Button name="Dismiss" run={()=>fail('')}/>}</View>}
    {paused&&!busy&&!error&&!confirm&&tracked?.session&&<View style={[s.card,{position:'absolute',bottom:bottom+75,left:side.left,right:side.right}]}><Text style={s.title}>Route recording is paused</Text><Text style={s.body}>You are on tracked duty, but this phone is not recording your route.</Text><Button name="Resume recording" run={resume}/><Button name="Not now" color={paper} run={()=>pause(false)}/></View>}
    {confirm&&button&&<Modal transparent animationType="fade" onRequestClose={()=>ask(false)}>
    <View style={{flex:1,backgroundColor:'#15161365',justifyContent:'flex-end',alignItems:'center',paddingBottom:bottom+12,...sheet.side}}>
    <ScrollView style={{width:'100%',maxWidth:540,flexGrow:0,maxHeight:sheet.tallest-bottom-12}} contentContainerStyle={s.card}><Text style={s.title}>{tracked?(direction==='IN'?'Start tracked duty?':'End tracked duty?'):`${button} at ${o?.mobileSite?.name}?`}</Text>
      <Text style={s.body}>{!tracked?'This shares your location and records a real punch if accepted.':direction==='IN'?
        'From Punch In to Punch Out, RashmiOne collects your location to record your duty route, even when the app is closed or not in use. A notification or location sign shows while it records.':
        'This records a real punch with your location, and stops recording your route.'}</Text>
      {tracked&&direction==='IN'&&<Text style={s.label}>HR, your reporting managers and you may see the route. It is deleted after 90 days. Recording stops when you punch out, or 16 hours after Punch In. Signing out pauses it.</Text>}
      <Button name={'Confirm '+button} run={punch}/><Button name="Cancel" color={paper} run={()=>ask(false)}/></ScrollView></View></Modal>}
  </>
  return <>
    {data?<Home signIn={leave} live={{...data,foreground:active,resumeJoining,refresh,button:busy||confirm?null:button,ask:()=>{fail('');ask(true)},notice}}/>:
      <View style={[{gap:14},!!problem&&{paddingTop:top+16,paddingLeft:side.left,paddingRight:side.right}]}><Loading screen="Home" tint={tint} error={problem} retry={refresh}/>{!!problem&&<Button name="Sign out" run={leave}/>}</View>}
      {(!active || logout) && (
        <View
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: paper,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Text style={s.title}>RashmiOne</Text>
        </View>
      )}
    </>
}
