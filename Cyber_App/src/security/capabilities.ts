import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

type BiometricModule = { hasHardwareAsync: () => Promise<boolean>; isEnrolledAsync: () => Promise<boolean> }
export type BiometricStatus = { state: 'unsupported' | 'missing-module' | 'no-hardware' | 'not-enrolled' | 'available' | 'error'; message: string; canEnable: false }
export const pinUnavailable = 'App PIN is not enabled in this build. Secure storage, attempt limits and a verified app-lock flow are required before a PIN can be saved.'
export function pinError(pin: string, confirmation: string) {
  if (!/^[0-9]{6}$/.test(pin)) return 'Enter exactly six digits for your PIN.'
  if (!/^[0-9]{6}$/.test(confirmation)) return 'Enter exactly six digits for the confirmation code.'
  return pin === confirmation ? '' : 'The confirmation code does not match. Please try again.'
}
export async function inspectBiometrics(): Promise<BiometricStatus> {
  const result = (state: BiometricStatus['state'], message: string): BiometricStatus => ({ state, message, canEnable: false })
  if (Platform.OS === 'web') return result('unsupported', 'Biometric app lock is unavailable on Web. Browser passkeys are a separate sign-in method.')
  try {
    const native = requireOptionalNativeModule<BiometricModule>('ExpoLocalAuthentication')
    if (!native?.hasHardwareAsync || !native?.isEnrolledAsync) return result('missing-module', 'This build does not include the native biometric integration. No device authentication has been requested.')
    if (!await native.hasHardwareAsync()) return result('no-hardware', 'No biometric hardware is available on this device.')
    if (!await native.isEnrolledAsync()) return result('not-enrolled', 'Set up a fingerprint or face in your device settings first. CyberHub app lock is not enabled yet.')
    return result('available', 'Device biometrics are available. Enabling CyberHub app lock is blocked until secure storage and the lock/unlock flow are integrated and verified.')
  } catch { return result('error', 'Unable to check biometric availability. No security settings were changed. Try again.') }
}
