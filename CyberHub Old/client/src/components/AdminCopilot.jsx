import { useState, useRef, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useChatStore } from '../store/useChatStore.js';
import { useDashboardStore } from '../store/useDashboardStore.js';
import { apiFetch } from '../lib/api.js';
import './admin-copilot.css';

const API = '/api/admin/copilot';

const QUICK_COMMANDS = [
  'Check DB',
  'Show pending orders',
  'Available technicians',
  'Update PRT-045 markup to 55%',
  'Undo',
];

// **bold** only; everything else stays plain text
const Rich = ({ text }) =>
  String(text ?? '')
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part
    );

const STATUS_TEXT = {
  applied: { cls: 'approved', text: '✓ Approved & Committed' },
  undone: { cls: 'undone', text: '↩ Reverted (original state restored)' },
  rejected: { cls: 'rejected', text: '✕ Discarded (no changes)' },
  stale: { cls: 'rejected', text: '⚠ Out of date (data changed), discarded' },
};

const AdminCopilot = () => {
  const location = useLocation();
  const { isOpen, toggleChat, messages, addMessage, clearHistory, deleteMessageTurn } = useChatStore();
  const fetchSupabaseData = useDashboardStore((state) => state.fetchSupabaseData);

  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [proposals, setProposals] = useState({}); // change id -> card from the server
  const [showHistory, setShowHistory] = useState(false);
  const [status, setStatus] = useState(null); // { model_online, model, sql_installed } | 'offline'
  const [historyPointer, setHistoryPointer] = useState(-1);
  const tempInputRef = useRef('');
  const messagesEndRef = useRef(null);

  const upsert = (card, extra = {}) =>
    setProposals((prev) => ({ ...prev, [card.id]: { ...prev[card.id], ...card, conflicts: undefined, ...extra } }));

  // Load backend status + change history (history survives page reloads because it lives in Supabase)
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    Promise.all([apiFetch(`${API}/status`), apiFetch(`${API}/changes?limit=50`)])
      .then(([st, list]) => {
        if (cancelled) return;
        setStatus(st);
        // merge: anything already in memory (newer) wins over the loaded history
        setProposals((prev) => ({ ...Object.fromEntries(list.map((c) => [c.id, c])), ...prev }));
      })
      .catch(() => {
        if (!cancelled) setStatus('offline');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages, isOpen, isLoading, proposals, showHistory]);

  const refreshApp = async () => {
    window.dispatchEvent(new Event('cyberhub:data-changed'));
    try {
      await fetchSupabaseData?.();
    } catch {
      /* pages will refresh on next load */
    }
  };

  const say = (content, extra = {}) => addMessage({ role: 'assistant', content, ...extra });

  const handleApprove = async (id) => {
    const prop = proposals[id];
    if (!prop || prop.status !== 'pending') return;
    try {
      const card = await apiFetch(`${API}/changes/${id}/apply`, { method: 'POST' });
      upsert(card);
      await refreshApp();
      say(`✓ **Saved to Supabase:** ${prop.summary}.\nPress "Undo Change" on the card if you want to revert it.`, {
        triggers: [`COMMITTED: ${prop.actionType}`],
      });
    } catch (err) {
      if (err.status === 409) {
        upsert(prop, { status: 'stale' });
        apiFetch(`${API}/changes/${id}/reject`, { method: 'POST' }).catch(() => {});
        say(`⚠️ ${err.message}`);
      } else {
        say(`❌ Could not apply the change: ${err.message}`);
      }
    }
  };

  const handleReject = async (id) => {
    const prop = proposals[id];
    if (!prop || prop.status !== 'pending') return;
    try {
      upsert(await apiFetch(`${API}/changes/${id}/reject`, { method: 'POST' }));
      say('✕ Proposal discarded. Nothing was changed in the database.');
    } catch (err) {
      say(`❌ ${err.message}`);
    }
  };

  const handleUndo = async (id, force = false) => {
    const prop = proposals[id];
    if (!prop || prop.status !== 'applied') return;
    try {
      const card = await apiFetch(`${API}/changes/${id}/undo`, { method: 'POST', body: JSON.stringify({ force }) });
      upsert(card);
      await refreshApp();
      say(`↩ **Change undone:** ${prop.summary}. The previous values are back in Supabase.`, {
        triggers: [`UNDONE: ${prop.actionType}`],
      });
    } catch (err) {
      if (err.status === 409 && err.detail?.conflicts) {
        upsert(prop, { conflicts: err.detail.conflicts });
        say('⚠️ Undo paused: some of these values were changed again after this edit. Review the list on the card, then choose "Undo anyway" or leave it.');
      } else {
        say(`❌ Could not undo: ${err.message}`);
      }
    }
  };

  const sendCommand = async (promptText) => {
    const text = (promptText ?? input).trim();
    if (!text || isLoading) return;
    setHistoryPointer(-1);
    tempInputRef.current = '';
    const userMsg = { role: 'user', content: text };
    addMessage(userMsg);
    setInput('');
    setShowHistory(false);
    setIsLoading(true);
    try {
      const history = [...messages, userMsg].slice(-10).map(({ role, content }) => ({ role, content }));
      const data = await apiFetch(`${API}/chat`, {
        method: 'POST',
        body: JSON.stringify({ messages: history, current_page: location.pathname }),
      });
      (data.proposals || []).forEach((card) => upsert(card));
      if ((data.proposals || []).some((p) => p.status === 'applied') || (data.ui_triggers && data.ui_triggers.length > 0)) {
        await refreshApp();
      }
      say(data.reply, {
        dbReport: data.db_report || undefined,
        table: data.table || undefined,
        proposalIds: (data.proposals || []).map((p) => p.id),
        triggers: data.ui_triggers || [],
      });
    } catch (err) {
      say(
        err.status
          ? `❌ ${err.message}`
          : '❌ I cannot reach the backend. Start it with:  cd backend  then  uvicorn main:app --reload --port 8000'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendCommand();
      return;
    }
    if (e.key === 'ArrowUp') {
      const userPrompts = messages.filter((m) => m.role === 'user').map((m) => m.content);
      if (userPrompts.length === 0) return;
      e.preventDefault();
      if (historyPointer === -1) {
        tempInputRef.current = input;
        const nextIdx = userPrompts.length - 1;
        setHistoryPointer(nextIdx);
        setInput(userPrompts[nextIdx] || '');
      } else if (historyPointer > 0) {
        const nextIdx = historyPointer - 1;
        setHistoryPointer(nextIdx);
        setInput(userPrompts[nextIdx] || '');
      }
    } else if (e.key === 'ArrowDown') {
      if (historyPointer !== -1) {
        e.preventDefault();
        const userPrompts = messages.filter((m) => m.role === 'user').map((m) => m.content);
        if (historyPointer < userPrompts.length - 1) {
          const nextIdx = historyPointer + 1;
          setHistoryPointer(nextIdx);
          setInput(userPrompts[nextIdx] || '');
        } else {
          setHistoryPointer(-1);
          setInput(tempInputRef.current || '');
        }
      }
    }
  };

  const history = useMemo(
    () => Object.values(proposals).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
    [proposals]
  );

  const renderCard = (prop, compact = false) => (
    <div className="ch-proposal-card" key={prop.id}>
      <div className="ch-proposal-header">
        <span className={`ch-action-badge ${String(prop.actionType).toLowerCase()}`}>
          {prop.actionType} {prop.status === 'pending' ? 'PREVIEW' : ''}
        </span>
        <span className="ch-proposal-target">{compact ? prop.summary : prop.targetEntity}</span>
      </div>

      {!compact && (
        <table className="ch-diff-table">
          <tbody>
            {prop.diff.map((d, i) => (
              <tr key={i}>
                <td className="ch-diff-label">{d.label}</td>
                <td>
                  <div className="ch-diff-val">
                    <span className="ch-diff-old">{d.from}</span>
                    <span className="ch-diff-arrow">➔</span>
                    <span className="ch-diff-new">{d.to}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {prop.status === 'pending' && (
        <div className="ch-proposal-actions">
          <button type="button" className="ch-btn-approve" onClick={() => handleApprove(prop.id)}>
            ✓ Approve & Apply Changes
          </button>
          <button type="button" className="ch-btn-reject" onClick={() => handleReject(prop.id)}>
            ✕ Reject
          </button>
        </div>
      )}

      {prop.status === 'applied' && (
        <div className="ch-proposal-status-bar">
          <span className="ch-status-label approved">✓ Approved & Committed</span>
          <button type="button" className="ch-btn-undo" onClick={() => handleUndo(prop.id)} title="Revert to the previous values">
            ↩ Undo Change
          </button>
        </div>
      )}

      {prop.status === 'applied' && prop.conflicts?.length > 0 && (
        <div className="ch-proposal-status-bar" style={{ display: 'block' }}>
          <div style={{ color: '#ffb173', fontWeight: 600, marginBottom: 4 }}>Changed since this edit:</div>
          {prop.conflicts.slice(0, 5).map((c, i) => (
            <div key={i} style={{ fontSize: 11, color: '#e5e7eb' }}>
              {c.table} {c.key ? `· ${String(c.key).slice(0, 12)}` : ''} {c.column ? `· ${c.column}` : ''}: expected{' '}
              {JSON.stringify(c.expected)}, now {JSON.stringify(c.actual)}
            </div>
          ))}
          <button type="button" className="ch-btn-undo" style={{ marginTop: 6 }} onClick={() => handleUndo(prop.id, true)}>
            ↩ Undo anyway (overwrite newer values)
          </button>
        </div>
      )}

      {STATUS_TEXT[prop.status] && prop.status !== 'applied' && (
        <div className="ch-proposal-status-bar">
          <span className={`ch-status-label ${STATUS_TEXT[prop.status].cls}`}>{STATUS_TEXT[prop.status].text}</span>
        </div>
      )}
    </div>
  );

  const modelLine =
    status === 'offline' ? 'backend offline' : status ? `AI model ${status.model_online ? 'online' : 'offline'}` : '…';

  return (
    <div
      className="ch-copilot-widget"
      style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        width: 'auto',
        height: 'auto',
        maxWidth: 'calc(100vw - 40px)',
        maxHeight: 'calc(100vh - 40px)',
        zIndex: 99999,
        pointerEvents: 'none',
        background: 'transparent',
        backgroundColor: 'transparent',
        border: 'none',
      }}
    >
      {!isOpen ? (
        <button className="ch-copilot-fab" onClick={toggleChat} title="Open CyberHub AI Copilot">
          <span className="ch-pulse-dot"></span>
          <span>AI Admin Copilot</span>
        </button>
      ) : (
        <div className="ch-copilot-window">
          <div className="ch-copilot-header">
            <div className="ch-copilot-brand">
              <span className="ch-pulse-dot"></span>
              <div>
                <h4>CyberHub AI Copilot</h4>
                <span className="ch-context-route">
                  Active: {location.pathname} · {modelLine}
                </span>
              </div>
            </div>
            <div className="ch-header-btns">
              <button className="ch-mini-btn" onClick={() => setShowHistory((v) => !v)} title="Every change the copilot made, with undo">
                {showHistory ? 'Chat' : 'History'}
              </button>
              <button className="ch-mini-btn" onClick={clearHistory} title="Clear Chat">
                Clear
              </button>
              <button className="ch-mini-btn" onClick={toggleChat} title="Close Chatbot">
                ✕
              </button>
            </div>
          </div>

          <div className="ch-quick-bar">
            {QUICK_COMMANDS.map((cmd) => (
              <button key={cmd} className="ch-chip" onClick={() => sendCommand(cmd)} disabled={isLoading}>
                {cmd}
              </button>
            ))}
          </div>

          <div className="ch-messages">
            {status && status !== 'offline' && status.sql_installed === false && (
              <div className="ch-msg-row ai">
                <div className="ch-bubble">
                  <p>⚠️ Editing is not set up yet. Run <strong>copilot_setup.sql</strong> in the Supabase SQL Editor, then reload.</p>
                </div>
              </div>
            )}

            {showHistory ? (
              <div className="ch-msg-row ai" style={{ display: 'block' }}>
                {history.length === 0 && <div className="ch-bubble"><p>No copilot changes yet.</p></div>}
                {history.map((p) => (
                  <div key={p.id} style={{ marginBottom: 8 }}>
                    {renderCard(p, true)}
                    <span className="ch-time">
                      {p.created_at ? new Date(p.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : ''}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              messages.map((msg, index) => {
                const ids = msg.proposalIds || (msg.proposalId ? [msg.proposalId] : []);
                return (
                  <div key={index} className={`ch-msg-row ${msg.role === 'user' ? 'user' : 'ai'}`}>
                    {msg.role === 'user' && (
                      <button
                        type="button"
                        className="ch-btn-delete-prompt"
                        onClick={() => deleteMessageTurn(index)}
                        title="Remove prompt and reply"
                        aria-label="Remove prompt and reply"
                      >
                        ✕
                      </button>
                    )}
                    <div className="ch-bubble">
                      <p><Rich text={msg.content} /></p>

                      {msg.dbReport && (
                        <div className="ch-db-report-card">
                          <div style={{ color: '#2ed573', fontWeight: '700', marginBottom: '4px' }}>⚡ {msg.dbReport.title}</div>
                          <div className="ch-db-report-grid">
                            {msg.dbReport.stats.map((s, i) => (
                              <div key={i} className="ch-db-stat">
                                <div className="ch-db-stat-title">{s.label}</div>
                                <div className="ch-db-stat-val">{s.val}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {msg.table && (
                        <div style={{ overflowX: 'auto', marginTop: 6 }}>
                          <table className="ch-diff-table" style={{ fontSize: 11 }}>
                            <thead>
                              <tr>
                                {msg.table.columns.map((c) => (
                                  <th key={c} className="ch-diff-label" style={{ textAlign: 'left' }}>{c.replace('.', ' · ')}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {msg.table.rows.map((r, i) => (
                                <tr key={i}>
                                  {msg.table.columns.map((c) => (
                                    <td key={c} style={{ padding: '2px 6px', whiteSpace: 'nowrap' }}>
                                      {r[c] === null || r[c] === undefined ? '—' : String(r[c]).slice(0, 28)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {ids.map((id) => (proposals[id] ? renderCard(proposals[id]) : null))}

                      {msg.triggers && msg.triggers.length > 0 && (
                        <div className="ch-badge-list">
                          {msg.triggers.map((trig, i) => (
                            <span key={i} className="ch-badge">⚡ {trig}</span>
                          ))}
                        </div>
                      )}

                      <span className="ch-time">
                        {msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Now'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
            {isLoading && (
              <div className="ch-msg-row ai">
                <div className="ch-bubble ch-typing-bubble" title="AI Copilot is thinking...">
                  <span className="ch-typing-dot"></span>
                  <span className="ch-typing-dot"></span>
                  <span className="ch-typing-dot"></span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="ch-input-row">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask Copilot (e.g. Check DB, Update PRT-045 markup to 55%...)"
              disabled={isLoading}
            />
            <button className="ch-send-btn" onClick={() => sendCommand()} disabled={!input.trim() || isLoading}>
              Run
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminCopilot;
