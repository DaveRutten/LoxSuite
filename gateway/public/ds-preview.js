// Colour preview page (Administration > Style guide > Colour preview, views/admin-styleguide-preview.ejs).
// The editor sets one colour at a time as a CSS custom property on the light or dark PANEL
// (element.style.setProperty on .ds-theme-preview), never on <html>, so the real page chrome is not touched. The
// panels redeclare the palette (ds.css section 10), so a property set on the panel is what every component inside it
// resolves against. Nothing is sent to the server. The edits are kept in this browser's localStorage so a reload
// keeps them; "Reset" removes them. No dependencies. Texts come from data-texts on #cp (already translated).
(function () {
  'use strict';
  var root = document.getElementById('cp');
  if (!root) return;

  var KEY = 'lox.ds.colourPreview.v1';
  var THEMES = ['light', 'dark'];
  var texts = {};
  try { texts = JSON.parse(root.getAttribute('data-texts') || '{}'); } catch (e) { texts = {}; }
  var panels = { light: document.getElementById('cp-panel-light'), dark: document.getElementById('cp-panel-dark') };
  var inputs = Array.prototype.slice.call(root.querySelectorAll('[data-cp-token]'));
  var cssBox = document.getElementById('cp-css');
  var editing = 'light';

  // Tokens whose hover / soft tint follows the colour, so a new brand colour does not leave green tints behind.
  // soft = the colour mixed into the surface; hover = the colour pushed towards black (light) or white (dark).
  var DERIVED = {
    '--accent': [['--accent-soft', 'soft'], ['--accent-hover', 'hover']],
    '--success': [['--success-soft', 'soft']],
    '--warning': [['--warning-soft', 'soft']],
    '--danger': [['--danger-soft', 'soft']],
    '--ds-info': [['--ds-info-soft', 'soft']],
    '--purple': [['--purple-soft', 'soft']]
  };

  // ---- colour helpers ---------------------------------------------------------------------------------

  var canvasCtx = null;
  // Any CSS colour (hex, rgb(), color-mix()) to #rrggbb, through a 1x1 canvas; null when it can not be parsed.
  function toHex(css) {
    if (!css) return null;
    if (/^#[0-9a-f]{6}$/i.test(css)) return css.toLowerCase();
    if (!canvasCtx) { var c = document.createElement('canvas'); c.width = c.height = 1; canvasCtx = c.getContext('2d'); }
    if (!canvasCtx) return null;
    canvasCtx.clearRect(0, 0, 1, 1);
    canvasCtx.fillStyle = '#fe01fe';   // sentinel: an unparsable value leaves it unchanged
    canvasCtx.fillStyle = css;
    if (canvasCtx.fillStyle === '#fe01fe') return null;
    canvasCtx.fillRect(0, 0, 1, 1);
    var d = canvasCtx.getImageData(0, 0, 1, 1).data;
    return '#' + [d[0], d[1], d[2]].map(function (n) { return (n < 16 ? '0' : '') + n.toString(16); }).join('');
  }
  function rgb(hex) { return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]; }
  // a mixed with b: t = share of a (0..1)
  function mix(a, b, t) {
    var x = rgb(a), y = rgb(b);
    return '#' + [0, 1, 2].map(function (i) { var n = Math.round(x[i] * t + y[i] * (1 - t)); return (n < 16 ? '0' : '') + n.toString(16); }).join('');
  }
  function computed(theme, prop) { return getComputedStyle(panels[theme]).getPropertyValue(prop).trim(); }

  // ---- state: { light: { '--accent': '#rrggbb' }, dark: { ... } } ----------------------------------------

  var state = { light: {}, dark: {} };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) THEMES.forEach(function (th) {
      Object.keys(saved[th] || {}).forEach(function (tok) {
        if (/^--[a-z0-9-]+$/.test(tok) && /^#[0-9a-f]{6}$/i.test(saved[th][tok])) state[th][tok] = saved[th][tok].toLowerCase();
      });
    });
  } catch (e) { /* unreadable or blocked storage: start clean */ }
  function persist() {
    try {
      if (!Object.keys(state.light).length && !Object.keys(state.dark).length) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) { /* storage full or blocked: the edits just do not survive a reload */ }
  }

  // The properties to put on a panel for a theme: the edited ones plus their derived tints.
  // Derived values are worked out against the surface the panel really has (edited or not).
  function declarations(theme) {
    var out = {};
    var edits = state[theme];
    var surface = edits['--surface'] || toHex(computed(theme, '--surface')) || '#ffffff';
    Object.keys(edits).forEach(function (tok) {
      out[tok] = edits[tok];
      (DERIVED[tok] || []).forEach(function (d) {
        out[d[0]] = d[1] === 'soft' ? mix(edits[tok], surface, theme === 'dark' ? 0.14 : 0.15) : mix(edits[tok], theme === 'dark' ? '#ffffff' : '#000000', theme === 'dark' ? 0.81 : 0.83);
      });
    });
    return out;
  }

  var applied = { light: [], dark: [] };   // what is set on a panel now, to remove what is no longer wanted
  function applyPanel(theme) {
    var el = panels[theme];
    if (!el) return;
    var decl = declarations(theme);
    applied[theme].forEach(function (p) { if (!(p in decl)) el.style.removeProperty(p); });
    Object.keys(decl).forEach(function (p) { el.style.setProperty(p, decl[p]); });
    applied[theme] = Object.keys(decl);
  }

  // ---- the editor ------------------------------------------------------------------------------------

  // Show the value of every token for the theme being edited. The input being dragged is left alone, or the
  // colour picker would jump; the others are read back from the panel, so a token that follows another one
  // (the menu surface follows the card surface, a button role follows its status colour) shows what the panel uses.
  function render(skip) {
    inputs.forEach(function (input) {
      var tok = input.getAttribute('data-cp-token');
      var edited = state[editing][tok];
      var value = edited || toHex(computed(editing, tok)) || '#000000';
      if (input !== skip) input.value = value;
      var row = root.querySelector('[data-cp-row="' + tok + '"]');
      var hex = root.querySelector('[data-cp-hex="' + tok + '"]');
      if (hex) hex.textContent = value;
      if (row) row.classList.toggle('ds-cp-changed', !!edited);
    });
    THEMES.forEach(function (th) { panels[th].classList.toggle('ds-cp-panel-active', th === editing); });
    if (cssBox) cssBox.value = buildCss();
  }

  function changedCount() { return Object.keys(state.light).length + Object.keys(state.dark).length; }

  // The edits as CSS, in the same blocks style.css uses: the light palette on :root and [data-theme="light"], the dark
  // one twice (the OS preference and the explicit choice, as in style.css).
  function buildCss() {
    if (!changedCount()) return '';
    function block(selector, decl, indent) {
      var pad = indent || '';
      return pad + selector + ' {\n' + Object.keys(decl).map(function (p) { return pad + '  ' + p + ': ' + decl[p] + ';'; }).join('\n') + '\n' + pad + '}';
    }
    var parts = ['/* ' + (texts.header || '') + ' */'];
    var light = declarations('light'), dark = declarations('dark');
    if (Object.keys(light).length) parts.push(block(':root,\n:root[data-theme="light"]', light));
    if (Object.keys(dark).length) {
      parts.push('@media (prefers-color-scheme: dark) {\n' + block(':root', dark, '  ') + '\n}');
      parts.push(block(':root[data-theme="dark"]', dark));
    }
    return parts.join('\n\n') + '\n';
  }

  inputs.forEach(function (input) {
    // "input" fires while the picker is dragged, so the panel follows live
    input.addEventListener('input', function () {
      var tok = input.getAttribute('data-cp-token');
      state[editing][tok] = input.value.toLowerCase();
      applyPanel(editing);
      render(input);
      persist();
    });
  });

  Array.prototype.forEach.call(root.querySelectorAll('input[name="cp-edit-theme"]'), function (radio) {
    radio.addEventListener('change', function () { if (radio.checked) { editing = radio.value === 'dark' ? 'dark' : 'light'; render(); } });
  });

  function say(text, tone) { if (window.lsSnackbar) window.lsSnackbar.show({ text: text, tone: tone }); }

  // The Clipboard API only exists in a secure context (https or localhost); the gateway is often opened over plain
  // http on the LAN, so fall back to selecting the textarea and execCommand('copy').
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      if (!cssBox) return reject();
      cssBox.focus();
      cssBox.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      if (ok) resolve(); else reject();
    });
  }

  var copyBtn = document.getElementById('cp-copy');
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var n = changedCount();
    if (!n) { say(texts.nothing, 'info'); return; }
    copyText(buildCss()).then(function () {
      say(n === 1 ? texts.copiedOne : String(texts.copied || '').replace('{n}', n), 'success');
    }, function () { say(texts.copyFailed, 'warning'); });
  });

  var resetBtn = document.getElementById('cp-reset');
  if (resetBtn) resetBtn.addEventListener('click', function () {
    state = { light: {}, dark: {} };
    THEMES.forEach(applyPanel);
    persist();
    render();
    say(texts.reset, 'info');
  });

  THEMES.forEach(applyPanel);
  render();
})();
