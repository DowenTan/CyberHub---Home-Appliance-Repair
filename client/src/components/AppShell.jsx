import { useState, useEffect, useRef } from 'react';
import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom';
import { useDashboardStore } from '../store/useDashboardStore.js';
import { useAuthStore } from '../store/useAuthStore.js';
import { useTechChatStore } from '../store/useTechChatStore.js';
import { getNavKeybinds } from '../lib/navKeybinds.js';
import TechnicianChatModal from './TechnicianChatModal.jsx';
import { useChatInbox, chatTime } from '../hooks/useSharedChat.js';
import Customer360Card from './Customer360Card.jsx';
import FieldServiceReportsModal from './FieldServiceReportsModal.jsx';
import ChatNotificationCenter from './ChatNotificationCenter.jsx';
import { usePresenceStore } from '../store/usePresenceStore.js';
import { getRoleAvatarStyle } from '../lib/avatarRoleBorder.js';
import RoleAvatarBadge from './RoleAvatarBadge.jsx';
import { canAccessRoute, isNormalAdmin, isSuperAdmin } from '../lib/adminPermissions.js';

const NAV_ITEMS = [
  {
    path: '/',
    label: 'Command Center',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7m0-18H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7m0-18v18" />
      </svg>
    ),
  },
  {
    path: '/smart-orders',
    label: 'Smart Orders',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    ),
  },
  {
    path: '/technicians',
    label: 'Technicians',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    path: '/customers',
    label: 'Customers',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
  },
  {
    path: '/admins',
    label: 'Admins',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
  {
    path: '/logs',
    label: 'Logs',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <polyline points="10 9 9 9 8 9" />
      </svg>
    ),
  },
  {
    path: '/chats',
    label: 'Chats',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    ),
  },
  {
    path: '/ai-diagnostics',
    label: 'AI Diagnostics',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="4" width="16" height="16" rx="2" ry="2" />
        <rect x="9" y="9" width="6" height="6" />
        <line x1="9" y1="1" x2="9" y2="4" />
        <line x1="15" y1="1" x2="15" y2="4" />
        <line x1="9" y1="20" x2="9" y2="23" />
        <line x1="15" y1="20" x2="15" y2="23" />
        <line x1="20" y1="9" x2="23" y2="9" />
        <line x1="20" y1="14" x2="23" y2="14" />
        <line x1="1" y1="9" x2="4" y2="9" />
        <line x1="1" y1="14" x2="4" y2="14" />
      </svg>
    ),
  },
  {
    path: '/service-analytics',
    label: 'Service Analytics',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
        <path d="M22 12A10 10 0 0 0 12 2v10z" />
      </svg>
    ),
  },
  {
    path: '/price-settings',
    label: 'Price Settings',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
  },
];

export default function AppShell() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);
  const role = profile?.roles?.[0];
  const signOut = useAuthStore((state) => state.signOut);
  const userProfile = useDashboardStore((state) => state.userProfile);
  const selected = useDashboardStore((state) => state.selectedRecord);
  const selectedData = useDashboardStore((state) => {
    if (!selected) return null;
    const { type, data } = selected;
    if (type === 'order') return state.orders.find((row) => row.id === data.id);
    if (type === 'part') return state.spareParts.find((row) => row.sku === data.sku);
    if (type === 'technician') return state.technicians.find((row) => row.code === data.code);
    return data;
  });
  const selectedRecord = selectedData ? { type: selected.type, data: selectedData } : null;
  const clearSelectedRecord = useDashboardStore((state) => state.clearSelectedRecord);
  const deleteOrder = useDashboardStore((state) => state.deleteOrder);
  const deleteTechnician = useDashboardStore((state) => state.deleteTechnician);
  const deleteSparePart = useDashboardStore((state) => state.deleteSparePart);
  const openChatWithTech = useTechChatStore((state) => state.openChatWithTech);
  const orders = useDashboardStore((state) => state.orders);
  const technicians = useDashboardStore((state) => state.technicians);
  const hasChatInboxAccess = isSuperAdmin(profile) || isNormalAdmin(profile);
  const { threads, error: inboxError } = useChatInbox(hasChatInboxAccess);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  async function removeRecord() {
    if (!selectedRecord || removing) return;
    const { type, data } = selectedRecord;
    const id = type === 'technician' ? data.code : type === 'part' ? data.sku : data.id;
    if (!window.confirm(`Remove this ${type} (${id})?`)) return;
    setRemoving(true);
    setRemoveError('');
    try {
      await ({ technician: deleteTechnician, order: deleteOrder, part: deleteSparePart })[type](id);
      clearSelectedRecord();
    } catch (error) {
      setRemoveError(error.message || 'Could not remove this record.');
    } finally {
      setRemoving(false);
    }
  }

  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [supportExpanded, setSupportExpanded] = useState(false);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [orderReportModal, setOrderReportModal] = useState(null);

  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [rightProfileDropdownOpen, setRightProfileDropdownOpen] = useState(false);
  const profileDropdownRef = useRef(null);
  const rightProfileDropdownRef = useRef(null);

  // Global Navigation Keybinds (1 to 7)
  const [keybinds, setKeybinds] = useState(getNavKeybinds);

  useEffect(() => {
    const handleUpdate = () => setKeybinds(getNavKeybinds());
    window.addEventListener('cyberhub:keybinds-updated', handleUpdate);
    return () => window.removeEventListener('cyberhub:keybinds-updated', handleUpdate);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      // Don't intercept if user is typing in form inputs, textareas, selects, or editable content
      const activeEl = document.activeElement;
      const tagName = activeEl?.tagName?.toUpperCase();
      const isEditable =
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        activeEl?.isContentEditable;

      if (isEditable) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const pressedKey = e.key.toLowerCase();
      const match = keybinds.find((kb) => kb.key && kb.key.toLowerCase() === pressedKey);

      if (match && match.path) {
        e.preventDefault();
        navigate(match.path);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [keybinds, navigate]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target)) {
        setProfileDropdownOpen(false);
      }
      if (rightProfileDropdownRef.current && !rightProfileDropdownRef.current.contains(e.target)) {
        setRightProfileDropdownOpen(false);
      }
    };
    if (profileDropdownOpen || rightProfileDropdownOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [profileDropdownOpen, rightProfileDropdownOpen]);

  useEffect(() => {
    if (selected) {
      setRightCollapsed(false);
      setRemoveError('');
    }
  }, [selected]);

  const displayUsername =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    
    user?.email?.split('@')[0] ||
    'Account';

  const displayRole = profile?.is_super_admin
    ? 'Superadmin'
    : role
    ? role
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ')
    : 'Staff';

  const avatarUrl =
    userProfile?.avatarUrl ||
    '/logo1.png';

  const avatarFrame = userProfile?.avatarFrame || 'neon-orange';
  const sessionToken = useAuthStore((s) => s.session?.access_token);
  const sendHeartbeat = usePresenceStore((s) => s.sendHeartbeat);
  const fetchPresence = usePresenceStore((s) => s.fetchPresence);
  const isOnline = usePresenceStore((s) => s.isOnline);

  useEffect(() => {
    if (!sessionToken) return;
    void sendHeartbeat(sessionToken, false);
    void fetchPresence(sessionToken);
    const hbTimer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void sendHeartbeat(sessionToken, false);
      }
      void fetchPresence(sessionToken);
    }, 15000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void sendHeartbeat(sessionToken, false);
        void fetchPresence(sessionToken);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(hbTimer);
      document.removeEventListener('visibilitychange', onVis);
      void sendHeartbeat(sessionToken, true);
    };
  }, [sessionToken, sendHeartbeat, fetchPresence]);

  const handleLogout = async () => {
    try {
      await signOut('user_initiated');
      navigate('/login');
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  return (
    <div
      className={`app-container ch-app-shell ${leftCollapsed ? 'left-sidebar-collapsed' : ''} ${
        rightCollapsed ? 'right-sidebar-collapsed' : ''
      }`}
    >
      {/* 1. Left Sidebar Navigation */}
      <aside className="app-left ch-left-sidebar" aria-label="Main Navigation">
        <button
          type="button"
          className="close-menu"
          onClick={() => setLeftCollapsed(true)}
          title="Close Navigation Menu"
          aria-label="Close Navigation Menu"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <div className="app-logo ch-logo">
          <img
            src="/image/MainLogo.png"
            height="56px"
            alt="CyberHub Logo"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        </div>

        <ul className="nav-list ch-nav">
          {NAV_ITEMS.filter((item) => canAccessRoute(profile, item.path)).map((item) => {
            const kb = keybinds.find((k) => k.path === item.path);
            return (
              <li key={item.path} className="nav-list-item">
                <NavLink
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) => `nav-list-link ch-nav-link ${isActive ? 'active' : ''}`}
                >
                  {item.icon}
                  <span style={{ flex: 1 }}>{item.label}</span>
                  {kb?.key && (
                    <kbd
                      style={{
                        fontSize: '9.5px',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        
                        
                        color: '#94a3b8',
                        fontFamily: 'monospace',
                        fontWeight: 700,
                        marginLeft: 'auto',
                      }}
                      title={`Press '${kb.key}' to navigate`}
                    >
                      {kb.key.toUpperCase()}
                    </kbd>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>

        {/* User profile card at bottom of left sidebar: slightly moved up ch-sidebar-profile across all pages */}
        <div style={{ position: 'relative' }}>
          <div
            className="ch-sidebar-profile"
            title="Click avatar for account options"
            style={{
              margin: '14px 12px 26px 12px',
              cursor: 'pointer',
            }}
            onClick={() => setProfileDropdownOpen((prev) => !prev)}
          >
            <div
              className={`ch-avatar-wrapper frame-${avatarFrame} small`}
              title="Click for options"
            >
              <img
                src={avatarUrl}
                alt={displayUsername}
                className="ch-avatar-img"
                onError={(e) => {
                  e.currentTarget.src = 'https://ui-avatars.com/api/?name=SA&background=ff7300&color=fff';
                }}
              />
            </div>
            <div style={{ overflow: 'hidden' }}>
              <div
                style={{
                  fontWeight: 600,
                  fontSize: '13px',
                  color: '#fff',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                }}
              >
                {displayUsername}
              </div>
              <div style={{ fontSize: '11px', color: '#ff7300', fontWeight: 600 }}>{displayRole}</div>
            </div>
          </div>

          {/* Profile Dropdown Menu */}
          {profileDropdownOpen && (
            <div
              className="ch-user-profile-dropdown"
              ref={profileDropdownRef}
              style={{
                position: 'absolute',
                bottom: '100%',
                left: '12px',
                marginBottom: '8px',
                background: '#07112c',
                border: '1px solid rgba(255, 115, 0, 0.45)',
                borderRadius: '8px',
                boxShadow: '0 12px 32px rgba(0, 0, 0, 0.85), 0 0 16px rgba(255, 115, 0, 0.25)',
                zIndex: 2000,
                width: '210px',
                padding: '8px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ padding: '6px 8px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', marginBottom: '4px' }}>
                <div style={{ fontWeight: 700, fontSize: '13px', color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {displayUsername}
                </div>
                <div style={{ fontSize: '10.5px', color: '#ff7300', fontWeight: 600, textTransform: 'uppercase' }}>
                  {displayRole}
                </div>
              </div>
              <button
                type="button"
                className="ch-dropdown-item"
                onClick={(e) => {
                  e.stopPropagation();
                  setProfileDropdownOpen(false);
                  navigate('/settings');
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  background: 'transparent',
                  border: 'none',
                  borderRadius: '6px',
                  color: '#e5e7eb',
                  fontSize: '12px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: '100%',
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                <span style={{ flex: 1 }}>User Settings</span>
                {keybinds.find((k) => k.id === 'user-settings')?.key && (
                  <kbd
                    style={{
                      fontSize: '9.5px',
                      padding: '1px 5px',
                      
                      color: '#ff7300',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                    }}
                    title="Press shortcut key to open Settings"
                  >
                    {keybinds.find((k) => k.id === 'user-settings')?.key?.toUpperCase()}
                  </kbd>
                )}
              </button>
              <button
                type="button"
                className="ch-dropdown-item"
                onClick={(e) => {
                  e.stopPropagation();
                  setProfileDropdownOpen(false);
                  handleLogout();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  background: 'transparent',
                  border: 'none',
                  borderRadius: '6px',
                  color: '#ff4757',
                  fontSize: '12px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: '100%',
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                <span>Log Out</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* 2. Left Sticky Pull-Tab Button */}
      <button
        type="button"
        className="ch-sidebar-stick-btn ch-stick-left"
        onClick={() => setLeftCollapsed((c) => !c)}
        title={leftCollapsed ? 'Expand Navigation Sidebar' : 'Collapse Navigation Sidebar'}
        aria-label="Toggle Left Sidebar"
      >
        <svg className="icon-open" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        <svg className="icon-closed" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>

      {/* 3. Center Main Viewport */}
      <main className="app-main ch-main-viewport">
        <Outlet />
      </main>

      {/* 4. Right Sticky Pull-Tab Button */}
      <button
        type="button"
        className="ch-sidebar-stick-btn ch-stick-right"
        onClick={() => setRightCollapsed((c) => !c)}
        title={rightCollapsed ? 'Expand Activity & Alerts Panel' : 'Collapse Activity & Alerts Panel'}
        aria-label="Toggle Right Sidebar"
      >
        <svg className="icon-open" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="9 18 15 12 9 6" />
        </svg>
        <svg className="icon-closed" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 18 9 12 15 6" />
        </svg>
      </button>

      {/* 5. Right Activity & Dispatch Feed Sidebar */}
      <aside className={`app-right ${rightCollapsed ? 'closed' : ''}`} aria-label="Activity & Alerts">
        <button
          type="button"
          className="close-right"
          onClick={() => setRightCollapsed(true)}
          title="Close Activity Drawer"
          aria-label="Close Activity Drawer"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        {/* 5. Right Sidebar: Shows Authentic CyberHub Detail Inspector when a Smart Table row is clicked, else Activity Feed with Joined Profile Box */}
        {selectedRecord ? (
          <div className="app-right-record-inspector" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <span className="ai-badge" style={{ textTransform: 'uppercase', fontSize: '10.5px' }}>
                {selectedRecord.type === 'order' ? 'Order details' : selectedRecord.type === 'technician' ? 'Technician details' : 'Part details'}
              </span>
              <button
                type="button"
                className="close-btn"
                onClick={clearSelectedRecord}
                style={{ background: 'none', border: 'none', color: '#ff7300', cursor: 'pointer', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}
                title="Return to Feed"
              >
                ✕ Close
              </button>
            </div>

            {(() => {
              const { data, type } = selectedRecord;
              const isTech = type === 'technician';
              const isOrder = type === 'order';
              const assigned = isOrder && technicians.find((t) => t.code === (data.matchedTechCode || data.assignedTech));
              const money = (value) => value == null || value === '' ? null : `RM ${Number(value).toFixed(2)}`;
              const fields = isTech ? [
                ['Employee code', data.code], ['Email', data.email], ['Phone', data.phoneNumber || data.phone],
                ['Availability', data.status], ['Specialty', data.specialty], ['Coverage', data.zone],
                ['Certifications', data.certs], ['Completed jobs', data.completedJobs], ['Average rating', data.rating],
                ['Customer feedback', data.customerComment],
              ] : isOrder ? [
                ['Booking', data.id], ['Customer', data.customer], ['Appliance', data.appliance], ['Issue', data.issue],
                ['Service area', data.location], ['Priority', data.urgency], ['Status', data.status],
                ['Technician', assigned?.name || data.assignedTech], ['Estimate', money(data.aiEstimate)],
                ['Quotations', data.quotations?.length ? `${data.quotations.length} (${data.quotations[0].status} · RM ${Number(data.quotations[0].total_myr).toFixed(2)})` : null],
              ] : [
                ['SKU', data.sku], ['Category', data.category], ['Supplier cost', money(data.cost ?? data.supplier_cost)],
                ['Markup', data.markup == null ? null : `${data.markup}%`], ['Retail price', money(data.finalPrice ?? data.final_price)],
              ];
              return (
                <section className="record-details">
                  <h2>{data.name || data.id || data.sku}</h2>
                  <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value === '' || value == null ? '—' : value}</dd></div>)}</dl>
                  {isOrder && <Customer360Card order={data} customer={{ name: data.customer, phone: data.phone, location: data.location }} />}
                  {(isTech || assigned) && <button type="button" className="btn-small outline" onClick={() => openChatWithTech(isTech ? data : assigned)}>Message technician</button>}
                  {isOrder && <button type="button" className="btn-small outline" onClick={() => setOrderReportModal(data)}>Field service report</button>}
                  {profile?.roles?.some((r) => ['super_admin','admin', ...(isTech ? ['hr_manager'] : [])].includes(r)) &&
                    <button type="button" className="btn-small outline" disabled={removing} onClick={removeRecord}>Remove {type}</button>}
                  {removeError && <p role="alert">{removeError}</p>}
                </section>
              );
            })()}
          </div>
        ) : (
        /* Feed Content with Joined Profile Box */
        <div className="app-right-content">
          {/* Profile Box joined with app-right-content */}
          <div className="profile-box" style={{ position: 'relative', marginTop: '12px', marginBottom: '14px' }}>
            <div
              className={`profile-photo-wrapper frame-${avatarFrame}`}
              style={{ cursor: 'pointer', ...getRoleAvatarStyle(profile?.is_super_admin ? 'super_admin' : role) }}
              onClick={(e) => {
                e.stopPropagation();
                setRightProfileDropdownOpen((prev) => !prev);
              }}
              title={`Role: ${displayRole} (${isOnline({ userId: profile?.id, email: profile?.email }) ? 'Online' : 'Offline'})`}
            >
              <img
                src={avatarUrl}
                alt={displayUsername}
                onError={(e) => {
                  e.currentTarget.src = 'https://ui-avatars.com/api/?name=SA&background=ff7300&color=fff';
                }}
              />
              <RoleAvatarBadge role={profile?.is_super_admin ? 'super_admin' : role} size={20} />
            </div>
            <p className="profile-text">{displayUsername}</p>
            <p className="profile-subtext">{displayRole}</p>

            {/* Right Profile Dropdown Menu */}
            {rightProfileDropdownOpen && (
              <div
                className="ch-user-profile-dropdown"
                ref={rightProfileDropdownRef}
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  marginTop: '8px',
                  background: '#07112c',
                  border: '1px solid rgba(255, 115, 0, 0.45)',
                  borderRadius: '8px',
                  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.85), 0 0 16px rgba(255, 115, 0, 0.25)',
                  zIndex: 2000,
                  width: '200px',
                  padding: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  textAlign: 'left',
                }}
              >
                <div style={{ padding: '6px 8px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', marginBottom: '4px' }}>
                  <div style={{ fontWeight: 700, fontSize: '13px', color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {displayUsername}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#ff7300', fontWeight: 600, textTransform: 'uppercase' }}>
                    {displayRole}
                  </div>
                </div>
                <button
                  type="button"
                  className="ch-dropdown-item"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRightProfileDropdownOpen(false);
                    navigate('/settings');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    background: 'transparent',
                    border: 'none',
                    borderRadius: '6px',
                    color: '#e5e7eb',
                    fontSize: '12px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%',
                  }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                  <span style={{ flex: 1 }}>User Settings</span>
                {keybinds.find((k) => k.id === 'user-settings')?.key && (
                  <kbd
                    style={{
                      fontSize: '9.5px',
                      padding: '1px 5px',
                      borderRadius: '4px',
                      
                      
                      color: '#ff7300',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                    }}
                    title="Press shortcut key to open Settings"
                  >
                    {keybinds.find((k) => k.id === 'user-settings')?.key?.toUpperCase()}
                  </kbd>
                )}
                </button>
                <button
                  type="button"
                  className="ch-dropdown-item"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRightProfileDropdownOpen(false);
                    handleLogout();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 10px',
                    background: 'transparent',
                    border: 'none',
                    borderRadius: '6px',
                    color: '#ff4757',
                    fontSize: '12px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%',
                  }}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                  <span>Log Out</span>
                </button>
              </div>
            )}
          </div>
          {profile?.is_super_admin && <section className="record-details">
            <h2>Recent conversations</h2>
            {inboxError && <p role="alert">Could not refresh conversations.</p>}
            {!threads.length && !inboxError && <p>No conversations yet.</p>}
            {threads.slice(0, supportExpanded ? 12 : 3).map((thread) => (
              <div className="sidebar-activity" key={thread.thread_id}>
                <strong>{thread.participant_name || thread.thread_id}</strong>
                <p>{thread.last_message}</p><small>{chatTime(thread.last_message_time)}</small>
              </div>
            ))}
            {threads.length > 3 && <button onClick={() => setSupportExpanded(!supportExpanded)}>{supportExpanded ? 'Show fewer' : 'Show more'}</button>}
            <Link to="/chats">Open inbox</Link>
          </section>}
          <section className="record-details">
            <h2>Recent orders</h2>
            {!orders.length && <p>No orders to display.</p>}
            {orders.slice(0, alertsExpanded ? 12 : 3).map((order) => <div className="sidebar-activity" key={order.id}>
              <strong>{order.id}</strong><p>{order.issue}</p><small>{order.status}</small>
            </div>)}
            {orders.length > 3 && <button onClick={() => setAlertsExpanded(!alertsExpanded)}>{alertsExpanded ? 'Show fewer' : 'Show more'}</button>}
            <Link to="/smart-orders">Open orders</Link>
          </section>
        </div>
        )}
      </aside>

      {/* Encrypted Technician Radio & Chat Modal */}
      <TechnicianChatModal />

      {/* Field Service Reports Modal (FSR, Diagnostic, Maintenance, Quote, Invoice, Feedback) */}
      <FieldServiceReportsModal
        isOpen={Boolean(orderReportModal)}
        orderData={orderReportModal}
        onClose={() => setOrderReportModal(null)}
      />

      {/* Global Incoming Chat Notification Toasts */}
      <ChatNotificationCenter enabled={hasChatInboxAccess} />
    </div>
  );
}
