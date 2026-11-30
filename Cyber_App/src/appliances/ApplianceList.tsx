import { useAppearance } from '../appearance/AppearanceProvider'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from '../appearance/primitives'
import Svg, { Path } from '../appearance/graphics'
import { GlassCard } from '../shared/Glass'
import { Button, Field } from '../shared/ui'
import { ApplianceSummary, ServiceSummary, categoryIcon, categoryPaths, filterAppliances, nextService, warrantyLabel } from './presentation'

export default function ApplianceList({ items, repairs, onOpen, onAdd }: { items: ApplianceSummary[]; repairs: ServiceSummary[]; onOpen: (id: string) => void; onAdd: () => void }) {
  const { t, locale } = useAppearance()
  const [query, setQuery] = useState('')
  const { width, fontScale } = useWindowDimensions()
  const grid = width >= 760 && fontScale < 1.4
  const searchVisible = items.length >= 5 || query.length > 0
  const visible = filterAppliances(items, query)
  return <View>
    <Button title="+ Add appliance" onPress={onAdd} />
    {searchVisible && <><Field label="Search appliances" placeholder="Category, brand or model" value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" /><Text accessibilityLiveRegion="polite" style={s.count}>{t('{visible} of {total} appliances', { visible: visible.length, total: items.length })}</Text>{!!query && <Button title="Clear search" secondary onPress={() => setQuery('')} />}</>}
    {!visible.length ? <GlassCard style={s.card}><Text style={s.title}>No matching appliances</Text><Text style={s.meta}>Try a different category, brand or model.</Text></GlassCard> : <View style={s.grid}>{visible.map(item => {
      const service = nextService(item.id, repairs)
      return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t('View {appliance}', { appliance: `${item.brand} ${t(item.category)}${item.model ? ` ${item.model}` : ''}` })} onPress={() => onOpen(item.id)} style={({ pressed }) => [{ width: grid ? '48.5%' : '100%' }, pressed && { opacity: 0.75 }]}>
        <GlassCard style={s.card}><View style={s.heading}><View style={s.icon}><Svg width={28} height={28} viewBox="0 0 24 24" fill="none"><Path d={categoryPaths[categoryIcon(item.category)]} stroke="#FF9B1B" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /></Svg></View><View style={s.identity}><Text style={s.category}>{item.category}</Text><Text translateCopy={false} style={s.title}>{item.brand}</Text>{!!item.model && <Text translateCopy={false} style={s.meta}>{item.model}</Text>}</View><Text accessibilityElementsHidden style={s.chevron}>›</Text></View>
          <View style={s.status}><Text style={s.meta}>{warrantyLabel(item.warranty_expiry_date, new Date(), locale)}</Text><Text style={s.meta}>{service ? t('Next service · {date}', { date: new Date(service).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) }) : 'No service scheduled'}</Text></View>
        </GlassCard>
      </Pressable>
    })}</View>}
  </View>
}
const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14, marginTop: 16 }, card: { padding: 18, borderRadius: 24, flex: 1 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 }, identity: { flex: 1, minWidth: 0 }, icon: { padding: 12, borderRadius: 17, backgroundColor: '#FFB85012' },
  title: { color: '#EFF4FA', fontSize: 17, fontWeight: '600', marginTop: 4 }, category: { color: '#FFBE69', fontSize: 12, lineHeight: 18 }, meta: { color: '#BCCADE', fontSize: 14, lineHeight: 22 },
  status: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#D4E5FF25' }, chevron: { color: '#FFBE69', fontSize: 26 }, count: { color: '#ACBCD1', fontSize: 12, marginTop: 8 },
})
