import { useAppearance } from '../appearance/AppearanceProvider'
import { useEffect, useState } from 'react'
import { BackHandler, Image, Text, View } from '../appearance/primitives'
import Constants from 'expo-constants'
import { Button, Page, ui } from '../shared/ui'
import { GlassCard } from '../shared/Glass'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import { legalDraftNotice, legalUpdated, privacy, terms } from './legalContent'

export default function AboutPage({ onBack }: { onBack: () => void }) {
  const { t } = useAppearance()
  const [document, setDocument] = useState<'terms' | 'privacy' | null>(null)
  const [updates, setUpdates] = useState(false)
  const version = Constants.expoConfig?.version || 'Unavailable'
  const back = () => { if (document) setDocument(null); else onBack() }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => listener.remove()
  }, [document, onBack])
  if (document) return <Page key={document} title={document === 'terms' ? 'Terms of Service' : 'Privacy Policy'} onBack={back}>
    <Text style={ui.body}><Text>Last updated: </Text>{legalUpdated}</Text>
    <GlassCard style={ui.card}><Text style={[ui.body, { color: '#FFD399' }]}>{legalDraftNotice}</Text></GlassCard>
    {(document === 'terms' ? terms : privacy).map(section => <View key={section.title} style={{ marginTop: 24 }}>
      <Text accessibilityRole="header" style={{ color: '#EFF4FA', fontSize: 18, fontWeight: '600', marginBottom: 10 }}>{section.title}</Text>
      <Text selectable style={[ui.body, { fontSize: 15, lineHeight: 25 }]}>{section.body}</Text>
    </View>)}
  </Page>
  return <Page title="About CyberHub." onBack={back}>
    <View style={{ alignItems: 'center', paddingVertical: 24 }}>
      <Image accessibilityLabel="CyberHub app icon" source={require('../../assets/cyberhub_icon.png')} style={{ width: 104, height: 104, borderRadius: 26 }} />
      <Text style={{ color: '#EFF4FA', fontSize: 25, fontWeight: '600', marginTop: 16 }}>CyberHub</Text>
      <Text style={[ui.body, { marginTop: 8 }]}><Text>Version </Text>{version}</Text>
      <Text style={[ui.body, { textAlign: 'center', marginTop: 8 }]}>A little care for the appliances you rely on.</Text>
    </View>
    <GlassCard style={ui.card}>
      <Button title="Check for updates" secondary onPress={() => setUpdates(true)} />
      <Button title="Terms of Service" secondary onPress={() => setDocument('terms')} />
      <Button title="Privacy Policy" secondary onPress={() => setDocument('privacy')} />
      <Text style={[ui.body, { marginTop: 16 }]}>Legal documents are testing drafts pending operator review.</Text>
    </GlassCard>
    <ConfirmDialog visible={updates} title="Installed preview" message={t('Version {version} is installed. Online update checks are not available in this preview. No update has been downloaded or installed.', { version })} confirmLabel="Got it" onConfirm={() => setUpdates(false)} onCancel={() => setUpdates(false)} />
  </Page>
}
