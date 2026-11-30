import { useAppearance } from '../appearance/AppearanceProvider'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Pressable, Text, View } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import { GlassCard } from '../shared/Glass'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { Transition } from '../shared/Transition'
import AddressMap from './AddressMap'
import LocationPicker from './LocationPicker'
import Svg, { Path } from '../appearance/graphics'
import { Address, formatAddress, newId } from './types'

const fields = { label: 'Label (optional)', recipient_name: 'Contact name (optional)', phone: 'Phone (optional)', address_line_1: 'Street address · required', address_line_2: 'Building, floor and unit (optional)', city: 'City · required', state: 'State · required', postcode: 'Postcode · required', country: 'Country · required', access_notes: 'Access notes (optional)', latitude: 'Latitude (optional)', longitude: 'Longitude (optional)' }
type Draft = Record<keyof typeof fields, string>

// Manage saved addresses and choose an address without changing the repair draft.
export default function AddressBook({ onBack, onSelect, legacyAddress = '' }: { onBack: () => void; onSelect?: (address: Address) => void; legacyAddress?: string }) {
  const { t, locale } = useAppearance()
  const { account } = useAuth()
  const [items, setItems] = useState<Address[]>([])
  const [selected, setSelected] = useState<Address | null>(null)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [locationBusy, setLocationBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [leave, setLeave] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [coordinates, setCoordinates] = useState(false)
  const empty: Draft = { label: '', recipient_name: account?.fullName || '', phone: account?.phone || '', address_line_1: '', address_line_2: '', city: '', state: '', postcode: '', country: 'Malaysia', access_notes: '', latitude: '', longitude: '' }
  const [draft, setDraft] = useState<Draft>(empty)
  const initial = useRef(empty)
  const attempt = useRef({ payload: '', id: newId() })
  const lock = useRef(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial.current)
  const back = useCallback(() => { if (lock.current) return; if (adding) { if (dirty) setLeave(true); else setAdding(false) } else if (selected) setSelected(null); else onBack() }, [adding, dirty, selected, onBack])
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => listener.remove() }, [back])
  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try { const { data, error } = await supabase.rpc('list_mobile_addresses'); if (error) throw error; setItems(data || []); return (data || []) as Address[] }
    catch { setLoadError('Unable to load your addresses. Please retry.'); return undefined }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  async function save() {
    if (!account || lock.current || locationBusy) return
    const clean = Object.fromEntries(Object.entries(draft).map(([k,v]) => [k,v.trim()])) as Draft
    if (['address_line_1','city','state','postcode','country'].some(key => !clean[key as keyof Draft])) { setError('Complete the street, city, state, postcode and country.'); return }
    if (clean.country === 'Malaysia' && !/^\d{5}$/.test(clean.postcode)) { setError('Enter a five-digit Malaysian postcode.'); return }
    if (clean.phone && !/^\+?[\d\s()-]{7,20}$/.test(clean.phone)) { setError('Enter a valid phone number or leave it blank.'); return }
    if (!!clean.latitude !== !!clean.longitude || (clean.latitude && (!Number.isFinite(Number(clean.latitude)) || Math.abs(Number(clean.latitude)) > 90 || !Number.isFinite(Number(clean.longitude)) || Math.abs(Number(clean.longitude)) > 180))) { setError('Enter both valid latitude and longitude, or leave both blank.'); return }
    lock.current = true; setBusy(true); setError('')
    const payload = JSON.stringify(clean)
    if (attempt.current.payload !== payload) attempt.current = { payload, id: newId() }
    try {
      const { error } = editingId
        ? await supabase.rpc('update_mobile_address', { p_id: editingId, p_data: clean, p_original: initial.current })
        : await supabase.rpc('save_mobile_address', { p_id: attempt.current.id, p_data: clean, p_default: false })
      if (error) throw error
      setAdding(false); setEditingId(null); setSelected(null); setDraft(empty); initial.current = empty; await load()
    } catch (failure) {
      const code = (failure as { code?: string })?.code
      setError(!editingId ? 'Could not confirm the address was saved. Retry without changing the form to avoid duplicates.'
        : code === 'PGRST202' || code === '42883' ? 'Address editing is not enabled on this server yet. Your changes are kept here; no new address was created.'
        : code === '40001' ? 'This address changed elsewhere. Your edits are kept here. Return to the address list and tap Refresh addresses before editing again.'
        : code === '42501' || code === '55000' ? 'This address cannot be edited safely. Keep the original and use “Use as new address” from its details instead.'
        : 'Could not confirm your changes were saved. Your edits are kept here. Check the address list before retrying.')
    }
    finally { lock.current = false; setBusy(false) }
  }
  async function setDefault(item: Address) {
    if (!account || lock.current || item.is_default || items.length < 2) return
    lock.current = true; setBusy(true); setError('')
    try { const { error } = await supabase.rpc('set_mobile_default_address', { p_id: item.id }); if (error) throw error; const refreshed = await load(); if (selected && refreshed) setSelected(refreshed.find(address => address.id === selected.id) || null) }
    catch { setError('Unable to set the default address. Please retry.') }
    finally { lock.current = false; setBusy(false) }
  }
  function beginNew(source?: Address, edit = false) {
    const values = source ? Object.fromEntries(Object.keys(fields).map(key => [key, source[key as keyof Address] == null ? '' : String(source[key as keyof Address])])) as Draft : empty
    setEditingId(edit && source ? source.id : null); setError(''); setDraft(values); initial.current = values; attempt.current = { payload: '', id: newId() }
    setCoordinates(!!values.latitude || !!values.longitude); setAdding(true)
  }
  const field = (key: keyof Draft) => <Field key={key} label={fields[key]} value={draft[key]} onChangeText={value => { setDraft(current => ({ ...current, [key]: value })); setError('') }} maxLength={250} editable={!busy} keyboardType={key === 'phone' ? 'phone-pad' : key === 'postcode' ? 'number-pad' : 'default'} />
  const emptyState = !adding && !selected && !loading && !loadError && !items.length
  return <Transition identity={adding ? editingId || 'add-address' : selected?.id || 'address-list'} fill><Page title={adding ? editingId ? 'Edit address.' : 'Add address.' : selected ? 'Address details.' : 'Your addresses.'} onBack={back} backDisabled={busy} formLayout={adding} growContent={emptyState}>
    {adding ? <>
      <Text style={ui.body}>{editingId ? 'Update this saved address. Its default selection and existing repair snapshots stay unchanged.' : selected ? 'Save an updated copy as a new address. The original address and existing repair records stay unchanged.' : 'Your first address becomes the default automatically. You can change the default from your address list.'}</Text>
      {!!legacyAddress && <Message text={t('Previously saved home address: {address}', { address: legacyAddress })} />}
      <GlassCard style={ui.card}><Text style={[ui.label, { color: '#FFD399' }]}>ADDRESS · MANUAL ENTRY</Text>{(['address_line_1','address_line_2','city','state','postcode','country'] as (keyof Draft)[]).map(field)}</GlassCard>
      <GlassCard style={ui.card}><Text style={[ui.label, { color: '#FFD399' }]}>CONTACT & DELIVERY · OPTIONAL</Text>{(['label','recipient_name','phone','access_notes'] as (keyof Draft)[]).map(field)}</GlassCard>
      <GlassCard style={ui.card}><Text style={[ui.label, { color: '#FFD399' }]}>LOCATION · OPTIONAL</Text><LocationPicker value={draft} disabled={busy} onBusyChange={setLocationBusy} onChange={patch => {
        setDraft(current => ({ ...current, latitude: patch.latitude, longitude: patch.longitude,
          address_line_1: (patch.replaceAddress || !current.address_line_1.trim()) ? patch.street || current.address_line_1 : current.address_line_1,
          city: (patch.replaceAddress || !current.city.trim()) ? patch.city || current.city : current.city,
          state: (patch.replaceAddress || !current.state.trim()) ? patch.state || current.state : current.state,
          postcode: (patch.replaceAddress || !current.postcode.trim()) ? patch.postcode || current.postcode : current.postcode,
          country: (patch.replaceAddress || !current.country.trim()) ? patch.country || current.country : current.country,
        })); setCoordinates(true); setError('')
      }} /></GlassCard>
      <Button title={coordinates ? 'Hide map coordinates' : 'Add map coordinates (optional)'} secondary disabled={busy} onPress={() => setCoordinates(value => !value)} />
      {coordinates && <GlassCard style={ui.card}><Text style={ui.body}>Check that both coordinates match your written address. Review the filled address and add your building, floor or unit if needed.</Text>{field('latitude')}{field('longitude')}</GlassCard>}
      <Message text={error} error /><Button title={editingId ? 'Save changes' : 'Save address'} busy={busy} disabled={locationBusy || (!!editingId && !dirty)} onPress={() => void save()} />
    </> : selected ? <>
      <GlassCard style={ui.card}><Text style={ui.title}>{selected.label || 'Address'}<Text>{selected.is_default ? ' · Default' : ''}</Text></Text><Text translateCopy={false} selectable style={[ui.body, { color: '#EFF4FA', fontSize: 16, lineHeight: 25 }]}>{formatAddress(selected)}</Text><Message translateCopy={false} text={[selected.recipient_name, selected.phone, selected.access_notes].filter(Boolean).join('\n')} /><AddressMap address={selected} /></GlassCard>
      {onSelect && <Button title="Use this address for repair" disabled={busy} onPress={() => onSelect(selected)} />}
      {items.length > 1 && !selected.is_default && <Button title="Set as default" secondary busy={busy} onPress={() => void setDefault(selected)} />}
      <Button title="Edit address" disabled={busy} onPress={() => beginNew(selected, true)} />
      <Button title="Use as new address" secondary disabled={busy} onPress={() => beginNew(selected)} />
      <Text style={[ui.body, { marginTop: 12 }]}>Addresses protected by existing repair records may require a new copy instead.</Text>
    </> : loading ? <Message text="Loading addresses…" /> : loadError ? null : emptyState ? <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 36, gap: 16 }}>
      <Svg accessibilityLabel="Address map" width={76} height={76} viewBox="0 0 24 24" fill="none"><Path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z M9 3v15 M15 6v15" stroke="#FFBE69" strokeWidth={1.3} /></Svg>
      <Text accessibilityRole="header" style={{ color: '#EFF4FA', fontSize: 23, fontWeight: '600', textAlign: 'center' }}>A place for your home care.</Text>
      <Text style={[ui.body, { textAlign: 'center' }]}>Add a service address so your technician knows where to go. Your first address becomes your default.</Text>
      <Button title="Add address" onPress={() => beginNew()} />
    </View> : <>
      <Text style={ui.body}>{onSelect ? 'Open an address to check the details and select it for this repair.' : 'Your profile displays your default address.'}</Text>
      {items.map(item => <GlassCard key={item.id} style={ui.card}>
        <Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={`${item.label || t('Address')}${item.is_default ? ', ' + t('Default') : ''}, ${formatAddress(item)}`} onPress={() => { setError(''); setSelected(item) }} style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1, minHeight: 72 })}>
          <Text style={[ui.label, { color: item.is_default ? '#91DFC8' : '#FFD399' }]}><Text>{item.is_default ? 'Default' : 'Saved address'}</Text>{item.label ? ` · ${item.label}` : ''}</Text>
          <Text translateCopy={false} style={[ui.body, { color: '#EFF4FA', fontSize: 16, lineHeight: 25 }]}>{formatAddress(item)}</Text><Text style={[ui.link, { marginTop: 12 }]}>View details →</Text>
        </Pressable>
        {items.length > 1 && !item.is_default && <Button title="Set as default" secondary busy={busy} onPress={() => void setDefault(item)} />}
      </GlassCard>)}
      <Button title="Add address" disabled={busy} onPress={() => beginNew()} />
      <Button title="Refresh addresses" secondary disabled={busy} onPress={() => void load()} />
    </>}
    {!adding && <Message text={error} error />}<Message text={loadError} error />
    {!adding && !!loadError && <Button title="Retry loading addresses" busy={busy} onPress={() => void load()} />}
    <ConfirmDialog visible={leave} title="Discard address details?" message="These details have not been saved." confirmLabel="Discard changes" onCancel={() => setLeave(false)} onConfirm={() => { setLeave(false); setAdding(false); setError('') }} />
  </Page></Transition>
}
