#!/usr/bin/env node
/**
 * TypeScript Type Integrity Check (C8)
 * Ensures client/src/types/database.ts exists and exports the Database schema.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const typesPath = path.resolve(__dirname, '../client/src/types/database.ts');

if (!fs.existsSync(typesPath)) {
  console.error('\x1b[31m%s\x1b[0m', '❌ Missing database types: client/src/types/database.ts not found.');
  process.exit(1);
}

const content = fs.readFileSync(typesPath, 'utf-8');
if (!content.includes('export interface Database') || !content.includes('spare_parts_catalog')) {
  console.error('\x1b[31m%s\x1b[0m', '❌ Database types file appears invalid or incomplete.');
  process.exit(1);
}

console.log('\x1b[32m✔ Database TypeScript types verified successfully in client/src/types/database.ts\x1b[0m');
process.exit(0);
