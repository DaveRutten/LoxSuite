// Design system behaviour (no dependencies, loaded with defer from partials/head.ejs).
//  1. Snackbar: the saved / error line a route renders from ?saved= / ?error= is shown as a snackbar in an
//     aria-live region. Without JS the line simply stays where it is. window.lsSnackbar.show() for scripts.
//  2. Dialog: form[data-confirm] and button[data-confirm] ask in one shared <dialog> (partials/ds/dialog.ejs).
//     The text is set with textContent, never as HTML. Without <dialog> support it falls back to confirm().
//     window.lsDialog.confirm() for scripts.
(function () {
  'use strict';

  var T = function (s) { return typeof window.lsT === 'function' ? window.lsT(s) : s; };
  var dialogEl = null;

  function labels() {
    var d = document.getElementById('ds-dialog');
    var ds = (d && d.dataset) || {};
    return { confirm: ds.labelConfirm || T('Confirm'), cancel: ds.labelCancel || T('Cancel'), close: ds.labelClose || T('Close') };
  }

  // ---- Snackbar --------------------------------------------------------------------------------------

  var region = null;
  function getRegion() {
    if (region) return region;
    region = document.createElement('div');
    region.className = 'ds-snackbar-region';
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'false');
    document.body.appendChild(region);
    return region;
  }

  // opts: { text, nodes (already built, e.g. a cloned line), tone: success|danger|warning|info,
  //         actionLabel, onAction, sticky }. Success hides itself after 5 s; the others stay until closed.
  function showSnackbar(opts) {
    opts = opts || {};
    var tone = opts.tone || 'info';
    var el = document.createElement('div');
    el.className = 'ds-snackbar ds-snackbar-' + tone;
    if (tone === 'danger' || tone === 'warning') el.setAttribute('role', 'alert');
    var text = document.createElement('span');
    text.className = 'ds-snackbar-text';
    if (opts.nodes) { Array.prototype.forEach.call(opts.nodes, function (n) { text.appendChild(n); }); } else text.textContent = T(opts.text || '');
    el.appendChild(text);
    var timer = null;
    function close() { if (timer) clearTimeout(timer); if (el.parentNode) el.parentNode.removeChild(el); }
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      var act = document.createElement('button');
      act.type = 'button';
      act.textContent = opts.actionLabel;
      act.addEventListener('click', function () { close(); opts.onAction(); });
      el.appendChild(act);
    }
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'ds-snackbar-close';
    x.setAttribute('aria-label', labels().close);
    x.textContent = '×';
    x.addEventListener('click', close);
    el.appendChild(x);
    getRegion().appendChild(el);
    if (tone === 'success' && !opts.sticky) timer = setTimeout(close, 5000);
    return { close: close, element: el };
  }
  window.lsSnackbar = { show: showSnackbar };

  // Takes over the message line a page rendered after a redirect (?saved=, ?error=, ?changed=, ?wiped=).
  // Success: <p class="hint" style="color: var(--success)"> (or .ds-flash-success), error: <p class="error">
  // (or .ds-flash-danger), direct children of <main>. The original stays in the DOM but is hidden.
  function takeOver() {
    // .ds-flash is always a result message (also when a route renders it straight after a POST, without a
    // redirect); the legacy p.error / p.hint lines only count after a ?saved=-style redirect, because the
    // same markup is also used for standing explanations.
    var redirected = /[?&](saved|error|changed|wiped)(=|&|$)/.test(location.search);
    var main = document.querySelector('main');
    if (!main) return;
    var found = [];
    Array.prototype.forEach.call(main.children, function (c) {
      var tone = null;
      if (c.classList.contains('ds-flash')) tone = c.classList.contains('ds-flash-danger') ? 'danger' : 'success';
      else if (!redirected) return;
      else if (c.tagName === 'P' && c.classList.contains('error')) tone = 'danger';
      else if (c.tagName === 'P' && c.classList.contains('hint') && /--success/.test(c.getAttribute('style') || '')) tone = 'success';
      if (tone && (c.textContent || '').replace(/\s+/g, '')) found.push({ el: c, tone: tone });
    });
    if (!found.length) return;
    // a moment after load, so assistive technology already knows the live region
    setTimeout(function () {
      found.forEach(function (f) {
        var clone = f.el.cloneNode(true);
        f.el.classList.add('ds-taken');
        showSnackbar({ nodes: Array.prototype.slice.call(clone.childNodes), tone: f.tone });
      });
    }, 150);
  }

  // ---- Dialog ----------------------------------------------------------------------------------------

  function buildDialog() {
    var d = document.createElement('dialog');
    d.id = 'ds-dialog';
    d.className = 'ds-dialog';
    d.setAttribute('aria-labelledby', 'ds-dialog-text');
    d.innerHTML = '<p class="ds-dialog-text" id="ds-dialog-text"></p><div class="ds-dialog-actions">'
      + '<button type="button" class="ds-btn ds-btn-neutral ds-btn-text btn-soft" data-ds-cancel></button>'
      + '<button type="button" class="ds-btn ds-btn-delete ds-btn-filled" data-ds-ok></button></div>';
    document.body.appendChild(d);
    return d;
  }

  // opts: { text, confirmLabel, role: 'delete' (default) | 'add' | 'change' | 'neutral', onConfirm }
  function confirmDialog(opts) {
    opts = opts || {};
    var text = T(opts.text || '');
    if (!window.HTMLDialogElement || typeof HTMLDialogElement.prototype.showModal !== 'function') {
      if (window.confirm(text) && opts.onConfirm) opts.onConfirm();
      return;
    }
    var d = dialogEl || document.getElementById('ds-dialog') || buildDialog();
    dialogEl = d;
    var lab = labels();
    var ok = d.querySelector('[data-ds-ok]');
    var cancel = d.querySelector('[data-ds-cancel]');
    d.querySelector('.ds-dialog-text').textContent = text;
    ok.textContent = opts.confirmLabel || lab.confirm;
    cancel.textContent = lab.cancel;
    var role = opts.role || 'delete';
    ok.className = 'ds-btn ds-btn-' + role + ' ds-btn-filled ' + ({ delete: 'danger', add: 'primary', change: 'btn-edit', neutral: 'btn-soft' }[role] || 'danger');
    function done(confirmed) {
      ok.onclick = cancel.onclick = null;
      d.onclose = null;
      if (d.open) d.close();
      if (confirmed && opts.onConfirm) opts.onConfirm();
    }
    ok.onclick = function () { done(true); };
    cancel.onclick = function () { done(false); };
    d.onclose = function () { done(false); };   // Escape
    d.onclick = function (e) { if (e.target === d) done(false); };   // click on the backdrop
    d.showModal();
    cancel.focus();   // the safe choice is the default
  }
  window.lsDialog = { confirm: confirmDialog };

  function proceedForm(form, submitter) {
    if (form.hasAttribute('data-ajax-delete')) {
      // same contract as foot.ejs had: fire the request, let the page clean up its own row
      var params = new URLSearchParams();
      new FormData(form).forEach(function (value, key) { params.append(key, value); });
      fetch(form.action, { method: 'POST', body: params }).catch(function () {});
      document.dispatchEvent(new CustomEvent('lox:ajax-delete', { detail: { form: form } }));
      return;
    }
    form.__dsOk = true;
    if (typeof form.requestSubmit === 'function') {
      try { form.requestSubmit(submitter || undefined); return; } catch (err) { /* submitter not in this form */ }
    }
    form.submit();
  }

  function roleOf(el) {
    if (!el) return 'delete';
    var c = el.className || '';
    if (/\b(primary|ds-btn-add)\b/.test(c)) return 'add';
    if (/\b(btn-edit|ds-btn-change)\b/.test(c)) return 'change';
    if (/\b(btn-soft|ds-btn-neutral)\b/.test(c)) return 'neutral';
    return 'delete';
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.hasAttribute || !form.hasAttribute('data-confirm')) return;
    if (form.__dsOk) { form.__dsOk = false; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    var submitter = e.submitter || null;
    confirmDialog({ text: form.getAttribute('data-confirm'), role: roleOf(submitter), onConfirm: function () { proceedForm(form, submitter); } });
  }, true);

  // a button (or link) with its own data-confirm; a form's own submit button is left to the form rule above
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('button[data-confirm], a[data-confirm]') : null;
    if (!el || el.disabled) return;
    if (el.__dsOk) { el.__dsOk = false; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    confirmDialog({ text: el.getAttribute('data-confirm'), role: roleOf(el), onConfirm: function () { el.__dsOk = true; el.click(); } });
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', takeOver);
  else takeOver();
})();
