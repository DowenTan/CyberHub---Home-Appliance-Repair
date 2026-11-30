import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Image, Keyboard, Pressable, Text, View } from '../appearance/primitives'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { Button, Message, Page, ui } from '../shared/ui'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { GlassCard } from '../shared/Glass'
import { newId } from '../addresses/types'
import { PhotoSource, SelectedPhoto, releasePhoto, selectPhoto } from '../shared/selectPhoto'
import { ApplianceDraft, applianceFields, appliancePayload, emptyAppliance, validateAppliance } from './fields'
import ApplianceForm from './ApplianceForm'
import PhotoSheet from './PhotoSheet'
import ApplianceModal from './ApplianceModal'
import ApplianceDetails from './ApplianceDetails'
import { savePhoto } from './savePhoto'
import { deleteOwnedRecord } from '../shared/backend'

export default function AppliancePage({ id, onBack, onSaved }: { id?: string; onBack: () => void; onSaved: () => void }) {
  const { account } = useAuth()
  const [recordId, setRecordId] = useState(id || '')
  const [draft, setDraft] = useState(emptyAppliance)
  const [baseline, setBaseline] = useState(emptyAppliance)
  const [editing, setEditing] = useState(!id)
  const [loading, setLoading] = useState(!!id)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [leave, setLeave] = useState(false)
  const [cover, setCover] = useState('')
  const [coverUrl, setCoverUrl] = useState('')
  const [photo, setPhoto] = useState<SelectedPhoto | null>(null)
  const [photoSheet, setPhotoSheet] = useState(false)
  const [removeCover, setRemoveCover] = useState(false)
  const [coverError, setCoverError] = useState(false)
  const [coverRetry, setCoverRetry] = useState(0)
  const [dialog, setDialog] = useState<'review' | 'menu' | 'delete' | 'photo' | 'preview' | null>(null)
  const [notice, setNotice] = useState('')
  const reviewReady = useRef(false)
  useEffect(() => () => releasePhoto(photo), [photo])
  const [timestamps, setTimestamps] = useState({ created_at: '', updated_at: '' })
  const attempt = useRef({ id: newId(), payload: '' })
  const lock = useRef(false)
  const dirty = !!photo || (removeCover && !!cover) || JSON.stringify(draft) !== JSON.stringify(baseline)
  const discard = () => { setLeave(false); setPhoto(null); setRemoveCover(false); setDraft(baseline); setError(''); if (recordId) setEditing(false); else onBack() }
  const back = useCallback(() => { if (lock.current) return; if (editing && dirty) setLeave(true); else if (editing && recordId) setEditing(false); else onBack() }, [editing, dirty, recordId, onBack])
  useEffect(() => { const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true }); return () => listener.remove() }, [back])
  const load = useCallback(async () => {
    if (!account || !id) return
    setLoading(true); setLoadError('')
    try { const { data, error } = await supabase.from('appliances').select('*').eq('id', id).eq('owner_id', account.id).is('archived_at',null).single(); if (error) throw error
      const values = Object.fromEntries(Object.keys(emptyAppliance).map(key => [key, data[key] == null ? '' : String(data[key])])) as ApplianceDraft
      setDraft(values); setBaseline(values); setCover(data.cover_image_path || ''); setTimestamps(data)
    } catch { setLoadError('Unable to load this appliance. Please retry.') } finally { setLoading(false) }
  }, [id, account?.id])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    let active = true; setCoverUrl(''); setCoverError(false)
    if (cover) void supabase.storage.from('appliance-covers').createSignedUrl(cover, 3600).then(({ data, error }) => {
      if (active) { setCoverUrl(data?.signedUrl || ''); setCoverError(!!error || !data?.signedUrl) }
    }).catch(() => { if (active) setCoverError(true) })
    return () => { active = false }
  }, [cover, coverRetry])
  async function choose(source: PhotoSource) {
    if (!account || lock.current) return
    lock.current = true; setBusy(true); setError('')
    try { const value = await selectPhoto(account.id, source); if (value) { setPhoto(value); setRemoveCover(false); setEditing(true) } }
    catch (cause) { setError(cause instanceof Error && /^(Camera permission|Update your CyberHub|Could not|Choose |This |No readable)/.test(cause.message) ? cause.message : 'Unable to select this photo. Please retry. Your details have been kept.') }
    finally { lock.current = false; setBusy(false) }
  }
  async function save() {
    if (!account || lock.current || !reviewReady.current) return
    const invalid=validateAppliance(draft, recordId ? baseline.category : undefined); if(invalid) {setError(invalid);return}
    lock.current=true;setBusy(true);setSaving(true);setError('')
    const payload={...appliancePayload(draft),cover_image_path:removeCover ? null : photo?.path || cover || null}
    const serialized=JSON.stringify(payload)
    if(attempt.current.payload!==serialized) attempt.current={id:newId(),payload:serialized}
    const target=recordId || attempt.current.id
    try {
      if(photo) { const {error}=await supabase.storage.from('appliance-covers').upload(photo.path,photo.bytes,{contentType:photo.type,upsert:true}); if(error) throw error }
      if(recordId) { const {data,error}=await supabase.from('appliances').update(payload).eq('id',target).eq('owner_id',account.id).select('id,created_at,updated_at').single(); if(error) throw error; if(data) setTimestamps(data) }
      else {const {data,error}=await supabase.from('appliances').insert({...payload,id:target,owner_id:account.id}).select('id,created_at,updated_at').single(); if(error) {const existing=await supabase.from('appliances').select('id,created_at,updated_at').eq('id',target).eq('owner_id',account.id).maybeSingle();if(!existing.data)throw error;setTimestamps(existing.data)}else if(data)setTimestamps(data)}
      setRecordId(target);setBaseline(draft);setCover(payload.cover_image_path || '');setPhoto(null);setRemoveCover(false);setEditing(false);onSaved()
    } catch {setError('Could not confirm your appliance was saved. Your details are still here; please retry.')} finally {lock.current=false;setBusy(false);setSaving(false);setDialog(null);reviewReady.current=false}
  }
  function requestSave() {
    if (lock.current) return
    const invalid = validateAppliance(draft, recordId ? baseline.category : undefined)
    if (invalid) { setError(invalid); return }
    Keyboard.dismiss(); reviewReady.current = true; setDialog('review')
  }
  function closeDialog() { if (!lock.current) { setDialog(null); reviewReady.current = false } }
  async function removeAppliance() {
    if (!account || !recordId || lock.current || dialog !== 'delete') return
    lock.current = true; setBusy(true); setError('')
    try {
      await deleteOwnedRecord('appliances', recordId, account.id)
      onSaved(); onBack()
    } catch (cause) {
      setError(cause instanceof Error && /^(This |The deletion|Sign in|Could not confirm)/.test(cause.message) ? cause.message : 'Could not confirm deletion. Refresh before retrying.')
    } finally { lock.current = false; setBusy(false); setDialog(null) }
  }
  async function download() {
    if (!cover || !account || lock.current) return
    lock.current = true; setBusy(true); setError(''); setNotice('')
    try {
      const result = await savePhoto(async () => {
        const { data, error } = await supabase.storage.from('appliance-covers').download(cover)
        if (error || !data) throw new Error('Download failed')
        return data
      })
      setNotice(result === 'saved' ? 'Photo download completed.' : 'Photo download cancelled.')
    } catch { setError('Could not save the photo. Check access and available space, then retry. A partial local file may remain if writing was interrupted.') }
    finally { lock.current = false; setBusy(false) }
  }
  const invalid = validateAppliance(draft, recordId ? baseline.category : undefined)
  const saveReason = busy ? 'Please wait…' : invalid || (recordId && !dirty ? 'No changes to save.' : '')
  const saveFooter = editing && !loading && !loadError ? <><Text accessibilityLiveRegion="polite" style={ui.body}>{saveReason || 'Your details are ready to save.'}</Text><Message text={error} error /><Button title={saving ? 'Saving…' : 'Save appliance'} busy={busy} disabled={!!invalid || (!!recordId && !dirty)} onPress={requestSave} /></> : undefined
  return <Page formLayout headerRight={!editing && <Pressable accessibilityRole="button" accessibilityLabel="Appliance actions" disabled={busy} onPress={() => setDialog('menu')} style={{ alignSelf: 'flex-end', minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#FFBE69', fontSize: 28 }}>⋮</Text></Pressable>} footer={saveFooter} title={editing ? recordId ? 'Edit appliance.' : 'Add appliance.' : 'Appliance details.'} onBack={back} backDisabled={busy}>
    {loading ? <Message text="Loading appliance…" /> : loadError ? <><Message text={loadError} error /><Button title="Retry" onPress={() => void load()} /></> : <>
      
      <Pressable accessibilityRole="button" accessibilityLabel={editing ? "Appliance photo options" : "View appliance photo"} disabled={busy || (!editing && !coverUrl)} onPress={() => editing ? setPhotoSheet(true) : setDialog('photo')} onLongPress={!editing && coverUrl ? () => setDialog('preview') : undefined} style={({ pressed }) => ({ opacity: pressed || busy ? 0.65 : 1 })}>
        <GlassCard style={{ overflow: 'hidden', borderRadius: 24, marginBottom: 12 }}>
          {(photo?.uri || (!removeCover && coverUrl && !coverError)) ? <Image accessibilityLabel="Appliance cover preview" source={{ uri: photo?.uri || coverUrl }} resizeMode="contain" style={{ aspectRatio: 4 / 3, width: '100%' }} onError={() => { if (!photo) setCoverError(true) }} /> : <View style={{ height: 130, justifyContent: 'center', alignItems: 'center', padding: 24 }}><Text style={ui.body}>{removeCover ? 'Photo will be removed when saved' : coverError ? 'Photo preview is unavailable' : cover ? 'Loading photo…' : editing ? 'Add an appliance photo' : 'No photo added'}</Text></View>}
          <Text style={[ui.body, { padding: 16 }]}>{busy && !saving ? 'Preparing photo…' : !editing ? (cover ? 'Tap for photo options · Hold to preview' : 'Add a photo from Edit appliance') : photo || (cover && !removeCover) ? 'Tap to change photo' : 'Take a photo or choose from gallery'}</Text>
        </GlassCard>
      </Pressable>
      {coverError && !photo && !removeCover && <Button title="Retry photo preview" secondary disabled={busy} onPress={() => setCoverRetry(value => value + 1)} />}
      {editing && <Text accessibilityLiveRegion="polite" style={ui.body}>{photo ? 'Photo selected · Save appliance to keep it.' : removeCover ? 'Removal pending · Save appliance to confirm.' : 'Optional · JPG, PNG or WebP · Up to 5 MB'}</Text>}
      {editing ? <ApplianceForm draft={draft} existing={!!recordId} legacyCategory={recordId ? baseline.category : undefined} busy={busy} onChange={(key, value) => { setDraft(current => ({ ...current, [key]: value })); setError('') }} /> : <ApplianceDetails draft={baseline} created={timestamps.created_at} updated={timestamps.updated_at} />}
      {!editing && <><Message text={error} error /><Message text={notice} /></>}

    </>}
    {dialog && <ApplianceModal title={dialog === 'review' ? 'Review appliance' : dialog === 'delete' ? 'Delete this appliance?' : dialog === 'menu' ? 'Appliance actions' : 'Appliance photo'} onClose={closeDialog}>
      {dialog === 'review' && <>
        {(photo?.uri || (!removeCover && coverUrl)) && <Image source={{ uri: photo?.uri || coverUrl }} resizeMode="contain" style={{ height: 150, width: '100%' }} />}
        <Text style={ui.body}>{removeCover ? 'Photo: remove existing photo' : photo ? 'Photo: selected for upload' : cover ? 'Photo: unchanged' : 'Photo: —'}</Text>
        <ApplianceDetails draft={draft} /><Button title="Confirm" busy={busy} onPress={() => void save()} /><Button title="Back to edit" secondary disabled={busy} onPress={closeDialog} />
      </>}
      {dialog === 'menu' && <><Button title="Edit appliance" onPress={() => { closeDialog(); setError(''); setEditing(true) }} /><Pressable accessibilityRole="button" accessibilityLabel="Delete appliance" onPress={() => setDialog('delete')} style={{ minHeight: 49, justifyContent: 'center', alignItems: 'center', marginTop: 16, borderRadius: 14, backgroundColor: '#FF968920', borderWidth: 1, borderColor: '#FF968955' }}><Text style={{ color: '#FF9689', fontWeight: '700' }}>Delete appliance</Text></Pressable><Button title="Cancel" secondary onPress={closeDialog} /></>}
      {dialog === 'delete' && <><Text style={ui.body}>This cannot be undone. Appliances linked to service or warranty records cannot be deleted. Saved photos are not deleted by this action.</Text><Pressable accessibilityRole="button" accessibilityLabel="Delete" disabled={busy} onPress={() => void removeAppliance()} style={{ minHeight: 49, borderRadius: 14, backgroundColor: '#FF968920', borderWidth: 1, borderColor: '#FF968955', alignItems: 'center', justifyContent: 'center', marginTop: 16 }}><Text style={{ color: '#FFB7AC', fontWeight: '700' }}>{busy ? 'Deleting…' : 'Delete'}</Text></Pressable><Button title="Cancel" secondary disabled={busy} onPress={closeDialog} /></>}
      {dialog === 'photo' && <><Button title="Preview photo" onPress={() => setDialog('preview')} /><Button title="Save photo" secondary onPress={() => { closeDialog(); void download() }} /><Button title="Cancel" secondary onPress={closeDialog} /></>}
      {dialog === 'preview' && <><Image accessibilityLabel="Full appliance photo" source={{ uri: coverUrl }} resizeMode="contain" style={{ aspectRatio: 4 / 3, width: '100%' }} /><Message text={error} error /><Message text={notice} /><Button title="Download photo" secondary busy={busy} onPress={() => void download()} /><Button title="Close" secondary disabled={busy} onPress={closeDialog} /></>}
    </ApplianceModal>}
    {photoSheet && <PhotoSheet hasPhoto={!!photo || (!!cover && !removeCover)} onClose={() => setPhotoSheet(false)} onChoose={source => void choose(source)} onRemove={() => { setPhoto(null); setRemoveCover(!!cover); setEditing(true); setError('') }} />}
    <ConfirmDialog visible={leave} title="Discard appliance changes?" message="Your changes have not been saved." confirmLabel="Discard changes" onCancel={()=>setLeave(false)} onConfirm={discard} />
  </Page>
}
