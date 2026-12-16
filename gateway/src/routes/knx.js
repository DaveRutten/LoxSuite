// KNX gateways and group addresses (see knx.js, knxHelpers.js, knxEts.js and migration 050).
// Viewing needs knx/view, every change knx/edit. Secrets (tunnel user/password, keyring and its
// password) are write-only: stored encrypted, never put into a page or JSON answer; leaving a field
// empty keeps what is stored. JSON and multipart POSTs are CSRF-exempt (middleware/csrf.js); the
// multipart routes check the token themselves (verifyMultipartCsrf after multer, like routes/backup.js).
const express = require('express');
const multer = require('multer');
const db = require('../db');
const asyncHandler = require('../middleware/asyncHandler');
const { requirePermission } = require('../middleware/requirePermission');
const { verifyMultipartCsrf } = require('../middleware/csrf');
const { encrypt, decrypt } = require('../secretCrypto');
const { logSystemEvent } = require('../auditLog');
const knx = require('../knx');
const H = require('../knxHelpers');
const { parseEtsExport } = require('../knxEts');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const ROLE = 'knx_write';
const actor = (req) => req.session?.username || 'unknown user';
const toFlag = (v) => (v === '1' || v === 1 || v === true || v === 'on' ? 1 : 0);

// ------------------------------------------------------------------ helpers

function withStatus(row) {
  // Never hand the row itself to a view: it holds the (encrypted) secrets.
  return {
    id: row.id, name: row.name, slug: row.slug, mode: row.mode, host: row.host, port: row.port,
    physical_address: row.physical_address, enabled: !!row.enabled,
    has_tunnel_user: !!row.tunnel_user_id, has_tunnel_password: !!row.tunnel_password,
    has_keyring: !!row.keyring, keyring_name: row.keyring_name || '', has_keyring_password: !!row.keyring_password,
    status: knx.getStatus(row.id),
  };
}

async function duplicateAddresses() {
  const rows = await db.prepare(
    `SELECT a.address, a.gateway_id, g.name AS gateway_name FROM knx_group_addresses a JOIN knx_gateways g ON g.id = a.gateway_id`
  ).all();
  return H.findDuplicateAddresses(rows);
}

// The gateway form -> { values } | { error }. `existing` is the stored row when editing.
function parseGatewayForm(body, file, existing) {
  const name = String(body.name || '').trim();
  if (!name) return { error: 'Give the gateway a name.' };
  const mode = H.MODES.includes(body.mode) ? body.mode : 'tunnel_udp';
  const host = String(body.host || '').trim();
  const portRaw = String(body.port || '').trim();
  const port = portRaw === '' ? H.DEFAULT_PORT : Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: 'The port must be a number between 1 and 65535 (usually 3671).' };
  if (mode !== 'routing' && !host) return { error: 'Enter the IP address of the KNX IP gateway.' };
  if (/\s/.test(host)) return { error: 'The host cannot contain spaces.' };
  const physRaw = String(body.physical_address || '').trim();
  const physical = physRaw ? H.normalizeIndividualAddress(physRaw) : '';
  if (physRaw && !physical) return { error: 'The individual address must look like 1.1.250.' };
  if (mode === 'routing' && !physical) return { error: 'Routing needs an individual address for LoxSuite that is free on your line, for example 1.1.250.' };
  const values = { name, mode, host: host || (mode === 'routing' ? H.DEFAULT_MULTICAST : ''), port, physical_address: physical || null, enabled: toFlag(body.enabled) };

  // secrets: empty = keep, "clear_secrets" = remove, a new value = encrypt. Stored secrets are only kept while
  // the connection (type, address, port) is the one they were stored for: otherwise saving or testing a new
  // address would send the old gateway's keyring or tunnel password to whatever answers there.
  const connectionChanged = !!existing && (existing.mode !== values.mode || String(existing.host || '') !== values.host || Number(existing.port) !== values.port);
  const clear = toFlag(body.clear_secrets) === 1 || connectionChanged;
  const keep = (field) => (clear ? null : existing?.[field] || null);
  const typed = (field) => String(body[field] || '').trim();
  values.tunnel_user_id = typed('tunnel_user_id') ? encrypt(typed('tunnel_user_id')) : keep('tunnel_user_id');
  values.tunnel_password = typed('tunnel_password') ? encrypt(typed('tunnel_password')) : keep('tunnel_password');
  values.keyring_password = typed('keyring_password') ? encrypt(typed('keyring_password')) : keep('keyring_password');
  values.keyring = keep('keyring');
  values.keyring_name = clear ? null : existing?.keyring_name || null;
  let keyringText = '';
  if (file && file.buffer?.length) {
    const text = file.buffer.toString('utf8').replace(/^﻿/, '');
    if (!/^\s*<\?xml|^\s*<Keyring/i.test(text) || !/keyring/i.test(text.slice(0, 2000))) return { error: 'That file does not look like an ETS keyring (.knxkeys).' };
    keyringText = text;
    values.keyring = encrypt(text);
    values.keyring_name = String(file.originalname || 'keyring.knxkeys').slice(0, 120);
  }
  if (values.mode === 'tunnel_udp' && (values.keyring || values.tunnel_password)) {
    return { error: 'KNX Secure does not work over UDP. Choose "Tunnelling TCP" (or routing) for a secure gateway.' };
  }
  const tunnelProblem = checkKeyringTunnel(values, keyringText);
  if (tunnelProblem) return tunnelProblem;
  return { values };
}

// Tunnelling over TCP with a keyring: which tunnel of the keyring will be used, and does the keyring know its
// user ID? Mutates values.physical_address when it was left empty and the keyring has exactly one tunnel.
// -> null | { error }. `keyringText` is the uploaded keyring; otherwise the stored (encrypted) one is read.
function checkKeyringTunnel(values, keyringText) {
  if (values.mode !== 'tunnel_tcp' || !values.keyring) return null;
  let tunnels;
  try { tunnels = H.keyringTunnels(keyringText || decrypt(values.keyring)); } catch { return null; } // unreadable: the connection says so
  if (!values.physical_address) {
    if (tunnels.length === 1) values.physical_address = tunnels[0].address;
    return null;
  }
  // a typed or stored tunnel user ID makes knxultimate independent of the keyring's own
  if (values.tunnel_user_id || tunnels.some((t) => t.address === values.physical_address)) return null;
  return { error: H.keyringTunnelAdvice(values.physical_address, tunnels) };
}

// The tunnels of the stored keyring for the settings page: [{ address, userId }], never the passwords.
function storedKeyringTunnels(row) {
  if (!row.keyring) return [];
  try { return H.keyringTunnels(decrypt(row.keyring)); } catch { return []; }
}

function parseAddressBody(body) {
  const address = H.normalizeGroupAddress(body.address);
  if (!address) return { error: 'Not a valid group address. Use main/middle/sub, for example 1/2/3.' };
  const dptRaw = String(body.dpt || '').trim();
  const dpt = dptRaw ? H.normalizeDpt(dptRaw) : null;
  if (dptRaw && (!dpt || !H.isKnownDpt(dpt))) return { error: `"${dptRaw.slice(0, 20)}" is not a known datapoint type. Use for example 1.001 or 9.001.` };
  const direction = H.DIRECTIONS.includes(body.direction) ? body.direction : 'read';
  const topic = H.validateCustomTopic(body.custom_topic);
  if (!topic.ok) return { error: topic.error };
  return { values: { address, name: String(body.name || '').trim().slice(0, 120), dpt, direction, read_on_start: toFlag(body.read_on_start), custom_topic: topic.topic } };
}

const findGateway = (id) => db.prepare('SELECT * FROM knx_gateways WHERE id = ?').get(id);
const back = (res, id, params) => res.redirect(`/knx/${id}?${new URLSearchParams(params).toString()}`);
const backToSettings = (res, id, params) => res.redirect(`/knx/${id}/settings?${new URLSearchParams(params).toString()}`);

// ------------------------------------------------------------------ list + create

// The overview page is only the shell (add panel + Tabulator table); the rows come from /data.json.
router.get('/', asyncHandler(async (req, res) => {
  res.render('knx', { duplicates: await duplicateAddresses(), error: req.query.error || null, saved: req.query.saved === '1' });
}));

const CONNECTION_LABEL = { tunnel_udp: 'UDP', tunnel_tcp: 'TCP', routing: 'routing' };

// One table row. Explicit fields only: the gateway row holds the (encrypted) secrets.
function dataRow(row, addressCount, canEdit, t) {
  const status = knx.getStatus(row.id);
  const state = !row.enabled ? 'disabled' : !status ? 'starting' : status.state;
  const label = { disabled: 'Disabled', starting: 'Starting…', online: 'Connected', connecting: 'Connecting…', offline: 'Offline' }[state];
  return {
    id: row.id, name: row.name, mode: row.mode, host: row.host, port: row.port,
    connection: `${CONNECTION_LABEL[row.mode] || 'UDP'} ${row.host}${row.mode === 'routing' ? '' : `:${row.port}`}`,
    secure: !!(row.keyring || row.tunnel_password),
    enabled: !!row.enabled,
    state, stateLabel: t(label),
    // the individual address the gateway assigned to this connection ("Connected as 1.1.254")
    connectedAs: state === 'online' && status?.assignedAddress ? t('Connected as {address}', { address: status.assignedAddress }) : null,
    lastError: state === 'offline' ? status?.lastError || null : null,
    hint: state === 'offline' ? status?.hint || null : null,
    addressCount,
    rx: status ? status.rx : null, tx: status ? status.tx : null,
    lastTelegramAt: status?.lastTelegramAt || null,
    canEdit,
  };
}

// JSON feed of the Tabulator table (public/knx-tabulator.js), polled every 5 s for the live status.
router.get('/data.json', asyncHandler(async (req, res) => {
  const rows = await db.prepare('SELECT * FROM knx_gateways ORDER BY name').all();
  const counts = await db.prepare('SELECT gateway_id, COUNT(*) AS n FROM knx_group_addresses GROUP BY gateway_id').all();
  const byGw = new Map(counts.map((c) => [c.gateway_id, c.n]));
  const canEdit = res.locals.canEdit('knx');
  const t = res.locals.t || ((s) => s);
  res.json(rows.map((r) => dataRow(r, byGw.get(r.id) || 0, canEdit, t)));
}));

// ------------------------------------------------------------------ connection test (JSON)

// Tries a connection with a temporary client and the values as typed (or the stored gateway when only
// `existing` is given; a gateway that is already connected is not tested again, see knx.liveTestAnswer). Empty secret fields fall back to the stored secrets of `existing`, server-side:
// stored secrets never go to the browser. Does not touch the running runners or the database.
async function runTest(req, res, existing) {
  const body = req.body || {};
  let row;
  if (existing && body.mode === undefined) {
    row = existing;
  } else {
    const keyringText = typeof body.keyring_text === 'string' ? body.keyring_text : '';
    const file = keyringText ? { buffer: Buffer.from(keyringText, 'utf8'), originalname: String(body.keyring_name || 'keyring.knxkeys') } : null;
    const parsed = parseGatewayForm({ ...body, name: body.name || 'test' }, file, existing);
    if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });
    row = parsed.values;
  }
  const t = res.locals.t || ((text) => text);
  const live = existing && knx.liveTestAnswer(existing.id, row, existing);
  if (live && live.ok) {
    const message = live.assignedAddress ? t('Connected: this gateway is already connected (as {address}).', { address: live.assignedAddress }) : t('Connected: this gateway is already connected.');
    return res.json({ ok: true, alreadyConnected: true, assignedAddress: live.assignedAddress, message });
  }
  if (live) {
    return res.json({
      ok: false, collides: true,
      error: t('This gateway is connected with other settings and uses a secure tunnel.'),
      hint: t('Save the changes first. A test now would open a second connection on the same tunnel, and the gateway may not answer it.'),
    });
  }
  return res.json(await knx.testConnection(row));
}

router.post('/test', requirePermission('knx', 'edit'), asyncHandler(async (req, res) => {
  let existing = null;
  if (req.body && req.body.id) {
    existing = await findGateway(req.body.id);
    if (!existing) return res.status(404).json({ ok: false, error: 'That gateway no longer exists. Reload the page.' });
  }
  return runTest(req, res, existing);
}));

router.post('/', requirePermission('knx', 'edit'), upload.single('keyring'), verifyMultipartCsrf, asyncHandler(async (req, res) => {
  const { values, error } = parseGatewayForm(req.body, req.file, null);
  if (error) return res.redirect(`/knx?error=${encodeURIComponent(error)}`);
  const taken = new Set((await db.prepare('SELECT slug FROM knx_gateways').all()).map((r) => r.slug));
  const slug = H.uniqueSlug(H.slugify(values.name), taken);
  const now = new Date().toISOString();
  const id = await db.insertReturningId(
    `INSERT INTO knx_gateways (name, slug, mode, host, port, physical_address, enabled, tunnel_user_id, tunnel_password, keyring, keyring_name, keyring_password, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [values.name, slug, values.mode, values.host, values.port, values.physical_address, values.enabled, values.tunnel_user_id, values.tunnel_password,
      values.keyring, values.keyring_name, values.keyring_password, now, now]
  );
  await logSystemEvent(`KNX gateway "${values.name}" created by ${actor(req)}`).catch(() => {});
  await knx.syncRunners();
  return res.redirect(`/knx/${id}`);
}));

// ------------------------------------------------------------------ bus monitor (JSON)

router.get('/monitor.json', asyncHandler(async (req, res) => {
  const after = Number(req.query.after) || 0;
  const gatewayId = req.query.gateway ? Number(req.query.gateway) : null;
  const telegrams = knx.getTelegrams({ after, gatewayId, limit: 1000 });
  res.json({ latest: knx.latestSeq(), telegrams });
}));

// ------------------------------------------------------------------ one gateway

async function loadGateway(req, res) {
  const gw = await findGateway(req.params.id);
  if (!gw) { res.status(404).render('forbidden', { message: 'KNX gateway not found.' }); return null; }
  return gw;
}

router.get('/:id/settings', asyncHandler(async (req, res) => {
  const gw = await loadGateway(req, res);
  if (!gw) return undefined;
  return res.render('knx-gateway-settings', {
    gw: { ...withStatus(gw), keyring_tunnels: H.describeTunnels(storedKeyringTunnels(gw)) }, statusTopic: H.statusTopic(gw.slug),
    error: req.query.error || null, saved: req.query.saved === '1',
  });
}));

router.post('/:id/test', requirePermission('knx', 'edit'), asyncHandler(async (req, res) => {
  const existing = await findGateway(req.params.id);
  if (!existing) return res.status(404).json({ ok: false, error: 'That gateway no longer exists. Reload the page.' });
  return runTest(req, res, existing);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const gw = await loadGateway(req, res);
  if (!gw) return undefined;
  const addresses = await db.prepare('SELECT * FROM knx_group_addresses WHERE gateway_id = ?').all(gw.id);
  addresses.sort((a, b) => (H.parseGroupAddress(a.address)?.raw || 0) - (H.parseGroupAddress(b.address)?.raw || 0));
  const values = knx.getValues(gw.id);
  const dups = (await duplicateAddresses()).filter((d) => d.gatewayIds.includes(gw.id));
  const topics = {};
  for (const a of addresses) topics[a.address] = H.addressTopic(gw.slug, a.address, a.custom_topic);
  const monitored = await require('../monitorPicks').monitoredMap(topics);
  let role = { available: false, exists: false, inSync: false };
  try { role = await roleState(); } catch { /* broker admin not reachable: the button then says so */ }
  return res.render('knx-gateway-edit', {
    gw: withStatus(gw), statusTopic: H.statusTopic(gw.slug),
    rows: addresses.map((a) => ({ ...a, topic: topics[a.address], last: values[a.address] || null, monitorId: monitored[a.address] || null })),
    duplicates: dups, dptOptions: H.dptOptions(), role, roleName: ROLE,
    error: req.query.error || null, saved: req.query.saved === '1', imported: req.query.imported || null,
  });
}));

router.get('/:id/status.json', asyncHandler(async (req, res) => {
  const gw = await findGateway(req.params.id);
  if (!gw) return res.status(404).json({ error: 'Not found.' });
  return res.json({ status: knx.getStatus(gw.id), values: knx.getValues(gw.id), log: knx.getLog(gw.id).slice(-30) });
}));

router.post('/:id/update', requirePermission('knx', 'edit'), upload.single('keyring'), verifyMultipartCsrf, asyncHandler(async (req, res) => {
  const gw = await findGateway(req.params.id);
  if (!gw) return res.redirect('/knx');
  const { values, error } = parseGatewayForm(req.body, req.file, gw);
  if (error) return backToSettings(res, gw.id, { error });
  await db.prepare(
    `UPDATE knx_gateways SET name = ?, mode = ?, host = ?, port = ?, physical_address = ?, enabled = ?, tunnel_user_id = ?, tunnel_password = ?,
       keyring = ?, keyring_name = ?, keyring_password = ?, updated_at = ? WHERE id = ?`
  ).run(values.name, values.mode, values.host, values.port, values.physical_address, values.enabled, values.tunnel_user_id, values.tunnel_password,
    values.keyring, values.keyring_name, values.keyring_password, new Date().toISOString(), gw.id);
  await logSystemEvent(`KNX gateway "${values.name}" changed by ${actor(req)}`).catch(() => {});
  await knx.syncRunners();
  return backToSettings(res, gw.id, { saved: 1 });
}));

router.post('/:id/delete', requirePermission('knx', 'edit'), asyncHandler(async (req, res) => {
  const gw = await findGateway(req.params.id);
  if (gw) {
    await db.prepare('DELETE FROM knx_group_addresses WHERE gateway_id = ?').run(gw.id);
    await db.prepare('DELETE FROM knx_gateways WHERE id = ?').run(gw.id);
    await logSystemEvent(`KNX gateway "${gw.name}" deleted by ${actor(req)}`).catch(() => {});
    await knx.syncRunners();
  }
  if (req.is('application/json')) return res.json({ ok: true });
  return res.redirect('/knx');
}));

// ------------------------------------------------------------------ group addresses (JSON)

router.post('/:id/addresses', requirePermission('knx', 'edit'), asyncHandler(async (req, res) => {
  const gw = await findGateway(req.params.id);
  if (!gw) return res.status(404).json({ ok: false, message: 'Not found.' });
  const { values, error } = parseAddressBody(req.body || {});
  if (error) return res.json({ ok: false, message: error });
  // An "own" topic that is just the default topic is no own topic (it would stop following a later
  // address change and needlessly widen the knx_write role).
  if (values.custom_topic === H.addressTopic(gw.slug, values.address, null)) values.custom_topic = null;
  const now = new Date().toISOString();
  const rowId = Number(req.body.id) || null;
  const clash = await db.prepare('SELECT id FROM knx_group_addresses WHERE gateway_id = ? AND address = ?').get(gw.id, values.address);
  if (clash && clash.id !== rowId) return res.json({ ok: false, message: `${values.address} already exists on this gateway.` });
  if (values.custom_topic) {
    const other = await db.prepare('SELECT id FROM knx_group_addresses WHERE custom_topic = ? AND NOT (gateway_id = ? AND address = ?)').get(values.custom_topic, gw.id, values.address);
    if (other) return res.json({ ok: false, message: 'Another address already uses that topic.' });
  }
  if (rowId) {
    const own = await db.prepare('SELECT id FROM knx_group_addresses WHERE id = ? AND gateway_id = ?').get(rowId, gw.id);
    if (!own) return res.json({ ok: false, message: 'That address no longer exists. Reload the page.' });
    await db.prepare('UPDATE knx_group_addresses SET address = ?, name = ?, dpt = ?, direction = ?, read_on_start = ?, custom_topic = ?, updated_at = ? WHERE id = ?')
      .run(values.address, values.name, values.dpt, values.direction, values.read_on_start, values.custom_topic, now, rowId);
  } else {
    await db.prepare(
      'INSERT INTO knx_group_addresses (gateway_id, address, name, dpt, direction, read_on_start, custom_topic, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(gw.id, values.address, values.name, values.dpt, values.direction, values.read_on_start, values.custom_topic, now, now);
  }
  await knx.refreshAddresses(gw.id);
  return res.json({ ok: true, address: values.address, topic: H.addressTopic(gw.slug, values.address, values.custom_topic) });
}));

router.post('/:id/addresses/:aid/delete', requirePermission('knx', 'edit'), asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM knx_group_addresses WHERE id = ? AND gateway_id = ?').run(req.params.aid, req.params.id);
  await knx.refreshAddresses(req.params.id);
  return res.json({ ok: true });
}));

// ETS import (XML or CSV). New addresses: direction read, read on start on. Existing ones: only name and
// DPT are refreshed, never the direction or topic someone set by hand.
router.post('/:id/import', requirePermission('knx', 'edit'), upload.single('file'), verifyMultipartCsrf, asyncHandler(async (req, res) => {
  const gw = await findGateway(req.params.id);
  if (!gw) return res.redirect('/knx');
  if (!req.file) return back(res, gw.id, { error: 'Choose an ETS export (.xml or .csv) first.' });
  const parsed = parseEtsExport(req.file.buffer.toString('utf8'));
  if (parsed.error) return back(res, gw.id, { error: parsed.error });
  if (!parsed.entries.length) return back(res, gw.id, { error: 'No group addresses found in that file.' });
  const now = new Date().toISOString();
  let added = 0;
  let updated = 0;
  // One transaction: a file that fails halfway leaves the address list as it was, not half imported.
  await db.transaction(async (tx) => {
    for (const e of parsed.entries) {
      const dpt = e.dpt && H.isKnownDpt(e.dpt) ? e.dpt : null; // an unknown type is not stored, and then there is nothing to read on start
      const existing = await tx.prepare('SELECT id FROM knx_group_addresses WHERE gateway_id = ? AND address = ?').get(gw.id, e.address);
      if (existing) {
        await tx.prepare('UPDATE knx_group_addresses SET name = ?, dpt = COALESCE(?, dpt), updated_at = ? WHERE id = ?').run(e.name || '', dpt, now, existing.id);
        updated += 1;
      } else {
        await tx.prepare(
          'INSERT INTO knx_group_addresses (gateway_id, address, name, dpt, direction, read_on_start, custom_topic, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)'
        ).run(gw.id, e.address, e.name || '', dpt, 'read', dpt ? 1 : 0, now, now);
        added += 1;
      }
    }
  });
  await logSystemEvent(`KNX gateway "${gw.name}": ETS import by ${actor(req)} (${added} added, ${updated} updated)`).catch(() => {});
  await knx.refreshAddresses(gw.id);
  const parts = [`${added} added`, `${updated} updated`];
  if (parsed.withoutDpt) parts.push(`${parsed.withoutDpt} without a datapoint type (set it per address, or they only show in the bus monitor)`);
  if (parsed.skipped.length) parts.push(`${parsed.skipped.length} rows skipped`);
  return back(res, gw.id, { imported: parts.join(', ') });
}));

// "Create monitor": the chosen addresses as MQTT monitors (Monitor page / dashboards). JSON.
router.post('/:id/monitor', requirePermission('monitor', 'edit'), asyncHandler(async (req, res) => {
  const gw = await findGateway(req.params.id);
  if (!gw) return res.status(404).json({ ok: false, message: 'Not found.' });
  const rows = await db.prepare('SELECT * FROM knx_group_addresses WHERE gateway_id = ?').all(gw.id);
  const byAddress = new Map(rows.map((r) => [r.address, r]));
  const wanted = (Array.isArray(req.body?.addresses) ? req.body.addresses : []).filter((a) => byAddress.has(a));
  if (!wanted.length) return res.json({ ok: false, message: 'Pick at least one address.' });
  const topics = {};
  for (const a of wanted) topics[a] = H.addressTopic(gw.slug, a, byAddress.get(a).custom_topic);
  const r = await require('../monitorPicks').addMonitors(topics, wanted, (a) => `${gw.name} – ${byAddress.get(a).name || a}`);
  return res.json({ ok: true, ...r });
}));

// ------------------------------------------------------------------ optional MQTT role for writing

// The topics a client needs to publish to for writing: the default pattern plus every custom topic.
async function wantedRoleTopics() {
  const custom = await db.prepare("SELECT custom_topic FROM knx_group_addresses WHERE custom_topic IS NOT NULL AND custom_topic <> '' AND direction IN ('write', 'both')").all();
  return [`${H.TOPIC_ROOT}/+/+/+/+/set`, ...new Set(custom.map((c) => `${c.custom_topic}/set`))];
}

async function roleState() {
  const dyn = require('../dynamicSecurity');
  const roles = await dyn.listRolesVerbose();
  const role = roles.find((r) => r.rolename === ROLE);
  const wanted = await wantedRoleTopics();
  const have = new Set((role?.acls || []).filter((a) => a.acltype === 'publishClientSend' && a.allow).map((a) => a.topic));
  return { available: true, exists: !!role, inSync: !!role && wanted.every((t) => have.has(t)), topics: wanted };
}

// Creates (or updates) the role knx_write: publish on the /set topics only. The `client` role is not touched:
// an MQTT client that should be able to write to KNX gets this role in addition, nothing else.
router.post('/role', requirePermission('mqtt_roles', 'edit'), asyncHandler(async (req, res) => {
  const dyn = require('../dynamicSecurity');
  const redirectBack = (msg, ok) => res.redirect(`/knx${req.body.return_to && /^\d+$/.test(req.body.return_to) ? `/${req.body.return_to}` : ''}?${ok ? 'saved=1' : `error=${encodeURIComponent(msg)}`}`);
  try {
    const roles = await dyn.listRolesVerbose();
    const existing = roles.find((r) => r.rolename === ROLE);
    if (!existing) await dyn.createRole(ROLE);
    const wanted = await wantedRoleTopics();
    for (const topic of wanted) await dyn.addRoleAcl(ROLE, 'publishClientSend', topic, true);
    for (const acl of existing?.acls || []) {
      if (acl.acltype === 'publishClientSend' && /\/set$/.test(acl.topic) && !wanted.includes(acl.topic)) await dyn.removeRoleAcl(ROLE, 'publishClientSend', acl.topic);
    }
    await logSystemEvent(`MQTT role "${ROLE}" (KNX write access) ${existing ? 'updated' : 'created'} by ${actor(req)}`).catch(() => {});
    return redirectBack('', true);
  } catch (err) {
    return redirectBack(`The MQTT role could not be created: ${err.message}`, false);
  }
}));

module.exports = router;
module.exports._test = { parseGatewayForm, storedKeyringTunnels, parseAddressBody, withStatus, dataRow };
