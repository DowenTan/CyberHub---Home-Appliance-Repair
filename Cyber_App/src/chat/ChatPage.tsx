import { useEffect, useState, useRef, useCallback } from 'react'
import { BackHandler, Text, View, TextInput, ScrollView, Pressable, Platform } from '../appearance/primitives'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, Page, ui } from '../shared/ui'
import { useAuth } from '../auth/AuthProvider'
import FurnitureRepairPage from './FurnitureRepairPage'

type ChatMessage = {
  id: string
  thread_id?: string
  sender_id: string
  sender_role: 'super_admin' | 'admin' | 'technician' | 'customer' | 'system' | 'agent'
  sender_name: string
  text: string
  message_type: 'text' | 'system' | 'photo' | 'quotation'
  created_at: string
}

const DEFAULT_TECH_MESSAGES: ChatMessage[] = [
  {
    id: 'm-t0',
    sender_id: 'dispatch',
    sender_role: 'super_admin',
    sender_name: 'Central Dispatch Control',
    text: 'Encrypted Radio Channel Online. Vehicle telemetry and GPS location synced with Superadmin Dashboard.',
    message_type: 'system',
    created_at: '08:00 AM',
  },
  {
    id: 'm-t1',
    sender_id: 'dispatch',
    sender_role: 'super_admin',
    sender_name: 'Central Dispatch Control',
    text: 'Priority dispatch #ORD-467 assigned: Bosch Dishwasher in Klang Valley. Replacement catch springs verified in van inventory.',
    message_type: 'text',
    created_at: '09:00 AM',
  },
]

const DEFAULT_CUSTOMER_MESSAGES: ChatMessage[] = [
  {
    id: 'm-c0',
    sender_id: 'system',
    sender_role: 'system',
    sender_name: 'CyberHub Care System',
    text: 'Your repair request #ORD-501 (Samsung Refrigerator) has been logged and matched with Lead Technician Satou Kenji.',
    message_type: 'system',
    created_at: '09:15 AM',
  },
  {
    id: 'm-c1',
    sender_id: 'agent',
    sender_role: 'agent',
    sender_name: 'Support Desk (Afiq)',
    text: 'Good morning! Satou Kenji is scheduled for your on-site diagnostic visit today between 11:00 AM and 12:00 PM. Please let us know if you have visitor registration requirements.',
    message_type: 'text',
    created_at: '09:18 AM',
  },
]

export function ChatEmptyState({ signedIn }: { signedIn: boolean }) {
  const { account } = useAuth()
  const isTech = account?.role === 'technician'
  const [messages, setMessages] = useState<ChatMessage[]>(() => isTech ? DEFAULT_TECH_MESSAGES : DEFAULT_CUSTOMER_MESSAGES)
  const [inputText, setInputText] = useState('')
  const [busy, setBusy] = useState(false)
  const scrollViewRef = useRef<any>(null)

  const threadId = isTech ? `tech:${account?.id || 'T-001'}` : `order:ORD-501`

  // Fetch live messages from backend if configured
  const loadMessages = useCallback(async () => {
    const apiUrl = process.env.EXPO_PUBLIC_API_URL
    if (!apiUrl || !account) return
    try {
      const res = await fetch(`${apiUrl.replace(/\/$/, '')}/api/chat/messages?thread_id=${encodeURIComponent(threadId)}`)
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.messages) && data.messages.length > 0) {
          setMessages(data.messages)
        }
      }
    } catch {
      // Offline fallback: keep current thread
    }
  }, [apiUrlAccount: account?.id, threadId])

  useEffect(() => {
    if (signedIn) void loadMessages()
  }, [signedIn, loadMessages])

  const handleSend = async (customText?: string) => {
    const textToSend = (customText || inputText).trim()
    if (!textToSend || busy) return

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const newMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      thread_id: threadId,
      sender_id: account?.id || 'local-user',
      sender_role: isTech ? 'technician' : 'customer',
      sender_name: account?.fullName || (isTech ? 'Lead Technician' : 'Customer'),
      text: textToSend,
      message_type: 'text',
      created_at: now,
    }

    setMessages((prev) => [...prev, newMsg])
    setInputText('')
    setBusy(true)

    // Send to backend API
    const apiUrl = process.env.EXPO_PUBLIC_API_URL
    if (apiUrl) {
      try {
        await fetch(`${apiUrl.replace(/\/$/, '')}/api/chat/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            thread_id: threadId,
            sender_id: account?.id || 'user',
            sender_role: isTech ? 'technician' : 'customer',
            sender_name: account?.fullName || (isTech ? 'Technician' : 'Customer'),
            text: textToSend,
            message_type: 'text',
          }),
        })
      } catch {
        // Handled locally
      }
    }

    setBusy(false)
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true })
    }, 100)
  }

  if (!signedIn) {
    return (
      <View style={{ flex: 1, minHeight: 260, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
        <Text accessibilityRole="header" style={[ui.title, { fontSize: 23, textAlign: 'center' }]}>Sign in to start messaging</Text>
        <Text style={[ui.body, { textAlign: 'center', marginTop: 8 }]}>
          Connect with your assigned service technician and CyberHub central support desk.
        </Text>
      </View>
    )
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
              {isTech ? 'Dispatcher Radio Channel · Central Control' : 'CyberHub Support & Assigned Technician'}
            </Text>
            <Text style={{ color: '#ACBCD1', fontSize: 11, marginTop: 2 }}>
              {isTech ? 'Connected to Superadmin Dashboard · Telemetry Live' : 'Active booking #ORD-501 · Direct Chat'}
            </Text>
          </View>
          <View style={{ backgroundColor: 'rgba(101, 221, 192, 0.15)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 }}>
            <Text style={{ color: '#65DDC0', fontSize: 10, fontWeight: '700' }}>ONLINE</Text>
          </View>
        </View>
      </GlassCard>

      {/* Message Stream */}
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1, marginBottom: 12 }}
        contentContainerStyle={{ paddingVertical: 8, gap: 10 }}
      >
        {messages.map((msg) => {
          const isMe = msg.sender_role === (isTech ? 'technician' : 'customer')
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
                  {msg.created_at}
                </Text>
              </View>
              <Text style={{ color: isMe ? '#000' : '#EFF4FA', fontSize: 13, lineHeight: 18, fontWeight: isMe ? '600' : '400' }}>
                {msg.text}
              </Text>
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

      {/* Input Row */}
      <View style={{ display: 'flex', flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput
          value={inputText}
          onChangeText={setInputText}
          placeholder={isTech ? 'Reply to Central Dispatch...' : 'Message your technician & support desk...'}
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
          disabled={!inputText.trim() || busy}
          onPress={() => void handleSend()}
        />
      </View>
    </View>
  )
}

export function AIChatPage({ onBack }: { onBack: () => void }) {
  const { account } = useAuth()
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

    // Call backend AI triage endpoint
    const apiUrl = process.env.EXPO_PUBLIC_API_URL
    let aiResponse = ''

    if (apiUrl) {
      try {
        const res = await fetch(`${apiUrl.replace(/\/$/, '')}/api/chat/ai-triage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text }),
        })
        if (res.ok) {
          const data = await res.json()
          aiResponse = data.guidance || ''
        }
      } catch {
        // Fallback below
      }
    }

    if (!aiResponse) {
      const lower = text.toLowerCase()
      if (lower.includes('cool') || lower.includes('fridge') || lower.includes('defrost')) {
        aiResponse = 'AI Diagnostics: Probable defrost bi-metal thermostat or condenser fan obstruction (70% confidence). Recommended: Check vent clearance and schedule an on-site inverter inspection.'
      } else if (lower.includes('leak') || lower.includes('water')) {
        aiResponse = 'AI Diagnostics: Potential drain pump clamp degradation or inlet valve failure. Recommended: Turn off water inlet valve to prevent floor damage and book a certified technician.'
      } else {
        aiResponse = 'AI Diagnostics: Symptom recorded and matched with CyberHub diagnostics library. Our certified technicians are ready to conduct an on-site component evaluation.'
      }
    }

    setMessages((prev) => [...prev, { sender: 'ai', text: aiResponse, time: now }])
    setLoading(false)
  }

  if (furniture && account) return <FurnitureRepairPage key={account.id} owner={account.id} onBack={() => setFurniture(false)} />

  return (
    <Page title="Ask CyberHub AI" onBack={onBack} formLayout arrowBack growContent>
      <Button title="Furniture photo estimate" disabled={!account} onPress={() => setFurniture(true)} />
      {!account && <Message text="Sign in to use furniture photo estimation." />}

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
          disabled={!query.trim() || loading}
          onPress={() => void handleSendQuery()}
        />
      </View>
    </Page>
  )
}
