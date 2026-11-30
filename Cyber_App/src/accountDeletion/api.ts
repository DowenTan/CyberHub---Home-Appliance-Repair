export const accountDeletionEnabled = process.env.EXPO_PUBLIC_ACCOUNT_DELETION_ENABLED === 'true'
export type DeletionStatus = { enabled: boolean; state: 'active' | 'pending_deletion' | 'deleted'; deletion_requested_at?: string; deletion_scheduled_at?: string; restored_at?: string; active_repairs: number; verification_methods: string[] }
export type DeletionConfirmation = { state: 'pending_deletion'; deletion_scheduled_at: string; deletion_requested_at?: string }
export type DeletionProof = { verification_token: string; expires_at: string; deletion_scheduled_at?: string }
const unavailable = 'Account deletion is not available in this build. No request has been submitted.'
const unconfirmed = 'Could not confirm the account status. Check your connection and retry.'
const dateValid = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))

async function call(token: string, route: string, body?: object) {
  if (!accountDeletionEnabled) throw new Error(unavailable)
  const configured = process.env.EXPO_PUBLIC_API_URL
  if (!configured) throw new Error(unavailable)
  const url = new URL(configured)
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(__DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)))) throw new Error(unavailable)
  if (!token) throw new Error('Sign in again to continue.')
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${configured.replace(/\/$/, '')}/account/delete/${route}`, {
      method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: controller.signal, redirect: 'error',
    })
    if (!response.ok) throw new Error(response.status === 503 ? unavailable : route === 'verify' ? "That didn't work. Please try again." : unconfirmed)
    return await response.json()
  } catch (error) {
    if (error instanceof Error && [unavailable, unconfirmed, "That didn't work. Please try again."].includes(error.message)) throw error
    throw new Error(unconfirmed)
  } finally { clearTimeout(timer) }
}
export async function deletionStatus(token: string): Promise<DeletionStatus> {
  const result = await call(token, 'status')
  if (!result || result.enabled !== true || !['active', 'pending_deletion', 'deleted'].includes(result.state) || !Number.isInteger(result.active_repairs) || result.active_repairs < 0 || !Array.isArray(result.verification_methods) || (result.state === 'pending_deletion' && !dateValid(result.deletion_scheduled_at))) throw new Error(unconfirmed)
  return result
}
export async function verifyDeletion(token: string, password: string, purpose: 'request' | 'restore'): Promise<DeletionProof> {
  const result = await call(token, 'verify', { password, purpose })
  if (!result || typeof result.verification_token !== 'string' || !result.verification_token || !dateValid(result.expires_at) || (purpose === 'request' && !dateValid(result.deletion_scheduled_at))) throw new Error(unconfirmed)
  return result
}
export async function requestDeletion(token: string, proof: string, activeRepairs: boolean, key: string): Promise<DeletionConfirmation> {
  const result = await call(token, 'request', { verification_token: proof, acknowledged: true, acknowledge_active_repairs: activeRepairs, idempotency_key: key })
  if (!result || result.state !== 'pending_deletion' || !dateValid(result.deletion_scheduled_at)) throw new Error(unconfirmed)
  return result
}
export async function restoreDeletion(token: string, proof: string, key: string): Promise<void> {
  const result = await call(token, 'restore', { verification_token: proof, idempotency_key: key })
  if (!result || result.state !== 'active') throw new Error(unconfirmed)
}
// A retry identifier, never a credential or proof of identity. No extra native dependency.
export function deletionOperationId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const random = Math.floor(Math.random() * 16)
    return (char === 'x' ? random : (random & 3) | 8).toString(16)
  })
}
