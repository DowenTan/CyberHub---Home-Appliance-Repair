import type { PropsWithChildren } from 'react'
import { Modal, ScrollView, StyleSheet, Text, View } from '../appearance/primitives'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GlassCard } from '../shared/Glass'

export default function ApplianceModal({ title, onClose, children }: PropsWithChildren<{ title: string; onClose: () => void }>) {
  const insets = useSafeAreaInsets()
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={[s.overlay, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
      <GlassCard style={s.card}><ScrollView accessibilityViewIsModal keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 22 }}><Text accessibilityRole="header" style={s.title}>{title}</Text>{children}</ScrollView></GlassCard>
    </View>
  </Modal>
}
const s = StyleSheet.create({ overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#030916DD' }, card: { width: '100%', maxWidth: 560, maxHeight: '100%', borderRadius: 26 }, title: { color: '#EFF4FA', fontSize: 23, fontWeight: '600', marginBottom: 16 } })
