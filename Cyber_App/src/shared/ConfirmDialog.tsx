import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from '../appearance/primitives'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, ui } from './ui'

export function ConfirmDialog({ visible, title, message, confirmLabel, cancelLabel = 'Cancel', busy = false, confirmFirst = false, destructive = false, children, onCancel, onConfirm }: {
  children?: ReactNode; confirmFirst?: boolean; destructive?: boolean; visible: boolean; title: string; message: string; confirmLabel: string; cancelLabel?: string; busy?: boolean; onCancel: () => void; onConfirm: () => void
}) {
  const insets = useSafeAreaInsets()
  const cancel = () => { if (!busy) onCancel() }
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={cancel}>
    <View style={[s.overlay, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingLeft: insets.left + 24, paddingRight: insets.right + 24 }]}>
      <Pressable style={StyleSheet.absoluteFill} disabled={busy} onPress={cancel} accessibilityLabel={cancelLabel} accessibilityRole="button" />
      <View accessibilityViewIsModal style={s.card}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 25 }}>
        <Text accessibilityRole="header" style={s.title}>{title}</Text>{children || <Text style={ui.body}>{message}</Text>}
        {confirmFirst && <Button title={confirmLabel} destructive={destructive} busy={busy} onPress={onConfirm} />}<Button title={cancelLabel} secondary disabled={busy} onPress={cancel} />{!confirmFirst && <Button title={confirmLabel} destructive={destructive} busy={busy} onPress={onConfirm} />}
        </ScrollView>
      </View>
    </View>
  </Modal>
}
const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#030916CC', padding: 24, justifyContent: 'center', alignItems: 'center' },
  card: { width: '100%', maxWidth: 420, maxHeight: '100%', overflow: 'hidden', borderRadius: 28, backgroundColor: '#17263B', borderWidth: 1, borderColor: '#BEDAFF55' },
  title: { color: '#EFF4FA', fontSize: 23, fontWeight: '600', marginBottom: 12 },
})
