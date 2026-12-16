// Connection test of a KNX gateway, shared by the add panel and the table's Test action (knx.ejs,
// knx-tabulator.js) and the settings page (knx-gateway-settings.ejs). Posts to POST /knx/test or
// POST /knx/:id/test (JSON, so no CSRF form token is needed, see middleware/csrf.js). Stored secrets
// never come to the browser: for a stored gateway an empty secret field simply stays empty and the
// server falls back to what is stored. Result line in the same style as the Miniserver test.
var KnxTest = (function () {
  var OK = '<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  var BAD = '<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // data = { ok, ms } | { ok, message } (already connected) | { ok:false, error, hint }
  function render(data) {
    if (data && data.ok && data.message) {
      return '<div style="display:flex; align-items:center; gap:0.4rem; color:var(--accent);">' + OK + '<strong style="color:var(--text);">Gateway</strong><span>' + esc(data.message) + '</span></div>';
    }
    if (data && data.ok) {
      return '<div style="display:flex; align-items:center; gap:0.4rem; color:var(--accent);">' + OK + '<strong style="color:var(--text);">Gateway</strong><span>' + esc(data.ms) + ' ms</span></div>';
    }
    var html = '<div style="display:flex; align-items:center; gap:0.4rem; color:var(--danger);">' + BAD + '<strong style="color:var(--text);">Gateway</strong><span>' + esc((data && data.error) || 'failed') + '</span></div>';
    if (data && data.hint) html += '<p class="hint" style="margin:0.3rem 0 0;">' + esc(data.hint) + '</p>';
    return html;
  }

  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
  }

  // The form values as JSON (the keyring file is read here and sent as text).
  function formValues(form) {
    var fd = new FormData(form);
    var out = {};
    fd.forEach(function (v, k) { if (typeof v === 'string') out[k] = v; });
    out.enabled = form.querySelector('[name=enabled]') && form.querySelector('[name=enabled]').checked ? '1' : '';
    out.clear_secrets = form.querySelector('[name=clear_secrets]') && form.querySelector('[name=clear_secrets]').checked ? '1' : '';
    var file = form.querySelector('input[type=file][name=keyring]');
    if (!file || !file.files || !file.files[0]) return Promise.resolve(out);
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () { out.keyring_text = String(reader.result || ''); out.keyring_name = file.files[0].name; resolve(out); };
      reader.onerror = function () { resolve(out); };
      reader.readAsText(file.files[0]);
    });
  }

  // opts: { form, id (stored gateway, optional), resultEl, btn }
  function run(opts) {
    var el = opts.resultEl;
    if (opts.btn) opts.btn.disabled = true;
    el.innerHTML = '<p class="hint" style="margin:0;">Testing&hellip;</p>';
    return formValues(opts.form).then(function (body) {
      if (opts.id) body.id = opts.id;
      return post('/knx/test', body);
    }).then(function (data) { el.innerHTML = render(data); })
      .catch(function () { el.innerHTML = '<p class="hint" style="margin:0; color:var(--danger);">Test failed to run.</p>'; })
      .then(function () { if (opts.btn) opts.btn.disabled = false; });
  }

  return { render: render, post: post, run: run, esc: esc };
})();
