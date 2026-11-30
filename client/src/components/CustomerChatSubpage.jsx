import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useDashboardStore } from '../store/useDashboardStore.js';

import { chatTime, chatReadTime, useChatInbox, useSharedChat } from '../hooks/useSharedChat.js';
import ChatAttachmentMenu from './ChatAttachmentMenu.jsx';
import ChatCopilotBanner, { useChatCopilotCommand } from './ChatCopilotBanner.jsx';
import DocumentPreviewModal from './DocumentPreviewModal.jsx';
import ChatAssistStrip from './ChatAssistStrip.jsx';
import { usePresenceStore } from '../store/usePresenceStore.js';
import { getRoleAvatarStyle } from '../lib/avatarRoleBorder.js';
import RoleAvatarBadge from './RoleAvatarBadge.jsx';

const QUICK_CUSTOMER_TEMPLATES = [
  'Technician is en route to your location (ETA ~15 mins).',
  'Your diagnostic inspection report and quotation are ready for review.',
  'Please confirm gate security pass registration for our service van.',
  'Service work has been completed. Please rate your technician.',
  'Your 90-day parts and labor warranty certificate has been generated.',
];

export default function CustomerChatSubpage() {
  const orders = useDashboardStore((state) => state.orders);
  const customers = useDashboardStore((state) => state.customers);
  const isOnline = usePresenceStore((state) => state.isOnline);
  usePresenceStore((state) => state.onlineUserIds);
  usePresenceStore((state) => state.onlineEmails);
  const { threads, error: inboxError } = useChatInbox();
  const [selected, setSelected] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [previewDoc, setPreviewDoc] = useState(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const customerList = useMemo(() => {
    const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
    const records = new Map();
    function entry(threadId) {
      if (!records.has(threadId)) records.set(threadId, { threadId, orders: [] });
      return records.get(threadId);
    }
    for (const summary of threads) {
      if (/^(client|order):/.test(summary.thread_id)) entry(summary.thread_id).summary = summary;
    }
    for (const customer of customers) {
      const id = [customer.user_id, customer.raw_id, customer.id].find((value) => uuid.test(value));
      if (id) entry(`client:${id.toLowerCase()}`).customer = customer;
    }
    for (const order of orders) {
      if (uuid.test(order.customer_id)) entry(`client:${order.customer_id.toLowerCase()}`).orders.push(order);
      records.get(`order:${order.id}`)?.orders.push(order);
    }
    const search = searchQuery.trim().toLowerCase();
    return [...records.values()].filter((item) => {
      const completed = item.orders.some((o) => o.status === 'COMPLETED');
      const active = !item.orders.length || item.orders.some((o) => !['COMPLETED', 'CANCELLED'].includes(o.status));
      if (statusFilter === 'completed' && !completed || statusFilter === 'active' && !active) return false;
      return !search || [item.threadId, item.summary?.participant_name, item.customer?.name, item.customer?.phone,
        ...item.orders.flatMap((o) => [o.id, o.customer, o.phone, o.appliance])].some((v) => String(v || '').toLowerCase().includes(search));
    }).map(({ threadId, customer, orders: linkedOrders, summary }) => {
      const order = linkedOrders[0];
      const legacy = threadId.startsWith('order:');
      return {
        threadId,
        customerName: customer?.name || summary?.participant_name || order?.customer || (legacy ? threadId.slice(6) : `Customer ${threadId.slice(7, 15)}`),
        description: legacy ? `Order history / ${threadId.slice(6)}` : ['Mobile app', ...linkedOrders.map((o) => o.id)].join(' / '),
        location: customer?.city || order?.location || '', orderStatus: order?.status || '',
        lastMessage: summary?.last_message || '', lastTime: chatTime(summary?.last_message_time),
      };
    });
  }, [orders, customers, threads, statusFilter, searchQuery]);
  const activeCustomer = customerList.find((entry) => entry.threadId === selected) || customerList[0];
  useEffect(() => {
    if (activeCustomer && !selected) setSelected(activeCustomer.threadId);
  }, [activeCustomer, selected]);
  const chat = useSharedChat(activeCustomer?.threadId);
  const copilot = useChatCopilotCommand({ threadId: activeCustomer?.threadId, participantName: activeCustomer?.customerName });
  const { draft: inputText, setDraft: setInputText } = chat;
  const activeThread = chat.messages;
  const handleSend = () => {
    if (copilot.isSuperAdmin && inputText.trim().startsWith('/')) {
      const cmd = inputText;
      setInputText('');
      void copilot.runSlashCommand(cmd);
      return;
    }
    void chat.send();
  };
  useEffect(() => { messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' }); }, [activeThread]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div
      className="customer-chat-subpage"
      style={{
        display: 'grid',
        gridTemplateColumns: '320px 1fr',
        height: 'calc(100vh - 125px)',
        background: '#020718',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '8px',
        overflow: 'hidden',
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.7)',
      }}
    >
      {/* Left Sidebar: Customer List */}
      <div
        style={{
          borderRight: '1px solid rgba(255, 255, 255, 0.08)',
          background: 'rgba(5, 19, 64, 0.4)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Sidebar Header & Search */}
        <div style={{ padding: '12px 14px', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#fff', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Customer Inquiries ({customerList.length})
            </span>
            <span
              style={{
                fontSize: '10px',
                padding: '2px 6px',
                borderRadius: '4px',
                background: 'rgba(46, 213, 115, 0.15)',
                color: '#2ed573',
                fontWeight: 600,
              }}
            >
              Shared inbox
            </span>
          </div>

          <div style={{ position: 'relative', marginBottom: '8px' }}>
            <input
              type="text"
              className="ch-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer, #ORD, phone..."
              style={{ fontSize: '11.5px', padding: '6px 10px 6px 28px', height: '32px', width: '100%' }}
            />
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#9ca3af"
              strokeWidth="2"
              style={{ position: 'absolute', left: '9px', top: '9px' }}
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </div>

          {/* Filter Chips */}
          <div style={{ display: 'flex', gap: '4px' }}>
            {['all', 'active', 'completed'].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                style={{
                  flex: 1,
                  fontSize: '10.5px',
                  padding: '3px 6px',
                  borderRadius: '4px',
                  border: '1px solid',
                  borderColor: statusFilter === f ? '#ff7300' : 'rgba(255, 255, 255, 0.08)',
                  background: statusFilter === f ? 'rgba(255, 115, 0, 0.15)' : 'transparent',
                  color: statusFilter === f ? '#ff7300' : '#9ca3af',
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                  fontWeight: 600,
                }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {inboxError && <p role="alert">{inboxError.message}</p>}
        {/* Customer Threads List */}
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {customerList.map((c) => {
            const isSelected = c.threadId === activeCustomer?.threadId;
            return (
              <div
                key={c.threadId}
                onClick={() => setSelected(c.threadId)}
                style={{
                  padding: '10px 14px',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                  cursor: 'pointer',
                  background: isSelected ? 'rgba(255, 115, 0, 0.1)' : 'transparent',
                  borderLeft: isSelected ? '3px solid #ff7300' : '3px solid transparent',
                  transition: 'background 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                  <strong style={{ fontSize: '12.5px', color: isSelected ? '#ff7300' : '#fff', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: isOnline({ userId: c.threadId?.replace('client:', '') }) ? '#2ed573' : '#64748b',
                        display: 'inline-block',
                      }}
                    />
                    {c.customerName}
                  </strong>
                  <span style={{ fontSize: '10px', color: '#9ca3af' }}>{c.lastTime}</span>
                </div>

                <div style={{ fontSize: '11px', color: '#38bdf8', marginBottom: '2px' }}>
                  {c.description}
                </div>

                <div
                  style={{
                    fontSize: '11px',
                    color: '#9ca3af',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {c.lastMessage}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Main Chat Window */}
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#030b21' }}>
        {activeCustomer ? (
          <>
            {/* Chat Header */}
            <div
              style={{
                padding: '12px 18px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                background: 'rgba(5, 19, 64, 0.7)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: 'rgba(46, 213, 115, 0.15)',
                    ...getRoleAvatarStyle('customer'),
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#2ed573',
                    fontWeight: 700,
                    fontSize: '14px',
                    position: 'relative',
                  }}
                >
                  {activeCustomer.customerName.charAt(0)}
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 0,
                      right: 0,
                      width: '9px',
                      height: '9px',
                      borderRadius: '50%',
                      background: isOnline({ userId: activeCustomer.threadId?.replace('client:', '') }) ? '#2ed573' : '#64748b',
                      border: '1.5px solid #051340',
                    }}
                  />
                  <RoleAvatarBadge role="customer" size={14} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h3 style={{ margin: 0, fontSize: '14px', color: '#fff', fontWeight: 600 }}>
                      {activeCustomer.customerName}
                    </h3>
                    <span
                      style={{
                        fontSize: '9.5px',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        background: 'rgba(46, 213, 115, 0.15)',
                        border: '1px solid #2ed573',
                        color: '#2ed573',
                        fontWeight: 600,
                      }}
                    >
                      Support chat
                    </span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#9ca3af', marginTop: '2px' }}>
                    {activeCustomer.description}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11px', color: '#cbd5e1' }}>{activeCustomer.location}</span>
                <span className={`status-pill ${activeCustomer.orderStatus.toLowerCase()}`}>
                  {activeCustomer.orderStatus}
                </span>
              </div>
            </div>

            {/* Messages Scroll View */}
            <div style={{ flex: 1, padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {activeThread.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#9ca3af', margin: 'auto', fontSize: '12px' }}>
                  No messages yet. Send a message to start the conversation.
                </div>
              ) : (
                activeThread.map((msg) => {
                  if (msg.sender_role === 'system') {
                    return (
                      <div key={msg.id} style={{ textAlign: 'center', margin: '6px 0' }}>
                        <span
                          style={{
                            fontSize: '10.5px',
                            color: '#9ca3af',
                            background: 'rgba(255, 255, 255, 0.04)',
                            border: '1px solid rgba(255, 255, 255, 0.08)',
                            padding: '3px 10px',
                            borderRadius: '12px',
                          }}
                        >
                          {msg.text}
                        </span>
                      </div>
                    );
                  }

                  const isAgent = !['customer', 'technician'].includes(msg.sender_role);
                  return (
                    <div
                      key={msg.id}
                      style={{
                        alignSelf: isAgent ? 'flex-end' : 'flex-start',
                        maxWidth: '75%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: isAgent ? 'flex-end' : 'flex-start',
                      }}
                    >
                      <div style={{ fontSize: '10px', color: '#9ca3af', marginBottom: '2px', padding: '0 4px' }}>
                        {msg.sender_name} · {chatTime(msg.created_at)}
                      </div>
                      <div
                        style={{
                          padding: '10px 14px',
                          borderRadius: isAgent ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                          background: isAgent ? '#ff7300' : 'rgba(255, 255, 255, 0.07)',
                          color: isAgent ? '#fff' : '#f1f5f9',
                          fontSize: '12.5px',
                          lineHeight: 1.45,
                          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                        }}
                      >
                        {msg.attachment_url && /^https:\/\//i.test(msg.attachment_url) && (
                          <div style={{ marginBottom: msg.message_type === 'photo' && msg.text?.trim() ? '6px' : 0 }}>
                            {msg.message_type === 'photo' || msg.message_type === 'gif' ? (
                              <img
                                src={msg.attachment_url}
                                alt="Attachment"
                                onClick={() => setPreviewDoc({ name: msg.text || 'Image', url: msg.attachment_url, type: 'image' })}
                                title="Click to preview & zoom"
                                style={{ maxWidth: '100%', maxHeight: '200px', borderRadius: '8px', display: 'block', cursor: 'pointer' }}
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPreviewDoc({ name: msg.text || 'Document', url: msg.attachment_url, type: 'document' })}
                                style={{
                                  background: 'rgba(0, 0, 0, 0.25)',
                                  border: '1px solid rgba(255, 255, 255, 0.25)',
                                  borderRadius: '6px',
                                  padding: '5px 10px',
                                  color: '#e0f2fe',
                                  textDecoration: 'underline',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                📄 {msg.text || 'Open document'}
                              </button>
                            )}
                          </div>
                        )}
                        {editingMsgId === msg.id ? (
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '4px' }}>
                            <input
                              type="text"
                              className="ch-input"
                              value={editingMsgText}
                              onChange={(e) => setEditingMsgText(e.target.value)}
                              style={{ fontSize: '12px', padding: '4px 8px', minWidth: '170px', color: '#fff' }}
                              autoFocus
                            />
                            <button
                              type="button"
                              className="btn-small primary"
                              onClick={async () => {
                                if (editingMsgText.trim()) {
                                  await chat.editMessage(msg.id, editingMsgText);
                                }
                                setEditingMsgId(null);
                              }}
                            >
                              Save
                            </button>
                            <button type="button" className="btn-small outline" onClick={() => setEditingMsgId(null)}>
                              Cancel
                            </button>
                          </div>
                        ) : (
                          (!msg.attachment_url || msg.message_type === 'photo') && msg.text
                        )}
                      </div>
                      {isAgent && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px', padding: '0 4px' }}>
                          <span style={{ fontSize: '10px', color: msg.is_read ? '#38bdf8' : '#94a3b8' }}>
                            {msg.is_read ? `✓✓ Read at ${chatReadTime(msg.read_at || msg.created_at)}` : '✓✓ Delivered'}
                          </span>
                          <button
                            type="button"
                            title="Edit message"
                            aria-label="Edit message"
                            onClick={() => {
                              setEditingMsgId(msg.id);
                              setEditingMsgText(msg.text || '');
                            }}
                            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '11px', padding: 0 }}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            title="Delete message"
                            aria-label="Delete message"
                            onClick={() => void chat.deleteMessage(msg.id)}
                            style={{ background: 'transparent', border: 'none', color: '#ff6b81', cursor: 'pointer', fontSize: '11px', padding: 0 }}
                          >
                            🗑
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {chat.error && <p role="alert">{chat.error}</p>}
            {/* Quick Template Chips */}
            <div
              style={{
                padding: '6px 16px',
                borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                background: 'rgba(0, 0, 0, 0.2)',
                display: 'flex',
                gap: '6px',
                overflowX: 'auto',
              }}
            >
              {QUICK_CUSTOMER_TEMPLATES.map((tpl, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setInputText(tpl);
                    inputRef.current?.focus();
                  }}
                  style={{
                    fontSize: '11px',
                    padding: '4px 10px',
                    background: 'rgba(255, 255, 255, 0.04)',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    color: '#cbd5e1',
                    borderRadius: '12px',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tpl}
                </button>
              ))}
            </div>

            <ChatCopilotBanner
              result={copilot.copilotResult}
              running={copilot.copilotRunning}
              onApply={copilot.applyProposal}
              onRedo={copilot.runSlashCommand}
              onDismiss={copilot.clearCopilotResult}
            />

            <ChatAssistStrip
              threadId={activeCustomer?.threadId}
              messages={chat.messages}
              onApplyDraft={(draft) => setInputText(draft)}
              onOpenOrder={(act) => window.dispatchEvent(new CustomEvent('cyberhub:ask-copilot', { detail: { prompt: `Create order for ${act.appliance}: ${act.issue}` } }))}
              onAskCopilot={(prompt) => window.dispatchEvent(new CustomEvent('cyberhub:ask-copilot', { detail: { prompt } }))}
            />

            {/* Message Input Box */}
            <div
              style={{
                padding: '12px 16px',
                borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                background: 'rgba(5, 19, 64, 0.5)',
                display: 'flex',
                gap: '10px',
                alignItems: 'center',
              }}
            >
              <ChatAttachmentMenu
                onAttach={chat.send}
                onInsertEmoji={(emoji) => setInputText(`${inputText}${emoji}`)}
                threadId={activeCustomer?.threadId}
              />
              <input
                ref={inputRef}
                type="text"
                className="ch-input"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={copilot.isSuperAdmin
                  ? `Reply to ${activeCustomer.customerName} or type /command for Copilot...`
                  : `Reply to ${activeCustomer.customerName}...`}
                style={{ flex: 1, fontSize: '12.5px', padding: '10px 14px', height: '42px' }}
              />

              <button
                type="button"
                className="ch-btn ch-btn-primary"
                onClick={handleSend}
                disabled={!inputText.trim() || chat.sending}
                style={{
                  height: '42px',
                  padding: '0 18px',
                  fontSize: '12.5px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: '#ff7300',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                }}
              >
                <span>Send</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>
          </>
        ) : (
          <div style={{ margin: 'auto', textAlign: 'center', color: '#9ca3af' }}>
            Select a customer conversation from the left to start chatting.
          </div>
        )}
      </div>
      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
