import { useEffect, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from '../appearance/primitives'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GlassBackground } from './Glass'

// Keep a stable branded surface while short waits resolve without a spinner flash.
export default function StartupLoading() {
  const insets = useSafeAreaInsets()
  const [showProgress, setShowProgress] = useState(false)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const progress = setTimeout(() => setShowProgress(true), 250)
    const hint = setTimeout(() => setSlow(true), 8000)
    return () => { clearTimeout(progress); clearTimeout(hint) }
  }, [])
  return <View style={styles.root} accessibilityLabel="Loading CyberHub" accessibilityState={{ busy: true }}>
    <GlassBackground />
    <View style={[styles.content, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.brand}>CyberHub</Text>
      <View style={styles.progress}>{showProgress && <ActivityIndicator color="#FFB64F" accessibilityLabel="Loading" />}</View>
      <Text style={styles.hint} accessibilityLiveRegion="polite">{slow ? 'Taking a little longer. Check your connection.' : ' '}</Text>
    </View>
  </View>
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#060C1D' },
  content: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28 },
  brand: { color: '#EFF4FA', fontSize: 28, fontWeight: '600' },
  progress: { height: 48, justifyContent: 'center' },
  hint: { color: '#BCCADE', fontSize: 14, lineHeight: 22, textAlign: 'center', minHeight: 44, maxWidth: 320 },
})
