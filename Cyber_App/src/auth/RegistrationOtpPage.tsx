import { useEffect, useRef, useState } from 'react'
import { BackHandler, Text } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAppearance } from '../appearance/AppearanceProvider'
import { Button, Field, Message, Page, ui } from '../shared/ui'

export default function RegistrationOtpPage({ email, onBack, onVerified }: { email: string; onBack: () => void; onVerified: () => void }) {
  const { t } = useAppearance()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [retryAt, setRetryAt] = useState(() => Date.now() + 60_000)
  const [now, setNow] = useState(Date.now)
  const lock = useRef(false)
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000))

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!lock.current) onBack()
      return true
    })
    return () => { clearInterval(timer); listener.remove() }
  }, [onBack])

  async function submit(resend: boolean) {
    if (lock.current || (resend ? Date.now() < retryAt : token.length !== 6)) return
    lock.current = true
    setBusy(true); setError(''); setNotice('')
    try {
      if (resend) {
        const { error } = await supabase.auth.resend({ email, type: 'signup' })
        if (error) throw error
        setRetryAt(Date.now() + 60_000); setNow(Date.now()); setToken('')
        setNotice('Check your email for a new code.')
      } else {
        const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
        if (error || !data.session) throw error ?? new Error('Missing session')
        onVerified()
      }
    } catch (cause) {
      const code = (cause as { code?: string })?.code
      if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
        setRetryAt(Date.now() + 60_000); setNow(Date.now())
        setError('Too many attempts. Wait before trying again.')
      } else {
        setError(resend ? 'Could not resend the code. Try again shortly.' : 'Could not verify the code. Check it or request a new one if it expired.')
      }
    } finally { lock.current = false; setBusy(false) }
  }

  return <Page title="Verify your email" formLayout arrowBack onBack={onBack} backDisabled={busy}>
    <Text style={ui.body}>{t('Enter the six-digit code sent to {email}. It expires after 10 minutes.', { email })}</Text>
    <Field label="Verification code" value={token} onChangeText={value => setToken(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" editable={!busy} onSubmitEditing={() => void submit(false)} />
    <Message text={error} error />
    <Message text={notice} />
    <Button title="Verify email" busy={busy} disabled={token.length !== 6} onPress={() => void submit(false)} />
    <Button title={seconds ? t('Resend in {seconds}s', { seconds }) : 'Resend code'} secondary disabled={busy || seconds > 0} onPress={() => void submit(true)} />
  </Page>
}
