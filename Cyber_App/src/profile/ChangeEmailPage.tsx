import { useEffect, useRef, useState } from 'react'
import { BackHandler, Platform, Text } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { emailError } from '../auth/recovery'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'

export function emailChangeRedirect() {
  return Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}?emailChange=1`
    : 'cyberhub://auth/email-change'
}

export default function ChangeEmailPage({ onBack }: { onBack: () => void }) {
  const { session } = useAuth()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const lock = useRef(false)

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!lock.current) onBack()
      return true
    })
    return () => listener.remove()
  }, [onBack])

  async function submit() {
    if (!session || lock.current || sent) return
    const next = email.trim()
    const invalid = emailError(next)
    if (invalid) { setError(invalid); return }
    if (next.toLowerCase() === session.user.email?.toLowerCase()) {
      setError('Enter a different email address.')
      return
    }
    lock.current = true; setBusy(true); setError('')
    try {
      const { data } = await supabase.auth.getSession()
      if (data.session?.user.id !== session.user.id) throw new Error('Session changed')
      const { error } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: emailChangeRedirect() })
      if (error) throw error
      setSent(true)
    } catch {
      setError('Could not request the email change. Check your connection or wait before trying again.')
    } finally { lock.current = false; setBusy(false) }
  }

  return <Page title="Change email" onBack={onBack} backDisabled={busy} formLayout>
    <GlassCard style={ui.card}>
      <Text style={ui.body}><Text>Current email: </Text>{session?.user.email}</Text>
      <Field label="New email address" value={email} onChangeText={value => { setEmail(value); setError(''); setSent(false) }} autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" editable={!busy} onSubmitEditing={() => void submit()} />
      <Message text={error} error />
      <Message text={sent ? 'Check both inboxes and follow the confirmation links. Your address changes after the required confirmations.' : ''} />
      <Button title="Request email change" busy={busy} disabled={!session || !email.trim() || sent} onPress={() => void submit()} />
    </GlassCard>
  </Page>
}
