import { useAppearance } from '../appearance/AppearanceProvider'
import { ChatEmptyState, AIChatPage } from '../chat/ChatPage'
import ApplianceList from '../appliances/ApplianceList'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { AccessibilityInfo, Animated, AppState, Image, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from '../appearance/primitives'
import { BlurTargetView } from 'expo-blur'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from '../appearance/graphics'
import { GlassBackground, GlassBackgroundContext, GlassCard, GlassLayer, GlassAccessibility } from '../shared/Glass'
import { homeStats, careTip, emptyRepairAction } from './homePresentation'
import NotificationsPage from '../notifications/NotificationsPage'
import NotificationPopover from '../notifications/NotificationPopover'
import { notificationDestination } from '../notifications/presentation'
import { useDashboardData } from './data'
import { useAuth } from '../auth/AuthProvider'
import { Button, Message, ui } from '../shared/ui'
import { Transition } from '../shared/Transition'
import { ConfirmDialog } from '../shared/ConfirmDialog'
import MySpace from './MySpace'
import { repairLabel } from '../service/repairPresentation'
import { registerPush } from '../notifications/push'

const C = { bg: '#060C1D', card: '#0D1D32', line: '#20344A', text: '#EFF4FA', muted: '#ACBCD1', orange: '#FF9B1B', mint: '#65DDC0' }
const paths = {
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  appliance: 'M5 3h14v18H5z M5 9h14 M8 6h1 M8 12v3',
  repair: 'M14 4a5 5 0 0 0-6 6L3 15a3 3 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-3-3 3-3Z',
  spark: 'm12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z',
  user: 'M8 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0 M4 21v-2a8 8 0 0 1 16 0v2',
  bell: 'M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3Z M10 21h4',
  arrow: 'M4 12h16 M15 7l5 5-5 5',
  close: 'm6 6 12 12 M6 18 18 6',
  check: 'm5 12 4 4L19 6',
  calendar: 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2',
} as const
type IconName = keyof typeof paths
function Icon({ name, color = C.muted, size = 21 }: { name: IconName; color?: string; size?: number }) {
  return <View pointerEvents="none" style={{ width: size, height: size, zIndex: 1 }}><Svg width={size} height={size} viewBox="0 0 24 24" fill="none"><Path d={paths[name]} stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /></Svg></View>
}
const tabs: { label: string; icon: IconName }[] = [
  { label: 'Home', icon: 'home' }, { label: 'Appliances', icon: 'appliance' },
  { label: 'Repairs', icon: 'repair' }, { label: 'Chat', icon: 'spark' }, { label: 'My space', icon: 'user' },
]
function FloatingDock({ tab, navigate, target, bottom }: { tab: string; navigate: (tab: string) => void; target: RefObject<View | null>; bottom: number }) {
  const { tokens, preferences } = useAppearance()
  const insets = useSafeAreaInsets()
  const { width: viewportWidth, fontScale: deviceScale } = useWindowDimensions()
  const compactLabels = viewportWidth < 480 && deviceScale * preferences.textSize > 1.25
  const [width, setWidth] = useState(0)
  const [reduceMotion, setReduceMotion] = useState(true)
  const position = useRef(new Animated.Value(0)).current
  const icons = useRef(tabs.map(() => new Animated.Value(0))).current
  const activeIndex = tabs.findIndex(item => item.label === tab)
  const tabWidth = Math.max(0, (width - 14 - 12) / tabs.length)

  useEffect(() => {
    let mounted = true
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReduceMotion(value) }, () => {})
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
    return () => { mounted = false; listener.remove() }
  }, [])

  useEffect(() => {
    const destination = activeIndex * (tabWidth + 3)
    position.stopAnimation()
    icons.forEach(icon => icon.stopAnimation())
    if (reduceMotion || !width) {
      position.setValue(destination)
      icons.forEach((icon, i) => icon.setValue(i === activeIndex ? 1 : 0))
      return
    }
    const animation = Animated.parallel([
      Animated.spring(position, { toValue: destination, stiffness: 240, damping: 24, mass: 0.85, useNativeDriver: Platform.OS !== 'web' }),
      ...icons.map((icon, i) => Animated.spring(icon, { toValue: i === activeIndex ? 1 : 0, stiffness: 310, damping: 18, mass: 0.7, useNativeDriver: Platform.OS !== 'web' })),
    ])
    animation.start()
    return () => animation.stop()
  }, [activeIndex, width, tabWidth, reduceMotion, position, icons])

  return <View style={[s.dockPosition, { bottom, left: insets.left + 16, right: insets.right + 16 }]}>
    <View style={s.dockShadow}><View style={s.dockClip}>
      <GlassLayer blurTarget={target} intensity={70} />
      <LinearGradient pointerEvents="none" colors={tokens.mode === 'light' ? ['#FFFFFF88', '#ECF3FA55', '#D9E5F044'] : ['rgba(220,235,255,0.24)', 'rgba(81,107,143,0.12)', 'rgba(16,29,49,0.42)']} style={StyleSheet.absoluteFill} />
      <View style={s.dock} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 && <Animated.View pointerEvents="none" style={[s.dockIndicator, { width: tabWidth, transform: [{ translateX: position }] }]}>
          <LinearGradient colors={[tokens.accent + '4D', tokens.accent + '1A']} style={StyleSheet.absoluteFill} />
          <View style={s.indicatorShine} /><View style={s.activeDot} />
        </Animated.View>}
        {tabs.map((item, i) => { const active = tab === item.label; return <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={item.label} key={item.label} onPress={() => navigate(item.label)} style={({ pressed }) => [s.dockTab, pressed && s.pressed]}>
          <Animated.View style={{ transform: [{ translateY: icons[i].interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }, { scale: icons[i].interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }}><Icon name={item.icon} color={active ? '#FFBD62' : '#B5C6DD'} size={21} /></Animated.View>
          {!compactLabels && <Text style={[s.dockLabel, active && { color: '#FFD08A' }]}>{item.label}</Text>}
        </Pressable> })}
      </View>
    </View></View>
  </View>
}

export default function Dashboard({ onRepairDetails, onAbout, onMembership, onSettings, onApplianceDetails, onAuth, onRecords, onPermissions, openNotifications = false, onNotificationsClose, onAddAppliance, onAddRepair, initialTab = 'Home', onTabChange, onEditProfile }: { onRepairDetails?: (id: string) => void; onAbout: () => void; onMembership?: () => void; onSettings: () => void; onApplianceDetails: (id: string) => void; onAuth: () => void; onRecords: () => void; onPermissions: () => void; openNotifications?: boolean; onNotificationsClose: () => void; onAddAppliance: () => void; onAddRepair: () => void; initialTab?: string; onTabChange: (tab: string) => void; onEditProfile: () => void }) {
  const { t, locale } = useAppearance()
  const { account, session, signOut } = useAuth()
  const dashboardData = useDashboardData(account)
  const { notifications } = dashboardData
  const technician = account?.role === 'technician'
  const [pushStatus, setPushStatus] = useState('')
  const [accountError, setAccountError] = useState('')
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const signOutLock = useRef(false)
  const [aiOpen, setAiOpen] = useState(false)
  const insets = useSafeAreaInsets()
  const { width, fontScale } = useWindowDimensions()
  const wide = width >= 760 && fontScale < 1.4
  const sidebar = width > 1024 && fontScale < 1.4
  const target = useRef<View | null>(null)
  const glassBackground = useRef<View | null>(null)
  const scroll = useRef<ScrollView | null>(null)
  const [tab, setTab] = useState(initialTab)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notificationPreview, setNotificationPreview] = useState(false)
  const [notificationFocus, setNotificationFocus] = useState('')
  const closeNotifications = useCallback(() => { setNotificationsOpen(false); setNotificationFocus(''); onNotificationsClose() }, [onNotificationsClose])
  useEffect(() => { if (openNotifications && account) setNotificationsOpen(true) }, [openNotifications, account?.id])
  useEffect(() => {
    if (!account) return
    let active = true
    const register = () => { void registerPush(account.id).then(value => { if (active) setPushStatus(value) }).catch(() => { if (active) setPushStatus('Push setup is unavailable. Your in-app inbox still works; retry from My space.') }) }
    register()
    const listener = AppState.addEventListener('change', state => { if (state === 'active') register() })
    return () => { active = false; listener.remove() }
  }, [account?.id, dashboardData.reload])
  const unreadCount = dashboardData.unreadCount
  const tip = careTip(dashboardData.appliances)
  const emptyAction = emptyRepairAction(!!account, dashboardData.appliances.length)
  const navigate = (next: string) => { setTab(next); onTabChange(next); scroll.current?.scrollTo({ y: 0, animated: false }) }
  const section = (title: string, action: string, onPress: () => void) => <View style={s.section}>
    <Text style={s.sectionTitle}>{title}</Text>
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.linkHit, pressed && s.pressed]}><Text style={s.link}>{action}</Text></Pressable>
  </View>
  const centeredEmpty = tab === 'Chat' || (!dashboardData.loading && !dashboardData.error && ((tab === 'Appliances' && !dashboardData.appliances.length) || (tab === 'Repairs' && !dashboardData.repairs.length)))
  const EmptyContainer = tab === 'Home' ? GlassCard : View
  const emptyCard = (icon: IconName, title: string, description: string, action?: { title: string; run: () => void }) => <EmptyContainer style={tab === 'Home' ? s.emptyCard : s.emptyPage}>
    <View style={s.emptyIcon}><Icon name={icon} color={C.orange} size={28} /></View>
    <Text style={s.emptyTitle}>{title}</Text><Text style={s.emptyCopy}>{description}</Text>{action && <Button title={action.title} onPress={action.run} />}
  </EmptyContainer>

  if (aiOpen) return <AIChatPage onBack={() => setAiOpen(false)} />
  return <GlassAccessibility><GlassBackgroundContext.Provider value={glassBackground}><View style={s.root}>
    <View style={s.root} pointerEvents={notificationsOpen ? 'none' : 'auto'}
      accessibilityElementsHidden={notificationsOpen} importantForAccessibility={notificationsOpen ? 'no-hide-descendants' : 'auto'} aria-hidden={notificationsOpen}>
      <BlurTargetView ref={target} style={s.root}>
        <BlurTargetView ref={glassBackground} style={StyleSheet.absoluteFill}><GlassBackground /></BlurTargetView>
        <View style={[s.root, { backgroundColor: 'transparent' }, sidebar && { marginLeft: 180 + insets.left }]}>
        <ScrollView ref={scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          refreshControl={account ? <RefreshControl refreshing={dashboardData.loading && dashboardData.hasLoaded} onRefresh={() => void dashboardData.reload()} tintColor={C.orange} colors={[C.orange]} /> : undefined}
          contentContainerStyle={[s.content, centeredEmpty && { flexGrow: 1 }, wide && { maxWidth: 1100 }, { paddingLeft: 22 + (sidebar ? 0 : insets.left), paddingRight: 22 + insets.right, paddingTop: insets.top + 18, paddingBottom: insets.bottom + (sidebar ? 32 : Math.max(150, 150 * fontScale)) }]}>
          <View style={s.header}>
            {tab === 'Home' ? <View style={s.brand}><Image source={require('../../assets/cyberhubapp_icon.png')} resizeMode="contain" style={s.logo} /><View>
              <Text style={s.brandName}><Text>CyberHub</Text><Text style={{ color: C.orange }}>.</Text></Text><Text style={s.brandTag}>APPLIANCE CARE, CONNECTED.</Text>
            </View></View> : <View style={s.pageHeading}>
              <Text accessibilityRole="header" style={s.title}>{tab}</Text>
              <Text style={s.subtitle}>{tab === 'Appliances' ? 'A home for everything that keeps yours running.' : tab === 'Repairs' ? 'Every little fix, all in one place.' : tab === 'Chat' ? 'Your service conversations, all in one place.' : 'Your profile, preferences and home care.'}</Text>
            </View>}
            {account ? <Pressable accessibilityRole="button" accessibilityLabel={t('Notifications, {count} unread', { count: unreadCount })} onPress={() => setNotificationPreview(true)} style={({ pressed }) => [s.notification, pressed && s.pressed]}>
              <Icon name="bell" color={C.text} />{unreadCount > 0 && <View style={s.notificationDot}><Text style={s.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text></View>}
            </Pressable> : <Pressable accessibilityRole="button" onPress={onAuth} style={({ pressed }) => [s.authButton, pressed && s.pressed]}><Text style={s.authButtonText}>Sign in / Register</Text></Pressable>}
          </View>
          <Message text={accountError || dashboardData.error} error />
          {!!dashboardData.error && <Button title="Retry loading data" secondary busy={dashboardData.loading} onPress={() => void dashboardData.reload()} />}
          {dashboardData.loading && !dashboardData.hasLoaded && <Text accessibilityLiveRegion="polite" style={s.subtitle}>Loading your account data…</Text>}
          {dashboardData.hasLoaded && !!dashboardData.error && <Text style={s.subtitle}>Showing your last loaded data.</Text>}
          <Transition identity={tab} grow={centeredEmpty}>
          {tab === 'Home' ? <>
            <View style={s.greeting}><Text style={s.eyebrow}>{technician ? 'YOUR TECHNICIAN WORKSPACE' : 'YOUR HOME, IN GOOD HANDS'}</Text><Text style={s.title}>{account?.fullName ? t('Hello, {name}', { name: account.fullName.split(' ')[0] }) : t('Welcome home')}<Text style={{ color: C.orange }}>.</Text></Text><Text style={s.subtitle}>{technician ? 'Your jobs, service notes and updates.' : account ? 'Less worrying. More living.' : 'Explore CyberHub. Sign in when you’re ready to save.'}</Text></View>
            <View style={[s.homeLayout, wide && s.homeColumns]}><View style={s.homeColumn}>
            <GlassCard style={s.hero}>
              <View pointerEvents="none" style={s.heroRing} /><View pointerEvents="none" style={s.heroRingInner} />
              <View style={s.heroTag}><Text style={s.heroTagText}>REPAIR, NOT REPLACE</Text></View>
              <Text style={s.heroTitle}>{technician ? 'Good work.\nWell documented.' : 'A little fix.\nA longer life.'}</Text><Text style={s.heroCopy}>{technician ? 'Keep your service notes together, wherever the job takes you.' : 'Keep appliance notes and issue details safely in your account.'}</Text>
              <Pressable accessibilityRole="button" onPress={!account ? onAuth : technician ? onRecords : onAddRepair} style={({ pressed }) => [s.primary, pressed && s.pressed]}><Text style={s.primaryText}>{account ? technician ? 'Create a record' : 'Request a repair' : 'Sign in to get started'}</Text><Icon name="arrow" color="#241609" size={19} /></Pressable>
            </GlassCard>
            <View style={[s.stats, (width < 360 || fontScale >= 1.4) && { flexDirection: 'column' }]}>{homeStats(dashboardData.repairs, !!account && dashboardData.hasLoaded, technician, Date.now(), locale).map((item, i) => <Pressable accessibilityRole="button" accessibilityLabel={`${t(item.label)}, ${t(item.value)}. ${t(item.hint)}`} key={item.label} onPress={() => !account ? onAuth() : navigate('Repairs')} style={({ pressed }) => [s.stat, pressed && s.pressed]}>
              <GlassLayer /><Icon name={item.icon} color={C.orange} size={20} /><Text style={[s.statNumber, i === 1 && { color: C.orange }]}>{item.value}</Text><Text style={s.statLabel}>{item.label}</Text><Text style={s.statHint}>{item.hint}</Text>
            </Pressable>)}</View>
            </View><View style={s.homeColumn}>
            {section(technician ? 'Your assigned work' : 'Your repairs in motion', technician ? 'View jobs ↗' : 'All repairs ↗', () => navigate('Repairs'))}
            {dashboardData.repairs.length ? dashboardData.repairs.slice(0, 3).map(repair => <GlassCard key={repair.id} style={ui.card}><Pressable accessibilityRole="button" accessibilityLabel={t('View repairs: {title}', { title: repair.issue_title })} onPress={() => !technician && onRepairDetails ? onRepairDetails(repair.id) : navigate('Repairs')} style={({ pressed }) => ({ minHeight: 48, opacity: pressed ? 0.65 : 1 })}><Text style={s.statusBadge}>{t(repairLabel(repair.status))}</Text><Text translateCopy={false} style={s.bodyTitle}>{repair.issue_title}</Text><Text style={s.link}>View repairs →</Text></Pressable></GlassCard>) : (!account || (dashboardData.hasLoaded && !dashboardData.error)) && emptyCard('repair', account ? technician ? 'No assigned jobs' : 'No repairs yet' : 'Your repairs, in one place', account ? 'Your repair updates will appear here when available.' : 'Sign in to follow repair progress and receive notifications.', technician ? undefined : { title: emptyAction === 'auth' ? 'Sign in to see repairs' : emptyAction === 'add-appliance' ? 'Add an appliance' : 'View my appliances', run: emptyAction === 'auth' ? onAuth : emptyAction === 'add-appliance' ? onAddAppliance : () => navigate('Appliances') })}
            {section('Care for your appliances', 'My appliances ↗', () => navigate('Appliances'))}
            <GlassCard style={s.tip}><View style={s.tileIcon}><Icon name="spark" color={C.orange} /></View><View style={s.grow}><Text style={s.bodyTitle}>{tip.title}</Text><Text style={s.tipCopy}>{tip.body}</Text>{tip.applianceId && <Pressable accessibilityRole="button" onPress={() => onApplianceDetails(tip.applianceId!)} style={({ pressed }) => [s.linkHit, { alignItems: 'flex-start' }, pressed && s.pressed]}><Text style={s.link}>View appliance details →</Text></Pressable>}</View></GlassCard>
            {!technician && onMembership && (
              <GlassCard style={[ui.card, { marginTop: 12 }]}>
                <Pressable accessibilityRole="button" onPress={onMembership} style={({ pressed }) => [{ minHeight: 48 }, pressed && s.pressed]}>
                  <Text style={s.statusBadge}>CARE PACKAGES</Text>
                  <Text style={s.bodyTitle}>Membership & Protection Plans</Text>
                  <Text style={s.tipCopy}>Compare Member, Essential, Plus, and Premier tiers and subscribe.</Text>
                  <Text style={s.link}>Check & Subscribe Packages →</Text>
                </Pressable>
              </GlassCard>
            )}
            </View></View>
          </> : <>
            {tab === 'Appliances' && <>
              {dashboardData.appliances.length > 0 ? <ApplianceList items={dashboardData.appliances} repairs={dashboardData.repairs} onOpen={onApplianceDetails} onAdd={account ? onAddAppliance : onAuth} /> : !dashboardData.loading && !dashboardData.error && emptyCard('appliance', 'A home for your appliances', 'Add your first appliance to keep its details handy and request repairs when needed.', { title: '+ Add appliance', run: account ? onAddAppliance : onAuth })}
            </>}
            {tab === 'Repairs' && <>
              {!technician && dashboardData.repairs.length > 0 && <Button title="+ Request a repair" onPress={account ? onAddRepair : onAuth} />}
              {dashboardData.repairs.length ? dashboardData.repairs.map(item => <GlassCard key={item.id} style={ui.card}><Pressable accessibilityRole="button" accessibilityLabel={t('View repair: {title}', { title: item.issue_title })} disabled={!onRepairDetails} onPress={() => onRepairDetails?.(item.id)} style={({ pressed }) => ({ minHeight: 48, opacity: pressed ? 0.65 : 1 })}><Text style={s.statusBadge}>{t(repairLabel(item.status))}</Text><Text translateCopy={false} style={s.bodyTitle}>{item.issue_title}</Text>{<Text style={s.link}>View details →</Text>}</Pressable></GlassCard>) : !dashboardData.loading && !dashboardData.error && emptyCard('repair', technician ? 'No assigned jobs yet' : 'Let’s keep things running', technician ? 'Jobs will appear here when your administrator assigns them.' : 'Something not working? Tell us what happened and send a repair request.', technician ? undefined : { title: '+ Request a repair', run: account ? onAddRepair : onAuth })}
            </>}
            {tab === 'Chat' && <ChatEmptyState signedIn={!!account} />}
            {tab === 'My space' && <MySpace onAbout={onAbout} onMembership={onMembership} onSettings={onSettings} onEditProfile={onEditProfile} account={account} email={session?.user.email} counts={{ appliances: dashboardData.appliances.length, repairs: dashboardData.repairs.length, records: dashboardData.recordCount }} unread={unreadCount} pushStatus={pushStatus} signingOut={signingOut} onAuth={onAuth} onAppliances={() => navigate('Appliances')} onRepairs={() => navigate('Repairs')} onRecords={onRecords} onNotifications={() => setNotificationsOpen(true)} onPermissions={onPermissions} onPushSetup={() => { if (account) void registerPush(account.id).then(setPushStatus).catch(() => setPushStatus('Could not connect. Check your permissions and retry.')) }} onSignOut={() => setConfirmSignOut(true)} />}
          </>}
          </Transition>
          {tab === 'Home' && <Text style={s.footer}>YOUR HOME, CONNECTED.</Text>}
        </ScrollView>
        </View>
      </BlurTargetView>
      {tab === 'Chat' && <View style={{ position: 'absolute', right: insets.right + 24, bottom: insets.bottom + (sidebar ? 24 : Math.max(110, 110 * fontScale)), maxWidth: width - insets.left - insets.right - 48 }}><Button title="Ask CyberHub AI" onPress={() => setAiOpen(true)} /></View>}
      {sidebar ? <View style={[s.sidebar, { top: insets.top + 100, left: insets.left + 16 }]}><GlassCard style={s.sidebarCard}>{tabs.map(item => <Pressable key={item.label} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: tab === item.label }} onPress={() => navigate(item.label)} style={({ pressed }) => [s.sidebarTab, tab === item.label && { backgroundColor: '#FFB85025' }, pressed && s.pressed]}><Icon name={item.icon} color={tab === item.label ? C.orange : C.muted} /><Text style={s.statLabel}>{item.label}</Text></Pressable>)}</GlassCard></View> : <FloatingDock tab={tab} navigate={navigate} target={target} bottom={Math.max(insets.bottom, 12) + 8} />}
    </View>
    <ConfirmDialog visible={confirmSignOut} title="Sign out of CyberHub?" message="Your saved records will stay in your account. Sign in again to access your records and notifications." confirmLabel="Sign Out" destructive confirmFirst busy={signingOut} onCancel={() => setConfirmSignOut(false)} onConfirm={() => { if (signOutLock.current) return; signOutLock.current = true; setSigningOut(true); setAccountError(''); void signOut().then(() => { setConfirmSignOut(false); navigate('Home') }).catch(() => { setConfirmSignOut(false); setAccountError('Could not sign out. Check your connection and try again.') }).finally(() => { signOutLock.current = false; setSigningOut(false) }) }} />
    {notificationPreview && account && <NotificationPopover items={notifications} loading={dashboardData.loading} error={dashboardData.error} onClose={() => setNotificationPreview(false)} onRetry={() => void dashboardData.reload()} onManage={() => { setNotificationPreview(false); setNotificationFocus(''); setNotificationsOpen(true) }} onOpen={id => { setNotificationPreview(false); setNotificationFocus(id); setNotificationsOpen(true); void dashboardData.markRead(id) }} />}
    {notificationsOpen && account && <NotificationsPage initialNotificationId={notificationFocus} onDelete={dashboardData.deleteNotification} items={notifications} unreadTotal={unreadCount} onBack={closeNotifications}
      destinationLabel={item => { const target = notificationDestination(item, dashboardData.appliances, dashboardData.repairs); return target?.kind === 'appliance' ? 'View appliance' : target ? technician ? 'View assigned jobs' : 'View repair details' : null }}
      onOpen={item => { const target = notificationDestination(item, dashboardData.appliances, dashboardData.repairs); if (!target) return false; if (!item.read) void dashboardData.markRead(item.id); closeNotifications(); if (target.kind === 'appliance') onApplianceDetails(target.id); else if (!technician && item.repairRequestId && onRepairDetails) onRepairDetails(item.repairRequestId); else navigate('Repairs'); return true }}
      error={dashboardData.error} loading={dashboardData.loading} onRetry={() => void dashboardData.reload()}
      markingRead={dashboardData.markingRead} notificationError={dashboardData.notificationError}
      onRead={id => void dashboardData.markRead(id)} onReadAll={() => void dashboardData.markRead()} />}

  </View></GlassBackgroundContext.Provider></GlassAccessibility>
}

const s = StyleSheet.create({
    homeLayout: { gap: 8 }, homeColumns: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 }, homeColumn: { flex: 1, minWidth: 0 },
    statHint: { color: C.muted, fontSize: 12, lineHeight: 18, marginTop: 6 },
    sidebar: { position: 'absolute', width: 160 }, sidebarCard: { borderRadius: 24, padding: 10 }, sidebarTab: { minHeight: 56, borderRadius: 16, padding: 10, gap: 8, flexDirection: 'row', alignItems: 'center' },
    applianceCard: { padding: 20, borderRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 14 }, statusBadge: { color: '#8FE4CB', fontSize: 12, letterSpacing: 1, marginBottom: 12, fontWeight: '700' },
    pageHeading: { flex: 1, minWidth: 200 }, emptyPage: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 25 },
    emptyCard: { padding: 25, borderRadius: 22, alignItems: 'center' }, emptyIcon: { padding: 14, borderRadius: 20, backgroundColor: '#FFB85012', marginBottom: 14 }, emptyTitle: { color: C.text, fontSize: 16, fontWeight: '600' }, emptyCopy: { color: C.muted, fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 9, maxWidth: 280 },
    root: { flex: 1, backgroundColor: C.bg }, content: { paddingHorizontal: 22, width: '100%', maxWidth: 560, alignSelf: 'center' },
    header: { gap: 10, flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }, brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, logo: { width: 42, height: 46 }, brandName: { color: C.text, fontSize: 20, fontWeight: '700', letterSpacing: -0.6 }, brandTag: { color: C.muted, fontSize: 12, letterSpacing: 0.5, marginTop: 4 },
    authButton: { minHeight: 46, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: '#FFB85025', borderWidth: 1, borderColor: '#FFD39A80', justifyContent: 'center', alignItems: 'center' }, authButtonText: { color: '#FFD39A', fontSize: 14, fontWeight: '700' },
    notification: { width: 48, height: 48, borderRadius: 16, borderColor: '#D4E5FF38', borderWidth: 1, backgroundColor: '#D4E5FF12', alignItems: 'center', justifyContent: 'center' }, notificationDot: { position: 'absolute', top: -6, right: -6, minHeight: 20, minWidth: 20, paddingHorizontal: 4, borderRadius: 12, backgroundColor: C.orange, alignItems: 'center', justifyContent: 'center' }, badgeText: { fontSize: 12, fontWeight: '700', color: '#25190B' },
    greeting: { paddingTop: 10, paddingBottom: 23 }, eyebrow: { color: '#E7AD61', fontSize: 12, letterSpacing: 1, fontWeight: '600', marginBottom: 9 }, title: { color: C.text, fontSize: 34, fontWeight: '600', letterSpacing: -1.3 }, subtitle: { color: C.muted, fontSize: 14, lineHeight: 22, marginTop: 6 },
    hero: { borderRadius: 24, borderWidth: 1, borderColor: '#E6EDFF50', padding: 21, overflow: 'hidden', backgroundColor: '#D6E7FF08' }, heroRing: { position: 'absolute', width: 205, height: 205, borderWidth: 27, borderRadius: 110, borderColor: '#E7C39612', right: -67, top: -62 }, heroRingInner: { position: 'absolute', width: 260, height: 260, borderWidth: 1, borderRadius: 140, borderColor: '#FFFFFF12', right: -95, top: -90 }, heroTag: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderWidth: 1, borderColor: '#FFAE3433', borderRadius: 7, backgroundColor: '#FF9B1B0D' }, heroTagText: { fontSize: 12, color: '#FFB34F', fontWeight: '700', letterSpacing: 0.7 }, heroTitle: { fontSize: 27, color: C.text, lineHeight: 33, fontWeight: '600', letterSpacing: -0.7, marginTop: 14 }, heroCopy: { color: '#BCCADE', fontSize: 14, lineHeight: 22, marginTop: 12, marginBottom: 19 },
    primary: { backgroundColor: C.orange, borderRadius: 13, minHeight: 49, paddingHorizontal: 20, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 5 }, primaryText: { color: '#25190B', fontSize: 14, fontWeight: '700' }, pressed: { opacity: 0.75 },
    stats: { flexDirection: 'row', gap: 10, marginTop: 14 }, stat: { flex: 1, padding: 13, borderRadius: 16, overflow: 'hidden', backgroundColor: '#D6E7FF08', borderWidth: 1, borderColor: '#D4E5FF36' }, statNumber: { color: C.text, fontSize: 25, fontWeight: '500' }, statLabel: { fontSize: 12, lineHeight: 18, color: C.muted, marginTop: 5 },
    section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 19, marginBottom: 7 }, sectionTitle: { color: C.text, fontSize: 18, fontWeight: '600', flexShrink: 1 }, link: { color: '#FFB34F', fontSize: 14, fontWeight: '500' }, linkHit: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    grow: { flex: 1 }, bodyTitle: { color: C.text, fontSize: 16, fontWeight: '500', lineHeight: 21 }, tip: { padding: 16, borderWidth: 1, borderColor: C.line, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#D6E7FF08', marginVertical: 10 }, tileIcon: { width: 39, height: 42, borderRadius: 12, backgroundColor: '#FF9B1B0D', alignItems: 'center', justifyContent: 'center' }, tipCopy: { color: C.muted, fontSize: 14, lineHeight: 22, marginVertical: 6 }, footer: { color: C.muted, textAlign: 'center', letterSpacing: 1, fontSize: 12, marginTop: 28 },
    dockPosition: { position: 'absolute', left: 16, right: 16, alignItems: 'center' }, dockShadow: { width: '100%', maxWidth: 480, borderRadius: 40, boxShadow: '0 10px 34px rgba(0,0,0,0.5)' }, dockClip: { borderRadius: 40, overflow: 'hidden', borderWidth: 1, borderColor: '#AFCBE442', backgroundColor: '#14243A66' }, dock: { flexDirection: 'row', padding: 7, gap: 3 }, dockTab: { flex: 1, minWidth: 0, borderRadius: 30, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 7 }, dockIndicator: { position: 'absolute', left: 7, top: 7, bottom: 7, borderRadius: 30, overflow: 'hidden', borderWidth: 1, borderColor: '#FFE0AD66', backgroundColor: '#FFB85016' }, indicatorShine: { position: 'absolute', top: 0, left: '20%', right: '20%', height: 1, backgroundColor: '#FFF0D4A0' }, dockLabel: { width: '100%', flexShrink: 1, color: '#B1BED0', fontSize: 12, fontWeight: '500', textAlign: 'center' }, activeDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: C.orange, position: 'absolute', bottom: 3, alignSelf: 'center' },
    modalRoot: { flex: 1, backgroundColor: '#010611B8', justifyContent: 'flex-end' }, sheet: { width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: '#101F34', borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 24, borderWidth: 1, borderColor: '#31435A' }, handle: { height: 4, width: 35, backgroundColor: '#56647A', borderRadius: 3, alignSelf: 'center', marginBottom: 14 }
})
