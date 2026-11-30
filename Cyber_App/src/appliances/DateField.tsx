import { useAppearance } from '../appearance/AppearanceProvider'
import { useState } from 'react'
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, View } from '../appearance/primitives'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, ui } from '../shared/ui'

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export function dateValue(year: number, month: number, day: number) { return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` }
export function displayDate(value: string, locale = 'en-US') {
  const [year, month, day] = value.split('-').map(Number)
  return year && months[month - 1] && day ? new Date(year, month - 1, day).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }) : 'Choose date'
}

export default function DateField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (date: string) => void; disabled: boolean }) {
  const { t, locale } = useAppearance()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState('')
  const [year, setYear] = useState(new Date().getFullYear())
  const [month, setMonth] = useState(new Date().getMonth())
  const [mode, setMode] = useState<'days' | 'months' | 'years'>('days')
  const insets = useSafeAreaInsets()
  const launch = () => {
    Keyboard.dismiss()
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    const date = valid ? value : dateValue(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())
    const parts = date.split('-').map(Number)
    setPending(date); setYear(parts[0]); setMonth(parts[1] - 1); setMode('days'); setOpen(true)
  }
  const moveMonth = (amount: number) => { const next = new Date(year, month + amount, 1); setYear(next.getFullYear()); setMonth(next.getMonth()) }
  const years = Array.from({ length: 201 }, (_, i) => year - 100 + i).filter(item => item > 0 && item <= 9999)
  const days = new Date(year, month + 1, 0).getDate()
  const offset = new Date(year, month, 1).getDay()
  return <View style={{ marginTop: 16 }}><Text style={ui.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Choose {label}', { label: t(label) })} accessibilityState={{ disabled }} disabled={disabled} onPress={launch} style={[ui.input, s.field]}><Text style={ui.body}>{value ? displayDate(value, locale) : 'Choose date'}</Text><Text style={s.accent}>▦</Text></Pressable>
    {open && <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={[s.overlay, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}><View accessibilityViewIsModal style={s.dialog}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }}>
          <Text accessibilityRole="header" style={s.title}>{label}</Text>
          <View style={s.row}><Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => moveMonth(-1)} style={s.nav}><Text style={s.accent}>‹</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Choose month" onPress={() => setMode('months')} style={s.nav}><Text style={s.text}>{months[month]}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Choose year" onPress={() => setMode('years')} style={s.nav}><Text style={s.text}>{year}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => moveMonth(1)} style={s.nav}><Text style={s.accent}>›</Text></Pressable></View>
          {mode === 'years' ? <ScrollView style={{ maxHeight: 240 }} nestedScrollEnabled contentOffset={{ x: 0, y: Math.max(0, years.indexOf(year) * 44 - 88) }}>{years.map(item => <Pressable key={item} accessibilityRole="button" accessibilityLabel={t('Year {year}', { year: item })} onPress={() => { setYear(item); setMode('days') }} style={s.nav}><Text style={s.text}>{item}</Text></Pressable>)}</ScrollView> : mode === 'months' ? <View style={s.grid}>{months.map((item, i) => <Pressable key={item} accessibilityRole="button" onPress={() => { setMonth(i); setMode('days') }} style={[s.nav, { width: '50%' }]}><Text style={s.text}>{item}</Text></Pressable>)}</View> : <View style={s.grid}>
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(item => <Text key={item} style={s.weekday}>{item}</Text>)}
            {Array.from({ length: offset }, (_, i) => <View key={`blank-${i}`} style={s.day} />)}
            {Array.from({ length: days }, (_, i) => { const date = dateValue(year, month, i + 1); return <Pressable key={date} accessibilityRole="button" accessibilityLabel={displayDate(date, locale)} accessibilityState={{ selected: pending === date }} onPress={() => setPending(date)} style={[s.day, pending === date && s.selected]}><Text style={s.text}>{i + 1}</Text></Pressable> })}
          </View>}
          <Text accessibilityLiveRegion="polite" style={[ui.body, { marginTop: 12 }]}>{t('Selected: {date}', { date: displayDate(pending, locale) })}</Text>
          <View style={[s.row, { marginTop: 12 }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Clear date" onPress={() => { onChange(''); setOpen(false) }} style={[s.nav, { marginRight: 'auto', minHeight: 49 }]}><Text style={ui.link}>Clear</Text></Pressable>
            <Button title="Cancel" secondary onPress={() => setOpen(false)} />
            <Button title="Done" onPress={() => { onChange(pending); setOpen(false) }} />
          </View>
        </ScrollView>
      </View></View>
    </Modal>}
  </View>
}
const s = StyleSheet.create({
  field: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, overlay: { flex: 1, backgroundColor: '#030916CC', paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  dialog: { width: '100%', maxWidth: 440, maxHeight: '100%', borderRadius: 24, borderWidth: 1, borderColor: '#BEDAFF55', backgroundColor: '#17263B', overflow: 'hidden' }, title: { color: '#EFF4FA', fontSize: 20, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 4 }, nav: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  accent: { color: '#FFBE69', fontSize: 22 }, text: { color: '#EFF4FA', fontSize: 14 }, grid: { flexDirection: 'row', flexWrap: 'wrap' }, weekday: { width: '14.2857%', textAlign: 'center', color: '#ACBCD1', fontSize: 12, paddingVertical: 12 },
  day: { width: '14.2857%', minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 }, selected: { backgroundColor: '#FF9B1B40', borderWidth: 1, borderColor: '#FFBE69' },
})
