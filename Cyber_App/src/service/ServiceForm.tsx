import AddressBook from '../addresses/AddressBook'
import { Address as SavedAddress, formatAddress } from '../addresses/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, View } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import ApplianceModal from '../appliances/ApplianceModal'
import RepairDetailsPage from './RepairDetailsPage'
import { submitRepair } from './repairApi'
import { validateRepair } from './repairPresentation'

const categories = ['Air conditioner', 'Refrigerator', 'Washing machine', 'Television', 'Kitchen appliance', 'Other']
type Appliance = { id: string; category: string; brand: string; model: string | null }
type Address = { recipient_name: string; phone: string; address_line_1: string; city: string; state: string; postcode: string }
const addressLabels: Record<keyof Address, string> = { recipient_name: 'Contact name', phone: 'Phone number', address_line_1: 'Street and unit number', city: 'City', state: 'State', postcode: 'Postcode' }
function requestId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const value = Math.floor(Math.random() * 16)
    return (c === 'x' ? value : (value & 3) | 8).toString(16)
  })
}

export default function ServiceForm({ kind, onBack, onSaved, onAddAppliance }: {
  kind: 'appliance' | 'repair'; onBack: () => void; onSaved: () => void; onAddAppliance: () => void
}) {
  const { account } = useAuth()
  const [addressBook, setAddressBook] = useState(false)
  const [savedAddress, setSavedAddress] = useState<SavedAddress | null>(null)
  const [category, setCategory] = useState(categories[0])
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [notes, setNotes] = useState('')
  const [appliances, setAppliances] = useState<Appliance[]>([])
  const [applianceId, setApplianceId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [address, setAddress] = useState<Address>({ recipient_name: account?.fullName ?? '', phone: account?.phone ?? '', address_line_1: '', city: '', state: '', postcode: '' })
  const [loading, setLoading] = useState(kind === 'repair')
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<'leave' | 'submit' | null>(null)
  const [saved, setSaved] = useState(false)
  const [submissionPending, setSubmissionPending] = useState(false)
  const lock = useRef(false)
  const attempt = useRef<{ payload: string; id: string } | null>(null)
  const dirty = !!(brand || model || notes || title || description || applianceId || address.phone !== (account?.phone ?? '') || address.recipient_name !== (account?.fullName ?? '') || address.address_line_1 || address.city || address.state || address.postcode)
  const back = useCallback(() => { if (lock.current) return; if ((dirty || submissionPending) && !saved) setConfirm('leave'); else onBack() }, [dirty, saved, submissionPending, onBack])
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { if (addressBook) return false; back(); return true }); return () => listener.remove() }, [back, addressBook])
  const load = useCallback(async () => {
    if (!account || kind !== 'repair') return
    setLoading(true); setLoadError('')
    try {
    const { data, error } = await supabase.from('appliances').select('id,category,brand,model').eq('owner_id', account.id).is('archived_at', null).order('created_at', { ascending: false })
    if (error) setLoadError('Unable to load your appliances. Please retry.'); else setAppliances(data ?? [])
    const addresses = await supabase.rpc('list_mobile_addresses')
    if (addresses.error) setLoadError('Unable to load your addresses. Please retry.')
    else setSavedAddress(current => (addresses.data as SavedAddress[]).find(item => item.id === current?.id) || (addresses.data as SavedAddress[]).find(item => item.is_default) || null)
    } catch { setLoadError('Unable to load repair options. Please retry.') } finally { setLoading(false) }
  }, [account?.id, kind])
  useEffect(() => { void load() }, [load])
  function validate() {
    if (kind === 'appliance' && !brand.trim()) return 'Enter the appliance brand.'
    if (kind === 'repair') return validateRepair({ applianceId, title, description, addressId: savedAddress?.id, country: savedAddress?.country, postcode: savedAddress?.postcode, contactName: address.recipient_name, contactPhone: address.phone })
    return ''
  }
  async function save() {
    if (!account || lock.current || (kind === 'repair' && confirm !== 'submit')) return
    const invalid = validate(); if (invalid) { setError(invalid); return }
    lock.current = true; setBusy(true); setConfirm(null); setError('')
    const payload = kind === 'appliance'
      ? { category, brand: brand.trim(), model: model.trim() || null, notes: notes.trim() || null }
      : { applianceId, title: title.trim(), description: description.trim(), savedAddressId: savedAddress?.id, address: Object.fromEntries(Object.entries(address).map(([key, value]) => [key, value.trim()])) }
    const serialized = JSON.stringify(payload)
    if (attempt.current?.payload !== serialized) attempt.current = { payload: serialized, id: requestId() }
    const id = attempt.current.id
    try {
      if (kind === 'appliance') {
        const { error } = await supabase.from('appliances').insert({ id, owner_id: account.id, category, brand: brand.trim(), model: model.trim() || null, notes: notes.trim() || null })
        if (error) {
          const existing = await supabase.from('appliances').select('id').eq('id', id).eq('owner_id', account.id).maybeSingle()
          if (!existing.data) throw error
        }
      } else {
        setSubmissionPending(true)
        await submitRepair(account.id, { request_id: id, appliance_id: applianceId, title: title.trim(), description: description.trim(), address_id: savedAddress!.id, contact_name: address.recipient_name.trim(), contact_phone: address.phone.trim() })
      }
      setSaved(true)
    } catch { setError('We could not confirm the save. Retry the same request; its details are locked to prevent accidental duplicate submissions. The repair backend must be configured.') }
    finally { lock.current = false; setBusy(false) }
  }
  if (addressBook) return <AddressBook onBack={() => { setAddressBook(false); void load() }} onSelect={item => { setSavedAddress(item); setAddress(current => ({ ...current, recipient_name: item.recipient_name || current.recipient_name, phone: item.phone || current.phone })); setAddressBook(false) }} />
  if (saved && kind === 'repair' && attempt.current) return <RepairDetailsPage id={attempt.current.id} initialPayment onBack={onSaved} />
  if (saved) return <Page title={kind === 'appliance' ? 'Welcome to the family.' : 'Request received.'}>
    <GlassCard style={s.card}><Text style={s.success}>✓</Text><Text style={s.heading}>{kind === 'appliance' ? 'Your appliance is saved.' : 'Your repair request is saved.'}</Text><Text style={ui.body}>{kind === 'appliance' ? 'You can now find it in My appliances and select it when requesting a repair.' : 'The request is pending review. A technician and appointment have not been confirmed yet.'}</Text><Button title={kind === 'appliance' ? 'View my appliances' : 'View my repairs'} onPress={onSaved} /></GlassCard>
  </Page>
  return <Page formLayout title={kind === 'appliance' ? 'Add an appliance.' : 'Let’s get it fixed.'} onBack={back}>
    <Text style={s.intro}>{kind === 'appliance' ? 'A few details now. Easier care later.' : 'Tell us what is happening. Review your details before sending a request.'}</Text>
    {kind === 'repair' && loading ? <Message text="Loading your appliances…" /> : kind === 'repair' && loadError ? <><Message text={loadError} error /><Button title="Retry" onPress={() => void load()} /></> : kind === 'repair' && !appliances.length ? <GlassCard style={s.card}><Text style={s.heading}>Start with your appliance</Text><Text style={ui.body}>Add the appliance that needs attention before requesting a repair.</Text><Button title="Add an appliance" onPress={onAddAppliance} /></GlassCard> : <>
      {kind === 'appliance' ? <GlassCard style={s.card}><Text style={s.step}>01 / APPLIANCE DETAILS</Text><Text style={ui.label}>Appliance type</Text><View style={s.options}>{categories.map(value => <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: category === value, disabled: busy }} disabled={busy} onPress={() => setCategory(value)} style={[s.option, category === value && s.selected]}><Text style={s.optionText}>{value}</Text></Pressable>)}</View><Field label="Brand" placeholder="e.g. Samsung" value={brand} onChangeText={setBrand} maxLength={100} editable={!busy && !submissionPending} /><Field label="Model (optional)" placeholder="Find it on the appliance label" value={model} onChangeText={setModel} maxLength={120} editable={!busy && !submissionPending} /><Field label="Notes (optional)" placeholder="Anything you want to remember" value={notes} onChangeText={setNotes} multiline maxLength={2000} editable={!busy && !submissionPending} /></GlassCard> : <>
        <GlassCard style={s.card}><Text style={s.step}>01 / CHOOSE YOUR APPLIANCE</Text>{appliances.map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ checked: applianceId === item.id, disabled: busy || submissionPending }} disabled={busy || submissionPending} onPress={() => setApplianceId(item.id)} style={[s.choice, applianceId === item.id && s.selected]}><Text style={s.heading}>{item.brand} · {item.category}</Text><Text style={ui.body}>{item.model || 'Model not specified'}<Text>{applianceId === item.id ? ' · Selected' : ''}</Text></Text></Pressable>)}</GlassCard>
        <GlassCard style={s.card}><Text style={s.step}>02 / DESCRIBE THE PROBLEM</Text><Field label="Issue title" placeholder="e.g. Air conditioner is not cooling" value={title} onChangeText={setTitle} maxLength={120} editable={!busy && !submissionPending} /><Field label="What happened?" placeholder="Include symptoms and when the problem started" value={description} onChangeText={setDescription} maxLength={5000} multiline editable={!busy && !submissionPending} /></GlassCard>
        <GlassCard style={s.card}><Text style={s.step}>03 / CONTACT & SERVICE ADDRESS</Text>
          <Text style={ui.label}>{savedAddress?.is_default ? 'DEFAULT ADDRESS' : 'SERVICE ADDRESS'}</Text><Text style={ui.body}>{savedAddress ? formatAddress(savedAddress) : 'No address selected. Add an address to request a repair.'}</Text>
          <Button title={savedAddress ? 'Change addresses' : 'Add / choose address'} secondary disabled={busy || submissionPending} onPress={() => setAddressBook(true)} />
          {(['recipient_name','phone'] as const).map(key => <Field key={key} label={addressLabels[key]} value={address[key]} onChangeText={value => setAddress(current => ({...current,[key]:value}))} maxLength={key === 'phone' ? 20 : 120} keyboardType={key === 'phone' ? 'phone-pad' : 'default'} editable={!busy && !submissionPending} />)}
        </GlassCard>
      </>}
      <Message text={error} error /><Button title={kind === 'appliance' ? 'Save appliance' : 'Review request'} busy={busy} onPress={() => { const invalid = validate(); setError(invalid); if (!invalid) { if (kind === 'repair') setConfirm('submit'); else void save() } }} />
    </>}
    <ConfirmDialog visible={confirm === 'leave'} title="Leave this request?" message={submissionPending ? 'The last submission may have reached the server. Check your repair list before starting another request.' : 'Your unsaved details will be lost.'} confirmLabel="Leave request" onCancel={() => setConfirm(null)} onConfirm={onBack} />
    {confirm === 'submit' && <ApplianceModal title="Check your repair request" onClose={() => { if (!busy) setConfirm(null) }}>
      <Text style={s.step}>APPLIANCE</Text><Text style={s.heading}>{appliances.find(item => item.id === applianceId)?.brand} · {appliances.find(item => item.id === applianceId)?.category}</Text>
      <Text style={ui.body}>{appliances.find(item => item.id === applianceId)?.model || 'Model not specified'}</Text>
      <Text style={[ui.label, { marginTop: 20 }]}>Issue title</Text><Text style={s.heading}>{title.trim()}</Text>
      <Text style={ui.label}>Description</Text><Text style={[ui.body, { fontSize: 16 }]}>{description.trim()}</Text>
      <Text style={[ui.label, { marginTop: 20 }]}>Service address</Text><Text style={[ui.body, { fontSize: 16 }]}>{savedAddress ? formatAddress(savedAddress) : ''}</Text>
      <Text style={[ui.label, { marginTop: 20 }]}>Contact</Text><Text style={[ui.body, { fontSize: 16 }]}>{address.recipient_name.trim()} · {address.phone.trim()}</Text>
      <Message text="Sending saves your request for review. It does not confirm a technician, appointment or payment." />
      <Button title="Send request" busy={busy} onPress={() => void save()} />
      <Button title="Cancel" secondary disabled={busy} onPress={() => setConfirm(null)} />
    </ApplianceModal>}
  </Page>
}
const s = StyleSheet.create({
  intro: { color: '#BCCADE', fontSize: 15, lineHeight: 24, marginBottom: 8 },
  card: { padding: 22, borderRadius: 26, marginTop: 16 }, step: { color: '#FFBE69', fontSize: 10, letterSpacing: 1.5, fontWeight: '700', marginBottom: 18 },
  heading: { color: '#EFF4FA', fontSize: 16, fontWeight: '600', marginBottom: 8 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, option: { paddingHorizontal: 13, paddingVertical: 14, borderRadius: 14, borderWidth: 1, borderColor: '#BAD7FF30', backgroundColor: '#14213880' },
  optionText: { color: '#DDE8F6', fontSize: 12 }, selected: { borderColor: '#FFBF69', backgroundColor: '#FFAD2920' }, choice: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#BAD7FF30', marginTop: 9 },
  success: { fontSize: 40, color: '#81DFC6', marginBottom: 16 },
})
