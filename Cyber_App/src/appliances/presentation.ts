import { translate } from '../appearance/translations'
import type { LocaleChoice } from '../appearance/tokens'
export type ApplianceSummary = { id: string; category: string; brand: string; model?: string | null; warranty_expiry_date?: string | null }
export type ServiceSummary = { appliance_id?: string | null; status: string; scheduled_start_at?: string | null }

export const categoryPaths = {
  aircon: 'M3 4h18v8H3z M6 9h12 M7 15v4 M12 15v6 M17 15v4',
  fridge: 'M5 3h14v18H5z M5 9h14 M8 6h1 M8 12v3',
  washer: 'M4 3h16v18H4z M4 7h16 M7 5h1 M15 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  tv: 'M3 4h18v13H3z M8 21h8 M12 17v4',
  kitchen: 'M4 5h16v16H4z M4 9h16 M7 7h1 M12 7h1 M17 7h1 M7 12h10v6H7z',
  generic: 'M5 3h14v18H5z M9 7h6 M9 12h6 M9 17h6',
}
export function categoryIcon(category: string): keyof typeof categoryPaths {
  const value = category.toLowerCase().replace(/[-_]/g, ' ').trim()
  if (/air condition|^aircon$|^ac$/.test(value)) return 'aircon'
  if (/refrigerator|fridge|freezer/.test(value)) return 'fridge'
  if (/washing|washer|dryer/.test(value)) return 'washer'
  if (/television|^tv$/.test(value)) return 'tv'
  if (/kitchen|oven|cooker|microwave/.test(value)) return 'kitchen'
  return 'generic'
}

export function warrantyLabel(expiry?: string | null, now = new Date(), locale: Exclude<LocaleChoice, 'system'> = 'en-US') {
  if (!expiry || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return 'Warranty not recorded'
  const parsed = Date.parse(expiry)
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== expiry) return 'Warranty not recorded'
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const days = (parsed - today) / 86400000
  if (days < 0) return 'Warranty expired'
  if (days === 0) return 'Warranty expires today'
  if (days <= 30) return translate(locale, 'Warranty expires in {days} days', { days })
  return 'Warranty active'
}

export function filterAppliances(items: ApplianceSummary[], query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(item => { const text = `${item.category} ${item.brand} ${item.model ?? ''}`.toLowerCase(); return words.every(word => text.includes(word)) })
}

export function nextService(id: string, repairs: ServiceSummary[], now = Date.now()) {
  return repairs.filter(item => item.appliance_id === id && !['completed', 'closed', 'cancelled'].includes(item.status) && item.scheduled_start_at && Date.parse(item.scheduled_start_at) >= now)
    .sort((a, b) => Date.parse(a.scheduled_start_at!) - Date.parse(b.scheduled_start_at!))[0]?.scheduled_start_at ?? null
}

const brands = ['Samsung', 'LG', 'Panasonic', 'Daikin', 'Mitsubishi Electric', 'Sharp', 'Toshiba', 'Electrolux', 'Bosch', 'Haier', 'Hisense', 'Midea', 'Philips', 'Sony', 'Hitachi', 'Beko']
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] === b[j] ? 0 : 1)))
    row = next
  }
  return row[b.length]
}
export function brandSuggestions(input: string) {
  const value = input.trim().toLowerCase()
  if (value.length < 2 || brands.some(brand => brand.toLowerCase() === value)) return []
  return brands.filter(brand => brand.toLowerCase().startsWith(value) || (value.length >= 4 && distance(value, brand.toLowerCase()) <= 2)).slice(0, 4)
}
