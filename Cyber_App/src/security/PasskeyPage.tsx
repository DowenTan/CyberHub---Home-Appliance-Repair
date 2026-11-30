import { useEffect, useState } from 'react'
import { BackHandler, Pressable, Text, View } from '../appearance/primitives'
import { Button, Message, Page, ui } from '../shared/ui'
import { GlassCard } from '../shared/Glass'
import { ConfirmDialog } from '../shared/ConfirmDialog'

export default function PasskeyPage({ onBack }: { onBack: () => void }) {
  const [screen, setScreen] = useState<'list' | 'add'>('list')
  const [example, setExample] = useState(false), [deleting, setDeleting] = useState(false)
  const [prompt, setPrompt] = useState(false), [suppress, setSuppress] = useState(false)
  const [missing, setMissing] = useState(false)
  const back = () => { if (screen === 'add') setScreen('list'); else onBack() }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => listener.remove()
  }, [screen, onBack])
  return <Page title={screen === 'add' ? 'Add Passkey' : 'Passkeys'} onBack={back} arrowBack>
    <Text style={ui.body}>UI preview only. CyberHub does not register, read or delete device credentials here.</Text>
    {screen === 'add' ? <GlassCard style={ui.card}>
      <Text style={[ui.title, { fontSize: 23 }]}>A simpler way to sign in</Text>
      <Text style={ui.body}>When supported, a passkey lets your device confirm your identity with its screen lock, fingerprint or face. Your biometric data stays with your device.</Text>
      <Message text="Passkey registration is not available yet. Continue using your password. No authentication method will be changed." />
      <Button title="Create passkey" disabled onPress={() => {}} />
      <Button title="Cancel" secondary onPress={() => setScreen('list')} />
    </GlassCard> : <>
      {!example ? <View style={{ paddingVertical: 30, gap: 12 }}><Text style={[ui.title, { fontSize: 23 }]}>No connected passkeys</Text><Text style={ui.body}>Passkey management is not connected. This screen cannot inspect credentials on your devices.</Text></View> : <GlassCard style={ui.card}>
        <Text style={ui.label}>EXAMPLE LAYOUT — NOT REGISTERED</Text>
        <Text style={[ui.title, { fontSize: 21 }]}>Example phone passkey</Text>
        <Text style={ui.body}>Device label · Created date · Last used date</Text>
        <Button title="Delete example passkey" destructive onPress={() => setDeleting(true)} />
      </GlassCard>}
      <Button title="Add Passkey" onPress={() => setScreen('add')} />
      <Button title={example ? 'Hide list preview' : 'Preview registered list'} secondary onPress={() => setExample(!example)} />
      <Text style={[ui.title, { fontSize: 21, marginTop: 28 }]}>About passkeys</Text>
      <Text style={ui.body}>Passkeys use a public/private key pair instead of a password. Registration requires a verified account and server challenge. These screens do not provide that integration yet.</Text>
      <Button title="Preview sign-in prompt" secondary onPress={() => setPrompt(true)} />
      <Button title="Preview missing-passkey message" secondary onPress={() => setMissing(true)} />
      {missing && <><Text style={ui.label}>EXAMPLE ERROR STATE — NO DEVICE LOOKUP WAS MADE</Text><Message text="No passkey found on this device. Sign in with your password instead." /><Button title="Dismiss message" secondary onPress={() => setMissing(false)} /></>}
    </>}
    <ConfirmDialog visible={deleting} title="Delete example passkey?" message="This removes only the sample card from this UI preview. No real passkey or account access will change." confirmLabel="Delete example" cancelLabel="Cancel" destructive confirmFirst onConfirm={() => { setExample(false); setDeleting(false) }} onCancel={() => setDeleting(false)} />
    <ConfirmDialog visible={prompt} title="Sign in faster next time. Create a passkey?" message="Prompt preview only. Registration is not available; this will open information about passkeys." confirmLabel="Create passkey" cancelLabel="Not now" confirmFirst onConfirm={() => { setPrompt(false); setScreen('add') }} onCancel={() => setPrompt(false)}>
      <Text style={ui.body}>Prompt preview only. Registration is not available; this opens information about passkeys.</Text>
      <Pressable accessibilityRole="checkbox" accessibilityLabel="Don't ask again" accessibilityState={{ checked: suppress }} aria-checked={suppress} onPress={() => setSuppress(!suppress)} style={{ minHeight: 48, paddingVertical: 12, flexDirection: 'row', gap: 12, alignItems: 'center' }}><Text style={ui.link}>{suppress ? '☑' : '☐'}</Text><Text style={ui.body}>Don't ask again</Text></Pressable>
      <Text style={ui.label}>Preview choice only, not saved. No automatic prompts run after login.</Text>
    </ConfirmDialog>
  </Page>
}
