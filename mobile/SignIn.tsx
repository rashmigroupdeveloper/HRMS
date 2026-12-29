import { useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react'
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Eye, EyeOff } from 'lucide-react-native'
import { configured, login, openWeb, rpc, type Me } from './hrms'
import { FOLD, useGutter, useWide } from './layout'
import { Rise, Tap } from './Motion'
import { Sky } from './Sky'
import { ink, muted } from './theme'
import { ui as s } from './Workspace'

type Input = ComponentRef<typeof TextInput>
const offline = 'Could not reach HRMS. Check your connection and try again.'
const coded = (e: unknown) => (e && typeof e === 'object' && 'code' in e ? e.code : undefined)

// The phone keeps the session of the last sign-in, so Android closing the app does not mean signing in again. The server
// decides whether it still counts. A slow answer never keeps anyone from the form.
export async function restore(): Promise<{ me: Me | null; problem: string }> {
  if (!configured) return { me: null, problem: 'This app has no HRMS server set.' }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), 5000)))
  try {
    const me = await Promise.race([rpc.accounts.me(), late])
    return { me: me && !me.mustChangePassword ? me : null, problem: '' }
  } catch (e) {
    return { me: null, problem: coded(e) === 'UNAUTHORIZED' ? '' : offline }
  } finally {
    clearTimeout(timer)
  }
}

function Field({ name, input, end, ...props }: TextInputProps & { name: string; input?: Ref<Input>; end?: ReactNode }) {
  const [focused, focus] = useState(false)
  return (
    <View style={{ gap: 6 }}>
      <Text style={[s.label, { fontSize: 13, color: ink }]}>{name}</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 52,
          borderRadius: 17,
          borderWidth: 1.5,
          borderColor: focused ? ink : '#A3A199',
          backgroundColor: 'white',
        }}
      >
        <TextInput
          ref={input}
          accessibilityLabel={name}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={muted}
          onFocus={() => focus(true)}
          onBlur={() => focus(false)}
          style={[
            s.field,
            { flex: 1, minWidth: 0, minHeight: 49, backgroundColor: 'transparent', fontSize: 16 },
            Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
          ]}
          {...props}
        />
        {end}
      </View>
    </View>
  )
}

export function SignIn({ checking, notice, done, preview }: {
  checking: boolean
  notice: string
  done: (me: Me) => void
  preview: () => void
}) {
  const [name, identify] = useState('')
  const [password, secret] = useState('')
  const [shown, reveal] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState<string>()
  // What is left above the keyboard, not the whole screen.
  const [height, measure] = useState(0)
  const { top, bottom, right } = useSafeAreaInsets()
  const { wide } = useWide()
  const side = useGutter(480, 12, 14)
  const scroll = useRef(new Animated.Value(0)).current
  const second = useRef<Input>(null)
  const problem = error ?? notice
  const low = height > 0 && height < 560

  async function enter() {
    if (busy) return
    if (!name.trim() || !password) return fail('Enter your employee code or work email, and your password.')
    wait(true)
    fail('')
    try {
      done(await login(name, password))
    } catch (e) {
      // A server's refusal says why. Without one, the request never arrived.
      fail(coded(e) || !(e instanceof TypeError) ? (e as Error).message : offline)
      wait(false)
    }
  }

  const form = (
    <View style={{ gap: low ? 12 : 16 }}>
      {!!problem && (
        <View accessibilityLiveRegion="polite" style={{ backgroundColor: '#FBEAE5', borderRadius: 15, padding: 13 }}>
          <Text style={[s.body, { color: '#8A3324', lineHeight: 20 }]}>{problem}</Text>
        </View>
      )}
      <Field
        name="Employee code or work email"
        editable={!busy}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => second.current?.focus()}
        value={name}
        onChangeText={identify}
      />
      <Field
        name="Password"
        input={second}
        editable={!busy}
        secureTextEntry={!shown}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={enter}
        value={password}
        onChangeText={secret}
        end={
          <Tap label={shown ? 'Hide password' : 'Show password'} onPress={() => reveal(!shown)}>
            <View style={{ width: 50, height: 49, alignItems: 'center', justifyContent: 'center' }}>
              {shown ? <EyeOff size={20} color={ink} /> : <Eye size={20} color={ink} />}
            </View>
          </Tap>
        }
      />
      <Tap label="Sign in" disabled={busy} onPress={enter} style={{ marginTop: 4 }}>
        <View style={[s.button, { minHeight: 54, borderRadius: 27, backgroundColor: ink }]}>
          {busy && <ActivityIndicator size="small" color="white" />}
          <Text style={[s.body, { fontSize: 16, color: 'white' }]}>{busy ? 'Signing in…' : 'Sign in'}</Text>
        </View>
      </Tap>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginVertical: -6 }}>
        {(
          [
            ['Forgot password?', () => openWeb('/forgot-password')],
            ['Try sample data', preview],
          ] as const
        ).map(([label, run]) => (
          <Tap key={label} label={label} disabled={busy} onPress={run}>
            <View style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
              <Text style={s.body}>{label}</Text>
            </View>
          </Tap>
        ))}
      </View>
    </View>
  )
  const brand = (
    <>
      <Text style={s.title}>RashmiOne</Text>
      {!low && <Text style={[s.big, { marginTop: 10, fontSize: 34, lineHeight: 41 }]}>{checking ? 'Opening…' : 'Welcome back'}</Text>}
    </>
  )
  const page = (children: ReactNode) => (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={{ flex: 1 }} onLayout={(e) => measure(e.nativeEvent.layout.height)}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          {children}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  )
  // An unfolded phone or a tablet: the landscape on one half, the form on the other, nothing across the hinge.
  if (wide)
    return (
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ width: '50%', overflow: 'hidden', paddingTop: Math.max(top, 16) + 16, paddingHorizontal: 26 }}>
          <Sky active tint="Marigold" scroll={scroll} />
          {brand}
        </View>
        <View style={{ width: '50%' }}>
          {!checking &&
            page(
              <View
                style={{
                  flexGrow: 1,
                  justifyContent: 'center',
                  paddingTop: top + 20,
                  paddingBottom: bottom + 20,
                  paddingLeft: FOLD,
                  paddingRight: FOLD + right,
                }}
              >
                <View style={{ width: '100%', maxWidth: 420, alignSelf: 'center', gap: 20 }}>
                  <Text style={[s.big, { fontSize: 26 }]}>Sign in</Text>
                  {form}
                </View>
              </View>,
            )}
        </View>
      </View>
    )
  // A phone: the form stands at the bottom, near the thumb, and the landscape takes what is left.
  return page(
    <>
      <View
        style={{
          flexGrow: 1,
          minHeight: low ? top + 62 : top + 210,
          marginBottom: checking ? 0 : -34,
          paddingTop: Math.max(top, 10) + (low ? 6 : 22),
          paddingLeft: side.left + 10,
          paddingRight: side.right + 10,
          overflow: 'hidden',
        }}
      >
        <Sky active tint="Marigold" scroll={scroll} />
        {brand}
      </View>
      {!checking && (
        <View style={{ paddingLeft: side.left, paddingRight: side.right, paddingBottom: bottom + 14, marginTop: low ? 20 : 0 }}>
          <Rise>
            <View style={[s.card, { padding: 20, borderRadius: 30 }]}>{form}</View>
          </Rise>
        </View>
      )}
    </>,
  )
}
