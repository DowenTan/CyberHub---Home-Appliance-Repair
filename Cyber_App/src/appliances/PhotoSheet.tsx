import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from '../appearance/primitives'
import { useRef, useState } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GlassCard } from '../shared/Glass'
import { Button, ui } from '../shared/ui'
import type { PhotoSource } from '../shared/selectPhoto'

export default function PhotoSheet({ hasPhoto, onClose, onChoose, onRemove }: { hasPhoto: boolean; onClose: () => void; onChoose: (source: PhotoSource) => void; onRemove: () => void }) {
  const insets = useSafeAreaInsets()
  const [visible, setVisible] = useState(true)
  const pending = useRef<PhotoSource | null>(null)
  const choose = (source: PhotoSource) => {
    if (Platform.OS === 'ios') { pending.current = source; setVisible(false) }
    else { onClose(); onChoose(source) }
  }
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={() => { onClose(); if (pending.current) onChoose(pending.current) }}>
    <View style={[s.overlay, { paddingTop: insets.top + 16, paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Close photo options" onPress={onClose} />
      <GlassCard style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}><ScrollView contentContainerStyle={{ padding: 20 }}>
        <View style={s.handle} /><Text accessibilityRole="header" style={s.title}>Appliance photo</Text><Text style={ui.body}>Choose a clear photo of your appliance. Changes are saved only when you tap Save appliance.</Text>
        <Button title="Take photo" onPress={() => choose('camera')} />
        <Button title="Choose from gallery" secondary onPress={() => choose('gallery')} />
        {hasPhoto && <Button title="Remove photo" secondary onPress={() => { onClose(); onRemove() }} />}
        <Button title="Cancel" secondary onPress={onClose} />
      </ScrollView></GlassCard>
    </View>
  </Modal>
}
const s = StyleSheet.create({ overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: '#030916AA' }, sheet: { width: '100%', maxWidth: 560, maxHeight: '100%', borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: '#17263B' }, title: { color: '#EFF4FA', fontSize: 23, fontWeight: '600', marginBottom: 10 }, handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#ACBCD1', alignSelf: 'center', marginBottom: 18 } })
