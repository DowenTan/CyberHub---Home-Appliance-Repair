import { useAppearance } from '../appearance/AppearanceProvider'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from '../appearance/primitives'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Path } from '../appearance/graphics'
import { Path as BrandPath } from 'react-native-svg'
import { Button, ui } from '../shared/ui'
import { GlassCard } from '../shared/Glass'

export function AuthField({ label, invalid, attempt, passwordField = false, strengthColor, ...props }: TextInputProps & { label: string; invalid?: boolean; attempt: number; passwordField?: boolean; strengthColor?: string }) {
  const { t } = useAppearance()
  const [focused, setFocused] = useState(false)
  const [visible, setVisible] = useState(false)
  const offset = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') setVisible(false) })
    return () => listener.remove()
  }, [])
  useEffect(() => {
    let active = true
    if (invalid && attempt) void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active || reduced) return
      Animated.sequence([5, -5, 3, -3, 0].map(toValue => Animated.timing(offset, { toValue, duration: 55, useNativeDriver: Platform.OS !== 'web' }))).start()
    }).catch(() => {})
    return () => { active = false; offset.stopAnimation(); offset.setValue(0) }
  }, [attempt, invalid, offset])
  return <Animated.View style={{ marginTop: 16, transform: [{ translateX: offset }] }}>
    <Text style={ui.label}>{label}</Text>
    <View style={s.fieldRow}>
      <TextInput {...props} accessibilityLabel={label} aria-invalid={invalid || undefined} placeholderTextColor="#8394AD" secureTextEntry={passwordField && !visible}
        onFocus={event => { setFocused(true); props.onFocus?.(event) }} onBlur={event => { setFocused(false); setVisible(false); props.onBlur?.(event) }}
        style={[ui.input, { flex: 1 }, passwordField && { paddingRight: 56 }, focused && ui.inputFocused, focused && strengthColor ? { borderColor: strengthColor } : undefined, invalid && { borderColor: '#FF9689' }]} />
      {passwordField && <Pressable accessibilityRole="button" accessibilityLabel={t(visible ? 'Hide {label}' : 'Show {label}', { label: t(label) })} accessibilityState={{ disabled: props.editable === false }} disabled={props.editable === false} onPress={() => setVisible(value => !value)} style={s.eye}>
        <Svg width={22} height={22} viewBox="0 0 24 24" fill="none"><Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" stroke="#FFBE69" strokeWidth={1.7} /><Circle cx={12} cy={12} r={3} stroke="#FFBE69" strokeWidth={1.7} />{!visible && <Path d="m3 3 18 18" stroke="#FFBE69" strokeWidth={1.7} />}</Svg>
      </Pressable>}
    </View>
  </Animated.View>
}

export function GoogleMark() {
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Svg width={20} height={20} viewBox="0 0 24 24">
    <BrandPath fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-1.99 3.02v2.51h3.23c1.89-1.74 2.98-4.31 2.98-7.36Z" />
    <BrandPath fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.23-2.51c-.9.6-2.05.96-3.39.96-2.6 0-4.8-1.76-5.59-4.12H3.07v2.59A10 10 0 0 0 12 22Z" />
    <BrandPath fill="#FBBC05" d="M6.41 13.92a6 6 0 0 1 0-3.84V7.49H3.07a10 10 0 0 0 0 9.02l3.34-2.59Z" />
    <BrandPath fill="#EA4335" d="M12 5.96c1.47 0 2.79.51 3.83 1.51l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.49l3.34 2.59C7.2 7.72 9.4 5.96 12 5.96Z" />
  </Svg></View>
}

export function RegistrationReview({ visible, name, email, accountType = 'customer', employeeCode, busy, onCancel, onConfirm }: { visible: boolean; name: string; email: string; accountType?: 'customer' | 'technician'; employeeCode?: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const insets = useSafeAreaInsets()
  function close() { if (!busy) onCancel() }
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
    <View style={[s.overlay, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20, paddingLeft: insets.left + 20, paddingRight: insets.right + 20 }]}>
      <GlassCard style={s.dialog}>
        <ScrollView accessibilityViewIsModal keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24 }}>
          <Text accessibilityRole="header" style={s.title}>Check Your Information</Text>
          <Text style={ui.body}>Check your details before creating your account.</Text>
          <Text style={s.label}>Account type</Text><Text translateCopy={false} style={s.value}>{accountType === 'technician' ? 'Field Technician' : 'Customer (Home Member)'}</Text>
          {accountType === 'technician' && !!employeeCode && <>
            <Text style={s.label}>Technician ID / Employee Code</Text><Text translateCopy={false} style={s.value}>{employeeCode}</Text>
          </>}
          <Text style={s.label}>Full name</Text><Text translateCopy={false} style={s.value}>{name}</Text>
          <Text style={s.label}>Email address</Text><Text translateCopy={false} style={s.value}>{email}</Text>
          <Text style={s.label}>Password</Text><Text style={s.value}>Hidden for your security</Text>
          <Button title="Confirm" busy={busy} onPress={onConfirm} />
          <Button title="Cancel" secondary disabled={busy} onPress={close} />
        </ScrollView>
      </GlassCard>
    </View>
  </Modal>
}
const s = StyleSheet.create({
  fieldRow: { flexDirection: 'row', alignItems: 'center' }, eye: { position: 'absolute', right: 3, width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#030916DD' }, dialog: { width: '100%', maxWidth: 480, maxHeight: '100%', borderRadius: 26 },
  title: { color: '#EFF4FA', fontSize: 26, fontWeight: '600', marginBottom: 10 }, label: { color: '#FFD399', fontSize: 15, marginTop: 22, marginBottom: 8 }, value: { color: '#EFF4FA', fontSize: 18, lineHeight: 27 },
})

export function PasskeyEntry({ disabled, onPress, native = false }: { disabled: boolean; onPress: () => void; native?: boolean }) {
  const [supported, setSupported] = useState(false)
  useEffect(() => {
    let active = true
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.isSecureContext && typeof PublicKeyCredential !== 'undefined') {
      void Promise.resolve().then(() => PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()).then(value => { if (active) setSupported(value === true) }).catch(() => {})
    }
    return () => { active = false }
  }, [])
  if (!supported && !native) return null
  return <Pressable accessibilityRole="button" accessibilityLabel={native ? 'Sign in with passkey' : 'Sign in with passkey, preview only'} disabled={disabled} onPress={onPress} style={({ pressed }) => [ui.secondary, { minHeight: 52, borderRadius: 18, marginTop: 12, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, opacity: pressed || disabled ? 0.65 : 1 }]}>
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none"><Path d="M15 10a5 5 0 1 0-5 5l3 3h3v3h4v-4l-5-5Z" stroke="#FFD399" strokeWidth={1.8} /></Svg>
    <View><Text style={{ color: '#EFF4FA', fontSize: 16 }}>Sign in with passkey</Text>{!native && <Text style={{ color: '#FFBE69', fontSize: 12 }}>Preview only</Text>}</View>
  </Pressable>
}
