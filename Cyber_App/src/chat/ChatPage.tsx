import { useEffect, useState, useRef } from 'react'
import { Image, Linking, Modal, Platform } from 'react-native'
import { WebView } from 'react-native-webview'
import * as ImagePicker from 'expo-image-picker'
import { BackHandler, Text, View, TextInput, ScrollView, Pressable } from '../appearance/primitives'
import { GlassCard } from '../shared/Glass'
import { Button, Message, Page, ui } from '../shared/ui'
import { useAuth } from '../auth/AuthProvider'
import FurnitureRepairPage from './FurnitureRepairPage'

import { deleteChatMessage, editChatMessage, markThreadRead, readChat, resolveChatThread, uploadMobileChatFile, writeChat, type ChatMessage } from './mobileChat'

function formatMobileReadAt(value: string): string {
  if (!value) return ''
  const date = new Date(value)
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  const overADay = now.getTime() - date.getTime() > 24 * 60 * 60 * 1000
  const timePart = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (!sameDay || overADay) {
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timePart}`
  }
  return timePart
}

const MOBILE_EMOJIS = ['😀', '😂', '😊', '👍', '🙏', '🔥', '✅', '⚠️', '🔧', '🛠️', '📦', '📍', '🕒', '📄', '🎉', '❤️']
const MOBILE_GIF_CATEGORIES = ['All', 'Greetings', 'Status & ETA', 'Work & Repair', 'Reactions']
const MOBILE_GIFS = [
  { id: 'hello', title: 'Hello', category: 'Greetings', url: 'https://media.giphy.com/media/3o7abB06u9bNzA8lu8/giphy.gif' },
  { id: 'thank-you', title: 'Thank You', category: 'Greetings', url: 'https://media.giphy.com/media/3oz8xIsloV7zOmt81G/giphy.gif' },
  { id: 'on-my-way', title: 'On My Way', category: 'Status & ETA', url: 'https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif' },
  { id: 'thinking', title: 'Checking', category: 'Status & ETA', url: 'https://media.giphy.com/media/a5viI92PAF89q/giphy.gif' },
  { id: 'fixing', title: 'Fixing It', category: 'Work & Repair', url: 'https://media.giphy.com/media/3oKIPnAiaMCws8nOsE/giphy.gif' },
  { id: 'celebrate', title: 'Job Done', category: 'Work & Repair', url: 'https://media.giphy.com/media/26u4cqiYI30juCOGY/giphy.gif' },
  { id: 'thumbs-up', title: 'Thumbs Up', category: 'Reactions', url: 'https://media.giphy.com/media/111ebonMs90YLu/giphy.gif' },
  { id: 'perfect', title: 'Perfect', category: 'Reactions', url: 'https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif' },
]

export function ChatEmptyState({ signedIn }: { signedIn: boolean }) {
  const { account, session } = useAuth()
  if (!signedIn || !session?.access_token || !account || session.user.id !== account.id) {
    return (
      <View style={{ flex: 1, minHeight: 260, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
        <Text accessibilityRole="header" style={[ui.title, { fontSize: 23, textAlign: 'center' }]}>Sign in to start messaging</Text>
        <Text style={[ui.body, { textAlign: 'center', marginTop: 8 }]}>
          Connect with the CyberHub support team.
        </Text>
      </View>
    )
  }

  const isTech = account.role === 'technician'
  return <SupportConversation key={`${account.id}:${isTech}`} userId={account.id} isTech={isTech} name={account.fullName} />
}

function SupportConversation({ userId, isTech, name }: { userId: string; isTech: boolean; name: string }) {
  const { session } = useAuth()
  const [threadId, setThreadId] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputText, setInputText] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [readError, setReadError] = useState('')
  const [sendError, setSendError] = useState('')
  const [picker, setPicker] = useState<'emoji' | 'gif' | null>(null)
  const [gifQuery, setGifQuery] = useState('')
  const [gifCategory, setGifCategory] = useState('All')
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null)
  const [editingMsgText, setEditingMsgText] = useState('')
  const [previewDoc, setPreviewDoc] = useState<{ name: string; url: string } | null>(null)
  const sending = useRef(false)
  const revision = useRef(0)
  const readTimesRef = useRef<Record<string, string>>({})
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null)

  useEffect(() => {
    let active = true
    let resolved = ''
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      const version = revision.current
      try {
        resolved ||= await resolveChatThread(userId, isTech)
        if (!active) return
        setThreadId(resolved)
        const rows = await readChat(resolved, session?.access_token)
        if (rows.some((r) => r.sender_id !== userId && !r.is_read)) {
          void markThreadRead(resolved, userId, session?.access_token)
        }
        const nowIso = new Date().toISOString()
        const enriched = rows.map((r) => {
          if (r.is_read && !readTimesRef.current[r.id]) {
            readTimesRef.current[r.id] = r.read_at || nowIso
          }
          return r.is_read ? { ...r, read_at: r.read_at || readTimesRef.current[r.id] } : r
        })
        if (active && revision.current === version) {
          setMessages(enriched)
          setReadError('')
        }
      } catch (error) {
        if (active) setReadError(error instanceof Error ? error.message : 'Could not refresh your conversation.')
      } finally {
        if (active) {
          setLoading(false)
          timer = setTimeout(refresh, 3000)
        }
      }
    }
    void refresh()
    return () => { active = false; clearTimeout(timer) }
  }, [userId, isTech])

  const handleSend = async (customText?: string, options?: { message_type?: ChatMessage['message_type']; attachment_url?: string }) => {
    const isMedia = Boolean(options?.attachment_url)
    const text = (customText !== undefined ? customText : inputText).trim()
    if (!threadId || (!text && !isMedia) || sending.current) return
    sending.current = true
    setBusy(true)
    setSendError('')
    try {
      const saved = await writeChat(threadId, userId, isTech, name, text, { ...options, accessToken: session?.access_token })
      revision.current++
      setMessages((previous) => previous.some((row) => row.id === saved.id) ? previous : [...previous, saved])
      if (customText === undefined) setInputText((draft) => draft === inputText ? '' : draft)
      scrollViewRef.current?.scrollToEnd({ animated: true })
    } catch (error) {
      setSendError(error instanceof Error ? error.message : 'Message delivery could not be confirmed.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const handlePickPhoto = async () => {
    if (!threadId || !session?.access_token || busy) return
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })
      if (picked.canceled || !picked.assets?.[0]?.uri) return
      const asset = picked.assets[0]
      setBusy(true)
      const uploaded = await uploadMobileChatFile(
        threadId,
        session.access_token,
        asset.uri,
        asset.fileName || 'photo.jpg',
        asset.mimeType || 'image/jpeg'
      )
      await handleSend('', { message_type: 'photo', attachment_url: uploaded.url })
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not upload photo.')
    } finally {
      setBusy(false)
    }
  }

  const handlePickDocumentWeb = () => {
    if (Platform.OS !== 'web' || !threadId || !session?.access_token || busy || typeof document === 'undefined') return
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip,image/*'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      setBusy(true)
      try {
        const uploaded = await uploadMobileChatFile(
          threadId,
          session.access_token,
          file,
          file.name,
          file.type || 'application/octet-stream'
        )
        await handleSend(uploaded.type === 'photo' ? '' : (uploaded.name || file.name), {
          message_type: uploaded.type === 'photo' ? 'photo' : 'text',
          attachment_url: uploaded.url,
        })
      } catch (err) {
        setSendError(err instanceof Error ? err.message : 'Could not upload document.')
      } finally {
        setBusy(false)
      }
    }
    input.click()
  }

  const cannedOptions = isTech
    ? [
        'ETA: 15 minutes away from site',
        'Arrived at client premises',
        'Diagnostic check complete; quote submitted',
        'Customer requested gate access assistance',
        'Job completed; departing site',
      ]
    : [
        'Technician arrival confirmed',
        'Gate pass registered with guardhouse',
        'Please advise on quote and warranty details',
        'Everything working well now, thank you!',
      ]

  return (
    <View style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', minHeight: 460 }}>
      {/* Channel Header Banner */}
      <GlassCard style={{ padding: 12, marginBottom: 12, borderLeftWidth: 3, borderLeftColor: isTech ? '#FF9B1B' : '#65DDC0' }}>
        <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <Text style={{ color: '#EFF4FA', fontSize: 14, fontWeight: '700' }}>
              {isTech ? 'Central Dispatch' : 'CyberHub Support'}
            </Text>
          </View>
        </View>
      </GlassCard>

      {/* Message Stream */}
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1, marginBottom: 12 }}
        contentContainerStyle={{ paddingVertical: 8, gap: 10 }}
      >
        <Message text={sendError || readError || (loading ? 'Loading conversation...' : messages.length === 0 ? 'Start a conversation with the support team.' : '')} />
        {messages.map((msg) => {
          const isMe = msg.sender_id === userId
          const isSystem = msg.message_type === 'system' || msg.sender_role === 'system'

          if (isSystem) {
            return (
              <View key={msg.id} style={{ alignItems: 'center', marginVertical: 6 }}>
                <View style={{ backgroundColor: 'rgba(255, 255, 255, 0.06)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12 }}>
                  <Text style={{ color: '#ACBCD1', fontSize: 11, textAlign: 'center' }}>{msg.text}</Text>
                </View>
              </View>
            )
          }

          return (
            <View
              key={msg.id}
              style={{
                alignSelf: isMe ? 'flex-end' : 'flex-start',
                maxWidth: '82%',
                backgroundColor: isMe ? '#FF9B1B' : '#0D1D32',
                borderWidth: isMe ? 0 : 1,
                borderColor: 'rgba(255, 255, 255, 0.1)',
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 12,
              }}
            >
              <View style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                <Text style={{ fontSize: 10, fontWeight: '700', color: isMe ? '#000' : '#65DDC0' }}>
                  {msg.sender_name}
                </Text>
                <Text style={{ fontSize: 9, color: isMe ? 'rgba(0, 0, 0, 0.6)' : '#ACBCD1', marginLeft: 8 }}>
                  {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>
              {msg.attachment_url && /^https:\/\//i.test(msg.attachment_url) && (
                <View style={{ marginBottom: 6 }}>
                  {msg.message_type === 'photo' || msg.message_type === 'gif' ? (
                    <Image
                      source={{ uri: msg.attachment_url }}
                      style={{ width: 200, height: 150, borderRadius: 8 }}
                      resizeMode="cover"
                    />
                  ) : (
                    <Pressable onPress={() => setPreviewDoc({ name: msg.text || 'Document', url: msg.attachment_url! })}>
                      <Text style={{ color: isMe ? '#04122b' : '#65DDC0', fontSize: 12, textDecorationLine: 'underline', fontWeight: '700' }}>
                        📄 {msg.text || 'Open document'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
              {editingMsgId === msg.id ? (
                <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 4 }}>
                  <TextInput
                    value={editingMsgText}
                    onChangeText={setEditingMsgText}
                    style={{ flex: 1, backgroundColor: '#0D1D32', color: '#EFF4FA', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12 }}
                  />
                  <Pressable
                    onPress={async () => {
                      const updated = await editChatMessage(msg.id, editingMsgText, session?.access_token)
                      if (updated) setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, ...updated } : m)))
                      else if (editingMsgText.trim()) setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, text: editingMsgText.trim() } : m)))
                      setEditingMsgId(null)
                    }}
                    style={{ backgroundColor: '#0369a1', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}
                  >
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Save</Text>
                  </Pressable>
                  <Pressable onPress={() => setEditingMsgId(null)}>
                    <Text style={{ color: '#04122b', fontSize: 11, fontWeight: '700' }}>Cancel</Text>
                  </Pressable>
                </View>
              ) : (
                (!msg.attachment_url || msg.message_type === 'photo' || msg.message_type === 'gif') && !!msg.text?.trim() && (
                  <Text style={{ color: isMe ? '#000' : '#EFF4FA', fontSize: 13, lineHeight: 18, fontWeight: isMe ? '600' : '400' }}>
                    {msg.text}
                  </Text>
                )
              )}
              {isMe && (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <Text style={{ fontSize: 9.5, color: msg.is_read ? '#0369a1' : 'rgba(0, 0, 0, 0.55)', fontWeight: '600' }}>
                    {msg.is_read
                      ? `✓✓ Read at ${formatMobileReadAt(msg.read_at || msg.created_at)}`
                      : '✓✓ Delivered'}
                  </Text>
                  <Pressable onPress={() => { setEditingMsgId(msg.id); setEditingMsgText(msg.text || '') }}>
                    <Text style={{ fontSize: 11, color: '#04122b' }}>✎</Text>
                  </Pressable>
                  <Pressable onPress={async () => {
                    await deleteChatMessage(msg.id, session?.access_token)
                    setMessages((prev) => prev.filter((m) => m.id !== msg.id))
                  }}>
                    <Text style={{ fontSize: 11, color: '#991b1b' }}>🗑</Text>
                  </Pressable>
                </View>
              )}
            </View>
          )
        })}
      </ScrollView>

      {/* Quick Canned Chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 36, marginBottom: 8 }}>
        <View style={{ display: 'flex', flexDirection: 'row', gap: 6 }}>
          {cannedOptions.map((opt, i) => (
            <Pressable
              key={i}
              disabled={!threadId || busy}
              onPress={() => void handleSend(opt)}
              style={({ pressed }) => ({
                backgroundColor: pressed ? 'rgba(255, 155, 27, 0.25)' : 'rgba(255, 255, 255, 0.06)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.12)',
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 14,
              })}
            >
              <Text style={{ color: '#EFF4FA', fontSize: 11 }}>{opt}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      {picker === 'emoji' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, backgroundColor: '#0D1D32', padding: 8, borderRadius: 8, marginBottom: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          {MOBILE_EMOJIS.map((em) => (
            <Pressable key={em} onPress={() => { setInputText((prev) => `${prev}${em}`); setPicker(null) }} style={{ padding: 4 }}>
              <Text style={{ fontSize: 20 }}>{em}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {picker === 'gif' && (
        <View style={{ backgroundColor: '#0D1D32', padding: 8, borderRadius: 8, marginBottom: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <TextInput
            value={gifQuery}
            onChangeText={setGifQuery}
            placeholder="Search Giphy..."
            placeholderTextColor="#ACBCD1"
            style={{ backgroundColor: '#061224', color: '#EFF4FA', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 6, fontSize: 12 }}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {MOBILE_GIF_CATEGORIES.map((cat) => (
                <Pressable
                  key={cat}
                  onPress={() => setGifCategory(cat)}
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: gifCategory === cat ? '#FF9B1B' : 'rgba(255,255,255,0.15)',
                    backgroundColor: gifCategory === cat ? 'rgba(255,155,27,0.2)' : 'transparent',
                  }}
                >
                  <Text style={{ color: gifCategory === cat ? '#FF9B1B' : '#ACBCD1', fontSize: 11, fontWeight: '600' }}>{cat}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {MOBILE_GIFS.filter((g) => (gifCategory === 'All' || g.category === gifCategory) && (!gifQuery.trim() || g.title.toLowerCase().includes(gifQuery.trim().toLowerCase()))).map((g) => (
                <Pressable key={g.id} onPress={() => { setPicker(null); void handleSend('', { message_type: 'photo', attachment_url: g.url }) }}>
                  <Image source={{ uri: g.url }} style={{ width: 92, height: 68, borderRadius: 6 }} />
                </Pressable>
              ))}
            </View>
          </ScrollView>
        </View>
      )}

      {/* Input Row */}
      <View style={{ display: 'flex', flexDirection: 'row', gap: 6, alignItems: 'center' }}>
        <Pressable onPress={() => setPicker(picker === 'emoji' ? null : 'emoji')} style={{ padding: 8, backgroundColor: '#0D1D32', borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <Text style={{ fontSize: 15 }}>😊</Text>
        </Pressable>
        <Pressable onPress={() => setPicker(picker === 'gif' ? null : 'gif')} style={{ paddingHorizontal: 8, paddingVertical: 9, backgroundColor: '#0D1D32', borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <Text style={{ color: '#EFF4FA', fontSize: 11, fontWeight: '700' }}>GIF</Text>
        </Pressable>
        <Pressable disabled={!threadId || busy} onPress={() => void handlePickPhoto()} style={{ padding: 8, backgroundColor: '#0D1D32', borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <Text style={{ fontSize: 15 }}>📷</Text>
        </Pressable>
        {Platform.OS === 'web' && (
          <Pressable disabled={!threadId || busy} onPress={handlePickDocumentWeb} style={{ padding: 8, backgroundColor: '#0D1D32', borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
            <Text style={{ fontSize: 15 }}>📄</Text>
          </Pressable>
        )}
        <TextInput
          value={inputText}
          maxLength={8000}
          onChangeText={setInputText}
          placeholder={isTech ? 'Reply to Central Dispatch...' : 'Message CyberHub support...'}
          placeholderTextColor="#ACBCD1"
          style={{
            flex: 1,
            backgroundColor: '#0D1D32',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.15)',
            borderRadius: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            color: '#EFF4FA',
            fontSize: 13,
          }}
          onSubmitEditing={() => void handleSend()}
        />
        <Button
          title={busy ? '...' : 'Send'}
          disabled={!threadId || !inputText.trim() || busy}
          onPress={() => void handleSend()}
        />
      </View>

      <Modal visible={Boolean(previewDoc)} transparent animationType="fade" onRequestClose={() => setPreviewDoc(null)}>
        <Pressable
          onPress={() => setPreviewDoc(null)}
          style={{ flex: 1, backgroundColor: 'rgba(1, 6, 22, 0.82)', justifyContent: 'center', alignItems: 'center' }}
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            style={{
              width: '80%',
              height: '80%',
              backgroundColor: '#051340',
              borderRadius: 14,
              borderWidth: 1,
              borderColor: 'rgba(56, 189, 248, 0.45)',
              overflow: 'hidden',
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.1)', backgroundColor: '#020921' }}>
              <Text numberOfLines={1} style={{ color: '#EFF4FA', fontWeight: '700', fontSize: 13, flex: 1, marginRight: 8 }}>
                📄 {previewDoc?.name}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Pressable onPress={() => { if (previewDoc?.url) void Linking.openURL(previewDoc.url) }} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#38bdf8' }}>
                  <Text style={{ color: '#38bdf8', fontSize: 11, fontWeight: '600' }}>Open</Text>
                </Pressable>
                <Pressable onPress={() => setPreviewDoc(null)} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, backgroundColor: 'rgba(255,71,87,0.2)', borderWidth: 1, borderColor: '#ff4757' }}>
                  <Text style={{ color: '#ff6b81', fontSize: 13, fontWeight: '700' }}>✕</Text>
                </Pressable>
              </View>
            </View>
            <View style={{ flex: 1, backgroundColor: '#fff' }}>
              {previewDoc?.url && (
                Platform.OS === 'web'
                  ? <iframe src={previewDoc.url} title={previewDoc.name} style={{ width: '100%', height: '100%', border: 'none' }} />
                  : <WebView source={{ uri: previewDoc.url }} style={{ flex: 1 }} />
              )}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  )
}

export function AIChatPage({ onBack }: { onBack: () => void }) {
  const { account, session } = useAuth()
  const [error, setError] = useState('')
  const furnitureEnabled = process.env.EXPO_PUBLIC_FURNITURE_AI_ENABLED === 'true'
  const [furniture, setFurniture] = useState(false)
  const [messages, setMessages] = useState<Array<{ sender: 'user' | 'ai'; text: string; time: string }>>([
    {
      sender: 'ai',
      text: 'Hello! I am CyberHub AI Diagnostic Assistant. Describe your appliance symptom (e.g. "refrigerator not cooling", "washing machine leaking water") for instant troubleshooting advice.',
      time: 'Just now',
    },
  ])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (furniture && account) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true })
    return () => listener.remove()
  }, [onBack, furniture, account])

  const handleSendQuery = async (customQ?: string) => {
    const text = (customQ || query).trim()
    if (!text || loading) return

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const userMsg = { sender: 'user' as const, text, time: now }
    setMessages((prev) => [...prev, userMsg])
    setQuery('')
    setLoading(true)

    setError('')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 95000)
    try {
      const url = new URL(process.env.EXPO_PUBLIC_API_URL || '')
      const local = __DEV__ && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)
      if (url.username || url.password || url.hash || url.search || (url.protocol !== 'https:' && !local)) throw new Error()
      if (!account || session?.user.id !== account.id || !session.access_token) throw new Error()
      const res = await fetch(`${url.toString().replace(/\/$/, '')}/api/chat/ai-triage`, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ message: text }),
      })
      if (!res.ok) throw new Error()
      const data = await res.json()
      if (typeof data.guidance !== 'string' || !data.guidance.trim()) throw new Error()
      setMessages(prev => [...prev, { sender: 'ai', text: data.guidance, time: now }])
    } catch {
      setQuery(text)
      setError('The diagnostic assistant is unavailable. Your question is ready to retry.')
    } finally { clearTimeout(timer); setLoading(false) }
  }

  if (furniture && account) return <FurnitureRepairPage key={account.id} owner={account.id} onBack={() => setFurniture(false)} />

  return (
    <Page title="Ask CyberHub AI" onBack={onBack} formLayout arrowBack growContent>
      {furnitureEnabled
        ? <Button title="Furniture photo estimate" disabled={!account} onPress={() => setFurniture(true)} />
        : <Message text="Furniture photo estimates are unavailable in this build." />}
      {!account && <Message text="Sign in to ask the diagnostic assistant." />}
      <Message text={error} error />

      <View style={{ flex: 1, minHeight: 300, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.map((m, i) => (
          <GlassCard
            key={i}
            style={[
              ui.card,
              {
                alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                backgroundColor: m.sender === 'user' ? 'rgba(255, 155, 27, 0.2)' : 'rgba(13, 29, 50, 0.7)',
                borderColor: m.sender === 'user' ? '#FF9B1B' : 'rgba(101, 221, 192, 0.4)',
              },
            ]}
          >
            <Text style={{ fontSize: 10, fontWeight: '700', color: m.sender === 'user' ? '#FF9B1B' : '#65DDC0', marginBottom: 2 }}>
              {m.sender === 'user' ? 'You' : 'CyberHub Diagnostic AI'} · {m.time}
            </Text>
            <Text style={[ui.body, { color: '#EFF4FA' }]}>{m.text}</Text>
          </GlassCard>
        ))}
      </View>

      {/* Suggested Quick Symptoms */}
      <View style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 8 }}>
        {['Fridge stopped cooling', 'Washing machine leaking', 'AC blowing warm air', 'Loud vibrating noise'].map((symptom, i) => (
          <Pressable
            key={i}
            disabled={!account || loading}
            onPress={() => void handleSendQuery(symptom)}
            style={{ backgroundColor: 'rgba(255, 255, 255, 0.08)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 }}
          >
            <Text style={{ color: '#EFF4FA', fontSize: 11 }}>{symptom}</Text>
          </Pressable>
        ))}
      </View>

      <View style={{ display: 'flex', flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          editable={!!account && !loading}
          maxLength={2000}
          placeholder="Describe appliance fault symptoms..."
          placeholderTextColor="#ACBCD1"
          style={{
            flex: 1,
            backgroundColor: '#0D1D32',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.15)',
            borderRadius: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            color: '#EFF4FA',
            fontSize: 13,
          }}
          onSubmitEditing={() => void handleSendQuery()}
        />
        <Button
          title={loading ? '...' : 'Ask AI'}
          disabled={!account || !query.trim() || loading}
          onPress={() => void handleSendQuery()}
        />
      </View>
    </Page>
  )
}
