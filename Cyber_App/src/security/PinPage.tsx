import { useEffect, useState } from 'react'
import { AppState, BackHandler, Text, TextInput, View } from '../appearance/primitives'
import { Button, Message, Page, ui } from '../shared/ui'
import { GlassCard } from '../shared/Glass'
import { pinError, pinUnavailable } from './capabilities'

export default function PinPage({ onBack }: { onBack: () => void }) {
  const [pin, setPin] = useState(''), [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState(''), [notice, setNotice] = useState('')
  const clear = () => { setPin(''); setConfirmation(''); setError(''); setNotice('') }
  const back = () => { clear(); onBack() }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    const background = AppState.addEventListener('change', state => { if (state !== 'active') clear() })
    return () => { listener.remove(); background.remove() }
  }, [onBack])
  const field = (label: string, value: string, change: (value: string) => void) => <View style={{ marginTop: 24 }}>
    <Text style={ui.label}>{label}</Text>
    <View style={{ minHeight: 56, position: 'relative' }}>
      <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: 6 }}>{Array.from({ length: 6 }, (_, index) => <View key={index} style={{ flex: 1, minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: value.length === index ? '#FFD399' : '#B3C9EA66', backgroundColor: '#15243CEE', justifyContent: 'center', alignItems: 'center' }}><Text style={{ color: '#EFF4FA', fontSize: 22 }}>{value.length > index ? '●' : ''}</Text></View>)}</View>
      <TextInput accessibilityLabel={label} accessibilityHint="Six digits. UI preview only; do not enter a PIN you use elsewhere." value={value} onChangeText={text => change(text.replace(/[^0-9]/g, '').slice(0, 6))} secureTextEntry keyboardType="number-pad" inputMode="numeric" maxLength={6} autoComplete="off" autoCorrect={false} textContentType="none" contextMenuHidden caretHidden selectionColor="transparent" style={{ position: 'absolute', inset: 0, color: 'transparent', backgroundColor: 'transparent', fontSize: 20 }} />
    </View>
  </View>
  const check = () => {
    const problem = pinError(pin, confirmation)
    setError(problem); setNotice('')
    if (!problem) { setPin(''); setConfirmation(''); setNotice('PINs match. Preview complete. No PIN was saved and App PIN remains off.') }
  }
  return <Page title="Set PIN" onBack={back} arrowBack formLayout>
    <Text style={ui.body}>UI preview only. Use test digits, not a PIN you use elsewhere.</Text>
    <Message text={pinUnavailable} />
    <GlassCard style={ui.card}>
      {field('Six-digit PIN', pin, value => { setPin(value); setConfirmation(''); setError(''); setNotice('') })}
      {pin.length === 6 && field('Confirmation Code', confirmation, value => { setConfirmation(value); setError(''); setNotice('') })}
      <Message text={error} error /><Message text={notice} />
      <Button title="Check PIN preview" onPress={check} />
      <Button title="Cancel" secondary onPress={back} />
    </GlassCard>
  </Page>
}
