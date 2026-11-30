export type RecoveryLink = { kind: 'invalid' } | { kind: 'tokens'; access_token: string; refresh_token: string }

export function parseRecoveryLink(raw: string, expected: string): RecoveryLink | null {
  try {
    const url = new URL(raw), target = new URL(expected)
    if (url.protocol !== target.protocol || url.host !== target.host || url.pathname !== target.pathname) return null
    const params = new URLSearchParams(url.hash.slice(1))
    const isNative = url.protocol === 'cyberhub:'
    if (!isNative && url.searchParams.get('recovery') !== '1') return null
    if (raw.length > 16384 || params.get('type') !== 'recovery' || params.has('error') || url.searchParams.has('error')) return { kind: 'invalid' }
    for (const key of ['type', 'access_token', 'refresh_token']) if (params.getAll(key).length !== 1) return { kind: 'invalid' }
    const access_token = params.get('access_token'), refresh_token = params.get('refresh_token')
    return access_token && refresh_token ? { kind: 'tokens', access_token, refresh_token } : { kind: 'invalid' }
  } catch { return null }
}

export function emailError(email: string) {
  if (!email.trim()) return 'Enter your email address.'
  if (!email.includes('@')) return 'Include @ and a domain in your email address.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a complete email address, such as you@gmail.com.'
  return ''
}

export async function requestRecovery(auth: { resetPasswordForEmail: (email: string, options: { redirectTo: string }) => Promise<{ error: unknown }> }, email: string, redirectTo: string) {
  const validation = emailError(email)
  if (validation) throw new Error(validation)
  try {
    const { error } = await auth.resetPasswordForEmail(email.trim(), { redirectTo })
    if (error) throw error
  } catch { throw new Error('Unable to request a reset link. Please wait a moment and try again.') }
}

export async function openRecovery(auth: { setSession: (tokens: { access_token: string; refresh_token: string }) => Promise<{ error: unknown }>; getUser: () => Promise<{ data: { user: unknown }; error: unknown }> }, link: RecoveryLink) {
  try {
    if (link.kind !== 'tokens') throw new Error()
    const { error } = await auth.setSession({ access_token: link.access_token, refresh_token: link.refresh_token })
    if (error) throw error
    const user = await auth.getUser()
    if (user.error || !user.data.user) throw new Error()
  } catch { throw new Error('This reset link is expired or invalid. Request a new link and try again.') }
}
