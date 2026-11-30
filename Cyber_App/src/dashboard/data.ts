import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { supabase } from '../../lib/supabase'
import { deleteOwnedRecord } from '../shared/backend'
import type { Account } from '../auth/AuthProvider'
import type { NotificationItem } from '../notifications/types'

type Appliance = { id: string; category: string; brand: string; model?: string | null; warranty_expiry_date?: string | null }
type Repair = { id: string; issue_title: string; status: string; appliance_id?: string | null; scheduled_start_at?: string | null }
export function useDashboardData(account: Account | null) {
  const [appliances, setAppliances] = useState<Appliance[]>([])
  const [repairs, setRepairs] = useState<Repair[]>([])
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [recordCount, setRecordCount] = useState(0)
  const [loading, setLoading] = useState(!!account)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [error, setError] = useState('')
  const [markingRead, setMarkingRead] = useState(false)
  const [notificationError, setNotificationError] = useState('')
  const [unreadCount, setUnreadCount] = useState(0)
  const mutation = useRef<object | null>(null)
  const notificationRevision = useRef(0)
  const generation = useRef(0)
  const inFlight = useRef<number | null>(null)
  const reload = useCallback(async () => {
    if (!account || inFlight.current !== null) return
    const current = ++generation.current
    const revision = notificationRevision.current
    inFlight.current = current
    setLoading(true); setError('')
    try {
      const results = await Promise.all([
        supabase.from('appliances').select('id,category,brand,model,warranty_expiry_date').eq('owner_id', account.id).is('archived_at', null),
        account.role === 'technician'
          ? supabase.from('job_assignments').select('repair_requests(id,issue_title,status,appliance_id,scheduled_start_at)').eq('technician_id', account.id).in('assignment_status', ['offered', 'accepted'])
          : supabase.from('repair_requests').select('id,issue_title,status,appliance_id,scheduled_start_at').eq('customer_id', account.id),
        supabase.from('notifications').select('id,title,body,notification_type,read_at,created_at,repair_request_id,data').eq('user_id', account.id).order('created_at', { ascending: false }).limit(100),
        supabase.from('records').select('id', { count: 'exact', head: true }).eq('owner_id', account.id),
        supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', account.id).is('read_at', null),
      ])
      const failed = results.find(result => result.error)
      if (failed?.error) throw failed.error
      if (typeof results[4].count !== 'number') throw new Error('Unread count unavailable')
      if (current !== generation.current) return
      setAppliances(results[0].data ?? [])
      const jobs = results[1].data as unknown as (Repair | { repair_requests: Repair | null })[]
      setRepairs(account.role === 'technician' ? jobs.flatMap(item => 'repair_requests' in item && item.repair_requests ? [item.repair_requests] : []) : jobs as Repair[])
      if (revision === notificationRevision.current) setNotifications((results[2].data ?? []).map(row => ({ id: row.id, title: row.title, body: row.body,
        category: row.notification_type || 'update', time: '', createdAt: row.created_at, repairRequestId: row.repair_request_id, applianceId: typeof row.data?.appliance_id === 'string' ? row.data.appliance_id : null, read: !!row.read_at })))
      if (revision === notificationRevision.current) setUnreadCount(results[4].count ?? 0)
      setRecordCount(results[3].count ?? 0); setHasLoaded(true); setError('')
    } catch { if (current === generation.current) setError('Could not load your data. Check your connection and retry.') }
    finally { if (inFlight.current === current) inFlight.current = null; if (current === generation.current) setLoading(false) }
  }, [account?.id, account?.role])
  useEffect(() => {
    setAppliances([]); setRepairs([]); setNotifications([]); setRecordCount(0); setError(''); setHasLoaded(false); setLoading(!!account)
    setMarkingRead(false); setNotificationError(''); setUnreadCount(0)
    if (!account) return
    void reload()
    const timer = setInterval(() => { if (AppState.currentState === 'active' || AppState.currentState == null) void reload() }, 30000)
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void reload() })
    return () => { generation.current++; inFlight.current = null; mutation.current = null; notificationRevision.current++; clearInterval(timer); listener.remove() }
  }, [reload])
  const markRead = useCallback(async (id?: string) => {
    if (!account || mutation.current) return
    const current = {}
    mutation.current = current
    setMarkingRead(true); setNotificationError('')
    try {
      let query = supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', account.id).is('read_at', null)
      if (id) query = query.eq('id', id)
      const { data, error } = await query.select('id')
      if (mutation.current !== current) return
      if (error) throw error
      // Ignore notification snapshots fetched before this successful write.
      notificationRevision.current++
      const updated = new Set((data ?? []).map(row => row.id))
      setUnreadCount(count => id ? Math.max(0, count - updated.size) : 0)
      setNotifications(items => items.map(item => !id || updated.has(item.id) ? { ...item, read: true } : item))
    } catch { if (mutation.current === current) setNotificationError('Could not mark notifications as read. Please try the action again.') }
    finally { if (mutation.current === current) { mutation.current = null; setMarkingRead(false) } }
  }, [account?.id])
  const deleteNotification = useCallback(async (id: string) => {
    if (!account || mutation.current) return false
    const current = {}
    mutation.current = current
    setMarkingRead(true); setNotificationError('')
    try {
      const result = await deleteOwnedRecord('notifications', id, account.id)
      if (mutation.current !== current) return false
      notificationRevision.current++
      setNotifications(items => items.filter(item => item.id !== id))
      if (result.unread) setUnreadCount(count => Math.max(0, count - 1))
      return true
    } catch {
      if (mutation.current === current) setNotificationError('Could not confirm deletion. Your inbox has been kept; refresh before retrying. The backend deletion service must be configured.')
      return false
    } finally { if (mutation.current === current) { mutation.current = null; setMarkingRead(false) } }
  }, [account?.id])
  return { appliances, repairs, notifications, unreadCount, recordCount, loading, hasLoaded, error, reload, markRead, deleteNotification, markingRead, notificationError }
}
