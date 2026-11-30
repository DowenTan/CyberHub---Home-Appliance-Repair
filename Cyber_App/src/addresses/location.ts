import { Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

export type Coordinates = { latitude: number; longitude: number }
export type LocationPatch = { latitude: string; longitude: string; street?: string; city?: string; state?: string; postcode?: string; country?: string; replaceAddress?: boolean }
export function validCoordinates(latitude: unknown, longitude: unknown): boolean {
  return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
}
export function parseMapMessage(raw: string, token: string): Coordinates | null {
  try { const p = JSON.parse(raw); return p.type === 'pin' && p.token === token && validCoordinates(p.latitude, p.longitude) ? { latitude: p.latitude, longitude: p.longitude } : null } catch { return null }
}
export function coordinatePatch(p: Coordinates): LocationPatch { return { latitude: p.latitude.toFixed(6), longitude: p.longitude.toFixed(6) } }

function guarded<T>(promise: Promise<T>, signal: AbortSignal, timeout: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => finish(() => reject(new Error('Location request cancelled.')))
    const timer = setTimeout(() => finish(() => reject(new Error('Location request timed out. Please retry or enter coordinates.'))), timeout)
    const finish = (done: () => void) => { clearTimeout(timer); signal.removeEventListener('abort', abort); done() }
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    promise.then(value => finish(() => resolve(value)), error => finish(() => reject(error)))
  })
}
function check(signal: AbortSignal) { if (signal.aborted) throw new Error('Location request cancelled.') }

// Invoked only by the user's GPS button. Never subscribes or requests background access.
export async function requestLocation(signal: AbortSignal, fillAddress = true): Promise<LocationPatch> {
  check(signal)
  if (Platform.OS === 'web') {
    if (!globalThis.navigator?.geolocation) throw new Error('Location is unavailable in this browser. Enter coordinates instead.')
    const position = await guarded(new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Location unavailable. Check browser permission or enter coordinates.')), { timeout: 15000, maximumAge: 0, enableHighAccuracy: false })), signal, 17000)
    check(signal)
    if (!validCoordinates(position.coords.latitude, position.coords.longitude)) throw new Error('Invalid location coordinates.')
    return coordinatePatch(position.coords)
  }
  if (!requireOptionalNativeModule('ExpoLocation')) throw new Error('Update your CyberHub app to use GPS, or enter coordinates manually.')
  const Location = require('expo-location') as typeof import('expo-location')
  let permission = await guarded(Location.getForegroundPermissionsAsync(), signal, 15000)
  check(signal)
  if (!permission.granted && permission.canAskAgain) permission = await guarded(Location.requestForegroundPermissionsAsync(), signal, 30000)
  check(signal)
  if (!permission.granted) throw new Error('Location permission denied. Enable it in Settings or enter coordinates manually.')
  const position = await guarded(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), signal, 20000)
  check(signal)
  if (!validCoordinates(position.coords.latitude, position.coords.longitude)) throw new Error('Invalid location coordinates.')
  const patch = coordinatePatch(position.coords)
  if (!fillAddress) return patch
  try {
    const [address] = await guarded(Location.reverseGeocodeAsync(position.coords), signal, 8000)
    check(signal)
    if (address) {
      const fields = { street: [address.streetNumber, address.street].filter(Boolean).join(' '), city: address.city || address.subregion, state: address.region, postcode: address.postalCode, country: address.country }
      for (const [key, value] of Object.entries(fields)) if (typeof value === 'string' && value.trim()) Object.assign(patch, { [key]: value.trim() })
    }
  } catch { check(signal) /* Coordinates remain useful when geocoding is unavailable. */ }
  return patch
}
