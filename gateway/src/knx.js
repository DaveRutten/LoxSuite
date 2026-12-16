// KNX module (beta): talks to one or more KNX IP gateways/routers (KNXnet/IP tunnelling over UDP or TCP,
// routing over multicast, KNX IP Secure and Data Secure through an ETS keyring) with the knxultimate
// library and turns group address telegrams into MQTT topics and back.
//
//   bus -> MQTT   a GroupValueWrite/Response on a known group address is decoded with the address's DPT
//                 and published as a PLAIN value, retained, on loxsuite/knx/<slug>/<main>/<middle>/<sub>
//                 (or the address's own topic). DPT1 is 1/0. Only addresses with direction read/both are
//                 published; unknown addresses only show in the bus monitor (raw hex), never on MQTT.
//   MQTT -> bus   <topic>/set (plain value or JSON {"value": ...}) writes the value; refused (and logged)
//                 for addresses whose direction is not write/both. <topic>/read sends a GroupValueRead
//                 (the answer arrives as a normal telegram). Retained /set messages are ignored, so a
//                 stale command on the broker can never replay itself on the bus after a restart.
//                 Flood protection per gateway: max 20 /set per second (the rest is dropped and counted),
//                 at most one pending GroupValueRead per address, a read queue of max 500.
//   status        loxsuite/knx/<slug>/status = online/offline (retained). More than 5 minutes offline, and
//                 the recovery, raise a notification (notifications.checkKnxGatewayStatus).
//
// Per enabled gateway one KnxRunner (like BridgeRunner in ocppBridge.js): own connection, status,
// reconnect with backoff 5 s -> 5 min. Nothing about telegrams is written to the database: the bus
// monitor is an in-memory ring buffer (last 1000 telegrams per gateway) and the last value per address
// lives in memory and as the retained MQTT message. Read on start (GroupValueRead after connecting) is
// paced to 10 per second so a big installation is not flooded.
//
// Pure helpers: knxHelpers.js (addresses, DPT, topics, payloads, backoff, paced queue, ring buffer) and
// knxEts.js (ETS import). Secrets (tunnel password, keyring and its password) are decrypted only here,
// to connect; they are never returned by status(), logged or published.
const db = require('./db');
const { decrypt } = require('./secretCrypto');
const H = require('./knxHelpers');

const RESCAN_MS = 30 * 1000;
const CONNECT_TIMEOUT_MS = 30 * 1000;
const OFFLINE_NOTIFY_MS = 5 * 60 * 1000;
const READS_PER_SECOND = 10;
const MONITOR_MAX = 1000;
const LOG_MAX = 200;
const REFUSED_LOG_EVERY_MS = 10 * 60 * 1000;
const REFUSED_LOG_KEYS_MAX = 200;
const READ_QUEUE_MAX = 500;
const WRITES_PER_SECOND = 20;
const REFUSED_DETAIL_MAX = 100;
const TEST_TIMEOUT_MS = 10 * 1000;
const TEST_CLOSE_MS = 2 * 1000;

// ------------------------------------------------------------------ dependencies (replaceable in tests)

const defaultDeps = {
  KNXClient: () => require('knxultimate').KNXClient,
  // -> true when handed to the broker connection, false when MQTT is not connected (the value is
  // published again when it is: see watchMqtt)
  publish(topic, payload, opts = {}) {
    const mqttClient = require('./mqttClient');
    const client = mqttClient.getClient();
    if (!client || !mqttClient.state?.connected) return false;
    client.publish(topic, payload, { qos: opts.qos ?? 0, retain: opts.retain !== false });
    return true;
  },
  mqttConnected() { try { return !!require('./mqttClient').state?.connected; } catch { return false; } },
  notify(gateway, status, detail) { return require('./notifications').checkKnxGatewayStatus(gateway, status, detail); },
  systemLog(message) { return require('./auditLog').logSystemEvent(message); },
  connectTimeoutMs: CONNECT_TIMEOUT_MS,
  testTimeoutMs: TEST_TIMEOUT_MS,
  offlineNotifyMs: OFFLINE_NOTIFY_MS,
  readsPerSecond: READS_PER_SECOND,
  writesPerSecond: WRITES_PER_SECOND,
  backoff: H.backoffMs,
  extraClientOptions: {}, // tests: { localIPAddress: '127.0.0.1' }
};
let deps = { ...defaultDeps };
function _setDeps(overrides) { deps = overrides ? { ...defaultDeps, ...overrides } : { ...defaultDeps }; }

const runners = new Map(); // gateway id -> KnxRunner
let routeIndex = new Map(); // MQTT topic -> { runner, address, action }
let seqCounter = 0;

// ------------------------------------------------------------------ connection options (pure given the row)

// knxultimate client options for a gateway row. KNX Secure: only over TCP tunnelling or routing; with the
// ETS keyring (file content + password) or, for tunnelling, the tunnel's user id + password.
function buildClientOptions(row, { decryptFn = decrypt } = {}) {
  const base = { autoReconnect: false, loglevel: 'disable' };
  const keyring = row.keyring ? decryptFn(row.keyring) : '';
  const keyringPassword = row.keyring_password ? decryptFn(row.keyring_password) : '';
  const tunnelPassword = row.tunnel_password ? decryptFn(row.tunnel_password) : '';
  const tunnelUserId = row.tunnel_user_id ? decryptFn(row.tunnel_user_id) : '';
  const individual = H.normalizeIndividualAddress(row.physical_address);
  const port = Number(row.port) || H.DEFAULT_PORT;

  // The ETS keyring (file content + its password) is the same for routing and TCP tunnelling.
  const withKeyring = (opts, extra = {}) => Object.assign(opts, {
    isSecureKNXEnabled: true,
    secureTunnelConfig: { knxkeys_buffer: Buffer.from(keyring, 'utf8'), knxkeys_password: keyringPassword, ...extra },
  });

  if (row.mode === 'routing') {
    const opts = { ...base, hostProtocol: 'Multicast', ipAddr: row.host || H.DEFAULT_MULTICAST, ipPort: port, physAddr: individual || undefined };
    return keyring ? withKeyring(opts) : opts;
  }
  if (row.mode === 'tunnel_tcp') {
    const opts = { ...base, hostProtocol: 'TunnelTCP', ipAddr: row.host, ipPort: port, isSecureKNXEnabled: false };
    if (keyring) {
      // A typed tunnel user ID is passed on too: knxultimate needs it when the keyring has no UserID for the chosen
      // interface (it takes the keyring's own when none is given).
      withKeyring(opts, {
        ...(individual ? { tunnelInterfaceIndividualAddress: individual } : {}),
        ...(tunnelUserId && Number.isFinite(Number(tunnelUserId)) ? { tunnelUserId: Number(tunnelUserId) } : {}),
      });
    } else if (tunnelPassword) {
      opts.isSecureKNXEnabled = true;
      opts.secureTunnelConfig = { tunnelUserPassword: tunnelPassword };
      if (tunnelUserId && Number.isFinite(Number(tunnelUserId))) opts.secureTunnelConfig.tunnelUserId = Number(tunnelUserId);
      if (individual) opts.secureTunnelConfig.tunnelInterfaceIndividualAddress = individual;
    }
    return opts;
  }
  // tunnel_udp (also the fallback): there is no secure UDP tunnelling in KNX. knxultimate connects in NAT
  // mode (no own address in the connect request), which is what works from a Docker bridge network.
  return { ...base, hostProtocol: 'TunnelUDP', ipAddr: row.host, ipPort: port, isSecureKNXEnabled: false };
}

// The error context for H.explainError: besides mode and secure, the chosen address and (only when the error is
// about the tunnel user ID, so a keyring is not decrypted for nothing) the tunnels the keyring has.
function errorContext(row, err) {
  const ctx = { mode: row.mode, secure: !!(row.keyring || row.tunnel_password) };
  if (row.keyring && /tunneluserid|interface user id/i.test(String(err?.message || err))) {
    ctx.address = H.normalizeIndividualAddress(row.physical_address) || '';
    try { ctx.tunnels = H.keyringTunnels(decrypt(row.keyring)); } catch { /* unreadable secret: the hint then lists no tunnels */ }
  }
  return ctx;
}

// ------------------------------------------------------------------ connection test

// "Test" button: connect once with a temporary client, wait for 'connected' (default 10 s), close again.
// Never touches the running runners or the database. One test at a time in the whole app (a KNX IP interface
// has only a few tunnels, and the endpoint must not be usable to scan the network in parallel). The client
// is always closed, also after an error or a timeout.
//   row  : a gateway row-like object (secrets encrypted, as stored) -> buildClientOptions
//   opts : { ClientClass, timeoutMs, closeMs, extraClientOptions } (tests inject a fake client class)
// -> { ok: true, ms } | { ok: false, error, hint, busy? }
// Only errors that tell something about KNX itself (tunnels full, tunnel type refused, secure session or keyring
// problems) are passed on; a refused socket, a timeout or an unexpected reply says nothing about KNX and must
// not turn the endpoint into a port scanner for the internal network, so those get one generic answer.
const TEST_KEY = 'test'; // a Set, so the tests can see that it is empty again
const testsRunning = new Set();
const KNX_SPECIFIC_ERROR = /no more connections|e_no_more|0x24\b|invalid connection type|e_connection_type|0x22\b|keyring|signature verification|secure session|session.*(auth|denied)|unauthor|user.?id|wrong.*password/i;
const GENERIC_TEST_ERROR = 'No KNXnet/IP gateway answered at this address.';
const GENERIC_TEST_HINT = 'Check the IP address and port (usually 3671), that LoxSuite can reach the gateway (same network or VLAN; in Docker, bridge networking works for tunnelling but not for routing) and that the gateway accepts this kind of connection.';

async function closeQuietly(client, closeMs) {
  if (!client) return;
  try { client.removeAllListeners?.(); client.on?.('error', () => {}); } catch { /* ignore */ }
  try {
    const p = client.Disconnect?.();
    if (p && typeof p.then === 'function') {
      let timer;
      await Promise.race([p.catch(() => {}), new Promise((resolve) => { timer = setTimeout(resolve, closeMs); })]);
      clearTimeout(timer);
    }
  } catch { /* not connected: nothing to close */ }
}

async function testConnection(row, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? deps.testTimeoutMs;
  const closeMs = opts.closeMs ?? TEST_CLOSE_MS;
  if (testsRunning.has(TEST_KEY)) {
    return { ok: false, busy: true, error: 'A test is already running.', hint: 'Wait for it to finish: a KNX IP interface has only a few tunnels.' };
  }
  testsRunning.add(TEST_KEY);
  const started = Date.now();
  let client = null;
  try {
    let clientOptions;
    try { clientOptions = buildClientOptions(row); } catch {
      return { ok: false, error: 'The stored secrets could not be read.', hint: 'Enter the keyring, its password or the tunnel password again and save.' };
    }
    const KNXClient = opts.ClientClass || deps.KNXClient();
    client = new KNXClient({ ...clientOptions, ...(opts.extraClientOptions || deps.extraClientOptions) });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for the gateway to answer')), timeoutMs);
      const fail = (e) => { clearTimeout(timer); reject(e instanceof Error ? e : new Error(String(e?.message || e || 'Unknown error'))); };
      client.on('connected', () => { clearTimeout(timer); resolve(); });
      client.on('error', fail);
      client.on('disconnected', (reason) => fail(new Error(`Disconnected${reason ? `: ${reason}` : ''}`)));
      try { client.Connect(); } catch (e) { fail(e); }
    });
    return { ok: true, ms: Date.now() - started };
  } catch (err) {
    if (KNX_SPECIFIC_ERROR.test(String(err?.message || err))) {
      const { message, hint } = H.explainError(err, errorContext(row, err));
      return { ok: false, error: message, hint };
    }
    // the hint of a timeout is the one of the runner (TCP vs UDP, busy secure tunnel); other errors get the general one
    return { ok: false, error: GENERIC_TEST_ERROR, hint: H.explainError(err, errorContext(row, err)).hint || GENERIC_TEST_HINT };
  } finally {
    await closeQuietly(client, closeMs);
    testsRunning.delete(TEST_KEY);
  }
}

// A Test of a stored gateway whose runner is online must not open a second connection: a KNX IP interface
// (and above all a secure tunnel user, one connection at a time) may never answer it, which looks like a failure
// of a gateway that works. `row` = the settings under test, `existing` = the stored row.
//   -> null (go ahead and test) | { ok: true, alreadyConnected: true, assignedAddress }
//      | { ok: false, collides: true } (settings changed on a secure gateway that is online)
const CONNECTION_FIELDS = ['mode', 'host', 'port', 'physical_address', 'tunnel_user_id', 'tunnel_password', 'keyring', 'keyring_name', 'keyring_password'];
function liveTestAnswer(id, row, existing) {
  const runner = runners.get(Number(id));
  if (!runner || runner.state !== 'online') return null;
  const same = CONNECTION_FIELDS.every((f) => String(row[f] ?? '') === String(existing[f] ?? ''));
  if (same) return { ok: true, alreadyConnected: true, assignedAddress: runner.assignedAddress() };
  if (runner.row.keyring || runner.row.tunnel_password) return { ok: false, collides: true };
  return null; // a plain tunnel with other settings: a second tunnel is normally available
}

// ------------------------------------------------------------------ runner

class KnxRunner {
  constructor(row, addressRows) {
    this.row = row;
    this.slug = row.slug;
    this.mode = row.mode;
    this.addresses = new Map();
    this.last = new Map(); // address -> { payload, ts, src }
    this.ring = new H.RingBuffer(MONITOR_MAX);
    this.logLines = [];
    this.client = null;
    this.state = 'connecting'; // connecting | online | offline
    this.stateSince = Date.now();
    this.attempt = 0;
    this.lastError = null;
    this.hint = null;
    this.nextRetryAt = null;
    this.rx = 0;
    this.tx = 0;
    this.lastTelegramAt = null;
    this.refused = 0;
    this.dropped = 0; // /set messages over the write budget
    this.droppedLoggedAt = 0;
    this.refusedLogged = new Map(); // "address|category" -> time of the last system log line (bounded)
    this.destroyed = false;
    this.offlineSince = Date.now();
    this.offlineNotified = false;
    this.timers = { connect: null, retry: null, offline: null };
    this.readQueue = new H.PacedQueue({ perSecond: deps.readsPerSecond, maxPending: READ_QUEUE_MAX });
    this.writeBudget = new H.RateBudget({ limit: deps.writesPerSecond });
    this.setAddresses(addressRows || [], { initial: true });
  }

  log(kind, data = {}) {
    this.logLines.push({ ts: new Date().toISOString(), kind, ...data });
    if (this.logLines.length > LOG_MAX) this.logLines.splice(0, this.logLines.length - LOG_MAX);
  }

  // ---------------- addresses

  setAddresses(rows, { initial = false } = {}) {
    const next = new Map(rows.map((r) => [r.address, r]));
    if (!initial) {
      // A value topic that is no longer in use (address removed, own topic changed, no longer published)
      // must not stay on the broker as a retained value nobody updates.
      for (const [address, old] of this.addresses) {
        const now = next.get(address);
        const oldTopic = H.addressTopic(this.slug, address, old.custom_topic);
        const stale = !now || H.addressTopic(this.slug, address, now.custom_topic) !== oldTopic || (H.publishesValues(old.direction) && !H.publishesValues(now.direction));
        if (stale && H.publishesValues(old.direction)) deps.publish(oldTopic, '', { retain: true });
        if (!now) this.last.delete(address);
      }
    }
    const added = [...next.keys()].filter((a) => !this.addresses.has(a));
    this.addresses = next;
    if (!initial) {
      for (const [address, last] of this.last) { const a = next.get(address); if (a && H.publishesValues(a.direction)) this.publishValue(a, last.payload); }
      if (this.state === 'online') this.queueReads(added);
    }
  }

  topicIndex() { return H.buildTopicIndex(this.slug, [...this.addresses.values()]); }

  // ---------------- connection

  start() {
    this.publishStatus();
    this.scheduleOfflineNotice();
    this.connect();
  }

  connect() {
    if (this.destroyed) return;
    this.nextRetryAt = null;
    clearTimeout(this.timers.retry);
    let client;
    try {
      const KNXClient = deps.KNXClient();
      client = new KNXClient({ ...buildClientOptions(this.row), ...deps.extraClientOptions });
    } catch (err) { this.onFailure(err); return; }
    this.client = client;
    client.on('error', (e) => { if (client === this.client) this.onFailure(e); });
    client.on('disconnected', (reason) => { if (client === this.client) this.onFailure(new Error(`Disconnected${reason ? `: ${reason}` : ''}`)); });
    client.on('connected', () => { if (client === this.client) this.onConnected(); });
    client.on('indication', (packet, echoed) => { if (client === this.client) this.onIndication(packet, !!echoed); });
    clearTimeout(this.timers.connect);
    this.timers.connect = setTimeout(() => { if (client === this.client && this.state !== 'online') this.onFailure(new Error('Timed out waiting for the gateway to answer')); }, deps.connectTimeoutMs);
    this.timers.connect.unref?.();
    this.log('connecting', { mode: this.mode, host: this.row.host, port: this.row.port });
    try { client.Connect(); } catch (err) { this.onFailure(err); }
  }

  onConnected() {
    clearTimeout(this.timers.connect);
    clearTimeout(this.timers.offline);
    this.state = 'online';
    this.stateSince = Date.now();
    this.attempt = 0;
    this.lastError = null;
    this.hint = null;
    this.nextRetryAt = null;
    this.offlineSince = null;
    this.log('connected');
    this.publishStatus();
    this.offlineNotified = false;
    // Every successful connect says 'ok'. checkKnxGatewayStatus only acts on a change from 'failing' (kept
    // in the notification rule, not here), so a rebuilt runner or a restart after a long outage still
    // sends the recovery message, and a plain reconnect sends nothing.
    this.notify('ok', 'connected again');
    this.queueReads([...this.addresses.keys()]);
  }

  // Any error or disconnect: go offline (once), drop the client and retry later with backoff.
  onFailure(err) {
    if (this.destroyed) return;
    const { message, hint } = H.explainError(err, errorContext(this.row, err));
    const wasOnline = this.state === 'online';
    this.lastError = message;
    this.hint = hint;
    this.log('error', { error: message });
    clearTimeout(this.timers.connect);
    this.readQueue.clear();
    this.dropClient();
    if (this.state !== 'offline') { this.state = 'offline'; this.stateSince = Date.now(); this.publishStatus(); }
    if (wasOnline) { this.offlineSince = Date.now(); this.scheduleOfflineNotice(); }
    if (this.timers.retry) return; // already waiting for the next attempt
    const wait = deps.backoff(this.attempt);
    this.attempt += 1;
    this.nextRetryAt = Date.now() + wait;
    this.timers.retry = setTimeout(() => { this.timers.retry = null; this.connect(); }, wait);
    this.timers.retry.unref?.();
  }

  dropClient() {
    const c = this.client;
    this.client = null;
    if (!c) return;
    try { c.removeAllListeners?.(); c.on('error', () => {}); } catch { /* ignore */ }
    try {
      const p = c.Disconnect?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* not connected: nothing to close */ }
  }

  scheduleOfflineNotice() {
    clearTimeout(this.timers.offline);
    if (this.offlineNotified) return;
    const left = Math.max(0, (this.offlineSince || Date.now()) + deps.offlineNotifyMs - Date.now());
    this.timers.offline = setTimeout(() => {
      if (this.destroyed || this.state === 'online') return;
      this.offlineNotified = true;
      this.notify('failing', this.lastError || 'no connection');
    }, left);
    this.timers.offline.unref?.();
  }

  notify(status, detail) {
    Promise.resolve().then(() => deps.notify({ id: this.row.id, name: this.row.name, slug: this.slug }, status, detail))
      .catch((e) => this.log('notify-error', { error: e.message }));
  }

  publishStatus() {
    deps.publish(H.statusTopic(this.slug), this.state === 'online' ? 'online' : 'offline', { qos: 1, retain: true });
  }

  // After MQTT (re)connected: the retained status and last values are put on the broker again.
  republishAll() {
    this.publishStatus();
    for (const [address, last] of this.last) { const a = this.addresses.get(address); if (a && H.publishesValues(a.direction)) this.publishValue(a, last.payload); }
  }

  publishValue(a, payload) {
    deps.publish(H.addressTopic(this.slug, a.address, a.custom_topic), payload, { retain: true });
  }

  // ---------------- read on start / on request

  queueReads(addresses) {
    for (const address of addresses) {
      const a = this.addresses.get(address);
      if (a && a.dpt && a.read_on_start) this.enqueueRead(address);
    }
  }

  // One pending GroupValueRead per address; a full queue drops the request (counted).
  enqueueRead(address) {
    if (this.readQueue.add(() => this.sendRead(address), { key: address }) === 'full') this.dropped += 1;
  }

  sendRead(address) {
    const c = this.client;
    if (!c || this.state !== 'online') return undefined;
    try {
      return Promise.resolve(c.read(address)).catch((e) => this.log('read-error', { address, error: e.message }));
    } catch (e) { this.log('read-error', { address, error: e.message }); return undefined; }
  }

  // ---------------- bus -> MQTT

  onIndication(packet, echoed) {
    const cemi = packet?.cEMIMessage;
    const npdu = cemi?.npdu;
    if (!cemi || !npdu || cemi.control?.addressType === 0) return; // not a group telegram
    const type = npdu.isGroupWrite ? 'write' : npdu.isGroupResponse ? 'response' : npdu.isGroupRead ? 'read' : null;
    if (!type) return;
    const dst = String(cemi.dstAddress);
    const src = String(cemi.srcAddress);
    const data = type === 'read' ? null : npdu.dataValue;
    const a = this.addresses.get(dst);
    const t = { seq: ++seqCounter, ts: new Date().toISOString(), gateway_id: this.row.id, gateway: this.row.name, src, dst, type, dir: echoed ? 'tx' : 'rx', raw: H.toHex(data), dpt: a?.dpt || null, name: a?.name || null, known: !!a, value: null, error: null };
    if (echoed) this.tx += 1; else this.rx += 1;
    this.lastTelegramAt = t.ts;
    if (a && a.dpt && data) {
      const d = H.decodeValue(data, a.dpt, { groupAddress: dst, sourceAddress: src });
      if (d.ok) {
        t.value = d.payload;
        this.last.set(dst, { payload: d.payload, ts: t.ts, src });
        if (H.publishesValues(a.direction)) this.publishValue(a, d.payload);
      } else t.error = d.error;
    } else if (a && !a.dpt && data) t.error = 'no DPT';
    this.ring.push(t);
  }

  // ---------------- MQTT -> bus

  onMqtt(action, address, payload) {
    if (action === 'set') this.handleSet(address, payload).catch((e) => this.log('write-error', { address, error: e.message }));
    else this.handleRead(address);
  }

  // `category` is a fixed text (it keys the "log once per 10 minutes" rule); `detail` may hold something derived
  // from the payload, so it only goes into a truncated message and never into the key. The key map is bounded.
  refuse(address, category, detail = '') {
    this.refused += 1;
    const text = detail ? `${category}: ${String(detail).slice(0, REFUSED_DETAIL_MAX)}` : category;
    this.log('refused', { address, reason: text });
    const key = `${address}|${category}`;
    const now = Date.now();
    if (now - (this.refusedLogged.get(key) || 0) < REFUSED_LOG_EVERY_MS) return;
    this.refusedLogged.delete(key);
    this.refusedLogged.set(key, now);
    while (this.refusedLogged.size > REFUSED_LOG_KEYS_MAX) this.refusedLogged.delete(this.refusedLogged.keys().next().value);
    Promise.resolve(deps.systemLog(`KNX gateway "${this.row.name}": a message on the /set topic of ${address} was refused (${text})`)).catch(() => {});
  }

  async handleSet(address, payload) {
    const a = this.addresses.get(address);
    if (!a) return;
    if (!this.writeBudget.take()) { this.noteDropped(); return; }
    if (!H.allowsWrite(a.direction)) { this.refuse(address, 'its direction is "read", not "write" or "both"'); return; }
    if (this.state !== 'online' || !this.client) { this.refuse(address, 'the gateway is offline'); return; }
    const parsed = H.parseSetPayload(payload, a.dpt);
    if (!parsed.ok) { this.refuse(address, 'the payload was refused', parsed.error); return; }
    try {
      await this.client.write(address, parsed.value, parsed.dpt);
    } catch (e) {
      // Some gateways never confirm (no L_Data.con): the telegram was still sent.
      this.log('write-result', { address, error: e.message });
    }
  }

  // Over the write budget: dropped, counted, and one system log line per 10 minutes at most.
  noteDropped() {
    this.dropped += 1;
    const now = Date.now();
    if (now - this.droppedLoggedAt < REFUSED_LOG_EVERY_MS) return;
    this.droppedLoggedAt = now;
    Promise.resolve(deps.systemLog(`KNX gateway "${this.row.name}": more than ${deps.writesPerSecond} /set messages per second, the rest is dropped`)).catch(() => {});
  }

  handleRead(address) {
    const a = this.addresses.get(address);
    if (!a) return;
    if (!a.dpt) { this.refuse(address, 'the address has no DPT to decode the answer'); return; }
    if (this.state !== 'online') { this.refuse(address, 'the gateway is offline'); return; }
    this.enqueueRead(address);
  }

  // ---------------- status

  // The individual address the connection uses: for tunnelling the one the gateway assigned (knxultimate
  // sets client.physAddr once the tunnel is up), for routing the configured one.
  assignedAddress() {
    if (this.state !== 'online') return null;
    const text = this.client?.physAddr ? String(this.client.physAddr) : '';
    return /^\d{1,2}\.\d{1,2}\.\d{1,3}$/.test(text) ? text : null;
  }

  status() {
    return {
      id: this.row.id, slug: this.slug, mode: this.mode, state: this.state, since: new Date(this.stateSince).toISOString(),
      attempt: this.attempt, nextRetryAt: this.nextRetryAt ? new Date(this.nextRetryAt).toISOString() : null,
      lastError: this.lastError, hint: this.hint, rx: this.rx, tx: this.tx, lastTelegramAt: this.lastTelegramAt,
      refused: this.refused, dropped: this.dropped, assignedAddress: this.assignedAddress(), addresses: this.addresses.size, pendingReads: this.readQueue.pending, secure: !!(this.row.keyring || this.row.tunnel_password),
    };
  }

  // Stops everything. `offline`: say so on MQTT (a switch-off or shutdown; not an edit that reconnects at once).
  // `clearRetained`: the gateway was deleted or disabled, so the retained values of its addresses go too
  // (nobody updates them any more, and a stale value looks current).
  destroy({ offline = false, clearRetained = false } = {}) {
    this.destroyed = true;
    for (const k of Object.keys(this.timers)) { clearTimeout(this.timers[k]); this.timers[k] = null; }
    this.readQueue.clear();
    this.dropClient();
    if (offline) deps.publish(H.statusTopic(this.slug), 'offline', { qos: 1, retain: true });
    if (clearRetained) {
      for (const a of this.addresses.values()) if (H.publishesValues(a.direction)) deps.publish(H.addressTopic(this.slug, a.address, a.custom_topic), '', { retain: true });
    }
  }
}

// ------------------------------------------------------------------ lifecycle

function rebuildRouteIndex() {
  const next = new Map();
  for (const runner of runners.values()) {
    for (const [topic, e] of runner.topicIndex()) {
      if (next.has(topic) && next.get(topic).runner !== runner) console.warn(`[knx] topic ${topic} is used by more than one gateway; the last one wins`);
      next.set(topic, { runner, address: e.address, action: e.action });
    }
  }
  routeIndex = next;
}

async function loadAddresses(gatewayId) {
  return db.prepare('SELECT * FROM knx_group_addresses WHERE gateway_id = ? ORDER BY id').all(gatewayId);
}

// Serialised: the loop awaits the database between get and set of the runner map, so two overlapping calls
// (the 30 s rescan and a save in the UI) could both build a runner for the same gateway. While a sync runs, a
// new call only marks "again" and the running one repeats once more when it is done.
let syncing = null;
let syncAgain = false;

function syncRunners() {
  if (syncing) { syncAgain = true; return syncing; }
  syncing = (async () => {
    try {
      do { syncAgain = false; await syncOnce(); } while (syncAgain);
    } finally { syncing = null; }
  })();
  return syncing;
}

async function syncOnce() {
  let rows;
  try { rows = await db.prepare('SELECT * FROM knx_gateways').all(); } catch { return; } // DB not ready
  const seen = new Set();
  for (const row of rows) {
    if (!row.enabled) continue;
    seen.add(row.id);
    const existing = runners.get(row.id);
    if (existing && existing.row.updated_at === row.updated_at) continue;
    if (existing) { existing.destroy(); runners.delete(row.id); }
    const runner = new KnxRunner(row, await loadAddresses(row.id));
    runners.set(row.id, runner);
    runner.start();
  }
  for (const [id, runner] of runners) {
    if (!seen.has(id)) { runner.destroy({ offline: true, clearRetained: true }); runners.delete(id); }
  }
  rebuildRouteIndex();
}

// After the group addresses of a gateway were changed in the UI.
async function refreshAddresses(gatewayId) {
  const runner = runners.get(Number(gatewayId));
  if (!runner) return;
  runner.setAddresses(await loadAddresses(runner.row.id));
  rebuildRouteIndex();
}

// MQTT messages, from mqttClient's listener: only <topic>/set and <topic>/read of known addresses count.
function handleMqttMessage(topic, payload, packet) {
  const entry = routeIndex.get(topic);
  if (!entry) return;
  if (packet && packet.retain) return; // never act on a retained command
  entry.runner.onMqtt(entry.action, entry.address, payload);
}

let started = false;
let rescanTimer = null;
let watchTimer = null;
let unlisten = null;
let mqttWasConnected = false;

function watchMqtt() {
  const up = deps.mqttConnected();
  if (up && !mqttWasConnected) for (const r of runners.values()) r.republishAll();
  mqttWasConnected = up;
}

function startKnx() {
  if (started) return;
  started = true;
  try { unlisten = require('./mqttClient').addMessageListener(handleMqttMessage); } catch (e) { console.error(`[knx] cannot listen for MQTT messages: ${e.message}`); }
  syncRunners().catch((err) => console.error('[knx] initial sync failed:', err.message));
  rescanTimer = setInterval(() => { syncRunners().catch(() => {}); }, RESCAN_MS);
  watchTimer = setInterval(watchMqtt, 5000);
  rescanTimer.unref?.();
  watchTimer.unref?.();
}

// Module switched off or shutdown: every gateway says offline and closes its connection.
async function stopKnx() {
  started = false;
  clearInterval(rescanTimer); clearInterval(watchTimer);
  rescanTimer = null; watchTimer = null;
  if (unlisten) { unlisten(); unlisten = null; }
  const all = [...runners.values()];
  runners.clear();
  routeIndex = new Map();
  mqttWasConnected = false;
  for (const r of all) r.destroy({ offline: true });
}

// ------------------------------------------------------------------ for the pages

const getRunner = (id) => runners.get(Number(id)) || null;
const getStatus = (id) => getRunner(id)?.status() || null;
const getLog = (id) => (getRunner(id)?.logLines || []).slice();

// Last value per address of a gateway (memory only): { '1/2/3': { payload, ts } }
function getValues(id) {
  const r = getRunner(id);
  const out = {};
  if (r) for (const [address, v] of r.last) out[address] = { payload: v.payload, ts: v.ts };
  return out;
}

// Bus monitor: telegrams newer than `after` (sequence number), oldest first, of one gateway or all.
function getTelegrams({ after = 0, gatewayId = null, limit = MONITOR_MAX } = {}) {
  const list = [];
  for (const r of runners.values()) {
    if (gatewayId && Number(gatewayId) !== r.row.id) continue;
    list.push(...r.ring.since(after));
  }
  list.sort((a, b) => a.seq - b.seq);
  return list.slice(-Math.max(1, limit));
}

function latestSeq() { return seqCounter; }

module.exports = {
  startKnx, stopKnx, syncRunners, refreshAddresses, handleMqttMessage,
  getStatus, getLog, getValues, getTelegrams, latestSeq,
  buildClientOptions, testConnection, liveTestAnswer, KnxRunner, _setDeps, _runners: runners, _rebuildRouteIndex: rebuildRouteIndex, _testsRunning: testsRunning,
};
