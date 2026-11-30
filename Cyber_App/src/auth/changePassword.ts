import type { LocaleChoice } from '../appearance/tokens'
import { createPasswordClient } from '../../lib/supabase'
import { registrationPasswordError, containsSqlInjection } from './passwordRules'

type Input = { locale?: LocaleChoice; userId: string; email: string; currentPassword: string; password: string; confirmation: string; isCurrentAccount: () => boolean }
function safeError(code?: string) {
  if (code === 'invalid_credentials') return 'Your current password is incorrect. Please try again.'
  if (code === 'insufficient_aal' || code?.startsWith('mfa_') || code?.startsWith('reauthentication_')) return 'Additional account verification is required. This screen cannot complete that verification. Contact support for help changing your password.'
  if (code === 'weak_password') return 'Choose a stronger password that meets your account security requirements.'
  if (code === 'same_password') return 'Choose a new password different from your current password.'
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') return 'Too many attempts. Wait a moment before trying again.'
  return 'Unable to confirm the password change. Check your connection and try again.'
}

export function createPasswordChange() {
  let busy = false
  return async (input: Input): Promise<{ error: string }> => {
    if (busy) return { error: 'A password change is already in progress.' }
    if (containsSqlInjection(input.currentPassword) || containsSqlInjection(input.password) || containsSqlInjection(input.confirmation)) {
      return { error: 'Invalid character sequence or SQL injection attempt detected.' }
    }
    const validation = !input.currentPassword ? 'Enter your current password.' : registrationPasswordError(input.password, input.confirmation, input.locale) || (input.password === input.currentPassword ? 'Choose a new password different from your current password.' : '')
    if (validation) return { error: validation }
    if (!input.userId || !input.email || !input.isCurrentAccount()) return { error: 'Sign in again before changing your password.' }
    busy = true
    let client: ReturnType<typeof createPasswordClient> | undefined
    try {
      client = createPasswordClient()
      const verified = await client.auth.signInWithPassword({ email: input.email, password: input.currentPassword })
      if (verified.error) return { error: safeError(verified.error.code) }
      if (!verified.data.session || verified.data.user?.id !== input.userId || !input.isCurrentAccount()) return { error: 'Your account session changed. Sign in again before changing your password.' }
      const updated = await client.auth.updateUser({ password: input.password })
      if (updated.error) return { error: safeError(updated.error.code) }
      if (updated.data.user?.id !== input.userId || !input.isCurrentAccount()) return { error: 'Your account session changed. Sign in again to check your password change.' }
      return { error: '' }
    } catch { return { error: safeError() } }
    finally {
      // Revoke only the short-lived verification session, never the main session.
      try { await client?.auth.signOut({ scope: 'local' }) } catch { /* Never expose auth error payloads. */ }
      try { await client?.auth.dispose() } catch { /* No persistent storage or refresh timer is used. */ }
      busy = false
    }
  }
}
