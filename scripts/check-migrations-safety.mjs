#!/usr/bin/env node
/**
 * Migration Safety Guardrail Check (C8)
 *
 * Scans all migrations in supabase/migrations/ for destructive operations:
 * - DROP TABLE
 * - TRUNCATE
 *
 * Fails CI if any destructive operation lacks an explicit `-- allow-destructive` marker.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '../supabase/migrations');

if (!fs.existsSync(migrationsDir)) {
  console.log('No supabase/migrations directory found. Skipping check.');
  process.exit(0);
}

const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'));
let violations = [];

const DESTRUCTIVE_REGEX = /\b(DROP\s+TABLE|TRUNCATE(?:\s+TABLE)?)\b/i;

for (const file of files) {
  const filePath = path.join(migrationsDir, file);
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');

  lines.forEach((line, index) => {
    // Strip comments to check actual command
    const trimmed = line.trim();
    if (trimmed.startsWith('--')) return;

    if (DESTRUCTIVE_REGEX.test(trimmed)) {
      if (!trimmed.includes('-- allow-destructive')) {
        violations.push({
          file,
          line: index + 1,
          content: trimmed,
        });
      }
    }
  });
}

if (violations.length > 0) {
  console.error('\x1b[31m%s\x1b[0m', '❌ CRITICAL: Unapproved destructive operation(s) found in migrations:');
  for (const v of violations) {
    console.error(`   - ${v.file}:${v.line}: "${v.content}"`);
  }
  console.error('\nDestructive operations (DROP TABLE / TRUNCATE) require explicit approval');
  console.error('and must be marked with `-- allow-destructive` on the same line.');
  process.exit(1);
}

console.log(`\x1b[32m✔ Migration Safety Check passed: ${files.length} migrations validated with 0 unapproved destructive commands.\x1b[0m`);
process.exit(0);
