import { useEffect, useState } from 'react'
import Avatar from '../profile/Avatar'
import { Pressable, StyleSheet, Text, View } from '../appearance/primitives'
import { LinearGradient } from 'expo-linear-gradient'
import Svg, { Path } from '../appearance/graphics'
import { GlassCard } from '../shared/Glass'
import type { Account } from '../auth/AuthProvider'
import { Button, Message } from '../shared/ui'
import MembershipModal from '../membership/MembershipModal'
import { supabase } from '../../lib/supabase'

const icons = {
  appliance: 'M5 3h14v18H5z M5 9h14 M8 6h1 M8 12v3',
  repair: 'M14 4a5 5 0 0 0-6 6L3 15a3 3 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-3-3 3-3Z',
  records: 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4',
  bell: 'M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3Z M10 21h4',
  privacy: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  exit: 'M10 3H4v18h6 M9 12h12 M17 8l4 4-4 4',
}
function Row({ icon, title, subtitle, onPress, badge, disabled }: { icon: keyof typeof icons; title: string; subtitle: string; onPress: () => void; badge?: string; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: '#C9E1FF0C' }, disabled && { opacity: 0.5 }]}>
    <View style={s.icon}><Svg width={23} height={23} viewBox="0 0 24 24" fill="none"><Path d={icons[icon]} stroke="#FFBE69" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" /></Svg></View>
    <View style={{ flex: 1 }}><Text style={s.rowTitle}>{title}</Text><Text style={s.subtitle}>{subtitle}</Text></View>
    {!!badge && <Text style={s.badge}>{badge}</Text>}<Text style={s.arrow}>›</Text>
  </Pressable>
}
export default function MySpace({ account, email, counts, unread, pushStatus, signingOut, onAuth, onAppliances, onRepairs, onRecords, onNotifications, onPermissions, onPushSetup, onSignOut, onEditProfile, onSettings, onAbout, onMembership }: {
  account: Account | null; email?: string; counts: { appliances: number; repairs: number; records: number }; unread: number; pushStatus: string; signingOut: boolean;
  onAbout: () => void; onMembership?: () => void; onSettings: () => void; onAuth: () => void; onAppliances: () => void; onRepairs: () => void; onRecords: () => void; onNotifications: () => void; onPermissions: () => void; onPushSetup: () => void; onSignOut: () => void; onEditProfile: () => void
}) {
  const name = account?.fullName || (account ? 'CyberHub member' : 'Make yourself at home')
  const initials = account ? name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() : 'CH'
  const [membershipOpen, setMembershipOpen] = useState(false)
  const [currentTier, setCurrentTier] = useState('member')

  useEffect(() => {
    if (!account || account.role === 'technician') return
    const apiBase = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '')
    if (!apiBase) return
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const token = data.session?.access_token
        if (!token) return
        const res = await fetch(`${apiBase}/api/membership/me`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (res.ok) {
          const json = await res.json()
          if (json?.tier?.id) setCurrentTier(json.tier.id)
        }
      } catch {
        // Keep default member tier if offline
      }
    })()
  }, [account?.id, account?.role])
  return <View>
    <Pressable accessibilityRole="button" accessibilityLabel={account ? "View your profile" : "Sign in to manage your profile"} onPress={account ? onEditProfile : onAuth} style={({ pressed }) => [pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}><GlassCard style={s.card}>
      <LinearGradient pointerEvents="none" colors={['#FFB65022', '#467CDF20', '#192D4700']} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={s.cardHeader}><Text style={s.kicker}>CYBERHUB / MY SPACE</Text><Text style={s.editLabel}>{account ? "View profile  ↗" : "Join us  ↗"}</Text></View>
      <View style={s.identity}><Avatar path={account?.avatarPath} name={name} size={66} /><View style={{ flex: 1 }}><Text translateCopy={!account?.fullName} style={s.name}>{name}</Text><Text translateCopy={!account} style={s.email}>{account ? email : 'Your home care, connected.'}</Text><View style={s.role}><Text style={s.roleText}>{account?.role === 'technician' ? 'TECHNICIAN' : (account?.role === 'admin' ? 'ADMINISTRATOR' : account ? 'HOME MEMBER' : 'GUEST PREVIEW')}</Text></View></View></View>
      {account ? <View style={s.stats}>{[{ value: counts.appliances, label: 'Appliances' }, { value: counts.repairs, label: account.role === 'technician' ? 'Jobs' : 'Repairs' }].map(item => <View key={item.label} style={s.stat}><Text style={s.number}>{item.value}</Text><Text style={s.statLabel}>{item.label}</Text></View>)}</View> : <Text style={s.guestAction}>Sign in / Register  →</Text>}
    </GlassCard></Pressable>
    <Text style={s.groupLabel}>YOUR HOME & SERVICE</Text>
    <GlassCard style={s.list}>
      <Row icon="appliance" title="My appliances" subtitle="Your appliances and their details" onPress={onAppliances} />
      <Row icon="repair" title={account?.role === 'technician' ? 'Assigned jobs' : 'My repairs'} subtitle={account?.role === 'technician' ? 'Work assigned by your administrator' : 'Requests, progress and service history'} onPress={onRepairs} />
      {account?.role !== 'technician' && (
        <Row
          icon="records"
          title="Membership & Plans"
          subtitle="View your care plan, benefits, and subscribe"
          badge={currentTier.toUpperCase()}
          onPress={() => {
            if (onMembership) onMembership();
            else setMembershipOpen(true);
          }}
        />
      )}
      <>{account?.role === 'technician' && <Row icon="records" title="Work records" subtitle="Notes and issues, saved to your account" onPress={onRecords} />}</>
    </GlassCard>
    <MembershipModal
      visible={membershipOpen}
      onClose={() => setMembershipOpen(false)}
      currentTierId={currentTier}
      onSubscribed={(tierId) => setCurrentTier(tierId)}
    />
    <Text style={s.groupLabel}>PREFERENCES & ACCOUNT</Text>
    <GlassCard style={s.list}>
      <Row icon="privacy" title="Settings" subtitle="App permissions and preferences" onPress={onSettings} />
      <Row icon="records" title="About CyberHub" subtitle="Version, terms and privacy" onPress={onAbout} />
      {account && <Row icon="exit" title={signingOut ? 'Signing out…' : 'Sign out'} subtitle="Your saved information stays in your account" onPress={onSignOut} disabled={signingOut} />}
    </GlassCard>
  </View>
}
const s = StyleSheet.create({
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 22, flexWrap: 'wrap' }, editLabel: { color: '#FFD399', fontSize: 12, fontWeight: '600' }, guestAction: { color: '#241609', fontSize: 15, fontWeight: '700', backgroundColor: '#FF9B1B', textAlign: 'center', padding: 16, marginTop: 20, borderRadius: 14 },
  card: { padding: 22, borderRadius: 28, overflow: 'hidden', borderWidth: 1, borderColor: '#D3E3FF50', marginTop: 6 },
  kicker: { fontSize: 9, letterSpacing: 2, fontWeight: '700', color: '#EBC48B' },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 16 }, avatar: { width: 66, height: 66, borderRadius: 23, backgroundColor: '#EDBB7024', borderWidth: 1, borderColor: '#F6D19577', alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#FFD697', fontSize: 24, fontWeight: '600' }, name: { color: '#EFF4FA', fontSize: 23, fontWeight: '600' }, email: { color: '#B9C8DD', fontSize: 12, lineHeight: 19, marginTop: 5, flexShrink: 1 },
  role: { alignSelf: 'flex-start', backgroundColor: '#79DCC215', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, marginTop: 9 }, roleText: { fontSize: 8, letterSpacing: 1.2, color: '#9AE7D2', fontWeight: '700' },
  stats: { flexDirection: 'row', borderTopWidth: 1, borderColor: '#CCE1FF20', paddingTop: 18, marginTop: 22 }, stat: { flex: 1 }, number: { fontSize: 23, fontWeight: '600', color: '#EFF4FA' }, statLabel: { color: '#AEBFD5', fontSize: 10, marginTop: 4 },
  groupLabel: { fontSize: 9, fontWeight: '700', color: '#96ABC7', letterSpacing: 1.7, marginTop: 29, marginBottom: 12, marginLeft: 5 },
  list: { borderRadius: 24, overflow: 'hidden' }, row: { minHeight: 82, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, paddingVertical: 15, gap: 13, borderBottomWidth: 1, borderColor: '#CCE1FF12' },
  icon: { width: 39, height: 42, borderRadius: 13, backgroundColor: '#FFB64F0C', alignItems: 'center', justifyContent: 'center' }, rowTitle: { color: '#EAF1FB', fontSize: 15, fontWeight: '500' }, subtitle: { color: '#A1B4CE', fontSize: 11, lineHeight: 18, marginTop: 4 }, arrow: { color: '#91A8C3', fontSize: 24 }, badge: { backgroundColor: '#FFA52A24', color: '#FFC875', fontSize: 12, padding: 6, borderRadius: 9 },
  push: { paddingHorizontal: 8 }, retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }, retryText: { color: '#FFBE69', fontSize: 12 },
})

