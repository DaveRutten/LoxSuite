# Design system

One set of tokens and a small set of components that every page is built from. The live reference is
**Administration › Style guide** (`/admin/styleguide`, administrators only, sample data only). It follows the
light/dark switch, so check both themes there.

Files:

| File | What it is |
| --- | --- |
| `gateway/public/ds.css` | Tokens, component CSS (all classes prefixed `ds-`) and small utilities. Loaded after `style.css`. |
| `gateway/public/ds.js` | Snackbar, confirm dialog, file-picker name and the theme preference `window.lsTheme` (no dependencies). |
| `gateway/public/ds-preview.js` | The live colour preview page only (token editor, Reset, Copy as CSS). |
| `gateway/src/ds.js` | View helpers `field()`, `button()`, `chip()`, `tabs()`, `badge()`, `statusDot()`, `segmented()` (registered on `app.locals`), and `ROLES`, the one button role map. |
| `gateway/src/views/partials/ds/` | `page-header.ejs`, `card.ejs`, `empty-state.ejs`, `dialog.ejs`. |
| `gateway/test/designSystem.test.js` | The guard test (see below). |
| `dev/inline-styles.js` | Counts inline `style="..."` attributes per view; `--write` regenerates the baseline the guard test reads. |

## Tokens

All tokens are CSS custom properties with a `--ds-` prefix. They alias the older names in `style.css`
(`--accent`, `--fs-caption`, `--shadow-md` ...), so the look did not change and both themes (the OS preference
and the explicit `[data-theme]` choice) follow automatically. The old names keep working; do not delete them yet.

- **Colour roles**: `--ds-brand`, `--ds-surface-0..3`, `--ds-text`, `--ds-text-muted`, `--ds-border`,
  `--ds-success`, `--ds-warning`, `--ds-danger`, `--ds-info`, `--ds-test` (purple), each with a `-soft` variant where it exists.
- **Button roles**: `--ds-btn-add` (green), `--ds-btn-change` (yellow), `--ds-btn-delete` (red), `--ds-btn-test` (purple), `--ds-btn-neutral` (grey).
- **Domain colours** (reserved, not applied anywhere yet): `--ds-domain-energy` (amber), `-loxone` (green), `-mqtt` (blue), `-car` (purple).
- **Type scale**, 6 steps: `--ds-fs-1` `0.834rem` ... `--ds-fs-6` `1.75rem`. `html` is 90 %, so 1rem = 14.4 px and the smallest step is 12 px, the minimum. Never use a smaller size.
- **Spacing** on a 4/8 px grid: `--ds-sp-1..6` (aliases of `--sp-*`).
- **Radius**: `--ds-radius-sm|md|lg|pill`. **Elevation** 0-4: `--ds-elev-0..4` (in dark a higher level is also a lighter surface).
- **Motion**: `--ds-dur-fast|dur|dur-slow`, `--ds-ease`. With `prefers-reduced-motion: reduce` the durations drop to nearly zero and the `ds-` animations are off.

## Components

Helpers return HTML strings and escape everything, so use `<%- %>` and pass **already translated** texts:

```ejs
<%- field({ name: 'username', label: t('Username'), required: true, hint: t('Letters and numbers only.') }) %>
<%- field({ type: 'select', name: 'rolename', label: t('Role'), value: 'client', options: roles }) %>
<%- button({ label: t('Add'), role: 'add', variant: 'filled', icon: 'plus', type: 'submit' }) %>
<%- button({ label: t('Delete'), role: 'delete', icon: 'trash', type: 'submit' }) %>
<%- tabs({ label: t('Sections'), items: [{ label: t('Overview'), href: '/x', active: true }, { label: t('Log'), href: '/x/log' }] }) %>
<%- badge({ label: t('on'), tone: 'success' }) %>
<%- chip({ label: t('Sensors'), selected: true, href: '/devices?kind=sensor' }) %>
<%- statusDot({ tone: 'done', label: t('Connected') }) %>
```

- **`field(o)`**: `name, label, type, value, hint, hintHtml, error, required, options, id, attrs, width ('sm'|'md'|'lg'), layout ('inline'), hideLabel, placeholder, rows, checked, disabled, multiple via attrs`. `type` is text (default), password, number, email, url, tel, search, date, datetime-local, **color** (a native swatch, used by the colour preview), textarea, select, checkbox, **toggle** or **file**. A toggle renders the shared on/off switch (`toggleSwitch()`, same `name`/`value`/`checked` contract as a checkbox) with a linked label and hint, so use `field({ type: 'toggle', name, id, label, hint, checked })` instead of building the label by hand. `width` and `attrs.class` are merged into one `class` attribute. **`hint` is plain text and escaped. `hintHtml` is for a hint that needs markup such as `<code>`: it is NOT escaped, so build it in the view from `t()` texts and literals only (`t('... {topic} ...', { topic: '<code>&lt;prefix&gt;/#</code>' })`), never from user or database data.** It always ties `label for` to the control `id` (a stable id is made from the name; pass `id` yourself in loops, rows or when a name repeats on a page), sets `aria-describedby` to the hint and error ids, `aria-invalid` on an error and `required`. Use `hideLabel: true` for a control in a table cell: the label stays for screen readers.
- **File picker (`field({ type: 'file' })`)**: an accessible upload control. The real `<input type="file">` stays in the page and keeps keyboard focus (hidden visually with the usual clip recipe, **never `display:none`**, so the browser's "please select a file" message still points at it); a `<label for>` styled as a neutral button opens the dialog and a span shows the chosen name (`ds.js` updates it on `change`, and after a form reset). Options: `chooseLabel`, `noFileLabel`, `filesLabel` (`'{n} files'`), all **already translated** (the English defaults only cover a caller that forgot), plus `accept`, `multiple`, `required`, `icon` (default `'upload'`, `''` for none) and `noName` (button only, for a toolbar; give it `hideLabel: true` and put the visible text in `chooseLabel`). Put a picker next to its action button in a `.ds-file-row` (`.ds-file-row-center` when there is no label above it); the hint is not part of an aligned row, so put it in the text above the form. **The `html.ds-js` class**: `head.ejs` sets it before first paint (and `ds.js` sets it too, for a page without `head.ejs`). Only then is the native input hidden and the button and name shown; without JavaScript the native input stays and the custom parts are hidden, so an upload still works. Never write a bare `<input type="file">` in a view; a test fails on it.
- **`segmented(o)`**: a short either/or choice as one joined bar (`label` = accessible name of the group, `name`, `value`, `options` `['a']` or `[{ value, label, disabled }]`, `id`, `attrs` on the group). It renders a `role="radiogroup"` with **real radio inputs** (one tab stop, arrow keys, form submission for free); the radio is hidden by `opacity: 0`, never `display:none`, the focus ring is drawn on the segment and the selected one is bold as well as filled. The account menu theme switch is one (`data-theme-control`, see Theme below).
- **`button(o)`**: `label, role ('add'|'change'|'delete'|'test'|'neutral'), variant ('filled'|'outlined'|'text'), type, href, icon, class, attrs`. With `href` it renders a link that looks like a button. It never stretches (no full-width class exists). It also emits the legacy class (`primary`, `btn-edit`, `danger`, `btn-test`, `btn-soft`) so table and row-action code that looks for those keeps working. Use `variant: 'filled'` for the one action that submits a form.
- **The role map** lives in one place: `ROLES` in `src/ds.js` (role to legacy class). `partials/ds/dialog.ejs` renders its buttons with `button()` and hands the map to `public/ds.js` in `data-roles`, so the browser keeps no copy. To add a role, change `ROLES` and the `.ds-btn-<role>` CSS only.
- **`chip(o)`**: `label, selected, href, attrs`. A link (`aria-current`) or a toggle button (`aria-pressed`) for a filter or choice; the selected chip is tinted and bold.
- **`tabs(o)`**: a `<nav>` of links, the current one with `aria-current="page"`.
- **`badge(o)`**: `tone` neutral, success, warning, danger, info, test, brand.
- **`statusDot(o)`**: `tone` done, current, skipped, error, idle. The same markup is the wizard stepper bullet; the symbol inside comes from CSS so colour is not the only signal.
- **Partials**: `<%- include('partials/ds/page-header', { title, intro, actions }) %>` (actions is HTML built with `button()`), `card` (`title, body, on`), `empty-state` (`title, text, action, art`; `art` is the slot for an illustration). `dialog.ejs` is included once by `partials/head.ejs`.
- **Snackbar** (`ds.js`): after a redirect with `?saved=` or `?error=` the line a route renders at the top of `<main>` (`<p class="error">`, `<p class="hint" style="color: var(--success)">`, or `<p class="ds-flash ds-flash-success|danger">`) is shown as a snackbar in an `aria-live` region. **Migrated pages render `.ds-flash ds-flash-success` or `.ds-flash ds-flash-danger`** (the inline-colour and `p.error` detection is only a fallback for pages not migrated yet, and goes when the last one is). Success hides after 5 s, an error stays until closed. Without JS the line stays where it is: ds.js only adds the `ds-taken` class to the original, never removes it. The same class also has `ds-flash-info` and `ds-flash-warning` for a standing inline message; those are never turned into snackbars. Each variant has a symbol, so colour is not the only signal. From a script: `window.lsSnackbar.show({ text, tone, actionLabel, onAction })` (an "undo" action).
- **Dialog** (`ds.js`): `<form data-confirm="Delete this?">` or `<button data-confirm="...">` asks in the shared `<dialog>` (text set with `textContent`; Escape or Cancel closes, focus starts on Cancel). **The dialog is sitewide: every existing `data-confirm` form uses it.** Never call `confirm()` in a new view. The `data-confirm` text must already be translated (`t()`); the dialog does not translate it again. The OK button is red only for a destructive trigger: the role comes from the submitter's `ds-btn-<role>` class, else a legacy class (`danger`, `icon-btn-danger`, `btn-edit`, `primary`, `btn-soft`), else the form's own submit button; with no evidence it is neutral, never delete. From a script: `window.lsDialog.confirm({ text, role, onConfirm })` (English text from a script is translated by the dialog; `role` defaults to neutral). Without `<dialog>` support it falls back to `confirm()`.

### The button colour rule

Green adds, yellow changes or saves existing data, red deletes, purple tests, grey is neutral (view, open, cancel).
**Switching something on or off, and "continue", use green (add) or grey, never yellow.**

### Theme (Light / Dark / System)

One preference, no server setting: `localStorage` key `theme`, `'light'` or `'dark'`; no key means System. `head.ejs` applies it before first paint (sets `data-theme` on `<html>`). It is changed in two places that always show the same state: the Light / Dark / System `segmented()` in the account menu (any group with `data-theme-control`, also on the style guide) and the sidebar `#theme-toggle` (flips to the opposite of what is shown now and stores it explicitly). Both go through `window.lsTheme.set(mode)` in `ds.js`, which stores it, sets or removes `data-theme` (System removes it, so the `prefers-color-scheme` rules in `style.css` apply), re-syncs every control, and fires `lox:themechange`. It also follows another tab (`storage` event) and, in System, the OS switching (`matchMedia` listener). The radios of a theme control must have a different `name` per group on a page (radios with the same name are one group), the values are `light`, `dark`, `system`.

## Rules for new UI

1. No `style="..."` attribute in a view. Use a component, a `ds-` utility (`ds-stack`, `ds-cluster`, `ds-mt-*`, `ds-muted`, `ds-w-*` ...) or a new class in `ds.css`. For a style a script sets, use a class too.
2. Colours, sizes, spacing, radius and shadows come from tokens. No hex colour, and no `font-size` that is not a `--ds-fs-*` token.
3. Every form control comes from `field()`, so it has a linked label. A button or link-button comes from `button()`.
4. Pick the button role from the colour rule above; a destructive action carries `data-confirm`.
5. Text is English in the code, wrapped in `t()`, and added to `src/locales/nl.json`.
6. Check the page in light and dark and on a narrow screen.

## Adding a component

1. Add the CSS to `ds.css` with the `ds-` prefix, from tokens only (a `[hidden]` rule if it sets `display`).
2. If it is a small piece of markup with logic, add a helper to `src/ds.js` (escape everything, add a unit test); if it is a larger block, add a partial in `views/partials/ds/`.
3. Register a helper in `server.js` next to the others.
4. Show it in every state on the style guide (`views/admin-styleguide.ejs`).
5. Document it here.

## Style guide

Colours are shown for light and dark side by side (panels with `data-theme`). `style.css` only defines its palette on `:root`, so `ds.css` has a `.ds-theme-preview` block that redeclares the palette for the panels; a test fails when it drifts from `style.css`. Update both when a colour changes.

### Live colour preview

**Administration › Style guide › Open the live colour preview** (`/admin/styleguide/preview`, administrators only like the style guide; a sub-page and not a section because it needs the full width and the style guide is already long). One example page (mini header with nav and bell, cards, a form with every button role, a table, the four `ds-flash` tones, chips, badges, status dots and a mock of the bell panel) is shown in a light and a dark panel (`.ds-theme-preview[data-theme]`) next to a token editor: a colour input per main token (brand/accent, the four surfaces, text, muted text, border, success, warning, danger, info, test, the five button roles). The segmented "Theme being edited" decides whether you change the light or the dark values. `public/ds-preview.js` sets the colour with `element.style.setProperty` on that panel only, so the real page, header and editor never change. Brand, status and button colours also derive their hover and soft tints from the new value (soft = the colour mixed into the surface), so a new brand colour does not leave green tints behind. **Preview only: nothing is sent to the server.** The edits are kept in this browser's `localStorage` (`lox.ds.colourPreview.v1`) so a reload keeps them; **Reset** removes them. **Copy as CSS** puts the changed declarations on the clipboard (`:root, :root[data-theme="light"]`, then the dark values in `@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]`, the same blocks as `style.css`; it falls back to selecting the box when the Clipboard API is unavailable, as on plain http) and confirms with a snackbar. To make an edit permanent, paste it into `style.css` (and `ds.css` for a `--ds-` token). The panels must declare every token the editor sets: when you add an editable token, add it to the `.ds-theme-preview[data-theme]` blocks in `ds.css` too (a test checks the list).

## i18n untranslated baseline

`test/i18n.test.js` checks that every text in the catalog (the `t()` texts of the views plus `src/locales/_client-catalog.json`, the texts browser JavaScript and server messages build) has a Dutch translation in `src/locales/nl.json`. A backlog of older texts has none yet; they are listed in `test/fixtures/i18n-untranslated-baseline.json`. A **new** text without Dutch fails the test; a text in the list may stay English until it is translated, and then it must be removed from the list (a stale entry fails too). To update: add the Dutch text to `nl.json`, remove the key from the baseline file (only ever remove, never add a new text there). After changing texts in browser scripts regenerate the client catalog first: from `gateway/`, `npm i --no-save acorn acorn-walk` (or point `NODE_PATH` at a folder that has them) and `node scripts/i18n-extract.js`. The extractor's `prose()` filter drops things that are not shown to a user (`'use strict'`, `ds-` class templates, CSS attribute selectors, dotted and slash paths); texts for the colour preview and the theme control come from the server with `t()`, so the scripts hold no prose.

## Guard test

`gateway/test/designSystem.test.js` checks: the helpers (label/id, `aria-describedby`, `aria-invalid`, escaping, no full-width button); the migrated pages have no inline styles; no view has more inline styles than `gateway/test/fixtures/inline-style-baseline.json` (a view not in the file must have none; after migrating a view run `node dev/inline-styles.js --write` from the repo root, or without `--write` to just see the counts); `ds.css` has balanced braces and only token font sizes; the `field()` toggle, merged class, `hintHtml` and `chip()`; the single role map and the dialog role rule (unknown is neutral, `danger`-style buttons stay red); the snackbar takeover contract (the line stays, only `ds-taken` is added; nodes are appended from a copy); the style guide colour panels match `style.css`; the segmented control, the colour input, the theme control in the account menu and the bell actions above the list (`head.ejs`), the colour preview (every token editable and declared on the panels, edits only on the panels); the style guide and the colour preview render for an admin (`httpSmoke.test.js`).

The first migrated pages: MQTT users, Miniservers, My Dashboards and Administration › Modules.
