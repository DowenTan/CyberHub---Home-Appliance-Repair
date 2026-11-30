export function accountRole(databaseRoles: { role: string }[], linkedEmployeeCode: string, appRole: unknown): 'user' | 'technician' | 'admin' {
  if (linkedEmployeeCode) return 'technician'
  const roles = databaseRoles.length ? databaseRoles.map((entry) => entry.role) : [appRole]
  if (roles.some((role) => role === 'admin' || role === 'branch_admin' || role === 'super_admin')) return 'admin'
  return roles.includes('technician') ? 'technician' : 'user'
}
