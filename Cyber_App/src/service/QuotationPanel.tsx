import { useEffect, useRef, useState } from 'react'
import { Text } from '../appearance/primitives'
import { useAppearance } from '../appearance/AppearanceProvider'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, ui } from '../shared/ui'
import ApplianceModal from '../appliances/ApplianceModal'
import { request } from './repairApi'

type Quote = { id: string; version: number; description: string; total_myr: number; status: 'pending' | 'accepted' | 'rejected'; decision_reason: string; scheduled_start_at: string | null; scheduled_end_at: string | null; started_at: string | null }
type State = { enabled: boolean; repair_status?: string; quotation: Quote | null; assignment_id?: string; submission_id?: string; can_submit: boolean; can_decide: boolean; can_start: boolean }
type Action = 'submit' | 'accept' | 'reject' | 'start'

export default function QuotationPanel({ owner, repairId, onChanged, onWorkflowLoaded }: { owner: string; repairId: string; onChanged?: () => void; onWorkflowLoaded?: (hasQuote: boolean) => void }) {
  const { t, locale } = useAppearance()
  const [state, setState] = useState<State | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [description, setDescription] = useState(''), [amount, setAmount] = useState(''), [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [action, setAction] = useState<Action | null>(null)
  const lock = useRef(false), generation = useRef(0), pending = useRef<object | null>(null)
  const workflow = useRef(onWorkflowLoaded); workflow.current = onWorkflowLoaded
  const path = `/${encodeURIComponent(repairId)}/quotation`
  async function load() {
    const current = generation.current
    setLoading(true); setError('')
    try {
      const value = await request('GET', path, owner) as State
      if (typeof value.enabled !== 'boolean' || (value.quotation && (!value.quotation.id || !['pending', 'accepted', 'rejected'].includes(value.quotation.status) || !Number.isFinite(Number(value.quotation.total_myr))))) throw new Error('Quotation could not be verified. Refresh before retrying.')
      if (current === generation.current) { setState(value); workflow.current?.(!!value.quotation) }
    } catch { if (current === generation.current) setError('Quotation could not be verified. Refresh before retrying.') }
    finally { if (current === generation.current) setLoading(false) }
  }
  useEffect(() => { generation.current++; setState(null); pending.current = null; void load(); return () => { generation.current++ } }, [owner, repairId])
  const q = state?.quotation
  const validAmount = /^\d{1,7}(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 && Number(amount) <= 1_000_000
  async function confirm() {
    if (!action || lock.current || !state?.enabled) return
    if (action === 'submit' && (!state.can_submit || !validAmount || description.trim().length < 10 || !state.submission_id || !state.assignment_id)) return
    if ((action === 'accept' || action === 'reject') && (!state.can_decide || !q || (action === 'reject' && !reason.trim()))) return
    if (action === 'start' && (!q || !state.can_start)) return
    lock.current = true; setBusy(true); setError(''); setNotice('')
    const current = generation.current
    try {
      if (action === 'submit') pending.current ??= { request_id: state.submission_id, assignment_id: state.assignment_id, description: description.trim(), total_myr: amount, checking_finished: true }
      const body = action === 'submit' ? pending.current! : action === 'start' ? {} : { action, reason: action === 'reject' ? reason.trim() : '' }
      const endpoint = action === 'submit' ? path : `${path}/${encodeURIComponent(q!.id)}/${action === 'start' ? 'start' : 'decision'}`
      const result = await request('POST', endpoint, owner, body)
      const expected = action === 'submit' ? (pending.current as { request_id: string }).request_id : q!.id
      if (result.id !== expected) throw new Error('Quotation could not be verified. Refresh before retrying.')
      if (current !== generation.current) return
      pending.current = null; setAction(null); setNotice('Quotation workflow updated. No payment was taken.'); await load(); if (current === generation.current) onChanged?.()
    } catch { if (current === generation.current) setError('Quotation could not be verified. Refresh before retrying.') }
    finally { lock.current = false; if (current === generation.current) setBusy(false) }
  }
  return <GlassCard style={ui.card}>
    <Text style={ui.title}>Formal quotation</Text>
    <Message text={loading ? 'Loading…' : error} error={!!error} /><Message text={notice} />
    <Button title="Refresh details" secondary disabled={busy || loading} onPress={() => void load()} />
    {state && !state.enabled && <Text style={ui.body}>Formal quotations are awaiting service enablement.</Text>}
    {state?.enabled && !q && <Text style={ui.body}>No formal quotation yet.</Text>}
    {q && <>
      <Text style={ui.label}>{t('Quotation version {version}', { version: q.version })}</Text>
      <Text style={ui.body} translateCopy={false}>{q.description}</Text>
      <Text style={ui.title} translateCopy={false}>{new Intl.NumberFormat(locale, { style: 'currency', currency: 'MYR' }).format(Number(q.total_myr))}</Text>
      <Text style={ui.body}>{q.status === 'pending' ? 'Awaiting customer quotation decision' : q.status === 'rejected' ? 'Quotation rejected' : state?.repair_status === 'completed' || state?.repair_status === 'closed' ? 'Repair completed' : q.started_at ? 'Repair in progress' : q.scheduled_start_at ? 'Scheduled' : 'Awaiting scheduling'}</Text>
      {!!q.decision_reason && <Text style={ui.body} translateCopy={false}>{q.decision_reason}</Text>}
      {q.scheduled_start_at && <Text style={ui.body} translateCopy={false}>{new Date(q.scheduled_start_at).toLocaleString(locale)}</Text>}
    </>}
    <Text style={ui.body}>This is a technician quotation, not an AI estimate. Acceptance does not charge you.</Text>
    {state?.can_submit && <>
      <Field label="Checked findings and proposed work" value={description} onChangeText={value => { setDescription(value); pending.current = null }} multiline maxLength={2000} editable={!busy} />
      <Field label="Total quotation (MYR)" value={amount} onChangeText={value => { setAmount(value); pending.current = null }} keyboardType="decimal-pad" maxLength={10} editable={!busy} />
      <Button title="Finish checking and submit quotation" disabled={busy || loading || !!error || !validAmount || description.trim().length < 10} onPress={() => setAction('submit')} />
    </>}
    {state?.can_decide && <>
      <Button title="Accept quotation" disabled={busy || loading || !!error} onPress={() => setAction('accept')} />
      <Field label="Reason for rejection" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} />
      <Button title="Reject quotation" destructive disabled={busy || loading || !!error || !reason.trim()} onPress={() => setAction('reject')} />
    </>}
    {state?.can_start && <Button title="Start approved repair" disabled={busy || loading || !!error} onPress={() => setAction('start')} />}
    {action && <ApplianceModal title="Confirm quotation action" onClose={() => { if (!lock.current) setAction(null) }}>
      <Text style={ui.body}>{action === 'submit' ? 'Confirm checking is finished and this MYR total covers the described work.' : action === 'start' ? 'Availability and customer approval will be checked again before starting.' : 'Confirm your decision for this quotation version. No payment will be taken.'}</Text>
      <Text style={ui.body} translateCopy={false}>{action === 'submit' ? `${description.trim()}\nRM ${amount}` : `${q?.description}\nRM ${q?.total_myr}`}</Text>
      <Message text={error} error />
      <Button title="Confirm" busy={busy} onPress={() => void confirm()} />
      <Button title="Cancel" secondary disabled={busy} onPress={() => setAction(null)} />
    </ApplianceModal>}
  </GlassCard>
}
