// Guards the design system (public/ds.css, public/ds.js, src/ds.js): the helpers always link label and control,
// escape text and never stretch a button; the migrated pages stay free of inline styles; no view gains inline
// styles (baseline in test/fixtures/inline-style-baseline.json); ds.css keeps balanced braces and sizes type
// only through tokens; (the style guide route itself is rendered in httpSmoke.test.js).
// To lower the baseline after migrating a view: node -e with the same counting as inlineCounts() below, rewrite the JSON.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ds = require('../src/ds');

const ROOT = path.join(__dirname, '..');
const VIEWS = path.join(ROOT, 'src', 'views');

// ---- helpers (unit) ----

test('field: label for == control id, hint and error ids in aria-describedby, aria-invalid on error', () => {
  const h = ds.field({ name: 'user', label: 'Username', hint: 'Letters only', error: 'Taken', required: true });
  const forId = h.match(/<label for="([^"]+)"/)[1];
  assert.match(h, new RegExp(`<input[^>]* id="${forId}"`));
  const described = h.match(/aria-describedby="([^"]+)"/)[1].split(' ');
  assert.equal(described.length, 2);
  for (const id of described) assert.match(h, new RegExp(`<p[^>]* id="${id}"`));
  assert.match(h, /aria-invalid="true"/);
  assert.match(h, /\brequired\b/);
});

test('field: no hint, no error means no aria-describedby and no aria-invalid; an id is generated from the name', () => {
  const h = ds.field({ name: 'host_name', label: 'Host' });
  assert.ok(!/aria-describedby|aria-invalid/.test(h));
  assert.match(h, /for="f-host_name"/);
  assert.match(h, /id="f-host_name"/);
  assert.equal(ds.field({ name: 'host_name', label: 'Host' }), h, 'stable across calls');
});

test('field: text and attribute values are HTML-escaped', () => {
  const h = ds.field({ name: 'x', label: '<img src=x onerror=1>', value: '"><script>alert(1)</script>', hint: '<b>', placeholder: '"p"', attrs: { 'data-a': '"><i>', 'bad name': 'x', onclick: false } });
  assert.ok(!/<img|<script|<b>|<i>/.test(h), h);
  assert.ok(!/bad name/.test(h));
});

test('field: select renders its options and marks the selected one; textarea and checkbox work', () => {
  const sel = ds.field({ type: 'select', name: 'r', label: 'Role', value: 'b', options: ['a', { value: 'b', label: 'Bee' }, { value: 'c', label: 'C', disabled: true }] });
  assert.match(sel, /<option value="a">a<\/option>/);
  assert.match(sel, /<option value="b" selected>Bee<\/option>/);
  assert.match(sel, /<option value="c" disabled>C<\/option>/);
  assert.match(ds.field({ type: 'textarea', name: 't', label: 'T', value: 'a<b' }), /<textarea[^>]*>a&lt;b<\/textarea>/);
  assert.match(ds.field({ type: 'checkbox', name: 'c', label: 'C', checked: true }), /<input type="checkbox"[^>]* checked>/);
});

test('button: role and variant classes, legacy class kept, never full width, link variant, escaping', () => {
  const b = ds.button({ label: 'Save <it>', role: 'change', variant: 'filled', type: 'submit', icon: 'edit' });
  assert.match(b, /^<button type="submit" class="ds-btn ds-btn-change ds-btn-filled btn-edit"/);
  assert.ok(b.includes('&lt;it&gt;') && !b.includes('<it>'));
  for (const role of ['add', 'change', 'delete', 'test', 'neutral', 'primary']) {
    assert.ok(!/block|full|stretch|w-100|width/.test(ds.button({ label: 'x', role })), role);
  }
  assert.match(ds.button({ label: 'Open', href: '/x?a=1&b=2' }), /^<a class="ds-btn[^"]*" href="\/x\?a=1&amp;b=2"/);
  assert.match(ds.button({ label: 'x', role: 'nonsense', variant: 'nonsense' }), /ds-btn-neutral ds-btn-outlined/);
  const css = fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8');
  assert.match(css, /\.ds-btn \{[^}]*width: auto/);
});

test('tabs, badge and statusDot', () => {
  const t = ds.tabs({ label: 'Nav', items: [{ label: 'A', href: '/a', active: true }, { label: 'B', href: '/b' }] });
  assert.match(t, /<nav class="ds-tabs" aria-label="Nav">/);
  assert.equal((t.match(/aria-current="page"/g) || []).length, 1);
  assert.match(ds.badge({ label: '<x>', tone: 'danger' }), /ds-badge-danger">&lt;x&gt;</);
  for (const tone of ['done', 'current', 'skipped', 'error', 'idle']) assert.match(ds.statusDot({ tone, label: 'L' }), new RegExp(`ds-dot-${tone}`));
});

// ---- inline styles ----

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.ejs') ? [path.join(dir, e.name)] : []));
const inlineCounts = () => {
  const out = {};
  for (const f of walk(VIEWS)) {
    const n = (fs.readFileSync(f, 'utf8').match(/\bstyle\s*=\s*["']/g) || []).length;
    if (n) out[path.relative(VIEWS, f).replace(/\\/g, '/')] = n;
  }
  return out;
};

test('the migrated pages have no inline style attribute', () => {
  for (const v of ['mqttUsers.ejs', 'miniservers.ejs', 'dashboards.ejs', 'admin-modules.ejs', 'admin-styleguide.ejs']) {
    assert.ok(!/\bstyle\s*=\s*["']/.test(fs.readFileSync(path.join(VIEWS, v), 'utf8')), `${v} has an inline style`);
  }
});

test('no view has more inline styles than its baseline, and a view not in the baseline has none', () => {
  const base = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'inline-style-baseline.json'), 'utf8'));
  const now = inlineCounts();
  const over = Object.keys(now).filter((v) => now[v] > (base[v] || 0)).map((v) => `${v}: ${now[v]} > ${base[v] || 0}`);
  assert.deepEqual(over, [], `inline styles went up (use ds- classes and tokens, see docs/design-system.md):\n${over.join('\n')}`);
});

// ---- ds.css ----

test('ds.css has balanced braces and every font-size is a token', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8');
  const css = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (c) => c.replace(/[{}]/g, ' '));
  let depth = 0;
  css.split('\n').forEach((line, i) => {
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; assert.ok(depth >= 0, `stray "}" on ds.css line ${i + 1}`); }
    }
  });
  assert.equal(depth, 0, 'ds.css ends with an unclosed "{"');
  const bad = (css.match(/font-size\s*:[^;}]*/g) || []).filter((d) => !/var\(--/.test(d));
  assert.deepEqual(bad, [], 'font-size must use a --ds-fs-* (or --fs-*) token');
  assert.match(css, /--ds-fs-1: 0\.834rem/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test('head.ejs loads ds.css after style.css and ds.js; the style guide is admin only', () => {
  const head = fs.readFileSync(path.join(VIEWS, 'partials', 'head.ejs'), 'utf8');
  assert.ok(head.indexOf('/ds.css') > head.indexOf('/style.css'));
  assert.match(head, /\/ds\.js\?v=/);
  assert.match(fs.readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8'), /'\/admin\/styleguide', requireAuth, requireAdmin/);
});
