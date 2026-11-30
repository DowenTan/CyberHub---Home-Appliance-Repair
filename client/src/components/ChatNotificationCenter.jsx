import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useChatInbox } from '../hooks/useSharedChat.js';
import { getChatNotificationPrefs, playNotificationSound } from '../lib/chatNotifications.js';

const POSITION_STYLES = {
  'top-right': { top: '20px', right: '20px' },
  'top-center': { top: '20px', left: '50%', transform: 'translateX(-50%)' },
  'top-left': { top: '20px', left: '20px' },
  'bottom-right': { bottom: '20px', right: '20px' },
  'bottom-center': { bottom: '20px', left: '50%', transform: 'translateX(-50%)' },
  'bottom-left': { bottom: '20px', left: '20px' },
};

export default function ChatNotificationCenter({ enabled = true }) {
  const navigate = useNavigate();
  const { threads } = useChatInbox(enabled);
  const [prefs, setPrefs] = useState(getChatNotificationPrefs);
  const [toasts, setToasts] = useState([]);
  const seenRef = useRef(new Map());
  const seededRef = useRef(false);

  useEffect(() => {
    const sync = () => setPrefs(getChatNotificationPrefs());
    window.addEventListener('cyberhub-notification-prefs-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('cyberhub-notification-prefs-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!threads.length) return;
    if (!seededRef.current) {
      for (const t of threads) {
        seenRef.current.set(t.thread_id, t.last_message_time || '');
      }
      seededRef.current = true;
      return;
    }

    const incoming = [];
    for (const t of threads) {
      const prevTime = seenRef.current.get(t.thread_id) || '';
      const nextTime = t.last_message_time || '';
      if (nextTime && nextTime !== prevTime) {
        seenRef.current.set(t.thread_id, nextTime);
        const role = String(t.last_sender_role || '').toLowerCase();
        if (!role || role === 'customer' || role === 'technician') {
          incoming.push({
            id: `${t.thread_id}-${nextTime}`,
            threadId: t.thread_id,
            sender: t.participant_name || t.thread_id,
            text: t.last_message || 'New message received',
          });
        }
      }
    }

    if (incoming.length > 0 && prefs.enabled) {
      playNotificationSound(prefs.sound);
      setToasts((prev) => [...prev, ...incoming].slice(-4));
      for (const item of incoming) {
        setTimeout(() => {
          setToasts((prev) => prev.filter((x) => x.id !== item.id));
        }, 6500);
      }
    }
  }, [threads, prefs.enabled, prefs.sound]);

  if (!prefs.enabled || toasts.length === 0) return null;

  const posStyle = POSITION_STYLES[prefs.position] || POSITION_STYLES['bottom-right'];

  return (
    <div
      aria-live="polite"
      style={{
        position: 'fixed',
        ...posStyle,
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        maxWidth: '340px',
        width: 'calc(100vw - 32px)',
      }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          onClick={() => {
            setToasts((prev) => prev.filter((x) => x.id !== toast.id));
            navigate('/chats');
          }}
          style={{
            background: 'linear-gradient(135deg, rgba(10, 29, 86, 0.98), rgba(2, 8, 28, 0.98))',
            border: '1px solid rgba(255, 115, 0, 0.6)',
            borderLeft: '4px solid #ff7300',
            borderRadius: '10px',
            padding: '12px 14px',
            boxShadow: '0 12px 30px rgba(0, 0, 0, 0.65)',
            cursor: 'pointer',
            color: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#ff7300' }}>
              New Message • {toast.sender}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setToasts((prev) => prev.filter((x) => x.id !== toast.id));
              }}
              style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '14px', lineHeight: 1 }}
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
          <div style={{ fontSize: '12.5px', color: '#e2e8f0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {toast.text}
          </div>
        </div>
      ))}
    </div>
  );
}
