// An eye button inside every password field: shows what you typed, and hides it again. One script for
// the whole app (loaded from partials/foot.ejs) instead of markup per form, so new password fields get it
// without any work. The field goes back to hidden when its form is submitted, so a browser never stores
// a password as plain text. data-no-reveal on a field (or around it) opts out.
(function () {
  var D = window.LS_I18N || {};
  var T_SHOW = D['Show password'] || 'Show password';
  var T_HIDE = D['Hide password'] || 'Hide password';
  var SVG = '<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var EYE = SVG + '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = SVG + '<path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 8 10 8a17.6 17.6 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M17.94 17.94A10.1 10.1 0 0 1 12 20c-6.5 0-10-8-10-8a17.7 17.7 0 0 1 4.06-5.94"/><path d="M2 2l20 20"/></svg>';

  // A field that fills its row keeps doing so inside the wrapper; a narrow one stays narrow.
  function fillsRow(input) {
    var parent = input.parentElement;
    if (input.offsetWidth && parent && parent.clientWidth) return input.offsetWidth / parent.clientWidth > 0.9;
    return /%$/.test(input.style.width || '');
  }

  function setVisible(input, btn, visible) {
    input.type = visible ? 'text' : 'password';
    btn.innerHTML = visible ? EYE_OFF : EYE;
    btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
    btn.setAttribute('aria-label', visible ? T_HIDE : T_SHOW);
    btn.title = visible ? T_HIDE : T_SHOW;
  }

  function enhance(input) {
    if (input.dataset.pwReveal || input.closest('[data-no-reveal]')) return;
    input.dataset.pwReveal = '1';
    var wrap = document.createElement('span');
    wrap.className = 'pw-reveal' + (fillsRow(input) ? ' pw-reveal-block' : '');
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-reveal-btn';
    wrap.appendChild(btn);
    setVisible(input, btn, false);
    btn.addEventListener('click', function () {
      setVisible(input, btn, input.type === 'password');
      input.focus({ preventScroll: true });
    });
    if (input.form) input.form.addEventListener('submit', function () { setVisible(input, btn, false); });
  }

  function scan(root) {
    if (root.matches && root.matches('input[type="password"]')) enhance(root);
    if (root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll('input[type="password"]'), enhance);
  }

  function start() {
    scan(document);
    // Fields that scripts add later (fold-outs, dialogs).
    new MutationObserver(function (records) {
      records.forEach(function (r) { Array.prototype.forEach.call(r.addedNodes, function (n) { if (n.nodeType === 1) scan(n); }); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
