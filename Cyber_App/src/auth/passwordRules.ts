import { translate } from '../appearance/translations'
import type { LocaleChoice } from '../appearance/tokens'
export function passwordStatus(password: string) {
  const rules = [
    { label: '8+ characters', met: password.length >= 8 },
    { label: '1 uppercase letter', met: /[A-Z]/.test(password) },
    { label: '1 number', met: /[0-9]/.test(password) },
    { label: '1 symbol', met: /[^A-Za-z0-9\s]/.test(password) },
  ]
  const valid = rules.every(rule => rule.met)
  const score = !password ? 0 : !valid ? 1 : password.length >= 12 && /[a-z]/.test(password) && new Set(password).size >= 8 ? 3 : 2
  return { rules, valid, score, label: ['Not set', 'Weak', 'Fair', 'Strong'][score], color: ['#8394AD', '#FF9689', '#FFBE69', '#81DFC6'][score] }
}

export function registrationPasswordError(password: string, confirmation: string, locale: LocaleChoice = 'en-US') {
  if (!password) return 'Enter a password.'
  const missing = passwordStatus(password).rules.filter(rule => !rule.met).map(rule => translate(locale, rule.label))
  if (missing.length) return translate(locale, 'Your password needs {requirements}.', { requirements: missing.join(locale.startsWith('zh') ? '、' : ', ') })
  if (password !== confirmation) return 'Your passwords do not match.'
  return ''
}
