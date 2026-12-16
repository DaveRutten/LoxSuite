// Design system helpers (registered on app.locals in server.js, used as <%- field({...}) %> in views).
// Pure functions that return HTML strings. Every text and attribute value is escaped here, so a view never
// has to. Texts are passed in already translated (label: t('Username')), the same way icon() and
// toggleSwitch() are used; nothing in this file needs t(). Documentation: docs/design-system.md.
const { icon } = require('./icons');
const { toggleSwitch } = require('./toggleSwitch');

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
// type: text (default), password, number, email, url, tel, search, date, datetime-local, color, textarea, select, checkbox,
// toggle (the shared on/off switch from toggleSwitch.js; same name/value/checked contract as a checkbox).
// hint is plain text (escaped). hintHtml is for a hint that needs markup such as <code>: it is NOT escaped, so only
// pass HTML the view builds itself from t() texts and literals, never anything a user or the database supplied.
// options (select): ['a', 'b'] or [{ value, label, selected, disabled }]; value marks the selected one.
// layout: 'stack' (default), 'inline' (label next to the control, for a one-line form). width: 'sm' | 'md' | 'lg'.
function field(o = {}) {
  const type = o.type || 'text';
  const name = o.name || '';
  const id = slug(o.id) || (name ? `f-${slug(name)}` : `f-${hash(o.label || type)}`);
  const hasHint = !!(o.hint || o.hintHtml);
  const hintId = hasHint ? `${id}-hint` : null;
  const errId = o.error ? `${id}-error` : null;
  const described = [hintId, errId].filter(Boolean).join(' ');
  // width and attrs.class end up in ONE class attribute (a second class attribute would be ignored by the browser)
  const { class: extraClass, ...otherAttrs } = o.attrs || {};
  const classes = [o.width ? `ds-w-${esc(slug(o.width))}` : '', extraClass ? esc(extraClass) : ''].filter(Boolean).join(' ');
  const aria = `${described ? ` aria-describedby="${described}"` : ''}${o.error ? ' aria-invalid="true"' : ''}`;
  const common = ` id="${id}"${name ? ` name="${esc(name)}"` : ''}${o.required ? ' required' : ''}${o.disabled ? ' disabled' : ''}`
    + `${aria}${classes ? ` class="${classes}"` : ''}${attrs(otherAttrs)}`;
  if (type === 'file') return filePicker(o, { id, name, aria, hintId, errId, hasHint, otherAttrs, classes });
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
  } else if (type === 'toggle') {
    // toggleSwitch() owns the switch markup (one look everywhere) but writes name and value raw, so they are
    // escaped here; id, aria and extra attributes are added to its <input> so label and hint stay linked to it.
    const sw = toggleSwitch(esc(name), !!o.checked, { id, value: esc(o.value == null ? '1' : o.value), disabled: !!o.disabled });
    control = sw.replace('<input type="checkbox"', `<input type="checkbox"${aria}${classes ? ` class="${classes}"` : ''}${attrs(otherAttrs)}`);
  } else {
    control = `<input type="${esc(slug(type))}"${common}${o.value != null && o.value !== '' ? ` value="${esc(o.value)}"` : ''}${o.placeholder ? ` placeholder="${esc(o.placeholder)}"` : ''}>`;
  }
  const label = `<label for="${id}"${o.hideLabel ? ' class="ds-sr-only"' : ''}>${esc(o.label)}${o.required ? '<span class="ds-field-required" aria-hidden="true">*</span>' : ''}</label>`;
  const hint = hasHint ? `<p class="ds-field-hint" id="${hintId}">${o.hintHtml ? o.hintHtml : esc(o.hint)}</p>` : '';
  const error = o.error ? `<p class="ds-field-error" id="${errId}">${esc(o.error)}</p>` : '';
  const cls = ['ds-field', type === 'checkbox' ? 'ds-field-check' : '', type === 'toggle' ? 'ds-field-toggle' : '', o.layout === 'inline' ? 'ds-field-inline' : ''].filter(Boolean).join(' ');
  // a checkbox reads "[ ] label": control first, label after it (CSS order keeps the markup the same either way)
  return `<div class="${cls}">${type === 'checkbox' ? control + label : label + control}${hint}${error}</div>`;
}

// type 'file': an accessible file picker. The real <input type="file"> stays in the page (visually hidden but
// focusable and keyboard operable; CSS never uses display:none on it), a <label for> styled as a neutral ds button
// opens the browser dialog, and a span shows the chosen name (ds.js updates it on change). Without JS (no `ds-js`
// class on <html>) CSS shows the native input instead and hides the button and name, so the page still works.
// The helper never translates: pass chooseLabel / noFileLabel / filesLabel ('{n} files') already translated,
// the English defaults only cover a caller that forgot. Extra options: accept, multiple, required, noName (button
// only, for a toolbar), icon (default 'upload'; '' for none). The hint is not part of an aligned row: when the
// picker sits next to an action button (.ds-file-row) put the hint in the text above the form.
function filePicker(o, c) {
  const choose = o.chooseLabel || 'Choose file';
  const none = o.noFileLabel || 'No file chosen';
  const many = o.filesLabel || '{n} files';
  const ic = o.icon === undefined ? 'upload' : o.icon;
  const input = `<input type="file" class="ds-file-input${c.classes ? ' ' + c.classes : ''}" id="${c.id}"${c.name ? ` name="${esc(c.name)}"` : ''}`
    + `${o.accept ? ` accept="${esc(o.accept)}"` : ''}${o.multiple ? ' multiple' : ''}${o.required ? ' required' : ''}${o.disabled ? ' disabled' : ''}${c.aria}${attrs(c.otherAttrs)}>`;
  const btn = `<label for="${c.id}" class="ds-btn ds-btn-neutral ds-btn-outlined btn-soft ds-file-btn">${ic ? icon(ic) + ' ' : ''}${esc(choose)}</label>`;
  const name = o.noName ? '' : `<span class="ds-file-name" data-empty="${esc(none)}" data-many="${esc(many)}">${esc(none)}</span>`;
  const label = `<label for="${c.id}"${o.hideLabel ? ' class="ds-sr-only"' : ''}>${esc(o.label)}${o.required ? '<span class="ds-field-required" aria-hidden="true">*</span>' : ''}</label>`;
  const hint = c.hasHint ? `<p class="ds-field-hint" id="${c.hintId}">${o.hintHtml ? o.hintHtml : esc(o.hint)}</p>` : '';
  const error = o.error ? `<p class="ds-field-error" id="${c.errId}">${esc(o.error)}</p>` : '';
  // a button-only picker (noName) already has its own visible text as the label, so a hidden-label field would
  // only repeat it: the separate label is left out then
  const showLabel = !(o.noName && o.hideLabel) && o.label;
  return `<div class="ds-field ds-field-file${o.noName ? ' ds-field-file-bare' : ''}">${showLabel ? label : ''}<div class="ds-file">${input}${btn}${name}</div>${hint}${error}</div>`;
}

// Button roles follow the house colour convention: add = green, change/save = yellow, delete = red,
// test = purple, neutral = grey (view, open, cancel). Rule: switching on/off and "continue" use add (green) or
// neutral, never change (yellow). The legacy class is emitted as well, so the existing table, row-actions and
// confirm code that looks for it keeps working.
// This is THE role map: partials/ds/dialog.ejs renders its buttons with button() and hands this map to
// public/ds.js (data-roles on the <dialog>), so the browser never keeps a second copy.
const ROLES = { add: 'primary', change: 'btn-edit', delete: 'danger', test: 'btn-test', neutral: 'btn-soft' };
// Legacy classes that mean a role without being its ROLES class (icon-only danger buttons); only the dialog uses this.
const ROLE_ALIASES = { 'icon-btn-danger': 'delete' };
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

// A filter/choice chip: a link (href) or a toggle button. selected marks the current choice for assistive
// technology as well as visually (aria-current on a link, aria-pressed on a button). attrs for data-* hooks.
function chip(o = {}) {
  const cls = `ds-chip${o.selected ? ' ds-chip-selected' : ''}`;
  if (o.href) return `<a class="${cls}" href="${esc(o.href)}"${o.selected ? ' aria-current="true"' : ''}${attrs(o.attrs)}>${esc(o.label)}</a>`;
  return `<button type="button" class="${cls}" aria-pressed="${o.selected ? 'true' : 'false'}"${attrs(o.attrs)}>${esc(o.label)}</button>`;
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

// A segmented control: a short either/or choice shown as one joined bar (theme: Light / Dark / System). Real radio
// inputs inside a role="radiogroup", so the browser gives it arrow-key navigation, one tab stop and form
// submission for free; the radio itself is visually hidden and the selected segment is drawn from :checked.
// o: label (accessible name of the group, required), name, value (the selected option), options
// ['a', 'b'] or [{ value, label, disabled }], id (prefix for the radio ids), attrs (on the group, e.g. data-*).
// Pass labels already translated. The radio ids are derived from the prefix and the value, so they stay stable.
function segmented(o = {}) {
  const name = o.name || 'segmented';
  const prefix = slug(o.id) || `seg-${slug(name) || hash(o.label || name)}`;
  const sel = o.value == null ? null : String(o.value);
  const opts = (o.options || []).map((opt, i) => {
    const x = typeof opt === 'object' && opt !== null ? opt : { value: opt, label: opt };
    const id = `${prefix}-${slug(x.value) || i}`;
    const label = x.label == null ? x.value : x.label;
    return `<label class="ds-segmented-opt" for="${id}"><input type="radio" id="${id}" name="${esc(name)}" value="${esc(x.value)}"${sel !== null && String(x.value) === sel ? ' checked' : ''}${x.disabled ? ' disabled' : ''}><span>${esc(label)}</span></label>`;
  }).join('');
  return `<div class="ds-segmented" role="radiogroup" aria-label="${esc(o.label)}"${attrs(o.attrs)}>${opts}</div>`;
}

module.exports = { field, button, chip, tabs, badge, statusDot, segmented, esc, attrs, ROLES, ROLE_ALIASES };
