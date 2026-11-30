/**
 * Role & permission matrix derived from AdminPermission.xlsx.
 */

export const ADMIN_COVERAGE_CLAIM_CAP_RM = 300;

export function getEffectiveRole(profile) {
  if (!profile) return 'guest';
  if (profile.is_super_admin || profile.roles?.includes('super_admin')) return 'super_admin';
  const roles = Array.isArray(profile.roles) ? profile.roles : [];
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('branch_admin')) return 'branch_admin';
  if (roles.includes('hr_manager')) return 'hr_manager';
  if (roles.includes('executive')) return 'executive';
  if (roles.includes('technician')) return 'technician';
  return roles[0] || 'staff';
}

export function isSuperAdmin(profile) {
  return getEffectiveRole(profile) === 'super_admin';
}

export function isNormalAdmin(profile) {
  const role = getEffectiveRole(profile);
  return role === 'admin' || role === 'branch_admin';
}

export function canAccessRoute(profile, path) {
  if (isSuperAdmin(profile)) return true;
  const role = getEffectiveRole(profile);
  if (role === 'admin' || role === 'branch_admin') {
    return !['/admins', '/settings'].includes(path);
  }
  if (role === 'hr_manager') {
    return ['/', '/technicians', '/customers', '/chats'].includes(path);
  }
  if (role === 'executive') {
    return ['/', '/smart-orders', '/technicians', '/customers', '/logs', '/ai-diagnostics', '/service-analytics', '/price-settings'].includes(path);
  }
  return ['/', '/smart-orders', '/chats', '/ai-diagnostics'].includes(path);
}

export function canEditPriceSettings(profile) {
  return isSuperAdmin(profile);
}

export function canUndoLogs(profile) {
  return isSuperAdmin(profile);
}

export function canCancelSubscriptionOutright(profile) {
  return isSuperAdmin(profile);
}

export function canApproveCoverageClaim(profile, amountRm = 0) {
  if (isSuperAdmin(profile)) return true;
  if (isNormalAdmin(profile)) return Number(amountRm) <= ADMIN_COVERAGE_CLAIM_CAP_RM;
  return false;
}
