// KNX gateways table (knx.ejs) — Tabulator, driven by the shared tabulator-table.js (prefs, Columns
// menu) like the Miniservers table. Rows come from GET /knx/data.json and are refreshed every 5 s for
// the live status. Test runs POST /knx/:id/test for the stored gateway and shows the result in a dialog.
(function () {
  var container = document.getElementById('knx-tabulator');
  if (!container) return;
  var TABLE_KEY = '/knx:gateways';
  var NO_CONTROLS = ['name', 'actions'];
  var REFRESH_MS = 5000;
  var table;

  var ICONS = {
    edit: '<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    trash: '<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>',
    refresh: '<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>',
    list: '<svg class="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
  };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function nameFormatter(cell) {
    var v = cell.getRow().getData();
    var a = el('a', null, v.name);
    a.href = '/knx/' + v.id;
    return a;
  }

  function connectionFormatter(cell) {
    var v = cell.getRow().getData();
    var wrap = el('span');
    wrap.appendChild(el('code', null, v.connection));
    if (v.secure) { wrap.appendChild(document.createTextNode(' ')); wrap.appendChild(el('span', 'badge badge-purple', 'secure')); }
    return wrap;
  }

  function statusFormatter(cell) {
    var v = cell.getRow().getData();
    var cls = v.state === 'online' ? 'badge-ok' : v.state === 'offline' ? 'badge-off' : 'badge-neutral';
    var wrap = el('div');
    wrap.appendChild(el('span', 'badge badge-live ' + cls, v.stateLabel));
    if (v.connectedAs) { var as = el('div', 'hint', v.connectedAs); as.style.cssText = 'margin:0.25rem 0 0; white-space:normal;'; wrap.appendChild(as); }
    if (v.lastError) {
      var err = el('div', 'hint', v.lastError);
      err.style.cssText = 'margin:0.25rem 0 0; white-space:normal;';
      wrap.appendChild(err);
      if (v.hint) { var h = el('div', 'hint', v.hint); h.style.cssText = 'margin:0.15rem 0 0; white-space:normal;'; wrap.appendChild(h); }
    }
    return wrap;
  }

  function telegramsFormatter(cell) {
    var v = cell.getRow().getData();
    return v.rx == null ? '-' : v.rx + ' in / ' + v.tx + ' out';
  }

  function lastTelegramFormatter(cell) {
    var iso = cell.getValue();
    if (!iso) return '-';
    var d = new Date(iso);
    var sameDay = d.toDateString() === new Date().toDateString();
    return sameDay ? d.toLocaleTimeString() : d.toLocaleString();
  }

  function enabledFormatter(cell) {
    return cell.getValue() ? el('span', 'badge badge-ok', 'Enabled') : el('span', 'badge badge-neutral', 'Disabled');
  }

  // ---- test dialog
  var dialog = document.getElementById('knx-test-dialog');
  var dialogTitle = document.getElementById('knx-test-dialog-title');
  var dialogResult = document.getElementById('knx-test-dialog-result');
  document.getElementById('knx-test-dialog-close').addEventListener('click', function () { dialog.close(); });

  function runStoredTest(v) {
    dialogTitle.textContent = 'Test: ' + v.name;
    dialogResult.innerHTML = '<p class="hint" style="margin:0;">Testing&hellip;</p>';
    dialog.showModal();
    KnxTest.post('/knx/' + v.id + '/test', {})
      .then(function (data) { dialogResult.innerHTML = KnxTest.render(data); })
      .catch(function () { dialogResult.innerHTML = '<p class="hint" style="margin:0; color:var(--danger);">Test failed to run.</p>'; });
  }

  // ---- row actions (kebab popover, shared with the other Tabulator tables)
  function actionsFormatter(cell) {
    var v = cell.getRow().getData();
    var wrap = el('div', 'row-actions');
    var toggle = el('button', 'btn-soft row-actions-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Actions');
    toggle.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      openTabulatorRowActionsPopover(toggle, function (actions, closePopover, ctx) { buildRowActions(actions, closePopover, ctx, v); });
    });
    wrap.appendChild(toggle);
    return wrap;
  }

  function linkButton(href, cls, html) {
    var a = el('a', 'inline');
    a.href = href;
    var b = el('button', cls);
    b.type = 'button';
    b.innerHTML = html;
    a.appendChild(b);
    return a;
  }

  function buildRowActions(actions, closePopover, ctx, v) {
    actions.appendChild(linkButton('/knx/' + v.id, 'btn-soft', ICONS.list + ' Group addresses'));
    actions.appendChild(linkButton('/knx/' + v.id + '/settings', 'btn-edit', ICONS.edit + ' Settings'));
    if (!v.canEdit) return;

    var testBtn = el('button', 'btn-test');
    testBtn.type = 'button';
    testBtn.innerHTML = ICONS.refresh + ' Test';
    testBtn.addEventListener('click', function () { closePopover(); runStoredTest(v); });
    actions.appendChild(testBtn);

    var delBtn = el('button', 'danger');
    delBtn.type = 'button';
    delBtn.innerHTML = ICONS.trash + ' Delete';
    delBtn.addEventListener('click', function () {
      confirmInPopover(ctx, 'Delete KNX gateway "' + v.name + '" and its group addresses?', function () {
        KnxTest.post('/knx/' + v.id + '/delete', {}).then(function () { window.location.reload(); }).catch(function () { window.location.reload(); });
      });
    });
    actions.appendChild(delBtn);
  }

  var columns = [
    { title: 'Name', field: 'name', formatter: nameFormatter, headerSort: true, sorter: 'string', minWidth: 160 },
    { title: 'Connection', field: 'connection', formatter: connectionFormatter, headerSort: true, sorter: 'string' },
    { title: 'Status', field: 'state', formatter: statusFormatter, headerSort: true, sorter: 'string', variableHeight: true, minWidth: 170 },
    { title: 'Group addresses', field: 'addressCount', hozAlign: 'left', headerHozAlign: 'left', headerSort: true, sorter: 'number' },
    { title: 'Telegrams', field: 'rx', formatter: telegramsFormatter, headerSort: false },
    { title: 'Last telegram', field: 'lastTelegramAt', formatter: lastTelegramFormatter, headerSort: true, sorter: 'string' },
    { title: 'Enabled', field: 'enabled', formatter: enabledFormatter, headerSort: true },
    { title: 'Actions', field: 'actions', formatter: actionsFormatter, headerSort: false, resizable: false, hozAlign: 'left', width: 90, headerHozAlign: 'left' },
  ];

  initTabulatorTable({
    container: 'knx-tabulator',
    tableKey: TABLE_KEY,
    columns: columns,
    noControls: NO_CONTROLS,
    ajaxURL: '/knx/data.json',
    placeholder: 'No KNX gateways yet.',
    columnsBtn: 'knx-columns-btn',
    columnsPanel: 'knx-columns-panel',
    tabulatorOptions: { selectableRows: false },
  }).then(function (t) {
    table = t;
    if (!table) return;
    // Live status. Not while a row-actions popover or the test dialog is open: a reload rebuilds the
    // Actions cells, which would pull an open popover away from its anchor.
    setInterval(function () {
      if (document.hidden || dialog.open || document.querySelector('.row-actions-popover')) return;
      table.replaceData();
    }, REFRESH_MS);
  });
})();
