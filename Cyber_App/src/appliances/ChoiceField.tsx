import { useAppearance } from '../appearance/AppearanceProvider'
import { useState } from 'react'
import { Keyboard, Pressable, Text, View } from '../appearance/primitives'
import { Button, Field, ui } from '../shared/ui'
import ApplianceModal from './ApplianceModal'

export default function ChoiceField({ label, options, value, onChange, disabled }: { label: string; options: string[]; value: string; onChange: (value: string) => void; disabled: boolean }) {
  const { t, locale } = useAppearance()
  const [open, setOpen] = useState(false)
  const known = options.find(option => option.toLowerCase() === value.toLowerCase())
  const [other, setOther] = useState(!!value && !known)
  return <View style={{ marginTop: 16 }}><Text style={ui.label}>{t('{label} · required', { label: t(label) })}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Choose {label}', { label: t(label) })} accessibilityState={{ expanded: open, disabled }} disabled={disabled} onPress={() => { Keyboard.dismiss(); setOpen(true) }} style={[ui.input, { flexDirection: 'row', justifyContent: 'space-between', gap: 12 }]}><Text style={[ui.body, { flex: 1 }]}>{other || (value && !known) ? 'Other' : value || t('Choose {label}', { label: t(label) })}</Text><Text style={ui.link}>⌄</Text></Pressable>
    {(other || (value && !known)) && <Field label={t('Other {label}', { label: t(label) })} placeholder={t('Enter {label}', { label: t(label) })} value={value} onChangeText={onChange} editable={!disabled} maxLength={120} autoCorrect={false} />}
    {open && <ApplianceModal title={t('Choose {label}', { label: t(label) })} onClose={() => setOpen(false)}>
      {[...options, 'Other'].map(option => <Pressable key={option} accessibilityRole="radio" accessibilityLabel={option} accessibilityState={{ checked: option === 'Other' ? other || (!!value && !known) : !other && known === option }} onPress={() => { const custom = option === 'Other'; setOther(custom); if (!custom || known) onChange(custom ? '' : option); setOpen(false) }} style={({ pressed }) => ({ minHeight: 48, paddingVertical: 14, borderBottomWidth: 1, borderColor: '#B3C9EA25', opacity: pressed ? 0.6 : 1 })}><Text style={{ color: '#EFF4FA', fontSize: 16 }}>{option}</Text></Pressable>)}
      <Button title="Cancel" secondary onPress={() => setOpen(false)} />
    </ApplianceModal>}
  </View>
}
