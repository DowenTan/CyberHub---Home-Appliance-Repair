import { useEffect, useState } from 'react'
import { BackHandler, Platform, Pressable, StyleSheet, Text, View } from '../appearance/primitives'
import { Message, Page, ui } from '../shared/ui'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import PasswordPage from './PasswordPage'
import ChangeEmailPage from './ChangeEmailPage'
import PinPage from '../security/PinPage'
import PasskeyPage from '../security/PasskeyPage'
import AndroidPasskeyPage from '../security/AndroidPasskeyPage'
import { useAuth } from '../auth/AuthProvider'
import AccountDeletionPage from '../accountDeletion/AccountDeletionPage'
import { inspectBiometrics, pinUnavailable, type BiometricStatus } from '../security/capabilities'

export default function AccountSecurityPage({ onBack, onSignedOut }: { onBack: () => void; onSignedOut?: () => void }) {
  const { session } = useAuth()
  const [screen, setScreen] = useState<'main' | 'password' | 'email' | 'pin' | 'passkey' | 'deletion'>('main')
  const [notice, setNotice] = useState('')
  const [biometrics, setBiometrics] = useState<BiometricStatus | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (screen !== 'main') return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true })
    return () => listener.remove()
  }, [screen, onBack])
  useEffect(() => {
    let active = true
    setBiometrics(null)
    void inspectBiometrics().then(result => { if (active) setBiometrics(result) })
    return () => { active = false }
  }, [retry])
  if (screen === 'password') return <PasswordPage onBack={() => setScreen('main')} />
  if (screen === 'email') return <ChangeEmailPage onBack={() => setScreen('main')} />
  if (screen === 'pin') return <PinPage onBack={() => setScreen('main')} />
  if (screen === 'passkey') return Platform.OS === 'android' && session
    ? <AndroidPasskeyPage key={session.user.id} owner={session.user.id} onBack={() => setScreen('main')} />
    : <PasskeyPage onBack={() => setScreen('main')} />
  if (screen === 'deletion') return <AccountDeletionPage onBack={() => setScreen('main')} onDone={onSignedOut} />
  const row = (title: string, detail: string, onPress: () => void, destructive = false) => <Pressable key={title} accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [s.row, { opacity: pressed ? 0.7 : 1 }]}><View style={{ flex: 1 }}><Text style={[s.title, destructive && { color: '#FFB7AC' }]}>{title}</Text><Text style={ui.body}>{detail}</Text></View><Text style={ui.link}>›</Text></Pressable>
  return <Page title="Account security." onBack={onBack} arrowBack>
    <Text style={ui.body}>Manage your sign-in options and check device security availability.</Text>
    <Text style={s.heading}>SIGN-IN PROTECTION</Text>
    {row('Reset Password', 'Verify your current password before choosing a new one.', () => setScreen('password'))}
    {row('Change Email', 'Verify your email change through your inboxes.', () => setScreen('email'))}
    {row('Passkey', Platform.OS === 'android' ? 'Create and manage account passkeys' : 'Explore passkey screens · UI preview only', () => setScreen('passkey'))}
    <Text accessibilityRole="header" style={s.heading}>SECURITY AUTHENTICATION</Text>
    <Pressable accessibilityRole="switch" accessibilityLabel="App PIN, off, preview setup only" accessibilityHint="Opens the Set PIN preview. Cannot enable an app lock in this build." accessibilityState={{ checked: false }} aria-checked={false} onPress={() => setScreen('pin')} style={s.row}>
      <View style={{ flex: 1 }}><Text style={s.title}>App PIN</Text><Text style={ui.body}>Off · Preview six-digit setup</Text></View><View style={s.track}><View style={s.thumb} /></View>
    </Pressable>
    <Text style={ui.body}>{pinUnavailable}</Text>
    <View style={s.row}>
      <View style={{ flex: 1 }}><Text style={s.title}>Biometrics</Text><Text style={ui.body}>Off · Not enabled</Text></View>
      <Pressable accessibilityRole="switch" accessibilityLabel="Biometrics, unavailable" accessibilityState={{ checked: false, disabled: true }} aria-checked={false} disabled style={s.track}><View style={s.thumb} /></Pressable>
    </View>
    <Message text={biometrics?.message || 'Checking device capability…'} error={biometrics?.state === 'error'} />
    {biometrics?.state === 'error' && row('Retry capability check', 'Check this device again without authenticating.', () => setRetry(retry + 1))}
    <Text style={s.heading}>OTHER OPTIONS</Text>
    {row('Device Management', 'Coming Soon', () => setNotice('Device Management'))}
    {row('Google', 'Coming Soon', () => setNotice('Google'))}
    {row('Delete account', 'Permanently remove your account and data', () => setScreen('deletion'), true)}
    <ConfirmDialog visible={!!notice} title={notice} message="Coming Soon. No settings or account connections have been changed." confirmLabel="Understood" onConfirm={() => setNotice('')} onCancel={() => setNotice('')} />
  </Page>
}
const s = StyleSheet.create({
  heading: { color: '#FFD399', fontSize: 14, fontWeight: '700', letterSpacing: 1.2, marginTop: 28, marginBottom: 8 },
  row: { minHeight: 76, paddingVertical: 18, gap: 16, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: '#B3C9EA33' },
  title: { color: '#EFF4FA', fontSize: 18, fontWeight: '600', marginBottom: 6 },
  track: { width: 52, height: 32, borderRadius: 18, borderWidth: 1, borderColor: '#B3C9EA66', backgroundColor: '#17263B', justifyContent: 'center', padding: 4 },
  thumb: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#BCCADE' },
})
