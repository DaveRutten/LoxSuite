// KNX module: the pure helpers (addresses, DPT, topics, payloads, backoff, paced queue, ring buffer, ETS import),
// the module switch and the runner (with a fake client, no network).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const H = require('../src/knxHelpers');
const { parseEtsExport, parseEtsCsv, detectSeparator } = require('../src/knxEts');
const modules = require('../src/modules');

// ---------------------------------------------------------------- addresses

test('group addresses: parse, format, normalise, refuse the invalid', () => {
  assert.deepEqual(H.parseGroupAddress('1/2/3'), { main: 1, middle: 2, sub: 3, raw: (1 << 11) | (2 << 8) | 3 });
  assert.equal(H.normalizeGroupAddress(' 31/7/255 '), '31/7/255');
  assert.equal(H.normalizeGroupAddress('01/2/003'), '1/2/3');
  assert.equal(H.normalizeGroupAddress('1/300'), '1/1/44'); // two-level style: 300 = 1 * 256 + 44
  assert.equal(H.normalizeGroupAddress('2049'), '1/0/1'); // free style number
  for (const bad of ['', '0/0/0', '32/0/0', '1/8/0', '1/1/256', 'a/b/c', '1/2/3/4', null, undefined, '65536', '1/2048']) {
    assert.equal(H.normalizeGroupAddress(bad), null, `${bad} should be refused`);
  }
});

test('individual addresses', () => {
  assert.equal(H.normalizeIndividualAddress('1.1.250'), '1.1.250');
  assert.equal(H.normalizeIndividualAddress('16.1.1'), null);
  assert.equal(H.normalizeIndividualAddress('1/1/1'), null);
  assert.equal(H.normalizeIndividualAddress('1.1.256'), null);
});

// ---------------------------------------------------------------- DPT

test('DPT normalisation', () => {
  assert.equal(H.normalizeDpt('DPST-9-1'), '9.001');
  assert.equal(H.normalizeDpt('DPST-1-1'), '1.001');
  assert.equal(H.normalizeDpt('DPT-1'), '1');
  assert.equal(H.normalizeDpt('DPT-16'), '16');
  assert.equal(H.normalizeDpt('9.1'), '9.001');
  assert.equal(H.normalizeDpt('DPT9.001'), '9.001');
  assert.equal(H.normalizeDpt('13.010'), '13.010');
  assert.equal(H.normalizeDpt('5'), '5');
  assert.equal(H.normalizeDpt('abc'), null);
  assert.equal(H.normalizeDpt(''), null);
  assert.equal(H.normalizeDpt(null), null);
  assert.equal(H.isKnownDpt('9.001'), true);
  assert.equal(H.isKnownDpt('777.001'), false);
  assert.equal(H.dptKind('1.001'), 'bool');
  assert.equal(H.dptKind('9.001'), 'number');
  assert.equal(H.dptKind('16.000'), 'string');
  assert.equal(H.dptKind('10.001'), 'datetime');
  assert.equal(H.dptKind('3.007'), 'object');
});

// ---------------------------------------------------------------- topics

test('topics: default and custom', () => {
  assert.equal(H.addressTopic('villa', '1/2/3'), 'loxsuite/knx/villa/1/2/3');
  assert.equal(H.addressTopic('villa', '1/2/3', 'home/living/light'), 'home/living/light');
  assert.equal(H.setTopic('villa', '1/2/3'), 'loxsuite/knx/villa/1/2/3/set');
  assert.equal(H.readTopic('villa', '1/2/3', 'home/x'), 'home/x/read');
  assert.equal(H.statusTopic('villa'), 'loxsuite/knx/villa/status');
  const idx = H.buildTopicIndex('villa', [{ address: '1/2/3' }, { address: '4/0/1', custom_topic: 'home/x' }]);
  assert.deepEqual(idx.get('loxsuite/knx/villa/1/2/3/set'), { address: '1/2/3', action: 'set' });
  assert.deepEqual(idx.get('home/x/read'), { address: '4/0/1', action: 'read' });
  assert.equal(idx.size, 4);
});

test('custom topic validation', () => {
  assert.deepEqual(H.validateCustomTopic(''), { ok: true, topic: null });
  assert.deepEqual(H.validateCustomTopic(' loxsuite/knx/a/b '), { ok: true, topic: 'loxsuite/knx/a/b' });
  assert.deepEqual(H.validateCustomTopic('loxsuite/knx/living/light'), { ok: true, topic: 'loxsuite/knx/living/light' });
  for (const bad of ['loxsuite/knx/#', 'loxsuite/knx/+/x', '$SYS/x', '/home', 'loxsuite/knx/', 'a//b', 'loxsuite/knx/x/set', 'loxsuite/knx/x/read', 'loxsuite/knx/a b']) assert.equal(H.validateCustomTopic(bad).ok, false, bad);
});

test('custom topic validation: own topics only live under loxsuite/knx/', () => {
  for (const bad of ['home/living/light', 'loxsuite/other/x', 'loxsuite/knx', 'loxsuite/knxx/a', 'loxsuite/miniserver/1/x', 'knx/a']) {
    const r = H.validateCustomTopic(bad);
    assert.equal(r.ok, false, bad);
  }
  assert.match(H.validateCustomTopic('home/living/light').error, /must start with loxsuite\/knx\//);
});

test('slugs', () => {
  assert.equal(H.slugify('Villa 1st Floor!'), 'villa-1st-floor');
  assert.equal(H.slugify('Café Ünïcode'), 'cafe-unicode');
  assert.equal(H.slugify('???'), 'knx');
  assert.equal(H.uniqueSlug('villa', ['villa', 'villa-2']), 'villa-3');
  assert.equal(H.uniqueSlug('villa', []), 'villa');
});

// ---------------------------------------------------------------- /set payloads and value -> payload

test('/set payloads: booleans', () => {
  for (const [p, v] of [['1', true], ['0', false], ['true', true], ['OFF', false], ['on', true], ['{"value": true}', true], ['{"value":0}', false], [Buffer.from('1'), true]]) {
    const r = H.parseSetPayload(p, '1.001');
    assert.equal(r.ok, true, String(p));
    assert.equal(r.value, v);
  }
  assert.equal(H.parseSetPayload('maybe', '1.001').ok, false);
  assert.equal(H.parseSetPayload('', '1.001').ok, false);
});

test('/set payloads: numbers (plain, JSON, comma decimals) and range checks', () => {
  assert.equal(H.parseSetPayload('21.5', '9.001').value, 21.5);
  assert.equal(H.parseSetPayload('21,5', '9.001').value, 21.5);
  assert.equal(H.parseSetPayload('{"value": 19}', '9.001').value, 19);
  assert.equal(H.parseSetPayload(' 50 ', '5.001').value, 50);
  assert.equal(H.parseSetPayload('abc', '9.001').ok, false);
  assert.equal(H.parseSetPayload('150', '5.001').ok, false); // 0-100 %
  assert.equal(H.parseSetPayload('{"foo": 1}', '9.001').ok, false);
  assert.equal(H.parseSetPayload('{broken', '9.001').ok, false);
  assert.equal(H.parseSetPayload('NaN', '9.001').ok, false);
});

test('/set payloads: text (DPT 16), no DPT, unknown DPT', () => {
  assert.equal(H.parseSetPayload('Hello KNX', '16.000').value, 'Hello KNX');
  assert.equal(H.parseSetPayload('{"value": "Hi"}', '16.000').value, 'Hi');
  assert.equal(H.parseSetPayload('1', null).ok, false);
  assert.equal(H.parseSetPayload('1', '777.001').ok, false);
});

test('value -> plain MQTT payload', () => {
  assert.equal(H.valueToPayload(true), '1');
  assert.equal(H.valueToPayload(false), '0');
  assert.equal(H.valueToPayload(21.5), '21.5');
  assert.equal(H.valueToPayload(0.1 + 0.2), '0.3');
  assert.equal(H.valueToPayload(20.480000000000004), '20.48');
  assert.equal(H.valueToPayload(42), '42');
  assert.equal(H.valueToPayload('text'), 'text');
  assert.equal(H.valueToPayload(null), null);
  assert.equal(H.valueToPayload(NaN), null);
  assert.equal(H.valueToPayload(10n), '10');
  assert.equal(H.valueToPayload({ decrease_increase: 1 }), '{"decrease_increase":1}');
  assert.equal(H.valueToPayload(new Date('2026-12-16T07:30:00Z')), '2026-12-16T07:30:00.000Z');
});

test('decoding bus bytes with the address DPT', () => {
  assert.equal(H.decodeValue(Buffer.from([0x0c, 0x33]), '9.001').payload, '21.5');
  assert.equal(H.decodeValue(Buffer.from([0x0c, 0x33]), '9').payload, '21.5');
  assert.equal(H.decodeValue(Buffer.from([1]), '1.001').payload, '1');
  assert.equal(H.decodeValue(Buffer.from([0]), '1.001').payload, '0');
  assert.equal(H.decodeValue(Buffer.from([128]), '5.001').payload, '50');
  assert.equal(H.decodeValue(Buffer.from([1]), null).ok, false);
});

test('direction helpers', () => {
  assert.equal(H.publishesValues('read'), true);
  assert.equal(H.publishesValues('write'), false);
  assert.equal(H.allowsWrite('read'), false);
  assert.equal(H.allowsWrite('write'), true);
  assert.equal(H.allowsWrite('both'), true);
});

// ---------------------------------------------------------------- backoff, queue, ring buffer

test('reconnect backoff: 5 s doubling up to 5 minutes', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 50].map(H.backoffMs), [5000, 10000, 20000, 40000, 80000, 160000, 300000, 300000, 300000]);
  assert.equal(H.backoffMs(-3), 5000);
  assert.equal(H.backoffMs('x'), 5000);
});

test('paced queue: at most 10 tasks per second (fake clock)', () => {
  const timers = [];
  const q = new H.PacedQueue({ perSecond: 10, setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; }, clearTimer: () => {} });
  const ran = [];
  for (let i = 0; i < 25; i += 1) q.add(() => ran.push(i));
  assert.deepEqual(ran, [0]); // the first one runs at once
  assert.equal(timers[0].ms, 100);
  let ticks = 0;
  while (timers.length && ticks < 100) { timers.shift().fn(); ticks += 1; }
  assert.deepEqual(ran, [...Array(25).keys()]);
  assert.equal(q.pending, 0);
  assert.equal(ticks, 25); // every task waits 100 ms for the next one: 10 per second, not a burst
});

test('paced queue: clear stops what is left; a failing task does not stop the rest', () => {
  const timers = [];
  const q = new H.PacedQueue({ perSecond: 10, setTimer: (fn) => { const t = { fn }; timers.push(t); return t; }, clearTimer: () => {} });
  const ran = [];
  q.add(() => { throw new Error('boom'); });
  q.add(() => ran.push('b'));
  timers.shift().fn();
  assert.deepEqual(ran, ['b']);
  q.add(() => ran.push('c'));
  q.clear();
  assert.equal(q.pending, 0);
});

test('paced queue: one waiting task per key, a cap with a drop counter, keys free again once taken', () => {
  const timers = [];
  const q = new H.PacedQueue({ perSecond: 10, maxPending: 3, setTimer: (fn) => { const t = { fn }; timers.push(t); return t; }, clearTimer: () => {} });
  const ran = [];
  assert.equal(q.add(() => ran.push('first'), { key: 'a' }), 'queued'); // runs at once, so its key is free again
  assert.equal(q.add(() => ran.push('a2'), { key: 'a' }), 'queued');
  assert.equal(q.add(() => ran.push('a3'), { key: 'a' }), 'duplicate');
  assert.equal(q.add(() => ran.push('b'), { key: 'b' }), 'queued');
  assert.equal(q.add(() => ran.push('c'), { key: 'c' }), 'queued');
  assert.equal(q.pending, 3);
  assert.equal(q.add(() => ran.push('d'), { key: 'd' }), 'full');
  assert.equal(q.dropped, 1);
  assert.equal(q.add(() => ran.push('nokey')), 'full', 'the cap counts tasks without a key too');
  assert.equal(q.dropped, 2);
  while (timers.length) timers.shift().fn();
  assert.deepEqual(ran, ['first', 'a2', 'b', 'c']);
  assert.equal(q.add(() => ran.push('a4'), { key: 'a' }), 'queued', 'a key can be queued again after its task was taken');
  q.clear();
  assert.equal(q.keys.size, 0);
});

test('rate budget: at most N per window, a new window starts fresh', () => {
  let now = 1000;
  const b = new H.RateBudget({ limit: 3, windowMs: 1000, now: () => now });
  assert.deepEqual([b.take(), b.take(), b.take(), b.take(), b.take()], [true, true, true, false, false]);
  now += 999;
  assert.equal(b.take(), false);
  now += 1;
  assert.deepEqual([b.take(), b.take(), b.take(), b.take()], [true, true, true, false]);
});

test('ring buffer keeps the last 1000', () => {
  const rb = new H.RingBuffer(1000);
  for (let i = 1; i <= 1500; i += 1) rb.push({ seq: i });
  assert.equal(rb.length, 1000);
  assert.equal(rb.toArray()[0].seq, 501);
  assert.equal(rb.since(1498).length, 2);
});

test('error hints: tunnels full, timeout, refused', () => {
  assert.match(H.explainError(new Error('E_NO_MORE_CONNECTIONS')).hint, /tunnels/i);
  // what a real MDT IP router answers when its tunnels are off or secure-only
  assert.match(H.explainError(new Error('Invalid Connection Type')).hint, /ETS/);
  assert.match(H.explainError(new Error('connect ECONNREFUSED 10.0.0.5:3671')).hint, /refused/i);
  assert.match(H.explainError(new Error('Timed out waiting for the gateway')).hint, /did not answer/i);
  assert.equal(H.explainError(new Error('something odd')).hint, null);
});

test('timeout hint fits the connection type; a secure tunnel may be in use by another connection', () => {
  const t = new Error('Timed out waiting for the gateway to answer');
  assert.match(H.explainError(t).hint, /UDP port 3671/);
  assert.match(H.explainError(t, { mode: 'tunnel_udp' }).hint, /UDP port 3671/);
  const tcp = H.explainError(t, { mode: 'tunnel_tcp', secure: false }).hint;
  assert.match(tcp, /TCP port 3671/);
  assert.ok(!/UDP|Docker|already be in use/.test(tcp));
  const secure = H.explainError(t, { mode: 'tunnel_tcp', secure: true }).hint;
  assert.match(secure, /TCP port 3671/);
  assert.match(secure, /already be in use by another connection \(ETS, another LoxSuite gateway or a Test/);
  assert.match(secure, /one connection at a time/);
});

test('runner: the timeout hint of a secure TCP gateway names TCP and the busy tunnel; the Test says the same', async () => {
  const knx = require('../src/knx');
  knx._setDeps({ KNXClient: () => FakeClient, publish: () => true, notify() {}, systemLog() {}, backoff: () => 60000 });
  const row = { id: 6, name: 'S', slug: 's', mode: 'tunnel_tcp', host: 'h', port: 3671, tunnel_password: 'x' };
  const r = new knx.KnxRunner(row, []);
  r.onFailure(new Error('Timed out waiting for the gateway to answer'));
  assert.match(r.status().hint, /TCP port 3671/);
  assert.match(r.status().hint, /secure tunnel may already be in use/);
  r.destroy();
  class Silent extends EventEmitter { Connect() {} Disconnect() { return Promise.resolve(); } }
  const t = await knx.testConnection({ ...row, tunnel_password: require('../src/secretCrypto').encrypt('pw') }, { ClientClass: Silent, timeoutMs: 40 });
  assert.equal(t.ok, false);
  assert.match(t.hint, /TCP port 3671/);
  assert.match(t.hint, /secure tunnel may already be in use/);
});

test('duplicate addresses across gateways', () => {
  const d = H.findDuplicateAddresses([
    { address: '1/0/1', gateway_id: 1, gateway_name: 'A' }, { address: '1/0/1', gateway_id: 2, gateway_name: 'B' },
    { address: '1/0/2', gateway_id: 1, gateway_name: 'A' }, { address: '1/0/2', gateway_id: 1, gateway_name: 'A' },
  ]);
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].gateways, ['A', 'B']);
});

// ---------------------------------------------------------------- ETS import

const sample = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'dev', 'knx', f), 'utf8');

test('ETS XML sample', () => {
  const r = parseEtsExport(sample('ets-groupaddresses.xml'));
  assert.equal(r.format, 'xml');
  assert.equal(r.entries.length, 9);
  assert.deepEqual(r.entries.find((e) => e.address === '2/0/1'), { address: '2/0/1', name: 'Temperature', dpt: '9.001', description: '' });
  assert.equal(r.entries.find((e) => e.address === '2/0/4').dpt, '16');
  assert.equal(r.entries.find((e) => e.address === '3/0/1').dpt, '13.010');
  assert.equal(r.entries.find((e) => e.address === '3/0/2').dpt, null);
  assert.equal(r.withoutDpt, 1);
});

test('ETS XML with child elements instead of attributes, a BOM and a DPT list', () => {
  const xml = '﻿<?xml version="1.0"?><root><GroupAddress><Name>Lamp</Name><Address>1/1/1</Address><DPTs>DPST-1-8 DPT-1</DPTs></GroupAddress><GroupAddress Name="Bad" Address="x/y/z" /></root>';
  const r = parseEtsExport(xml);
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].dpt, '1.008');
  assert.equal(r.skipped.length, 1);
});

test('ETS XML without group addresses is an error, not a crash', () => {
  assert.match(parseEtsExport('<a><b/></a>').error, /GroupAddress/);
});

test('ETS CSV (ETS5/6 layout, ; separated, quotes, BOM, group lines skipped)', () => {
  const r = parseEtsExport(sample('ets-groupaddresses.csv'));
  assert.equal(r.format, 'csv');
  assert.equal(r.entries.length, 6);
  assert.equal(r.entries[0].address, '1/0/1');
  assert.equal(r.entries[0].name, 'Ceiling light switch');
  assert.equal(r.entries[0].dpt, '1.001');
  assert.equal(r.entries.find((e) => e.address === '3/0/1').name, 'Meter total, "main" (kWh)');
  assert.equal(r.withoutDpt, 1);
  assert.equal(r.skipped.length, 0);
});

test('ETS CSV: simple header, comma / tab / semicolon, column order free, missing DPT column', () => {
  assert.equal(parseEtsExport(sample('ets-groupaddresses-simple.csv')).entries.length, 4);
  const tab = 'DPT\tAddress\tName\n9.001\t1/1/1\tTemp\n1.001\t1/1/2\tSwitch';
  assert.equal(detectSeparator(tab), '\t');
  const t = parseEtsExport(tab);
  assert.deepEqual(t.entries.map((e) => [e.address, e.name, e.dpt]), [['1/1/1', 'Temp', '9.001'], ['1/1/2', 'Switch', '1.001']]);
  const nodpt = parseEtsExport('Name;Address\nA;1/1/1\nB;1/1/2');
  assert.equal(nodpt.entries.length, 2);
  assert.equal(nodpt.withoutDpt, 2);
  assert.match(parseEtsCsv('foo;bar\n1;2').error, /group addresses/i);
  assert.match(parseEtsExport('   ').error, /empty/);
});

// ETS6's default export has no header row. Synthetic rows, shaped like the real thing.
const q = (cells, sep) => cells.map((c) => `"${c}"`).join(sep);
const HEADERLESS_11 = [
  ['Lights', '0/-/-', '', '', '', '', 'Auto'],
  ['Switch hall', '0/0/1', '', '', '', 'DPST-1-1', 'Auto'],
  ['Dim hall', '0/0/2', '', '', 'wall dimmer', 'DPST-5-1', 'Auto'],
  ['Temp, living', '0/1/3', '', '', '', 'DPST-9-1 DPT-9', 'Auto'],
  ['Spare', '0/1/4', '', '', '', '', 'Auto'],
  ['Sub line', '0/1/-', '', '', '', '', 'Auto'],
];
const HEADERLESS_31 = [
  ['Lights', '', '', '0/-/-', '', '', '', '', 'Auto'],
  ['Lights', 'Hall', '', '0/1/-', '', '', '', '', 'Auto'],
  ['Lights', 'Hall', 'Switch', '0/1/1', '', '', '', 'DPST-1-1', 'Auto'],
  ['Lights', 'Hall', 'Dim value', '0/1/2', '', '', '', 'DPST-5-1', 'Auto'],
  ['Lights', 'Hall', 'No type', '0/1/3', '', '', '', '', 'Auto'],
];

test('ETS CSV without a header row (ETS6 default, format 1/1): tab, ; and , separated, CRLF, quoted, BOM', () => {
  for (const [sep, bom] of [['\t', ''], [';', ''], [',', ''], ['\t', '\uFEFF']]) {
    const text = bom + HEADERLESS_11.map((r) => q(r, sep)).join('\r\n') + '\r\n';
    const r = parseEtsExport(text);
    assert.equal(r.error, undefined, JSON.stringify(sep));
    assert.deepEqual(r.entries.map((e) => [e.address, e.name, e.dpt]), [
      ['0/0/1', 'Switch hall', '1.001'], ['0/0/2', 'Dim hall', '5.001'], ['0/1/3', 'Temp, living', '9.001'], ['0/1/4', 'Spare', null],
    ], `separator ${JSON.stringify(sep)} bom ${!!bom}`);
    assert.equal(r.withoutDpt, 1);
    assert.equal(r.skipped.length, 0, 'the group lines 0/-/- and 0/1/- are no errors');
  }
});

test('ETS CSV without a header row, format 3/1 (Main; Middle; Sub; Address): the name is the sub group', () => {
  const r = parseEtsExport(HEADERLESS_31.map((x) => q(x, ';')).join('\n'));
  assert.deepEqual(r.entries.map((e) => [e.address, e.name, e.dpt]), [['0/1/1', 'Switch', '1.001'], ['0/1/2', 'Dim value', '5.001'], ['0/1/3', 'No type', null]]);
  assert.equal(r.withoutDpt, 1);
});

test('ETS CSV without a header row: nothing that looks like an address is an error that names both layouts', () => {
  assert.match(parseEtsExport('"a"\t"b"\n"c"\t"d"').error, /with or without a header row/);
});

test('ETS CSV: a repeated address keeps the last row; bad addresses are reported', () => {
  const r = parseEtsExport('Name,Address,DPT\nOld,1/1/1,1.001\nNew,1/1/1,1.002\nJunk,hello,1.001');
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].name, 'New');
  assert.equal(r.skipped.length, 1);
});

// ---------------------------------------------------------------- modules

test('KNX module: needs mqtt, off by default, beta, own route', () => {
  const m = modules.MODULES.find((x) => x.key === 'knx');
  assert.ok(m);
  assert.deepEqual(m.requires, ['mqtt']);
  assert.equal(m.defaultOn, false);
  assert.equal(m.beta, true);
  assert.deepEqual(m.routes, ['/knx']);
  assert.equal(modules.moduleForPath('/knx/1').key, 'knx');
  assert.equal(modules.moduleForPath('/knx/monitor.json').key, 'knx');
});

test('KNX on switches MQTT on; MQTT off switches KNX off', () => {
  const all = (v) => new Map(modules.MODULES.map((m) => [m.key, v]));
  const on = modules.applySwitch(all(false), 'knx', true);
  assert.equal(on.next.get('knx'), true);
  assert.equal(on.next.get('mqtt'), true);
  const off = modules.applySwitch(all(true), 'mqtt', false);
  assert.equal(off.next.get('knx'), false);
});

// ---------------------------------------------------------------- runner with a fake client

class FakeClient extends EventEmitter {
  constructor(opts) { super(); this.opts = opts; this.writes = []; this.reads = []; this.connected = false; FakeClient.last = this; }
  Connect() { this.connectCalled = true; }
  async Disconnect() { this.connected = false; }
  async write(ga, value, dpt) { this.writes.push({ ga, value, dpt }); }
  async read(ga) { this.reads.push(ga); }
  up() { this.connected = true; this.emit('connected'); }
}

function packet({ dst, type, data, src = '1.1.5', group = true }) {
  return { cEMIMessage: { dstAddress: dst, srcAddress: src, control: { addressType: group ? 1 : 0 }, npdu: { isGroupRead: type === 'read', isGroupWrite: type === 'write', isGroupResponse: type === 'response', dataValue: data } } };
}

function setup(addressRows, extra = {}) {
  const knx = require('../src/knx');
  const published = [];
  const notes = [];
  const logs = [];
  knx._setDeps({
    KNXClient: () => FakeClient,
    publish: (topic, payload, opts) => { published.push({ topic, payload, opts }); return true; },
    mqttConnected: () => true,
    notify: (gw, status, detail) => { notes.push({ gw, status, detail }); },
    systemLog: (m) => { logs.push(m); },
    connectTimeoutMs: 60000, offlineNotifyMs: 50, readsPerSecond: 1000, backoff: () => 60000,
    ...extra,
  });
  const row = { id: 1, name: 'Villa', slug: 'villa', mode: 'tunnel_udp', host: '127.0.0.1', port: 3671, enabled: 1, updated_at: 'x' };
  const runner = new knx.KnxRunner(row, addressRows);
  return { knx, runner, published, notes, logs };
}

const A = (address, dpt, direction = 'read', extra = {}) => ({ address, dpt, direction, name: address, read_on_start: 0, custom_topic: null, ...extra });
const lastPub = (published, topic) => [...published].reverse().find((p) => p.topic === topic);

test('runner: connects, publishes status, decodes a write and publishes it retained and plain', () => {
  const { runner, published } = setup([A('2/0/1', '9.001'), A('1/0/1', '1.001'), A('3/0/1', '9.001', 'write')]);
  runner.start();
  assert.equal(lastPub(published, 'loxsuite/knx/villa/status').payload, 'offline');
  FakeClient.last.up();
  assert.equal(lastPub(published, 'loxsuite/knx/villa/status').payload, 'online');
  assert.equal(lastPub(published, 'loxsuite/knx/villa/status').opts.retain, true);
  FakeClient.last.emit('indication', packet({ dst: '2/0/1', type: 'write', data: Buffer.from([0x0c, 0x33]) }), false);
  FakeClient.last.emit('indication', packet({ dst: '1/0/1', type: 'response', data: Buffer.from([1]) }), false);
  assert.equal(lastPub(published, 'loxsuite/knx/villa/2/0/1').payload, '21.5');
  assert.equal(lastPub(published, 'loxsuite/knx/villa/2/0/1').opts.retain, true);
  assert.equal(lastPub(published, 'loxsuite/knx/villa/1/0/1').payload, '1');
  // direction "write": the value is not published
  FakeClient.last.emit('indication', packet({ dst: '3/0/1', type: 'write', data: Buffer.from([0x0c, 0x33]) }), false);
  assert.equal(lastPub(published, 'loxsuite/knx/villa/3/0/1'), undefined);
  runner.destroy();
});

test('runner: unknown addresses and group reads only reach the bus monitor, raw hex', () => {
  const { runner, published } = setup([A('2/0/1', '9.001')]);
  runner.start();
  FakeClient.last.up();
  const before = published.length;
  FakeClient.last.emit('indication', packet({ dst: '9/9/9', type: 'write', data: Buffer.from([0xab, 0xcd]) }), false);
  FakeClient.last.emit('indication', packet({ dst: '2/0/1', type: 'read', data: null }), false);
  FakeClient.last.emit('indication', packet({ dst: '1.1.1', type: 'write', data: Buffer.from([1]), group: false }), false); // individual: ignored
  assert.equal(published.length, before);
  const t = runner.ring.toArray();
  assert.equal(t.length, 2);
  assert.equal(t[0].raw, 'abcd');
  assert.equal(t[0].known, false);
  assert.equal(t[0].value, null);
  assert.equal(t[1].type, 'read');
  runner.destroy();
});

test('runner: our own telegram (echoed) counts as tx and updates the value', () => {
  const { runner, published } = setup([A('2/0/1', '9.001', 'both')]);
  runner.start();
  FakeClient.last.up();
  FakeClient.last.emit('indication', packet({ dst: '2/0/1', type: 'write', data: Buffer.from([0x0c, 0x33]) }), true);
  assert.equal(runner.status().tx, 1);
  assert.equal(runner.status().rx, 0);
  assert.equal(lastPub(published, 'loxsuite/knx/villa/2/0/1').payload, '21.5');
  runner.destroy();
});

test('runner: /set writes for write/both; refuses and logs for read-only, bad payload, no DPT and offline', async () => {
  const { runner, logs } = setup([A('1/0/1', '1.001', 'write'), A('2/0/1', '9.001', 'read'), A('3/0/1', null, 'both'), A('4/0/1', '9.001', 'both')]);
  runner.start();
  const c = FakeClient.last;
  await runner.handleSet('4/0/1', '21'); // offline
  assert.equal(c.writes.length, 0);
  c.up();
  await runner.handleSet('1/0/1', '1');
  await runner.handleSet('4/0/1', '{"value": 22.5}');
  assert.deepEqual(c.writes, [{ ga: '1/0/1', value: true, dpt: '1.001' }, { ga: '4/0/1', value: 22.5, dpt: '9.001' }]);
  await runner.handleSet('2/0/1', '20'); // read-only
  await runner.handleSet('3/0/1', '1'); // no DPT
  await runner.handleSet('4/0/1', 'nonsense'); // bad value
  assert.equal(c.writes.length, 2);
  assert.equal(runner.status().refused, 4);
  assert.ok(logs.some((l) => /2\/0\/1/.test(l) && /direction/.test(l)));
  runner.destroy();
});

test('runner: refused messages are logged once per reason category, never keyed by the payload, and the key map is bounded', async () => {
  const { runner, logs } = setup([A('4/0/1', '9.001', 'both')], { writesPerSecond: 100000 });
  runner.start();
  FakeClient.last.up();
  for (let i = 0; i < 50; i += 1) await runner.handleSet('4/0/1', `junk-${i}-${'x'.repeat(500)}`);
  assert.equal(runner.status().refused, 50);
  assert.equal(logs.length, 1, 'one system log line for 50 different bad payloads');
  assert.ok(logs[0].length < 400, 'the payload is truncated in the message');
  assert.equal(runner.refusedLogged.size, 1);
  assert.ok([...runner.refusedLogged.keys()].every((k) => !/junk/.test(k)), 'the key holds no payload text');
  assert.ok(runner.logLines.every((l) => !l.reason || l.reason.length < 200));
  // bounded: many addresses with a refusal each
  const rows = [];
  for (let i = 1; i <= 300; i += 1) rows.push(A(`7/0/${i}`, '9.001', 'read'));
  runner.setAddresses(rows);
  for (let i = 1; i <= 300; i += 1) await runner.handleSet(`7/0/${i}`, '1');
  assert.ok(runner.refusedLogged.size <= 200);
  runner.destroy();
});

test('runner: more than 20 /set per second are dropped and counted, not written', async () => {
  const { runner, logs } = setup([A('4/0/1', '9.001', 'both')]);
  runner.start();
  FakeClient.last.up();
  for (let i = 0; i < 60; i += 1) await runner.handleSet('4/0/1', String(i % 30));
  assert.equal(FakeClient.last.writes.length, 20);
  assert.equal(runner.status().dropped, 40);
  assert.equal(logs.filter((l) => /dropped/.test(l)).length, 1, 'logged once');
  runner.destroy();
});

test('runner: a flood of /read makes one pending read per address and the queue is capped at 500', async () => {
  const rows = [];
  for (let i = 1; i <= 700; i += 1) rows.push(A(`8/${Math.floor(i / 200)}/${i % 200 + 1}`, '9.001', 'read'));
  const { runner } = setup(rows, { readsPerSecond: 0.1 });
  runner.start();
  FakeClient.last.up();
  const addresses = [...runner.addresses.keys()];
  for (let i = 0; i < 20; i += 1) runner.handleRead(addresses[0]); // the same address again and again
  assert.ok(runner.status().pendingReads <= 1);
  for (const a of addresses) runner.handleRead(a);
  assert.equal(runner.status().pendingReads, 500);
  assert.ok(runner.status().dropped > 0);
  assert.equal(runner.status().dropped, 200, '500 wait, the rest of the 699 other addresses is dropped');
  runner.destroy();
});

test('runner: retained /set messages are ignored, live ones reach the runner', async () => {
  const { knx, runner } = setup([A('1/0/1', '1.001', 'write')]);
  knx._runners.set(1, runner);
  knx._rebuildRouteIndex();
  runner.start();
  FakeClient.last.up();
  knx.handleMqttMessage('loxsuite/knx/villa/1/0/1/set', Buffer.from('1'), { retain: true });
  knx.handleMqttMessage('loxsuite/knx/villa/1/0/1/set', Buffer.from('1'), { retain: false });
  knx.handleMqttMessage('loxsuite/knx/villa/9/9/9/set', Buffer.from('1'), { retain: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(FakeClient.last.writes.length, 1);
  knx._runners.clear();
  knx._rebuildRouteIndex();
  runner.destroy();
});

test('runner: custom topic is used for the value and for /set', async () => {
  const { knx, runner, published } = setup([A('1/0/1', '1.001', 'both', { custom_topic: 'home/living/light' })]);
  knx._runners.set(1, runner);
  knx._rebuildRouteIndex();
  runner.start();
  FakeClient.last.up();
  FakeClient.last.emit('indication', packet({ dst: '1/0/1', type: 'write', data: Buffer.from([1]) }), false);
  assert.equal(lastPub(published, 'home/living/light').payload, '1');
  knx.handleMqttMessage('home/living/light/set', Buffer.from('0'), {});
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(FakeClient.last.writes, [{ ga: '1/0/1', value: false, dpt: '1.001' }]);
  knx._runners.clear();
  knx._rebuildRouteIndex();
  runner.destroy();
});

test('runner: read on start asks only addresses that want it and have a DPT, paced one by one', async () => {
  const rows = [];
  for (let i = 1; i <= 25; i += 1) rows.push(A(`5/0/${i}`, '9.001', 'read', { read_on_start: 1 }));
  rows.push(A('6/0/1', '9.001', 'read', { read_on_start: 0 }));
  rows.push(A('6/0/2', null, 'read', { read_on_start: 1 }));
  const { runner } = setup(rows);
  const timers = [];
  runner.readQueue.setTimer = (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; };
  runner.readQueue.clearTimer = () => {};
  runner.start();
  FakeClient.last.up();
  assert.equal(FakeClient.last.reads.length, 1); // the first at once, the rest one per tick
  while (timers.length) timers.shift().fn();
  await new Promise((r) => setImmediate(r));
  assert.equal(FakeClient.last.reads.length, 25);
  assert.ok(!FakeClient.last.reads.includes('6/0/1'));
  assert.ok(!FakeClient.last.reads.includes('6/0/2'));
  runner.destroy();
});

test('runner: the default read pace is 10 per second', () => {
  const knx = require('../src/knx');
  knx._setDeps(null);
  const r = new knx.KnxRunner({ id: 9, name: 'X', slug: 'x', mode: 'tunnel_udp', host: 'h', port: 3671 }, []);
  assert.equal(r.readQueue.intervalMs, 100);
  r.destroy();
});

test('runner: a /read sends a GroupValueRead (only with a DPT, only online)', async () => {
  const { runner } = setup([A('2/0/1', '9.001'), A('3/0/1', null)]);
  runner.start();
  runner.handleRead('2/0/1'); // offline: refused
  FakeClient.last.up();
  runner.handleRead('2/0/1');
  runner.handleRead('3/0/1');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(FakeClient.last.reads, ['2/0/1']);
  runner.destroy();
});

test('runner: error -> offline, retry with backoff, tunnels-full hint, notification after the offline limit and on recovery', async () => {
  const backoffs = [];
  const { runner, published, notes } = setup([A('2/0/1', '9.001')], { backoff: (n) => { backoffs.push(n); return 60000; }, offlineNotifyMs: 20 });
  runner.start();
  FakeClient.last.up();
  assert.equal(runner.status().state, 'online');
  FakeClient.last.emit('error', new Error('E_NO_MORE_CONNECTIONS'));
  assert.equal(runner.status().state, 'offline');
  assert.match(runner.status().hint, /tunnels/i);
  assert.equal(lastPub(published, 'loxsuite/knx/villa/status').payload, 'offline');
  assert.deepEqual(backoffs, [0]);
  assert.ok(runner.status().nextRetryAt);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(notes.map((n) => n.status), ['ok', 'failing']); // 'ok' of the first connect, then the outage
  assert.equal(notes[1].gw.name, 'Villa');
  runner.connect(); // the retry
  FakeClient.last.up();
  await new Promise((r) => setImmediate(r));
  assert.equal(notes[2].status, 'ok');
  assert.equal(runner.status().attempt, 0);
  runner.destroy();
});

test('runner: a short outage raises no notification', async () => {
  const { runner, notes } = setup([A('2/0/1', '9.001')], { offlineNotifyMs: 80 });
  runner.start();
  FakeClient.last.up();
  FakeClient.last.emit('error', new Error('boom'));
  runner.connect();
  FakeClient.last.up();
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(notes.every((n) => n.status === 'ok'), 'no failing message for a short outage');
  runner.destroy();
});

test('runner: every successful connect sends ok, also for a rebuilt runner that never saw the outage', async () => {
  // The recovery message must not depend on state in the runner (lost when the row is saved or after a restart):
  // checkKnxGatewayStatus compares with the state kept in the notification rule.
  const a = setup([A('2/0/1', '9.001')]);
  a.runner.start();
  FakeClient.last.up();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(a.notes.map((n) => n.status), ['ok']);
  a.runner.destroy();
  const b = setup([A('2/0/1', '9.001')]); // a new runner for the same gateway
  b.runner.start();
  FakeClient.last.up();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(b.notes.map((n) => n.status), ['ok']);
  b.runner.destroy();
});

test('runner: status() has the address the tunnel assigned (physAddr of the client), only while online', () => {
  const { runner } = setup([A('2/0/1', '9.001')]);
  runner.start();
  assert.equal(runner.status().assignedAddress, null);
  FakeClient.last.physAddr = { toString: () => '1.1.254' };
  assert.equal(runner.status().assignedAddress, null, 'not online yet');
  FakeClient.last.up();
  assert.equal(runner.status().assignedAddress, '1.1.254');
  FakeClient.last.physAddr = '';
  assert.equal(runner.status().assignedAddress, null);
  runner.destroy();
});

test('runner: destroy with clearRetained empties the retained value topics of its addresses (not for a plain destroy)', () => {
  const rows = [A('2/0/1', '9.001'), A('2/0/2', '9.001', 'both', { custom_topic: 'loxsuite/knx/own/t' }), A('2/0/3', '9.001', 'write')];
  const a = setup(rows);
  a.runner.start();
  a.runner.destroy({ offline: true });
  assert.ok(!a.published.some((p) => p.payload === '' && p.topic !== 'loxsuite/knx/villa/status'), 'a shutdown keeps the values');
  const b = setup(rows);
  b.runner.start();
  b.runner.destroy({ offline: true, clearRetained: true });
  const cleared = b.published.filter((p) => p.payload === '' && p.opts.retain).map((p) => p.topic).sort();
  assert.deepEqual(cleared, ['loxsuite/knx/own/t', 'loxsuite/knx/villa/2/0/1'], 'only addresses that publish values');
  assert.equal(lastPub(b.published, 'loxsuite/knx/villa/status').payload, 'offline');
});

test('runner: changed addresses clear the retained topic of the old one and move the value to the new topic', () => {
  const { runner, published } = setup([A('2/0/1', '9.001'), A('2/0/2', '9.001')]);
  runner.start();
  FakeClient.last.up();
  FakeClient.last.emit('indication', packet({ dst: '2/0/1', type: 'write', data: Buffer.from([0x0c, 0x33]) }), false);
  runner.setAddresses([A('2/0/2', '9.001'), A('2/0/1', '9.001', 'read', { custom_topic: 'home/t' })]);
  assert.equal(lastPub(published, 'loxsuite/knx/villa/2/0/1').payload, ''); // old topic emptied
  assert.equal(lastPub(published, 'home/t').payload, '21.5'); // the value follows to the new topic
  runner.destroy();
});

test('client options per mode; secure only over TCP/routing', () => {
  const { buildClientOptions } = require('../src/knx');
  const dec = (s) => String(s).replace(/^enc:/, '');
  const udp = buildClientOptions({ mode: 'tunnel_udp', host: '10.0.0.5', port: 3671 }, { decryptFn: dec });
  assert.equal(udp.hostProtocol, 'TunnelUDP');
  assert.equal(udp.autoReconnect, false);
  assert.equal(udp.isSecureKNXEnabled, false);
  const tcp = buildClientOptions({ mode: 'tunnel_tcp', host: '10.0.0.5', port: 3671, tunnel_password: 'enc:pw', tunnel_user_id: 'enc:3', physical_address: '1.1.250' }, { decryptFn: dec });
  assert.equal(tcp.hostProtocol, 'TunnelTCP');
  assert.equal(tcp.isSecureKNXEnabled, true);
  assert.equal(tcp.secureTunnelConfig.tunnelUserPassword, 'pw');
  assert.equal(tcp.secureTunnelConfig.tunnelUserId, 3);
  const ring = buildClientOptions({ mode: 'tunnel_tcp', host: 'h', port: 3671, keyring: 'enc:<Keyring/>', keyring_password: 'enc:kp' }, { decryptFn: dec });
  assert.equal(ring.secureTunnelConfig.knxkeys_password, 'kp');
  assert.equal(ring.secureTunnelConfig.knxkeys_buffer.toString(), '<Keyring/>');
  const routing = buildClientOptions({ mode: 'routing', host: '', port: 3671, physical_address: '1.1.250' }, { decryptFn: dec });
  assert.equal(routing.hostProtocol, 'Multicast');
  assert.equal(routing.ipAddr, '224.0.23.12');
  assert.equal(routing.physAddr, '1.1.250');
});

test('status() and the runner log never contain secrets', () => {
  const knx = require('../src/knx');
  knx._setDeps({ KNXClient: () => FakeClient, publish: () => true, notify() {}, systemLog() {} });
  const r = new knx.KnxRunner({ id: 5, name: 'S', slug: 's', mode: 'tunnel_tcp', host: 'h', port: 3671, tunnel_password: 'SECRET-PW', keyring: 'SECRET-KEYRING', keyring_password: 'SECRET-KP' }, []);
  const json = JSON.stringify(r.status()) + JSON.stringify(r.logLines);
  assert.ok(!/SECRET/.test(json));
  assert.equal(r.status().secure, true);
  r.destroy();
});

test.after(() => { require('../src/knx')._setDeps(null); });

// ---------------------------------------------------------------- connection test (the Test button)

class FakeTestClient extends EventEmitter {
  constructor(options) { super(); this.options = options; this.disconnects = 0; FakeTestClient.instances.push(this); }
  Connect() { FakeTestClient.onConnect(this); }
  Disconnect() { this.disconnects += 1; return Promise.resolve(); }
}
FakeTestClient.instances = [];
FakeTestClient.onConnect = () => {};
const resetFake = (onConnect) => { FakeTestClient.instances = []; FakeTestClient.onConnect = onConnect; };
const ROW = { mode: 'tunnel_udp', host: '10.9.9.9', port: 3671 };

test('connect test: success returns ok and ms, and closes the client again', async () => {
  const knx = require('../src/knx');
  resetFake((c) => setImmediate(() => c.emit('connected')));
  const r = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 1000 });
  assert.equal(r.ok, true);
  assert.equal(typeof r.ms, 'number');
  assert.equal(FakeTestClient.instances.length, 1);
  assert.equal(FakeTestClient.instances[0].disconnects, 1);
  assert.equal(FakeTestClient.instances[0].listenerCount('connected'), 0, 'listeners removed');
  assert.equal(knx._testsRunning.size, 0, 'the host:port is free again');
  assert.equal(knx._runners.size, 0, 'no runner was started');
  assert.equal(FakeTestClient.instances[0].options.hostProtocol, 'TunnelUDP');
});

test('connect test: an error gives message and hint, and still cleans up', async () => {
  const knx = require('../src/knx');
  resetFake((c) => setImmediate(() => c.emit('error', new Error('connect ECONNREFUSED 10.9.9.9:3671'))));
  const r = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 1000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'No KNXnet/IP gateway answered at this address.');
  assert.ok(!/ECONNREFUSED|10\.9\.9\.9/.test(JSON.stringify(r)), 'no raw socket error');
  assert.ok(r.hint);
  assert.equal(FakeTestClient.instances[0].disconnects, 1);
  assert.equal(knx._testsRunning.size, 0);
});

test('connect test: a client that throws on Connect() is an error too', async () => {
  const knx = require('../src/knx');
  resetFake(() => { throw new Error('socket exploded'); });
  const r = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 1000 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'No KNXnet/IP gateway answered at this address.');
  assert.equal(FakeTestClient.instances[0].disconnects, 1);
});

test('connect test: a gateway that never answers times out, with a hint, and the client is closed', async () => {
  const knx = require('../src/knx');
  resetFake(() => {});
  const r = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 60 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'No KNXnet/IP gateway answered at this address.');
  assert.ok(r.hint);
  assert.equal(FakeTestClient.instances[0].disconnects, 1);
  assert.equal(knx._testsRunning.size, 0);
});

test('connect test: a Disconnect that never finishes does not hang the test', async () => {
  const knx = require('../src/knx');
  resetFake((c) => setImmediate(() => c.emit('connected')));
  class Stuck extends FakeTestClient { Disconnect() { this.disconnects += 1; return new Promise(() => {}); } }
  const t0 = Date.now();
  const r = await knx.testConnection(ROW, { ClientClass: Stuck, timeoutMs: 1000, closeMs: 50 });
  assert.equal(r.ok, true);
  assert.ok(Date.now() - t0 < 1500);
});

test('connect test: only one test at a time in the whole app, also for another host', async () => {
  const knx = require('../src/knx');
  resetFake(() => {});
  const first = knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 2000 });
  const second = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 2000 });
  assert.equal(second.ok, false);
  assert.equal(second.busy, true);
  assert.match(second.error, /test is already running/);
  assert.equal(FakeTestClient.instances.length, 1, 'the refused test never created a client');
  const other = await knx.testConnection({ ...ROW, host: '10.9.9.10' }, { ClientClass: FakeTestClient, timeoutMs: 2000 });
  assert.equal(other.busy, true, 'another host is refused too');
  assert.equal(FakeTestClient.instances.length, 1);
  FakeTestClient.instances[0].emit('connected');
  assert.equal((await first).ok, true);
  // after it finished, the same host:port can be tested again
  resetFake((c) => setImmediate(() => c.emit('connected')));
  assert.equal((await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 1000 })).ok, true);
});

test('connect test: bad secrets in the row come back as an error, not a throw', async () => {
  const knx = require('../src/knx');
  resetFake(() => {});
  const r = await knx.testConnection({ ...ROW, mode: 'tunnel_tcp', tunnel_password: 'not-encrypted-at-all' }, { ClientClass: FakeTestClient, timeoutMs: 100 });
  assert.equal(r.ok, false);
  assert.ok(r.error);
  assert.equal(knx._testsRunning.size, 0);
});

test('connect test: KNX-specific errors keep their message and hint (tunnels full, connection type, secure)', async () => {
  const knx = require('../src/knx');
  for (const [msg, hint] of [['Invalid Connection Type', /ETS/], ['E_NO_MORE_CONNECTIONS', /tunnels/i], ['Secure session status: authentication failed', /secure session/i]]) {
    resetFake((c) => setImmediate(() => c.emit('error', new Error(msg))));
    const r = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 1000 });
    assert.equal(r.ok, false);
    assert.equal(r.error, msg);
    assert.match(r.hint, hint);
  }
});

// ---------------------------------------------------------------- keyring tunnels (0.69.3)

// Synthetic keyring: made-up addresses, passwords and hashes, only the shape of an ETS .knxkeys file.
const KEYRING = `<?xml version="1.0" encoding="utf-8"?>
<Keyring Project="Test" xmlns="http://knx.org/xml/keyring/1">
  <Backbone MulticastAddress="224.0.23.12" Latency="1000" Key="FAKE=" />
  <Interface IndividualAddress="1.1.255" Type="Tunneling" Host="1.1.0" UserID="2" Password="SECRET-ONE" Authentication="SECRET-AUTH" />
  <Interface Type='Tunneling' Password='SECRET-TWO' IndividualAddress='1.1.254' Host='1.1.0'
      UserID='3'></Interface>
  <Interface IndividualAddress="1.1.253" Type="USB" Host="1.1.0" UserID="9" />
  <Interface IndividualAddress="1.1.252" Type="Tunneling" Host="1.1.0" />
  <GroupAddresses><Group Address="1/0/1" Key="FAKE=" /></GroupAddresses>
</Keyring>`;

test('keyringTunnels: tunnels only, any attribute order and quotes, never a password', () => {
  const tunnels = H.keyringTunnels(KEYRING);
  assert.deepEqual(tunnels, [
    { address: '1.1.255', userId: 2 },
    { address: '1.1.254', userId: 3 },
    { address: '1.1.252', userId: null },
  ]);
  assert.ok(!/SECRET|FAKE/.test(JSON.stringify(tunnels)));
  assert.deepEqual(H.keyringTunnels(''), []);
  assert.deepEqual(H.keyringTunnels(null), []);
  assert.deepEqual(H.keyringTunnels('<Keyring></Keyring>'), []);
  assert.equal(H.describeTunnels(tunnels), '1.1.255 (user 2), 1.1.254 (user 3), 1.1.252');
});

test('client options: a typed tunnel user ID is passed on with a keyring', () => {
  const { buildClientOptions } = require('../src/knx');
  const dec = (s) => String(s).replace(/^enc:/, '');
  const base = { mode: 'tunnel_tcp', host: 'h', port: 3671, keyring: 'enc:<Keyring/>', keyring_password: 'enc:kp', physical_address: '1.1.254' };
  const withId = buildClientOptions({ ...base, tunnel_user_id: 'enc:2' }, { decryptFn: dec });
  assert.equal(withId.secureTunnelConfig.tunnelUserId, 2);
  assert.equal(withId.secureTunnelConfig.tunnelInterfaceIndividualAddress, '1.1.254');
  assert.equal(withId.secureTunnelConfig.knxkeys_password, 'kp');
  const without = buildClientOptions(base, { decryptFn: dec });
  assert.ok(!('tunnelUserId' in without.secureTunnelConfig), 'the keyring supplies its own');
  const junk = buildClientOptions({ ...base, tunnel_user_id: 'enc:abc' }, { decryptFn: dec });
  assert.ok(!('tunnelUserId' in junk.secureTunnelConfig));
});

test('explainError: the missing tunnel user ID of knxultimate names the keyring\'s tunnels', () => {
  const err = new Error('KNX/IP Secure requires tunnelUserId when a keyring is provided but the keyring lacks the interface user ID.');
  const withList = H.explainError(err, { mode: 'tunnel_tcp', secure: true, address: '1.1.254', tunnels: [{ address: '1.1.255', userId: 2 }] });
  assert.equal(withList.hint, 'The keyring has no tunnel 1.1.254. Tunnels in this keyring: 1.1.255 (user 2). Choose one of those as the individual address, or enter the tunnel user ID.');
  assert.match(H.explainError(err, { tunnels: [] }).hint, /no tunnels/);
  assert.match(H.explainError(err, {}).hint, /enter the tunnel user ID/); // keyring unreadable: still guidance
});

test('connect test: the missing tunnel user ID comes back with the tunnels of the stored keyring', async () => {
  const knx = require('../src/knx');
  const { encrypt } = require('../src/secretCrypto');
  resetFake((c) => setImmediate(() => c.emit('error', new Error('KNX/IP Secure requires tunnelUserId when a keyring is provided but the keyring lacks the interface user ID.'))));
  const row = { mode: 'tunnel_tcp', host: '10.9.9.9', port: 3671, physical_address: '1.1.250', keyring: encrypt(KEYRING), keyring_password: encrypt('kp') };
  const r = await knx.testConnection(row, { ClientClass: FakeTestClient, timeoutMs: 1000 });
  assert.equal(r.ok, false);
  assert.match(r.hint, /no tunnel 1\.1\.250\. Tunnels in this keyring: 1\.1\.255 \(user 2\), 1\.1\.254 \(user 3\), 1\.1\.252\./);
  assert.ok(!/SECRET/.test(JSON.stringify(r)));
  assert.equal(FakeTestClient.instances[0].options.secureTunnelConfig.tunnelInterfaceIndividualAddress, '1.1.250');
});
