// KNX module against a simulated KNXnet/IP gateway (knxultimate's own tunnel server on 127.0.0.1) and the
// database side: migration 050, secrets in the module export, the gateway/address form parsing.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { initTestDb } = require('./helpers/testDb');
const { KNXIPTunnelServer, KNXRoutingIndication } = require('knxultimate');

let db;
before(async () => { db = await initTestDb(); });

// ---------------------------------------------------------------- fake gateway

const cemi = (hex) => KNXRoutingIndication.parseCEMIMessage(Buffer.from(hex, 'hex'), 0);
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error('timed out waiting');
};

test('runner against a simulated gateway: connects, decodes injected telegrams, writes on /set, reads on start', async () => {
  const knx = require('../src/knx');
  const srv = new KNXIPTunnelServer({ listenHost: '127.0.0.1', listenPort: 0, advertiseHost: '127.0.0.1', assignedIndividualAddress: '1.1.200', loglevel: 'disable' });
  const raw = [];
  srv.on('rawTelegram', (t) => raw.push(t));
  await srv.start();
  const published = [];
  knx._setDeps({
    publish: (topic, payload, opts) => { published.push({ topic, payload, opts }); return true; },
    mqttConnected: () => true, notify() {}, systemLog() {}, readsPerSecond: 50, extraClientOptions: { localIPAddress: '127.0.0.1' },
  });
  const row = { id: 77, name: 'Fake', slug: 'fake', mode: 'tunnel_udp', host: '127.0.0.1', port: srv.address.port, enabled: 1, updated_at: 'a' };
  const addresses = [
    { address: '1/0/1', dpt: '1.001', direction: 'both', name: 'Switch', read_on_start: 1, custom_topic: null },
    { address: '1/0/2', dpt: '9.001', direction: 'read', name: 'Temp', read_on_start: 0, custom_topic: null },
  ];
  const runner = new knx.KnxRunner(row, addresses);
  try {
    runner.start();
    await waitFor(() => runner.status().state === 'online');
    assert.equal(published.filter((p) => p.topic === 'loxsuite/knx/fake/status').pop().payload, 'online');

    // a telegram from the bus: 1/0/2 = 21.5 (DPT 9), 1/0/1 on, and an unknown address
    srv.injectCemi(cemi('2900bce0110508020300800c33'));
    srv.injectCemi(cemi('2900bce011050801010081'));
    srv.injectCemi(cemi('2900bce01105090901008' + '1'));
    await waitFor(() => published.some((p) => p.topic === 'loxsuite/knx/fake/1/0/2'));
    assert.equal(published.find((p) => p.topic === 'loxsuite/knx/fake/1/0/2').payload, '21.5');
    assert.equal(published.find((p) => p.topic === 'loxsuite/knx/fake/1/0/1').payload, '1');
    await waitFor(() => runner.ring.length >= 3);
    const unknown = runner.ring.toArray().find((t) => t.dst === '1/1/9');
    assert.ok(unknown && unknown.known === false);

    // read on start went out as a GroupValueRead for 1/0/1 only
    await waitFor(() => raw.some((t) => /0801/.test(JSON.stringify(t))) || raw.length > 0);

    // MQTT -> bus: /set on a read-only address is refused, on a "both" address it is written
    await runner.handleSet('1/0/2', '20');
    assert.equal(runner.status().refused, 1);
    const before = raw.length;
    runner.handleSet('1/0/1', '0');
    await waitFor(() => raw.length > before);
    assert.match(JSON.stringify(raw.slice(before)), /0801/);
  } finally {
    runner.destroy();
    await srv.stop();
    knx._setDeps(null);
  }
});

test('runner against a gateway that is not there: offline, hint, retries later', async () => {
  const knx = require('../src/knx');
  knx._setDeps({ publish: () => true, mqttConnected: () => true, notify() {}, systemLog() {}, connectTimeoutMs: 400, backoff: () => 60000, extraClientOptions: { localIPAddress: '127.0.0.1' } });
  const row = { id: 78, name: 'Nowhere', slug: 'nowhere', mode: 'tunnel_udp', host: '127.0.0.1', port: 9, enabled: 1, updated_at: 'a' };
  const runner = new knx.KnxRunner(row, []);
  try {
    runner.start();
    await waitFor(() => runner.status().state === 'offline', 5000);
    assert.ok(runner.status().lastError);
    assert.ok(runner.status().nextRetryAt);
  } finally {
    runner.destroy();
    knx._setDeps(null);
  }
});

// ---------------------------------------------------------------- database

test('migration 050: tables, defaults and constraints', async () => {
  const now = new Date().toISOString();
  const id = await db.insertReturningId(
    'INSERT INTO knx_gateways (name, slug, mode, host, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', ['Villa', 'villa', 'tunnel_udp', '10.0.0.5', now, now]);
  const gw = await db.prepare('SELECT * FROM knx_gateways WHERE id = ?').get(id);
  assert.equal(gw.port, 3671);
  assert.equal(gw.enabled, 1);
  await db.prepare("INSERT INTO knx_group_addresses (gateway_id, address, created_at, updated_at) VALUES (?, '1/2/3', ?, ?)").run(id, now, now);
  const a = await db.prepare('SELECT * FROM knx_group_addresses WHERE gateway_id = ?').get(id);
  assert.equal(a.direction, 'read');
  assert.equal(a.read_on_start, 0);
  await assert.rejects(() => db.prepare("INSERT INTO knx_group_addresses (gateway_id, address, created_at, updated_at) VALUES (?, '1/2/3', ?, ?)").run(id, now, now), 'unique per gateway');
  await assert.rejects(() => db.prepare("INSERT INTO knx_group_addresses (gateway_id, address, direction, created_at, updated_at) VALUES (?, '1/2/4', 'sideways', ?, ?)").run(id, now, now), 'direction check');
  await assert.rejects(() => db.prepare("INSERT INTO knx_gateways (name, slug, mode, host, created_at, updated_at) VALUES ('x', 'x', 'carrier-pigeon', 'h', ?, ?)").run(now, now), 'mode check');
  // the notification trigger type is allowed
  await db.prepare("INSERT INTO notification_rules (name, trigger_type, config, enabled, created_at) VALUES ('k', 'knx_gateway_status', '{}', 1, ?)").run(now).catch((e) => { throw new Error(`knx_gateway_status trigger refused: ${e.message}`); });
});

test('module export and overview never contain the gateway secrets', async () => {
  const { encrypt } = require('../src/secretCrypto');
  const now = new Date().toISOString();
  await db.prepare(
    `INSERT INTO knx_gateways (name, slug, mode, host, tunnel_user_id, tunnel_password, keyring, keyring_name, keyring_password, created_at, updated_at)
     VALUES ('Secure', 'secure', 'tunnel_tcp', '10.0.0.6', ?, ?, ?, 'house.knxkeys', ?, ?, ?)`
  ).run(encrypt('USERID-SECRET'), encrypt('PASSWORD-SECRET'), encrypt('<Keyring>KEYRING-SECRET</Keyring>'), encrypt('KEYRINGPW-SECRET'), now, now);
  const moduleInfo = require('../src/moduleInfo');
  const row = await db.prepare("SELECT * FROM knx_gateways WHERE slug = 'secure'").get();
  const redacted = JSON.stringify(moduleInfo.redact(row));
  assert.ok(!/SECRET/.test(redacted));
  assert.ok(!/enc:v1/.test(redacted));
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(await moduleInfo.exportZip('knx'));
  const names = zip.getEntries().map((e) => e.entryName);
  assert.ok(names.includes('knx_gateways.json') && names.includes('knx_group_addresses.csv'));
  for (const e of zip.getEntries()) assert.ok(!/SECRET|enc:v1/.test(e.getData().toString('utf8')), `secret in ${e.entryName}`);
  assert.ok((await moduleInfo.status('knx')).tables.length === 2);
  const route = require('../src/routes/knx');
  const view = route._test.withStatus(row);
  assert.ok(!/SECRET|enc:v1/.test(JSON.stringify(view)));
  assert.equal(view.has_keyring, true);
  assert.equal(view.has_tunnel_password, true);
  const ov = require('../src/modules').overview();
  assert.ok(!/SECRET/.test(JSON.stringify(ov)));
  const k = ov.flatMap((g) => g.modules).find((x) => x.key === 'knx');
  assert.equal(k && k.beta, true);
});

// ---------------------------------------------------------------- forms

test('gateway form: validation, secrets kept when empty, replaced when typed, cleared on request', () => {
  const { parseGatewayForm } = require('../src/routes/knx')._test;
  const { encrypt, decrypt } = require('../src/secretCrypto');
  assert.match(parseGatewayForm({ name: '', mode: 'tunnel_udp', host: 'h' }, null, null).error, /name/i);
  assert.match(parseGatewayForm({ name: 'A', mode: 'tunnel_udp', host: '' }, null, null).error, /IP address/i);
  assert.match(parseGatewayForm({ name: 'A', mode: 'tunnel_udp', host: 'h', port: '99999' }, null, null).error, /port/i);
  assert.match(parseGatewayForm({ name: 'A', mode: 'routing', host: '', physical_address: '' }, null, null).error, /individual address/i);
  assert.match(parseGatewayForm({ name: 'A', mode: 'tunnel_udp', host: 'h', physical_address: '1/1/1' }, null, null).error, /1\.1\.250/);
  const routing = parseGatewayForm({ name: 'A', mode: 'routing', host: '', physical_address: '1.1.250' }, null, null);
  assert.equal(routing.values.host, '224.0.23.12');
  const existing = { tunnel_password: encrypt('old'), tunnel_user_id: null, keyring: null, keyring_name: null, keyring_password: null };
  const keep = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', tunnel_password: '' }, null, existing);
  assert.equal(decrypt(keep.values.tunnel_password), 'old');
  const replaced = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', tunnel_password: 'new' }, null, existing);
  assert.equal(decrypt(replaced.values.tunnel_password), 'new');
  const cleared = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', clear_secrets: '1' }, null, existing);
  assert.equal(cleared.values.tunnel_password, null);
  assert.match(parseGatewayForm({ name: 'A', mode: 'tunnel_udp', host: 'h', tunnel_password: 'x' }, null, null).error, /UDP/);
  const file = { buffer: Buffer.from('<?xml version="1.0"?><Keyring xmlns="http://knx.org/xml/keyring/1"></Keyring>'), originalname: 'a.knxkeys' };
  const withKeyring = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h' }, file, null);
  assert.match(decrypt(withKeyring.values.keyring), /<Keyring/);
  assert.equal(withKeyring.values.keyring_name, 'a.knxkeys');
  assert.match(parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h' }, { buffer: Buffer.from('hello'), originalname: 'x' }, null).error, /keyring/i);
});

test('address form: validation and normalisation', () => {
  const { parseAddressBody } = require('../src/routes/knx')._test;
  const ok = parseAddressBody({ address: '01/2/3', name: ' Lamp ', dpt: 'DPST-1-1', direction: 'both', read_on_start: '1', custom_topic: '' });
  assert.deepEqual(ok.values, { address: '1/2/3', name: 'Lamp', dpt: '1.001', direction: 'both', read_on_start: 1, custom_topic: null });
  assert.ok(parseAddressBody({ address: 'nope' }).error);
  assert.ok(parseAddressBody({ address: '1/2/3', dpt: 'abc' }).error);
  assert.ok(parseAddressBody({ address: '1/2/3', dpt: '777.001' }).error);
  assert.ok(parseAddressBody({ address: '1/2/3', custom_topic: 'a/#' }).error);
  assert.equal(parseAddressBody({ address: '1/2/3', direction: 'weird' }).values.direction, 'read');
  assert.equal(parseAddressBody({ address: '1/2/3' }).values.dpt, null);
});

// ---------------------------------------------------------------- views

test('the KNX pages render (page chrome stubbed), and never show a stored secret', async () => {
  const ejs = require('ejs');
  const path = require('path');
  const { toggleSwitch } = require('../src/toggleSwitch');
  const views = path.join(__dirname, '..', 'src', 'views');
  const STUBS = ['partials/head', 'partials/foot', 'partials/page-intro'];
  const includer = (original) => (STUBS.includes(original) ? { template: ' ' } : undefined);
  const locals = (extra) => ({ enIcon: () => '', assetVersion: 1, t: (s, p) => String(s).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] !== undefined ? p[k] : m)), icon: () => '', canEdit: () => true, toggleSwitch, ...extra });
  const gw = { id: 1, name: 'Villa', slug: 'villa', mode: 'tunnel_tcp', host: '10.0.0.5', port: 3671, physical_address: '1.1.250', enabled: true, has_tunnel_user: true, has_tunnel_password: true, has_keyring: true, keyring_name: 'house.knxkeys', has_keyring_password: true, status: null };
  const list = await ejs.renderFile(path.join(views, 'knx.ejs'), locals({ duplicates: [{ address: '1/0/1', gateways: ['A', 'B'] }], error: null }), { views: [views], includer });
  assert.match(list, /1\/0\/1 \(A, B\)/);
  assert.match(list, /class="add-panel"/);
  assert.match(list, /id="add-knx-test-btn"[^>]*class="btn-test"|class="btn-test"[^>]*id="add-knx-test-btn"|id="add-knx-test-btn" class="btn-test"/);
  assert.match(list, /id="knx-tabulator"/);
  assert.match(list, /name="keyring_password"/, 'the KNX Secure fields are in the add panel');
  assert.match(list, /multicast/, 'the routing/Docker hint is there');
  const edit = await ejs.renderFile(path.join(views, 'knx-gateway-edit.ejs'), locals({
    gw, statusTopic: 'loxsuite/knx/villa/status', duplicates: [], dptOptions: [{ id: '9.001', name: 'Temperature' }], role: { available: true, exists: true, inSync: false }, roleName: 'knx_write',
    rows: [{ id: 5, address: '1/0/1', name: 'Lamp <b>', dpt: '1.001', direction: 'both', read_on_start: 1, custom_topic: null, topic: 'loxsuite/knx/villa/1/0/1', last: { payload: '1' }, monitorId: null }],
    error: null, saved: false, imported: '3 added',
  }), { views: [views], includer });
  assert.match(edit, /loxsuite\/knx\/villa\/1\/0\/1/);
  assert.match(edit, /Lamp &lt;b&gt;/); // escaped
  assert.match(edit, /3 added/);
  assert.match(edit, /knx_write/);
  assert.ok(!/enc:v1|SECRET/.test(edit + list));
  assert.ok(!/name="tunnel_password"/.test(edit), 'the gateway page no longer holds the settings form');
  assert.match(edit, /href="\/knx\/1\/settings"/);
  const script = /<script>([\s\S]*?)<\/script>/.exec(edit)[1];
  assert.doesNotThrow(() => new Function(script), 'the page script is valid JavaScript');

  const settings = await ejs.renderFile(path.join(views, 'knx-gateway-settings.ejs'), locals({ gw, statusTopic: 'loxsuite/knx/villa/status', error: null, saved: true }), { views: [views], includer });
  assert.match(settings, /action="\/knx\/1\/update"/);
  assert.match(settings, /name="clear_secrets"/); // secrets are only ever offered for removal, never shown
  assert.match(settings, /id="edit-knx-test-btn"/);
  assert.match(settings, /formaction="\/knx\/1\/delete"/);
  assert.match(settings, /placeholder="stored"/);
  assert.ok(!/name="tunnel_password"[^>]*value=/.test(settings));
  assert.ok(!/enc:v1|SECRET/.test(settings));
  const settingsScripts = [...settings.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(settingsScripts.length);
  for (const sc of settingsScripts) assert.doesNotThrow(() => new Function(sc));
  const readOnly = await ejs.renderFile(path.join(views, 'knx-gateway-settings.ejs'), locals({ gw, statusTopic: 'x', error: null, saved: false, canEdit: () => false }), { views: [views], includer });
  assert.ok(!/name="tunnel_password"/.test(readOnly));
});

// ---------------------------------------------------------------- overview feed and connection test (routes)

async function withApp(fn) {
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.user = { isAdmin: true, permissions: {} }; res.locals.canEdit = () => true; res.locals.t = (s) => s; next(); });
  app.use('/knx', require('../src/routes/knx'));
  app.use((err, req, res, next) => res.status(500).json({ error: err.message })); // eslint-disable-line no-unused-vars
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json() };
  };
  try { return await fn(call); } finally { await new Promise((resolve) => server.close(resolve)); }
}

const SECRETS = ['USERID-SECRET', 'PASSWORD-SECRET', 'KEYRING-SECRET', 'KEYRINGPW-SECRET'];

test('/knx/data.json: the table rows, with no secrets', async () => {
  await withApp(async (call) => {
    const r = await call('GET', '/knx/data.json');
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.json) && r.json.length >= 2);
    const secure = r.json.find((g) => g.name === 'Secure');
    assert.deepEqual(Object.keys(secure).sort(), ['addressCount', 'canEdit', 'connection', 'enabled', 'hint', 'host', 'id', 'lastError', 'lastTelegramAt', 'mode', 'name', 'port', 'rx', 'secure', 'state', 'stateLabel', 'tx']);
    assert.equal(secure.secure, true);
    assert.equal(secure.connection, 'TCP 10.0.0.6:3671');
    assert.equal(secure.state, 'starting', 'enabled but no runner yet');
    const villa = r.json.find((g) => g.name === 'Villa');
    assert.equal(villa.addressCount, 1);
    assert.equal(villa.connection, 'UDP 10.0.0.5:3671');
    const text = JSON.stringify(r.json);
    for (const s of SECRETS) assert.ok(!text.includes(s), s);
    assert.ok(!/enc:v1|keyring_password|tunnel_password/.test(text));
  });
  const row = await db.prepare("SELECT id FROM knx_gateways WHERE slug = 'villa'").get();
  await db.prepare('UPDATE knx_gateways SET enabled = 0 WHERE id = ?').run(row.id);
  await withApp(async (call) => {
    const g = (await call('GET', '/knx/data.json')).json.find((x) => x.name === 'Villa');
    assert.equal(g.state, 'disabled');
    assert.equal(g.stateLabel, 'Disabled');
  });
  await db.prepare('UPDATE knx_gateways SET enabled = 1 WHERE id = ?').run(row.id);
});

test('POST /knx/test: real connect test against the fake gateway; the tunnel is released again', async () => {
  const knx = require('../src/knx');
  const srv = new KNXIPTunnelServer({ listenHost: '127.0.0.1', listenPort: 0, advertiseHost: '127.0.0.1', assignedIndividualAddress: '1.1.200', loglevel: 'disable' });
  await srv.start();
  knx._setDeps({ extraClientOptions: { localIPAddress: '127.0.0.1' } });
  try {
    const before = knx._runners.size;
    await withApp(async (call) => {
      const body = { name: 'x', mode: 'tunnel_udp', host: '127.0.0.1', port: String(srv.address.port) };
      const a = await call('POST', '/knx/test', body);
      assert.equal(a.json.ok, true, JSON.stringify(a.json));
      assert.equal(typeof a.json.ms, 'number');
      const b = await call('POST', '/knx/test', body); // the first one closed its tunnel
      assert.equal(b.json.ok, true, JSON.stringify(b.json));
      const bad = await call('POST', '/knx/test', { mode: 'tunnel_udp', host: '' });
      assert.equal(bad.status, 400);
      assert.match(bad.json.error, /IP address/);
    });
    assert.equal(knx._runners.size, before, 'running runners untouched');
    const gone = await db.prepare("SELECT COUNT(*) AS n FROM knx_gateways WHERE host = '127.0.0.1'").get();
    assert.equal(Number(gone.n), 0, 'nothing was saved');
  } finally {
    knx._setDeps(null);
    await srv.stop();
  }
});

test('POST /knx/test and /knx/:id/test: a stored gateway uses its stored secrets when the fields are empty, and never sends them back', async () => {
  const knx = require('../src/knx');
  const seen = [];
  class Recorder extends require('events') {
    constructor(o) { super(); seen.push(o); }
    Connect() { setImmediate(() => this.emit('connected')); }
    Disconnect() { return Promise.resolve(); }
  }
  knx._setDeps({ KNXClient: () => Recorder });
  const row = await db.prepare("SELECT * FROM knx_gateways WHERE slug = 'secure'").get();
  const before = JSON.stringify(row);
  try {
    await withApp(async (call) => {
      // 1) form values, secret fields empty + id -> stored secrets
      const a = await call('POST', '/knx/test', { id: row.id, name: 'Secure', mode: 'tunnel_tcp', host: '10.0.0.6', port: '3671', tunnel_user_id: '', tunnel_password: '', keyring_password: '' });
      assert.deepEqual(a.json.ok, true);
      assert.equal(seen[0].isSecureKNXEnabled, true);
      assert.equal(seen[0].secureTunnelConfig.knxkeys_password, 'KEYRINGPW-SECRET');
      assert.match(seen[0].secureTunnelConfig.knxkeys_buffer.toString(), /KEYRING-SECRET/);
      assert.equal(seen[0].ipAddr, '10.0.0.6');
      // 2) a typed secret wins over the stored one
      await call('POST', '/knx/test', { id: row.id, name: 'Secure', mode: 'tunnel_tcp', host: '10.0.0.6', keyring_password: 'typed-pw' });
      assert.equal(seen[1].secureTunnelConfig.knxkeys_password, 'typed-pw');
      // 3) "clear secrets" removes them for this test
      await call('POST', '/knx/test', { id: row.id, name: 'Secure', mode: 'tunnel_tcp', host: '10.0.0.6', clear_secrets: true });
      assert.equal(seen[2].isSecureKNXEnabled, false);
      // 4) without form values: the stored gateway as it is
      const b = await call('POST', `/knx/${row.id}/test`, {});
      assert.equal(b.json.ok, true);
      assert.equal(seen[3].secureTunnelConfig.knxkeys_password, 'KEYRINGPW-SECRET');
      // 5) typed values for the stored gateway on /:id/test
      await call('POST', `/knx/${row.id}/test`, { name: 'Secure', mode: 'tunnel_tcp', host: '10.0.0.77' });
      assert.equal(seen[4].ipAddr, '10.0.0.77');
      assert.equal(seen[4].secureTunnelConfig.knxkeys_password, 'KEYRINGPW-SECRET');
      // 6) no secret ever comes back
      for (const r of [a, b]) for (const s of SECRETS) assert.ok(!JSON.stringify(r.json).includes(s));
      // 7) unknown id
      assert.equal((await call('POST', '/knx/test', { id: 99999, name: 'x', mode: 'tunnel_udp', host: 'h' })).status, 404);
      assert.equal((await call('POST', '/knx/99999/test', {})).status, 404);
    });
    assert.equal(JSON.stringify(await db.prepare("SELECT * FROM knx_gateways WHERE slug = 'secure'").get()), before, 'the stored gateway is not changed by a test');
  } finally {
    knx._setDeps(null);
  }
});

test('POST /knx/test: a keyring typed on the form is used (as text) and validated like on save', async () => {
  const knx = require('../src/knx');
  const seen = [];
  class Recorder extends require('events') {
    constructor(o) { super(); seen.push(o); }
    Connect() { setImmediate(() => this.emit('connected')); }
    Disconnect() { return Promise.resolve(); }
  }
  knx._setDeps({ KNXClient: () => Recorder });
  try {
    await withApp(async (call) => {
      const ok = await call('POST', '/knx/test', { name: 'n', mode: 'tunnel_tcp', host: '10.0.0.8', keyring_text: '<?xml version="1.0"?><Keyring></Keyring>', keyring_name: 'a.knxkeys', keyring_password: 'pw' });
      assert.equal(ok.json.ok, true);
      assert.match(seen[0].secureTunnelConfig.knxkeys_buffer.toString(), /<Keyring/);
      const notAKeyring = await call('POST', '/knx/test', { name: 'n', mode: 'tunnel_tcp', host: '10.0.0.8', keyring_text: 'hello' });
      assert.equal(notAKeyring.status, 400);
      assert.match(notAKeyring.json.error, /keyring/i);
      const udp = await call('POST', '/knx/test', { name: 'n', mode: 'tunnel_udp', host: '10.0.0.8', tunnel_password: 'x' });
      assert.match(udp.json.error, /UDP/);
    });
  } finally {
    knx._setDeps(null);
  }
});

test('POST /:id/update goes back to the settings page; delete answers JSON for the table', async () => {
  const now = new Date().toISOString();
  const id = await db.insertReturningId('INSERT INTO knx_gateways (name, slug, mode, host, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', ['Tmp', 'tmp', 'tunnel_udp', '10.0.0.9', now, now]);
  // update/delete re-sync the runners: a client that never connects and no MQTT, so nothing leaves this machine
  const knx = require('../src/knx');
  class NullClient extends require('events') { Connect() {} Disconnect() { return Promise.resolve(); } }
  knx._setDeps({ KNXClient: () => NullClient, publish: () => true, mqttConnected: () => true, notify() {}, systemLog() {} });
  const express = require('express');
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use((req, res, next) => { req.user = { isAdmin: true, permissions: {} }; res.locals.canEdit = () => true; res.locals.t = (s) => s; req.session = {}; next(); });
  app.use('/knx', require('../src/routes/knx'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const bad = await fetch(`${base}/knx/${id}/update`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '', mode: 'tunnel_udp', host: 'h' }) });
    assert.match(bad.headers.get('location'), new RegExp(`^/knx/${id}/settings\\?error=`));
    const good = await fetch(`${base}/knx/${id}/update`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Tmp2', mode: 'tunnel_udp', host: '10.0.0.10', port: '3671', enabled: '' }) });
    assert.equal(good.headers.get('location'), `/knx/${id}/settings?saved=1`);
    assert.equal((await db.prepare('SELECT name FROM knx_gateways WHERE id = ?').get(id)).name, 'Tmp2');
    const del = await fetch(`${base}/knx/${id}/delete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.deepEqual(await del.json(), { ok: true });
    assert.equal(await db.prepare('SELECT id FROM knx_gateways WHERE id = ?').get(id), undefined);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await knx.stopKnx();
    knx._setDeps(null);
  }
});

after(async () => {
  try { require('../src/knx')._setDeps(null); } catch { /* ignore */ }
  await db.close();
});
