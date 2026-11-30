import { supabase } from '../../lib/supabase'

export async function deleteOwnedRecord(resource: 'notifications' | 'appliances', id: string, owner: string): Promise<{ id: string; unread: boolean }> {
  const configured = process.env.EXPO_PUBLIC_API_URL
  if (!configured) throw new Error('The deletion service is not configured in this build. Your data has been kept.')
  const url = new URL(configured)
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(__DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)))) {
    throw new Error('The deletion service configuration is invalid. Your data has been kept.')
  }
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session?.access_token || data.session.user.id !== owner) throw new Error('Sign in again before deleting this item.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${configured.replace(/\/$/, '')}/${resource}/${encodeURIComponent(id)}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${data.session.access_token}` }, signal: controller.signal, redirect: 'error',
    })
    if (response.status === 409) throw new Error('This appliance has linked service or warranty records, or documents, and cannot be deleted.')
    if (response.status === 401 || response.status === 403) throw new Error('Sign in with an active account before deleting this item.')
    if (response.status === 404) throw new Error('This item is unavailable. Refresh to check its current status.')
    if (!response.ok) throw new Error('Could not confirm deletion. Refresh before retrying.')
    const result = await response.json()
    if (result.id !== id || typeof result.unread !== 'boolean') throw new Error('Could not confirm deletion. Refresh before retrying.')
    return result
  } finally { clearTimeout(timer) }
}
