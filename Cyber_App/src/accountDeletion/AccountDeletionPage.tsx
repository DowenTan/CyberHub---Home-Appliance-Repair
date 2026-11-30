import { useAppearance } from '../appearance/AppearanceProvider'
import { useEffect, useRef, useState } from 'react'
import { AppState, BackHandler, Pressable, Text } from '../appearance/primitives'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import { useAuth } from '../auth/AuthProvider'
import RecoveryPage from '../auth/RecoveryPage'
import { accountDeletionEnabled, deletionOperationId, deletionStatus, requestDeletion, restoreDeletion, verifyDeletion, type DeletionProof, type DeletionStatus } from './api'

const acknowledgement = 'I understand my data will be permanently deleted after 30 days.'
export default function AccountDeletionPage({ onBack, pending, completed = false, onDone }: { onBack?: () => void; pending?: DeletionStatus; completed?: boolean; onDone?: (restored?: boolean) => void }) {
  const { t, locale } = useAppearance()
  const { session, restrictAccount, signOut } = useAuth()
  const [step, setStep] = useState<'explanation' | 'repairs' | 'verify' | 'final' | 'recovery'>('explanation')
  const [status, setStatus] = useState<DeletionStatus | null>(pending || null)
  const [password, setPassword] = useState(''), [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [ready, setReady] = useState(!!pending)
  const [restored, setRestored] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [uncertain, setUncertain] = useState(false)
  const unresolved = useRef(false)
  const proof = useRef<DeletionProof | null>(null), operation = useRef(''), submitting = useRef(false), mounted = useRef(true)
  const identity = useRef(session?.user.id); identity.current = session?.user.id
  const token = session?.access_token || ''
  const current = (owner: string | undefined) => mounted.current && identity.current === owner
  const clear = () => { setPassword(''); proof.current = null; operation.current = ''; setChecked(false) }
  const back = () => { if (!submitting.current && !unresolved.current) { clear(); setError(''); if (pending) setStep('explanation'); else onBack?.() } }
  const checkStatus = async () => {
    if (!accountDeletionEnabled || !token || pending) return
    setBusy(true); setError(''); setReady(false)
    const owner = session?.user.id
    try {
      const result = await deletionStatus(token)
      if (!current(owner)) return
      if (result.state === 'pending_deletion') { restrictAccount(result as DeletionStatus & { state: 'pending_deletion'; deletion_scheduled_at: string }); return }
      if (result.state !== 'active') throw new Error('This account is no longer available.')
      setStatus(result); setReady(true)
    } catch (cause) { if (current(owner)) setError(cause instanceof Error ? cause.message : 'Unable to check account status.') }
    finally { if (current(owner)) setBusy(false) }
  }
  useEffect(() => {
    mounted.current = true
    void checkStatus()
    return () => { mounted.current = false; proof.current = null }
  }, [session?.user.id])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => listener.remove()
  }, [onBack, pending])
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') setPassword('') })
    return () => listener.remove()
  }, [])
  useEffect(() => {
    if (!pending?.deletion_scheduled_at) return
    const update = () => setNow(Date.now())
    const timer = setInterval(update, 60000)
    const listener = AppState.addEventListener('change', state => { if (state === 'active') update() })
    return () => { clearInterval(timer); listener.remove() }
  }, [pending?.deletion_scheduled_at])
  const leave = async () => {
    if (submitting.current) return
    submitting.current = true; setBusy(true); setError(''); clear()
    try { await signOut({ skipPushCleanup: true }); onDone?.(restored) }
    catch { if (mounted.current) setError('Please retry to close this session and return to Login.') }
    finally { submitting.current = false; if (mounted.current) setBusy(false) }
  }
  const verify = async () => {
    if (submitting.current || (!password && !(pending && proof.current)) || !accountDeletionEnabled) return
    submitting.current = true; setBusy(true); setError('')
    const owner = session?.user.id
    try {
      if (proof.current && Date.parse(proof.current.expires_at) <= Date.now()) {
        clear(); throw new Error('Verification expired')
      }
      const result = pending && proof.current ? proof.current : await verifyDeletion(token, password, pending ? 'restore' : 'request')
      if (!current(owner)) return
      proof.current = result; if (!operation.current) operation.current = deletionOperationId(); setPassword('')
      if (pending) {
        await restoreDeletion(token, result.verification_token, operation.current)
        if (!current(owner)) return
        setRestored(true); clear()
        await signOut(); onDone?.(true)
      } else { setChecked(false); setStep('final') }
    } catch {
      if (pending && proof.current && current(owner)) {
        try {
          const latest = await deletionStatus(token)
          if (current(owner) && latest.state === 'active') {
            setRestored(true); clear(); await signOut(); onDone?.(true); return
          }
        } catch { /* Preserve proof and operation id until confirmed or expired. */ }
      }
      if (current(owner)) { setPassword(''); setError("That didn't work. Please try again.") }
    }
    finally { submitting.current = false; if (current(owner)) setBusy(false) }
  }
  const submit = async () => {
    if (submitting.current || !checked || !proof.current || !accountDeletionEnabled) return
    if (Date.parse(proof.current.expires_at) <= Date.now()) {
      if (unresolved.current) { setError('Verification expired while the request status is uncertain. Return to Login and sign in again to check your account status.'); return }
      clear(); setStep('verify'); setError('Verification expired. Confirm your identity again.'); return
    }
    submitting.current = true; setBusy(true); setError('')
    unresolved.current = true; setUncertain(true)
    const owner = session?.user.id
    try {
      const result = await requestDeletion(token, proof.current.verification_token, !!status?.active_repairs, operation.current)
      if (current(owner)) { clear(); restrictAccount(result, true) }
    } catch {
      // A lost response may follow a committed request. Only server truth can confirm it.
      try {
        const latest = await deletionStatus(token)
        if (!current(owner)) return
        if (latest.state === 'pending_deletion' && latest.deletion_scheduled_at) {
          clear(); restrictAccount({ state: 'pending_deletion', deletion_scheduled_at: latest.deletion_scheduled_at }, true); return
        }
        if (latest.state === 'active') {
          unresolved.current = false; setUncertain(false)
          if (latest.active_repairs > (status?.active_repairs || 0)) { clear(); setStatus(latest); setStep('repairs') }
        }
      } catch { /* Keep the same operation id for a safe retry. */ }
      if (current(owner)) setError('Could not confirm your request. Your account may be scheduled for deletion. Retry to check and confirm its status.')
    } finally { submitting.current = false; if (current(owner)) setBusy(false) }
  }
  const date = pending?.deletion_scheduled_at || proof.current?.deletion_scheduled_at
  const dateText = date ? new Date(date).toLocaleString(locale) : ''
  const remaining = date ? Date.parse(date) - now : NaN
  const countdown = !Number.isFinite(remaining) ? '' : remaining <= 0
    ? 'The scheduled deletion time has been reached. Only the service can confirm the current account status.'
    : remaining < 86400000 ? 'Less than 1 day remaining until scheduled deletion.'
    : t('{days} days remaining until scheduled deletion.', { days: Math.ceil(remaining / 86400000) })
  const message = <Message text={error} error />
  if (restored) return <Page title="Account restored"><Text style={ui.body}>Welcome back! Your account has been restored. Sign in again to use your account.</Text>{message}<Button title="Return to Login" busy={busy} onPress={() => void leave()} /></Page>
  if (pending?.state === 'deleted') return <Page title="Account no longer available"><Text style={ui.body}>This account cannot be restored.</Text>{message}<Button title="Return to Login" busy={busy} onPress={() => void leave()} /></Page>
  if (pending && (completed || step === 'explanation')) return <Page title={completed ? 'Deletion scheduled' : 'Your account is scheduled for deletion'}>
    <Text style={ui.body}><Text>Scheduled deletion: </Text>{dateText}</Text><Text style={ui.body}>{countdown}</Text><Text style={ui.body}>Normal account access is disabled. Signing in does not cancel deletion. You can explicitly restore your account before the scheduled date.</Text>{message}
    {!completed && <Button title="Restore my account" disabled={busy} onPress={() => { clear(); setStep('verify') }} />}
    <Button title={completed ? 'Done' : 'Continue deletion'} secondary busy={busy} onPress={leave} />
  </Page>
  if (step === 'recovery') return <RecoveryPage onClose={() => setStep('verify')} onDone={async () => { setStep('verify') }} />
  if (step === 'verify') return <Page title="Confirm it's you" onBack={back} backDisabled={busy} formLayout>
    {status?.verification_methods.includes('password') ? <>
      <Text style={ui.body}>{pending ? 'Verify your password to restore your account. You will then sign in again.' : 'Verify your password before requesting deletion.'}</Text>
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" autoCapitalize="none" autoCorrect={false} editable={!busy} />
      {message}<Button title="Verify identity" busy={busy} disabled={!password && !(pending && proof.current)} onPress={verify} />
      <Button title="Forgot password?" secondary disabled={busy} onPress={() => { clear(); setStep('recovery') }} />
    </> : <Message text="Secure verification for your sign-in method is not available. PIN, biometrics and passkey previews cannot verify identity. No request has been submitted." />}
    <Button title={pending ? 'Go back' : 'Keep my account'} secondary disabled={busy} onPress={back} />
  </Page>
  if (step === 'final') return <Page title="Last step" onBack={back} backDisabled={busy || uncertain}>
    <Text style={ui.body}><Text>Your account will be deactivated immediately. Scheduled deletion: </Text>{dateText}</Text>
    <Pressable accessibilityRole="checkbox" accessibilityLabel={acknowledgement} accessibilityState={{ checked, disabled: busy }} aria-checked={checked} disabled={busy} onPress={() => setChecked(!checked)} style={{ minHeight: 48, paddingVertical: 16, flexDirection: 'row', gap: 12 }}><Text style={ui.body}>{checked ? '☑' : '☐'}</Text><Text style={[ui.body, { flex: 1 }]}>{acknowledgement}</Text></Pressable>
    {message}<Button title="Delete my account" destructive disabled={!checked} busy={busy} onPress={submit} /><Button title="Keep my account" secondary disabled={busy || uncertain} onPress={back} />
    {uncertain && <Button title="Return to Login" secondary disabled={busy} onPress={leave} />}
  </Page>
  if (step === 'repairs') return <Page title="You have active repairs" onBack={() => setStep('explanation')}>
    <Text style={ui.body}><Text>You have </Text>{status?.active_repairs} <Text>ongoing repairs. Deactivation will prevent you from following these repairs in the app. Arrange any outstanding service with your repair provider before proceeding. This warning does not cancel repairs or settle any obligations.</Text></Text>
    <Button title="Continue anyway" onPress={() => setStep('verify')} /><Button title="Go back" secondary onPress={() => setStep('explanation')} />
  </Page>
  return <Page title="Delete your account?" onBack={back}>
    <Text style={ui.body}>Once your request is confirmed, your account is deactivated immediately. Permanent deletion is scheduled after 30 days. You can restore your account during this grace period by signing in and explicitly choosing restoration.</Text>
    <Text style={[ui.label, { marginTop: 20 }]}>Data included in deletion</Text>
    {['Profile and addresses.', 'Appliances and photos.', 'Repair records and reminders.', 'Passkeys and linked sign-in methods, where applicable.'].map(item => <Text key={item} style={ui.body}>• {item}</Text>)}
    <Text style={[ui.body, { marginTop: 16 }]}>Any legally required retention and backup limits must be disclosed before this service is launched.</Text>
    {!accountDeletionEnabled && <Message text="Self-service deletion is not available in this build. No request has been submitted and no password will be collected." />}
    {message}<Button title="Continue" busy={busy} disabled={!accountDeletionEnabled || !ready} onPress={() => { if (ready && accountDeletionEnabled) setStep(status?.active_repairs ? 'repairs' : 'verify') }} />
    {accountDeletionEnabled && !ready && !busy && <Button title="Retry status check" secondary onPress={() => void checkStatus()} />}
    <Button title="Keep my account" secondary disabled={busy} onPress={back} />
  </Page>
}
