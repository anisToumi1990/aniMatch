#!/usr/bin/env node
/* global __dirname */
/** Prints the character count of every field in store/listing-en.md and fails when one is over its limit. */
const fs = require('fs');
const path = require('path');

const LIMITS = { name: 30, subtitle: 30, short: 80, promo: 170, keywords: 100, description: 4000 };
const text = fs.readFileSync(path.join(__dirname, '../store/listing-en.md'), 'utf8');
let failed = false;
for (const [field, limit] of Object.entries(LIMITS)) {
  const match = text.match(new RegExp('```' + field + '\\n([\\s\\S]*?)\\n```'));
  if (!match) {
    console.log(`${field}: MISSING`);
    failed = true;
    continue;
  }
  const count = [...match[1]].length;
  const ok = count <= limit;
  if (!ok) failed = true;
  console.log(`${field.padEnd(12)} ${String(count).padStart(4)} / ${limit}  ${ok ? 'ok' : 'OVER'}`);
}
process.exit(failed ? 1 : 0);
