import { Platform, StyleSheet, Text, UIManager, View } from './appearance/primitives'

export function missingNativeViews() {
  if (Platform.OS === 'web') return []
  const required = ['RNCSafeAreaProvider', 'RNCSafeAreaView', Platform.OS === 'android' ? 'RNSVGSvgViewAndroid' : 'RNSVGSvgView']
  return required.filter(name => !UIManager.hasViewManagerConfig(name))
}

export function NativeBuildRequired({ missing }: { missing: string[] }) {
  return <View style={styles.page}>
    <Text accessibilityRole="header" style={styles.title}>Update your CyberHub app</Text>
    <Text style={styles.body}>This installed build is missing components needed to display CyberHub. Install the latest development APK, then reconnect to the development server.</Text>
    <Text style={styles.body}>Reloading JavaScript cannot update the installed native components.</Text>
    <Text selectable style={styles.details}><Text>Missing components: </Text>{missing.join(', ')}</Text>
  </View>
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 32, backgroundColor: '#07182B', gap: 18 },
  title: { color: '#FF9B1B', fontSize: 26, fontWeight: '700' },
  body: { color: '#E6EDF7', fontSize: 16, lineHeight: 25 },
  details: { color: '#AEBFD4', fontSize: 12, lineHeight: 19 },
})
