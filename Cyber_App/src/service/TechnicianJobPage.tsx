import { useAppearance } from '../appearance/AppearanceProvider'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Text } from '../appearance/primitives'
import { useAuth } from '../auth/AuthProvider'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import ApplianceModal from '../appliances/ApplianceModal'
import { supabase } from '../../lib/supabase'
import { repairLabel } from './repairPresentation'
import QuotationPanel from './QuotationPanel'

type Job = { id: string; assignment_status: string; repair_requests: { id: string; booking_number: string; issue_title: string; issue_description: string; status: string; scheduled_start_at: string | null; addresses?: { recipient_name: string; phone: string; address_line_1: string; address_line_2?: string; city: string; state: string; postcode: string; country: string } | null } }

export default function TechnicianJobPage({ id, onBack }: { id: string; onBack: () => void }) {
  const { t, locale } = useAppearance()
  const { account } = useAuth()
  const [job, setJob] = useState<Job | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [enabled, setEnabled] = useState(false), [action, setAction] = useState<'accept' | 'reject' | 'on_the_way' | 'arrived' | 'diagnosing' | 'completed' | null>(null)
  const [progressEnabled, setProgressEnabled] = useState(false)
  const [hasQuotation, setHasQuotation] = useState<boolean | null>(null)
  const [aiChecklist, setAiChecklist] = useState<{ steps: string[]; safety_advice?: string | null; confidence?: number | null } | null>(null)
  const [checklistOpen, setChecklistOpen] = useState(false)
  const progressSteps: Record<string, 'on_the_way' | 'arrived' | 'diagnosing' | 'completed'> = {
    pending: 'on_the_way', awaiting_assignment: 'on_the_way', offered: 'on_the_way', scheduled: 'on_the_way',
    on_the_way: 'arrived', arrived: 'diagnosing', in_progress: 'completed',
  }
  const nextStatus = job?.assignment_status === 'accepted' ? progressSteps[job.repair_requests.status] : undefined
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState('')
  const lock = useRef(false), mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const retry = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 15000)
    setLoading(true); setError(''); setJob(null); setHasQuotation(null)
    void (async () => {
      try {
        if (!account || account.role !== 'technician') throw new Error('An authorized technician account is required.')
        const configured = process.env.EXPO_PUBLIC_API_URL
        if (!configured) throw new Error('The technician service is not configured in this build.')
        const url = new URL(configured)
        if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(__DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)))) throw new Error('The technician service configuration is invalid.')
        const { data, error: authError } = await supabase.auth.getSession()
        if (authError || !data.session || data.session.user.id !== account.id) throw new Error('Sign in again to continue.')
        const response = await fetch(`${configured.replace(/\/$/, '')}/technician/jobs/${encodeURIComponent(id)}`, { signal: controller.signal, redirect: 'error', headers: { Authorization: `Bearer ${data.session.access_token}` } })
        if (response.status === 403 || response.status === 404) throw new Error('This assigned job is no longer available for your account.')
        if (!response.ok) throw new Error('Unable to load this job. Please retry.')
        const result = await response.json()
        if (result.job?.repair_requests?.id !== id || typeof result.job.assignment_status !== 'string') throw new Error('The job response could not be verified.')
        if (active) { setJob(result.job); setEnabled(result.actions_enabled === true); setProgressEnabled(result.progress_enabled === true); setAiChecklist(result.ai_checklist ?? null) }
      } catch (cause) { if (active) setError(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : 'The request timed out. Please retry.') }
      finally { clearTimeout(timer); if (active) setLoading(false) }
    })()
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [account?.id, account?.role, id, revision])
  async function respond() {
    if (!account || !job || !action || (!(action === 'accept' || action === 'reject') ? !progressEnabled : !enabled) || lock.current || (action === 'reject' && !reason.trim())) return
    lock.current = true; setBusy(true); setError('')
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000)
    try {
      const configured = process.env.EXPO_PUBLIC_API_URL
      if (!configured) throw new Error('The technician service is not configured.')
      const url = new URL(configured)
      if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(__DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)))) throw new Error('Invalid service configuration.')
      const { data, error: authError } = await supabase.auth.getSession()
      if (authError || data.session?.user.id !== account.id) throw new Error('Sign in again to continue.')
      const response = await fetch(`${configured.replace(/\/$/, '')}/technician/assignments/${encodeURIComponent(job.id)}/${action === 'accept' || action === 'reject' ? 'response' : 'progress'}`, { method: 'POST', signal: controller.signal, redirect: 'error', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(action === 'accept' || action === 'reject' ? { action, reason: action === 'reject' ? reason.trim() : '' } : { status: action }) })
      if (!response.ok) {
        const failure = await response.json().catch(() => null)
        const occupied = 'You already have an active on-site job. Finish it before starting another.'
        throw new Error(response.status === 409 && failure?.detail === occupied ? occupied : response.status === 409 ? 'This job changed or expired. Refresh before retrying.' : 'Your response could not be confirmed. Refresh before retrying.')
      }
      const result = await response.json()
      if (result.id !== job.id || result.status !== (action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : action)) throw new Error('Your response could not be verified.')
      if (!mounted.current) return
      setAction(null); setNotice(action === 'accept' ? 'Job accepted.' : action === 'reject' ? 'Job declined. It can be assigned to another technician.' : 'Progress updated.')
      if (action === 'reject') setJob(null)
      else retry()
    } catch (cause) { if (mounted.current) setError(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : 'Request timed out. Refresh before retrying.') }
    finally { clearTimeout(timer); lock.current = false; if (mounted.current) setBusy(false) }
  }
  return <Page title="Assigned job" onBack={onBack} backDisabled={busy}>
    <Text style={ui.body}>Your administrator assigned this repair to you.</Text>
    <Message text={loading ? 'Loading job…' : error} error={!!error} />
    <Message text={notice} />
    {!loading && !!error && <Button title="Retry" onPress={retry} />}
    {job && <GlassCard style={ui.card}>
      <Text translateCopy={false} style={ui.body}>{job.repair_requests.booking_number}</Text>
      <Text translateCopy={false} style={ui.title}>{job.repair_requests.issue_title}</Text>
      <Text translateCopy={false} style={ui.body}>{job.repair_requests.issue_description}</Text>
      <Text style={ui.body}><Text>Repair status: </Text>{t(repairLabel(job.repair_requests.status))}</Text>
      <Text style={ui.body}><Text>Assignment: </Text>{t(job.assignment_status)}</Text>
      {job.repair_requests.addresses ? <>
        <Text style={ui.label}>Service address</Text>
        <Text selectable style={ui.body}>{[job.repair_requests.addresses.address_line_1, job.repair_requests.addresses.address_line_2, job.repair_requests.addresses.city, job.repair_requests.addresses.state, job.repair_requests.addresses.postcode, job.repair_requests.addresses.country].filter(Boolean).join(', ')}</Text>
        <Text selectable style={ui.body}>{job.repair_requests.addresses.recipient_name} · {job.repair_requests.addresses.phone}</Text>
      </> : <Text style={ui.body}>Service contact information is available for accepted, active jobs when authorized.</Text>}
      <Text style={ui.body}><Text>Visit: </Text>{job.repair_requests.scheduled_start_at ? new Date(job.repair_requests.scheduled_start_at).toLocaleString(locale) : t('Not scheduled')}</Text>
      {job.assignment_status === 'offered' && enabled ? <>
        <Button title="Accept job" disabled={busy || loading} onPress={() => { setError(''); setAction('accept') }} />
        <Button title="Decline job" destructive disabled={busy || loading} onPress={() => { setError(''); setAction('reject') }} />
      </> : <Text style={ui.body}>{job.assignment_status === 'accepted' ? progressEnabled ? 'Quotation and repair approval are handled separately. Payment status is unchanged.' : 'Progress updates are awaiting service enablement.' : 'Job responses are awaiting service enablement.'}</Text>}
      {nextStatus && progressEnabled && (nextStatus !== 'diagnosing' || hasQuotation === false) && <Button title={nextStatus === 'diagnosing' ? t('Start checking') : t('Update to {status}', { status: t(repairLabel(nextStatus)) })} disabled={busy || loading} onPress={() => setAction(nextStatus)} />}
    </GlassCard>}
    {job?.assignment_status === 'accepted' && account && <QuotationPanel key={`${account.id}:${id}`} owner={account.id} repairId={id} onChanged={retry} onWorkflowLoaded={setHasQuotation} />}
    {aiChecklist && (aiChecklist.steps.length > 0 || !!aiChecklist.safety_advice) && (
      <GlassCard style={ui.card}>
        <Button
          title={checklistOpen ? 'AI checklist ▲' : 'AI checklist ▼'}
          secondary
          onPress={() => setChecklistOpen(open => !open)}
        />
        {checklistOpen && (
          <>
            {!!aiChecklist.safety_advice && <Message text={aiChecklist.safety_advice} error />}
            {aiChecklist.steps.map((step, idx) => (
              <Text key={idx} translateCopy={false} style={ui.body}>
                {idx + 1}. {step}
              </Text>
            ))}
          </>
        )}
      </GlassCard>
    )}
    <Button title="Back to jobs" secondary disabled={busy} onPress={onBack} />
    {action && <ApplianceModal title={action === 'accept' ? 'Accept this job?' : action === 'reject' ? 'Decline this job?' : 'Update job progress?'} onClose={() => { if (!lock.current) setAction(null) }}>
      <Text translateCopy={false} style={ui.body}>{job?.repair_requests.issue_title}</Text>
      {action === 'reject' && <Field label="Reason for declining" value={reason} onChangeText={setReason} maxLength={500} multiline editable={!busy} />}
      <Message text={error} error />
      <Button title={action === 'accept' ? 'Confirm acceptance' : action === 'reject' ? 'Confirm decline' : 'Confirm progress'} destructive={action === 'reject'} busy={busy} disabled={action === 'reject' && !reason.trim()} onPress={() => void respond()} />
      <Button title="Cancel" secondary disabled={busy} onPress={() => setAction(null)} />
    </ApplianceModal>}
  </Page>
}
