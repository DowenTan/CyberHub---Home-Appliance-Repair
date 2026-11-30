import { StyleSheet, Text, View, useWindowDimensions } from '../appearance/primitives'
import Svg, { Path } from '../appearance/graphics'
import { displayDate } from './DateField'
import { applianceFields, type ApplianceDraft } from './fields'
import { useAppearance } from '../appearance/AppearanceProvider'

export function timestampLabel(value: string, locale = 'en-US') {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(locale) : '—'
}
export default function ApplianceDetails({ draft, created, updated }: { draft: ApplianceDraft; created?: string; updated?: string }) {
  const { locale } = useAppearance()
  const { width, fontScale } = useWindowDimensions()
  const twoColumns = width >= 380 && fontScale < 1.4
  const rows = Object.entries(applianceFields).map(([key, label]) => ({ key, label, value: draft[key as keyof ApplianceDraft] || '—' }))
  if (created !== undefined) rows.push({ key: 'created', label: 'Added', value: timestampLabel(created, locale) }, { key: 'updated', label: 'Last edited', value: updated && updated !== created ? timestampLabel(updated, locale) : '—' })
  return <View style={s.grid}>{rows.map(row => <View key={row.key} style={[s.cell, { width: twoColumns && row.key !== 'notes' ? '48%' : '100%' }]}>
    <View style={s.labelRow}><Svg width={16} height={16} viewBox="0 0 24 24" fill="none"><Path d={/date|created|updated/.test(row.key) ? 'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4' : 'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h4'} stroke="#FFBE69" strokeWidth={1.6} /></Svg><Text style={s.label}>{row.label}</Text></View>
    <Text selectable translateCopy={row.key === 'category'} style={s.value}>{row.key === 'purchase_price' && row.value !== '—' ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'MYR' }).format(Number(row.value)) : /^(purchase_date|warranty_expiry_date)$/.test(row.key) && row.value !== '�' ? displayDate(row.value, locale) : row.value}</Text>
  </View>)}</View>
}
const s = StyleSheet.create({ grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, marginTop: 16 }, cell: { paddingVertical: 16, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: '#B3C9EA25' }, labelRow: { flexDirection: 'row', gap: 7, alignItems: 'center', marginBottom: 9 }, label: { color: '#D4DFF0', fontSize: 13, flexShrink: 1 }, value: { color: '#EFF4FA', fontSize: 17, lineHeight: 25 } })
