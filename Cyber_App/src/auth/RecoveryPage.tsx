import { useAppearance } from '../appearance/AppearanceProvider'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Platform, Text, View } from '../appearance/primitives'
import { createPasswordClient } from '../../lib/supabase'
import { AuthField } from './AuthFormParts'
import { Button, Message, Page, ui } from '../shared/ui'
import { passwordStatus, registrationPasswordError } from './passwordRules'
import { openRecovery, requestRecovery, type RecoveryLink } from './recovery'

export function recoveryRedirect() {
  return Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}?recovery=1`
    : 'cyberhub://auth/recovery'
}

export default function RecoveryPage({ link, onClose, onDone }: { link?: RecoveryLink; onClose: () => void; onDone: () => Promise<void> }) {
  const { locale } = useAppearance()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(!!link)
  const [ready, setReady] = useState(false)
  const [sent, setSent] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [requestNew, setRequestNew] = useState(false)
  const client = useRef<ReturnType<typeof createPasswordClient> | null>(null)
  const lock = useRef(false)
  const active = useRef(true)
  const resetting = !!link && !requestNew
  useEffect(() => {
    const current = createPasswordClient()
    client.current = current
    active.current = true
    setReady(false); setSaved(false); setRequestNew(false); setError(''); setPassword(''); setConfirmation('')
    if (link) {
      lock.current = true
      void openRecovery(current.auth, link).then(() => { if (active.current) setReady(true) }, cause => { if (active.current) setError(cause.message) }).finally(() => { if (active.current) { lock.current = false; setBusy(false) } })
    }
    return () => { active.current = false; client.current = null; current.auth.dispose() }
  }, [link])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { if (!lock.current) onClose(); return true })
    return () => listener.remove()
  }, [onClose])
  async function submit() {
    if (lock.current || !client.current) return
    const current = client.current
    if (resetting && !saved) {
      if (!ready) return
      const invalid = registrationPasswordError(password, confirmation, locale)
      if (invalid) { setError(invalid); setAttempt(value => value + 1); return }
    }
    lock.current = true; setBusy(true); setError('')
    try {
      if (!resetting) {
        await requestRecovery(current.auth, email, recoveryRedirect())
        if (!active.current) return
        setSent(true)
      } else {
        if (!saved) {
          const { error } = await current.auth.updateUser({ password })
          if (!active.current) return
          if (error) {
            if (error.code === 'same_password') throw new Error('Choose a password different from your current password.')
            if (error.code === 'weak_password') throw new Error('This password does not meet the account security policy. Choose a stronger password.')
            throw new Error('Unable to reset your password. The link may have expired. Try again or request a new link.')
          }
          setPassword(''); setConfirmation(''); setSaved(true); setReady(false)
        }
        const { error } = await current.auth.signOut({ scope: 'local' })
        if (!active.current) return
        if (error) throw new Error('Password updated. Please retry returning to Login to close this session.')
        await onDone()
      }
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : 'Unable to continue. Please try again.')
    } finally { if (active.current) { lock.current = false; setBusy(false) } }
  }
  return <Page formLayout arrowBack growContent onBack={onClose} backDisabled={busy}>
    <View style={{ width: '100%', maxWidth: 500, alignSelf: 'center', paddingVertical: 28 }}>
      <Text style={{ color: '#FFD399', letterSpacing: 2, fontSize: 12 }}>YOUR CYBERHUB ACCOUNT</Text>
      <Text accessibilityRole="header" style={ui.title}>{resetting ? saved ? 'Password updated.' : 'Create New Password' : 'Forgot Password?'}</Text>
      <Text style={[ui.body, { fontSize: 16 }]}>{resetting ? 'Choose a new password to protect your account.' : 'Enter your account email. We’ll send a secure link to reset your password.'}</Text>
      {resetting ? ready && !saved && <>
        <AuthField label="New password" placeholder="Create your password" value={password} onChangeText={setPassword} passwordField autoComplete="new-password" autoCapitalize="none" autoCorrect={false} editable={!busy} attempt={attempt} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>{passwordStatus(password).rules.map(rule => <Text key={rule.label} style={[ui.body, { color: rule.met ? '#81DFC6' : '#BCCADE' }]}><Text>{rule.met ? '✓' : '○'}</Text> {rule.label}</Text>)}</View>
        <AuthField label="Confirm password" placeholder="Enter your password again" value={confirmation} onChangeText={setConfirmation} passwordField autoComplete="new-password" autoCapitalize="none" autoCorrect={false} editable={!busy} attempt={attempt} onSubmitEditing={() => void submit()} />
      </> : <AuthField label="Email address" placeholder="you@gmail.com" value={email} onChangeText={value => { setEmail(value); setSent(false) }} autoComplete="email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!busy} attempt={attempt} onSubmitEditing={() => void submit()} />}
      <Message text={error} error />
      {sent && <Message text="If an account can receive a reset email, a link will arrive shortly. Check your inbox and spam folder." />}
      <Button title={resetting ? saved ? 'Return to Login' : busy && !ready ? 'Checking reset link' : 'Reset Password' : 'Send reset link'} busy={busy} disabled={resetting ? !ready && !saved : sent} onPress={() => void submit()} />
      {resetting && !busy && !saved && <Button title="Request a new link" secondary onPress={() => { setRequestNew(true); setReady(false); setPassword(''); setConfirmation(''); setError('') }} />}
      <Button title="Back to Login" secondary disabled={busy} onPress={onClose} />
    </View>
  </Page>
}
