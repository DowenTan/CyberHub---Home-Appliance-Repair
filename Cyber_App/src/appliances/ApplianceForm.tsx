import { useState } from 'react'
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from '../appearance/primitives'
import { GlassCard } from '../shared/Glass'
import { Button, Field, Message, ui } from '../shared/ui'
import ChoiceField from './ChoiceField'
import DateField from './DateField'
import { ApplianceDraft, applianceCategories, applianceBrands, applianceErrors } from './fields'

export default function ApplianceForm({ draft, onChange, busy, legacyCategory, existing }: { draft: ApplianceDraft; onChange: (key: keyof ApplianceDraft, value: string) => void; busy: boolean; legacyCategory?: string; existing: boolean }) {
  const [optional, setOptional] = useState(existing)
  const { width, fontScale } = useWindowDimensions()
  const columns = width >= 700 && fontScale < 1.4
  const errors = applianceErrors(draft, legacyCategory)
  const field = (key: keyof ApplianceDraft, label: string, extra = {}) => <View style={columns ? s.half : s.full}><Field label={label} value={draft[key]} onChangeText={value => onChange(key, value)} editable={!busy} maxLength={120} {...extra} /><Message text={errors[key] ?? ''} error /></View>
  return <>
    <GlassCard style={ui.card}>
      <Text accessibilityRole="header" style={s.heading}>Basics</Text><Text style={s.copy}>Category and brand are required. Everything else is optional.</Text>
      <ChoiceField label="Category" options={applianceCategories} value={draft.category} onChange={value => onChange('category', value)} disabled={busy} />
      <Message text={errors.category ?? ''} error />
      <ChoiceField label="Brand" options={applianceBrands} value={draft.brand} onChange={value => onChange('brand', value)} disabled={busy} />
      {!!draft.brand && <Message text={errors.brand ?? ''} error />}
      <Button title={optional ? 'Hide optional details' : 'Add optional details'} secondary disabled={busy} onPress={() => setOptional(value => !value)} />
    </GlassCard>
    {optional && <>
      <GlassCard style={ui.card}><Text accessibilityRole="header" style={s.heading}>Identification · optional</Text><View style={s.row}>{field('model', 'Model')}{field('serial_number', 'Serial number')}</View></GlassCard>
      <GlassCard style={ui.card}><Text accessibilityRole="header" style={s.heading}>Purchase & warranty · optional</Text>
        <View style={s.row}>{(['purchase_date', 'warranty_expiry_date'] as const).map(key => <View key={key} style={columns ? s.half : s.full}><DateField label={key === 'purchase_date' ? 'Purchase date' : 'Warranty expiry date'} value={draft[key]} onChange={value => onChange(key, value)} disabled={busy} /><Message text={errors[key] ?? ''} error /></View>)}</View>
        <View style={s.row}>{field('retailer', 'Retailer')}{field('purchase_price', 'Price · MYR (RM)', { keyboardType: 'decimal-pad', placeholder: '0.00', maxLength: 14 })}</View><Text style={[s.copy, { marginTop: 10 }]}>Use a decimal point and up to 2 decimal places. Leave blank if unknown.</Text>
      </GlassCard>
      <GlassCard style={ui.card}><Text accessibilityRole="header" style={s.heading}>Notes · optional</Text><Field label="Notes" value={draft.notes} onChangeText={value => onChange('notes', value)} editable={!busy} multiline maxLength={2000} /></GlassCard>
    </>}
    {!optional && Object.keys(errors).some(key => key !== 'category' && key !== 'brand') && <Message text="Open optional details to correct the highlighted fields." error />}
  </>
}
const s = StyleSheet.create({
  heading: { color: '#EFF4FA', fontSize: 18, fontWeight: '600' }, copy: { color: '#BCCADE', fontSize: 14, lineHeight: 22, marginTop: 8 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, option: { minHeight: 44, paddingVertical: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: '#B3C9EA60', borderRadius: 14, backgroundColor: '#15243C99' },
  selected: { borderColor: '#FFBE69', backgroundColor: '#FF9B1B20' }, optionText: { color: '#EFF4FA', fontSize: 14 }, row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }, half: { width: '48%' }, full: { width: '100%' },
})
