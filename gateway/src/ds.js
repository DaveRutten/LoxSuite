// Design system helpers (registered on app.locals in server.js, used as <%- field({...}) %> in views).
// Pure functions that return HTML strings. Every text and attribute value is escaped here, so a view never
// has to. Texts are passed in already translated (label: t('Username')), the same way icon() and
// toggleSwitch() are used; nothing in this file needs t(). Documentation: docs/design-system.md.
const { icon } = require('./icons');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Extra attributes as an object: { 'data-x': 'y', disabled: true, hidden: false }. true = bare attribute,
// false/null/undefined = left out. Names are checked, so a view can not smuggle markup in through one.
function attrs(obj) {
  if (!obj) return '';
  return Object.keys(obj).map((k) => {
    const v = obj[k];
    if (v === false || v == null) return '';
    if (!/^[a-zA-Z_:][-\w:.]*$/.test(k)) return '';
    return v === true ? ` ${k}` : ` ${k}="${esc(v)}"`;
  }).join('');
}

// An id that is safe in markup and stable for the same input (no counters, so it survives re-renders).
const slug = (s) => String(s == null ? '' : s).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
function hash(s) { let h = 5381; for (const ch of String(s)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0; return h.toString(36); }

// A form field: label, control, hint and error as one unit. The label is always tied to the control
// (for = id) and hint and error are announced through aria-describedby; aria-invalid when there is an error.
// type: text (default), password, number, email, url, tel, search, date, datetime-local, textarea, select, checkbox.
// options (select): ['a', 'b'] or [{ value, label, selected, disabled }]; value marks the selected one.
// layout: 'stack' (default), 'inline' (label next to the control, for a one-line form). width: 'sm' | 'md' | 'lg'.
function field(o = {}) {
  const type = o.type || 'text';
  const name = o.name || '';
  const id = slug(o.id) || (name ? `f-${slug(name)}` : `f-${hash(o.label || type)}`);
  const hintId = o.hint ? `${id}-hint` : null;
  const errId = o.error ? `${id}-error` : null;
  const described = [hintId, errId].filter(Boolean).join(' ');
  const common = ` id="${id}"${name ? ` name="${esc(name)}"` : ''}${o.required ? ' required' : ''}${o.disabled ? ' disabled' : ''}`
    + `${described ? ` aria-describedby="${described}"` : ''}${o.error ? ' aria-invalid="true"' : ''}`
    + `${o.width ? ` class="ds-w-${esc(slug(o.width))}"` : ''}${attrs(o.attrs)}`;
  let control;
  if (type === 'textarea') {
    control = `<textarea${common}${o.rows ? ` rows="${Number(o.rows) || 3}"` : ''}${o.placeholder ? ` placeholder="${esc(o.placeholder)}"` : ''}>${esc(o.value)}</textarea>`;
  } else if (type === 'select') {
    const sel = o.value == null ? null : String(o.value);
    const opts = (o.options || []).map((opt) => {
      const x = typeof opt === 'object' && opt !== null ? opt : { value: opt, label: opt };
      const label = x.label == null ? x.value : x.label;
      const selected = x.selected != null ? x.selected : sel !== null && String(x.value) === sel;
      return `<option value="${esc(x.value)}"${selected ? ' selected' : ''}${x.disabled ? ' disabled' : ''}>${esc(label)}</option>`;
    }).join('');
    control = `<select${common}>${opts}</select>`;
  } else if (type === 'checkbox') {
    control = `<input type="checkbox"${common} value="${esc(o.value == null ? '1' : o.value)}"${o.checked ? ' checked' : ''}>`;
  } else {
    control = `<input type="${esc(slug(type))}"${common}${o.value != null && o.value !== '' ? ` value="${esc(o.value)}"` : ''}${o.placeholder ? ` placeholder="${esc(o.placeholder)}"` : ''}>`;
  }
  const label = `<label for="${id}"${o.hideLabel ? ' class="ds-sr-only"' : ''}>${esc(o.label)}${o.required ? '<span class="ds-field-required" aria-hidden="true">*</span>' : ''}</label>`;
  const hint = o.hint ? `<p class="ds-field-hint" id="${hintId}">${esc(o.hint)}</p>` : '';
  const error = o.error ? `<p class="ds-field-error" id="${errId}">${esc(o.error)}</p>` : '';
  const cls = ['ds-field', type === 'checkbox' ? 'ds-field-check' : '', o.layout === 'inline' ? 'ds-field-inline' : ''].filter(Boolean).join(' ');
  // a checkbox reads "[ ] label": control first, label after it (CSS order keeps the markup the same either way)
  return `<div class="${cls}">${type === 'checkbox' ? control + label : label + control}${hint}${error}</div>`;
}

// Button roles follow the house colour convention: add = green, change/save = yellow, delete = red,
// test = purple, neutral = grey (view, open, cancel), primary = green. Rule: switching on/off and
// "continue" use add (green) or neutral, never change (yellow). The legacy class is emitted as well, so the
// existing table, row-actions and confirm code that looks for it keeps working.
const ROLES = { add: 'primary', change: 'btn-edit', delete: 'danger', test: 'btn-test', neutral: 'btn-soft', primary: 'primary' };
const VARIANTS = ['filled', 'outlined', 'text'];

// A button, or a link that looks like one (href). Never stretches: no block or full-width class exists.
function button(o = {}) {
  const role = ROLES[o.role] ? o.role : 'neutral';
  const variant = VARIANTS.includes(o.variant) ? o.variant : 'outlined';
  const cls = `ds-btn ds-btn-${role} ds-btn-${variant} ${ROLES[role]}${o.class ? ' ' + esc(o.class) : ''}`;
  const inner = `${o.icon ? icon(o.icon) + ' ' : ''}${esc(o.label)}`;
  if (o.href) return `<a class="${cls}" href="${esc(o.href)}"${attrs(o.attrs)}>${inner}</a>`;
  const type = ['button', 'submit', 'reset'].includes(o.type) ? o.type : 'button';
  return `<button type="${type}" class="${cls}"${attrs(o.attrs)}>${inner}</button>`;
}

// One tab pattern: a nav of links, the current one marked with aria-current="page".
// items: [{ label, href, active }]; label: the accessible name of the nav.
function tabs(o = {}) {
  const items = (o.items || []).map((i) => `<a class="ds-tab" href="${esc(i.href)}"${i.active ? ' aria-current="page"' : ''}>${esc(i.label)}</a>`).join('');
  return `<nav class="ds-tabs"${o.label ? ` aria-label="${esc(o.label)}"` : ''}>${items}</nav>`;
}

// A small label. tone: neutral (default), success, warning, danger, info, test, brand.
const TONES = ['neutral', 'success', 'warning', 'danger', 'info', 'test', 'brand'];
function badge(o = {}) {
  const tone = TONES.includes(o.tone) ? o.tone : 'neutral';
  return `<span class="ds-badge${tone === 'neutral' ? '' : ` ds-badge-${tone}`}">${esc(o.label)}</span>`;
}

// A status bullet with its label. tone: done, current, skipped, error, idle (default). The same markup is
// the wizard stepper bullet; the symbol inside comes from CSS, so colour is never the only signal.
const DOT_TONES = ['done', 'current', 'skipped', 'error', 'idle'];
function statusDot(o = {}) {
  const tone = DOT_TONES.includes(o.tone) ? o.tone : 'idle';
  const current = tone === 'current' ? ' aria-current="step"' : '';
  return `<span class="ds-status"${current}><span class="ds-dot ds-dot-${tone}" aria-hidden="true"></span>${o.label ? `<span>${esc(o.label)}</span>` : ''}</span>`;
}

module.exports = { field, button, tabs, badge, statusDot, esc, attrs };
