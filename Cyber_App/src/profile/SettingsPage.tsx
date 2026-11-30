import AppearancePage from '../appearance/AppearancePage'
import { useEffect, useState } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, View } from '../appearance/primitives'
import PermissionGate from '../permissions/PermissionGate'
import AccountSecurityPage from './AccountSecurityPage'
import { GlassCard } from '../shared/Glass'
import { Page, ui } from '../shared/ui'

export default function SettingsPage({ onBack, onSignedOut }: { onBack: () => void; onSignedOut?: () => void }) {
  const [security, setSecurity] = useState(false)
  const [permissions, setPermissions] = useState(false)
  const [appearance, setAppearance] = useState<'Theme' | 'Text Size' | 'Language' | null>(null)
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (security) return false
      if (appearance) setAppearance(null); else if (permissions) setPermissions(false); else onBack()
      return true
    })
    return () => listener.remove()
  }, [permissions, security, appearance, onBack])
  if (appearance) return <AppearancePage screen={appearance} onBack={() => setAppearance(null)} />
  if (security) return <AccountSecurityPage onBack={() => setSecurity(false)} onSignedOut={onSignedOut} />
  if (permissions) return <PermissionGate onComplete={() => setPermissions(false)} />
  return <Page title="Settings." onBack={onBack}>
    <Text style={ui.body}>Make CyberHub work for you.</Text>
    <Text style={s.heading}>DEVICE ACCESS</Text>
    <GlassCard style={s.group}>
      <Pressable accessibilityRole="button" accessibilityLabel="App permissions" onPress={() => setPermissions(true)} style={({ pressed }) => [s.row, pressed && s.pressed]}>
        <View style={s.copy}><Text style={s.title}>App permissions</Text><Text style={s.detail}>Camera and notification access</Text></View><Text style={s.arrow}>›</Text>
      </Pressable>
    </GlassCard>
    <Text style={s.heading}>ACCOUNT</Text>
    <GlassCard style={s.group}><Pressable accessibilityRole="button" accessibilityLabel="Account security" onPress={() => setSecurity(true)} style={({ pressed }) => [s.row, pressed && s.pressed]}><View style={s.copy}><Text style={s.title}>Account security</Text><Text style={s.detail}>Security controls and availability</Text></View><Text style={s.arrow}>›</Text></Pressable></GlassCard>
    <Text style={s.heading}>APPEARANCE & LANGUAGE</Text>
    <GlassCard style={s.group}>{(['Theme', 'Text Size', 'Language'] as const).map(label =>
      <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={() => setAppearance(label)} style={({ pressed }) => [s.row, pressed && s.pressed]}>
        <View style={s.copy}><Text style={s.title}>{label}</Text><Text style={s.detail}>{label === 'Theme' ? 'Light, dark or system' : label === 'Text Size' ? 'Make text easier to read' : 'Choose your language'}</Text></View><Text style={s.arrow}>›</Text>
      </Pressable>)}</GlassCard>
  </Page>
}

const s = StyleSheet.create({
  heading: { color: '#FFD399', fontSize: 11, letterSpacing: 1.4, fontWeight: '700', marginTop: 28, marginBottom: 12 },
  group: { borderRadius: 24, overflow: 'hidden' },
  row: { minHeight: 76, padding: 20, flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderBottomWidth: 1, borderColor: '#CCE1FF12' },
  copy: { flex: 1, minWidth: 100 }, title: { color: '#EFF4FA', fontSize: 16, fontWeight: '600' },
  detail: { color: '#BCCADE', fontSize: 13, lineHeight: 21, marginTop: 5 },
  arrow: { color: '#FFBE69', fontSize: 26 }, badge: { color: '#FFD399', backgroundColor: '#FFA52A16', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, fontSize: 11 },
  pressed: { backgroundColor: '#C9E1FF0C' },
})
