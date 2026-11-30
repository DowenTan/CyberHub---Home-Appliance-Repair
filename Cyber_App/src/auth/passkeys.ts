import { NativeModules, Platform } from 'react-native'
import { supabase } from '../../lib/supabase'

const rpId = 'cyberhub-app.pages.dev'
const api = supabase.auth.passkey
export type AccountPasskey = NonNullable<Awaited<ReturnType<typeof api.list>>['data']>[number]

export function supportsAndroidPasskeys() {
  return Platform.OS === 'android' && Number(Platform.Version) >= 28 && !!NativeModules.Passkey
}

async function nativePasskey() {
  if (!supportsAndroidPasskeys()) throw new Error('Passkeys are unavailable on this device.')
  return (await import('react-native-passkey')).Passkey
}

export function passkeyErrorMessage(error: unknown, fallback: string) {
  const code = (error as { error?: string })?.error
  if (code === 'UserCancelled') return ''
  if (code === 'NoCredentials') return 'No passkey found on this device. Sign in another way.'
  return fallback
}

export async function signInWithPasskey() {
  const native = await nativePasskey()
  const { data, error } = await api.startAuthentication()
  if (error || !data || data.options.rpId !== rpId) throw new Error('Invalid authentication challenge.')
  const result = await native.get({ ...data.options, rpId } as Parameters<typeof native.get>[0])
  if (!result.rawId || result.type !== 'public-key') throw new Error('Invalid passkey response.')
  const verified = await api.verifyAuthentication({
    challengeId: data.challenge_id,
    credential: {
      id: result.id, rawId: result.rawId, type: 'public-key',
      response: result.response, clientExtensionResults: result.clientExtensionResults ?? {},
    } as Parameters<typeof api.verifyAuthentication>[0]['credential'],
  })
  if (verified.error || !verified.data?.session) throw new Error('Passkey verification failed.')
}

export async function registerPasskey(owner: string) {
  const native = await nativePasskey()
  await requireOwner(owner)
  const { data, error } = await api.startRegistration()
  if (error || !data || data.options.rp.id !== rpId) throw new Error('Invalid registration challenge.')
  const result = await native.create(data.options as Parameters<typeof native.create>[0])
  if (!result.rawId || result.type !== 'public-key') throw new Error('Invalid passkey response.')
  await requireOwner(owner)
  const verified = await api.verifyRegistration({
    challengeId: data.challenge_id,
    credential: {
      id: result.id, rawId: result.rawId, type: 'public-key',
      response: result.response, clientExtensionResults: result.clientExtensionResults ?? {},
    } as Parameters<typeof api.verifyRegistration>[0]['credential'],
  })
  if (verified.error || !verified.data) throw new Error('Passkey registration failed.')
}

async function requireOwner(owner: string) {
  const { data, error } = await supabase.auth.getSession()
  if (error || data.session?.user.id !== owner) throw new Error('Sign in again to continue.')
}

export async function listPasskeys(owner: string) {
  await requireOwner(owner)
  const { data, error } = await api.list()
  if (error || !data) throw new Error('Could not load passkeys.')
  return data
}

export async function removePasskey(owner: string, passkeyId: string) {
  await requireOwner(owner)
  const { error } = await api.delete({ passkeyId })
  if (error) throw new Error('Could not remove the passkey.')
}
