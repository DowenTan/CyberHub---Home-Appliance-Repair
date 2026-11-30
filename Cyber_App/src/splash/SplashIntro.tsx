import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, View, useWindowDimensions } from 'react-native'
import motion from './motion.json'

const logo = require('../../assets/cyber_app_screen.png')
type Track = keyof typeof motion.tracks

// Play the startup animation.
export default function SplashIntro({ onComplete }: { onComplete: () => void }) {
  const { width, height } = useWindowDimensions()
  const clock = useRef(new Animated.Value(0)).current
  const complete = useRef(onComplete)
  complete.current = onComplete
  const [loaded, setLoaded] = useState(false)
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null)

  useEffect(() => {
    let active = true
    AccessibilityInfo.isReduceMotionEnabled().then(
      value => { if (active) setReduceMotion(value) },
      () => { if (active) setReduceMotion(false) },
    )
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
    return () => { active = false; listener.remove() }
  }, [])

  useEffect(() => {
    // Wait for the image before playing.
    if (!loaded || reduceMotion === null) return
    if (reduceMotion) {
      const timer = setTimeout(() => complete.current(), 1000)
      return () => clearTimeout(timer)
    }
    clock.setValue(0)
    const animation = Animated.timing(clock, {
      toValue: motion.duration, duration: motion.duration,
      easing: Easing.linear, useNativeDriver: true,
    })
    animation.start(({ finished }) => { if (finished) complete.current() })
    return () => animation.stop()
  }, [clock, loaded, reduceMotion])

  useEffect(() => {
    const timeout = setTimeout(() => complete.current(), 10000)
    return () => clearTimeout(timeout)
  }, [])

  const track = (name: Track) => clock.interpolate({
    inputRange: motion.tracks[name].map(point => point[0]),
    outputRange: motion.tracks[name].map(point => point[1]),
    extrapolate: 'clamp',
  })
  const size = Math.min(width * 0.84, height * 0.58, 380)
  const ratio = size / motion.width
  const fullHeight = motion.height * ratio
  const split = motion.wordmarkTop * ratio
  const still = reduceMotion !== false

  return (
    <View style={styles.root} accessible accessibilityLabel="CyberHub">
      <Animated.View style={{ opacity: reduceMotion === null ? 0 : still ? 1 : track('opacity') }}>
        <Animated.View style={{ width: size, height: fullHeight, transform: [
          { translateY: still ? 0 : track('rise') },
          { scale: still ? 1 : track('scale') },
        ] }}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: still ? 0 : track('glow') }]}>
            {Array.from({ length: 28 }, (_, i) => {
              const diameter = size * (1.35 - i * 0.035)
              return <View key={i} style={{ position: 'absolute', width: diameter, height: diameter,
                left: (size - diameter) / 2, top: split * 0.48 - diameter / 2,
                borderRadius: diameter / 2, backgroundColor: 'rgba(21,154,255,0.018)' }} />
            })}
          </Animated.View>
          <View style={{ width: size, height: split, overflow: 'hidden' }}>
            <Image source={logo} fadeDuration={0} onLoad={() => setLoaded(true)} onError={() => complete.current()}
              style={{ width: size, height: fullHeight }} resizeMode="contain" />
          </View>
          <Animated.View style={{ position: 'absolute', top: split, width: size,
            height: fullHeight - split, overflow: 'hidden', opacity: still ? 1 : track('textOpacity'),
            transform: [{ translateY: still ? 0 : track('textRise') }] }}>
            <Image source={logo} fadeDuration={0} resizeMode="contain"
              style={{ position: 'absolute', top: -split, width: size, height: fullHeight }} />
          </Animated.View>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: still ? 0 : track('lightning') }]}>
            {motion.bolts.flatMap((points, bolt) => points.slice(1).flatMap(([x2, y2], index) => {
              const [x1, y1] = points[index]
              const length = Math.hypot(x2 - x1, y2 - y1) * ratio
              const angle = `${Math.atan2(y2 - y1, x2 - x1)}rad`
              return [[9, '#139BFF', 0.18], [4, '#52D6FF', 0.7], [1.5, '#E5FAFF', 1]].map(([thickness, color, opacity], layer) => {
                const stroke = Number(thickness) * ratio
                return <View key={`${bolt}-${index}-${layer}`} style={{ position: 'absolute',
                  left: (x1 + x2) / 2 * ratio - length / 2, top: (y1 + y2) / 2 * ratio - stroke / 2,
                  width: length, height: stroke, borderRadius: stroke / 2,
                  backgroundColor: String(color), opacity: Number(opacity), transform: [{ rotate: angle }] }} />
              })
            }))}
          </Animated.View>
        </Animated.View>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,
        { backgroundColor: '#C5EAFF', opacity: still ? 0 : track('flash') }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: motion.background },
})
