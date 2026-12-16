// Guards the design system (public/ds.css, public/ds.js, src/ds.js): the helpers always link label and control,
// escape text and never stretch a button; the migrated pages stay free of inline styles; no view gains inline
// styles (baseline in test/fixtures/inline-style-baseline.json); ds.css keeps balanced braces and sizes type
// only through tokens; the dialog and snackbar contract of public/ds.js; (the style guide route itself is rendered in
// httpSmoke.test.js). To lower the baseline after migrating a view: node ../dev/inline-styles.js --write (from gateway/;
// the counting there is the same as inlineCounts() below).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ds = require('../src/ds');
const dsClient = require('../public/ds.js');   // in Node only the pure helpers are exported, see the guard at its top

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
  for (const role of Object.keys(ds.ROLES)) {
    assert.ok(!/block|full|stretch|w-100|width/.test(ds.button({ label: 'x', role })), role);
  }
  assert.match(ds.button({ label: 'Open', href: '/x?a=1&b=2' }), /^<a class="ds-btn[^"]*" href="\/x\?a=1&amp;b=2"/);
  assert.match(ds.button({ label: 'x', role: 'nonsense', variant: 'nonsense' }), /ds-btn-neutral ds-btn-outlined/);
  const css = fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8');
  assert.match(css, /\.ds-btn \{[^}]*width: auto/);
});

test('field: type toggle renders the shared switch with a linked label and hint', () => {
  const h = ds.field({ type: 'toggle', name: 'use_https', id: 'add-ms-https', label: 'HTTPS', hint: 'Self-signed is fine.', checked: true });
  assert.match(h, /^<div class="ds-field ds-field-toggle">/);
  assert.match(h, /<label for="add-ms-https">HTTPS<\/label>/);
  assert.match(h, /<label class="switch"><input type="checkbox" aria-describedby="add-ms-https-hint" name="use_https" value="1" id="add-ms-https" checked>/);
  assert.match(h, /<p class="ds-field-hint" id="add-ms-https-hint">Self-signed is fine\.<\/p>/);
  assert.match(ds.field({ type: 'toggle', name: 'x', label: 'X' }), /<input type="checkbox" name="x" value="1" id="f-x">/);
  assert.ok(!/aria-describedby/.test(ds.field({ type: 'toggle', name: 'x', label: 'X' })));
  assert.ok(!/<script/.test(ds.field({ type: 'toggle', name: '"><script>', label: 'X', value: '"><script>' })), 'name and value are escaped');
});

test('field: width and attrs.class give ONE merged class attribute; hintHtml is not escaped, hint is', () => {
  const h = ds.field({ name: 'x', label: 'X', width: 'sm', attrs: { class: 'mono', 'data-a': '1' } });
  assert.equal((h.match(/\bclass="/g) || []).length, 2, 'one on the div, one on the input');
  assert.match(h, /<input[^>]* class="ds-w-sm mono"/);
  assert.match(ds.field({ name: 'x', label: 'X', attrs: { class: 'mono' } }), /<input[^>]* class="mono"/);
  assert.ok(!/class="[^"]*"[^>]*class="ds-w/.test(h));
  const hh = ds.field({ name: 'x', label: 'X', hintHtml: 'use <code>a/#</code>', hint: 'ignored' });
  assert.match(hh, /<p class="ds-field-hint" id="f-x-hint">use <code>a\/#<\/code><\/p>/);
  assert.match(hh, /aria-describedby="f-x-hint"/);
  assert.ok(ds.field({ name: 'x', label: 'X', hint: '<code>' }).includes('&lt;code&gt;'));
});

test('chip: link or toggle button, selected state is exposed to assistive technology, escaping', () => {
  assert.match(ds.chip({ label: 'A <b>', selected: true }), /^<button type="button" class="ds-chip ds-chip-selected" aria-pressed="true">A &lt;b&gt;<\/button>$/);
  assert.match(ds.chip({ label: 'A' }), /aria-pressed="false"/);
  assert.match(ds.chip({ label: 'A', href: '/x?a=1&b=2', selected: true }), /^<a class="ds-chip ds-chip-selected" href="\/x\?a=1&amp;b=2" aria-current="true">A<\/a>$/);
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
  for (const v of ['mqttUsers.ejs', 'miniservers.ejs', 'dashboards.ejs', 'admin-modules.ejs', 'admin-styleguide.ejs', 'admin-styleguide-preview.ejs', 'partials/ds/colour-preview-sample.ejs']) {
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
  assert.match(fs.readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8'), /'\/admin\/styleguide\/preview', requireAuth, requireAdmin/, 'the colour preview is admin only too');
});

// ---- the role map and the dialog ----

test('there is one role map: src/ds.js ROLES; the dialog partial renders with button() and hands the map over', () => {
  assert.deepEqual(Object.keys(ds.ROLES), ['add', 'change', 'delete', 'test', 'neutral'], 'no "primary" alias');
  const partial = fs.readFileSync(path.join(VIEWS, 'partials', 'ds', 'dialog.ejs'), 'utf8');
  assert.match(partial, /data-roles="<%= JSON\.stringify\(dsRoles\) %>"/);
  assert.equal((partial.match(/<%- button\(/g) || []).length, 2);
  assert.ok(!/class="[^"]*\b(danger|btn-soft|btn-edit)\b/.test(partial), 'no hard-coded legacy classes in the partial');
  const client = fs.readFileSync(path.join(ROOT, 'public', 'ds.js'), 'utf8');
  assert.ok(!/btn-edit|btn-soft|btn-test|btn-danger/.test(client.replace(/\/\/.*$/gm, '')), 'public/ds.js keeps no copy of the legacy classes');
  assert.ok(!/function buildDialog|d\.innerHTML/.test(client), 'no second copy of the dialog markup');
  assert.match(require('node:fs').readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8'), /dsRoles: \{ roles: ds\.ROLES, aliases: ds\.ROLE_ALIASES \}/);
});

test('dialog role: ds-btn-<role> first, legacy class as fallback, anything unknown is NEUTRAL (never delete)', () => {
  const map = { roles: ds.ROLES, aliases: ds.ROLE_ALIASES };
  const role = (cls) => dsClient.roleFromClasses(cls, map);
  // what button() really emits
  for (const r of Object.keys(ds.ROLES)) assert.equal(role(/class="([^"]+)"/.exec(ds.button({ label: 'x', role: r }))[1]), r);
  assert.equal(role('ds-btn ds-btn-delete ds-btn-filled'), 'delete', 'ds-btn class without a legacy class');
  assert.equal(role('btn-soft ds-btn-delete'), 'delete', 'the ds-btn class wins over a legacy class');
  // hand-written legacy buttons across the views
  assert.equal(role('danger'), 'delete');
  assert.equal(role('icon-btn icon-btn-danger'), 'delete');
  assert.equal(role('btn-edit'), 'change');
  assert.equal(role('primary'), 'add');
  assert.equal(role('btn-soft'), 'neutral');
  // no evidence: neutral, not red
  assert.equal(role(''), 'neutral');
  assert.equal(role(undefined), 'neutral');
  assert.equal(role('icon-btn some-other-class'), 'neutral');
  assert.equal(role('ds-btn-nonsense'), 'neutral');
  assert.equal(dsClient.roleFromClasses('danger', {}), 'neutral', 'without the map nothing is known');
});

test('every form[data-confirm] that deletes carries a delete class on its submit button (so the dialog stays red)', () => {
  const map = { roles: ds.ROLES, aliases: ds.ROLE_ALIASES };
  const wants = []; // views whose destructive-looking trigger would now be neutral
  for (const f of walk(VIEWS)) {
    const src = fs.readFileSync(f, 'utf8');
    const re = /<form\b[^>]*data-confirm=[^>]*>([\s\S]*?)<\/form>/g;
    let m;
    while ((m = re.exec(src))) {
      const b = /<button\b[^>]*class="([^"]*)"/.exec(m[1]) || /button\(\{[^}]*role: '(\w+)'/.exec(m[1]);
      if (!b) continue;
      const role = dsClient.roleFromClasses(b[1].includes(' ') || !ds.ROLES[b[1]] ? b[1] : `ds-btn-${b[1]}`, map);
      if (/Delete|Remove|Revoke|Clear/.test(m[1]) && role === 'neutral') wants.push(path.relative(VIEWS, f));
    }
  }
  assert.deepEqual(wants, []);
});

// ---- the snackbar ----

test('snackbar takeover keeps the server-rendered line (no JS: it stays) and only adds ds-taken', () => {
  const client = fs.readFileSync(path.join(ROOT, 'public', 'ds.js'), 'utf8');
  const take = client.slice(client.indexOf('function takeOver()'), client.indexOf('// ---- Dialog'));
  assert.match(take, /classList\.add\('ds-taken'\)/);
  assert.ok(!/\.remove\(|removeChild|\.innerHTML\s*=|textContent\s*=/.test(take), 'the original line is never removed or changed');
  assert.match(take, /cloneNode\(true\)/, 'the snackbar shows a copy');
  assert.match(fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8'), /\.ds-taken \{ display: none !important; \}/);
  // the pilot views render the line in the markup, with the .ds-flash classes the takeover looks for
  for (const v of ['mqttUsers.ejs', 'miniservers.ejs', 'dashboards.ejs', 'admin-modules.ejs']) {
    const src = fs.readFileSync(path.join(VIEWS, v), 'utf8');
    assert.match(src, /class="ds-flash ds-flash-danger"/, v);
    assert.ok(!/<p class="error">/.test(src), `${v} still uses the legacy error line`);
  }
});

test('snackbar: nodes are appended from a copy, never with while (nodes.length), and info/warning flashes stay inline', () => {
  const client = fs.readFileSync(path.join(ROOT, 'public', 'ds.js'), 'utf8');
  assert.ok(!/while\s*\(\s*[\w.]*nodes[\w.]*\.length/.test(client), 'no while (nodes.length) loop');
  assert.match(client, /Array\.prototype\.slice\.call\(opts\.nodes\)\.forEach/);
  assert.match(client, /Array\.prototype\.slice\.call\(clone\.childNodes\)/);
  const take = client.slice(client.indexOf('function takeOver()'), client.indexOf('// ---- Dialog'));
  assert.ok(!/ds-flash-info|ds-flash-warning/.test(take.replace(/\/\/.*$/gm, '')), 'standing messages are not turned into snackbars');
});

test('confirm text from a data-confirm attribute is not translated a second time; script text is', () => {
  const client = fs.readFileSync(path.join(ROOT, 'public', 'ds.js'), 'utf8');
  assert.equal((client.match(/translated: true, role:/g) || []).length, 2, 'form and button data-confirm paths');
  assert.match(client, /opts\.translated \? String\(opts\.text \|\| ''\) : T\(opts\.text \|\| ''\)/);
});

// ---- the colour preview panels ----

test('the style guide colour panels (ds.css) copy the style.css palette exactly', () => {
  const vars = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const styleCss = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');
  const dsCss = fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8');
  const take = (css, open) => { const i = css.indexOf(open); assert.ok(i >= 0, open); return css.slice(i + open.length, css.indexOf('}', i)); };
  for (const theme of ['light', 'dark']) {
    const real = { ...vars(take(styleCss, `:root[data-theme="${theme}"] {`)), ...vars(take(dsCss, `:root[data-theme="${theme}"] {`)) };
    const copy = vars(take(dsCss, `.ds-theme-preview[data-theme="${theme}"] {`));
    const names = Object.keys(copy).filter((n) => !/^--(surface-3)$/.test(n) && !/^--ds-(?!info|domain)/.test(n));
    assert.ok(names.length > 15, 'the panel declares the palette');
    for (const n of names) if (real[n] !== undefined) assert.equal(copy[n], real[n], `${theme}: ${n} drifted from style.css/ds.css`);
  }
});

// ---- the file picker (field type "file") ----

test('field file: label for == input id, accept/multiple/required pass through, texts are escaped', () => {
  const h = ds.field({ type: 'file', name: 'file', id: 'up', label: 'Back<up>', accept: '.zip', multiple: true, required: true, hint: 'A <b>hint</b>', chooseLabel: 'Kies "bestand"', noFileLabel: 'Geen <bestand>', attrs: { 'data-x': 'y' } });
  assert.match(h, /<input type="file"[^>]* id="up"/);
  assert.match(h, /<label for="up">Back&lt;up&gt;/);
  assert.match(h, /<label for="up" class="ds-btn[^"]* ds-file-btn">/, 'the button-like label targets the input');
  assert.match(h, /name="file"/);
  assert.match(h, /accept="\.zip"/);
  assert.match(h, /\bmultiple\b/);
  assert.match(h, /\brequired\b/);
  assert.match(h, /aria-describedby="up-hint"/);
  assert.match(h, /data-x="y"/);
  assert.doesNotMatch(h, /<b>|<bestand>|"bestand"/, 'user texts are escaped');
  assert.match(h, /Kies &quot;bestand&quot;/);
  assert.match(h, /data-empty="Geen &lt;bestand&gt;"/);
  assert.doesNotMatch(h, /<input[^>]*\shidden[\s>]/, 'the input is never hidden with the hidden attribute');
});

test('field file: defaults, no name span when noName, hideLabel keeps the label for screen readers', () => {
  const h = ds.field({ type: 'file', name: 'f', label: 'File' });
  assert.match(h, /Choose file/);
  assert.match(h, /class="ds-file-name"[^>]*>No file chosen</);
  assert.match(h, /data-many="\{n\} files"/);
  const bare = ds.field({ type: 'file', id: 'b', label: 'Import', hideLabel: true, noName: true });
  assert.doesNotMatch(bare, /ds-file-name/);
  assert.doesNotMatch(bare, /<label for="b">/);
  assert.match(ds.field({ type: 'file', id: 'c', label: 'Hidden', hideLabel: true }), /<label for="c" class="ds-sr-only">Hidden<\/label>/);
});

test('file picker css: the real input is hidden visually only (never display:none), focus ring on the label, no-JS fallback', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8');
  const rules = [...css.matchAll(/([^{}]*\.ds-file-input[^{}]*)\{([^}]*)\}/g)];
  assert.ok(rules.length >= 2);
  for (const [, sel, body] of rules) assert.doesNotMatch(body, /display\s*:\s*none/, `display:none on ${sel.trim()}`);
  assert.match(css, /\.ds-file-input:focus-visible \+ \.ds-file-btn\s*\{[^}]*outline/);
  // the hiding only applies once JS has marked <html>, so without JS the native input still works
  assert.match(css, /html\.ds-js input\[type="file"\]\.ds-file-input/);
  assert.match(css, /html:not\(\.ds-js\) \.ds-file-btn/);
  assert.match(fs.readFileSync(path.join(VIEWS, 'partials', 'head.ejs'), 'utf8'), /classList\.add\('ds-js'\)/);
  assert.match(fs.readFileSync(path.join(ROOT, 'public', 'ds.js'), 'utf8'), /classList\.add\('ds-js'\)/);
});

test('every upload screen uses the file field: no bare type="file" input left in the views', () => {
  for (const v of ['knx-gateway-edit', 'admin-backup', 'admin-languages', 'driving', 'energy-manager-modules', 'mappings-commands']) {
    const src = fs.readFileSync(path.join(VIEWS, `${v}.ejs`), 'utf8');
    assert.doesNotMatch(src, /<input[^>]*type="file"/, `${v}.ejs still has a bare file input`);
    assert.match(src, /type: 'file'/, `${v}.ejs does not use field({ type: 'file' })`);
  }
  assert.match(fs.readFileSync(path.join(VIEWS, 'admin-styleguide.ejs'), 'utf8'), /type: 'file'/, 'the style guide shows the picker');
});

// ---- the segmented control, the theme switch, the bell panel and the colour preview ----

test('segmented: a radiogroup with a name, real radio inputs tied to their labels, one checked, escaped', () => {
  const h = ds.segmented({ label: 'Theme <b>', name: 'account-theme', value: 'dark', options: [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, 'system'], attrs: { 'data-theme-control': true } });
  assert.match(h, /^<div class="ds-segmented" role="radiogroup" aria-label="Theme &lt;b&gt;" data-theme-control>/);
  const radios = h.match(/<input type="radio"[^>]*>/g);
  assert.equal(radios.length, 3);
  for (const r of radios) assert.match(r, /name="account-theme"/);
  assert.equal(radios.filter((r) => /\bchecked\b/.test(r)).length, 1);
  assert.match(radios[1], /value="dark" checked/);
  for (const r of radios) {
    const id = r.match(/ id="([^"]+)"/)[1];
    assert.match(h, new RegExp(`<label class="ds-segmented-opt" for="${id}">`), 'label for == radio id');
  }
  assert.doesNotMatch(h, /<b>/);
  assert.equal(ds.segmented({ label: 'x', name: 'n', options: ['a'] }), ds.segmented({ label: 'x', name: 'n', options: ['a'] }), 'stable ids');
  assert.doesNotMatch(ds.segmented({ label: 'x', name: 'n', options: ['a'] }), /checked/, 'no value, nothing checked');
});

test('segmented css: radio hidden by opacity (never display:none), focus ring on the segment, selected is bold too', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8');
  const rule = css.match(/\.ds-segmented-opt > input \{([^}]*)\}/);
  assert.ok(rule && /opacity: 0/.test(rule[1]) && !/display\s*:\s*none/.test(rule[1]));
  assert.match(css, /\.ds-segmented-opt > input:focus-visible \+ span\s*\{[^}]*outline/);
  assert.match(css, /\.ds-segmented-opt > input:checked \+ span\s*\{[^}]*font-weight: 600/);
});

test('field color: a native colour input with a linked label', () => {
  const h = ds.field({ type: 'color', name: 'c', id: 'cc', label: 'Brand', value: '#5ca83f' });
  assert.match(h, /<label for="cc">Brand<\/label>/);
  assert.match(h, /<input type="color" id="cc" name="c"[^>]* value="#5ca83f">/);
});

test('head.ejs: the account menu has the Light / Dark / System control and the bell actions come before the list', () => {
  const head = fs.readFileSync(path.join(VIEWS, 'partials', 'head.ejs'), 'utf8');
  const menu = head.slice(head.indexOf('id="account-menu-panel"'));
  assert.match(menu, /segmented\(\{.*name: 'account-theme'.*'data-theme-control'/, 'segmented theme control in the account menu');
  assert.ok(menu.indexOf("t('Light')") > 0 && menu.indexOf("t('Dark')") > 0 && menu.indexOf("t('System')") > 0);
  assert.ok(menu.indexOf('segmented(') > menu.indexOf("t('App & push')") && menu.indexOf('segmented(') < menu.indexOf('/logout'), 'next to Profile and App & push, above Log out');
  assert.match(head, /id="theme-toggle"/, 'the sidebar toggle stays');
  const bell = head.slice(head.indexOf('id="notification-center-panel"'), head.indexOf('class="account-menu"'));
  const at = (needle) => bell.indexOf(needle);
  assert.ok(at('id="notification-center-mark-read"') > 0 && at('id="notification-center-mark-read"') < at('id="notification-center-list"'), 'Read is above the list');
  assert.ok(at('id="notification-center-dismiss-all"') > 0 && at('id="notification-center-dismiss-all"') < at('id="notification-center-list"'), 'Clear is above the list');
  assert.ok(at('id="notification-center-view-all"') > at('id="notification-center-list"'), 'View all stays below the list');
  assert.doesNotMatch(bell.slice(at('class="notification-center-footer"')), /mark-read|dismiss-all/, 'the footer no longer holds the actions');
});

test('theme: ds.js uses the one stored preference (localStorage theme), System removes the attribute, the OS change is followed', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public', 'ds.js'), 'utf8');
  assert.match(js, /THEME_KEY = 'theme'/);
  assert.match(js, /removeAttribute\('data-theme'\)/);
  assert.match(js, /matchMedia\('\(prefers-color-scheme: dark\)'\)/);
  assert.match(js, /darkQuery\.addEventListener\('change'/);
  const foot = fs.readFileSync(path.join(VIEWS, 'partials', 'foot.ejs'), 'utf8');
  assert.match(foot, /window\.lsTheme\.set\(next\)/, 'the sidebar toggle goes through the same setter');
  const head = fs.readFileSync(path.join(VIEWS, 'partials', 'head.ejs'), 'utf8');
  assert.match(head, /localStorage\.getItem\('theme'\)/, 'applied before first paint, same key');
});

test('the colour preview page: both themes, every token has a colour input, edits go to the panels only', () => {
  const view = fs.readFileSync(path.join(VIEWS, 'admin-styleguide-preview.ejs'), 'utf8');
  assert.match(view, /data-theme="<%= th\[0\] %>"/);
  assert.match(view, /type: 'color'/);
  for (const tok of ['--accent', '--bg', '--surface', '--surface-alt', '--surface-3', '--text', '--text-muted', '--border', '--success', '--warning', '--danger', '--ds-info', '--purple', '--ds-btn-add', '--ds-btn-change', '--ds-btn-delete', '--ds-btn-test', '--ds-btn-neutral']) {
    assert.ok(view.includes(`'${tok}'`), `${tok} is editable`);
  }
  const js = fs.readFileSync(path.join(ROOT, 'public', 'ds-preview.js'), 'utf8');
  assert.match(js, /el\.style\.setProperty/);
  assert.doesNotMatch(js, /documentElement\.style/, 'never touches the real page chrome');
  assert.match(js, /localStorage/);
  assert.match(js, /lsSnackbar/);
  // every token the editor sets must be declared on the panels, or the edit would resolve against the page theme
  const css = fs.readFileSync(path.join(ROOT, 'public', 'ds.css'), 'utf8');
  for (const theme of ['light', 'dark']) {
    const i = css.indexOf(`.ds-theme-preview[data-theme="${theme}"] {`);
    const block = css.slice(i, css.indexOf('}', i));
    for (const n of ['--accent', '--accent-hover', '--accent-soft', '--danger-soft', '--success-soft', '--warning-soft', '--purple-soft', '--on-fill', '--ds-info-soft', '--bg', '--surface', '--surface-alt', '--surface-3', '--text', '--text-muted', '--border']) assert.ok(block.includes(n + ':'), `${theme} panel declares ${n}`);
  }
});
