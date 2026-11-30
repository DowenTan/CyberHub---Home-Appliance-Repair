import { useAppearance } from '../appearance/AppearanceProvider'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, BackHandler, Easing, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useWindowDimensions } from '../appearance/primitives'
import { BlurTargetView } from 'expo-blur'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from '../appearance/graphics'
import { GlassBackground, GlassBackgroundContext, GlassCard } from '../shared/Glass'

import ApplianceModal from '../appliances/ApplianceModal'
import { Button, Message, ui } from '../shared/ui'
import type { NotificationItem } from './types'
import { notificationCategory, notificationGroups, notificationTime } from './presentation'

export default function NotificationsPage({ items, onBack, onRead, onReadAll, error = '', loading = false, onRetry, markingRead = false, notificationError = '', unreadTotal, onOpen, destinationLabel, onDelete, initialNotificationId }: {
  initialNotificationId?: string; onDelete?: (id: string) => Promise<boolean>; unreadTotal?: number; onOpen?: (item: NotificationItem) => boolean; destinationLabel?: (item: NotificationItem) => string | null;
  items: NotificationItem[]; onBack: () => void; onRead: (id: string) => void; onReadAll: () => void; error?: string; loading?: boolean; onRetry?: () => void; markingRead?: boolean; notificationError?: string
}) {
  const { t, locale } = useAppearance()
  const insets = useSafeAreaInsets()
  const background = useRef<View | null>(null)
  const backButton = useRef<View | null>(null)
  const progress = useRef(new Animated.Value(0)).current
  const { width } = useWindowDimensions()
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null)
  const [closing, setClosing] = useState(false)
  const [filter, setFilter] = useState<'All' | 'Unread'>('All')
  const [navigationMessage, setNavigationMessage] = useState('')
  const [selectedId, setSelectedId] = useState(initialNotificationId || '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const selected = items.find(item => item.id === selectedId)
  const unread = unreadTotal ?? items.filter(item => !item.read).length
  const groups = notificationGroups(items, filter === 'Unread')
  const visibleCount = groups.reduce((count, group) => count + group.items.length, 0)
  useEffect(() => {
    if (Platform.OS === 'web') backButton.current?.focus()
  }, [])
  useEffect(() => {
    let active = true
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduceMotion(value) }, () => { if (active) setReduceMotion(true) })
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
    return () => { active = false; listener.remove() }
  }, [])
  useEffect(() => {
    if (reduceMotion === null && !closing) return
    if (reduceMotion !== false) {
      progress.setValue(closing ? 0 : 1)
      if (closing) onBack()
      return
    }
    const animation = Animated.timing(progress, {
      toValue: closing ? 0 : 1, duration: closing ? 220 : 320,
      easing: closing ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    })
    animation.start(({ finished }) => { if (finished && closing) onBack() })
    return () => animation.stop()
  }, [closing, reduceMotion, progress, onBack])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { setClosing(true); return true })
    return () => listener.remove()
  }, [])

  return <GlassBackgroundContext.Provider value={background}><Animated.View accessibilityViewIsModal style={[s.root, {
    opacity: progress, transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [Math.min(width * 0.2, 90), 0] }) }],
  }]}>
    <BlurTargetView ref={background} style={StyleSheet.absoluteFill}><GlassBackground /></BlurTargetView>
    <ScrollView contentContainerStyle={[s.content, { paddingTop: Math.max(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0) + 18, paddingBottom: insets.bottom + 32, paddingLeft: insets.left + 22, paddingRight: insets.right + 22 }]}>
      <View style={s.toolbar}>
        <Pressable ref={backButton} accessibilityRole="button" accessibilityLabel="Back to previous page" disabled={closing} onPress={() => setClosing(true)} style={s.back}>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none"><Path d="M20 12H4m6-6-6 6 6 6" stroke="#EFF4FA" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" /></Svg>
        </Pressable>

      </View>

      <Text accessibilityRole="header" style={s.title}><Text>Notifications</Text><Text style={s.orange}>.</Text></Text>
      {loading && <Text style={s.body}>Loading updates…</Text>}
      {!!error && <View><Text accessibilityRole="alert" style={s.body}>{error}</Text><Pressable accessibilityRole="button" disabled={loading} accessibilityState={{ disabled: loading }} onPress={onRetry} style={s.markAll}><Text style={s.markText}>{loading ? 'Retrying…' : 'Retry'}</Text></Pressable></View>}
      {!!notificationError && <Text accessibilityRole="alert" style={s.body}>{notificationError}</Text>}
      {markingRead && <Text accessibilityLiveRegion="polite" style={s.body}>Updating notifications…</Text>}
      <Text accessibilityLiveRegion="polite" style={s.subtitle}>{loading && items.length === 0 ? 'Checking your updates...' : error && items.length === 0 ? 'Updates are unavailable. Please retry.' : unread ? t('{count} unread', { count: unread }) : "You're all caught up."}</Text>
      {!!navigationMessage && <Text accessibilityLiveRegion="polite" style={s.body}>{navigationMessage}</Text>}
      {items.length >= 100 && <Text style={s.body}>Showing the latest 100 notifications. The unread count includes older updates.</Text>}
      <View style={s.actions}>
        <View accessibilityRole="tablist" style={s.filters}>{(['All', 'Unread'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: filter === value }} onPress={() => { setFilter(value); setNavigationMessage('') }} style={[s.filter, filter === value && s.selected]}><Text style={[s.filterText, filter === value && s.orange]}>{t(value)}{value === 'Unread' ? ` (${unread})` : ''}</Text></Pressable>)}</View>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: unread === 0 || markingRead, busy: markingRead }} disabled={unread === 0 || markingRead} onPress={onReadAll} style={({ pressed }) => [s.markAll, pressed && { opacity: 0.7 }]}><Text style={[s.markText, (!unread || markingRead) && s.disabled]}>Mark all as read</Text></Pressable>
      </View>
      {groups.map(group => <View key={group.title}>
        <Text accessibilityRole="header" style={s.groupTitle}>{group.title}</Text>
        {group.items.map(item => { const category = notificationCategory(item); const destination = destinationLabel?.(item); return <GlassCard key={item.id} style={[s.card, !item.read && s.unreadCard]}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${item.title}. ${t(item.read ? 'Read' : 'Unread')}. ${t(destination || 'View notification information')}`} onPress={() => { setNavigationMessage(''); setSelectedId(item.id); setConfirmDelete(false); if (!item.read) onRead(item.id) }} style={({ pressed }) => [{ minHeight: 48, opacity: pressed ? 0.7 : 1 }]}>
            <View style={s.cardTop}><View style={s.categoryRow}><Svg width={22} height={22} viewBox="0 0 24 24" fill="none"><Path d={categoryPaths[category]} stroke="#FFB64F" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /></Svg><Text style={s.category}>{category}</Text></View>{!item.read && <View accessibilityLabel="Unread" style={s.dot} />}</View>
            <Text translateCopy={false} style={[s.cardTitle, item.read && { fontWeight: '400', color: '#BCCADE' }]}>{item.title}</Text><Text translateCopy={false} style={s.body}>{item.body}</Text>
            {!!destination && <Text style={s.destination}>{destination} →</Text>}
          </Pressable>
          <View style={s.cardBottom}><Text style={s.time}>{notificationTime(item, new Date(), locale)}</Text>{item.read ? <Text style={s.read}>Read</Text> : <Pressable accessibilityRole="button" accessibilityLabel={t('Mark {title} as read', { title: item.title })} disabled={markingRead} accessibilityState={{ disabled: markingRead, busy: markingRead }} onPress={() => onRead(item.id)} style={({ pressed }) => [s.markAll, pressed && { opacity: 0.7 }]}><Text style={[s.markText, markingRead && s.disabled]}>Mark as read</Text></Pressable>}</View>
        </GlassCard> })}
      </View>)}
      {visibleCount === 0 && !loading && !error && <GlassCard style={s.empty}>
        <Svg width={48} height={48} viewBox="0 0 24 24" fill="none" style={s.emptyIcon}><Path d="M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3Z M10 21h4" stroke="#FFB64F" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></Svg>
        <Text style={[s.cardTitle, { textAlign: 'center' }]}>{filter === 'Unread' ? unread ? 'Older unread updates' : "You're all caught up." : 'No notifications yet'}</Text>
        <Text style={[s.body, s.emptyBody]}>{filter === 'Unread' ? unread ? 'Your unread updates are outside the latest 100. Mark all as read applies to all your notifications.' : 'No unread notifications. Your previous updates are available under All.' : 'Repair updates and available service or warranty reminders will appear here.'}</Text>
      </GlassCard>}
    </ScrollView>
    {selected && <ApplianceModal title={confirmDelete ? 'Delete notification?' : 'Notification details'} onClose={() => { if (!markingRead) { setSelectedId(''); setConfirmDelete(false) } }}>
      <Text style={[ui.body, { color: '#FFBE69' }]}>{t(notificationCategory(selected))} · {notificationTime(selected, new Date(), locale)}</Text>
      <Text translateCopy={false} accessibilityRole="header" style={[ui.title, { fontSize: 24 }]}>{selected.title}</Text>
      <Text translateCopy={false} selectable style={[ui.body, { fontSize: 16 }]}>{selected.body}</Text>
      <Message text={notificationError} error />
      <Message text={navigationMessage} />
      {confirmDelete ? <>
        <Text style={ui.body}>This removes only this notification. Related repair and appliance records are kept.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Confirm delete notification" accessibilityState={{ disabled: markingRead, busy: markingRead }} disabled={markingRead} onPress={async () => { if (await onDelete?.(selected.id)) { setSelectedId(''); setConfirmDelete(false) } }} style={{ minHeight: 49, padding: 14, marginTop: 16, borderRadius: 14, backgroundColor: '#FF968920', borderWidth: 1, borderColor: '#FF968955', alignItems: 'center' }}><Text style={{ color: '#FFB7AC' }}>{markingRead ? 'Deleting…' : 'Delete'}</Text></Pressable>
        <Button title="Cancel" secondary disabled={markingRead} onPress={() => setConfirmDelete(false)} />
      </> : <>
        {!!destinationLabel?.(selected) && <Button title={destinationLabel(selected)!} disabled={markingRead} onPress={() => { if (!onOpen?.(selected)) setNavigationMessage('The related record is unavailable. Refresh and retry.') }} />}
        {!!onDelete && <Button title="Delete notification" secondary disabled={markingRead} onPress={() => setConfirmDelete(true)} />}
        <Button title="Close" secondary disabled={markingRead} onPress={() => setSelectedId('')} />
      </>}
    </ApplianceModal>}
  </Animated.View></GlassBackgroundContext.Provider>
}

const categoryPaths = {
  Repair: 'M14 4a5 5 0 0 0-6 6L3 15a3 3 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-3-3 3-3Z',
  Service: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 15h8',
  Warranty: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Z M8 12l3 3 5-6',
  Activity: 'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',
  Update: 'M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3Z M10 21h4',
}
const s = StyleSheet.create({
  groupTitle: { color: '#BCCADE', fontSize: 14, fontWeight: '600', marginBottom: 12 },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  destination: { color: '#FFBE69', fontSize: 12, marginTop: 14 },
  root: { ...StyleSheet.absoluteFill, backgroundColor: '#060C1D' }, content: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 22 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 }, back: { width: 48, height: 48, borderRadius: 16, backgroundColor: '#D4E5FF12', borderWidth: 1, borderColor: '#D4E5FF38', alignItems: 'center', justifyContent: 'center' }, toolbarTitle: { fontSize: 13, color: '#BDCAE0', fontWeight: '500' },
  eyebrow: { color: '#E7AD61', fontSize: 12, letterSpacing: 1.8, marginBottom: 10 }, title: { color: '#EFF4FA', fontSize: 32, letterSpacing: -1, fontWeight: '600' }, orange: { color: '#FFB64F' }, subtitle: { color: '#ACBCD1', fontSize: 12, marginTop: 10, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginTop: 25, marginBottom: 20 }, filters: { flexDirection: 'row', gap: 5, padding: 4, borderRadius: 30, backgroundColor: '#0A14294D', borderWidth: 1, borderColor: '#D4E5FF25' }, filter: { minHeight: 48, paddingHorizontal: 17, justifyContent: 'center', borderRadius: 24 }, selected: { backgroundColor: '#FFB85020' }, filterText: { color: '#ACBCD1', fontSize: 12, fontWeight: '600' }, markAll: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 }, markText: { color: '#FFBE69', fontSize: 12, fontWeight: '500' }, disabled: { color: '#8D9DB3' },
  card: { borderRadius: 22, padding: 20, marginBottom: 14 }, unreadCard: { borderColor: '#FFCB7C55' }, cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 13 }, category: { color: '#C0D2E6', fontSize: 12, letterSpacing: 1.5, fontWeight: '600' }, dot: { height: 7, width: 7, borderRadius: 4, backgroundColor: '#FFB64F' }, cardTitle: { color: '#EFF4FA', fontSize: 16, fontWeight: '600', lineHeight: 23 }, body: { color: '#BCCADE', fontSize: 12, lineHeight: 21, marginTop: 9 }, cardBottom: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, gap: 8 }, time: { color: '#A8B8CE', fontSize: 12 }, read: { color: '#A8B8CE', fontSize: 12, paddingVertical: 16 },
  empty: { padding: 32, marginTop: 24, minHeight: 220, justifyContent: 'center', borderRadius: 22, alignItems: 'center' }, emptyIcon: { marginBottom: 16, position: 'relative' }, emptyBody: { textAlign: 'center' },
})
