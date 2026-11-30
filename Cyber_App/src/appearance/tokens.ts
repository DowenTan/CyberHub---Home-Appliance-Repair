export type ThemeChoice = 'system' | 'light' | 'dark'
export const accentNames = ['ember', 'ocean', 'jade', 'violet'] as const
export type Accent = typeof accentNames[number]
export const locales = ['system', 'en-US', 'en-GB', 'ms', 'zh-CN', 'zh-TW'] as const
export type LocaleChoice = typeof locales[number]
export type Preferences = { theme: ThemeChoice; accent: Accent; textSize: number; locale: LocaleChoice }
export const defaults: Preferences = { theme: 'system', accent: 'ember', textSize: 1, locale: 'system' }
export const preferenceKey = 'cyberhub.appearance.v1'
export function parsePreferences(raw: string | null): Preferences {
  try { const p = JSON.parse(raw || '{}'); return { theme: ['system', 'light', 'dark'].includes(p?.theme) ? p.theme : 'system', accent: accentNames.includes(p?.accent) ? p.accent : 'ember', textSize: typeof p?.textSize === 'number' && p.textSize >= 1 && p.textSize <= 1.5 ? Math.round(p.textSize * 10) / 10 : 1, locale: locales.includes(p?.locale) ? p.locale : 'system' } } catch { return { ...defaults } }
}
export function resolveTheme(choice: ThemeChoice, system: string | null | undefined): 'light' | 'dark' { return choice === 'system' ? system === 'dark' ? 'dark' : 'light' : choice }
export function createTokens(mode: 'light' | 'dark', accent: Accent) {
  const dark = mode === 'dark'
  const palette = { ember: { fill: '#FF9B1B', ink: '#241609', light: '#783800', bright: '#FFD399', container: '#FFF0D9' }, ocean: { fill: dark ? '#86C7FF' : '#1759A6', ink: dark ? '#071D33' : '#FFFFFF', light: '#174B88', bright: '#B4DCFF', container: '#E3F1FF' }, jade: { fill: dark ? '#81DFC6' : '#14664F', ink: dark ? '#09251D' : '#FFFFFF', light: '#13583F', bright: '#A2EBD8', container: '#DDF6ED' }, violet: { fill: dark ? '#C5B3FF' : '#6041A8', ink: dark ? '#201238' : '#FFFFFF', light: '#523488', bright: '#D7CAFF', container: '#F0E9FF' } }[accent]
  return { mode, accent: palette.fill, onAccent: palette.ink, accentText: dark ? palette.bright : palette.light, accentContainer: dark ? '#263246' : palette.container, background: dark ? '#060C1D' : '#ECF2FA', surface: dark ? '#17263B' : '#F6F9FE', text: dark ? '#EFF4FA' : '#17263B', muted: dark ? '#BCCADE' : '#45566D', border: dark ? '#B3C9EA66' : '#48638755', input: dark ? '#15243CEE' : '#F6F9FEEE', success: dark ? '#81DFC6' : '#145B46', error: dark ? '#FFB7AC' : '#8B2720' }
}
export type Tokens = ReturnType<typeof createTokens>
const amber = new Set(['FF9B1B','FFA52A','FFB64F','FFBE69','FFD399','FFD08A','FFBD62','FFC875','FFD697','EBC48B','EBC48B','FFB650','FFB850','FF9C26','F6D195','EDBB70','FFCC80','FFD39A','FFD397','FFC06D','FFE0AD','FFAD29'])
const navy = new Set(['060C1D','0B142B','111B32','070E20','111E33','17263B','15243C','193345','0D1D32','111A2D','102039','102033','0E1A2C','0E1C31','091429','101D31','18263A','13233B','14243B','07182B','0A1429','101F34','142138','14243A'])
export function legacyColor(value: unknown, t: Tokens, role: 'text' | 'background' | 'border' = 'text'): any {
  if (typeof value !== 'string') return value
  const v = value.toUpperCase(), base = v.slice(1, 7), alpha = v.length === 9 ? v.slice(7) : ''
  if (role === 'border' && base === '81DFC6') return t.accentText
  if (v === '#241609' || v === '#25190B') return t.onAccent
  if (amber.has(base)) return role === 'text' ? t.accentText : role === 'border' ? t.accentText + (alpha || '80') : alpha ? t.accent + alpha : t.accent
  if (t.mode === 'dark') return value
  if (role === 'background' && navy.has(base)) return t.surface + alpha
  if (Object.values(t).includes(value)) return value
  if (role === 'text' && /^#[0-9A-F]{6,8}$/.test(v)) {
    if (['FFB7AC','FF8E81','FF9586','FCA5A5','FFACA3','FF9689'].includes(base)) return t.error
    if (['81DFC6','65DDC0','91DFC8','9AE7D2','79DCC2'].includes(base)) return t.success
    return t.text
  }
  if (role === 'border' && (v.startsWith('#') || v.startsWith('RGBA'))) return t.border
  if (role === 'background' && navy.has(base)) return t.surface + alpha
  return value
}
export function contrast(a: string, b: string) {
  const luminance = (hex: string) => { const c = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return c[0]*0.2126+c[1]*0.7152+c[2]*0.0722 }
  const x=luminance(a), y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)
}
