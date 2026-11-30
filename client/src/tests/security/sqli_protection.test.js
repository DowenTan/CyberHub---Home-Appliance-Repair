import { describe, it, expect } from 'vitest';
import { containsSqlInjection, checkSqlInjection } from '../../lib/sqliProtection.js';

describe('SQL Injection Protection Suite', () => {
  const legitimateInputs = [
    'Admin@CyberHub2026!',
    'CyberHub2026!',
    'admin123',
    'P@$$w0rd!#%^&*()',
    'Complex!P@ss_2026',
    'tan.kia.yu@cyberhub.com',
    'prinz.eugen@cyberhub.com',
    't-001@cyberhub.com',
    't-101@cyberhub.com',
    'T-101',
    'customer123_456789@seed.cyberhub.my',
    'John Doe',
    'Kuala Lumpur',
  ];

  const maliciousPayloads = [
    "' OR '1'='1",
    "' OR 1=1 --",
    "' or 1=1#",
    '" or ""="',
    "admin' --",
    "admin' /* comment */",
    "'; DROP TABLE profiles; --",
    "' UNION SELECT null, username, password FROM profiles --",
    "' UNION ALL SELECT 1, 2, 3 --",
    "1' AND 1=1; --",
    "admin\x00evil",
    "admin\0bypass",
    "' OR pg_sleep(5) --",
    "' OR benchmark(10000000,MD5(1)) --",
    "1; EXEC xp_cmdshell('dir')",
  ];

  it('allows all legitimate passwords and credentials without false positives', () => {
    for (const input of legitimateInputs) {
      expect(containsSqlInjection(input)).toBe(false);
      expect(checkSqlInjection(input)).toBe(false);
    }
  });

  it('intercepts all SQL injection vectors and malicious payloads', () => {
    for (const payload of maliciousPayloads) {
      expect(containsSqlInjection(payload)).toBe(true);
      expect(checkSqlInjection(payload)).toBe(true);
    }
  });

  it('handles null, undefined, and non-string types safely', () => {
    expect(containsSqlInjection(null)).toBe(false);
    expect(containsSqlInjection(undefined)).toBe(false);
    expect(containsSqlInjection(12345)).toBe(false);
  });
});
