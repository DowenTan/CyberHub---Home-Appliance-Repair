import { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import * as Notifications from 'expo-notifications'
import { useAuth } from '../auth/AuthProvider'
import { readChat, resolveChatThread } from './mobileChat'

function playMobileChimeWeb() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return
  try {
    const AudioCtx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(660, now)
    osc.frequency.setValueAtTime(880, now + 0.1)
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.32)
    setTimeout(() => { void ctx.close?.() }, 600)
  } catch {}
}

export default function MobileChatNotifications({ onOpenChat }: { onOpenChat?: () => void }) {
  const { account, session } = useAuth()
  const [banner, setBanner] = useState<{ id: string; sender: string; text: string } | null>(null)
  const seenRef = useRef<Set<string>>(new Set())
  const seededRef = useRef(false)

  useEffect(() => {
    if (!account?.id || !session?.access_token) {
      seededRef.current = false
      seenRef.current.clear()
      setBanner(null)
      return
    }
    let active = true
    let threadId = ''
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      try {
        threadId ||= await resolveChatThread(account!.id, account!.role === 'technician')
        const rows = await readChat(threadId, session?.access_token)
        if (!active) return
        if (!seededRef.current) {
          for (const r of rows) seenRef.current.add(r.id)
          seededRef.current = true
        } else {
          for (const r of rows) {
            if (!seenRef.current.has(r.id)) {
              seenRef.current.add(r.id)
              if (r.sender_id !== account!.id) {
                const preview = r.text?.trim() || (r.attachment_url ? 'Sent an attachment' : 'New message')
                setBanner({ id: r.id, sender: r.sender_name || 'Support Desk', text: preview })
                playMobileChimeWeb()
                if (Platform.OS !== 'web') {
                  void Notifications.scheduleNotificationAsync({
                    content: { title: `New message from ${r.sender_name || 'CyberHub'}`, body: preview },
                    trigger: null,
                  }).catch(() => {})
                }
              }
            }
          }
        }
      } catch {}
      if (active) timer = setTimeout(poll, 4000)
    }

    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [account?.id, account?.role, session?.access_token])

  useEffect(() => {
    if (!banner) return
    const timer = setTimeout(() => setBanner(null), 6000)
    return () => clearTimeout(timer)
  }, [banner])

  if (!banner) return null

  return (
    <View
      style={{
        position: 'absolute',
        top: Platform.OS === 'web' ? 16 : 48,
        left: 16,
        right: 16,
        zIndex: 9999,
        alignItems: 'center',
      }}
    >
      <Pressable
        onPress={() => {
          setBanner(null)
          onOpenChat?.()
        }}
        style={{
          width: '100%',
          maxWidth: 420,
          backgroundColor: '#0A1D56',
          borderWidth: 1,
          borderColor: '#FF9B1B',
          borderLeftWidth: 4,
          borderRadius: 10,
          paddingHorizontal: 14,
          paddingVertical: 10,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
          <Text style={{ color: '#FF9B1B', fontSize: 12, fontWeight: '700' }}>
            New Message • {banner.sender}
          </Text>
          <Pressable onPress={() => setBanner(null)}>
            <Text style={{ color: '#ACBCD1', fontSize: 16, lineHeight: 16 }}>×</Text>
          </Pressable>
        </View>
        <Text numberOfLines={1} style={{ color: '#EFF4FA', fontSize: 12.5 }}>
          {banner.text}
        </Text>
      </Pressable>
    </View>
  )
}
