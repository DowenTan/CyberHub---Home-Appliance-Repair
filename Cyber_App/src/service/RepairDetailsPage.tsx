import { useAppearance } from '../appearance/AppearanceProvider'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Text, View } from '../appearance/primitives'
import { useAuth } from '../auth/AuthProvider'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import ApplianceModal from '../appliances/ApplianceModal'
import { cancelRepair, getRepair, type RepairDetails } from './repairApi'
import { paymentAmount, paymentLabel, repairLabel } from './repairPresentation'
import QuotationPanel from './QuotationPanel'
import TechnicianPhoto from './TechnicianPhoto'

export default function RepairDetailsPage({ id, onBack, initialPayment = false, onChanged }: { id: string; onBack: () => void; initialPayment?: boolean; onChanged?: () => void }) {
  const { t, locale } = useAppearance()
  const { account } = useAuth()
  const [details, setDetails] = useState<RepairDetails | null>(null)
  const [payment, setPayment] = useState(initialPayment)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const lock = useRef(false)
  const version = useRef(0)
  const currentOwner = useRef(account?.id)
  currentOwner.current = account?.id
  const load = useCallback(async () => {
    if (!account) return
    const attempt = ++version.current
    setLoading(true); setError('')
    try { const value = await getRepair(account.id, id); if (version.current === attempt) { setDetails(value); if (value.repair.status !== 'cancelled') setNotice('') } }
    catch (cause) { if (version.current === attempt) setError(cause instanceof Error && /^(Repair service|This repair|Sign in)/.test(cause.message) ? cause.message : 'Could not load repair details. Please retry.') }
    finally { if (version.current === attempt) setLoading(false) }
  }, [account?.id, id])
  useEffect(() => { setDetails(null); void load(); return () => { version.current++; currentOwner.current = undefined } }, [load])
  const back = useCallback(() => { if (lock.current) return; if (payment) setPayment(false); else onBack() }, [payment, onBack])
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => listener.remove() }, [back])
  async function cancel() {
    if (!account || lock.current || !confirm || !reason.trim() || !details?.cancellation.eligible || !details.cancellation.enabled) return
    const owner = account.id
    lock.current = true; setBusy(true); setError('')
    try {
      await cancelRepair(owner, id, reason.trim())
      if (currentOwner.current !== owner) return
      setConfirm(false); setNotice('Request cancelled. No refund has been issued by this action.')
      setDetails(current => current ? { ...current, repair: { ...current.repair, status: 'cancelled', cancellation_reason: reason.trim() }, cancellation: { ...current.cancellation, eligible: false } } : current)
      onChanged?.(); await load()
    } catch (cause) {
      if (currentOwner.current === owner) setError(cause instanceof Error && /^(Repair service|This request|Sign in)/.test(cause.message) ? cause.message : 'Could not confirm cancellation. Refresh before retrying.')
    } finally { lock.current = false; if (currentOwner.current === owner) setBusy(false) }
  }
  const row = (label: string, value?: string | null) => <View style={{ marginTop: 16 }}><Text style={ui.label}>{label}</Text><Text selectable style={[ui.body, { color: '#EFF4FA', fontSize: 16, lineHeight: 25 }]}>{value || 'Not available'}</Text></View>
  return <Page title={payment ? 'Payment summary.' : 'Repair details.'} onBack={back} backDisabled={busy}>
    {initialPayment && <Message text="Request received. Payment and appointment are not confirmed by submission." />}
    {loading && <Message text="Loading repair details…" />}
    <Message text={error} error /><Message text={notice} />
    <Button title={loading ? 'Refreshing…' : 'Refresh details'} secondary busy={loading || busy} onPress={() => void load()} />
    {details && <>
      <GlassCard style={ui.card}>
        <Text style={{ color: '#FFBE69', fontSize: 14 }}>{repairLabel(details.repair.status)}</Text>
        {row('Request reference', details.repair.booking_number)}
        {row('Appliance', details.appliance ? [details.appliance.brand, details.appliance.category, details.appliance.model].filter(Boolean).join(' · ') : null)}
        {row('Issue', details.repair.issue_title)}
        {row('Description', details.repair.issue_description)}
      </GlassCard>
      {!payment && account && <QuotationPanel key={`${account.id}:${id}`} owner={account.id} repairId={id} onChanged={() => { void load(); onChanged?.() }} />}
      {payment ? <GlassCard style={ui.card}>
        <Text accessibilityRole="header" style={[ui.title, { fontSize: 23 }]}>{paymentLabel(details.payment.state)}</Text>
        {row('Invoice reference', details.payment.invoice_reference)}
        {row('Total payable', paymentAmount(details.payment.amount, details.payment.currency, locale))}
        <Text style={[ui.body, { marginTop: 16 }]}>{details.payment.state === 'successful' ? 'Payment is confirmed by the backend record.' : details.payment.state === 'processing' ? 'The recorded payment is processing. Refresh for the latest result; do not submit another payment.' : details.payment.state === 'failed' || details.payment.state === 'cancelled' ? 'The last payment attempt did not complete. The request has not been marked paid.' : 'Submission does not charge you. Unknown service charges are not shown as zero.'}</Text>
        <Text style={[ui.body, { marginTop: 12 }]}>Online payment and alternative payment methods are coming soon. Refund processing is not available here.</Text>
        <Button title="View my repairs" onPress={() => setPayment(false)} />
      </GlassCard> : <>
        <GlassCard style={ui.card}>
          {row('Payment status', paymentLabel(details.payment.state))}
          <Button title="View payment details" secondary onPress={() => setPayment(true)} />
          {row('Technician assignment', details.repair.status === 'cancelled' ? 'Request cancelled' : details.assignment.state === 'accepted' ? 'Technician assigned' : details.assignment.state === 'offered' ? 'Awaiting technician response' : details.assignment.state === 'completed' ? 'Service finished' : 'Awaiting assignment')}
          <Text style={ui.body}>Automatic technician assignment is coming soon.</Text>
          {account && details.assignment.state === 'accepted' && details.repair.status !== 'cancelled' && <TechnicianPhoto key={`${account.id}:${id}`} repairId={id} />}
          {row('Scheduled visit', details.repair.scheduled_start_at ? new Date(details.repair.scheduled_start_at).toLocaleString(locale) : 'Not scheduled')}
        </GlassCard>
        <GlassCard style={ui.card}>
          {row('Service address', details.address ? [details.address.address_line_1, details.address.address_line_2, details.address.city, details.address.state, details.address.postcode, details.address.country].filter(Boolean).join(', ') : null)}
          {row('Contact', details.address ? `${details.address.recipient_name} · ${details.address.phone}` : null)}
        </GlassCard>
        {details.repair.status === 'cancelled' ? row('Cancellation reason', details.repair.cancellation_reason) : <View style={{ marginTop: 20 }}>
          <Text style={ui.body}>{details.cancellation.reason}</Text>
          {!details.cancellation.enabled && <Text style={ui.body}>Self-service cancellation is not enabled yet. Refund eligibility has not been determined.</Text>}
          {details.cancellation.enabled && details.cancellation.eligible && <Button title="Cancel request" secondary disabled={loading || busy} onPress={() => { setError(''); setConfirm(true) }} />}
        </View>}
      </>}
    </>}
    {payment && !details && <Button title="View my repairs" secondary onPress={() => setPayment(false)} />}
    <Button title="Back to repair list" secondary disabled={busy} onPress={onBack} />
    {confirm && <ApplianceModal title="Cancel this request?" onClose={() => { if (!busy) setConfirm(false) }}>
      <Text style={ui.body}>Eligibility will be checked again before cancellation. Repair history is retained. This does not issue a refund.</Text>
      <Field label="Cancellation reason" value={reason} onChangeText={setReason} maxLength={500} multiline editable={!busy} />
      <Message text={error} error />
      <Button title="Confirm cancellation" busy={busy} disabled={!reason.trim()} onPress={() => void cancel()} />
      <Button title="Keep request" secondary disabled={busy} onPress={() => setConfirm(false)} />
    </ApplianceModal>}
  </Page>
}
