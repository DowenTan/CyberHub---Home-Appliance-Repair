const STORAGE_KEY = 'cyberhub_chat_notification_prefs';

export const NOTIFICATION_POSITIONS = [
  { id: 'top-right', label: 'Top Right' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-left', label: 'Top Left' },
  { id: 'bottom-right', label: 'Bottom Right' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-left', label: 'Bottom Left' },
];

export const NOTIFICATION_SOUNDS = [
  { id: 'chime', label: 'Soft Chime' },
  { id: 'pop', label: 'Bubble Pop' },
  { id: 'bell', label: 'Service Bell' },
  { id: 'ping', label: 'Digital Ping' },
  { id: 'none', label: 'Mute (No Sound)' },
];

const DEFAULT_PREFS = {
  enabled: true,
  position: 'bottom-right',
  sound: 'chime',
};

export function getChatNotificationPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    return {
      enabled: parsed.enabled !== false,
      position: NOTIFICATION_POSITIONS.some((p) => p.id === parsed.position) ? parsed.position : DEFAULT_PREFS.position,
      sound: NOTIFICATION_SOUNDS.some((s) => s.id === parsed.sound) ? parsed.sound : DEFAULT_PREFS.sound,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveChatNotificationPrefs(prefs) {
  const next = {
    enabled: prefs.enabled !== false,
    position: NOTIFICATION_POSITIONS.some((p) => p.id === prefs.position) ? prefs.position : DEFAULT_PREFS.position,
    sound: NOTIFICATION_SOUNDS.some((s) => s.id === prefs.sound) ? prefs.sound : DEFAULT_PREFS.sound,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('cyberhub-notification-prefs-changed', { detail: next }));
  } catch {}
  return next;
}

export function playNotificationSound(soundType = 'chime') {
  if (!soundType || soundType === 'none') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq, startOffset, duration, type = 'sine', peakGain = 0.14) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (soundType === 'chime') {
      playTone(587.33, 0, 0.22, 'sine', 0.14);
      playTone(880, 0.12, 0.32, 'sine', 0.14);
    } else if (soundType === 'pop') {
      playTone(440, 0, 0.09, 'triangle', 0.16);
      playTone(660, 0.06, 0.12, 'triangle', 0.12);
    } else if (soundType === 'bell') {
      playTone(1046.5, 0, 0.45, 'sine', 0.16);
      playTone(1567.98, 0.02, 0.35, 'sine', 0.08);
    } else if (soundType === 'ping') {
      playTone(1318.5, 0, 0.18, 'sine', 0.15);
    }
    setTimeout(() => { void ctx.close?.(); }, 800);
  } catch {}
}
