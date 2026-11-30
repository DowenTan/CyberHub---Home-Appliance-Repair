import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';

export default function ChatAssistStrip({
  threadId,
  messages = [],
  onApplyDraft,
  onOpenOrder,
  onAskCopilot,
}) {
  const [enabled, setEnabled] = useState(true);
  const [suggestions, setSuggestions] = useState([]);
  const lastRunRef = useRef({});
  const lastMsgIdRef = useRef({});

  useEffect(() => {
    apiFetch('/api/ai/assist-preference')
      .then((res) => {
        if (typeof res?.enabled === 'boolean') setEnabled(res.enabled);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!enabled || !threadId || !messages.length) return;
    const latestId = messages[messages.length - 1]?.id;
    const now = Date.now();
    const prevRun = lastRunRef.current[threadId] || 0;
    if (lastMsgIdRef.current[threadId] === latestId) return;
    if (now - prevRun < 10000) return;

    lastRunRef.current[threadId] = now;
    lastMsgIdRef.current[threadId] = latestId;

    const timer = setTimeout(() => {
      apiFetch('/api/ai/chat-assist', {
        method: 'POST',
        body: JSON.stringify({
          thread_id: threadId,
          since_message_id: null,
          messages: messages.slice(-10).map((m) => ({
            id: m.id,
            sender_role: m.sender_role || m.sender || 'customer',
            text: m.text || '',
          })),
          limit: 10,
        }),
      })
        .then((res) => {
          if (Array.isArray(res?.suggestions)) {
            setSuggestions(res.suggestions);
          } else {
            setSuggestions([]);
          }
        })
        .catch(() => {
          setSuggestions([]);
        });
    }, 200);
    return () => clearTimeout(timer);
  }, [enabled, threadId, messages]);

  const toggleAssist = async (next) => {
    setEnabled(next);
    if (!next) setSuggestions([]);
    try {
      await apiFetch('/api/ai/assist-preference', {
        method: 'PUT',
        body: JSON.stringify({ enabled: next }),
      });
    } catch {
      /* ignore */
    }
  };

  const handleFeedback = async (sug, fb) => {
    setSuggestions((prev) => prev.filter((item) => item.id !== sug.id));
    try {
      await apiFetch(`/api/ai/chat-assist/${encodeURIComponent(sug.id)}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ feedback: fb }),
      });
    } catch {
      /* ignore */
    }
  };

  const handleSelect = (sug) => {
    const act = sug.proposed_action || {};
    if (act.intent === 'send_reply_draft' && act.draft_text) {
      onApplyDraft?.(act.draft_text);
    } else if (act.intent === 'open_order') {
      onOpenOrder?.(act);
    } else if (act.prompt) {
      onAskCopilot?.(act.prompt);
    }
    void handleFeedback(sug, 'accepted');
  };

  if (!enabled || suggestions.length === 0) return null;

  return (
    <div
      data-testid="chat-assist-strip"
      style={{
        padding: '6px 12px',
        background: 'rgba(15, 23, 42, 0.85)',
        borderTop: '1px solid rgba(56, 189, 248, 0.28)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', flex: 1 }}>
        <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase' }}>
          AI can help
        </span>
        {suggestions.map((sug) => (
          <div key={sug.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.35)', borderRadius: '999px', padding: '2px 8px' }}>
            <button
              type="button"
              onClick={() => handleSelect(sug)}
              title={sug.rationale}
              style={{ background: 'transparent', border: 'none', color: '#e0f2fe', fontSize: '11px', fontWeight: 600, cursor: 'pointer', padding: 0 }}
            >
              {sug.label}
            </button>
            <button
              type="button"
              onClick={() => void handleFeedback(sug, 'not_useful')}
              title="Not useful"
              aria-label="Not useful"
              style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '10px', cursor: 'pointer', padding: '0 2px' }}
            >
              👎
            </button>
            <button
              type="button"
              onClick={() => void handleFeedback(sug, 'dismissed')}
              title="Dismiss"
              aria-label="Dismiss"
              style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '10px', cursor: 'pointer', padding: '0 2px' }}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => void toggleAssist(false)}
        style={{ background: 'transparent', border: 'none', color: '#64748b', fontSize: '10.5px', cursor: 'pointer' }}
        title="Turn off AI chat assist"
      >
        Hide AI
      </button>
    </div>
  );
}
