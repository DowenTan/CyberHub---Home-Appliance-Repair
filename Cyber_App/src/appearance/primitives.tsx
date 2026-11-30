import { forwardRef } from 'react'
import * as Native from 'react-native'
import { useAppearance } from './AppearanceProvider'
import { legacyColor, type Tokens } from './tokens'
export * from 'react-native'
export type View = Native.View
export type Text = Native.Text
export type ScrollView = Native.ScrollView
export type TextInput = Native.TextInput
export function appearanceStyle(style: any, tokens: Tokens, scale: number, text = false) {
  const flat = Native.StyleSheet.flatten(style)
  if (!flat) return flat
  const result = { ...flat }
  for (const key of Object.keys(result)) {
    if (key === 'color' || key === 'textDecorationColor') result[key] = legacyColor(result[key], tokens, 'text')
    else if (key === 'backgroundColor') result[key] = legacyColor(result[key], tokens, 'background')
    else if (/^border.*Color$/.test(key)) result[key] = legacyColor(result[key], tokens, 'border')
  }
  if (text) for (const key of ['fontSize', 'lineHeight']) if (typeof result[key] === 'number') result[key] *= scale
  return result
}
export const View = forwardRef<Native.View, Native.ViewProps>((props, ref) => { const { tokens, preferences, t } = useAppearance(); return <Native.View {...props} ref={ref} accessibilityLabel={props.accessibilityLabel && t(props.accessibilityLabel)} accessibilityHint={props.accessibilityHint && t(props.accessibilityHint)} accessibilityActions={props.accessibilityActions?.map(action => ({ ...action, label: action.label && t(action.label) }))} style={appearanceStyle(props.style, tokens, preferences.textSize)} /> })
export const Text = forwardRef<Native.Text, Native.TextProps & { translateCopy?: boolean }>((props, ref) => {
  const { tokens, preferences, t } = useAppearance()
  const { children, translateCopy = true, ...nativeProps } = props
  return <Native.Text {...nativeProps} ref={ref} accessibilityLabel={props.accessibilityLabel && t(props.accessibilityLabel)} accessibilityHint={props.accessibilityHint && t(props.accessibilityHint)} style={appearanceStyle(props.style, tokens, preferences.textSize, true)}>
    {translateCopy && typeof children === 'string' ? t(children) : children}
  </Native.Text>
})
export const TextInput = forwardRef<Native.TextInput, Native.TextInputProps>((props, ref) => {
  const { tokens, preferences, t } = useAppearance()
  return <Native.TextInput {...props} ref={ref} placeholder={props.placeholder && t(props.placeholder)} accessibilityLabel={props.accessibilityLabel && t(props.accessibilityLabel)} accessibilityHint={props.accessibilityHint && t(props.accessibilityHint)} placeholderTextColor={tokens.muted} selectionColor={tokens.accentText} style={appearanceStyle(props.style, tokens, preferences.textSize, true)} />
})
export const Pressable = forwardRef<Native.View, Native.PressableProps & { translateCopy?: boolean }>((props, ref) => {
  const { tokens, preferences, t } = useAppearance()
  const { translateCopy = true, ...nativeProps } = props
  return <Native.Pressable {...nativeProps} ref={ref} accessibilityLabel={props.accessibilityLabel && (translateCopy ? t(props.accessibilityLabel) : props.accessibilityLabel)} accessibilityHint={props.accessibilityHint && t(props.accessibilityHint)} style={state => appearanceStyle(typeof props.style === 'function' ? props.style(state) : props.style, tokens, preferences.textSize)} />
})
export const Image = forwardRef<Native.Image, Native.ImageProps>((props, ref) => {
  const { t } = useAppearance()
  return <Native.Image {...props} ref={ref} accessibilityLabel={props.accessibilityLabel && t(props.accessibilityLabel)} accessibilityHint={props.accessibilityHint && t(props.accessibilityHint)} />
})
export const ScrollView = forwardRef<Native.ScrollView, Native.ScrollViewProps>((props, ref) => { const { tokens, preferences } = useAppearance(); return <Native.ScrollView {...props} ref={ref} style={appearanceStyle(props.style, tokens, preferences.textSize)} contentContainerStyle={appearanceStyle(props.contentContainerStyle, tokens, preferences.textSize)} /> })

export function ActivityIndicator(props: Native.ActivityIndicatorProps) { const { tokens, t } = useAppearance(); return <Native.ActivityIndicator {...props} accessibilityLabel={props.accessibilityLabel && t(props.accessibilityLabel)} color={props.color ? legacyColor(props.color, tokens) : tokens.accentText} /> }
