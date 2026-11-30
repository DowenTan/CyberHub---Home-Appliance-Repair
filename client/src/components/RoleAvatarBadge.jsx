import { getRoleBorderColor } from '../lib/avatarRoleBorder.js';

export default function RoleAvatarBadge({ role = 'customer', size = 18, membershipTier = null }) {
  const key = String(role || 'customer').trim().toLowerCase();
  const tier = key === 'customer' ? String(membershipTier || 'member').trim().toLowerCase() : null;
  const tierColors = {
    premier: '#f59e0b',
    plus: '#38bdf8',
    essential: '#10b981',
  };
  const color = (tier && tierColors[tier]) || getRoleBorderColor(key);
  const iconSize = Math.max(9, Math.round(size * 0.58));
  const title =
    key === 'super_admin'
      ? 'Superadmin'
      : key === 'technician'
      ? 'Technician'
      : key === 'customer'
      ? tier === 'premier'
        ? 'Premier Member'
        : tier === 'plus'
        ? 'Plus Member'
        : tier === 'essential'
        ? 'Essential Member'
        : 'Customer (Member)'
      : 'Admin';

  return (
    <span
      title={title}
      aria-label={title}
      style={{
        position: 'absolute',
        bottom: '-5px',
        left: '50%',
        transform: 'translateX(-50%)',
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '50%',
        background: '#020921',
        border: `1.5px solid ${color}`,
        color,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: `0 0 6px ${color}66`,
        zIndex: 2,
        pointerEvents: 'none',
      }}
    >
      {key === 'super_admin' ? (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="currentColor">
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      ) : key === 'technician' ? (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      ) : key === 'customer' ? (
        tier === 'premier' ? (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="currentColor">
            <path d="M3 18h18v2H3v-2zm0-2l2-9 4.5 4L12 5l2.5 6L19 7l2 9H3z" />
          </svg>
        ) : tier === 'plus' ? (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="currentColor">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        ) : tier === 'essential' ? (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        ) : (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        )
      ) : (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      )}
    </span>
  );
}
