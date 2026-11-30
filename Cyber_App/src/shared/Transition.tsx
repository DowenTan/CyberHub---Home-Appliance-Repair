import { useEffect, useRef, type PropsWithChildren } from 'react'
import { AccessibilityInfo, Animated, Platform } from '../appearance/primitives'

export function Transition({ children, identity, fill = false, grow = false }: PropsWithChildren<{ identity: string; fill?: boolean; grow?: boolean }>) {
  const progress = useRef(new Animated.Value(1)).current
  useEffect(() => {
    let active = true
    const play = (reduced: boolean) => {
      progress.stopAnimation()
      if (reduced) { progress.setValue(1); return }
      progress.setValue(0)
      Animated.timing(progress, { toValue: 1, duration: 240, useNativeDriver: Platform.OS !== 'web' }).start()
    }
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) play(value) }).catch(() => {})
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', play)
    return () => { active = false; listener.remove(); progress.stopAnimation() }
  }, [identity, progress])
  return <Animated.View style={[fill && { flex: 1 }, grow && { flexGrow: 1, flexShrink: 0 }, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>{children}</Animated.View>
}
