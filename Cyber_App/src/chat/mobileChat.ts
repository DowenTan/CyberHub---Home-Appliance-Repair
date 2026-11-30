import { Platform } from 'react-native'
import { supabase } from '../../lib/supabase'

export type ChatMessage = {
  id: string
  thread_id?: string
  sender_id: string
  sender_role: 'super_admin' | 'admin' | 'technician' | 'customer' | 'system' | 'agent'
  sender_name: string
  text: string
  message_type: 'text' | 'system' | 'photo' | 'document' | 'gif' | 'quotation'
  attachment_url?: string | null
  is_read?: boolean
  read_at?: string
  created_at: string
}

const columns = 'id,thread_id,sender_id,sender_role,sender_name,text,message_type,attachment_url,is_read,created_at'

export function resolveApiBase(): string {
  let apiBase = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/$/, '')
  if (Platform.OS === 'android' && apiBase && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(apiBase)) {
    apiBase = apiBase.replace(/\/\/(localhost|127\.0\.0\.1)/i, '//10.0.2.2')
  }
  return apiBase
}

export async function resolveChatThread(userId: string, isTech: boolean): Promise<string> {
  if (!isTech) return `client:${userId}`
  const { data, error } = await supabase.from('technician_profiles')
    .select('employee_code').eq('user_id', userId).maybeSingle()
  if (error) throw new Error('Could not load your technician profile.')
  const code = data?.employee_code?.trim().toUpperCase()
  if (!code) throw new Error('Your technician account needs a linked employee code before you can chat with dispatch.')
  return `tech:${code}`
}

export async function readChat(threadId: string, accessToken?: string): Promise<ChatMessage[]> {
  const apiBase = resolveApiBase()
  if (apiBase && accessToken) {
    try {
      const res = await fetch(`${apiBase}/api/chat/messages?thread_id=${encodeURIComponent(threadId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (res.ok) {
        const body = await res.json()
        if (Array.isArray(body?.messages)) return body.messages
      }
    } catch {}
  }
  const { data, error } = await supabase.from('chat_messages').select(columns).eq('thread_id', threadId)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(150)
  if (error || !data) throw new Error('Could not refresh your conversation.')
  return data.reverse()
}

export async function markThreadRead(threadId: string, userId: string, accessToken?: string): Promise<void> {
  const apiBase = resolveApiBase()
  if (apiBase && accessToken) {
    try {
      const res = await fetch(`${apiBase}/api/chat/read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ thread_id: threadId }),
      })
      if (res.ok) return
    } catch {}
  }
  try {
    await supabase.from('chat_messages')
      .update({ is_read: true })
      .eq('thread_id', threadId)
      .neq('sender_id', userId)
      .eq('is_read', false)
  } catch {}
}

export async function writeChat(
  threadId: string,
  userId: string,
  isTech: boolean,
  name: string,
  text: string,
  options?: { message_type?: ChatMessage['message_type']; attachment_url?: string; accessToken?: string }
): Promise<ChatMessage> {
  const rawType = options?.message_type || 'text'
  const dbType = rawType === 'gif' ? 'photo' : rawType === 'document' ? 'text' : rawType
  const senderName = name.trim().slice(0, 200) || (isTech ? 'Technician' : 'Customer')
  const apiBase = resolveApiBase()
  if (apiBase && options?.accessToken) {
    const res = await fetch(`${apiBase}/api/chat/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.accessToken}`,
      },
      body: JSON.stringify({
        thread_id: threadId,
        sender_name: senderName,
        text,
        message_type: dbType,
        ...(options.attachment_url ? { attachment_url: options.attachment_url } : {}),
      }),
    })
    const body = await res.json().catch(() => ({}))
    if (res.ok && body?.message?.id) {
      return body.message
    }
    throw new Error(body?.detail || body?.message || 'Could not confirm delivery. Check the conversation before retrying.')
  }
  const { data, error } = await supabase.from('chat_messages').insert({
    thread_id: threadId,
    sender_id: userId,
    sender_role: isTech ? 'technician' : 'customer',
    sender_name: senderName,
    text,
    message_type: dbType,
    ...(options?.attachment_url ? { attachment_url: options.attachment_url } : {}),
  }).select(columns).single()
  if (error || !data?.id) throw new Error('Could not confirm delivery. Check the conversation before retrying.')
  return data
}

export async function editChatMessage(messageId: string, newText: string, accessToken?: string): Promise<ChatMessage | null> {
  const trimmed = newText.trim()
  if (!trimmed) return null
  const apiBase = resolveApiBase()
  if (apiBase && accessToken) {
    const res = await fetch(`${apiBase}/api/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ text: trimmed }),
    })
    if (res.ok) {
      const body = await res.json().catch(() => ({}))
      return body?.message || null
    }
  }
  const { data } = await supabase.from('chat_messages').update({ text: trimmed }).eq('id', messageId).select(columns).maybeSingle()
  return data || null
}

export async function deleteChatMessage(messageId: string, accessToken?: string): Promise<void> {
  const apiBase = resolveApiBase()
  if (apiBase && accessToken) {
    const res = await fetch(`${apiBase}/api/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (res.ok) return
  }
  await supabase.from('chat_messages').delete().eq('id', messageId)
}

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return await blob.arrayBuffer()
  }
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result)
      else reject(new Error('Could not read file bytes.'))
    }
    reader.onerror = () => reject(new Error('Could not read file bytes.'))
    reader.readAsArrayBuffer(blob)
  })
}

export async function uploadMobileChatFile(
  threadId: string,
  accessToken: string,
  fileOrUri: ArrayBuffer | Uint8Array | Blob | string,
  filename: string,
  contentType: string
): Promise<{ url: string; name: string; type: 'photo' | 'document' }> {
  const apiBase = resolveApiBase()
  if (!apiBase) throw new Error('Upload service is not configured.')
  let bytes: ArrayBuffer | Uint8Array
  if (typeof fileOrUri === 'string') {
    const fetched = await fetch(fileOrUri)
    const blob = await fetched.blob()
    bytes = await blobToArrayBuffer(blob)
  } else if (fileOrUri instanceof Blob) {
    bytes = await blobToArrayBuffer(fileOrUri)
  } else {
    bytes = fileOrUri
  }
  const res = await fetch(`${apiBase}/api/chat/upload?thread_id=${encodeURIComponent(threadId)}&filename=${encodeURIComponent(filename)}`, {
    method: 'POST',
    headers: {
      'Content-Type': contentType || 'application/octet-stream',
      Authorization: `Bearer ${accessToken}`,
    },
    body: bytes as unknown as BodyInit,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.url) throw new Error(data.detail || data.message || 'Could not upload file.')
  return data
}
