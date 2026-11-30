import { Platform } from 'react-native'
import Constants from 'expo-constants'
import type { NotificationResponse } from 'expo-notifications'
import { Device, Notifications, nativeBuildMessage } from '../permissions/nativeCapabilities'
import { supabase } from '../../lib/supabase'

let activeUser: string | null = null
let registration: { userId: string; promise: Promise<string> } | null = null
if (Notifications) Notifications.setNotificationHandler({
  handleNotification: async notification => {
    const show = !!activeUser && notification.request.content.data?.user_id === activeUser
    return { shouldPlaySound: show, shouldSetBadge: false, shouldShowBanner: show, shouldShowList: show }
  },
})
export function setPushUser(userId: string | null) { activeUser = userId }
export async function prepareNotificationChannel() {
  if (Platform.OS === 'android' && Notifications) await Notifications.setNotificationChannelAsync('updates', {
    name: 'CyberHub updates', importance: Notifications.AndroidImportance.DEFAULT,
  })
}
function installationId() {
  let id = localStorage.getItem('cyberhub.installation')
  if (!id) {
    id = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
      const value = Math.floor(Math.random() * 16)
      return (character === 'x' ? value : (value & 3) | 8).toString(16)
    })
    localStorage.setItem('cyberhub.installation', id)
  }
  return id
}
export function registerPush(userId: string): Promise<string> {
  if (activeUser !== userId) return Promise.resolve('')
  if (registration) {
    if (registration.userId === userId) return registration.promise
    return registration.promise.catch(() => '').then(() => registerPush(userId))
  }
  const promise = registerDevice(userId).finally(() => { if (registration?.promise === promise) registration = null })
  registration = { userId, promise }
  return promise
}
async function registerDevice(userId: string): Promise<string> {
  if (Platform.OS === 'web') return 'Push alerts are available in the mobile app. Your in-app inbox is active.'
  if (!Device || !Notifications) return nativeBuildMessage
  if (!Device.isDevice || Constants.appOwnership === 'expo') return 'Push alerts require a development build on a physical device.'
  await prepareNotificationChannel()
  const permission = await Notifications.getPermissionsAsync()
  if (activeUser !== userId) return ''
  if (!permission.granted && permission.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) {
    const id = localStorage.getItem('cyberhub.installation')
    if (id) {
      const { error } = await supabase.from('user_devices').delete().eq('user_id', userId).eq('installation_id', id)
      if (error) throw error
    }
    return 'Push permission is off. You can still read updates in your inbox.'
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId
  if (!projectId) throw new Error('The mobile push project is not configured.')
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data
  if (activeUser !== userId) return ''
  const id = installationId()
  const changes = { platform: Platform.OS, push_token: token, is_active: true, last_seen_at: new Date().toISOString() }
  // Only update columns granted to mobile clients; ownership fields are insert-only.
  const updateOwnDevice = () => supabase.from('user_devices').update(changes)
    .eq('user_id', userId).eq('installation_id', id).eq('provider', 'expo').select('id').maybeSingle()
  const existing = await updateOwnDevice()
  if (existing.error) throw existing.error
  if (activeUser !== userId) return ''
  if (!existing.data) {
    const { error } = await supabase.from('user_devices').insert({ ...changes, user_id: userId, installation_id: id, provider: 'expo' })
    if (error) {
      if (error.code !== '23505' || activeUser !== userId) throw error
      const retry = await updateOwnDevice()
      if (retry.error || !retry.data) throw retry.error || error
    }
  }
  return activeUser === userId ? 'Push alerts are enabled on this device.' : ''
}
export async function unregisterPush(userId: string) {
  activeUser = null
  await registration?.promise.catch(() => {})
  if (Platform.OS === 'web') return
  const id = localStorage.getItem('cyberhub.installation')
  if (id) {
    const { error } = await supabase.from('user_devices').delete().eq('user_id', userId).eq('installation_id', id).eq('provider', 'expo')
    if (error) throw new Error('Could not unregister push alerts. Reconnect and retry signing out.')
  }
  activeUser = null
  await Notifications?.dismissAllNotificationsAsync()
}
export function subscribeToPush(userId: string, onOpen: () => void, onReceive: () => void) {
  if (!Notifications) return () => {}
  const notifications = Notifications
  const open = (response: NotificationResponse | null) => {
    if (response?.notification.request.content.data?.user_id !== userId) return
    onOpen()
    void notifications.clearLastNotificationResponseAsync()
  }
  let active = true
  void Notifications.getLastNotificationResponseAsync().then(response => { if (active) open(response) }).catch(() => {})
  const received = Notifications.addNotificationReceivedListener(notification => {
    if (notification.request.content.data?.user_id === userId) onReceive()
  })
  const response = Notifications.addNotificationResponseReceivedListener(open)
  return () => { active = false; received.remove(); response.remove() }
}
