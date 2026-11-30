import { useRef, useState, type PropsWithChildren } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View, type TextInputProps } from '../appearance/primitives'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BlurTargetView } from 'expo-blur'
import { GlassBackground, GlassBackgroundContext } from './Glass'
import Svg, { Path } from '../appearance/graphics'

export function BackButton({ onPress, disabled = false, arrowOnly = false }: { onPress: () => void; disabled?: boolean; arrowOnly?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel="Go back" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [ui.back, pressed && { backgroundColor: '#FFD39724', transform: [{ scale: 0.97 }] }, disabled && { opacity: 0.45 }]}>
    <Svg width={arrowOnly ? 28 : 19} height={arrowOnly ? 28 : 19} viewBox="0 0 24 24" fill="none"><Path d="M19 12H5m7-7-7 7 7 7" stroke="#FFD399" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /></Svg>{!arrowOnly && <Text style={ui.backText}>Back</Text>}
  </Pressable>
}

export function Page({ children, title, onBack, backDisabled, arrowBack = false, formLayout = false, growContent = false, footer, headerRight }: PropsWithChildren<{ title?: string; onBack?: () => void; backDisabled?: boolean; arrowBack?: boolean; formLayout?: boolean; growContent?: boolean; headerRight?: React.ReactNode; footer?: React.ReactNode }>) {
  const ref = useRef<View | null>(null)
  const insets = useSafeAreaInsets()
  return <GlassBackgroundContext.Provider value={ref}><View style={ui.page}>
    <BlurTargetView ref={ref} style={StyleSheet.absoluteFill}><GlassBackground /></BlurTargetView>
    {formLayout && <View style={{ paddingTop: Math.max(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0) + 12, paddingBottom: 8, paddingLeft: insets.left + 24, paddingRight: insets.right + 24, backgroundColor: '#0B142B', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>{onBack && <BackButton onPress={onBack} disabled={backDisabled} arrowOnly={arrowBack} />}{headerRight}</View>}
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : formLayout ? 'height' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[ui.content, growContent && { flexGrow: 1 }, formLayout && { maxWidth: 720 }, { paddingLeft: insets.left + 24, paddingRight: insets.right + 24, paddingTop: formLayout ? 0 : Math.max(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0) + 18, paddingBottom: footer ? 24 : insets.bottom + 32 }]}>
        {!formLayout && onBack && <BackButton onPress={onBack} disabled={backDisabled} arrowOnly={arrowBack} />}
        {!!title && <Text accessibilityRole="header" style={ui.title}>{title}</Text>}{children}
      </ScrollView>
      {footer && <View style={{ paddingBottom: insets.bottom + 12, paddingLeft: insets.left + 24, paddingRight: insets.right + 24, paddingTop: 8, backgroundColor: '#111E33', borderTopWidth: 1, borderTopColor: '#B3C9EA40' }}><View style={{ width: '100%', maxWidth: 672, alignSelf: 'center' }}>{footer}</View></View>}
    </KeyboardAvoidingView>
  </View></GlassBackgroundContext.Provider>
}
export function Button({ title, onPress, busy, disabled, secondary, destructive, translateCopy = true }: { title: string; onPress: () => void; busy?: boolean; disabled?: boolean; secondary?: boolean; destructive?: boolean; translateCopy?: boolean }) {
  return <Pressable translateCopy={translateCopy} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: busy || disabled, busy }} disabled={busy || disabled} onPress={onPress}
    style={({ pressed }) => [ui.button, secondary && ui.secondary, destructive && { backgroundColor: '#FF8E8126', borderWidth: 1, borderColor: '#FF8E8180' }, (busy || disabled || pressed) && { opacity: 0.65 }]}>
    {busy && <ActivityIndicator color={secondary ? '#FFB64F' : '#241609'} />}<Text translateCopy={translateCopy} style={[ui.buttonText, secondary && ui.link, destructive && { color: '#FFB7AC' }]}>{title}</Text>
  </Pressable>
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const [focused, setFocused] = useState(false)
  return <View style={{ marginTop: 16 }}><Text style={ui.label}>{label}</Text><TextInput {...props} accessibilityLabel={label} placeholderTextColor="#8394AD" onFocus={event => { setFocused(true); props.onFocus?.(event) }} onBlur={event => { setFocused(false); props.onBlur?.(event) }} style={[ui.input, props.multiline && { minHeight: 130, textAlignVertical: 'top' }, props.style, focused && ui.inputFocused]} /></View>
}
export function Message({ text, error = false, translateCopy = true }: { text: string; error?: boolean; translateCopy?: boolean }) {
  return text ? <Text translateCopy={translateCopy} accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite" style={[ui.message, error && { color: '#FFB7AC' }]}>{text}</Text> : null
}
export const ui = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#060C1D' }, content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 24 },
  title: { color: '#EFF4FA', fontSize: 30, fontWeight: '600', marginVertical: 18 }, body: { color: '#BCCADE', fontSize: 13, lineHeight: 22 },
  label: { color: '#D4DFF0', marginBottom: 8, fontSize: 12 }, input: { color: '#EFF4FA', backgroundColor: '#15243C99', borderWidth: 1, borderColor: '#B3C9EA40', borderRadius: 14, padding: 14, fontSize: 15, minHeight: 50 },
  inputFocused: { borderColor: '#81DFC6', backgroundColor: '#193345CC' },
  button: { minHeight: 49, marginTop: 16, padding: 14, borderRadius: 14, backgroundColor: '#FF9B1B', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 },
  buttonText: { color: '#241609', fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'center' }, secondary: { backgroundColor: '#E0EBFF0C', borderWidth: 1, borderColor: '#B3C9EA40' },
  link: { color: '#FFBE69', fontSize: 12, fontWeight: '600' }, back: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 9, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: '#C4DEFF40', backgroundColor: '#B3D5FF0D' }, backText: { color: '#FFD399', fontSize: 14, fontWeight: '600' },
  message: { color: '#81DFC6', fontSize: 12, lineHeight: 20, marginTop: 14 }, row: { flexDirection: 'row', gap: 10 }, card: { padding: 20, borderRadius: 22, marginTop: 16 },
})
