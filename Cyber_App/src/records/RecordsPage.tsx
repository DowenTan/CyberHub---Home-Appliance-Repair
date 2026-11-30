import { useAppearance } from '../appearance/AppearanceProvider'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Text, View } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'

import { ConfirmDialog } from '../shared/ConfirmDialog'

type SavedRecord = { id: string; title: string; body: string; category: string; created_at: string }
export default function RecordsPage({ onBack, onSaved }: { onBack: () => void; onSaved: () => void }) {
  const { t, locale } = useAppearance()
  const { account } = useAuth()
  const [leave, setLeave] = useState(false)
  const [records, setRecords] = useState<SavedRecord[]>([])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState('note')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const requestId = useRef<string | null>(null)
  const lock = useRef(false)
  const payload = useRef<{ title: string; body: string; category: string } | null>(null)
  async function load() {
    if (!account) return
    setLoading(true)
    try {
      const { data, error } = await supabase.from('records').select('id,title,body,category,created_at').eq('owner_id', account.id).order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      setRecords(data ?? [])
    } catch { setError('Could not load records. Check your connection and retry.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [account?.id])
  const goBack = useCallback(() => { if (lock.current) return; if (title || body) setLeave(true); else onBack() }, [title, body, onBack])
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true }); return () => listener.remove() }, [goBack])
  async function save() {
    if (!account || lock.current) return
    setError(''); setMessage('')
    if (!title.trim() || !body.trim()) { setError('Add a title and description before saving.'); return }
    const next = { title: title.trim(), body: body.trim(), category }
    if (!requestId.current || JSON.stringify(payload.current) !== JSON.stringify(next)) {
      requestId.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`; payload.current = next
    }
    lock.current = true; setBusy(true)
    try {
      const result = await supabase.from('records').insert({ ...next, owner_id: account.id, client_request_id: requestId.current }).select('id').single()
      if (result.error) {
        const existing = await supabase.from('records').select('id').eq('owner_id', account.id).eq('client_request_id', requestId.current).maybeSingle()
        if (!existing.data) throw result.error
      }
      requestId.current = null; payload.current = null
      setTitle(''); setBody(''); setMessage('Record saved to your account.'); onSaved(); await load()
    } catch { setError('Could not confirm the save. Check your connection and retry; the same request will not be duplicated.') }
    finally { lock.current = false; setBusy(false) }
  }
  return <Page title={account?.role === 'technician' ? 'Work records.' : 'My records.'} onBack={goBack}>
    <Text style={ui.body}>Keep a note, describe an issue, or document your work. Only you can read your records.</Text>
    <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} editable={!busy} />
    <Field label="Description" value={body} onChangeText={setBody} maxLength={10000} multiline editable={!busy} />
    <View style={[ui.row, { flexWrap: 'wrap' }]}>{['note', 'issue', ...(account?.role === 'technician' ? ['service_log'] : [])].map(value => <Button key={value} title={value.replace('_',' ')} disabled={busy} secondary={category !== value} onPress={() => setCategory(value)} />)}</View>
    <Message text={error} error /><Message text={message} />
    <Button title="Save record" busy={busy} onPress={() => void save()} />
    <Button title={loading ? 'Loading records…' : 'Refresh records'} disabled={loading || busy} secondary onPress={() => { setError(''); void load() }} />
    <Text style={[ui.label, { marginTop: 25 }]}>Recent records · up to 100</Text>
    {!loading && !records.length && !error && <Text style={ui.body}>No records yet. Create your first one above.</Text>}
    {records.map(record => <GlassCard key={record.id} style={ui.card}><Text style={ui.label}>{record.category.replace('_',' ')} · {new Date(record.created_at).toLocaleDateString(locale)}</Text><Text translateCopy={false} style={[ui.body, { color: '#EFF4FA', fontWeight: '600' }]}>{record.title}</Text><Text translateCopy={false} style={ui.body}>{record.body}</Text></GlassCard>)}
    <ConfirmDialog visible={leave} title="Discard this record?" message="Your unsaved title and description will be lost." confirmLabel="Discard and leave" onCancel={() => setLeave(false)} onConfirm={onBack} />
  </Page>
}
