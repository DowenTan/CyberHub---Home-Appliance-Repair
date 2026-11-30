import { useAppearance } from '../appearance/AppearanceProvider'
import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from '../appearance/primitives'
import Svg, { Path } from '../appearance/graphics'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GlassCard } from '../shared/Glass'
import { Button, Message, ui } from '../shared/ui'
import { notificationTime } from './presentation'
import type { NotificationItem } from './types'

export default function NotificationPopover({ items, loading, error, onClose, onOpen, onManage, onRetry }: {
  items: NotificationItem[]; loading: boolean; error: string; onClose: () => void;
  onOpen: (id: string) => void; onManage: () => void; onRetry: () => void;
}) {
  const { t, locale } = useAppearance()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  return <Modal transparent animationType="fade" onRequestClose={onClose}>
    <View style={{ flex: 1, backgroundColor: '#00000066', paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: insets.bottom + 16 }}>
      <Pressable accessibilityLabel="Close notification preview" accessibilityRole="button" onPress={onClose} style={{ position: 'absolute', inset: 0 }} />
      <GlassCard style={{ alignSelf: 'flex-end', width: '100%', maxWidth: 420, maxHeight: height - insets.top - insets.bottom - 32, borderRadius: 24, padding: 20 }}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={[ui.title, { fontSize: 24 }]}>Your updates</Text>
          {loading && <Message text="Loading notifications…" />}
          <Message text={error} error />
          {!!error && <Button title="Retry notifications" secondary busy={loading} onPress={onRetry} />}
          {!loading && !error && !items.length && <Text style={ui.body}>No notifications yet. Your updates will appear here.</Text>}
          {items.slice(0, 5).map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.title}. ${t(item.read ? 'Read' : 'Unread')}`} onPress={() => onOpen(item.id)} style={({ pressed }) => ({ paddingVertical: 16, minHeight: 48, borderBottomWidth: 1, borderBottomColor: '#B3C9EA25', opacity: pressed ? 0.65 : 1 })}>
            <Svg aria-hidden width={20} height={20} viewBox="0 0 24 24" fill="none"><Path d="M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3Z M10 21h4" stroke="#FFBE69" strokeWidth={1.6} /></Svg>
            <Text translateCopy={false} style={{ color: item.read ? '#D4DFF0' : '#FFBE69', fontSize: 16, fontWeight: '600' }}>{item.title}</Text>
            <Text translateCopy={false} numberOfLines={2} style={ui.body}>{item.body}</Text>
            <Text style={[ui.body, { marginTop: 6 }]}>{notificationTime(item, new Date(), locale)} · <Text>{item.read ? 'Read' : 'Unread'}</Text></Text>
          </Pressable>)}
          <Button title="Manage notifications" onPress={onManage} />
          <Button title="Close" secondary onPress={onClose} />
        </ScrollView>
      </GlassCard>
    </View>
  </Modal>
}
