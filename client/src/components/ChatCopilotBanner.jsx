import { useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuthStore } from '../store/useAuthStore.js';
import { useDashboardStore } from '../store/useDashboardStore.js';

export function useChatCopilotCommand({ threadId, participantName }) {
  const session = useAuthStore((state) => state.session);
  const isSuperAdmin = useAuthStore((state) => Boolean(state.profile?.is_super_admin));
  const fetchSupabaseData = useDashboardStore((state) => state.fetchSupabaseData);
  const [copilotResult, setCopilotResult] = useState(null);
  const [running, setRunning] = useState(false);

  async function runSlashCommand(rawInput) {
    const cmd = String(rawInput || '').trim().replace(/^\/+/, '').trim();
    if (!cmd || !isSuperAdmin || !session?.access_token) return false;
    setRunning(true);
    try {
      const res = await apiFetch('/api/admin/copilot/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          messages: [{ role: 'user', content: cmd }],
          current_page: 'chats',
          context: {
            thread_id: threadId || '',
            participant_name: participantName || '',
          },
        }),
      });
      setCopilotResult({
        command: `/${cmd}`,
        reply: res.reply || 'Command executed.',
        proposals: Array.isArray(res.proposals) ? res.proposals : [],
      });
      return true;
    } catch (err) {
      setCopilotResult({
        command: `/${cmd}`,
        reply: err?.message || 'Copilot command failed.',
        proposals: [],
        error: true,
      });
      return true;
    } finally {
      setRunning(false);
    }
  }

  async function applyProposal(changeId) {
    if (!changeId || !session?.access_token) return;
    setRunning(true);
    try {
      const card = await apiFetch(`/api/admin/copilot/changes/${encodeURIComponent(changeId)}/apply`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      setCopilotResult((prev) =>
        prev
          ? {
              ...prev,
              reply: `Applied: ${card.summary || prev.reply}`,
              proposals: prev.proposals.filter((p) => p.id !== changeId),
            }
          : null
      );
      await fetchSupabaseData?.();
    } catch (err) {
      setCopilotResult((prev) =>
        prev ? { ...prev, reply: err?.message || 'Could not apply change.', error: true } : null
      );
    } finally {
      setRunning(false);
    }
  }

  return {
    isSuperAdmin,
    copilotResult,
    copilotRunning: running,
    clearCopilotResult: () => setCopilotResult(null),
    runSlashCommand,
    applyProposal,
  };
}

export default function ChatCopilotBanner({ result, running, onApply, onRedo, onDismiss }) {
  if (!result) return null;
  return (
    <div
      style={{
        margin: '0 16px 8px 16px',
        padding: '10px 14px',
        borderRadius: '8px',
        background: result.error ? 'rgba(255, 71, 87, 0.12)' : 'rgba(56, 189, 248, 0.1)',
        border: `1px solid ${result.error ? 'rgba(255, 71, 87, 0.45)' : 'rgba(56, 189, 248, 0.4)'}`,
        color: '#e2e8f0',
        fontSize: '12px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <span style={{ fontWeight: 700, color: result.error ? '#ff6b81' : '#38bdf8' }}>
          Copilot • {result.command}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {onRedo && (
            <button
              type="button"
              disabled={running}
              onClick={() => void onRedo(result.command)}
              className="btn-small outline"
              style={{ fontSize: '10.5px', padding: '2px 8px' }}
              title="Redo this Copilot command"
            >
              ↻ Redo
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss copilot response"
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '14px' }}
          >
            ×
          </button>
        </div>
      </div>
      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>{result.reply}</div>
      {result.proposals?.length > 0 && (
        <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
          {result.proposals.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={running}
              className="btn-small primary"
              onClick={() => void onApply(p.id)}
            >
              {running ? 'Applying...' : `Approve & Apply: ${p.summary || p.id}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
