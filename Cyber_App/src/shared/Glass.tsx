import { useAppearance } from '../appearance/AppearanceProvider'
import { createContext, useContext, useEffect, useState, type PropsWithChildren, type RefObject } from 'react'
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from '../appearance/primitives'
import { BlurView } from 'expo-blur'
import { LinearGradient } from 'expo-linear-gradient'
import Svg, { Defs, Ellipse, RadialGradient, Stop } from '../appearance/graphics'

export const GlassBackgroundContext = createContext<RefObject<View | null> | undefined>(undefined)
const ReducedGlassContext = createContext(false)

export function GlassAccessibility({ children }: PropsWithChildren) {
  const [reduced, setReduced] = useState(Platform.OS === 'ios')
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    let active = true
    AccessibilityInfo.isReduceTransparencyEnabled().then(value => { if (active) setReduced(value) }, () => {})
    const listener = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduced)
    return () => { active = false; listener.remove() }
  }, [])
  return <ReducedGlassContext.Provider value={reduced}>{children}</ReducedGlassContext.Provider>
}

export function GlassBackground() {
  const { tokens } = useAppearance()
  const light = tokens.mode === 'light'
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <LinearGradient colors={light ? ['#EDF4FC', '#E8EFF8', '#F6EFE8'] : ['#0B142B', '#111B32', '#070E20']} style={StyleSheet.absoluteFill} />
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 400 900" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <RadialGradient id="blue"><Stop offset="0" stopColor="#528ECB" stopOpacity={light ? 0.16 : 0.55} /><Stop offset="1" stopColor="#528ECB" stopOpacity="0" /></RadialGradient>
        <RadialGradient id="amber"><Stop offset="0" stopColor="#DA8B51" stopOpacity={light ? 0.15 : 0.38} /><Stop offset="1" stopColor="#DA8B51" stopOpacity="0" /></RadialGradient>
        <RadialGradient id="violet"><Stop offset="0" stopColor="#8476C5" stopOpacity={light ? 0.12 : 0.34} /><Stop offset="1" stopColor="#8476C5" stopOpacity="0" /></RadialGradient>
      </Defs>
      <Ellipse cx="365" cy="170" rx="250" ry="310" fill="url(#blue)" />
      <Ellipse cx="5" cy="410" rx="240" ry="280" fill="url(#violet)" />
      <Ellipse cx="385" cy="640" rx="220" ry="310" fill="url(#amber)" />
      <Ellipse cx="15" cy="920" rx="290" ry="250" fill="url(#blue)" />
    </Svg>
  </View>
}

export function GlassLayer({ blurTarget, intensity = 28 }: { blurTarget?: RefObject<View | null>; intensity?: number } = {}) {
  const { tokens } = useAppearance()
  const light = tokens.mode === 'light'
  const target = useContext(GlassBackgroundContext)
  const reduced = useContext(ReducedGlassContext)
  const fallback = reduced || (Platform.OS === 'android' && Number(Platform.Version) < 31)
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: fallback ? tokens.surface : light ? 'rgba(246,249,254,0.86)' : 'rgba(17,30,51,0.62)' }]}>
    {!fallback && <BlurView blurTarget={blurTarget ?? target} blurMethod="dimezisBlurViewSdk31Plus" intensity={intensity} tint={light ? 'light' : 'dark'} style={StyleSheet.absoluteFill} />}
    <LinearGradient colors={light ? ['rgba(255,255,255,0.34)', 'rgba(236,243,253,0.14)', 'rgba(203,219,241,0.12)'] : ['rgba(222,237,255,0.17)', 'rgba(118,149,191,0.06)', 'rgba(9,20,41,0.18)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
    <View style={styles.highlight} />
  </View>
}

export function GlassCard({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}><GlassLayer />{children}</View>
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(203,224,255,0.25)', backgroundColor: 'rgba(17,30,51,0.18)', boxShadow: '0 12px 28px rgba(0,0,0,0.15)' },
  highlight: { position: 'absolute', left: '12%', right: '12%', top: 0, height: 1, backgroundColor: 'rgba(238,246,255,0.3)' },
})
