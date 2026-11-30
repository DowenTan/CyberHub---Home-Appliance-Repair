import { create } from 'zustand';
import { apiFetch } from '../lib/api.js';

export const usePresenceStore = create((set, get) => ({
  onlineUserIds: [],
  onlineEmails: [],
  onlineTechCodes: [],

  fetchPresence: async (accessToken) => {
    if (!accessToken) return;
    try {
      const res = await apiFetch('/api/auth/presence', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      set({
        onlineUserIds: Array.isArray(res?.online_user_ids) ? res.online_user_ids : [],
        onlineEmails: Array.isArray(res?.online_emails) ? res.online_emails.map((e) => String(e).toLowerCase()) : [],
        onlineTechCodes: Array.isArray(res?.online_tech_codes) ? res.online_tech_codes.map((c) => String(c).toUpperCase()) : [],
      });
    } catch {}
  },

  sendHeartbeat: async (accessToken, offline = false) => {
    if (!accessToken) return;
    try {
      await apiFetch('/api/auth/heartbeat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ offline }),
      });
    } catch {}
  },

  isOnline: ({ userId, email, code } = {}) => {
    const { onlineUserIds, onlineEmails, onlineTechCodes } = get();
    if (userId && onlineUserIds.includes(String(userId))) return true;
    if (email && onlineEmails.includes(String(email).trim().toLowerCase())) return true;
    if (code && onlineTechCodes.includes(String(code).trim().toUpperCase())) return true;
    return false;
  },
}));
