import { useAppearance } from '../appearance/AppearanceProvider'
import AddressBook from '../addresses/AddressBook'
import { Address, formatAddress } from '../addresses/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Keyboard, Platform, StyleSheet, Text, View } from '../appearance/primitives'
import { requireOptionalNativeModule } from 'expo'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import Avatar from './Avatar'
import TechnicianProfilePage from '../service/TechnicianProfilePage'

type Details = { name: string; phone: string; address: string; avatar: string }
type Photo = { uri: string; bytes: ArrayBuffer; type: string; path: string }
const columns = 'id,full_name,phone,home_address,avatar_path'

// Show saved profile details first, then save an explicit editing session.
export default function ProfilePage({ onBack }: { onBack: () => void }) {
  const { t } = useAppearance()
  const { account, session, applyProfile } = useAuth()
  const [addressBook, setAddressBook] = useState(false)
  const [technicianProfile, setTechnicianProfile] = useState(false)
  const [defaultAddress, setDefaultAddress] = useState<Address | null>(null)
  const [details, setDetails] = useState<Details>({ name: account?.fullName || '', phone: account?.phone || '', address: '', avatar: account?.avatarPath || '' })
  const [draft, setDraft] = useState(details)
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [leave, setLeave] = useState(false)
  const [review, setReview] = useState(false)
  const reviewReady = useRef(false)
  const lock = useRef(false)
  const generation = useRef(0)
  const dirty = !!photo || JSON.stringify(draft) !== JSON.stringify(details)
  const cancel = useCallback(() => { setDraft(details); setPhoto(null); setEditing(false); setLeave(false); setError('') }, [details])
  const back = useCallback(() => { if (lock.current) return; if (editing) { if (dirty) setLeave(true); else cancel() } else onBack() }, [editing, dirty, cancel, onBack])
  const load = useCallback(async () => {
    if (!account) return
    const current = ++generation.current
    setLoading(true); setLoadError('')
    try {
      const [{ data, error }, addresses] = await Promise.all([supabase.from('profiles').select(columns).eq('id', account.id).single(), supabase.rpc('list_mobile_addresses')])
      if (addresses.error) throw addresses.error
      if (current !== generation.current) return
      setDefaultAddress((addresses.data as Address[]).find(item => item.is_default) || null)
      if (error) throw error
      if (current !== generation.current) return
      const values = { name: data.full_name || '', phone: data.phone || '', address: data.home_address || '', avatar: data.avatar_path || '' }
      setDetails(values); setDraft(values)
    } catch { if (current === generation.current) setLoadError('Unable to load your profile. Check your connection and retry.') }
    finally { if (current === generation.current) setLoading(false) }
  }, [account?.id])
  useEffect(() => { void load(); return () => { generation.current++ } }, [load])
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { if (addressBook) return false; back(); return true }); return () => listener.remove() }, [back, addressBook])
  async function choosePhoto() {
    if (!account || lock.current) return
    setError('')
    if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExponentImagePicker')) { setError('Update your CyberHub app to enable photo selection. You can still edit your other details.'); return }
    lock.current = true; setBusy(true)
    try {
      const picker = require('expo-image-picker') as typeof import('expo-image-picker')
      const result = await picker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.75, base64: true })
      if (result.canceled) return
      const asset = result.assets[0]
      if (asset.fileSize && asset.fileSize > 5242880) throw new Error('Choose a photo smaller than 5 MB.')
      const type = Platform.OS === 'web' ? asset.mimeType || 'image/jpeg' : 'image/jpeg'
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new Error('Choose a JPG, PNG or WebP photo.')
      const bytes = asset.file ? await asset.file.arrayBuffer() : asset.base64 ? Uint8Array.from(atob(asset.base64), char => char.charCodeAt(0)).buffer : null
      if (!bytes || !bytes.byteLength) throw new Error('Unable to read this photo. Choose another image.')
      if (bytes.byteLength > 5242880) throw new Error('Choose a photo smaller than 5 MB.')
      setPhoto({ uri: asset.uri, bytes, type, path: `${account.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'}` })
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to open your photo library. Please try again.') }
    finally { lock.current = false; setBusy(false) }
  }
  function validate() {
    const fullName = draft.name.trim(), phone = draft.phone.trim(), address = draft.address.trim()
    if (!fullName || fullName.length > 120) return 'Enter a name between 1 and 120 characters.'
    if (phone && (!/^\+?[\d\s()-]{7,20}$/.test(phone) || phone.replace(/\D/g, '').length < 7)) return 'Enter a valid phone number, or leave it blank.'
    if (address.length > 1000) return 'Keep your home address within 1,000 characters.'
    return ''
  }
  function requestSave() {
    if (!account || lock.current || loading || loadError || !dirty) return
    const invalid = validate(); setError(invalid)
    if (invalid) return
    Keyboard.dismiss(); reviewReady.current = true; setReview(true)
  }
  function closeReview() { if (!lock.current) { reviewReady.current = false; setReview(false) } }
  async function save() {
    if (!account || lock.current || loading || loadError || !dirty || !reviewReady.current) return
    const invalid = validate(); if (invalid) { setError(invalid); closeReview(); return }
    setError(''); setMessage('')
    const fullName = draft.name.trim(), phone = draft.phone.trim()
    lock.current = true; setBusy(true)
    try {
      if (photo) {
        const { error } = await supabase.storage.from('profile-avatars').upload(photo.path, photo.bytes, { contentType: photo.type, upsert: true })
        if (error) throw error
      }
      const { data, error } = await supabase.from('profiles').update({ full_name: fullName, phone: phone || null, avatar_path: photo?.path || draft.avatar || null }).eq('id', account.id).select(columns).single()
      if (error) throw error
      applyProfile(data)
      const saved = { name: data.full_name || '', phone: data.phone || '', address: data.home_address || '', avatar: data.avatar_path || '' }
      setDetails(saved); setDraft(saved); setPhoto(null); setEditing(false); setMessage('Your profile has been saved.')
    } catch { setError('We could not confirm all changes were saved. Your edits are still here; please retry.') }
    finally { lock.current = false; setBusy(false); closeReview() }
  }
  const displayed = editing ? draft : details
  const change = (field: keyof Details, value: string) => { setDraft(current => ({ ...current, [field]: value })); setError('') }
  if (technicianProfile && account?.role === 'technician') return <TechnicianProfilePage key={account.id} onBack={() => setTechnicianProfile(false)} />
  if (addressBook) return <AddressBook legacyAddress={details.address} onBack={() => { setAddressBook(false); void load() }} />
  return <Page title={editing ? 'Edit profile.' : 'Your profile.'} onBack={back} backDisabled={busy}>
    {!editing && account?.role === 'technician' && <Button title="Technician profile and availability" secondary onPress={() => setTechnicianProfile(true)} />}
    <Text style={s.intro}>{editing ? 'Keep your personal details up to date.' : 'Your personal details, all in one place.'}</Text>
    <GlassCard style={s.identity}><Avatar path={displayed.avatar} preview={editing ? photo?.uri : undefined} name={displayed.name} /><View style={{ flex: 1 }}><Text translateCopy={!displayed.name} style={s.name}>{displayed.name || 'CyberHub member'}</Text><Text style={s.role}>{account?.role === 'technician' ? 'TECHNICIAN' : (account?.role === 'admin' ? 'ADMINISTRATOR' : 'HOME MEMBER')}</Text></View></GlassCard>
    {loading ? <Message text="Loading your profile…" /> : loadError ? <><Message text={loadError} error /><Button title="Retry loading profile" onPress={() => void load()} /></> : <>
      {editing && <><Button title={photo ? 'Choose another photo' : 'Change profile photo'} secondary disabled={busy} onPress={() => void choosePhoto()} /><Text style={s.hint}>JPG, PNG or WebP · Up to 5 MB. Saved after you review and confirm.</Text></>}
      <GlassCard style={s.card}><Text style={s.section}>PERSONAL DETAILS</Text>
        {editing ? <Field label="Full name" value={draft.name} onChangeText={value => change('name', value)} maxLength={120} autoComplete="name" editable={!busy} /> : <Detail label="Full name" value={details.name} />}
        <Detail label="Email address" value={session?.user.email || ''} />
        {editing && <Text style={s.hint}>This is your sign-in email and cannot be changed here.</Text>}
        {editing ? <Field label="Phone number" value={draft.phone} onChangeText={value => change('phone', value)} maxLength={20} placeholder="e.g. +60 12 345 6789" keyboardType="phone-pad" autoComplete="tel" editable={!busy} /> : <Detail label="Phone number" value={details.phone} />}
        {!displayed.phone.trim() && <Text style={s.hint}>Add your phone number so technicians can reach you.</Text>}
      </GlassCard>
      <GlassCard style={s.card}><Text style={s.section}>DEFAULT HOME ADDRESS</Text>
        <Text selectable translateCopy={!defaultAddress} style={s.value}>{defaultAddress ? formatAddress(defaultAddress) : 'Not added'}</Text>
        {!defaultAddress && <View style={s.reminder}><Text accessibilityLabel="Address reminder" style={s.reminderIcon}>!</Text><Text style={s.reminderText}>Add a default address for easier repair requests. Optional for your profile.</Text></View>}
        {!defaultAddress && !!details.address && <Text style={s.hint}><Text>Previously saved: </Text>{details.address}<Text>. Add it to your address book to use for repairs.</Text></Text>}
        <Button title="Manage addresses" secondary disabled={busy || editing} onPress={() => setAddressBook(true)} />
        {editing && <Text style={s.hint}>Finish editing your profile to manage addresses.</Text>}
      </GlassCard>
      <Message text={error} error /><Message text={message} />
      {editing ? <><Button title="Save changes" busy={busy} disabled={!dirty} onPress={requestSave} /><Button title="Cancel" secondary disabled={busy} onPress={back} /></> : <Button title="Edit profile" onPress={() => { setDraft(details); setPhoto(null); setMessage(''); setError(''); setEditing(true) }} />}
    </>}
    <ConfirmDialog visible={review} title="Check Profile Changes" message={t('Full name: {name}\n\nEmail: {email}\n\nPhone: {phone}\n\nDefault address: {address}\n\nPhoto: {photo}', { name: draft.name.trim(), email: session?.user.email || '—', phone: draft.phone.trim() || t('Not added'), address: defaultAddress ? formatAddress(defaultAddress) : t('Not added'), photo: t(photo ? 'New photo selected' : draft.avatar ? 'Unchanged' : 'Not added') })} confirmLabel="Confirm" cancelLabel="Back to edit" busy={busy} onCancel={closeReview} onConfirm={() => void save()} >
      <View style={{ alignItems: 'center', marginBottom: 18 }}><Avatar path={draft.avatar} preview={photo?.uri} name={draft.name} size={84} /><Text style={s.hint}>{photo ? 'Photo changed · Preview' : 'Photo unchanged'}</Text></View>
      {[{ label: 'Full name', before: details.name, after: draft.name.trim() }, { label: 'Phone number', before: details.phone, after: draft.phone.trim() }, { label: 'Email address', before: session?.user.email || '', after: session?.user.email || '' }, { label: 'Default address', before: defaultAddress ? formatAddress(defaultAddress) : '', after: defaultAddress ? formatAddress(defaultAddress) : '' }].map(field => {
        const changed = field.before !== field.after
        return <View key={field.label} style={{ padding: 12, marginBottom: 10, borderRadius: 14, backgroundColor: changed ? '#FFB65018' : '#D4DFF008', borderWidth: 1, borderColor: changed ? '#FFBE6966' : '#D4DFF020' }}><Text style={ui.label}>{t(field.label)} · <Text>{changed ? 'Changed' : 'Unchanged'}</Text></Text>{changed && <Text style={s.hint}><Text>Previously: </Text>{field.before || t('Not added')}</Text>}<Text selectable translateCopy={!field.after} style={s.value}>{field.after || 'Not added'}</Text></View>
      })}
    </ConfirmDialog>
    <ConfirmDialog visible={leave} title="Discard profile changes?" message="Your changes have not been saved. Keep editing or return to your profile." confirmLabel="Discard Changes" confirmFirst destructive onCancel={() => setLeave(false)} onConfirm={cancel} />
  </Page>
}
function Detail({ label, value }: { label: string; value: string }) {
  return <View style={{ marginTop: 16 }}><Text style={ui.label}>{label}</Text><Text selectable translateCopy={!value} style={s.value}>{value || 'Not added'}</Text></View>
}
const s = StyleSheet.create({
  intro: { color: '#BCCADE', fontSize: 15, lineHeight: 24, marginBottom: 22 },
  identity: { padding: 22, borderRadius: 26, flexDirection: 'row', alignItems: 'center', gap: 18 },
  name: { color: '#EFF4FA', fontSize: 22, fontWeight: '600' }, role: { color: '#91DFC8', fontSize: 9, letterSpacing: 1.6, marginTop: 10 },
  card: { padding: 22, borderRadius: 26, marginTop: 18 }, section: { color: '#FFD399', fontSize: 10, letterSpacing: 1.5, fontWeight: '700', marginBottom: 4 },
  hint: { color: '#A9BCD5', fontSize: 12, lineHeight: 20, marginTop: 12 }, value: { color: '#EDF4FF', fontSize: 16, lineHeight: 25 },
  reminder: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFA52A12', padding: 12, borderRadius: 14, marginTop: 15 }, reminderIcon: { color: '#FFD399', borderColor: '#FFD399', borderWidth: 1, borderRadius: 10, width: 20, height: 20, textAlign: 'center', fontWeight: '700' }, reminderText: { color: '#EBC48B', fontSize: 12, lineHeight: 19, flex: 1 },
})
