import { Preferences, clearDeviceUpdates, usePersonal } from './Personal'
import { useEffect, useRef, useState } from 'react'
import {
  Animated,
  AppState,
  KeyboardAvoidingView, Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Location from 'expo-location'
import { login, openWeb, rpc, configured, type Me } from './hrms'
import { ink, paper, tints,type Tint } from './theme'
import { Tap, Rise, feedback } from './Motion'
import { ui as s } from './Workspace'
import { Sky } from './Sky'
import { FOLD, useGutter, useHomeLayout } from './layout'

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
    throw Error('Your session changed. Sign in again.')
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
  useEffect(()=>{clearDeviceUpdates()},[])
  const [me, setMe] = useState<Me>()
  const [name, identify] = useState('')
  const [password, secret] = useState('')
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [online, connect] = useState('Checking HRMS…')
  const { top, bottom } = useSafeAreaInsets()
  const side = useGutter(504, 18, 18)
  const scroll = useRef(new Animated.Value(0)).current
  useEffect(() => {
    let current = true
    if (configured)
      rpc.health
        .check()
        .then(() => {
          if (current) connect('HRMS connected')
        })
        .catch(() => {
          if (current) connect('HRMS unavailable')
        })
    else connect('Server URL required')
    return () => {
      current = false
    }
  }, [])
  async function enter() {
    if (busy) return
    if (!name.trim() || !password) return fail('Enter your employee code or work email and password.')
    wait(true)
    fail('')
    try {
      setMe(await login(name, password))
      identify('')
    } catch (e) {
      fail(message(e))
    } finally {
      secret('')
      wait(false)
    }
  }
  return (
      <View style={{ flex: 1, backgroundColor: paper, overflow: 'hidden' }}>
        {me ? (
          <Preferences key={me.employeeCode} employee={me.employeeCode}><Session Home={Home} me={me} exit={() => setMe(undefined)} /></Preferences>
        ) : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: bottom + 24 }}>
              <View style={{ height: top + 277, paddingTop: Math.max(top, 16) + 16, paddingHorizontal: side + 6 }}>
                <Sky active tint="Marigold" scroll={scroll} />
                <Text style={s.title}>RashmiOne</Text>
                <Text style={[s.big, { marginTop: 15 }]}>Welcome back</Text>
              </View>
              <View style={[s.card, { marginHorizontal: side, marginTop: -45, padding: 21 }]}>
                <Text style={s.title}>Employee sign-in</Text>
                <Text style={s.label}>{online}</Text>
                <TextInput
                  editable={!busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Employee code"
                  autoComplete="username"
                  style={s.field}
                  placeholder="Employee code or work email"
                  value={name}
                  onChangeText={identify}
                />
                <TextInput
                  editable={!busy}
                  secureTextEntry
                  autoComplete="current-password"
                  accessibilityLabel="Password"
                  style={s.field}
                  value={password}
                  placeholder="Password"
                  onChangeText={secret}
                  onSubmitEditing={enter}
                />
                {!!error && <Text style={[s.body, { color: '#943B2B' }]}>{error}</Text>}
                <Tap label="Forgot password" onPress={()=>openWeb('/forgot-password')}><View style={s.button}><Text style={s.body}>Forgot password? ↗</Text></View></Tap>
                <Button name={busy ? 'Signing in…' : 'Sign in'} run={enter} />
              </View>
              {!busy && (
                <View style={{ paddingVertical: 18, paddingHorizontal: side }}>
                  <Button name="Explore sample data" color={tints.Marigold[1]} run={preview} />
                </View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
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
  const {wide,short,top,gutter,hero,overlap,columns}=useHomeLayout()
  if(error)return <View style={s.card}><Text style={s.body}>{error}</Text><Button name="Retry" run={retry}/></View>
  const home=screen==='Home'
  const week=<View style={s.card}>{home?<Text style={s.title}>This week</Text>:<View style={{alignSelf:'center'}}><Bar width={140} height={24}/></View>}
    <View style={s.row}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(name=><View key={name} style={{alignItems:'center',gap:16}}><Text style={s.label}>{name}</Text>{Array.from({length:home?1:5},(_,i)=><Bar key={i} width={22} height={24}/>)}</View>)}</View>
    {home&&<Bar width={135}/>}
  </View>
  if(home)return <View accessibilityLabel="Loading Home">
    <View style={{height:hero,paddingTop:top+5,paddingHorizontal:gutter,overflow:'hidden'}}>
      <Sky tint={tint} scroll={scroll} active/>
      <View style={{height:44,justifyContent:'center'}}><Text style={s.title}>RashmiOne</Text></View>
      {short?<View style={{height:44,marginTop:-44,marginLeft:172,justifyContent:'center',gap:6}}><Bar width={110} height={12}/><Bar width={190} height={20}/></View>:
        <View style={{gap:15,paddingHorizontal:4,paddingTop:14}}><Bar width={130}/><Bar width={195} height={33}/><Bar width={165} height={43}/></View>}
    </View>
    <View style={[{paddingHorizontal:gutter,marginTop:-overlap,gap:14},wide&&{flexDirection:'row',alignItems:'flex-start',gap:FOLD}]}>
      <View style={[{gap:14},wide&&{width:columns[0]}]}>
        <View style={[s.card,{backgroundColor:ink}]}><Text style={[s.body,{color:'white'}]}>Attendance</Text>
          <View style={s.row}>{['Punch In','Punch Out'].map(name=><View key={name} style={{flex:1,gap:8}}><Text style={[s.label,{color:paper}]}>{name}</Text><Bar dark height={36}/></View>)}</View></View>
        <View style={s.row}>{['Leave','Payslips','Attendance','Documents'].map(name=><View key={name} style={{flex:1,alignItems:'center',gap:6}}><Bar width={52} height={52}/><Text style={s.label}>{name}</Text></View>)}</View>
      </View>
      <View style={[{gap:14},wide&&{width:columns[1]}]}>
        {week}
        <View style={s.row}>{['Leave left','Latest pay'].map(label=><View key={label} style={[s.card,{flex:1}]}><Text style={s.body}>{label}</Text><Bar height={25}/><Bar/></View>)}</View>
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

function Session({ me, exit, Home }: Shared & { me: Me; exit: () => void }) {
  const {tint}=usePersonal()
  const [rev, bump] = useState(0)
  const [active, focus] = useState(true)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [confirm, ask] = useState(false)
  const resumeJoining=useRef<null|(()=>Promise<boolean>)>(null)
  const [logout, signingOut] = useState(false)
  const { bottom } = useSafeAreaInsets()
  const {top}=useHomeLayout()
  const side=useGutter(480,15,15)
  const refresh = () => {
    bump((n) => n + 1)
    ask(false)
  }
  useEffect(() => {
    let generation=0
    const sub = AppState.addEventListener('change', async (state) => {
      const ticket=++generation
      if(state!=='active'){focus(false);return}
      // Keep a joining draft mounted behind the privacy screen only while the
      // same editor can still read and change this candidate.
      const resume=resumeJoining.current
      const keep=resume ? await resume().catch(()=>false) : false
      if(ticket!==generation)return
      if(!busy&&!keep)refresh()
      focus(true)
    })
    return () => {generation++;sub.remove()}
  }, [busy])
  const { data, error: problem } = useRead(String(rev),()=>dashboard(me))
  useEffect(()=>{if(problem)clearDeviceUpdates()},[problem])
  const o=data?.work?.overview
  const d = o?.today
  const direction =
    o?.mobileSite && d?.employed && !d.notTracked && !data?.work?.cycle.locked && !d.outAt && (!d.punchCount || d.inAt)
      ? d.inAt
        ? 'OUT'
        : 'IN'
      : null
  const button = direction === 'IN' ? 'Punch In' : direction === 'OUT' ? 'Punch Out' : null
  async function punch() {
    if (busy || !direction || !confirm) return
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
        !current.mobileSite ||
        current.today.date.getTime() !== d?.date.getTime() ||
        current.today.punchCount !== d.punchCount ||
        current.today.inAt!==d.inAt || current.today.outAt!==d.outAt || current.today.notTracked
      )
        throw Error('Attendance changed. Check the updated times first.')
      await rpc.attendance.punches.mobile({
        direction,
        latitude: fix.coords.latitude,
        longitude: fix.coords.longitude,
        accuracyMeters: fix.coords.accuracy,
        capturedAt: new Date(fix.timestamp),
      })
      feedback(true)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
      refresh()
    }
  }
  async function leave() {
    if (busy) return
    signingOut(true)
    fail('')
    try {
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
    {(busy||!!error)&&<View style={[s.card,{position:'absolute',bottom:bottom+75,left:side,right:side}]}><Text style={s.body}>{busy?'Checking location…':error}</Text>{!busy&&<Button name="Dismiss" run={()=>fail('')}/>}</View>}
    {confirm&&button&&<Modal transparent animationType="fade" onRequestClose={()=>ask(false)}>
    <View style={{flex:1,backgroundColor:'#15161365',justifyContent:'flex-end',alignItems:'center',paddingBottom:bottom+12}}>
    <View style={[s.card,{width:'100%',maxWidth:540}]}><Text style={s.title}>{button} at {o?.mobileSite?.name}?</Text>
      <Text style={s.body}>This shares your location and records a real punch if accepted.</Text>
      <Button name={'Confirm '+button} run={punch}/><Button name="Cancel" color={paper} run={()=>ask(false)}/></View></View></Modal>}
  </>
  return <>
    {data?<Home signIn={leave} live={{...data,foreground:active,resumeJoining,refresh,button:busy||confirm?null:button,ask:()=>{fail('');ask(true)},notice}}/>:
      <View style={[{gap:14},!!problem&&{paddingTop:top+16,paddingHorizontal:side}]}><Loading screen="Home" tint={tint} error={problem} retry={refresh}/>{!!problem&&<Button name="Sign out" run={leave}/>}</View>}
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
