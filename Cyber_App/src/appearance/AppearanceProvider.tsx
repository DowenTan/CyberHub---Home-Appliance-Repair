import 'expo-sqlite/localStorage/install'
import { createContext, useContext, useRef, useState, type PropsWithChildren } from 'react'
import { useColorScheme } from 'react-native'
import { createTokens, defaults, parsePreferences, preferenceKey, resolveTheme, type Preferences } from './tokens'
import { resolveLocale, translate } from './translations'
type CopyValues = Record<string, string | number>
const defaultContext = { preferences: defaults, tokens: createTokens('dark', 'ember'), error: '', update: (_patch: Partial<Preferences>) => {}, locale: 'en-US' as ReturnType<typeof resolveLocale>, t: (text: string, values?: CopyValues) => translate('en-US', text, values) }
const Context = createContext(defaultContext)
export function AppearanceProvider({ children }: PropsWithChildren) {
  const [initial] = useState(() => { try { return { preferences: parsePreferences(localStorage.getItem(preferenceKey)), error: '' } } catch { return { preferences: defaults, error: 'Appearance preferences could not be loaded. Changes may not persist on this device.' } } })
  const [preferences, setPreferences] = useState(initial.preferences)
  const [error, setError] = useState(initial.error)
  const latest = useRef(initial.preferences)
  const system = useColorScheme()
  const tokens = createTokens(resolveTheme(preferences.theme, system), preferences.accent)
  const update = (patch: Partial<Preferences>) => {
    const next = parsePreferences(JSON.stringify({ ...latest.current, ...patch }))
    latest.current = next
    setPreferences(next)
    try { localStorage.setItem(preferenceKey, JSON.stringify(next)); setError('') } catch { setError('Applied for this session only. Could not save preferences on this device.') }
  }
  const locale = resolveLocale(preferences.locale)
  const t = (text: string, values?: CopyValues) => translate(locale, text, values)
  return <Context.Provider value={{ preferences, tokens, error, update, locale, t }}>{children}</Context.Provider>
}
export const useAppearance = () => useContext(Context)
