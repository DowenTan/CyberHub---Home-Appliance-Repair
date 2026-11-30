/**
 * Client-side validator for declarative `a2ui.v1` UI payloads (F6).
 * Mirrors `backend/ai/a2ui.py`: ignores unknown components, strips HTML/scripts,
 * and allows only allow-listed HTTPS URLs or safe relative paths.
 */

export const ALLOWED_A2UI_TYPES = new Set([
  'text',
  'key_value_list',
  'table',
  'stat_cards',
  'badge',
  'chart',
  'timeline',
  'citation_list',
  'form',
  'choice_chips',
  'action_button',
  'confirm_card',
  'tabs',
]);

export const ALLOWED_A2UI_INTENTS = new Set([
  'open_technician_form',
  'open_order',
  'approve_change',
  'undo_change',
  'send_reply_draft',
  'run_report',
]);

const ALLOWED_HTTPS_HOSTS = ['cyberhub.my', 'supabase.co'];

export function isSafeA2UIUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_HTTPS_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function sanitizeText(val) {
  return String(val ?? '')
    .replace(/<\s*\/?\s*(script|iframe|object|embed|style|svg)[^>]*>/gi, '')
    .replace(/on\w+\s*=/gi, '');
}

export function validateA2UIPayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.version && raw.version !== 'a2ui.v1') return null;
  const components = Array.isArray(raw.components) ? raw.components : [];
  const cleanComponents = components
    .filter((c) => c && typeof c === 'object' && ALLOWED_A2UI_TYPES.has(c.type))
    .map((c) => ({
      ...c,
      title: c.title ? sanitizeText(c.title) : undefined,
      text: c.text ? sanitizeText(c.text) : undefined,
      url: c.url && isSafeA2UIUrl(c.url) ? c.url.trim() : undefined,
      action:
        c.action && ALLOWED_A2UI_INTENTS.has(c.action.intent)
          ? {
              intent: c.action.intent,
              label: sanitizeText(c.action.label || 'Run'),
              payload: c.action.payload && typeof c.action.payload === 'object' ? c.action.payload : {},
            }
          : undefined,
    }));
  return {
    version: 'a2ui.v1',
    surface_id: sanitizeText(raw.surface_id || 'copilot'),
    components: cleanComponents,
  };
}
