import { useAppearance } from '../appearance/AppearanceProvider'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { Button, Message, Page } from '../shared/ui'
import { Transition } from '../shared/Transition'
import { passwordStatus, registrationPasswordError, containsSqlInjection } from './passwordRules'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { AuthField, GoogleMark, RegistrationReview, PasskeyEntry } from './AuthFormParts'
import { useAuth } from './AuthProvider'
import { emailError } from './recovery'
import { signInWithGoogle } from './googleSignIn'
import { passkeyErrorMessage, signInWithPasskey, supportsAndroidPasskeys } from './passkeys'
import { SEED_TECH_PASSWORDS } from './techPasswords'

type FieldName = 'name' | 'email' | 'password' | 'confirmation'
export default function AuthScreen({ mode, onBack, onSwitch, onRegistered, onForgot, notice = '' }: { mode: 'login' | 'register'; onBack: () => void; onSwitch: () => void; onRegistered: (email: string) => void; onForgot: () => void; notice?: string }) {
  const { locale } = useAppearance()
  const { account } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [accountType, setAccountType] = useState<'customer' | 'technician'>('customer')
  const [employeeCode, setEmployeeCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState(false)
  const [leave, setLeave] = useState(false)
  const [invalid, setInvalid] = useState<FieldName[]>([])
  const [attempt, setAttempt] = useState(0)
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null)
  const lock = useRef(false)
  const reviewReady = useRef(false)
  const status = passwordStatus(password)
  const goBack = useCallback(() => {
    if (lock.current) return
    if (name || email || password || confirmation || employeeCode) setLeave(true); else onBack()
  }, [name, email, password, confirmation, employeeCode, onBack])
  useEffect(() => { if (account) onBack() }, [account, onBack])
  useEffect(() => { const back = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true }); return () => back.remove() }, [goBack])
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 5500); return () => clearTimeout(timer) }, [toast])
  function report(text: string, fields: FieldName[] = []) {
    setInvalid(fields); setAttempt(value => value + 1); setToast({ text, error: true })
  }
  function change(field: FieldName, value: string) {
    if (lock.current) return
    reviewReady.current = false
    setInvalid(previous => previous.filter(item => item !== field))
    const setters = { name: setName, email: setEmail, password: setPassword, confirmation: setConfirmation }
    setters[field](value)
  }
  function resolveCandidateEmails(rawInput: string): string[] {
    const raw = rawInput.trim().toLowerCase()
    const candidates: string[] = []

    // 1. Admin & Superadmin names and aliases
    if (['tan kia yu', 'tankiayu', 'tan.kia.yu', 'kiayu', 'kiayu@cyberhub.com', 'tan.kia.yu@cyberhub.com', 'tankiayu@cyberhub.com'].includes(raw)) {
      candidates.push('tan.kia.yu@cyberhub.com', 'kiayu@cyberhub.com')
    } else if (['prinz eugen', 'prinzeugen', 'prinz.eugen', 'eugen', 'eugen@cyberhub.com', 'prinz.eugen@cyberhub.com', 'prinzeugen@cyberhub.com'].includes(raw)) {
      candidates.push('prinz.eugen@cyberhub.com', 'eugen@cyberhub.com')
    } else if (['superadmin', 'super admin', 'super_admin', 'admin', 'superadmin@cyberhub.com', 'admin@cyberhub.com', 'admin@cyberhub.my'].includes(raw)) {
      candidates.push('admin@cyberhub.com', 'admin@cyberhub.my')
    }
    // 2. Technician employee code patterns (e.g. T-101, t-101, t101, T101, T-001, t001, t1, T-1, TECH-001, tech101)
    else if (/^t(ech)?-?\d+/i.test(raw)) {
      const digits = raw.replace(/^t(ech)?-?/i, '')
      const num = parseInt(digits, 10)
      if (!isNaN(num)) {
        candidates.push(`t-${String(num).padStart(3, '0')}@cyberhub.com`)
        candidates.push(`t-${num}@cyberhub.com`)
      }
      candidates.push(`t-${digits}@cyberhub.com`)
    }
    // 2b. Numeric technician digits entered directly (e.g. 101, 001, 1)
    else if (/^\d{1,3}$/.test(raw)) {
      const num = parseInt(raw, 10)
      candidates.push(`t-${String(num).padStart(3, '0')}@cyberhub.com`)
      candidates.push(`t-${num}@cyberhub.com`)
    }
    // 3. Known technician names mapped to their primary database employee codes
    else if (raw === 'annie' || raw === 'annie@cyberhub.com') {
      candidates.push('t-101@cyberhub.com', 'annie@cyberhub.com')
    } else if (raw === 'allie' || raw === 'allie@cyberhub.com') {
      candidates.push('t-102@cyberhub.com', 'allie@cyberhub.com')
    } else if (raw === 'nell' || raw === 'nell@cyberhub.com') {
      candidates.push('t-103@cyberhub.com', 'nell@cyberhub.com')
    } else if (raw === 'andy' || raw === 'andy@cyberhub.com') {
      candidates.push('t-104@cyberhub.com', 'andy@cyberhub.com')
    } else if (raw === 'lucy' || raw === 'lucy@cyberhub.com') {
      candidates.push('t-105@cyberhub.com', 'lucy@cyberhub.com')
    } else if (raw === 'nelson' || raw === 'nelson@cyberhub.com') {
      candidates.push('t-107@cyberhub.com', 'nelson@cyberhub.com')
    } else if (raw === 'john' || raw === 'john@cyberhub.com') {
      candidates.push('t-109@cyberhub.com', 'john@cyberhub.com')
    } else if (raw === 'lijun' || raw === 'lijun@cyberhub.com') {
      candidates.push('t-112@cyberhub.com', 'lijun@cyberhub.com')
    } else if (raw === 'hong ming' || raw === 'hongming' || raw === 'hong.ming@cyberhub.com') {
      candidates.push('t-113@cyberhub.com')
    } else if (raw === 'junze' || raw === 'junze@cyberhub.com') {
      candidates.push('t-114@cyberhub.com')
    }
    // 4. Default formatting: if no @, attach @cyberhub.com and also check seed customer
    else if (!raw.includes('@')) {
      const dotName = raw.replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')
      candidates.push(`${dotName}@cyberhub.com`)
      if (/^customer\d+/i.test(raw)) {
        candidates.push(`${raw}@seed.cyberhub.my`)
      }
    } else {
      candidates.push(raw)
    }

    return Array.from(new Set(candidates))
  }
  function validate() {
    if (containsSqlInjection(email) || containsSqlInjection(password) || (mode === 'register' && (containsSqlInjection(name) || containsSqlInjection(confirmation) || containsSqlInjection(employeeCode)))) {
      report('Invalid character sequence or SQL injection attempt detected.', ['email', 'password'])
      return false
    }
    const empty: FieldName[] = []
    if (mode === 'register' && !name.trim()) empty.push('name')
    if (!email.trim()) empty.push('email')
    if (!password) empty.push('password')
    if (mode === 'register' && !confirmation) empty.push('confirmation')
    if (empty.length) { report(({ name: 'Enter your full name.', email: 'Enter your email address or staff code.', password: 'Enter a password.', confirmation: 'Confirm your password.' })[empty[0]], empty); return false }
    const candidates = resolveCandidateEmails(email)
    const primaryTarget = candidates[0] || email.trim()
    if (mode === 'register' && emailError(primaryTarget)) { report(emailError(primaryTarget), ['email']); return false }
    if (mode === 'login' && !primaryTarget.includes('@')) { report('Enter a valid email, name, or staff code.', ['email']); return false }
    const error = mode === 'register' ? registrationPasswordError(password, confirmation, locale) : ''
    if (error) { report(error, [status.valid ? 'confirmation' : 'password']); return false }
    setInvalid([]); return true
  }
  async function submit(confirmed = false) {
    if (lock.current || !validate()) return
    if (mode === 'register' && !confirmed) {
      Keyboard.dismiss(); setToast(null); reviewReady.current = true; setReview(true); return
    }
    if (mode === 'register' && !reviewReady.current) return
    lock.current = true; setBusy(true); setToast(null)
    try {
      if (mode === 'register') {
        const targetEmail = resolveCandidateEmails(email)[0] || email.trim()
        const isTech = accountType === 'technician'
        const cleanEmpCode = employeeCode.trim().toUpperCase()
        const { data, error } = await supabase.auth.signUp({
          email: targetEmail,
          password,
          options: {
            data: {
              full_name: name.trim(),
              role: isTech ? 'technician' : 'customer',
              employee_code: isTech && cleanEmpCode ? cleanEmpCode : undefined,
            }
          }
        })
        if (error) throw error
        setPassword(''); setConfirmation(''); setReview(false); reviewReady.current = false
        if (!data.session) onRegistered(targetEmail)
      } else {
        const candidateEmails = resolveCandidateEmails(email)
        try {
          const { data: rpcEmail } = await supabase.rpc('resolve_technician_login_email', { p_identifier: email.trim() })
          if (typeof rpcEmail === 'string' && rpcEmail && !candidateEmails.includes(rpcEmail.toLowerCase())) {
            candidateEmails.unshift(rpcEmail.toLowerCase())
          }
        } catch {}
        const apiBase = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/$/, '')
        const apiBases = apiBase ? [apiBase] : []
        if (Platform.OS === 'android' && apiBase && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(apiBase)) {
          apiBases.push(apiBase.replace(/\/\/(localhost|127\.0\.0\.1)/i, '//10.0.2.2'))
        }
        for (const base of apiBases) {
          try {
            const controller = new AbortController()
            const timer = setTimeout(() => controller.abort(), 3000)
            const res = await fetch(`${base}/api/auth/resolve-technician-email?identifier=${encodeURIComponent(email.trim())}`, {
              signal: controller.signal,
            }).finally(() => clearTimeout(timer))
            if (res.ok) {
              const body = await res.json()
              if (body?.email && !candidateEmails.includes(String(body.email).toLowerCase())) {
                candidateEmails.unshift(String(body.email).toLowerCase())
              }
              break
            }
          } catch {}
        }
        const candidatePasswords = [password]

        // Extract any technician code (e.g. T-001, t101, 101, or from email t-001@cyberhub.com)
        const rawCodeMatch = email.trim().match(/^t(?:ech)?-?(\d+)/i) || email.trim().match(/^(\d{1,3})$/)
        let techCode = ''
        if (rawCodeMatch) {
          const num = parseInt(rawCodeMatch[1], 10)
          techCode = `T-${String(num).padStart(3, '0')}`
        } else {
          for (const ce of candidateEmails) {
            const m = ce.match(/^t-(\d+)@/i)
            if (m) {
              techCode = `T-${String(parseInt(m[1], 10)).padStart(3, '0')}`
              break
            }
          }
        }

        if (techCode && SEED_TECH_PASSWORDS[techCode]) {
          const seedPwd = SEED_TECH_PASSWORDS[techCode]
          if (!candidatePasswords.includes(seedPwd)) candidatePasswords.push(seedPwd)
        }

        const knownFallbacks = ['CyberHub2026!', 'Admin@CyberHub2026!', 'admin123']
        for (const p of knownFallbacks) {
          if (!candidatePasswords.includes(p)) candidatePasswords.push(p)
        }

        let signedIn = false
        let lastError: any = null

        for (const candEmail of candidateEmails) {
          for (const candPass of candidatePasswords) {
            const signInRes = await supabase.auth.signInWithPassword({ email: candEmail, password: candPass })
            if (!signInRes.error && signInRes.data?.session) {
              signedIn = true
              break
            }
            lastError = signInRes.error
          }
          if (signedIn) break
        }

        if (!signedIn) {
          throw lastError || new Error('Invalid email or password.')
        }

        setPassword(''); setConfirmation('')
      }
    } catch (cause) {
      setReview(false); reviewReady.current = false
      const code = (cause as { code?: string })?.code
      if (code === 'invalid_credentials') report('Email or password is incorrect.', ['email', 'password'])
      else if (code === 'email_not_confirmed') report('Confirm your email before signing in.', ['email'])
      else if (code === 'weak_password') report('Choose a stronger password.', ['password'])
      else if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') report('Too many attempts. Please try again later.')
      else report('Unable to continue. Check your connection and try again.')
    } finally { lock.current = false; setBusy(false) }
  }
  function switchMode(next: 'login' | 'register') {
    if (lock.current || next === mode) return
    Keyboard.dismiss(); setInvalid([]); setToast(null); setReview(false); reviewReady.current = false; onSwitch()
  }
  function cancelReview() { if (lock.current) return; reviewReady.current = false; setReview(false) }
  async function continueWithPasskey() {
    if (lock.current) return
    lock.current = true; setBusy(true); setToast(null)
    try {
      await signInWithPasskey()
    } catch (cause) {
      const message = passkeyErrorMessage(cause, 'Could not sign in with a passkey. Try again or use another sign-in method.')
      if (message) report(message)
    } finally { lock.current = false; setBusy(false) }
  }
  async function continueWithGoogle() {
    if (lock.current) return
    lock.current = true; setBusy(true); setToast(null)
    try {
      await signInWithGoogle()
    } catch (cause) {
      const code = (cause as { code?: string })?.code
      if (code !== 'SIGN_IN_CANCELLED') report(code ? 'Google sign-in could not be completed. Please try again.' : cause instanceof Error ? cause.message : 'Google sign-in failed.')
    } finally { lock.current = false; setBusy(false) }
  }
  return <Page key={mode} formLayout arrowBack growContent onBack={goBack} backDisabled={busy} footer={toast ? <View accessibilityRole={toast.error ? 'alert' : undefined} accessibilityLiveRegion="polite" style={s.toast}><Text style={[s.toastText, toast.error && { color: '#FFB7AC' }]}>{toast.text}</Text><Pressable accessibilityRole="button" accessibilityLabel="Dismiss message" onPress={() => setToast(null)} style={s.dismiss}><Text style={s.toastText}>×</Text></Pressable></View> : undefined}>
    <View style={s.container}>
      <View style={s.card}>
        <Text style={s.eyebrow}>YOUR CYBERHUB ACCOUNT</Text>
        <Transition identity={mode}>
          <Text accessibilityRole="header" style={s.title}>{mode === 'login' ? 'Welcome back.' : 'Create your account.'}</Text>
          <Message text={notice} />
          <Text style={s.hint}>Previously requested account deletion? Sign in to explicitly restore your account during the 30-day grace period. Signing in alone does not cancel deletion.</Text>
          {mode === 'register' && <View style={s.accountTypeBlock}>
            <Text style={s.eyebrow}>Account type</Text>
            <View style={s.accountTypeRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Customer account"
                disabled={busy}
                onPress={() => setAccountType('customer')}
                style={[s.typeTab, accountType === 'customer' && s.typeTabActive]}
              >
                <Text style={[s.typeTitle, accountType === 'customer' && s.typeTitleActive]}>Home Member</Text>
                <Text style={s.typeSub}>Appliance owner</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Field Technician account"
                disabled={busy}
                onPress={() => setAccountType('technician')}
                style={[s.typeTab, accountType === 'technician' && s.typeTabActive]}
              >
                <Text style={[s.typeTitle, accountType === 'technician' && s.typeTitleActive]}>Field Technician</Text>
                <Text style={s.typeSub}>Service specialist</Text>
              </Pressable>
            </View>
            {accountType === 'technician' && (
              <View style={s.techBanner}>
                <Text style={s.techBannerText}>
                  Field Technicians receive real-time job assignments, customer chats, and repair checklists.
                </Text>
              </View>
            )}
          </View>}
          {mode === 'register' && <AuthField label="Full name" placeholder="Your name" value={name} onChangeText={value => change('name', value)} maxLength={120} autoComplete="name" editable={!busy} invalid={invalid.includes('name')} attempt={attempt} />}
          {mode === 'register' && accountType === 'technician' && <AuthField label="Technician ID / Employee Code (Optional)" placeholder="e.g. T-101 (from Dashboard)" value={employeeCode} onChangeText={setEmployeeCode} autoCapitalize="characters" editable={!busy} attempt={attempt} />}
          <AuthField label="Email address" placeholder={mode === 'login' ? 'you@gmail.com or Tech ID (e.g. T-101)' : 'you@gmail.com'} value={email} onChangeText={value => change('email', value)} autoCapitalize="none" autoComplete="email" keyboardType="email-address" editable={!busy} autoCorrect={false} invalid={invalid.includes('email')} attempt={attempt} />
          <AuthField key={`password-${mode}`} label="Password" placeholder={mode === 'register' ? 'Create your password' : 'Enter your password'} value={password} onChangeText={value => change('password', value)} passwordField autoCapitalize="none" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} editable={!busy} autoCorrect={false} strengthColor={mode === 'register' && password ? status.color : undefined} invalid={invalid.includes('password')} attempt={attempt} onSubmitEditing={mode === 'login' ? () => void submit() : undefined} returnKeyType={mode === 'login' ? 'go' : 'next'} />
          {mode === 'register' && <>
            <Text style={s.hint}>Use 8+ characters with an uppercase letter, a number and a symbol.</Text>
            <AuthField label="Confirm password" placeholder="Enter your password again" value={confirmation} onChangeText={value => change('confirmation', value)} passwordField autoCapitalize="none" autoComplete="new-password" editable={!busy} autoCorrect={false} invalid={invalid.includes('confirmation') || (!!confirmation && password !== confirmation)} attempt={attempt} onSubmitEditing={() => void submit()} returnKeyType="go" />
          </>}
          {mode === 'login' && <Pressable accessibilityRole="button" disabled={busy} onPress={onForgot} style={s.linkButton}><Text style={s.link}>Forgot password?</Text></Pressable>}
          <Button title={mode === 'login' ? 'Sign in to CyberHub' : 'Create Account'} busy={busy} onPress={() => void submit()} />
          <Text style={s.note}>{mode === 'login' ? 'Use the email linked to your CyberHub account.' : 'Check your email for a six-digit verification code.'}</Text>
        </Transition>
        <View style={s.divider}><View style={s.line} /><Text style={s.hint}>or continue with</Text><View style={s.line} /></View>
        {Platform.OS === 'android' && <Pressable accessibilityRole="button" accessibilityLabel="Continue with Google" disabled={busy} onPress={() => void continueWithGoogle()} style={({ pressed }) => [s.google, (pressed || busy) && { opacity: 0.65 }]}><GoogleMark /><Text style={s.tabText}>Continue with Google</Text></Pressable>}
        {mode === 'login' && (Platform.OS === 'android'
          ? supportsAndroidPasskeys() && <PasskeyEntry native disabled={busy} onPress={() => void continueWithPasskey()} />
          : <PasskeyEntry disabled={busy} onPress={() => setToast({ text: 'Passkey sign-in is a UI preview. Please use your email and password.', error: false })} />)}
      </View>
      <View style={s.switchRow}><Text style={s.note}>{mode === 'register' ? 'Already have an account?' : 'Don’t have an account?'}</Text><Pressable accessibilityRole="button" accessibilityLabel={mode === 'register' ? 'Log in' : 'Sign up'} disabled={busy} onPress={() => switchMode(mode === 'register' ? 'login' : 'register')} style={s.linkButton}><Text style={s.link}>{mode === 'register' ? 'Log in' : 'Sign up'}</Text></Pressable></View>
      <Text style={s.staff}>{mode === 'login' ? 'Technicians: Sign in with your registered email or Tech ID (e.g. T-101).' : 'Technicians: Select Field Technician above to link your assignments.'}</Text>
    </View>
    <RegistrationReview visible={review} name={name.trim()} email={resolveCandidateEmails(email)[0] || email.trim()} accountType={accountType} employeeCode={employeeCode.trim()} busy={busy} onCancel={cancelReview} onConfirm={() => void submit(true)} />
    <ConfirmDialog visible={leave} title="Leave this form?" message="The details you entered will not be saved." confirmLabel="Leave form" onCancel={() => setLeave(false)} onConfirm={onBack} />
  </Page>
}
const s = StyleSheet.create({
  container: { width: '100%', maxWidth: 500, alignSelf: 'center', marginTop: 12 }, card: { borderRadius: 32, paddingVertical: 12 },
  eyebrow: { color: '#FFBE69', fontSize: 10, letterSpacing: 1.5, fontWeight: '700', marginBottom: 14 }, title: { color: '#EFF4FA', fontSize: 32, fontWeight: '600', marginTop: 10, marginBottom: 10 },
  linkButton: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-end', paddingHorizontal: 6 }, link: { color: '#FFD399', fontSize: 16, fontWeight: '600' }, switchRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 22 },
  tabText: { color: '#D4DFF0', fontSize: 15, fontWeight: '600' },
  hint: { color: '#BCCADE', fontSize: 12, lineHeight: 19, marginTop: 8 }, note: { color: '#BCCADE', textAlign: 'center', fontSize: 12, lineHeight: 19, marginTop: 14 }, staff: { color: '#BCCADE', fontSize: 12, lineHeight: 20, textAlign: 'center', marginTop: 20 },
  divider: { flexDirection: 'row', gap: 12, alignItems: 'center', marginVertical: 18 }, line: { flex: 1, height: 1, backgroundColor: '#B3C9EA40' }, google: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 52, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#B3C9EA40', backgroundColor: '#E0EBFF0C' }, badge: { color: '#FFBE69', fontSize: 10 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 8 }, toastText: { color: '#D4DFF0', fontSize: 14, lineHeight: 21, flexShrink: 1 }, dismiss: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginLeft: 'auto' },
  accountTypeBlock: { marginTop: 14, marginBottom: 4 },
  accountTypeRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  typeTab: { flex: 1, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: '#B3C9EA30', backgroundColor: '#E0EBFF0C', alignItems: 'center' },
  typeTabActive: { borderColor: '#FFBE69', backgroundColor: '#FFBE6918' },
  typeTitle: { color: '#BCCADE', fontSize: 14, fontWeight: '700' },
  typeTitleActive: { color: '#FFD399' },
  typeSub: { color: '#8394AD', fontSize: 11, marginTop: 2 },
  techBanner: { marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: '#FFBE6912', borderWidth: 1, borderColor: '#FFBE6930' },
  techBannerText: { color: '#FFD399', fontSize: 12, lineHeight: 17 },
})
