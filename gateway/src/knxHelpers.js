// KNX module: the pure parts (no network, no database), so they can be unit tested without a bus:
// group/individual address parsing and formatting, DPT normalisation, MQTT topic building, the payload
// of a /set message -> a value the bus accepts, a decoded value -> the plain MQTT payload, the
// reconnect backoff, a paced queue (read on start: max 10 GroupValueRead per second), the ring buffer
// of the bus monitor and a few text helpers. The service itself is knx.js, ETS import knxEts.js.

const TOPIC_ROOT = 'loxsuite/knx';
const DIRECTIONS = ['read', 'write', 'both'];
const MODES = ['tunnel_udp', 'tunnel_tcp', 'routing'];
const DEFAULT_PORT = 3671;
const DEFAULT_MULTICAST = '224.0.23.12';

// ------------------------------------------------------------------ addresses

// Group address -> { main, middle, sub, raw } or null. Accepts 'main/middle/sub' (0-31 / 0-7 / 0-255),
// the two-level style 'main/sub' (sub 0-2047) and a free-style number 1-65535 (an ETS "Free" project).
// 0/0/0 is reserved (broadcast) and refused.
function parseGroupAddress(input) {
  const s = String(input ?? '').trim();
  let raw = null;
  let m;
  if ((m = /^(\d{1,2})\/(\d)\/(\d{1,3})$/.exec(s))) {
    const [main, middle, sub] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (main > 31 || middle > 7 || sub > 255) return null;
    raw = (main << 11) | (middle << 8) | sub;
  } else if ((m = /^(\d{1,2})\/(\d{1,4})$/.exec(s))) {
    const [main, rest] = [Number(m[1]), Number(m[2])];
    if (main > 31 || rest > 2047) return null;
    raw = (main << 11) | rest;
  } else if (/^\d{1,5}$/.test(s)) {
    raw = Number(s);
    if (raw > 65535) return null;
  } else {
    return null;
  }
  if (raw === 0) return null;
  return { main: raw >> 11, middle: (raw >> 8) & 7, sub: raw & 255, raw };
}

const formatGroupAddress = (g) => (g ? `${g.main}/${g.middle}/${g.sub}` : '');

// Canonical 'x/y/z' text of a group address, or null.
function normalizeGroupAddress(input) {
  const g = parseGroupAddress(input);
  return g ? formatGroupAddress(g) : null;
}

// Individual (physical) address 'area.line.device' (0-15 / 0-15 / 0-255) -> canonical text or null.
function normalizeIndividualAddress(input) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{1,3})$/.exec(String(input ?? '').trim());
  if (!m) return null;
  const [a, l, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (a > 15 || l > 15 || d > 255) return null;
  return `${a}.${l}.${d}`;
}

// ------------------------------------------------------------------ DPT

const pad3 = (n) => String(Number(n)).padStart(3, '0');

// Any way a DPT is written -> what knxultimate resolves: 'DPST-9-1' -> '9.001', 'DPT-1' -> '1',
// 'DPT9.001' / '9.001' / '9.1' -> '9.001', '9' -> '9'. Anything else -> null. A main type alone stays
// a main type (decoded without a subtype's scaling, e.g. '5' is the raw 0-255), it is never guessed.
function normalizeDpt(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  let m;
  if ((m = /^DPST-(\d{1,5})-(\d{1,4})$/i.exec(s))) return `${Number(m[1])}.${pad3(m[2])}`;
  if ((m = /^DPT-(\d{1,5})$/i.exec(s))) return String(Number(m[1]));
  if ((m = /^(?:DPT\s*)?(\d{1,5})\.(\d{1,4})$/i.exec(s))) return `${Number(m[1])}.${pad3(m[2])}`;
  if ((m = /^(?:DPT\s*)?(\d{1,5})$/i.exec(s))) return String(Number(m[1]));
  return null;
}

let dptlibCache = null;
function dptlib() {
  if (!dptlibCache) dptlibCache = require('knxultimate').dptlib;
  return dptlibCache;
}

const mainOf = (dpt) => Number(String(dpt).split('.')[0]);

// Does knxultimate know this main type? (An unknown subtype of a known main type still decodes.)
function isKnownDpt(dpt) {
  const n = normalizeDpt(dpt);
  return !!n && Object.prototype.hasOwnProperty.call(dptlib().dpts, `DPT${mainOf(n)}`);
}

const OBJECT_DPTS = new Set([2, 3, 18, 21, 22, 25, 26, 27, 213, 222, 232, 235, 237, 242, 249, 251, 275, 60002]);
const STRING_DPTS = new Set([4, 16, 24, 28]);
const DATETIME_DPTS = new Set([10, 11, 19]);

// bool | string | datetime | object | number — how a value of this DPT is read from and written to MQTT.
function dptKind(dpt) {
  const n = mainOf(normalizeDpt(dpt) || '0');
  if (n === 1) return 'bool';
  if (STRING_DPTS.has(n)) return 'string';
  if (DATETIME_DPTS.has(n)) return 'datetime';
  if (OBJECT_DPTS.has(n)) return 'object';
  return 'number';
}

// [{ id: '9.001', name: 'Temperature (°C)' }] for the DPT picker (datalist).
function dptOptions() {
  const out = [];
  try {
    for (const [key, cfg] of Object.entries(dptlib().dpts)) {
      const main = key.replace(/^DPT/, '');
      if (!/^\d+$/.test(main)) continue;
      const subs = cfg.subtypes || {};
      const ids = Object.keys(subs);
      if (!ids.length) { out.push({ id: main, name: cfg.basetype?.desc || '' }); continue; }
      out.push({ id: main, name: cfg.basetype?.desc || '' });
      for (const sid of ids) out.push({ id: `${main}.${sid}`, name: subs[sid]?.name || '' });
    }
  } catch { /* knxultimate not loadable: free text only */ }
  return out.sort((a, b) => mainOf(a.id) - mainOf(b.id) || a.id.localeCompare(b.id));
}

// ------------------------------------------------------------------ values <-> payloads

const TRUE_WORDS = new Set(['1', 'true', 'on', 'yes', 'ein', 'an', 'aan']);
const FALSE_WORDS = new Set(['0', 'false', 'off', 'no', 'aus', 'uit']);

function coerce(kind, raw) {
  if (kind === 'bool') {
    if (typeof raw === 'boolean') return { value: raw };
    if (raw === 1 || raw === 0) return { value: raw === 1 };
    const w = String(raw).trim().toLowerCase();
    if (TRUE_WORDS.has(w)) return { value: true };
    if (FALSE_WORDS.has(w)) return { value: false };
    return { error: `"${String(raw).slice(0, 30)}" is not 1/0, true/false or on/off.` };
  }
  if (kind === 'string') {
    if (typeof raw === 'string') return { value: raw };
    if (typeof raw === 'number' || typeof raw === 'boolean') return { value: String(raw) };
    return { error: 'This datapoint needs text.' };
  }
  if (kind === 'datetime') {
    const d = raw instanceof Date ? raw : new Date(typeof raw === 'string' ? raw.trim() : raw);
    return Number.isNaN(d.getTime()) ? { error: 'This datapoint needs a date/time such as 2026-12-16T07:30:00.' } : { value: d };
  }
  if (kind === 'object') {
    let o = raw;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch { return { error: 'This datapoint needs a JSON object.' }; } }
    return o && typeof o === 'object' && !Array.isArray(o) ? { value: o } : { error: 'This datapoint needs a JSON object.' };
  }
  // number
  if (typeof raw === 'number') return Number.isFinite(raw) ? { value: raw } : { error: 'The value is not a finite number.' };
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw.trim().replace(',', '.'));
    if (Number.isFinite(n)) return { value: n };
  }
  return { error: `"${String(raw).slice(0, 30)}" is not a number.` };
}

// The payload of a message on <topic>/set -> { ok: true, value } for client.write(), or { ok: false, error }.
// Accepted: plain text ('21.5', '1', 'on', 'Hello'), or JSON {"value": ...}; for object-valued datapoints
// also the object itself. The value is checked against the DPT's range (encoded once, strictly) so a
// value that does not fit is refused here instead of going on the bus as a different number.
function parseSetPayload(payload, dpt) {
  const norm = normalizeDpt(dpt);
  if (!norm) return { ok: false, error: 'The address has no datapoint type (DPT).' };
  if (!isKnownDpt(norm)) return { ok: false, error: `Datapoint type ${norm} is not supported.` };
  const kind = dptKind(norm);
  const text = Buffer.isBuffer(payload) ? payload.toString('utf8') : String(payload ?? '');
  const trimmed = text.trim();
  let raw;
  if (trimmed.startsWith('{')) {
    let parsed;
    try { parsed = JSON.parse(trimmed); } catch { parsed = undefined; }
    if (parsed === undefined) {
      if (kind !== 'string') return { ok: false, error: 'The payload looks like JSON but is not valid JSON.' };
      raw = text.replace(/[\r\n]+$/, '');
    } else if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.prototype.hasOwnProperty.call(parsed, 'value')) {
      raw = parsed.value;
    } else if (kind === 'object' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      raw = parsed;
    } else if (kind === 'string') {
      raw = text.replace(/[\r\n]+$/, '');
    } else {
      return { ok: false, error: 'JSON payloads need a "value" field, e.g. {"value": 21.5}.' };
    }
  } else if (kind === 'string') {
    raw = text.replace(/[\r\n]+$/, '');
  } else {
    if (trimmed === '') return { ok: false, error: 'The payload is empty.' };
    raw = trimmed;
  }
  const c = coerce(kind, raw);
  if (c.error) return { ok: false, error: c.error };
  try { dptlib().populateAPDU(c.value, {}, norm, { strict: true }); } catch (e) {
    return { ok: false, error: `The value does not fit ${norm}: ${String(e.message || e).replace(/^\d+(\.\d+)?: /, '').slice(0, 160)}` };
  }
  return { ok: true, value: c.value, dpt: norm };
}

// A value decoded from the bus -> the plain MQTT payload (string), or null when there is nothing to
// publish. DPT1 is 1/0 (not true/false), numbers drop float noise, text stays text, objects and dates
// become JSON / ISO text.
function valueToPayload(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(7)));
  }
  if (typeof value === 'string') return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  try { return JSON.stringify(value, (k, v) => (typeof v === 'bigint' ? v.toString() : v)); } catch { return null; }
}

// Decode the data bytes of a telegram with the DPT of its group address -> { ok, value, payload } | { ok:false, error }.
function decodeValue(buffer, dpt, ctx = {}) {
  const norm = normalizeDpt(dpt);
  if (!norm) return { ok: false, error: 'no DPT' };
  try {
    const value = dptlib().fromBuffer(buffer, dptlib().resolve(norm), ctx);
    const payload = valueToPayload(value);
    if (payload === null) return { ok: false, error: 'could not be decoded' };
    return { ok: true, value, payload };
  } catch (e) {
    return { ok: false, error: String(e.message || e).slice(0, 160) };
  }
}

// ------------------------------------------------------------------ topics

const slugOk = (s) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 48;

// 'Villa 1st floor' -> 'villa-1st-floor'
function slugify(name) {
  const s = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
  return s || 'knx';
}

// A slug that is not taken yet: 'villa', 'villa-2', 'villa-3', ...
function uniqueSlug(base, taken) {
  const t = taken instanceof Set ? taken : new Set(taken || []);
  if (!t.has(base)) return base;
  for (let i = 2; i < 1000; i += 1) if (!t.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now()}`;
}

const statusTopic = (slug) => `${TOPIC_ROOT}/${slug}/status`;

// Value topic of an address: loxsuite/knx/<slug>/<main>/<middle>/<sub>, or its own topic when set.
function addressTopic(slug, address, customTopic) {
  const custom = String(customTopic || '').trim();
  return custom || `${TOPIC_ROOT}/${slug}/${address}`;
}
const setTopic = (slug, address, customTopic) => `${addressTopic(slug, address, customTopic)}/set`;
const readTopic = (slug, address, customTopic) => `${addressTopic(slug, address, customTopic)}/read`;

// A custom topic must be a plain topic under loxsuite/knx/ (so the broker rules that guard the KNX command
// topics cover it and a custom topic can never point at another module's topics): no wildcards, no
// $-topics, no empty levels, and not itself a /set or /read topic.
function validateCustomTopic(input) {
  const t = String(input ?? '').trim();
  if (!t) return { ok: true, topic: null };
  if (/[+#\s]/.test(t)) return { ok: false, error: 'A topic cannot contain wildcards (+ #) or spaces.' };
  if (t.startsWith('$') || t.startsWith('/') || t.endsWith('/') || t.includes('//')) return { ok: false, error: 'Use a plain topic such as home/knx/living/temperature.' };
  if (!t.startsWith(`${TOPIC_ROOT}/`) || t.length === TOPIC_ROOT.length + 1) return { ok: false, error: `An own topic must start with ${TOPIC_ROOT}/, for example ${TOPIC_ROOT}/living/temperature.` };
  if (/\/(set|read)$/.test(t)) return { ok: false, error: 'The topic cannot end in /set or /read, those are added automatically.' };
  if (t.length > 200) return { ok: false, error: 'The topic is too long.' };
  return { ok: true, topic: t };
}

// topic -> { address, action: 'set' | 'read' } for the messages LoxSuite listens to on one gateway.
function buildTopicIndex(slug, addresses) {
  const map = new Map();
  for (const a of addresses || []) {
    map.set(setTopic(slug, a.address, a.custom_topic), { address: a.address, action: 'set' });
    map.set(readTopic(slug, a.address, a.custom_topic), { address: a.address, action: 'read' });
  }
  return map;
}

// ------------------------------------------------------------------ directions

const publishesValues = (direction) => direction === 'read' || direction === 'both';
const allowsWrite = (direction) => direction === 'write' || direction === 'both';

// ------------------------------------------------------------------ reconnect

const BACKOFF_FIRST_MS = 5 * 1000;
const BACKOFF_MAX_MS = 5 * 60 * 1000;
// Wait before reconnect attempt n (0-based): 5 s, 10 s, 20 s, ... max 5 minutes.
function backoffMs(attempt) {
  const n = Math.max(0, Math.floor(Number(attempt) || 0));
  return Math.min(BACKOFF_FIRST_MS * 2 ** Math.min(n, 10), BACKOFF_MAX_MS);
}

// ------------------------------------------------------------------ paced queue

// Runs queued tasks one at a time, `perSecond` per second at most. The timer functions are injectable
// so a test can drive it with a fake clock.
//   maxPending : the queue never grows past this; a task that does not fit is dropped and counted (`dropped`)
//   add(task, { key }) : at most one waiting task per key (a second one for the same key is coalesced).
//                        -> 'queued' | 'duplicate' | 'full'
class PacedQueue {
  constructor({ perSecond = 10, maxPending = Infinity, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    this.intervalMs = Math.max(1, Math.round(1000 / Math.max(0.1, perSecond)));
    this.maxPending = maxPending;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.tasks = [];
    this.keys = new Set();
    this.dropped = 0;
    this.timer = null;
    this.running = false;
  }

  get pending() { return this.tasks.length; }

  add(task, { key } = {}) {
    if (key !== undefined && this.keys.has(key)) return 'duplicate';
    if (this.tasks.length >= this.maxPending) { this.dropped += 1; return 'full'; }
    this.tasks.push({ task, key });
    if (key !== undefined) this.keys.add(key);
    if (!this.running) this.run();
    return 'queued';
  }

  run() {
    this.running = true;
    const next = this.tasks.shift();
    if (!next) { this.running = false; this.timer = null; return; }
    if (next.key !== undefined) this.keys.delete(next.key);
    try { const r = next.task(); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch { /* one task failing must not stop the rest */ }
    this.timer = this.setTimer(() => this.run(), this.intervalMs);
    this.timer?.unref?.();
  }

  clear() {
    this.tasks = [];
    this.keys.clear();
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    this.running = false;
  }
}

// At most `limit` takes per `windowMs` (default 1 s): a fixed window, enough to stop a flood of MQTT
// commands from becoming a flood of telegrams on the bus. take() -> true when allowed.
class RateBudget {
  constructor({ limit = 20, windowMs = 1000, now = Date.now } = {}) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.windowStart = 0;
    this.used = 0;
  }

  take() {
    const t = this.now();
    if (t - this.windowStart >= this.windowMs) { this.windowStart = t; this.used = 0; }
    if (this.used >= this.limit) return false;
    this.used += 1;
    return true;
  }
}

// ------------------------------------------------------------------ ring buffer (bus monitor)

class RingBuffer {
  constructor(max = 1000) { this.max = max; this.items = []; }
  push(item) { this.items.push(item); if (this.items.length > this.max) this.items.splice(0, this.items.length - this.max); }
  get length() { return this.items.length; }
  // Newest last; with `afterSeq` only what is newer than that sequence number.
  since(afterSeq = 0) { return this.items.filter((x) => x.seq > afterSeq); }
  toArray() { return this.items.slice(); }
  clear() { this.items = []; }
}

// ------------------------------------------------------------------ text helpers

// The hint for "the gateway did not answer", per connection type. `ctx`: { mode, secure }.
// A secure tunnel user allows one connection at a time, and a gateway with its tunnel in use may simply stay silent.
function timeoutHint({ mode, secure } = {}) {
  if (mode === 'tunnel_tcp') {
    let hint = 'The gateway did not answer. Check the IP address, that LoxSuite can reach it (same network or VLAN) and that TCP port 3671 is not blocked.';
    if (secure) hint += ' The secure tunnel may already be in use by another connection (ETS, another LoxSuite gateway or a Test with the same tunnel user): each secure tunnel user allows one connection at a time.';
    return hint;
  }
  return 'The gateway did not answer. Check the IP address, that LoxSuite can reach it (same network or VLAN; in Docker, bridge networking works for tunnelling but not for routing), and that UDP port 3671 is not blocked.';
}

// The tunnels (KNX IP interfaces of type Tunneling) in the text of an ETS keyring (.knxkeys) -> [{ address, userId }].
// Only the individual address and the user ID: the keyring also holds the tunnel passwords and those must never
// leak into a page or message. Tolerant on purpose (attribute order, single or double quotes, any whitespace,
// self-closing or not) because it only has to find which tunnels exist, not validate the file.
function keyringTunnels(xmlText) {
  const out = [];
  for (const tag of String(xmlText || '').matchAll(/<Interface\b([^>]*)>/gi)) {
    const attrs = {};
    for (const a of tag[1].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].toLowerCase()] = a[2] !== undefined ? a[2] : a[3];
    if (String(attrs.type || '').trim().toLowerCase() !== 'tunneling') continue;
    const address = normalizeIndividualAddress(attrs.individualaddress);
    if (!address) continue;
    out.push({ address, userId: /^\s*\d+\s*$/.test(attrs.userid || '') ? Number(attrs.userid) : null });
  }
  return out;
}

// "1.1.255 (user 2), 1.1.254" for messages and the settings page.
const describeTunnels = (tunnels) => (tunnels || []).map((t) => (t.userId != null ? `${t.address} (user ${t.userId})` : t.address)).join(', ');

// Guidance for a keyring that cannot supply the user ID of the chosen tunnel. Shared by the save/test check and
// by the runtime error of knxultimate, so both say the same. `address` = the chosen individual address (may be empty).
function keyringTunnelAdvice(address, tunnels) {
  if (!Array.isArray(tunnels)) return 'The keyring has no user ID for this tunnel. Choose a tunnel of the keyring as the individual address, or enter the tunnel user ID.';
  if (!tunnels.length) {
    return "The keyring has no tunnels. Check that this is the keyring of the gateway's ETS project, or enter the tunnel user ID.";
  }
  if (!address) return `The keyring has more than one tunnel: ${describeTunnels(tunnels)}. Choose one of those as the individual address, or enter the tunnel user ID.`;
  return `The keyring has no tunnel ${address}. Tunnels in this keyring: ${describeTunnels(tunnels)}. Choose one of those as the individual address, or enter the tunnel user ID.`;
}

// A connection error -> { message, hint } where the hint tells what to try. `ctx` ({ mode, secure, address, tunnels })
// makes the timeout hint fit the connection type and lets the missing-tunnel-user-ID hint name the keyring's tunnels.
function explainError(err, ctx = {}) {
  const message = String(err?.message || err || 'Unknown error');
  const m = message.toLowerCase();
  let hint = null;
  if (/requires tunneluserid|keyring lacks the interface user id/.test(m)) {
    hint = keyringTunnelAdvice(ctx.address, ctx.tunnels);
  } else if (/no more connections|e_no_more|no_more_connections|0x24\b|tunnel.*(busy|full|in use|occupied)|all tunnels/.test(m)) {
    hint = 'All tunnels of this gateway are in use. A KNX IP interface has only a few. Close the connection of another program (ETS, Home Assistant, Loxone, a visualisation) or use a gateway with more tunnels, or a router with routing.';
  } else if (/invalid connection type|e_connection_type|connection_type|0x22\b/.test(m)) {
    // Seen on a real MDT IP router: it answers, but refuses every plain tunnel (UDP and TCP) with E_CONNECTION_TYPE.
    hint = 'The gateway refuses this kind of connection. Tunnelling is switched off on it, or its tunnels only accept KNX Secure. Check the tunnelling settings of the gateway in ETS, use KNX Secure (Tunnelling TCP with the keyring or the tunnel password), or use routing.';
  } else if (/keyring.*(signature|password)|signature verification|wrong.*password/.test(m)) {
    hint = 'The keyring password is wrong, or the file is not an ETS keyring (.knxkeys).';
  } else if (/secure session status|session.*(auth|denied)|unauthor|user.?id/.test(m)) {
    hint = 'The secure session was refused. Check the tunnel user ID and password (or the keyring) and that the gateway has KNX IP Secure switched on.';
  } else if (/econnrefused|connection refused/.test(m)) {
    hint = 'The gateway refused the connection. Check the IP address and port (usually 3671) and that it accepts this kind of connection (UDP, TCP or secure).';
  } else if (/etimedout|timed out|timeout|ehostunreach|enetunreach|no response/.test(m)) {
    hint = timeoutHint(ctx);
  } else if (/enotfound|eai_again/.test(m)) {
    hint = 'The host name could not be found. Use the gateway\'s IP address.';
  }
  return { message, hint };
}

// Addresses that exist on more than one gateway: [{ address, gateways: [name, ...] }].
function findDuplicateAddresses(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const list = by.get(r.address) || [];
    if (!list.some((x) => x.gateway_id === r.gateway_id)) list.push({ gateway_id: r.gateway_id, name: r.gateway_name });
    by.set(r.address, list);
  }
  return [...by.entries()].filter(([, l]) => l.length > 1).map(([address, l]) => ({ address, gateways: l.map((x) => x.name), gatewayIds: l.map((x) => x.gateway_id) }))
    .sort((a, b) => (parseGroupAddress(a.address)?.raw || 0) - (parseGroupAddress(b.address)?.raw || 0));
}

// "Create monitor" / bus monitor: the data bytes of a telegram as hex ('0c33'), '' for a read request.
const toHex = (buf) => (buf && buf.length ? Buffer.from(buf).toString('hex') : '');

module.exports = {
  TOPIC_ROOT, DIRECTIONS, MODES, DEFAULT_PORT, DEFAULT_MULTICAST, BACKOFF_FIRST_MS, BACKOFF_MAX_MS,
  parseGroupAddress, formatGroupAddress, normalizeGroupAddress, normalizeIndividualAddress,
  normalizeDpt, isKnownDpt, dptKind, dptOptions,
  parseSetPayload, valueToPayload, decodeValue,
  slugify, slugOk, uniqueSlug, statusTopic, addressTopic, setTopic, readTopic, validateCustomTopic, buildTopicIndex,
  publishesValues, allowsWrite, backoffMs, PacedQueue, RateBudget, RingBuffer, explainError, findDuplicateAddresses, toHex,
  keyringTunnels, describeTunnels, keyringTunnelAdvice,
};
