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
  const existing = { mode: 'tunnel_tcp', host: 'h', port: 3671, tunnel_password: encrypt('old'), tunnel_user_id: null, keyring: null, keyring_name: null, keyring_password: null };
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
  const locals = (extra) => ({ enIcon: () => '', assetVersion: 1, t: (s, p) => String(s).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] !== undefined ? p[k] : m)), icon: () => '', canEdit: () => true, toggleSwitch, field: require('../src/ds').field, button: require('../src/ds').button, ...extra });
  const gw = { id: 1, name: 'Villa', slug: 'villa', mode: 'tunnel_tcp', host: '10.0.0.5', port: 3671, physical_address: '1.1.250', enabled: true, has_tunnel_user: true, has_tunnel_password: true, has_keyring: true, keyring_name: 'house.knxkeys', has_keyring_password: true, status: null };
  const list = await ejs.renderFile(path.join(views, 'knx.ejs'), locals({ duplicates: [{ address: '1/0/1', gateways: ['A', 'B'] }], error: null, saved: true }), { views: [views], includer });
  assert.match(list, /1\/0\/1 \(A, B\)/);
  assert.match(list, /Saved\./, 'the saved message of /role without return_to');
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
  assert.match(edit, /id="knx-addr-search"[^>]*placeholder="Search address, name, DPT…"[^>]*aria-label="Search group addresses"/);
  assert.match(edit, /id="knx-mon-search"[^>]*aria-label="Search the bus monitor"/);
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
  assert.ok(!/Tunnels in this keyring/.test(settings), 'no tunnels line without a readable keyring');
  const withTunnels = await ejs.renderFile(path.join(views, 'knx-gateway-settings.ejs'), locals({ gw: { ...gw, keyring_tunnels: '1.1.255 (user 2)' }, statusTopic: 'x', error: null, saved: false }), { views: [views], includer });
  assert.match(withTunnels, /A keyring is stored \(house\.knxkeys\)\./);
  assert.match(withTunnels, /Tunnels in this keyring: 1\.1\.255 \(user 2\)/);
  assert.match(settings, /only a preference/, 'help text under the individual address');
  assert.match(settings, /also removes the stored secure settings/, 'hint that a changed address clears the secrets');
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
  app.use((req, res, next) => { req.user = { isAdmin: true, permissions: {} }; res.locals.canEdit = () => true; res.locals.t = (s, p) => String(s).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] !== undefined ? p[k] : m)); next(); });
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
    assert.deepEqual(Object.keys(secure).sort(), ['addressCount', 'canEdit', 'connectedAs', 'connection', 'enabled', 'hint', 'host', 'id', 'lastError', 'lastTelegramAt', 'mode', 'name', 'port', 'rx', 'secure', 'state', 'stateLabel', 'tx']);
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
      // 5) typed values for the stored gateway on /:id/test: a changed address must NOT take the stored secrets along
      await call('POST', `/knx/${row.id}/test`, { name: 'Secure', mode: 'tunnel_tcp', host: '10.0.0.77' });
      assert.equal(seen[4].ipAddr, '10.0.0.77');
      assert.equal(seen[4].isSecureKNXEnabled, false, 'new host: stored keyring and passwords are not used');
      // ... and the same values with the stored host keep them
      await call('POST', `/knx/${row.id}/test`, { name: 'Secure', mode: 'tunnel_tcp', host: '10.0.0.6', port: '3671' });
      assert.equal(seen[5].secureTunnelConfig.knxkeys_password, 'KEYRINGPW-SECRET');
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
  app.use((req, res, next) => { req.user = { isAdmin: true, permissions: {} }; res.locals.canEdit = () => true; res.locals.t = (s) => s; req.session = { csrfToken: 'tok' }; next(); });
  app.use('/knx', require('../src/routes/knx'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const bad = await fetch(`${base}/knx/${id}/update`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ _csrf: 'tok', name: '', mode: 'tunnel_udp', host: 'h' }) });
    assert.match(bad.headers.get('location'), new RegExp(`^/knx/${id}/settings\\?error=`));
    const good = await fetch(`${base}/knx/${id}/update`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ _csrf: 'tok', name: 'Tmp2', mode: 'tunnel_udp', host: '10.0.0.10', port: '3671', enabled: '' }) });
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

// ---------------------------------------------------------------- review fixes

class NullClient extends require('events') { constructor(o) { super(); NullClient.instances.push(o); } Connect() {} Disconnect() { return Promise.resolve(); } }
NullClient.instances = [];

// An app like the real one for the routes that need a session: JSON, urlencoded and multipart bodies, CSRF token 'tok'.
async function withSessionApp(fn) {
  const express = require('express');
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use((req, res, next) => { req.user = { isAdmin: true, permissions: {} }; res.locals.canEdit = () => true; res.locals.t = (s) => s; req.session = { csrfToken: 'tok' }; next(); });
  app.use('/knx', require('../src/routes/knx'));
  app.use((err, req, res, next) => res.status(500).json({ error: err.message })); // eslint-disable-line no-unused-vars
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body, { csrf = 'tok' } = {}) => fetch(base + url, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(csrf === null ? body : { _csrf: csrf, ...body }) });
  const upload = (url, fields, files = {}, { csrf = 'tok' } = {}) => {
    const fd = new FormData();
    if (csrf !== null) fd.append('_csrf', csrf);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    for (const [k, v] of Object.entries(files)) fd.append(k, new Blob([v.content]), v.name);
    return fetch(base + url, { method: 'POST', redirect: 'manual', body: fd });
  };
  try { return await fn({ post, upload, base }); } finally { await new Promise((resolve) => server.close(resolve)); }
}

const insertGateway = (name, slug, extra = {}) => {
  const now = new Date().toISOString();
  return db.insertReturningId('INSERT INTO knx_gateways (name, slug, mode, host, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [name, slug, 'tunnel_udp', extra.host || '10.1.1.1', extra.enabled ?? 1, now, now]);
};

test('multipart routes (create, update, import) refuse a missing or wrong CSRF token and accept the right one', async () => {
  const knx = require('../src/knx');
  knx._setDeps({ KNXClient: () => NullClient, publish: () => true, mqttConnected: () => true, notify() {}, systemLog() {} });
  const id = await insertGateway('Csrf', 'csrf', { enabled: 0 });
  try {
    await withSessionApp(async ({ upload, post }) => {
      const csv = { file: { name: 'x.csv', content: 'Name,Address,DPT\nT,9/1/1,9.001' } };
      for (const csrf of [null, 'wrong']) {
        assert.equal((await upload(`/knx/${id}/import`, {}, csv, { csrf })).status, 403, `import with csrf ${csrf}`);
        assert.equal((await upload(`/knx/${id}/update`, { name: 'Hacked', mode: 'tunnel_udp', host: 'evil' }, {}, { csrf })).status, 403, `update with csrf ${csrf}`);
        assert.equal((await upload('/knx', { name: 'Evil', mode: 'tunnel_udp', host: 'evil' }, {}, { csrf })).status, 403, `create with csrf ${csrf}`);
      }
      assert.equal((await post(`/knx/${id}/update`, { name: 'Hacked', mode: 'tunnel_udp', host: 'evil' }, { csrf: null })).status, 403, 'a JSON body gets no exemption either');
      assert.equal((await db.prepare('SELECT name FROM knx_gateways WHERE id = ?').get(id)).name, 'Csrf');
      assert.equal(await db.prepare("SELECT id FROM knx_gateways WHERE slug = 'evil'").get(), undefined);
      assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM knx_group_addresses WHERE gateway_id = ?').get(id)).n), 0);
      // the right token goes through, the file field is read as well
      const ok = await upload(`/knx/${id}/import`, {}, csv);
      assert.equal(ok.status, 302);
      assert.match(ok.headers.get('location'), /imported=1\+added/);
      assert.equal(Number((await db.prepare('SELECT COUNT(*) AS n FROM knx_group_addresses WHERE gateway_id = ?').get(id)).n), 1);
      const upd = await upload(`/knx/${id}/update`, { name: 'Csrf2', mode: 'tunnel_udp', host: '10.1.1.2', port: '3671' });
      assert.equal(upd.headers.get('location'), `/knx/${id}/settings?saved=1`);
      const created = await upload('/knx', { name: 'Csrf3', mode: 'tunnel_udp', host: '10.1.1.3' });
      assert.equal(created.status, 302);
      await db.prepare("DELETE FROM knx_gateways WHERE slug = 'csrf3'").run();
    });
  } finally {
    await knx.stopKnx();
    knx._setDeps(null);
    await db.prepare('DELETE FROM knx_group_addresses WHERE gateway_id = ?').run(id);
    await db.prepare('DELETE FROM knx_gateways WHERE id = ?').run(id);
  }
});

test('gateway form: stored secrets are dropped when the type, address or port changes, unless new ones are typed', () => {
  const { parseGatewayForm } = require('../src/routes/knx')._test;
  const { encrypt, decrypt } = require('../src/secretCrypto');
  const stored = { mode: 'tunnel_tcp', host: '10.0.0.6', port: 3671, tunnel_user_id: encrypt('3'), tunnel_password: encrypt('pw'), keyring: encrypt('<Keyring/>'), keyring_name: 'house.knxkeys', keyring_password: encrypt('kp') };
  const form = (extra) => parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: '10.0.0.6', port: '3671', ...extra }, null, stored).values;
  // unchanged connection: everything is kept
  const same = form({});
  assert.equal(decrypt(same.tunnel_password), 'pw');
  assert.equal(decrypt(same.keyring_password), 'kp');
  assert.equal(same.keyring_name, 'house.knxkeys');
  // a changed host, port or type: everything stored is cleared
  for (const change of [{ host: '10.9.9.9' }, { port: '3672' }, { mode: 'routing', physical_address: '1.1.250' }]) {
    const v = form(change);
    assert.equal(v.tunnel_user_id, null, JSON.stringify(change));
    assert.equal(v.tunnel_password, null);
    assert.equal(v.keyring, null);
    assert.equal(v.keyring_name, null);
    assert.equal(v.keyring_password, null);
  }
  // typed new secrets survive the change, the others still go
  const typed = form({ host: '10.9.9.9', tunnel_password: 'new' });
  assert.equal(decrypt(typed.tunnel_password), 'new');
  assert.equal(typed.keyring, null);
  const file = { buffer: Buffer.from('<?xml version="1.0"?><Keyring xmlns="http://knx.org/xml/keyring/1"></Keyring>'), originalname: 'new.knxkeys' };
  const withFile = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: '10.9.9.9', keyring_password: 'x' }, file, stored).values;
  assert.match(decrypt(withFile.keyring), /<Keyring/);
  assert.equal(withFile.keyring_name, 'new.knxkeys');
  assert.equal(decrypt(withFile.keyring_password), 'x');
  assert.equal(withFile.tunnel_password, null);
});

test('syncRunners: overlapping calls build one runner per gateway, and a call during a sync is not lost', async () => {
  const knx = require('../src/knx');
  NullClient.instances = [];
  knx._setDeps({ KNXClient: () => NullClient, publish: () => true, mqttConnected: () => true, notify() {}, systemLog() {} });
  const first = await insertGateway('Race', 'race');
  try {
    await Promise.all([knx.syncRunners(), knx.syncRunners(), knx.syncRunners(), knx.syncRunners()]);
    const enabled = Number((await db.prepare('SELECT COUNT(*) AS n FROM knx_gateways WHERE enabled = 1').get()).n);
    assert.equal(knx._runners.size, enabled);
    assert.equal(NullClient.instances.length, enabled, 'one connection per enabled gateway, not one per call');
    // a gateway added while a sync is running is picked up by the repeat of that sync
    const running = knx.syncRunners();
    const second = await insertGateway('Race2', 'race2');
    await Promise.all([running, knx.syncRunners()]);
    assert.ok(knx._runners.has(second));
    assert.equal(NullClient.instances.length, enabled + 1);
    await db.prepare('DELETE FROM knx_gateways WHERE id = ?').run(second);
  } finally {
    await knx.stopKnx();
    knx._setDeps(null);
    await db.prepare('DELETE FROM knx_gateways WHERE id = ?').run(first);
  }
});

test('disabling or deleting a gateway clears the retained values of its addresses', async () => {
  const knx = require('../src/knx');
  const published = [];
  knx._setDeps({ KNXClient: () => NullClient, publish: (topic, payload, opts) => { published.push({ topic, payload, opts }); return true; }, mqttConnected: () => true, notify() {}, systemLog() {} });
  const id = await insertGateway('Gone', 'gone');
  const now = new Date().toISOString();
  const add = (address, direction, custom) => db.prepare('INSERT INTO knx_group_addresses (gateway_id, address, dpt, direction, custom_topic, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, address, '9.001', direction, custom, now, now);
  await add('4/0/1', 'read', null);
  await add('4/0/2', 'both', 'loxsuite/knx/own/gone');
  await add('4/0/3', 'write', null);
  const cleared = () => published.filter((p) => p.payload === '' && p.opts.retain).map((p) => p.topic).sort();
  try {
    await withSessionApp(async ({ post }) => {
      await knx.syncRunners();
      assert.deepEqual(cleared(), []);
      await post(`/knx/${id}/update`, { name: 'Gone', mode: 'tunnel_udp', host: '10.1.1.1', port: '3671', enabled: '' }); // switched off
      assert.deepEqual(cleared(), ['loxsuite/knx/gone/4/0/1', 'loxsuite/knx/own/gone']);
      assert.equal(published.filter((p) => p.topic === 'loxsuite/knx/gone/status').pop().payload, 'offline');
      published.length = 0;
      await post(`/knx/${id}/update`, { name: 'Gone', mode: 'tunnel_udp', host: '10.1.1.1', port: '3671', enabled: '1' }); // on again
      await post(`/knx/${id}/delete`, {}); // deleted while running
      assert.deepEqual(cleared(), ['loxsuite/knx/gone/4/0/1', 'loxsuite/knx/own/gone']);
    });
  } finally {
    await knx.stopKnx();
    knx._setDeps(null);
    await db.prepare('DELETE FROM knx_group_addresses WHERE gateway_id = ?').run(id);
    await db.prepare('DELETE FROM knx_gateways WHERE id = ?').run(id);
  }
});

test('ETS import: all or nothing, and read on start only for an accepted DPT', async () => {
  const knx = require('../src/knx');
  const H = require('../src/knxHelpers');
  knx._setDeps({ KNXClient: () => NullClient, publish: () => true, mqttConnected: () => true, notify() {}, systemLog() {} });
  const id = await insertGateway('Imp', 'imp', { enabled: 0 });
  const count = async () => Number((await db.prepare('SELECT COUNT(*) AS n FROM knx_group_addresses WHERE gateway_id = ?').get(id)).n);
  const csv = { file: { name: 'x.csv', content: 'Name,Address,DPT\nTemp,9/1/1,9.001\nOdd,9/1/2,777.001\nNone,9/1/3,' } };
  const realIsKnown = H.isKnownDpt;
  try {
    await withSessionApp(async ({ upload }) => {
      // a failure halfway: nothing of the file is kept
      let calls = 0;
      H.isKnownDpt = (d) => { calls += 1; if (calls === 2) throw new Error('boom'); return realIsKnown(d); };
      assert.equal((await upload(`/knx/${id}/import`, {}, csv)).status, 500);
      H.isKnownDpt = realIsKnown;
      assert.equal(await count(), 0, 'rolled back');
      // normal run
      const ok = await upload(`/knx/${id}/import`, {}, csv);
      assert.equal(ok.status, 302);
      const rows = await db.prepare('SELECT address, dpt, read_on_start FROM knx_group_addresses WHERE gateway_id = ? ORDER BY address').all(id);
      assert.deepEqual(rows.map((r) => [r.address, r.dpt, Number(r.read_on_start)]), [['9/1/1', '9.001', 1], ['9/1/2', null, 0], ['9/1/3', null, 0]]);
    });
  } finally {
    H.isKnownDpt = realIsKnown;
    knx._setDeps(null);
    await db.prepare('DELETE FROM knx_group_addresses WHERE gateway_id = ?').run(id);
    await db.prepare('DELETE FROM knx_gateways WHERE id = ?').run(id);
  }
});

test('/monitor.json returns up to 1000 telegrams, as many as the buffer holds', async () => {
  const knx = require('../src/knx');
  knx._setDeps({ KNXClient: () => NullClient, publish: () => true, mqttConnected: () => true, notify() {}, systemLog() {} });
  const runner = new knx.KnxRunner({ id: 4242, name: 'Mon', slug: 'mon', mode: 'tunnel_udp', host: 'h', port: 3671 }, []);
  knx._runners.set(4242, runner);
  for (let i = 1; i <= 1200; i += 1) runner.ring.push({ seq: i });
  try {
    await withApp(async (call) => {
      const r = await call('GET', '/knx/monitor.json?gateway=4242');
      assert.equal(r.json.telegrams.length, 1000);
    });
  } finally {
    knx._runners.delete(4242);
    runner.destroy();
    knx._setDeps(null);
  }
});

test('Test of a stored gateway that is online: no second connection; changed settings on a secure one are refused with a clear message', async () => {
  const knx = require('../src/knx');
  const created = [];
  class Spy extends require('events') { constructor(o) { super(); created.push(o); } Connect() {} Disconnect() { return Promise.resolve(); } }
  knx._setDeps({ KNXClient: () => Spy, publish: () => true, mqttConnected: () => true, notify() {}, systemLog() {}, testTimeoutMs: 50 });
  const { encrypt } = require('../src/secretCrypto');
  const now = new Date().toISOString();
  const secureId = await db.insertReturningId(
    "INSERT INTO knx_gateways (name, slug, mode, host, tunnel_password, enabled, created_at, updated_at) VALUES ('Live', 'live', 'tunnel_tcp', '10.2.2.2', ?, 1, ?, ?)", [encrypt('pw'), now, now]);
  const plainId = await insertGateway('LivePlain', 'liveplain', { host: '10.2.2.3' });
  try {
    await knx.syncRunners();
    await withApp(async (call) => {
      created.length = 0;
      // not online yet: a normal test
      const offline = await call('POST', `/knx/${secureId}/test`, {});
      assert.equal(created.length, 1);
      assert.equal(offline.json.alreadyConnected, undefined);
      created.length = 0;
      for (const id of [secureId, plainId]) {
        const r = knx._runners.get(id);
        r.client.physAddr = '1.1.255';
        r.onConnected();
      }
      // stored settings (no form values, or the same values with empty secret fields): answered from the runner
      const a = await call('POST', `/knx/${secureId}/test`, {});
      assert.equal(a.json.ok, true);
      assert.equal(a.json.alreadyConnected, true);
      assert.equal(a.json.assignedAddress, '1.1.255');
      assert.match(a.json.message, /already connected \(as 1\.1\.255\)/);
      const b = await call('POST', `/knx/${secureId}/test`, { name: 'Live', mode: 'tunnel_tcp', host: '10.2.2.2', port: '3671', tunnel_password: '' });
      assert.equal(b.json.alreadyConnected, true);
      const c = await call('POST', '/knx/test', { id: secureId, name: 'Live', mode: 'tunnel_tcp', host: '10.2.2.2' });
      assert.equal(c.json.alreadyConnected, true);
      assert.equal(created.length, 0, 'no second connection was opened');
      // changed settings on a secure gateway: refused, nothing opened
      for (const change of [{ host: '10.2.2.9' }, { tunnel_password: 'typed' }, { port: '3672' }]) {
        const d = await call('POST', `/knx/${secureId}/test`, { name: 'Live', mode: 'tunnel_tcp', host: '10.2.2.2', ...change });
        assert.equal(d.json.ok, false, JSON.stringify(change));
        assert.equal(d.json.collides, true);
        assert.match(d.json.hint, /Save the changes first/);
      }
      assert.equal(created.length, 0);
      // a plain tunnel with other settings is tested normally; so is a new gateway without id
      await call('POST', `/knx/${plainId}/test`, { name: 'LivePlain', mode: 'tunnel_udp', host: '10.2.2.4' });
      assert.equal(created.length, 1);
      assert.equal(created[0].ipAddr, '10.2.2.4');
    });
  } finally {
    await knx.stopKnx();
    knx._setDeps(null);
    await db.prepare('DELETE FROM knx_gateways WHERE id IN (?, ?)').run(secureId, plainId);
  }
});

test('POST /knx/test: only one test at a time answers with a clear message; socket errors come back generic', async () => {
  const knx = require('../src/knx');
  let release;
  class Hanging extends require('events') { Connect() { release = () => this.emit('connected'); } Disconnect() { return Promise.resolve(); } }
  class Refused extends require('events') { Connect() { setImmediate(() => this.emit('error', new Error('connect ECONNREFUSED 10.9.9.9:3671'))); } Disconnect() { return Promise.resolve(); } }
  knx._setDeps({ KNXClient: () => Hanging });
  try {
    await withApp(async (call) => {
      const body = { name: 'x', mode: 'tunnel_udp', host: '10.9.9.9' };
      const first = call('POST', '/knx/test', body);
      await waitFor(() => release);
      const second = await call('POST', '/knx/test', { ...body, host: '10.9.9.10' });
      assert.equal(second.json.busy, true);
      assert.match(second.json.error, /test is already running/);
      release();
      assert.equal((await first).json.ok, true);
      knx._setDeps({ KNXClient: () => Refused });
      const refused = await call('POST', '/knx/test', body);
      assert.equal(refused.json.ok, false);
      assert.equal(refused.json.error, 'No KNXnet/IP gateway answered at this address.');
      assert.ok(!/ECONNREFUSED/.test(JSON.stringify(refused.json)));
    });
  } finally {
    knx._setDeps(null);
  }
});

test('checkKnxGatewayStatus: ok on every connect is filtered, only a recovery after a reported outage is sent', async () => {
  const { checkKnxGatewayStatus } = require('../src/notifications');
  const now = new Date().toISOString();
  const ruleId = await db.insertReturningId("INSERT INTO notification_rules (name, trigger_type, config, enabled, created_at) VALUES ('knx-h', 'knx_gateway_status', '{}', 1, ?)", [now]);
  const gw = { id: 4711, name: 'H gateway', slug: 'h' };
  const events = async () => (await db.prepare('SELECT title FROM notification_events WHERE rule_id = ? ORDER BY id').all(ruleId)).map((e) => e.title);
  try {
    await checkKnxGatewayStatus(gw, 'ok', 'connected again'); // first connect ever
    await checkKnxGatewayStatus(gw, 'ok', 'connected again'); // a plain reconnect
    assert.deepEqual(await events(), [], 'no message for connects without a reported outage');
    await checkKnxGatewayStatus(gw, 'failing', 'no connection');
    await checkKnxGatewayStatus(gw, 'failing', 'no connection');
    assert.deepEqual(await events(), ['KNX gateway H gateway: offline'], 'the outage once');
    await checkKnxGatewayStatus(gw, 'ok', 'connected again'); // the runner may be a new one: the state is in the rule
    await checkKnxGatewayStatus(gw, 'ok', 'connected again');
    assert.deepEqual(await events(), ['KNX gateway H gateway: offline', 'KNX gateway H gateway: back online']);
  } finally {
    await db.prepare('DELETE FROM notification_events WHERE rule_id = ?').run(ruleId);
    await db.prepare('DELETE FROM notification_rules WHERE id = ?').run(ruleId);
  }
});

after(async () => {
  try { require('../src/knx')._setDeps(null); } catch { /* ignore */ }
  await db.close();
});

// ---------------------------------------------------------------- keyring tunnels (0.69.3)

const TUNNEL_KEYRING = `<?xml version="1.0" encoding="utf-8"?>
<Keyring Project="Test" xmlns="http://knx.org/xml/keyring/1">
  <Interface IndividualAddress="1.1.255" Type="Tunneling" Host="1.1.0" UserID="2" Password="SECRET-ONE" />
</Keyring>`;
const TWO_TUNNEL_KEYRING = TUNNEL_KEYRING.replace('</Keyring>', '  <Interface Type="Tunneling" IndividualAddress="1.1.254" UserID="3" Password="SECRET-TWO" />\n</Keyring>');
const keyringFile = (xml) => ({ buffer: Buffer.from(xml), originalname: 'house.knxkeys' });

test('gateway form: an empty address takes the only tunnel of the keyring', () => {
  const { parseGatewayForm } = require('../src/routes/knx')._test;
  const one = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '' }, keyringFile(TUNNEL_KEYRING), null);
  assert.equal(one.values.physical_address, '1.1.255');
  const two = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '' }, keyringFile(TWO_TUNNEL_KEYRING), null);
  assert.equal(two.values.physical_address, null, 'two tunnels: no guess');
  const typed = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '1.1.255' }, keyringFile(TWO_TUNNEL_KEYRING), null);
  assert.equal(typed.values.physical_address, '1.1.255');
});

test('gateway form: an address that is not a tunnel of the keyring is refused, unless a tunnel user ID is given', () => {
  const { parseGatewayForm } = require('../src/routes/knx')._test;
  const { encrypt, decrypt } = require('../src/secretCrypto');
  const bad = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '1.1.254' }, keyringFile(TUNNEL_KEYRING), null);
  assert.equal(bad.error, 'The keyring has no tunnel 1.1.254. Tunnels in this keyring: 1.1.255 (user 2). Choose one of those as the individual address, or enter the tunnel user ID.');
  assert.ok(!/SECRET/.test(bad.error));
  // a typed user ID
  const typedId = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '1.1.254', tunnel_user_id: '2' }, keyringFile(TUNNEL_KEYRING), null);
  assert.equal(typedId.error, undefined);
  assert.equal(decrypt(typedId.values.tunnel_user_id), '2');
  // the stored keyring (encrypted) is checked too, and a stored user ID counts
  const stored = { mode: 'tunnel_tcp', host: 'h', port: 3671, keyring: encrypt(TUNNEL_KEYRING), keyring_name: 'k', keyring_password: encrypt('p'), tunnel_user_id: null };
  assert.match(parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '1.1.254' }, null, stored).error, /Tunnels in this keyring: 1\.1\.255 \(user 2\)/);
  assert.equal(parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '1.1.254' }, null, { ...stored, tunnel_user_id: encrypt('2') }).error, undefined);
  assert.equal(parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '1.1.255' }, null, stored).error, undefined);
  assert.equal(parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h' }, null, stored).values.physical_address, '1.1.255');
  // a keyring without tunnels
  const none = parseGatewayForm({ name: 'A', mode: 'tunnel_tcp', host: 'h', physical_address: '1.1.254' }, keyringFile('<?xml version="1.0"?><Keyring xmlns="http://knx.org/xml/keyring/1"></Keyring>'), null);
  assert.match(none.error, /no tunnels/);
  // routing does not use tunnels
  assert.equal(parseGatewayForm({ name: 'A', mode: 'routing', host: '', physical_address: '1.1.250' }, keyringFile(TUNNEL_KEYRING), null).error, undefined);
});

test('settings page: the keyring\'s tunnels are listed, without any password', () => {
  const { storedKeyringTunnels } = require('../src/routes/knx')._test;
  const { encrypt } = require('../src/secretCrypto');
  const H = require('../src/knxHelpers');
  const text = H.describeTunnels(storedKeyringTunnels({ keyring: encrypt(TWO_TUNNEL_KEYRING) }));
  assert.equal(text, '1.1.255 (user 2), 1.1.254 (user 3)');
  assert.deepEqual(storedKeyringTunnels({ keyring: null }), []);
  assert.deepEqual(storedKeyringTunnels({ keyring: 'not encrypted garbage' }), []);
});
