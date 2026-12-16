// CSRF middleware: the global check exempts JSON and multipart bodies; the multipart routes (backup restore,
// KNX uploads) check the token themselves after multer with verifyMultipartCsrf, which has no exemption.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verifyCsrfToken, verifyMultipartCsrf } = require('../src/middleware/csrf');

function run(mw, { method = 'POST', contentType = 'multipart/form-data; boundary=x', body, session } = {}) {
  const req = { method, body, session, is: (type) => (contentType && contentType.startsWith(type) ? type : false) };
  const out = { nextCalled: false, status: null, text: null };
  const res = { status(code) { out.status = code; return this; }, send(text) { out.text = text; return this; } };
  mw(req, res, () => { out.nextCalled = true; });
  return out;
}

test('verifyMultipartCsrf: only the session token in req.body._csrf passes', () => {
  const session = { csrfToken: 'tok' };
  assert.equal(run(verifyMultipartCsrf, { body: { _csrf: 'tok' }, session }).nextCalled, true);
  for (const body of [{ _csrf: 'other' }, {}, undefined, { _csrf: ['tok'] }, { _csrf: '' }]) {
    const r = run(verifyMultipartCsrf, { body, session });
    assert.equal(r.nextCalled, false, JSON.stringify(body));
    assert.equal(r.status, 403);
    assert.match(r.text, /CSRF/);
  }
});

test('verifyMultipartCsrf: no session token (or no session) never matches, not even an empty field', () => {
  assert.equal(run(verifyMultipartCsrf, { body: { _csrf: 'x' }, session: {} }).status, 403);
  assert.equal(run(verifyMultipartCsrf, { body: {}, session: {} }).status, 403);
  assert.equal(run(verifyMultipartCsrf, { body: { _csrf: 'x' }, session: undefined }).status, 403);
});

test('verifyMultipartCsrf: no content-type exemption (unlike the global check, which skips multipart and JSON)', () => {
  const session = { csrfToken: 'tok' };
  for (const contentType of ['multipart/form-data; boundary=x', 'application/json', 'application/x-www-form-urlencoded']) {
    assert.equal(run(verifyMultipartCsrf, { contentType, body: {}, session }).status, 403, contentType);
  }
  // the global middleware still lets multipart through untouched: that is why the routes check again after multer
  assert.equal(run(verifyCsrfToken, { contentType: 'multipart/form-data; boundary=x', body: {}, session }).nextCalled, true);
  assert.equal(run(verifyCsrfToken, { contentType: 'application/x-www-form-urlencoded', body: {}, session }).status, 403);
});
