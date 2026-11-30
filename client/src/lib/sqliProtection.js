/**
 * SQL Injection Detection and Input Sanitization utility for CyberHub client.
 * Disallows null bytes, malicious SQL statements, comment sequences,
 * and tautologies while allowing valid strong passwords with punctuation.
 */

const SQLI_PATTERNS = [
  /(--|\/\*|\*\/)/,
  /;\s*(select|drop|insert|update|delete|exec|execute|alter|create|truncate|grant|revoke)/i,
  /\b(union(\s+all)?\s+select|select\s+.+\s+from|insert\s+into|update\s+.+\s+set|delete\s+from|drop\s+(table|database|view|index|procedure|trigger)|alter\s+table|truncate\s+table|exec\s*\(|execute\s*\(|pg_sleep\s*\(|benchmark\s*\(|xp_cmdshell|information_schema|waitfor\s+delay)\b/i,
  /(\b(or|and)\b\s+['"]?[0-9a-z_]+['"]?\s*=\s*['"]?[0-9a-z_]+)/i,
  /('|\")\s*(or|and)\s+['"][^'"]*['"]\s*=\s*['"][^'"]*/i,
  /('|\")\s*(or|and)\s+.*(--|#|\/\*)/i,
  /'\s*or\s*['"]?1['"]?\s*=\s*['"]?1/i,
  /\"\s*or\s*["']?1["']?\s*=\s*["']?1/i,
];

export function containsSqlInjection(input) {
  if (!input || typeof input !== 'string') return false;
  if (input.includes('\0') || input.includes('\\0') || /%00|\x00/i.test(input)) return true;
  return SQLI_PATTERNS.some((pattern) => pattern.test(input));
}

export function checkSqlInjection(input) {
  return containsSqlInjection(input);
}
