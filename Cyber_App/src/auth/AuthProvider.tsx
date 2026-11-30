import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { AppState } from 'react-native'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { setPushUser, unregisterPush } from '../notifications/push'
import { accountRole } from './accountRole'
import { withSessionTimeout } from './sessionRequest'
import { resolveApiBase } from '../chat/mobileChat'
import { accountDeletionEnabled, deletionStatus, type DeletionStatus, type DeletionConfirmation } from '../accountDeletion/api'

export type Account = { id: string; fullName: string; role: 'user' | 'technician' | 'admin'; phone: string; avatarPath: string; employeeCode?: string }
type AuthState = { session: Session | null; account: Account | null; deletion: DeletionStatus | null; deletionCompleted: boolean; restrictAccount: (result: DeletionConfirmation, completed?: boolean) => void; loading: boolean; error: string; reload: () => Promise<void>; applyProfile: (profile: { id: string; full_name: string | null; phone: string | null; avatar_path?: string | null }) => void; signOut: (options?: { skipPushCleanup?: boolean }) => Promise<void> }
const Context = createContext<AuthState | null>(null)

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deletion, setDeletion] = useState<DeletionStatus | null>(null)
  const [deletionCompleted, setDeletionCompleted] = useState(false)
  const version = useRef(0)
  const loadedUser = useRef<string | null>(null)
  useEffect(() => { setPushUser(account?.id ?? null); return () => setPushUser(null) }, [account?.id])
  const load = useCallback(async (next: Session | null, background = false) => {
    const request = ++version.current
    const preserveScreen = background && !!next && loadedUser.current === next.user.id
    setSession(next); setError('')
    if (!preserveScreen) { loadedUser.current = null; setAccount(null); setDeletion(null); setDeletionCompleted(false) }
    if (!next) { setLoading(false); return }
    if (!preserveScreen) setLoading(true)
    try {
      if (accountDeletionEnabled) {
        const status = await withSessionTimeout(deletionStatus(next.access_token))
        if (request !== version.current) return
        if (status.state !== 'active') {
          loadedUser.current = null; setAccount(null); setPushUser(null); setDeletion(status)
          return
        }
        setDeletion(null); setDeletionCompleted(false)
      }
      // 1. Fetch profile and user roles safely
      let profileData: { id: string; full_name?: string | null; phone?: string | null; avatar_path?: string | null; account_status?: string | null } | null = null
      let linkedCode = ''
      let rolesData: { role: string }[] = []

      try {
        const [profileRes, rolesRes, linkedTechRes] = await withSessionTimeout(Promise.allSettled([
          supabase.from('profiles').select('id,full_name,phone,avatar_path,account_status').eq('id', next.user.id).maybeSingle(),
          supabase.from('user_roles').select('role').eq('user_id', next.user.id),
          supabase.from('technician_profiles').select('employee_code').eq('user_id', next.user.id).maybeSingle(),
        ]))
        if (profileRes.status === 'fulfilled' && profileRes.value.data) {
          profileData = profileRes.value.data
        }
        if (linkedTechRes.status === 'fulfilled') linkedCode = linkedTechRes.value.data?.employee_code?.trim().toUpperCase() || ''
        if (rolesRes.status === 'fulfilled' && rolesRes.value.data) {
          rolesData = rolesRes.value.data
        }
      } catch {}

      // 2. If profile is missing (new registration or trigger not yet run), auto-upsert
      const meta = next.user.user_metadata || {}
      const fallbackName = meta.full_name || (next.user.email ? next.user.email.split('@')[0] : 'Member')
      if (!profileData) {
        try {
          const upsertRes = await supabase.from('profiles').upsert({
            id: next.user.id,
            full_name: fallbackName,
            phone: next.user.phone || '',
            account_status: 'active'
          }).select('id,full_name,phone,avatar_path,account_status').maybeSingle()
          if (upsertRes.data) {
            profileData = upsertRes.data
          }
        } catch {}
      }
      if (!profileData) {
        profileData = { id: next.user.id, full_name: fallbackName, phone: '', avatar_path: '', account_status: 'active' }
      }

      if (profileData.account_status && profileData.account_status !== 'active') {
        throw new Error('This account is not active. Contact support.')
      }

      const role = accountRole(rolesData, linkedCode, next.user.app_metadata?.role)
      if (role === 'user' && rolesData.length === 0) {
        try {
          await supabase.from('user_roles').upsert({ user_id: next.user.id, role: 'customer' })
        } catch {}
      }

      if (request === version.current) {
        loadedUser.current = next.user.id
        const updated: Account = { id: next.user.id, fullName: profileData.full_name || '', phone: profileData.phone || '', avatarPath: profileData.avatar_path || '', role, employeeCode: linkedCode || undefined }
        setAccount(current => current && (Object.keys(updated) as (keyof Account)[]).every(key => current[key] === updated[key]) ? current : updated)
      }
    } catch (cause) {
      if (request === version.current) {
        loadedUser.current = null; setAccount(null)
        setError(cause instanceof Error ? cause.message : 'Unable to load your account. Please retry.')
      }
    } finally { if (request === version.current) setLoading(false) }
  }, [])
  useEffect(() => {
    let active = true
    let eventReceived = false
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      eventReceived = true
      // Revalidate the account without unmounting forms on routine session events.
      setTimeout(() => { if (active) void load(next, event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') }, 0)
    })
    withSessionTimeout(supabase.auth.getSession()).then(({ data, error }) => {
      if (!active || eventReceived) return
      if (error) { setError('Unable to restore your session. Please retry.'); setLoading(false) } else void load(data.session)
    }).catch(() => { if (active && !eventReceived) { setError('Unable to restore your session. Check your connection and retry.'); setLoading(false) } })
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') supabase.auth.startAutoRefresh(); else supabase.auth.stopAutoRefresh()
    })
    supabase.auth.startAutoRefresh()
    return () => { active = false; version.current++; data.subscription.unsubscribe(); listener.remove(); supabase.auth.stopAutoRefresh() }
  }, [load])
  useEffect(() => {
    const token = session?.access_token
    if (!token || !account) return
    const apiBase = resolveApiBase()
    if (!apiBase) return
    const ping = (offline = false) => {
      void fetch(`${apiBase}/api/auth/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ offline }),
      }).catch(() => {})
    }
    ping(false)
    const timer = setInterval(() => ping(false), 20000)
    const sub = AppState.addEventListener('change', (state) => {
      ping(state !== 'active')
    })
    return () => {
      clearInterval(timer)
      sub.remove()
      ping(true)
    }
  }, [session?.access_token, account])
  const reload = useCallback(async () => {
    const request = ++version.current
    setLoading(true); setError('')
    try {
      const { data, error } = await withSessionTimeout(supabase.auth.getSession())
      if (request !== version.current) return
      if (error) throw error
      await load(data.session)
    } catch {
      if (request === version.current) {
        setError('Unable to restore your session. Check your connection and retry.')
        setLoading(false)
      }
    }
  }, [load])
  const applyProfile = useCallback((profile: { id: string; full_name: string | null; phone: string | null; avatar_path?: string | null }) => {
    setAccount(current => current?.id === profile.id ? { ...current, fullName: profile.full_name || '', phone: profile.phone || '', avatarPath: profile.avatar_path === undefined ? current.avatarPath : profile.avatar_path || '' } : current)
  }, [])
  const restrictAccount = useCallback((result: DeletionConfirmation, completed = false) => {
    version.current++; loadedUser.current = null; setAccount(null); setPushUser(null); setError(''); setLoading(false)
    setDeletion({ ...result, enabled: true, active_repairs: 0, verification_methods: ['password'] }); setDeletionCompleted(completed)
  }, [])
  const signOut = useCallback(async (options?: { skipPushCleanup?: boolean }) => {
    try {
      if (session && !deletion && !options?.skipPushCleanup) await unregisterPush(session.user.id)
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      await load(null)
    } catch (error) {
      setPushUser(account?.id ?? null)
      throw error
    }
  }, [session, account?.id, deletion, load])
  return <Context.Provider value={{ session, account, deletion, deletionCompleted, restrictAccount, loading, error, reload, applyProfile, signOut }}>{children}</Context.Provider>
}
export function useAuth() {
  const value = useContext(Context)
  if (!value) throw new Error('AuthProvider is required')
  return value
}

