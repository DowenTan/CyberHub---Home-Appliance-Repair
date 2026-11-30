import { useAppearance } from '../appearance/AppearanceProvider'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Text } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { createPasswordChange } from '../auth/changePassword'
import { passwordStatus } from '../auth/passwordRules'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'

export default function PasswordPage({ onBack }: { onBack: () => void }) {
  const { locale } = useAppearance()
  const { session } = useAuth()
  const [current, setCurrent] = useState(''), [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [success, setSuccess] = useState(false)
  const request = useRef(createPasswordChange()), submitting = useRef(false), mounted = useRef(true)
  const identity = useRef(session?.user.id); identity.current = session?.user.id
  const sessionVersion = useRef(0)
  const clear = () => { setCurrent(''); setPassword(''); setConfirmation('') }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT' || next?.user.id !== identity.current) sessionVersion.current++
    })
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => { clear(); setError(''); setSuccess(false) }, [session?.user.id])
  const back = () => { if (!submitting.current) { clear(); onBack() } }
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => listener.remove() }, [onBack])
  const submit = async () => {
    if (submitting.current) return
    submitting.current = true; setBusy(true); setError(''); setSuccess(false)
    const userId = session?.user.id || ''
    const version = sessionVersion.current
    try {
      const result = await request.current({ userId, email: session?.user.email || '', currentPassword: current, password, confirmation, locale, isCurrentAccount: () => mounted.current && identity.current === userId && sessionVersion.current === version })
      if (mounted.current) { clear(); setError(result.error); setSuccess(!result.error) }
    } finally { submitting.current = false; if (mounted.current) setBusy(false) }
  }
  const status = passwordStatus(password)
  return <Page title="Reset Password" onBack={back} backDisabled={busy} formLayout>
    <Text style={ui.body}>Verify your current password to choose a new one.</Text>
    <GlassCard style={ui.card}>
      <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" editable={!busy} />
      <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password" editable={!busy} />
      {status.rules.map(rule => <Text key={rule.label} style={[ui.body, { color: rule.met ? '#81DFC6' : '#BCCADE' }]}><Text>{rule.met ? '✓' : '○'}</Text> {rule.label}</Text>)}
      <Field label="Confirm new password" value={confirmation} onChangeText={setConfirmation} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password" editable={!busy} />
      <Message text={error} error />
      <Message text={success ? 'Your password has been changed.' : ''} />
      <Button title="Change password" onPress={() => void submit()} busy={busy} disabled={!session?.user.email} />
      {!session?.user.email && <Message text="An email sign-in is required to use this screen." error />}
    </GlassCard>
  </Page>
}
