import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api.js';
import { useAuthStore } from '../store/useAuthStore.js';

const noRows = [];
const refreshInterval = 3000;

export function useChatInbox(enabled = true) {
  const session = useAuthStore((state) => state.session);
  const query = useQuery({
    queryKey: ['chat-inbox', session?.user.id],
    enabled: Boolean(enabled && session?.access_token),
    refetchInterval: refreshInterval,
    queryFn: async ({ signal }) => {
      const result = await apiFetch('/api/chat/threads', { signal, headers: { Authorization: `Bearer ${session.access_token}` } });
      if (!Array.isArray(result.threads)) throw new Error('Could not read the shared inbox.');
      return result.threads;
    },
  });
  return { threads: query.data ?? noRows, error: query.error };
}

export function chatTime(value) {
  return value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}

export function chatReadTime(value) {
  if (!value) return '';
  const date = new Date(value);
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const overADay = now.getTime() - date.getTime() > 24 * 60 * 60 * 1000;
  const timePart = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (!isSameDay || overADay) {
    const datePart = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return `${datePart}, ${timePart}`;
  }
  return timePart;
}

export function useSharedChat(threadId) {
  const session = useAuthStore((state) => state.session);
  const name = useAuthStore((state) => state.profile?.full_name);
  const cache = useQueryClient();
  const key = ['chat-messages', session?.user.id, threadId];
  const draftKey = JSON.stringify(key);
  const [drafts, setDrafts] = useState({});
  const [sendErrors, setSendErrors] = useState({});
  const [sending, setSending] = useState({});
  const pending = useRef(new Set());
  const draft = drafts[draftKey] || '';
  const readTimesRef = useRef({});
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(threadId && session?.access_token),
    refetchInterval: refreshInterval,
    queryFn: async ({ signal }) => {
      const result = await apiFetch(`/api/chat/messages?thread_id=${encodeURIComponent(threadId)}`, {
        signal, headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!Array.isArray(result.messages)) throw new Error('Could not read this conversation.');
      const nowIso = new Date().toISOString();
      return result.messages.map((m) => {
        if (m.is_read && !readTimesRef.current[m.id]) {
          readTimesRef.current[m.id] = m.read_at || nowIso;
        }
        return m.is_read ? { ...m, read_at: m.read_at || readTimesRef.current[m.id] } : m;
      });
    },
  });

  async function send(attachment) {
    if (!threadId || pending.current.has(draftKey) || (!draft.trim() && !attachment)) return;
    pending.current.add(draftKey);
    setSending((all) => ({ ...all, [draftKey]: true }));
    setSendErrors((all) => ({ ...all, [draftKey]: null }));
    try {
      if (!session?.access_token) throw new Error('Sign in again to send a message.');
      if (attachment && !/^https:\/\//i.test(attachment.url)) {
        throw new Error('This file is only available on your device. Send a shareable link.');
      }
      const isImage = attachment?.type === 'photo' || attachment?.type === 'image' || attachment?.type === 'gif';
      const msgType = isImage ? 'photo' : 'text';
      const caption = draft.trim();
      const body = {
        thread_id: threadId, sender_name: name || session.user.user_metadata?.full_name || 'Support Desk',
        text: attachment ? (isImage ? caption : (caption || attachment.name || 'Document')) : caption,
        message_type: msgType,
        ...(attachment && { attachment_url: attachment.url }),
      };
      const result = await apiFetch('/api/chat/messages', {
        method: 'POST', body: JSON.stringify(body), headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!result.message?.id) throw new Error('Could not confirm the message. Check the conversation before retrying.');
      await cache.cancelQueries({ queryKey: key, exact: true });
      cache.setQueryData(key, (rows = []) =>
        rows.some((row) => row.id === result.message.id) ? rows : [...rows, result.message]);
      if (!attachment) setDrafts((all) => all[draftKey] === draft ? { ...all, [draftKey]: '' } : all);
      void cache.invalidateQueries({ queryKey: ['chat-inbox', session.user.id] });
    } catch (error) {
      setSendErrors((all) => ({ ...all, [draftKey]: error.message || 'Message delivery could not be confirmed.' }));
    } finally {
      pending.current.delete(draftKey);
      setSending((all) => ({ ...all, [draftKey]: false }));
    }
  }
  async function editMessage(messageId, newText) {
    const trimmed = String(newText || '').trim();
    if (!messageId || !trimmed || !session?.access_token) return false;
    const result = await apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ text: trimmed }),
    });
    if (result?.message) {
      cache.setQueryData(key, (rows = []) =>
        rows.map((r) => (r.id === messageId ? { ...r, ...result.message } : r))
      );
      void cache.invalidateQueries({ queryKey: ['chat-inbox', session.user.id] });
    }
    return true;
  }

  async function deleteMessage(messageId) {
    if (!messageId || !session?.access_token) return false;
    await apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    cache.setQueryData(key, (rows = []) => rows.filter((r) => r.id !== messageId));
    void cache.invalidateQueries({ queryKey: ['chat-inbox', session.user.id] });
    return true;
  }

  return {
    messages: query.data ?? noRows, error: sendErrors[draftKey] || query.error?.message,
    sending: Boolean(sending[draftKey]), send, editMessage, deleteMessage, draft,
    setDraft: (value) => setDrafts((all) => ({ ...all, [draftKey]: value })),
    refresh: query.refetch,
  };
}

export function technicianMessage(row) {
  const hasAttachment = /^https:\/\//i.test(row.attachment_url || '');
  const isPhoto = row.message_type === 'photo' || row.message_type === 'gif';
  const attType = isPhoto ? 'image' : 'document';
  const attName = isPhoto ? '' : (row.text && !row.text.startsWith('http') ? row.text : 'Open document');
  return {
    id: row.id, sender: row.sender_role === 'technician' ? 'tech' : row.sender_role === 'system' ? 'system' : 'dispatcher',
    senderName: row.sender_name,
    text: hasAttachment && !isPhoto ? '' : row.text,
    type: row.message_type, timestamp: chatTime(row.created_at),
    isRead: Boolean(row.is_read),
    readAt: row.read_at || row.created_at,
    ciphertext: row.ciphertext,
    attachment: hasAttachment ? { type: attType, name: attName, url: row.attachment_url } : null,
  };
}
