import { supabase } from '../../lib/supabase'

export type RepairSubmission = { request_id: string; appliance_id: string; address_id: string; title: string; description: string; contact_name: string; contact_phone: string }
export type RepairDetails = {
  repair: { id: string; booking_number: string; issue_title: string; issue_description: string; status: string; created_at: string; scheduled_start_at?: string | null; cancelled_at?: string | null; cancellation_reason?: string | null };
  appliance: { brand: string; category: string; model: string | null } | null;
  address: { recipient_name: string; phone: string; address_line_1: string; address_line_2?: string | null; city: string; state: string; postcode: string; country: string } | null;
  payment: { state: string; amount: string | null; currency: string | null; invoice_reference: string | null; available: boolean };
  assignment: { state: string };
  cancellation: { eligible: boolean; enabled: boolean; reason: string };
}
export async function request(method: 'GET' | 'POST', path: string, owner: string, body?: object, photo = false) {
  const configured = process.env.EXPO_PUBLIC_API_URL
  if (!configured) throw new Error('Repair service is not configured in this build. Your details have been kept.')
  const url = new URL(configured)
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(__DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)))) throw new Error('Repair service configuration is invalid.')
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session?.access_token || data.session.user.id !== owner) throw new Error('Sign in again to continue.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const send = (token: string) => fetch(`${configured.replace(/\/$/, '')}/repairs${path}`, { method, signal: controller.signal, redirect: 'error', ...(photo ? { cache: 'no-store' as const } : {}), headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    let response = await send(data.session.access_token)
    if (photo && response.status === 401) {
      const refreshed = await supabase.auth.refreshSession()
      if (refreshed.error || refreshed.data.session?.user.id !== owner || !refreshed.data.session?.access_token || controller.signal.aborted) throw new Error('Sign in again to continue.')
      response = await send(refreshed.data.session.access_token)
    }
    if (response.status === 401 || response.status === 403) throw new Error('Sign in with an active account to access this request.')
    if (response.status === 404) throw new Error('This repair request is unavailable for your account.')
    if (response.status === 409) throw new Error('This request changed or is no longer eligible. Refresh before retrying.')
    if (response.status === 422) throw new Error('Check your repair details and service address before trying again.')
    if (!response.ok) throw new Error('Repair service unavailable. Refresh or retry the same request; no payment was made.')
    if (!photo) return await response.json()
    if (response.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') throw new Error('Photo unavailable')
    const blob = await response.blob()
    if (!blob.size || blob.size > 5 * 1024 * 1024 || controller.signal.aborted) throw new Error('Photo unavailable')
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      const abort = () => { reader.abort(); reject(new Error('Photo unavailable')) }
      controller.signal.addEventListener('abort', abort, { once: true })
      reader.onloadend = () => controller.signal.removeEventListener('abort', abort)
      reader.onload = () => typeof reader.result === 'string' && reader.result.startsWith('data:image/jpeg;base64,') ? resolve(reader.result) : reject(new Error('Photo unavailable'))
      reader.onerror = () => reject(new Error('Photo unavailable'))
      reader.readAsDataURL(blob)
    })
  } finally { clearTimeout(timer) }
}
export async function getTechnicianPhoto(owner: string, repairId: string): Promise<string> {
  return request('GET', `/${encodeURIComponent(repairId)}/technician-photo`, owner, undefined, true)
}
export async function submitRepair(owner: string, body: RepairSubmission) {
  const result = await request('POST', '', owner, body)
  if (result.id !== body.request_id) throw new Error('Submission could not be confirmed. Retry the same request.')
  return result.id as string
}
export async function getRepair(owner: string, id: string): Promise<RepairDetails> {
  const result = await request('GET', `/${encodeURIComponent(id)}`, owner)
  if (result.repair?.id !== id || typeof result.repair.status !== 'string' || typeof result.payment?.state !== 'string' || typeof result.assignment?.state !== 'string' || typeof result.cancellation?.eligible !== 'boolean' || typeof result.cancellation?.enabled !== 'boolean') throw new Error('Repair details could not be verified. Please refresh.')
  return result
}
export async function cancelRepair(owner: string, id: string, reason: string) {
  const result = await request('POST', `/${encodeURIComponent(id)}/cancel`, owner, { reason })
  if (result.id !== id || result.status !== 'cancelled') throw new Error('Cancellation could not be confirmed. Please refresh.')
}
