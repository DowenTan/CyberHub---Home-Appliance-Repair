#!/usr/bin/env node
/**
 * Secret Guardrail Verification Script (scripts/check-no-secrets.mjs)
 * 
 * Scans client source (client/src), client build output (client/dist), and client env files.
 * Fails with non-zero exit code if:
 * 1. Contains "sb_secret_"
 * 2. Contains a JWT whose payload role is "service_role"
 * 3. Contains any env var named *SERVICE_ROLE* or *SECRET* prefixed with VITE_
 * 
 * Never prints secret values in output.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const TARGET_DIRS = [
  path.join(rootDir, 'client', 'src'),
  path.join(rootDir, 'client', 'dist'),
];

const ENV_FILES = [
  path.join(rootDir, 'client', '.env'),
  path.join(rootDir, 'client', '.env.local'),
  path.join(rootDir, 'client', '.env.production'),
  path.join(rootDir, 'client', '.env.development'),
  path.join(rootDir, 'client', '.env.example'),
];

let violations = 0;

function checkJwtIsServiceRole(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload?.role === 'service_role';
  } catch {
    return false;
  }
}

function scanFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const relativePath = path.relative(rootDir, filePath);
    const lines = content.split('\n');

    lines.forEach((line, idx) => {
      const lineNum = idx + 1;

      // 1. Check for actual sb_secret_ key (excluding SDK prefix checks like key.startsWith('sb_secret_'))
      const isSdkPrefixCheck = /startsWith\([`'"]sb_secret_[`'"]\)/.test(line);
      const isActualSecretKey = /sb_secret_[A-Za-z0-9_-]{10,}/.test(line);
      if (isActualSecretKey || (line.includes('sb_secret_') && !isSdkPrefixCheck)) {
        console.error(`❌ [Forbidden Secret] ${relativePath}:${lineNum} contains forbidden pattern 'sb_secret_'`);
        violations++;
      }

      // 2. Check for VITE_ prefix combined with SERVICE_ROLE or SECRET
      if (/VITE_[A-Z0-9_]*(SERVICE_ROLE|SECRET)/i.test(line)) {
        console.error(`❌ [Forbidden Env Var] ${relativePath}:${lineNum} references forbidden VITE_*SERVICE_ROLE* or VITE_*SECRET*`);
        violations++;
      }

      // 3. Check for JWT tokens containing service_role claim
      const jwtMatches = line.match(/eyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+/g);
      if (jwtMatches) {
        for (const token of jwtMatches) {
          if (checkJwtIsServiceRole(token)) {
            console.error(`❌ [Forbidden JWT] ${relativePath}:${lineNum} contains JWT with service_role privileges`);
            violations++;
          }
        }
      }
    });
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn(`Warning: Could not read ${filePath}: ${err.message}`);
    }
  }
}

function scanDirectory(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.git') {
        scanDirectory(fullPath);
      }
    } else if (entry.isFile()) {
      scanFile(fullPath);
    }
  }
}

console.log('Running secret guardrail checks on client source and build artifacts...');

// Scan Directories
for (const dir of TARGET_DIRS) {
  scanDirectory(dir);
}

// Scan Env Files
for (const envFile of ENV_FILES) {
  if (fs.existsSync(envFile)) {
    scanFile(envFile);
  }
}

if (violations > 0) {
  console.error(`\n🚨 Failed: Found ${violations} secret guardrail violation(s).`);
  process.exit(1);
} else {
  console.log('✓ Success: No secret keys, service role tokens, or forbidden VITE_ variables detected.');
  process.exit(0);
}
