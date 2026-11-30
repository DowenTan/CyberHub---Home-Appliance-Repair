import { NavLink, Outlet } from 'react-router-dom';
import { useDashboardStore } from '../store/useDashboardStore.js';

// Sidebar + content area for the React pages. The older static pages keep their own sidebar markup.
const NAV_ITEMS = [
  { path: '/', label: 'Command Center' },
  { path: '/smart-orders', label: 'Smart Orders' },
  { path: '/technicians', label: 'Technicians' },
  { path: '/ai-diagnostics', label: 'AI Diagnostics' },
  { path: '/service-analytics', label: 'Service Analytics' },
  { path: '/price-settings', label: 'Price Settings' },
  { path: '/settings', label: 'User Settings' },
];

const Sidebar = () => {
  const { userProfile } = useDashboardStore();

  return (
    <aside className="ch-left-sidebar">
      <div className="ch-logo">
        <img
          src="/image/MainLogo.png"
          alt="CyberHub"
          style={{ height: '28px', width: 'auto' }}
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        <span>CyberHub</span>
      </div>

      <nav className="ch-nav">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            className={({ isActive }) => `ch-nav-link ${isActive ? 'active' : ''}`}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      <NavLink
        to="/settings"
        className={({ isActive }) => `ch-sidebar-profile ${isActive ? 'active-profile' : ''}`}
      >
        <div className={`ch-avatar-wrapper frame-${userProfile.avatarFrame} small`}>
          <img
            src={userProfile.avatarUrl}
            alt={userProfile.username}
            className="ch-avatar-img"
            onError={(e) => {
              e.currentTarget.src = 'https://ui-avatars.com/api/?name=CA&background=ff7300&color=fff';
            }}
          />
        </div>
        <div style={{ overflow: 'hidden' }}>
          <div style={{ fontWeight: 600, fontSize: '13px', color: '#fff', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
            {userProfile.username}
          </div>
          <div style={{ fontSize: '11px', color: '#9ca3af' }}>User Settings ⚙️</div>
        </div>
      </NavLink>
    </aside>
  );
};

export default function AppShell() {
  return (
    <div className="ch-app-shell">
      <Sidebar />
      <main className="ch-main-viewport">
        <Outlet />
      </main>
    </div>
  );
}
