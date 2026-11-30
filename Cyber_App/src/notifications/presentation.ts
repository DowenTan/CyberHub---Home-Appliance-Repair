import type { NotificationItem } from './types'
import { translate } from '../appearance/translations'
import type { LocaleChoice } from '../appearance/tokens'

export function notificationCategory(item: NotificationItem): 'Repair' | 'Service' | 'Warranty' | 'Activity' | 'Update' {
  const type = item.category.toLowerCase().replaceAll('_', ' ')
  if (/^repair(?: |$)/.test(type)) return 'Repair'
  if (/^service(?: |$)/.test(type)) return 'Service'
  if (/^warranty(?: |$)/.test(type)) return 'Warranty'
  if (item.repairRequestId) return 'Repair'
  return type === 'record created' ? 'Activity' : 'Update'
}
export function notificationDate(item: NotificationItem): Date | null {
  if (!item.createdAt) return null
  const date = new Date(item.createdAt)
  return Number.isFinite(date.getTime()) ? date : null
}
function sameDay(a: Date, b: Date) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate() }
export function notificationTime(item: NotificationItem, now = new Date(), locale: Exclude<LocaleChoice, 'system'> = 'en-US'): string {
  const date = notificationDate(item)
  if (!date) return translate(locale, 'Date unavailable')
  if (sameDay(date, now)) return translate(locale, 'Today, {time}', { time: date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }) })
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
}
export function notificationGroups(items: NotificationItem[], unreadOnly: boolean, now = new Date()) {
  const sorted = items.filter(item => !unreadOnly || !item.read).slice().sort((a, b) => (notificationDate(b)?.getTime() ?? 0) - (notificationDate(a)?.getTime() ?? 0))
  return ['Today', 'Earlier'].map(title => ({ title, items: sorted.filter(item => {
    const date = notificationDate(item)
    return (date !== null && sameDay(date, now)) === (title === 'Today')
  }) })).filter(group => group.items.length)
}
export function notificationDestination(item: NotificationItem, appliances: { id: string }[], repairs: { id: string }[]): { kind: 'appliance'; id: string } | { kind: 'repairs' } | null {
  if (item.repairRequestId && repairs.some(repair => repair.id === item.repairRequestId)) return { kind: 'repairs' }
  if (item.applianceId && appliances.some(appliance => appliance.id === item.applianceId)) return { kind: 'appliance', id: item.applianceId }
  return null
}
