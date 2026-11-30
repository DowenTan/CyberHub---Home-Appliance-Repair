import { useEffect, useRef, useState } from 'react'
import { AppState, Linking, Platform, Text } from '../appearance/primitives'
import { Camera, Notifications, nativeBuildMessage } from './nativeCapabilities'
import { GlassCard } from '../shared/Glass'
import { Button, Message, Page, ui } from '../shared/ui'
import { prepareNotificationChannel } from '../notifications/push'
import StartupLoading from '../shared/StartupLoading'

export default function PermissionGate({ onComplete, startup = false }: { onComplete: () => void; startup?: boolean }) {
  const [checking, setChecking] = useState(true)
  const complete = useRef(onComplete)
  complete.current = onComplete
  const [camera, setCamera] = useState(Camera ? 'Not requested' : 'App update required')
  const [notification, setNotification] = useState(Platform.OS === 'web' ? 'Available in the mobile app' : Notifications ? 'Not requested' : 'App update required')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [requested, setRequested] = useState(false)
  const lock = useRef(false)
  const refresh = async () => {
    let cameraAllowed = false
    let notificationAllowed = Platform.OS === 'web'
    if (Camera) {
      const cameraPermission = await Camera.getCameraPermissionsAsync()
      cameraAllowed = cameraPermission.granted
      setCamera(cameraPermission.granted ? 'Allowed' : cameraPermission.status === 'denied' ? 'Off — text records still work' : 'Not requested')
    }
    if (Notifications) {
      const value = await Notifications.getPermissionsAsync()
      notificationAllowed = value.granted || value.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
      setNotification(value.granted || value.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL ? 'Allowed' : value.status === 'denied' ? 'Off — your inbox still works' : 'Not requested')
    }
    if (startup && cameraAllowed && notificationAllowed) complete.current()
    return cameraAllowed && notificationAllowed
  }
  useEffect(() => {
    void refresh().catch(() => {}).finally(() => setChecking(false))
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh().catch(() => {}) })
    return () => listener.remove()
  }, [])
  async function request() {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    const errors: string[] = []
    if (Notifications) {
      try {
        await prepareNotificationChannel()
        let permission = await Notifications.getPermissionsAsync()
        if (!permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync()
        setNotification(permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL ? 'Allowed' : 'Off — your inbox still works')
      } catch { setNotification('Unavailable'); errors.push('Notification permission could not be requested.') }
    }
    if (Camera) try {
      let permission = await Camera.getCameraPermissionsAsync()
      if (!permission.granted && permission.canAskAgain) permission = await Camera.requestCameraPermissionsAsync()
      setCamera(permission.granted ? 'Allowed' : 'Off — text records still work')
    } catch { setCamera('Unavailable'); errors.push('Camera permission could not be requested.') }
    setError(errors.join(' ')); setRequested(true); setBusy(false); lock.current = false
    if (!errors.length) { const allowed = await refresh().catch(() => false); if (allowed && !startup) complete.current() }
  }
  if (checking) return <StartupLoading />
  return <Page title={startup ? "Make yourself at home." : "App permissions."}>
    <Text style={ui.body}>Choose the permissions you’re comfortable with before entering CyberHub. You can use the app even if you decline.</Text>
    {(!Camera || (Platform.OS !== 'web' && !Notifications)) && <Message text={nativeBuildMessage} />}
    <GlassCard style={ui.card}><Text style={ui.label}>Notifications</Text><Text style={ui.body}>Receive record and service updates after signing in.</Text><Message text={notification} /></GlassCard>
    <GlassCard style={ui.card}><Text style={ui.label}>Camera</Text><Text style={ui.body}>Allow camera access for appliance photo features. Permission does not start the camera or take a photo.</Text><Message text={camera} /></GlassCard>
    <Message text={error} error />
    {(camera !== 'Allowed' || (Platform.OS !== 'web' && notification !== 'Allowed')) && <Button title={requested ? 'Review permissions again' : 'Set up permissions'} busy={busy} onPress={() => void request()} />}
    {(requested || !startup) && Platform.OS !== 'web' && <Button title="Open system settings" secondary onPress={() => { void Linking.openSettings().catch(() => setError('Open your device settings to manage permissions.')) }} />}
    <Button title={!startup ? 'Done' : requested ? 'Continue to CyberHub' : 'Continue without permissions'} disabled={busy} secondary onPress={onComplete} />
  </Page>
}
