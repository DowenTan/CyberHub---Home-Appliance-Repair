import { supabase } from '../../lib/supabase'
import { validCoordinates, type Coordinates } from './location'

export type GeocodedAddress = Coordinates & { label: string; street: string; city: string; state: string; postcode: string; country: string }

function isAddress(value: unknown): value is GeocodedAddress {
  if (!value || typeof value !== 'object') return false
  const address = value as Record<string, unknown>
  return validCoordinates(address.latitude, address.longitude) &&
    ['label', 'street', 'city', 'state', 'postcode', 'country'].every(key => typeof address[key] === 'string')
}

async function lookup(path: string, signal: AbortSignal) {
  const configured = process.env.EXPO_PUBLIC_API_URL
  if (!configured) throw new Error('Address lookup is not configured in this build.')
  const url = new URL(configured)
  const local = __DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !local)) throw new Error('Address lookup configuration is invalid.')
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session?.access_token) throw new Error('Sign in again to look up an address.')
  const response = await fetch(`${configured.replace(/\/$/, '')}/geocoding/${path}`, {
    redirect: 'error', signal, headers: { Authorization: `Bearer ${data.session.access_token}` },
  })
  if (!response.ok) throw new Error('Address lookup failed. Try again or enter the address manually.')
  return response.json()
}

export async function searchAddresses(query: string, signal: AbortSignal): Promise<GeocodedAddress[]> {
  const result = await lookup(`search?q=${encodeURIComponent(query)}`, signal)
  return Array.isArray(result) ? result.filter(isAddress) : []
}

export async function reverseAddress(pin: Coordinates, signal: AbortSignal): Promise<GeocodedAddress | null> {
  const result = await lookup(`reverse?lat=${pin.latitude}&lon=${pin.longitude}`, signal)
  return isAddress(result) ? result : null
}
