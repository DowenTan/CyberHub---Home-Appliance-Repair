import { translate } from '../appearance/translations'
import type { LocaleChoice } from '../appearance/tokens'
export function homeStats(repairs: { status: string; scheduled_start_at?: string | null }[], ready: boolean, technician: boolean, now = Date.now(), locale: LocaleChoice = 'en-US') {
  const active = repairs.filter(item => !['completed', 'closed', 'cancelled'].includes(item.status)).length
  const completed = repairs.filter(item => ['completed', 'closed'].includes(item.status)).length
  const upcoming = repairs.filter(item => !['completed', 'closed', 'cancelled'].includes(item.status))
    .map(item => item.scheduled_start_at ? Date.parse(item.scheduled_start_at) : NaN)
    .filter(time => Number.isFinite(time) && time >= now)
  const next = upcoming.length ? Math.min(...upcoming) : null
  // Compare local calendar days without daylight-saving duration rounding.
  const calendarDay = (time: number) => { const date = new Date(time); return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000 }
  const days = next === null ? null : calendarDay(next) - calendarDay(now)
  const service = !ready || days === null ? '—' : days === 0 ? 'Today' : translate(locale, days === 1 ? '{count} day' : '{count} days', { count: days })
  return [
    { label: 'Next service', value: service, hint: ready && days === null ? 'None scheduled' : 'View repairs', icon: 'calendar' as const },
    { label: technician ? 'Assigned jobs' : 'Active repairs', value: ready ? String(active) : '—', hint: ready && !active ? 'All clear' : 'View progress', icon: 'repair' as const },
    { label: 'Completed', value: ready ? String(completed) : '—', hint: ready && !completed ? 'No history yet' : 'View history', icon: 'check' as const },
  ]
}

export function emptyRepairAction(signedIn: boolean, applianceCount: number) {
  return !signedIn ? 'auth' : applianceCount === 0 ? 'add-appliance' : 'appliances'
}

export function careTip(appliances: { id: string; category: string }[]): { title: string; body: string; applianceId?: string } {
  for (const appliance of appliances) {
    const category = appliance.category.toLowerCase()
    if (/air condition/.test(category)) return { title: 'Keep your cool.', body: 'Check the air filter regularly. Follow your manufacturer’s cleaning instructions.', applianceId: appliance.id }
    if (/refrigerator|fridge/.test(category)) return { title: 'Keep it fresh.', body: 'Keep door seals clean and avoid blocking the vents inside your fridge.', applianceId: appliance.id }
    if (/washing|washer/.test(category)) return { title: 'Lighten the load.', body: 'Follow the recommended load size and detergent amount in your washer’s manual.', applianceId: appliance.id }
  }
  return { title: 'Know your appliances.', body: 'Keep model details and care instructions handy. Follow the manufacturer’s maintenance guidance.' }
}
