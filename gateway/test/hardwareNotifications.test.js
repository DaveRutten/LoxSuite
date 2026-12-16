// Loxone hardware notifications are bundled per poll per Miniserver: a Loxone update changes the
// firmware of many devices at once (seen 2026-12-16: ~19 separate alerts within 4 s), and one
// failing Tree Extension takes every device behind it offline in the same poll. One device → the
// usual single notification; several → one summary that lists them.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { initTestDb, db } = require('./helpers/testDb');

let notifications;
let hardware;
before(async () => {
  await initTestDb();
  notifications = require('../src/notifications');
  hardware = require('../src/loxoneHardware');
});
after(async () => { await db.close(); });

const ms = { id: 1, name: 'Miniserver Villa' };
const dev = (name, extra = {}) => ({ deviceKey: `key-${name}`, name, type: 'Tree device', version: '17.4.0.1', online: true, ...extra });

test('hardwareTransitions groups one poll\'s changes per kind and skips devices seen for the first time', () => {
  const previous = new Map([
    ['key-A', { device_key: 'key-A', version: '17.3.0.1', online: 1, batt_weak: 0, bat_too_weak_for_update: 0 }],
    ['key-B', { device_key: 'key-B', version: '17.3.0.1', online: 1, batt_weak: 0, bat_too_weak_for_update: 0 }],
    ['key-C', { device_key: 'key-C', version: '17.4.0.1', online: 1, batt_weak: 0, bat_too_weak_for_update: 0 }],
    ['key-D', { device_key: 'key-D', version: '17.4.0.1', online: 0, batt_weak: 0, bat_too_weak_for_update: 0 }],
    ['key-E', { device_key: 'key-E', version: '17.4.0.1', online: null, batt_weak: 0, bat_too_weak_for_update: 0 }],
  ]);
  const items = [
    dev('A'), dev('B'),
    dev('C', { online: false, battWeak: true }),
    dev('D', { online: true }),
    dev('E', { online: false }), // null before: this category never reports Online
    dev('New', { version: '1.0' }),
  ];
  const t = hardware.hardwareTransitions(items, previous);
  assert.deepEqual(t.firmware.map((c) => [c.item.name, c.previousVersion]), [['A', '17.3.0.1'], ['B', '17.3.0.1']]);
  assert.deepEqual(t.batteryWeak.map((i) => i.name), ['C']);
  assert.deepEqual(t.offline.map((i) => i.name), ['C']);
  assert.deepEqual(t.online.map((i) => i.name), ['D']);
});

test('hardwareTransitions treats the Audioserver\'s two version notations as the same firmware', () => {
  const previous = new Map([['key-AS', { device_key: 'key-AS', version: 'MINISERVER V 17.2.08.11 504F94A0 | ~API:2.0~', online: null }]]);
  const t = hardware.hardwareTransitions([dev('AS', { version: '17.02.08.11', online: null })], previous);
  assert.equal(t.firmware.length, 0);
});

test('deviceFirmwareEvent: one device keeps the single notification', () => {
  const ev = notifications.deviceFirmwareEvent(ms, [{ item: dev('Kitchen'), previousVersion: '17.3.0.1' }], 'info');
  assert.equal(ev.title, 'Kitchen: firmware changed');
  assert.equal(ev.message, '"Kitchen" on "Miniserver Villa" firmware changed from 17.3.0.1 to 17.4.0.1.');
  assert.equal(ev.sourceRef, 'key-Kitchen');
  assert.equal(ev.sourceLabel, 'Kitchen');
});

test('deviceFirmwareEvent: several devices become one summary with the list, sorted by name', () => {
  const changes = [
    { item: dev('Living room', { version: '17.4.0.1' }), previousVersion: '17.3.0.1' },
    { item: dev('Attic', { version: '17.4.0.1' }), previousVersion: '17.3.0.2' },
    { item: dev('Bathroom', { version: '17.4.0.1' }), previousVersion: '17.3.0.1' },
  ];
  const ev = notifications.deviceFirmwareEvent(ms, changes, 'warning');
  assert.equal(ev.title, 'Miniserver Villa: 3 devices have new firmware');
  assert.equal(ev.message, '3 devices on "Miniserver Villa" have new firmware.');
  assert.equal(ev.severity, 'warning');
  assert.equal(ev.sourceRef, null, 'no single device to link to: the link opens the Miniserver\'s hardware list');
  assert.equal(ev.sourceLabel, 'Miniserver Villa');
  const field = (label) => ev.fields.find((f) => f.label === label)?.value;
  assert.equal(field('Device'), '3 devices');
  assert.equal(field('Previous version'), '17.3.0.1, 17.3.0.2');
  assert.equal(field('New version'), '17.4.0.1');
  assert.equal(field('Devices'), 'Attic: 17.3.0.2 → 17.4.0.1\nBathroom: 17.3.0.1 → 17.4.0.1\nLiving room: 17.3.0.1 → 17.4.0.1');
});

test('deviceFirmwareEvent: a very long list is cut off with a count of the rest', () => {
  const changes = Array.from({ length: 35 }, (_, i) => ({ item: dev(`D${String(i).padStart(2, '0')}`), previousVersion: '1' }));
  const lines = notifications.deviceFirmwareEvent(ms, changes, 'info').fields.find((f) => f.label === 'Devices').value.split('\n');
  assert.equal(lines.length, 31);
  assert.equal(lines[30], '… and 5 more');
});

test('deviceStatusEvent: single device unchanged, several become one summary per direction', () => {
  const one = notifications.deviceStatusEvent(ms, [dev('Garden sensor')], false, 'critical');
  assert.equal(one.title, 'Garden sensor: offline');
  assert.equal(one.severity, 'critical');
  assert.equal(one.sourceRef, 'key-Garden sensor');

  const off = notifications.deviceStatusEvent(ms, [dev('B', { place: 'Hall' }), dev('A')], false, 'warning');
  assert.equal(off.title, 'Miniserver Villa: 2 devices offline');
  assert.equal(off.message, '2 devices on "Miniserver Villa" are now offline.');
  assert.equal(off.severity, 'warning');
  assert.equal(off.sourceRef, null);
  assert.equal(off.fields.find((f) => f.label === 'Devices').value, 'A\nB (Hall)');

  const on = notifications.deviceStatusEvent(ms, [dev('A'), dev('B')], true, 'critical');
  assert.equal(on.title, 'Miniserver Villa: 2 devices back online');
  assert.equal(on.severity, 'info', 'coming back online is always info');
});

test('checkDeviceFirmwareChanged records one event for a whole poll, and nothing for none', async () => {
  const now = new Date().toISOString();
  await db.prepare("INSERT INTO notification_rules (name, trigger_type, config, enabled, created_at) VALUES ('fw', 'device_firmware_changed', '{}', 1, ?)").run(now);
  const count = async () => Number((await db.prepare("SELECT COUNT(*) AS n FROM notification_events WHERE event_type = 'device_firmware_changed'").get()).n);

  await notifications.checkDeviceFirmwareChanged(ms, []);
  assert.equal(await count(), 0);

  const changes = Array.from({ length: 19 }, (_, i) => ({ item: dev(`D${i}`), previousVersion: '17.3.0.1' }));
  await notifications.checkDeviceFirmwareChanged(ms, changes);
  assert.equal(await count(), 1);
  const ev = await db.prepare("SELECT title, source_ref FROM notification_events WHERE event_type = 'device_firmware_changed'").get();
  assert.equal(ev.title, 'Miniserver Villa: 19 devices have new firmware');
  assert.equal(ev.source_ref, null);
});

test('checkDeviceOffline records one event per direction per poll', async () => {
  const now = new Date().toISOString();
  await db.prepare("INSERT INTO notification_rules (name, trigger_type, config, enabled, created_at) VALUES ('st', 'device_offline', '{}', 1, ?)").run(now);
  const titles = async () => (await db.prepare("SELECT title FROM notification_events WHERE event_type = 'device_offline' ORDER BY id").all()).map((r) => r.title);

  await notifications.checkDeviceOffline(ms, [dev('A'), dev('B'), dev('C')], false);
  await notifications.checkDeviceOffline(ms, [], true);
  await notifications.checkDeviceOffline(ms, [dev('D')], true);
  assert.deepEqual(await titles(), ['Miniserver Villa: 3 devices offline', 'D: online']);
});
