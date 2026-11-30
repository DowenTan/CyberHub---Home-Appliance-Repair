import { useAppearance } from '../appearance/AppearanceProvider'
import { Pressable, StyleSheet, Text, View } from '../appearance/primitives'
import { Field } from '../shared/ui'
import { brandSuggestions } from './presentation'

export default function BrandField({ value, onChangeText, editable }: { value: string; onChangeText: (value: string) => void; editable: boolean }) {
  const { t, locale } = useAppearance()
  const suggestions = editable ? brandSuggestions(value) : []
  return <View>
    <Field label="Brand" placeholder="e.g. Samsung" value={value} onChangeText={onChangeText} editable={editable} maxLength={120} autoCorrect={false} />
    {suggestions.length > 0 && <><Text style={s.hint}>Suggestions · keep your own spelling or choose one</Text><View style={s.row}>{suggestions.map(brand => <Pressable key={brand} accessibilityRole="button" accessibilityLabel={t('Use brand {brand}', { brand })} onPress={() => onChangeText(brand)} style={({ pressed }) => [s.option, pressed && { opacity: 0.7 }]}><Text style={s.text}>{brand}</Text></Pressable>)}</View></>}
  </View>
}
const s = StyleSheet.create({
  hint: { color: '#ACBCD1', fontSize: 12, marginTop: 10, lineHeight: 18 }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  option: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, borderWidth: 1, borderColor: '#FFBE6950', backgroundColor: '#FFB85016', justifyContent: 'center' }, text: { color: '#FFBE69', fontSize: 14 },
})
