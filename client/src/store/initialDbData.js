export function generateGoogleStrongPassword() {
  const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
  const lowers = 'abcdefghjkmnpqrstuvwxyz';
  const uppers = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const specials = '!@#$%^&*';
  const allChars = lowers + uppers + digits + specials;
  const core = [
    lowers[Math.floor(random() * lowers.length)],
    uppers[Math.floor(random() * uppers.length)],
    digits[Math.floor(random() * digits.length)],
    specials[Math.floor(random() * specials.length)],
  ];
  const rest = Array.from({ length: 12 }, () => allChars[Math.floor(random() * allChars.length)]);
  const combined = [...core, ...rest].sort(() => random() - 0.5);
  const s = combined.join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}

export function getPasswordWarning(password) {
  const val = String(password || '').trim();
  if (!val) return null;
  const missing = [];
  if (val.length < 8) missing.push('at least 8 characters');
  if (!/[a-z]/.test(val)) missing.push('lowercase letter (a-z)');
  if (!/[A-Z]/.test(val)) missing.push('uppercase letter (A-Z)');
  if (!/[0-9]/.test(val)) missing.push('number (0-9)');
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(val)) missing.push('symbol (!@#$...)');
  if (missing.length === 0) return null;
  return `Warning: Password is missing ${missing.join(', ')}.`;
}

