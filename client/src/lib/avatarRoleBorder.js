export const ROLE_AVATAR_COLORS = {
  super_admin: '#f59e0b',   // Gold
  admin: '#00e5ff',         // Cyan
  branch_admin: '#00e5ff',  // Cyan
  hr_manager: '#00e5ff',    // Cyan
  executive: '#00e5ff',     // Cyan
  technician: '#ff7300',    // Neon Orange
  customer: '#2ed573',      // Emerald Green
};

export function getRoleBorderColor(role = 'customer') {
  const key = String(role || 'customer').trim().toLowerCase();
  return ROLE_AVATAR_COLORS[key] || '#00e5ff';
}

export function getRoleAvatarStyle(role = 'customer') {
  const color = getRoleBorderColor(role);
  return {
    border: `2.5px solid ${color}`,
    boxShadow: `0 0 8px ${color}55`,
  };
}
