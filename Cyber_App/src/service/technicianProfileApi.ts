import { supabase } from '../../lib/supabase'

export const availabilityOptions = ['available', 'busy', 'offline', 'on_leave'] as const
export type Availability = typeof availabilityOptions[number]
export type TechnicianProfile = { user_id: string; bio: string | null; availability_status: Availability; employee_code?: string | null; years_experience?: number; completed_jobs?: number }

export async function technicianProfileRequest(owner: string, body?: { bio: string; availability_status: Availability }): Promise<TechnicianProfile> {
  const configured = process.env.EXPO_PUBLIC_API_URL
  if (!configured) throw new Error('Technician service is not configured in this build.')
  const url = new URL(configured)
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(__DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)))) throw new Error('Technician service configuration is invalid.')
  if (body && (body.bio.length > 1000 || !availabilityOptions.includes(body.availability_status))) throw new Error('Check your technician profile details.')
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session || data.session.user.id !== owner) throw new Error('Sign in again to continue.')
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${configured.replace(/\/$/, '')}/technician/profile`, { method: body ? 'PATCH' : 'GET', redirect: 'error', signal: controller.signal, headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify({ bio: body.bio.trim(), availability_status: body.availability_status }) : undefined })
    if (!response.ok) throw new Error(response.status === 403 ? 'An active technician account is required.' : 'Technician profile could not be confirmed. Retry or refresh before continuing.')
    const { profile } = await response.json()
    if (profile?.user_id !== owner || !availabilityOptions.includes(profile.availability_status) || (profile.bio !== null && typeof profile.bio !== 'string')) throw new Error('Technician profile response is invalid.')
    return profile
  } finally { clearTimeout(timer) }
}
