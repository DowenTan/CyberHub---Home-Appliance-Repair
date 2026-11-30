import { useState, useEffect } from 'react';
import { useAuthStore } from '../store/useAuthStore.js';
import { validatePersonName } from '../lib/nameValidation.js';
import { supabase, verifyCurrentPassword } from '../lib/supabaseClient.js';
import { apiFetch } from '../lib/api.js';
import { isSuperAdmin } from '../lib/adminPermissions.js';
import {
  getNavKeybinds,
  saveNavKeybinds,
  resetNavKeybinds,
  DEFAULT_KEYBINDS,
} from '../lib/navKeybinds.js';
import {
  getChatNotificationPrefs,
  saveChatNotificationPrefs,
  playNotificationSound,
  NOTIFICATION_POSITIONS,
  NOTIFICATION_SOUNDS,
} from '../lib/chatNotifications.js';
const Settings = () => {
  const { user, profile } = useAuthStore();
  const [notifPrefs, setNotifPrefs] = useState(getChatNotificationPrefs);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const role = profile?.roles?.join(', ').replaceAll('_', ' ') || '';
  useEffect(() => {
    setUsername(profile?.full_name || '');
    setEmail(user?.email || '');
  }, [profile?.full_name, user?.email]);
  const [saving, setSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const [statusMsg, setStatusMsg] = useState({ text: '', type: '' });

  // Navigation Keybindings State (1 to 7)
  const [navKeybinds, setNavKeybinds] = useState(getNavKeybinds);
  const [aiFlags, setAiFlags] = useState([]);
  const [aiFlagsLoading, setAiFlagsLoading] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin(profile)) return;
    setAiFlagsLoading(true);
    apiFetch('/api/admin/ai/flags')
      .then((res) => setAiFlags(Array.isArray(res?.flags) ? res.flags : []))
      .catch(() => setAiFlags([]))
      .finally(() => setAiFlagsLoading(false));
  }, [profile]);

  const handleToggleAiFlag = async (flagKey, nextEnabled) => {
    try {
      const res = await apiFetch(`/api/admin/ai/flags/${encodeURIComponent(flagKey)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res?.flag) {
        setAiFlags((prev) => prev.map((f) => (f.flag_key === flagKey ? res.flag : f)));
        showToast(`${flagKey} ${nextEnabled ? 'enabled' : 'disabled'}`);
      }
    } catch (err) {
      showToast(err?.message || `Failed to update ${flagKey}`, 'error');
    }
  };

  useEffect(() => {
    const handleUpdate = () => setNavKeybinds(getNavKeybinds());
    window.addEventListener('cyberhub:keybinds-updated', handleUpdate);
    return () => window.removeEventListener('cyberhub:keybinds-updated', handleUpdate);
  }, []);

  const handleKeybindChange = (id, newKey) => {
    const cleanKey = newKey.slice(-1); // Take latest single character
    const updated = navKeybinds.map((kb) => (kb.id === id ? { ...kb, key: cleanKey } : kb));
    setNavKeybinds(updated);

    const map = {};
    updated.forEach((kb) => {
      map[kb.id] = kb.key;
    });
    saveNavKeybinds(map);
    const target = updated.find((k) => k.id === id);
    showToast(`Keybind updated for ${target?.label} to '${cleanKey.toUpperCase() || 'none'}'`);
  };

  const handleResetKeybinds = () => {
    resetNavKeybinds();
    setNavKeybinds(DEFAULT_KEYBINDS.map((item) => ({ ...item, key: item.defaultKey })));
    showToast('Reset all navigation keybindings to defaults (1 to 7).');
  };

  const showToast = (text, type = 'success') => {
    setStatusMsg({ text, type });
    setTimeout(() => setStatusMsg({ text: '', type: '' }), 4000);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (saving || !user?.id) return;
    if (!username.trim() || !email.trim()) return showToast('Enter a name and email address.', 'error');
    const nameErr = validatePersonName(username);
    if (nameErr) return showToast(nameErr, 'error');
    setSaving(true);
    let savedName = false;
    try {
      if (username.trim() !== profile?.full_name) {
        const { data, error } = await supabase.from('profiles').update({ full_name: username.trim() })
          .eq('id', user.id).select('full_name').single();
        if (error) throw error;
        useAuthStore.setState({ profile: { ...profile, full_name: data.full_name } });
        savedName = true;
      }
      if (email.trim().toLowerCase() !== user.email.toLowerCase()) {
        const { error } = await supabase.auth.updateUser({ email: email.trim() });
        if (error) throw error;
        showToast('Email change requested. Check your mailbox to confirm.');
      } else {
        showToast('Profile saved.');
      }
    } catch (err) {
      showToast((savedName ? 'Name saved. ' : '') + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePassword = async (e) => {
    e.preventDefault();
    if (saving || !user) return;
    if (newPassword !== confirmPassword) return showToast('Passwords do not match.', 'error');
    setSaving(true);
    try {
      await verifyCurrentPassword(user, currentPassword);
      const { error } = await supabase.auth.updateUser({ password: newPassword, current_password: currentPassword });
      if (error) throw error;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Password updated.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
      <section className="settings-page">
        <div
          className="main-header-line"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '24px',
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 600 }}>User & Profile Settings</h1>
            <p style={{ margin: '4px 0 0 0', color: '#b8c4db', fontSize: '13px' }}>
              Manage your account and keyboard shortcuts.
            </p>
          </div>
          {statusMsg.text && (
            <div className={`settings-toast ${statusMsg.type}`} style={{ animation: 'fadeIn 0.2s ease-out' }}>
              {statusMsg.type === 'error' ? '⚠️ ' : '✓ '}
              {statusMsg.text}
            </div>
          )}
        </div>

        {/* Two Column Grid: Profile Settings & Password Change */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '20px', marginBottom: '24px' }}>
          {/* Card 1: Profile & Frame Selection */}
          <form
            className="ch-card stack-list"
            onSubmit={handleSaveProfile}
            style={{ background: '#01081f', borderRadius: '12px', padding: '20px', border: '1px solid rgba(255, 115, 0, 0.2)' }}
          >
            <h3 style={{ margin: '0 0 12px 0', fontSize: '16px', color: '#ff7300' }}>Profile</h3>

            <div>
              <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px' }}>Full name</label>
              <input
                type="text"
                className="ch-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                style={{ marginTop: '6px' }}
              />
            </div>

            <div>
              <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px' }}>Email Address</label>
              <input
                type="email"
                className="ch-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ marginTop: '6px' }}
              />
            </div>

            <div>
              <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px' }}>Role / Designation</label>
              <input
                type="text"
                className="ch-input"
                value={role}
                readOnly
                style={{ marginTop: '6px' }}
              />
            </div>

            <button type="submit" disabled={saving} className="btn-primary" style={{ marginTop: '8px' }}>
              Save
            </button>
          </form>

          {/* Card 2: Security & Password Update */}
          <form
            className="ch-card stack-list"
            onSubmit={handleSavePassword}
            style={{ background: '#01081f', borderRadius: '12px', padding: '20px', border: '1px solid rgba(255, 115, 0, 0.2)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', color: '#ff7300' }}>Authentication & Security</h3>
              <button
                type="button"
                className="btn-small outline"
                onClick={() => setShowPasswords((p) => !p)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                {showPasswords ? (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                    <span>Show</span>
                  </>
                )}
              </button>
            </div>

            <div>
              <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px' }}>
                Current Password
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                className="ch-input"
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                style={{ marginTop: '6px' }}
              />
            </div>

            <div>
              <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px' }}>New Password</label>
              <input
                type={showPasswords ? 'text' : 'password'}
                className="ch-input"
                placeholder="Minimum 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{ marginTop: '6px' }}
              />
            </div>

            <div>
              <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px' }}>Confirm New Password</label>
              <input
                type={showPasswords ? 'text' : 'password'}
                className="ch-input"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={{ marginTop: '6px' }}
              />
            </div>

            <button type="submit" disabled={saving} className="btn-primary" style={{ marginTop: '8px' }}>
              Update Password
            </button>

          </form>

          {/* Navigation Keyboard Shortcuts (Keybinds 1 to 7) */}
          {/* Card 3: Chat Notifications & Sound Preferences */}
          <div
            className="ch-card"
            style={{
              marginBottom: '24px',
              background: 'linear-gradient(135deg, #051340, #01081f)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              borderRadius: '12px',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', color: '#38bdf8', fontWeight: 700 }}>
                  Chat Notifications & Sound
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: '#94a3b8' }}>
                  Configure where incoming message popups appear and which sound plays when a technician or customer sends a message.
                </p>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', color: '#e2e8f0' }}>
                <input
                  type="checkbox"
                  checked={notifPrefs.enabled}
                  onChange={(e) => {
                    const updated = saveChatNotificationPrefs({ ...notifPrefs, enabled: e.target.checked });
                    setNotifPrefs(updated);
                  }}
                />
                <span>Enable Chat Notifications</span>
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
              <div>
                <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                  Notification Location
                </label>
                <select
                  className="ch-input"
                  value={notifPrefs.position}
                  onChange={(e) => {
                    const updated = saveChatNotificationPrefs({ ...notifPrefs, position: e.target.value });
                    setNotifPrefs(updated);
                  }}
                >
                  {NOTIFICATION_POSITIONS.map((pos) => (
                    <option key={pos.id} value={pos.id}>{pos.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="kpi-label" style={{ color: '#b8c4db', fontSize: '12px', display: 'block', marginBottom: '6px' }}>
                  Notification Sound
                </label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <select
                    className="ch-input"
                    value={notifPrefs.sound}
                    onChange={(e) => {
                      const updated = saveChatNotificationPrefs({ ...notifPrefs, sound: e.target.value });
                      setNotifPrefs(updated);
                    }}
                    style={{ flex: 1 }}
                  >
                    {NOTIFICATION_SOUNDS.map((snd) => (
                      <option key={snd.id} value={snd.id}>{snd.label}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn-small outline"
                    onClick={() => playNotificationSound(notifPrefs.sound)}
                    disabled={notifPrefs.sound === 'none'}
                    style={{ color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.4)' }}
                  >
                    Test Sound
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div
            className="ch-card"
            style={{
              marginBottom: '24px',
              background: 'linear-gradient(135deg, #051340, #01081f)',
              border: '1px solid rgba(255, 115, 0, 0.35)',
              borderRadius: '12px',
              padding: '24px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '20px' }}>⌨️</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '18px', color: '#ff7300', fontWeight: 700 }}>
                    Navigation Keybindings (Quick Jump 1 to 7)
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: '#94a3b8' }}>
                    Press keys 1 to 7 anywhere outside text fields to switch screens instantly. Key 7 opens User Settings.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="btn-small outline"
                onClick={handleResetKeybinds}
                title="Reset all navigation keybindings to defaults (1 to 7)"
                style={{ color: '#ff7300', borderColor: 'rgba(255, 115, 0, 0.4)' }}
              >
                Reset to Defaults (1 - 7)
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: '12px',
                marginTop: '16px',
              }}
            >
              {navKeybinds.map((kb) => (
                <div
                  key={kb.id}
                  style={{
                    background: '#040d2d',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '8px',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    transition: 'border-color 0.15s ease',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {kb.label}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace' }}>
                      {kb.path}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>Key:</span>
                    <input
                      type="text"
                      maxLength={2}
                      value={kb.key}
                      onChange={(e) => handleKeybindChange(kb.id, e.target.value)}
                      title={`Shortcut key for ${kb.label}. Press a key to rebind.`}
                      style={{
                        width: '42px',
                        height: '34px',
                        textAlign: 'center',
                        fontSize: '14px',
                        fontWeight: 700,
                        color: '#ff7300',
                        background: '#01081f',
                        border: '1.5px solid rgba(255, 115, 0, 0.45)',
                        borderRadius: '6px',
                        textTransform: 'uppercase',
                        fontFamily: 'monospace',
                        boxShadow: '0 0 8px rgba(255, 115, 0, 0.15)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {isSuperAdmin(profile) && (
          <div className="ch-card" style={{ marginTop: '20px', padding: '18px' }}>
            <h3 style={{ margin: '0 0 6px 0', fontSize: '15px', color: '#38bdf8' }}>
              AI Platform Feature Flags (Superadmin)
            </h3>
            <p style={{ margin: '0 0 12px 0', fontSize: '12px', color: '#94a3b8' }}>
              Toggle AI capabilities without redeploying. Persisted to database.
            </p>
            {aiFlagsLoading ? (
              <div style={{ fontSize: '12px', color: '#94a3b8' }}>Loading feature flags...</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                {aiFlags.map((flag) => (
                  <label
                    key={flag.flag_key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: 'rgba(15, 23, 42, 0.55)',
                      border: '1px solid rgba(56, 189, 248, 0.2)',
                      cursor: 'pointer',
                    }}
                  >
                    <div>
                      <div className="mono" style={{ fontSize: '12px', fontWeight: 700, color: '#f8fafc' }}>
                        {flag.flag_key}
                      </div>
                      <div style={{ fontSize: '11px', color: '#94a3b8' }}>{flag.description}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(flag.enabled)}
                      onChange={(e) => void handleToggleAiFlag(flag.flag_key, e.target.checked)}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

  );
};

export default Settings;
