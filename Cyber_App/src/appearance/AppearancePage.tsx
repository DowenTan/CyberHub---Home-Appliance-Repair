import { createElement, useRef } from 'react'
import { Text as NativeText, View as NativeView } from 'react-native'
import { Platform, Pressable, Text, View } from './primitives'
import { useAppearance } from './AppearanceProvider'
import { accentNames, createTokens, locales, type ThemeChoice } from './tokens'
import { GlassCard } from '../shared/Glass'
import { Message, Page, ui } from '../shared/ui'
export const languageOptions = [['System Default', 'Device'], ['English (US)', 'US'], ['English (UK)', 'UK'], ['Bahasa Melayu', 'MY'], ['Chinese Simplified', '简体'], ['Chinese Traditional', '繁體']] as const
export default function AppearancePage({ screen, onBack }: { screen: 'Theme' | 'Text Size' | 'Language'; onBack: () => void }) {
  const { preferences, tokens, update, error, t } = useAppearance()
  const track = useRef({ width: 1, origin: 0 })
  const setSize = (value: number) => update({ textSize: Math.max(1, Math.min(1.5, Math.round(value * 10) / 10)) })
  const choose = (label: string, selected: boolean, onPress: () => void, hint?: string) => <Pressable key={label} accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected} accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ padding: 18, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12, borderRadius: 18, borderWidth: selected ? 2 : 1, borderColor: selected ? tokens.accentText : tokens.border, backgroundColor: selected ? tokens.accentContainer : tokens.surface, opacity: pressed ? 0.8 : 1 })}><View style={{ flex: 1 }}><Text style={{ color: tokens.text, fontSize: 17, fontWeight: '600' }}>{label}</Text>{hint && <Text style={ui.body}>{hint}</Text>}</View><Text style={{ color: tokens.accentText, fontSize: 22 }}>{selected ? '●' : '○'}</Text></Pressable>
  return <Page title={screen} onBack={onBack} arrowBack growContent>
    {screen === 'Theme' && <>
      <Text style={ui.body}>Light, dark or system. Changes apply immediately.</Text>
      {(['System', 'Light', 'Dark'] as const).map(label => choose(label, preferences.theme === label.toLowerCase(), () => update({ theme: label.toLowerCase() as ThemeChoice }), label === 'System' ? 'Follow your device appearance' : label === 'Light' ? 'Frosted surfaces with Midnight text' : 'Midnight surfaces with soft highlights'))}
      <GlassCard style={ui.card}><Text style={[ui.title, { fontSize: 22 }]}>Accent color</Text><Text style={ui.body}>Keep Ember or choose another CyberHub accent.</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 20 }}>{accentNames.map(name => {
        const swatch = createTokens(tokens.mode, name)
        return <Pressable key={name} accessibilityRole="radio" accessibilityLabel={name[0].toUpperCase() + name.slice(1)} accessibilityState={{ checked: preferences.accent === name }} aria-checked={preferences.accent === name} onPress={() => update({ accent: name })} style={{ alignItems: 'center', gap: 8, minWidth: 56, minHeight: 76 }}><NativeView style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: swatch.accent, borderWidth: 2, borderColor: preferences.accent === name ? tokens.text : tokens.border, alignItems: 'center', justifyContent: 'center' }}><NativeText style={{ color: swatch.onAccent, fontSize: 24 }}>{preferences.accent === name ? '✓' : ''}</NativeText></NativeView><Text style={ui.body}>{name[0].toUpperCase() + name.slice(1)}</Text></Pressable>
      })}</View></GlassCard>
    </>}
    {screen === 'Text Size' && <View style={{ flex: 1, justifyContent: 'space-between', gap: 32, minHeight: 420 }}>
      <Text style={[ui.title, { fontSize: 23, textAlign: 'center' }]}>Can I change the text size?</Text>
      <NativeText accessibilityLiveRegion="polite" style={{ color: tokens.text, fontSize: 36 * preferences.textSize, lineHeight: 46 * preferences.textSize, textAlign: 'center', fontWeight: '600', flexShrink: 1 }}>{t('Yes you can!')}</NativeText>
      <GlassCard style={[ui.card, { padding: 24 }]}><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: tokens.text, fontSize: 14 }}>A</Text><Text style={{ color: tokens.text, fontSize: 28 }}>A</Text></View>
        {Platform.OS === 'web' ? createElement('input', { type: 'range', min: 1, max: 1.5, step: 0.1, value: preferences.textSize, 'aria-label': t('Text size'), 'aria-valuetext': Math.round(preferences.textSize * 100) + '%', onChange: (event: { target: { value: string } }) => setSize(Number(event.target.value)), style: { width: '100%', height: 48, accentColor: tokens.accentText, cursor: 'pointer' } }) : <View accessible accessibilityRole="adjustable" accessibilityLabel="Text size" accessibilityValue={{ min: 100, max: 150, now: Math.round(preferences.textSize * 100), text: Math.round(preferences.textSize * 100) + '%' }} accessibilityActions={[{ name: 'increment', label: 'Increase text size' }, { name: 'decrement', label: 'Decrease text size' }]} onAccessibilityAction={event => setSize(preferences.textSize + (event.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))} onLayout={event => { track.current.width = event.nativeEvent.layout.width }} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => { track.current.origin = event.nativeEvent.pageX - event.nativeEvent.locationX; setSize(1 + 0.5 * event.nativeEvent.locationX / track.current.width) }} onResponderMove={event => setSize(1 + 0.5 * (event.nativeEvent.pageX - track.current.origin) / track.current.width)} style={{ height: 56, justifyContent: 'center' }}><View pointerEvents="none" style={{ height: 6, borderRadius: 3, backgroundColor: tokens.border }} /><View pointerEvents="none" style={{ position: 'absolute', left: (((preferences.textSize - 1) / 0.5 * 90) + '%') as `${number}%`, width: 28, height: 28, borderRadius: 14, backgroundColor: tokens.accent }} /></View>}
        <Text style={[ui.body, { textAlign: 'center' }]}>{Math.round(preferences.textSize * 100)}<Text>% · Also respects your device text size</Text></Text>
      </GlassCard>
    </View>}
    {screen === 'Language' && languageOptions.map(([label, region], index) => choose(label, preferences.locale === locales[index], () => update({ locale: locales[index] }), region))}
    <Message text={error} error />
  </Page>
}
