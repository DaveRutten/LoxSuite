#!/usr/bin/env node
// Counts the inline style="..." attributes per view (the same count gateway/test/designSystem.test.js guards).
//   node dev/inline-styles.js           print the count per view, highest first, and compare with the baseline
//   node dev/inline-styles.js --write   rewrite gateway/test/fixtures/inline-style-baseline.json from the current views
// Run it with --write after migrating a view to ds- classes: the numbers may only go down, never up.
const fs = require('node:fs');
const path = require('node:path');

const VIEWS = path.join(__dirname, '..', 'gateway', 'src', 'views');
const BASELINE = path.join(__dirname, '..', 'gateway', 'test', 'fixtures', 'inline-style-baseline.json');

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.ejs') ? [path.join(dir, e.name)] : []));

// Same pattern as the test: style= followed by a quote, as a whole word (not data-style= or restyle=).
const counts = {};
for (const f of walk(VIEWS).sort()) {
  const n = (fs.readFileSync(f, 'utf8').match(/\bstyle\s*=\s*["']/g) || []).length;
  if (n) counts[path.relative(VIEWS, f).replace(/\\/g, '/')] = n;
}

if (process.argv.includes('--write')) {
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  fs.writeFileSync(BASELINE, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`Wrote ${Object.keys(sorted).length} views (${Object.values(sorted).reduce((a, b) => a + b, 0)} inline styles) to ${path.relative(process.cwd(), BASELINE)}`);
} else {
  let base = {};
  try { base = JSON.parse(fs.readFileSync(BASELINE, 'utf8')); } catch { /* no baseline yet */ }
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  for (const [view, n] of rows) console.log(`${String(n).padStart(4)}  ${view}${base[view] != null && base[view] !== n ? `   (baseline ${base[view]})` : ''}`);
  console.log(`${String(rows.reduce((a, r) => a + r[1], 0)).padStart(4)}  total in ${rows.length} views`);
}
