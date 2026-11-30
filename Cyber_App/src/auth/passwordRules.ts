import { translate } from '../appearance/translations'
import type { LocaleChoice } from '../appearance/tokens'

const SQLI_PATTERNS = [
  /(--|\/\*|\*\/)/,
  /;\s*(select|drop|insert|update|delete|exec|execute|alter|create|truncate|grant|revoke)/i,
  /\b(union(\s+all)?\s+select|select\s+.+\s+from|insert\s+into|update\s+.+\s+set|delete\s+from|drop\s+(table|database|view|index|procedure|trigger)|alter\s+table|truncate\s+table|exec\s*\(|execute\s*\(|pg_sleep\s*\(|benchmark\s*\(|xp_cmdshell|information_schema|waitfor\s+delay)\b/i,
  /(\b(or|and)\b\s+['"]?[0-9a-z_]+['"]?\s*=\s*['"]?[0-9a-z_]+)/i,
  /('|\")\s*(or|and)\s+['"][^'"]*['"]\s*=\s*['"][^'"]*/i,
  /('|\")\s*(or|and)\s+.*(--|#|\/\*)/i,
  /'\s*or\s*['"]?1['"]?\s*=\s*['"]?1/i,
  /\"\s*or\s*["']?1["']?\s*=\s*["']?1/i,
]

export function containsSqlInjection(input: string): boolean {
  if (!input || typeof input !== 'string') return false
  if (input.includes('\0') || input.includes('\\0') || /%00|\x00/i.test(input)) return true
  return SQLI_PATTERNS.some(p => p.test(input))
}

export function passwordStatus(password: string) {
  const rules = [
    { label: '8+ characters', met: password.length >= 8 },
    { label: '1 uppercase letter', met: /[A-Z]/.test(password) },
    { label: '1 number', met: /[0-9]/.test(password) },
    { label: '1 symbol', met: /[^A-Za-z0-9\s]/.test(password) },
  ]
  const valid = rules.every(rule => rule.met) && !containsSqlInjection(password)
  const score = !password ? 0 : !valid ? 1 : password.length >= 12 && /[a-z]/.test(password) && new Set(password).size >= 8 ? 3 : 2
  return { rules, valid, score, label: ['Not set', 'Weak', 'Fair', 'Strong'][score], color: ['#8394AD', '#FF9689', '#FFBE69', '#81DFC6'][score] }
}

export function registrationPasswordError(password: string, confirmation: string, locale: LocaleChoice = 'en-US') {
  if (!password) return 'Enter a password.'
  if (containsSqlInjection(password) || containsSqlInjection(confirmation)) {
    return 'Invalid character sequence or SQL injection attempt detected.'
  }
  const missing = passwordStatus(password).rules.filter(rule => !rule.met).map(rule => translate(locale, rule.label))
  if (missing.length) return translate(locale, 'Your password needs {requirements}.', { requirements: missing.join(locale.startsWith('zh') ? '、' : ', ') })
  if (password !== confirmation) return 'Your passwords do not match.'
  return ''
}
