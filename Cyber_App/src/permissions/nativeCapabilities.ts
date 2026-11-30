import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

export const nativeBuildMessage = 'Install the latest CyberHub development build to enable camera and push notifications. You can continue without them.'

function optionalCapability<T>(moduleName: string, load: () => T): T | null {
  if (Platform.OS !== 'web' && !requireOptionalNativeModule(moduleName)) return null
  try { return load() } catch { return null }
}

// Older development builds may not contain newly added native modules.
export const Device = optionalCapability<typeof import('expo-device')>('ExpoDevice', () => require('expo-device'))
export const Notifications = Platform.OS === 'web' ? null : optionalCapability<typeof import('expo-notifications')>(
  'ExpoNotificationPermissionsModule', () => require('expo-notifications'))
export const Camera = optionalCapability<typeof import('expo-camera')['Camera']>('ExpoCamera', () => require('expo-camera').Camera)
