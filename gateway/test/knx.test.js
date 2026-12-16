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
  assert.deepEqual(H.validateCustomTopic(' home/a/b '), { ok: true, topic: 'home/a/b' });
  for (const bad of ['home/#', 'home/+/x', '$SYS/x', '/home', 'home/', 'a//b', 'home/x/set', 'home/x/read', 'a b']) assert.equal(H.validateCustomTopic(bad).ok, false, bad);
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
  assert.match(parseEtsCsv('foo;bar\n1;2').error, /address column/i);
  assert.match(parseEtsExport('   ').error, /empty/);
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
  assert.equal(notes.length, 1);
  assert.equal(notes[0].status, 'failing');
  assert.equal(notes[0].gw.name, 'Villa');
  runner.connect(); // the retry
  FakeClient.last.up();
  await new Promise((r) => setImmediate(r));
  assert.equal(notes[1].status, 'ok');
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
  assert.equal(notes.length, 0);
  runner.destroy();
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
  assert.match(r.error, /ECONNREFUSED/);
  assert.match(r.hint, /refused the connection/);
  assert.equal(FakeTestClient.instances[0].disconnects, 1);
  assert.equal(knx._testsRunning.size, 0);
});

test('connect test: a client that throws on Connect() is an error too', async () => {
  const knx = require('../src/knx');
  resetFake(() => { throw new Error('socket exploded'); });
  const r = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 1000 });
  assert.equal(r.ok, false);
  assert.match(r.error, /socket exploded/);
  assert.equal(FakeTestClient.instances[0].disconnects, 1);
});

test('connect test: a gateway that never answers times out, with a hint, and the client is closed', async () => {
  const knx = require('../src/knx');
  resetFake(() => {});
  const r = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 60 });
  assert.equal(r.ok, false);
  assert.match(r.error, /Timed out/);
  assert.match(r.hint, /did not answer/);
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

test('connect test: a second test of the same host:port is refused while one runs; another host is fine', async () => {
  const knx = require('../src/knx');
  resetFake(() => {});
  const first = knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 2000 });
  const second = await knx.testConnection(ROW, { ClientClass: FakeTestClient, timeoutMs: 2000 });
  assert.equal(second.ok, false);
  assert.equal(second.busy, true);
  assert.equal(FakeTestClient.instances.length, 1, 'the refused test never created a client');
  const other = knx.testConnection({ ...ROW, host: '10.9.9.10' }, { ClientClass: FakeTestClient, timeoutMs: 2000 });
  assert.equal(FakeTestClient.instances.length, 2);
  FakeTestClient.instances[1].emit('connected');
  assert.equal((await other).ok, true);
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
