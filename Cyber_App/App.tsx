import { AppearanceProvider, useAppearance } from './src/appearance/AppearanceProvider'
import AppliancePage from './src/appliances/AppliancePage'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Linking, Platform, StyleSheet, View } from 'react-native'
import SplashIntro from './src/splash/SplashIntro'
import motion from './src/splash/motion.json'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import Dashboard from './src/dashboard/Dashboard'
import { AuthProvider, useAuth } from './src/auth/AuthProvider'
import AuthScreen from './src/auth/AuthScreen'
import RegistrationOtpPage from './src/auth/RegistrationOtpPage'
import { emailChangeRedirect } from './src/profile/ChangeEmailPage'
import { supabase } from './lib/supabase'
import RecoveryPage, { recoveryRedirect } from './src/auth/RecoveryPage'
import { parseRecoveryLink, type RecoveryLink } from './src/auth/recovery'
import PermissionGate from './src/permissions/PermissionGate'
import RecordsPage from './src/records/RecordsPage'
import { Button, Message, Page } from './src/shared/ui'
import ProfilePage from './src/profile/ProfilePage'
import SettingsPage from './src/profile/SettingsPage'
import AboutPage from './src/profile/AboutPage'
import ServiceForm from './src/service/ServiceForm'
import RepairDetailsPage from './src/service/RepairDetailsPage'
import TechnicianJobPage from './src/service/TechnicianJobPage'
import { Transition } from './src/shared/Transition'
import { subscribeToPush } from './src/notifications/push'
import StartupLoading from './src/shared/StartupLoading'
import AccountDeletionPage from './src/accountDeletion/AccountDeletionPage'
import MobileChatNotifications from './src/chat/MobileChatNotifications'
import MembershipPage from './src/membership/MembershipPage'

function Main() {
  const { t } = useAppearance()
  const { account, session, deletion, deletionCompleted, loading, error, reload, signOut } = useAuth()
  const [screen, setScreen] = useState<'dashboard' | 'auth' | 'signup' | 'records' | 'permissions' | 'notifications' | 'appliance-details' | 'add-appliance' | 'add-repair' | 'repair-details' | 'profile' | 'settings' | 'about' | 'membership'>('dashboard')
  const securityOpen = useRef(false)
  securityOpen.current = screen === 'settings'
  const [recovery, setRecovery] = useState<RecoveryLink | 'request' | null>(null)
  const [recoveryVersion, setRecoveryVersion] = useState(0)
  const [checkingLink, setCheckingLink] = useState(true)
  const [emailChangeReturn, setEmailChangeReturn] = useState(false)
  useEffect(() => {
    let active = true
    const receive = (raw: string | null) => {
      if (!active || !raw) return
      try {
        const incoming = new URL(raw)
        const expected = new URL(emailChangeRedirect())
        if (incoming.protocol === expected.protocol && incoming.host === expected.host &&
          incoming.pathname === expected.pathname &&
          (Platform.OS !== 'web' || incoming.searchParams.get('emailChange') === '1')) {
          if (Platform.OS === 'web') window.history.replaceState(null, '', window.location.pathname)
          setEmailChangeReturn(true)
          void supabase.auth.getSession().then(({ data }) => {
            if (active && data.session) return supabase.auth.refreshSession()
          }).catch(() => {})
          return
        }
      } catch { return }
      const parsed = parseRecoveryLink(raw, recoveryRedirect())
      if (!parsed) return
      if (Platform.OS === 'web') window.history.replaceState(null, '', window.location.pathname)
      setRecovery(parsed)
      setRecoveryVersion(value => value + 1)
    }
    const listener = Linking.addEventListener('url', event => receive(event.url))
    if (Platform.OS === 'web') { receive(window.location.href); setCheckingLink(false) }
    else void Linking.getInitialURL().then(receive).catch(() => {}).finally(() => { if (active) setCheckingLink(false) })
    return () => { active = false; listener.remove() }
  }, [])
  const [applianceId, setApplianceId] = useState('')
  const [repairId, setRepairId] = useState('')
  const [dashboardTab, setDashboardTab] = useState('Home')
  const [authNotice, setAuthNotice] = useState('')
  const [pendingRegistrationEmail, setPendingRegistrationEmail] = useState('')
  const [actionError, setActionError] = useState('')
  const [revision, setRevision] = useState(0)
  const home = useCallback(() => setScreen('dashboard'), [])
  useEffect(() => { if (!session && ['records', 'appliance-details', 'add-appliance', 'add-repair', 'repair-details', 'profile'].includes(screen)) home() }, [session, screen, home])
  useEffect(() => { if (account && (screen === 'auth' || screen === 'signup')) home() }, [account, screen, home])
  useEffect(() => {
    if (!account) return
    return subscribeToPush(account.id, () => { if (!securityOpen.current) setScreen('notifications') }, () => setRevision(value => value + 1))
  }, [account?.id])
  if (checkingLink) return <StartupLoading />
  if (recovery) return <RecoveryPage key={`${recovery === 'request' ? 'request' : 'reset'}-${recoveryVersion}`} link={recovery === 'request' ? undefined : recovery} onClose={() => { setRecovery(null); setScreen('auth') }} onDone={async () => {
    if (session) {
      try { await signOut() } catch { throw new Error('Password updated. Please retry returning to Login to close your existing session.') }
    }
    setAuthNotice('Password updated. Sign in with your new password.'); setRecovery(null); setScreen('auth')
  }} />
  if (loading) return <StartupLoading />
  if (deletion) return <AccountDeletionPage key={session?.user.id} pending={deletion} completed={deletionCompleted} onDone={restored => { setRecovery(null); setAuthNotice(restored ? 'Welcome back! Your account has been restored. Sign in to continue.' : 'Sign in to continue.'); setScreen('auth') }} />
  if (error) return <Page title="Unable to load your account"><Message text={error || actionError} error /><Button title="Retry" onPress={() => void reload()} />
    <Button title="Return to preview" secondary onPress={() => { void signOut().catch(error => setActionError(error.message)) }} /><Message text={actionError} error /></Page>
  if (emailChangeReturn) return <Page title="Email change" onBack={() => setEmailChangeReturn(false)}>
    <Message text={session?.user.email ? t('Current account email: {email}. Complete any remaining confirmation links in your inboxes.', { email: session.user.email || '—' }) : 'After confirming both links, sign in with your new email address.'} />
    <Button title="Continue" onPress={() => { setEmailChangeReturn(false); setScreen(session ? 'settings' : 'auth') }} />
  </Page>
  const enter = (content: React.ReactNode) => <Transition identity={screen} fill>{content}</Transition>
  if (pendingRegistrationEmail && !account) return <RegistrationOtpPage email={pendingRegistrationEmail} onBack={() => { setPendingRegistrationEmail(''); setScreen('signup') }} onVerified={() => { setPendingRegistrationEmail(''); home() }} />
  if ((screen === 'auth' || screen === 'signup') && !account) return enter(<AuthScreen onForgot={() => setRecovery('request')} mode={screen === 'signup' ? 'register' : 'login'} notice={authNotice} onBack={() => { setAuthNotice(''); home() }} onSwitch={() => { setAuthNotice(''); setScreen(screen === 'auth' ? 'signup' : 'auth') }} onRegistered={setPendingRegistrationEmail} />)
  if (screen === 'about') return enter(<AboutPage onBack={home} />)
  if (screen === 'membership') return enter(<MembershipPage onBack={home} onSubscribed={() => setRevision(value => value + 1)} />)
  if (screen === 'settings') return enter(<SettingsPage onBack={home} onSignedOut={() => { setAuthNotice('Sign in to check your account status.'); setScreen('auth') }} />)
  if (screen === 'permissions') return enter(<PermissionGate onComplete={home} />)
  if (screen === 'profile' && account) return enter(<ProfilePage key={account.id} onBack={home} />)
  if (screen === 'repair-details' && account) return enter(account.role === 'technician' ? <TechnicianJobPage key={account.id + repairId} id={repairId} onBack={home} /> : <RepairDetailsPage key={account.id + repairId} id={repairId} onBack={home} onChanged={() => setRevision(value => value + 1)} />)
  if (screen === 'records' && account) return enter(<RecordsPage key={account.id} onBack={home} onSaved={() => setRevision(value => value + 1)} />)
  if ((screen === 'add-appliance' || screen === 'appliance-details') && account) return enter(<AppliancePage key={screen + applianceId} id={screen === 'appliance-details' ? applianceId : undefined} onBack={home} onSaved={() => setRevision(value => value + 1)} />)
  if ((screen === 'add-appliance' || screen === 'add-repair') && account) return enter(<ServiceForm key={screen} kind={screen === 'add-appliance' ? 'appliance' : 'repair'} onBack={home} onSaved={() => { setDashboardTab(screen === 'add-appliance' ? 'Appliances' : 'Repairs'); setRevision(value => value + 1); home() }} onAddAppliance={() => { setDashboardTab('Appliances'); setScreen('add-appliance') }} />)
  return (
    <View style={{ flex: 1 }}>
      {enter(<Dashboard onRepairDetails={id => { setRepairId(id); setDashboardTab('Repairs'); setScreen('repair-details') }} onAbout={() => { setDashboardTab('My space'); setScreen('about') }} onMembership={() => { setDashboardTab('My space'); setScreen(account ? 'membership' : 'auth') }} onSettings={() => { setDashboardTab('My space'); setScreen('settings') }} onApplianceDetails={id => { setApplianceId(id); setDashboardTab('Appliances'); setScreen('appliance-details') }} key={`${account?.id ?? 'guest'}-${revision}`} onAuth={() => setScreen('auth')} onRecords={() => setScreen(account ? 'records' : 'auth')} onPermissions={() => setScreen('permissions')} openNotifications={screen === 'notifications'} onNotificationsClose={home} onEditProfile={() => { setDashboardTab('My space'); setScreen(account ? 'profile' : 'auth') }} initialTab={dashboardTab} onTabChange={setDashboardTab} onAddAppliance={() => { setDashboardTab('Appliances'); setScreen(account ? 'add-appliance' : 'auth') }} onAddRepair={() => { setDashboardTab('Repairs'); setScreen(account ? 'add-repair' : 'auth') }} />)}
      <MobileChatNotifications onOpenChat={() => { setDashboardTab('Chat'); setScreen('dashboard') }} />
    </View>
  )
}

function AppContent() {
  const { tokens } = useAppearance()
  const [finished, setFinished] = useState(false)
  const [permissionsReviewed, setPermissionsReviewed] = useState(false)
  return (
    <SafeAreaProvider><AuthProvider><View style={[styles.root, { backgroundColor: tokens.background }]}>
      {!finished ? <SplashIntro onComplete={() => setFinished(true)} /> : !permissionsReviewed
        ? <PermissionGate startup onComplete={() => setPermissionsReviewed(true)} />
        : <Main />}
      <StatusBar style={!finished || tokens.mode === 'dark' ? 'light' : 'dark'} />
    </View></AuthProvider></SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: motion.background },
})


export default function App() { return <AppearanceProvider><AppContent /></AppearanceProvider> }
