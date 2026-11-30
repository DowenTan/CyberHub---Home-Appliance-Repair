import { useEffect, useRef, useState } from 'react'
import { BackHandler, Text } from '../appearance/primitives'
import { useAppearance } from '../appearance/AppearanceProvider'
import { listPasskeys, passkeyErrorMessage, registerPasskey, removePasskey, supportsAndroidPasskeys, type AccountPasskey } from '../auth/passkeys'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { GlassCard } from '../shared/Glass'
import { Button, Message, Page, ui } from '../shared/ui'

export default function AndroidPasskeyPage({ owner, onBack }: { owner: string; onBack: () => void }) {
  const { locale, t } = useAppearance()
  const [items, setItems] = useState<AccountPasskey[] | null>(null)
  const [selected, setSelected] = useState<AccountPasskey | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const supported = supportsAndroidPasskeys()

  useEffect(() => {
    let active = true
    void listPasskeys(owner).then(value => { if (active) setItems(value) })
      .catch(() => { if (active) setError('Could not load your passkeys.') })
    return () => { active = false }
  }, [owner])

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!lock.current) {
        if (selected) setSelected(null)
        else onBack()
      }
      return true
    })
    return () => listener.remove()
  }, [onBack, selected])

  async function run(action: 'refresh' | 'add' | 'remove') {
    if (lock.current) return
    lock.current = true
    setBusy(true); setError('')
    try {
      if (action === 'add') await registerPasskey(owner)
      if (action === 'remove' && selected) {
        await removePasskey(owner, selected.id)
        setItems(current => current?.filter(item => item.id !== selected.id) ?? null)
        setSelected(null)
      }
      setItems(await listPasskeys(owner))
    } catch (cause) {
      setError(passkeyErrorMessage(cause, 'Could not finish the passkey request. Refresh and try again.'))
    } finally { lock.current = false; setBusy(false) }
  }

  return <Page title="Passkeys" onBack={onBack} backDisabled={busy} arrowBack>
    <Message text={error} error />
    {!items && !error && <Message text="Loading passkeys…" />}
    {items?.length === 0 && <Text style={ui.body}>No passkeys registered.</Text>}
    {items?.map(item => <GlassCard key={item.id} style={ui.card}>
      <Text style={ui.title} translateCopy={!item.friendly_name}>{item.friendly_name || 'Passkey'}</Text>
      <Text style={ui.body}>{t('Added {date}', { date: new Date(item.created_at).toLocaleDateString(locale) })}</Text>
      <Button title="Remove passkey" destructive disabled={busy} onPress={() => setSelected(item)} />
    </GlassCard>)}
    {!supported && <Message text="Adding a passkey requires a compatible Android build and device." />}
    <Button title="Add passkey" busy={busy} disabled={!supported || !items} onPress={() => void run('add')} />
    <Button title="Refresh" secondary disabled={busy} onPress={() => void run('refresh')} />
    <ConfirmDialog visible={!!selected} title="Remove passkey?" message="This passkey will no longer sign in to CyberHub. Your credential manager may still show its saved copy." confirmLabel="Remove passkey" destructive onConfirm={() => void run('remove')} onCancel={() => { if (!lock.current) setSelected(null) }} />
  </Page>
}
