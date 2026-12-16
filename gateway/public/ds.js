// Design system behaviour (no dependencies, loaded with defer from partials/head.ejs).
//  1. Snackbar: the saved / error line a route renders from ?saved= / ?error= is shown as a snackbar in an
//     aria-live region. Without JS the line simply stays where it is. window.lsSnackbar.show() for scripts.
//  2. Dialog: form[data-confirm] and button[data-confirm] ask in one shared <dialog> (partials/ds/dialog.ejs).
//     The text is set with textContent, never as HTML. Without <dialog> support it falls back to confirm().
//     window.lsDialog.confirm() for scripts.
//  3. Theme: the Light / Dark / System preference (account menu control and the sidebar #theme-toggle). One stored
//     value, localStorage 'theme': 'light' or 'dark'; no key = System (follow the OS). window.lsTheme for scripts.
// The colour of the dialog's OK button follows the trigger: red only for a destructive trigger. The role map
// (role -> legacy class) is NOT kept here: src/ds.js ROLES is the only copy, handed over by partials/ds/dialog.ejs
// in data-roles on the <dialog>.
(function () {
  'use strict';

  // Role of a trigger from its class list. The ds-btn-<role> class that button() emits wins; a legacy class
  // (primary, btn-edit, danger ...) is the fallback for hand-written buttons. An unknown trigger is NEUTRAL, never
  // delete: a red OK button must mean "destructive", so it needs positive evidence. map = { roles, aliases }.
  function roleFromClasses(className, map) {
    var classes = String(className || '').split(/\s+/);
    var roles = (map && map.roles) || {};
    var aliases = (map && map.aliases) || {};
    var i;
    for (i = 0; i < classes.length; i++) {
      var m = /^ds-btn-(\w+)$/.exec(classes[i]);
      if (m && Object.prototype.hasOwnProperty.call(roles, m[1])) return m[1];
    }
    for (i = 0; i < classes.length; i++) {
      if (Object.prototype.hasOwnProperty.call(aliases, classes[i])) return aliases[classes[i]];
      for (var role in roles) if (Object.prototype.hasOwnProperty.call(roles, role) && roles[role] === classes[i]) return role;
    }
    return 'neutral';
  }

  // Not in a browser (the unit test requires this file): export the pure part only.
  if (typeof document === 'undefined') {
    if (typeof module === 'object' && module.exports) module.exports = { roleFromClasses: roleFromClasses };
    return;
  }

  // Marks that JS runs, so the file picker (ds.css section 13) may hide the native input. head.ejs sets the same class
  // before first paint; this line covers a page that does not use head.ejs.
  document.documentElement.classList.add('ds-js');

  // File picker: show the chosen file name (or "{n} files") in the span next to the button. One delegated listener
  // for every picker on the page; the texts come from data attributes the server already translated.
  function updateFileName(input) {
    var box = input.closest ? input.closest('.ds-file') : null;
    var out = box && box.querySelector('.ds-file-name');
    if (!out) return;
    var n = input.files ? input.files.length : 0;
    out.textContent = n === 0 ? (out.getAttribute('data-empty') || '') : n === 1 ? input.files[0].name : (out.getAttribute('data-many') || '{n}').replace('{n}', n);
    out.classList.toggle('ds-file-has', n > 0);
  }
  document.addEventListener('change', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('ds-file-input')) updateFileName(e.target);
  });
  // form.reset() clears the files without a change event; look again once the reset has happened
  document.addEventListener('reset', function (e) {
    var inputs = e.target && e.target.querySelectorAll ? e.target.querySelectorAll('.ds-file-input') : [];
    setTimeout(function () { for (var i = 0; i < inputs.length; i++) updateFileName(inputs[i]); }, 0);
  });

  // ---- Theme -------------------------------------------------------------------------------------------
  // The preference is localStorage 'theme' ('light' | 'dark'; absent = System), applied before first paint by
  // head.ejs and changed here. Every control that shows it (the segmented control in the account menu, any
  // [data-theme-control] group such as the one on the style guide) is a group of radios named by the page; they are
  // kept in sync from the one stored value, so the sidebar toggle and the controls can never disagree. System removes
  // the data-theme attribute, so style.css's prefers-color-scheme rules apply and follow the OS live.
  var THEME_KEY = 'theme';
  var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function storedTheme() {
    try { var v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch (err) { return 'system'; }
  }
  // what is shown right now: the explicit choice, or the OS preference for System
  function effectiveTheme() {
    var a = document.documentElement.getAttribute('data-theme');
    return a === 'light' || a === 'dark' ? a : (darkQuery && darkQuery.matches ? 'dark' : 'light');
  }
  function paintTheme(mode) {
    if (mode === 'light' || mode === 'dark') document.documentElement.setAttribute('data-theme', mode);
    else document.documentElement.removeAttribute('data-theme');
    var radios = document.querySelectorAll('[data-theme-control] input[type="radio"]');
    for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === mode;
    document.dispatchEvent(new CustomEvent('lox:themechange', { detail: { mode: mode, theme: effectiveTheme() } }));
  }
  function setTheme(mode) {
    if (mode !== 'light' && mode !== 'dark') mode = 'system';
    try { if (mode === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, mode); } catch (err) { /* blocked storage: applies to this page only */ }
    paintTheme(mode);
  }
  window.lsTheme = { get: storedTheme, effective: effectiveTheme, set: setTheme };
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.type === 'radio' && t.closest && t.closest('[data-theme-control]') && t.checked) setTheme(t.value);
  });
  // another tab changed it
  window.addEventListener('storage', function (e) { if (e.key === THEME_KEY || e.key === null) paintTheme(storedTheme()); });
  // the OS switched (System mode): the CSS already follows; tell the page so anything that shows the theme can update
  if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', function () { if (storedTheme() === 'system') paintTheme('system'); });
  // initial state of the controls (the markup renders System as checked)
  function initThemeControls() { var mode = storedTheme(); var radios = document.querySelectorAll('[data-theme-control] input[type="radio"]'); for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === mode; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initThemeControls); else initThemeControls();

  var T = function (s) { return typeof window.lsT === 'function' ? window.lsT(s) : s; };
  var dialogEl = null;

  function roleMap() {
    var d = document.getElementById('ds-dialog');
    try { return JSON.parse((d && d.getAttribute('data-roles')) || '{}'); } catch (err) { return {}; }
  }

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
    // iterate a COPY: appendChild moves a node out of a live NodeList, which would make forEach skip every second one
    if (opts.nodes) { Array.prototype.slice.call(opts.nodes).forEach(function (n) { text.appendChild(n); }); } else text.textContent = T(opts.text || '');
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
  // Migrated pages render <p class="ds-flash ds-flash-success"> or <p class="ds-flash ds-flash-danger">, direct
  // children of <main>. The original stays in the server-rendered HTML (no JS: it just stays visible); this only adds
  // the ds-taken class, which hides it once the snackbar shows the same text. ds-flash-info and ds-flash-warning are
  // standing messages, not results, so they are never taken over.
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
      if (c.classList.contains('ds-flash')) {
        if (c.classList.contains('ds-flash-danger')) tone = 'danger';
        else if (c.classList.contains('ds-flash-success')) tone = 'success';
      } else if (!redirected) return;
      // Fallback for pages that are not migrated to .ds-flash yet: they mark success with an inline colour and an
      // error with p.error. Remove these two branches when the last such page is migrated.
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

  // opts: { text, translated, confirmLabel, role: 'neutral' (default) | 'add' | 'change' | 'delete' | 'test', onConfirm }
  // text from a script is English and goes through T(); text that a view already translated (a data-confirm
  // attribute) is passed with translated: true so it is not translated a second time.
  function confirmDialog(opts) {
    opts = opts || {};
    var text = opts.translated ? String(opts.text || '') : T(opts.text || '');
    var d = dialogEl || document.getElementById('ds-dialog');
    // head.ejs renders the dialog on every page, so no copy of its markup is kept here; without it (or without
    // <dialog> support) the native confirm is the fallback.
    if (!d || !window.HTMLDialogElement || typeof HTMLDialogElement.prototype.showModal !== 'function') {
      if (window.confirm(text) && opts.onConfirm) opts.onConfirm();
      return;
    }
    dialogEl = d;
    var lab = labels();
    var ok = d.querySelector('[data-ds-ok]');
    var cancel = d.querySelector('[data-ds-cancel]');
    d.querySelector('.ds-dialog-text').textContent = text;
    ok.textContent = opts.confirmLabel || lab.confirm;
    cancel.textContent = lab.cancel;
    var roles = roleMap().roles || {};
    var role = Object.prototype.hasOwnProperty.call(roles, opts.role) ? opts.role : 'neutral';
    ok.className = 'ds-btn ds-btn-' + role + ' ds-btn-filled ' + (roles[role] || '');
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
    return el ? roleFromClasses(el.className, roleMap()) : 'neutral';
  }

  // The trigger of a form: the button that submitted it, or (a script called form.submit()/requestSubmit() without
  // one) the form's own submit button. Unknown stays neutral.
  function formTrigger(form, submitter) {
    return submitter || form.querySelector('button[type="submit"], button:not([type]), input[type="submit"]');
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.hasAttribute || !form.hasAttribute('data-confirm')) return;
    if (form.__dsOk) { form.__dsOk = false; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    var submitter = e.submitter || null;
    confirmDialog({ text: form.getAttribute('data-confirm'), translated: true, role: roleOf(formTrigger(form, submitter)), onConfirm: function () { proceedForm(form, submitter); } });
  }, true);

  // a button (or link) with its own data-confirm; a form's own submit button is left to the form rule above
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('button[data-confirm], a[data-confirm]') : null;
    if (!el || el.disabled) return;
    if (el.__dsOk) { el.__dsOk = false; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    confirmDialog({ text: el.getAttribute('data-confirm'), translated: true, role: roleOf(el), onConfirm: function () { el.__dsOk = true; el.click(); } });
  }, true);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', takeOver);
  else takeOver();
})();
