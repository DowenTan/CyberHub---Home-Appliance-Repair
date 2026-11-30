import { useAppearance } from '../appearance/AppearanceProvider'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Text } from '../appearance/primitives'
import { useAuth } from '../auth/AuthProvider'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { availabilityOptions, technicianProfileRequest, type Availability, type TechnicianProfile } from './technicianProfileApi'

export default function TechnicianProfilePage({ onBack }: { onBack: () => void }) {
  const { t, locale } = useAppearance()
  const { account } = useAuth()
  const [profile, setProfile] = useState<TechnicianProfile | null>(null)
  const [bio, setBio] = useState(''), [availability, setAvailability] = useState<Availability>('offline')
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false), [review, setReview] = useState(false), [discard, setDiscard] = useState(false), [revision, setRevision] = useState(0)
  const lock = useRef(false), generation = useRef(0)
  const dirty = !!profile && (bio !== (profile.bio ?? '') || availability !== profile.availability_status)
  useEffect(() => {
    const current = ++generation.current
    setLoading(true); setError(''); setProfile(null)
    if (!account || account.role !== 'technician') { setLoading(false); setError('A technician account is required.'); return }
    void technicianProfileRequest(account.id).then(value => {
      if (current !== generation.current) return
      setProfile(value); setBio(value.bio ?? ''); setAvailability(value.availability_status)
    }).catch(() => { if (current === generation.current) setError('Unable to load your technician profile. Check the backend configuration and retry.') }).finally(() => { if (current === generation.current) setLoading(false) })
    return () => { generation.current++ }
  }, [account?.id, account?.role, revision])
  const back = () => { if (!lock.current) { if (dirty) setDiscard(true); else onBack() } }
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => listener.remove() })
  async function save() {
    if (!account || !profile || !dirty || lock.current || !review) return
    lock.current = true; setBusy(true); setError(''); setNotice('')
    const current = generation.current
    try {
      const result = await technicianProfileRequest(account.id, { bio, availability_status: availability })
      if (current !== generation.current) return
      setProfile({ ...profile, ...result }); setBio(result.bio ?? ''); setAvailability(result.availability_status); setReview(false); setNotice('Technician profile saved.')
    } catch { if (current === generation.current) setError('Save could not be confirmed. Your changes are kept; retry or return and refresh.') }
    finally { lock.current = false; if (current === generation.current) setBusy(false) }
  }
  return <Page title="Technician profile" onBack={back} backDisabled={busy} formLayout>
    <Message text={loading ? 'Loading technician profile…' : error} error={!!error} /><Message text={notice} />
    {!loading && !profile && <Button title="Retry" onPress={() => setRevision(value => value + 1)} />}
    {profile && <GlassCard style={ui.card}>
      <Text style={ui.body}><Text>Employee code: </Text>{profile.employee_code || 'Not assigned'}</Text>
      <Text style={ui.body}>Availability describes your current work status. It does not change assignment eligibility or existing jobs.</Text>
      {availabilityOptions.map(value => <Button key={value} title={`${value === availability ? '✓ ' : ''}${t(value.replaceAll('_', ' '))}`} secondary={value !== availability} disabled={busy} onPress={() => { setAvailability(value); setNotice('') }} />)}
      <Field label="Professional introduction (optional)" value={bio} maxLength={1000} multiline editable={!busy} onChangeText={value => { setBio(value); setNotice('') }} />
      <Button title="Review changes" disabled={!dirty || busy} onPress={() => setReview(true)} />
    </GlassCard>}
    <ConfirmDialog visible={review} title="Save technician profile?" message={t('Availability: {status}\nIntroduction: {bio}', { status: t(availability.replaceAll('_', ' ')), bio: bio.trim() || t('Not added') })} confirmLabel={busy ? 'Saving…' : 'Save changes'} onCancel={() => { if (!lock.current) setReview(false) }} onConfirm={() => void save()} />
    <ConfirmDialog visible={discard} title="Discard technician changes?" message="Your unsaved introduction and availability changes will be discarded." confirmLabel="Discard changes" destructive onCancel={() => setDiscard(false)} onConfirm={onBack} />
  </Page>
}
