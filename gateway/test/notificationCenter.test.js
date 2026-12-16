// The bell's "✓ Read" versus "Clear": read moves the user's watermark (badge to 0) but leaves the
// notifications in the popover list, marked as no longer new; clear removes them from the list.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { initTestDb } = require('./helpers/testDb');

let db;
let server;
let base;
let userId;

async function addEvent(title) {
  return db.insertReturningId(
    'INSERT INTO notification_events (event_type, severity, title, message, source_id, source_label, source_ref, rule_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ['system_test', 'info', title, 'msg', null, null, null, null, new Date().toISOString()],
  );
}
const post = (path, body = {}) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
const unreadCount = () => fetch(base + '/notifications/unread-count').then((r) => r.json()).then((d) => d.count);

before(async () => {
  db = await initTestDb();
  const roleId = await db.insertReturningId('INSERT INTO access_roles (name, is_admin) VALUES (?, ?)', ['nc-test-role', 0]);
  userId = await db.insertReturningId("INSERT INTO users (username, role_id, auth_provider) VALUES (?, ?, 'local')", ['nc-test', roleId]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: userId }; next(); });
  app.use('/notifications', require('../src/routes/notificationCenter'));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.closeAllConnections(); // fetch keeps connections alive, close() would wait for them
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.close();
});

test('recent notifications carry unread; "✓ Read" clears it but keeps them in the list', async () => {
  const { loadRecentNotifications } = require('../src/routes/notificationCenter');
  const a = await addEvent('first');
  const b = await addEvent('second');

  let list = await loadRecentNotifications(userId);
  assert.deepEqual(list.filter((n) => [a, b].includes(n.id)).map((n) => n.unread), [true, true]);
  assert.equal(await unreadCount(), 2);

  assert.deepEqual(await post('/notifications/mark-read'), { ok: true });
  assert.equal(await unreadCount(), 0);
  list = await loadRecentNotifications(userId);
  const mine = list.filter((n) => [a, b].includes(n.id));
  assert.equal(mine.length, 2, 'read notifications stay in the list');
  assert.ok(mine.every((n) => n.unread === false));

  // a newer one is new again, the older ones stay read
  const c = await addEvent('third');
  list = await loadRecentNotifications(userId);
  assert.equal(list.find((n) => n.id === c).unread, true);
  assert.equal(list.find((n) => n.id === a).unread, false);
  assert.equal(await unreadCount(), 1);
});

test('"✓ Read" with upTo: only what was seen counts as read, never back, never past the newest', async () => {
  const { loadRecentNotifications } = require('../src/routes/notificationCenter');
  await post('/notifications/mark-read'); // start from "all read"
  const seen = await addEvent('seen in the list');
  const arrivedSince = await addEvent('arrived while the list was open');
  assert.deepEqual(await post('/notifications/mark-read', { upTo: seen }), { ok: true });
  let list = await loadRecentNotifications(userId);
  assert.equal(list.find((n) => n.id === seen).unread, false);
  assert.equal(list.find((n) => n.id === arrivedSince).unread, true, 'not shown yet, so still new');
  assert.equal(await unreadCount(), 1);

  await post('/notifications/mark-read', { upTo: seen - 1 }); // an older list: no step back
  assert.equal(await unreadCount(), 1);
  await post('/notifications/mark-read', { upTo: arrivedSince + 1000 }); // past the newest: ignored
  list = await loadRecentNotifications(userId);
  assert.equal(list.find((n) => n.id === arrivedSince).unread, true);
  await post('/notifications/mark-read', { upTo: arrivedSince });
  assert.equal(await unreadCount(), 0);
});

test('"Clear" removes every notification from the list', async () => {
  const { loadRecentNotifications } = require('../src/routes/notificationCenter');
  await addEvent('fourth');
  assert.ok((await loadRecentNotifications(userId)).length > 0);
  assert.deepEqual(await post('/notifications/dismiss-all'), { ok: true });
  assert.equal((await loadRecentNotifications(userId)).length, 0);
  assert.equal(await unreadCount(), 0);
});

test('the popover partial marks unread items and the footer has Read and Clear', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const items = fs.readFileSync(path.join(__dirname, '../src/views/partials/notification-center-items.ejs'), 'utf8');
  assert.match(items, /notification-center-item-unread/);
  const head = fs.readFileSync(path.join(__dirname, '../src/views/partials/head.ejs'), 'utf8');
  assert.match(head, /id="notification-center-mark-read"/);
  assert.match(head, /id="notification-center-dismiss-all"/);
});
