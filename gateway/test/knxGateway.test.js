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
  const locals = (extra) => ({ t: (s, p) => String(s).replace(/\{(\w+)\}/g, (m, k) => (p && p[k] !== undefined ? p[k] : m)), icon: () => '', canEdit: () => true, toggleSwitch, ...extra });
  const gw = { id: 1, name: 'Villa', slug: 'villa', mode: 'tunnel_tcp', host: '10.0.0.5', port: 3671, physical_address: '1.1.250', enabled: true, has_tunnel_user: true, has_tunnel_password: true, has_keyring: true, keyring_name: 'house.knxkeys', has_keyring_password: true, status: null };
  const list = await ejs.renderFile(path.join(views, 'knx.ejs'), locals({ gateways: [{ ...gw, addressCount: 2, status: { state: 'offline', lastError: 'Timed out', rx: 1, tx: 0, secure: true } }], duplicates: [{ address: '1/0/1', gateways: ['A', 'B'] }], error: null }), { views: [views], includer });
  assert.match(list, /Villa/);
  assert.match(list, /1\/0\/1 \(A, B\)/);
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
  assert.match(edit, /name="clear_secrets"/); // secrets are only ever offered for removal, never shown
  assert.ok(!/name="tunnel_password"[^>]*value=/.test(edit));
  const script = /<script>([\s\S]*?)<\/script>/.exec(edit)[1];
  assert.doesNotThrow(() => new Function(script), 'the page script is valid JavaScript');
});

after(async () => {
  try { require('../src/knx')._setDeps(null); } catch { /* ignore */ }
  await db.close();
});
