require('dotenv').config();
// Demo mode for trying things locally without a Miniserver (src/dev/demo.js) — before anything
// else talks to a Miniserver, so its connections can be replaced by the simulation.
if (process.env.LOXSUITE_DEMO === '1') require('./dev/demo').patch();

// Both the session-cookie signing key (below) and every secret-at-rest's encryption key
// (secretCrypto.js) derive from this, and BOTH silently fall back to a hardcoded dev string if
// it's missing — deliberately, so a fresh checkout still runs without any setup. In a real
// deployment that fallback is exactly the wrong thing to do silently: every already-encrypted
// Miniserver/MQTT/SSO/rclone secret instantly stops decrypting, and the resulting errors (MQTT
// "not authorised", a Miniserver's HTTP 403, ...) look nothing like "SESSION_SECRET is wrong" —
// confirmed the hard way when an Unraid container edit blanked this field out from under a working
// install and it took real diagnostic effort to trace those symptoms back to this. Loud and early
// (before anything else even has a chance to log something more confusing first), not a hard
// refusal to start — an already-broken production instance shouldn't ALSO become unreachable.
if (!process.env.SESSION_SECRET) {
  console.error('='.repeat(78));
  console.error('WARNING: SESSION_SECRET is not set.');
  console.error('Falling back to an insecure, hardcoded development value — session cookies');
  console.error('and every secret already encrypted at rest (Miniserver passwords, the MQTT');
  console.error('broker password, SSO client secret, saved rclone.conf) will now fail with');
  console.error('errors that look unrelated (MQTT "not authorised", a Miniserver HTTP 403, ...).');
  console.error('Set SESSION_SECRET to a stable random value (e.g. `openssl rand -hex 32`) and');
  console.error('restart, then re-enter each affected password/secret once through the web UI.');
  console.error('='.repeat(78));
}

// docker-entrypoint.sh treats either of its two supervised processes (this one, Mosquitto) exiting
// as fatal for the whole container — so an uncaught error anywhere in here used to take Mosquitto
// down with it too, on what should have been just one failed request. Node's own default response
// to an unhandled promise rejection (any throw inside an async route handler that isn't its own
// try/catch — Express 4 doesn't catch those for you the way it does a synchronous throw) is to
// crash the process outright; confirmed the hard way when a bug in one dashboard route did exactly
// that. Logging and continuing is the correct tradeoff for a web server: a broken request should
// surface as a 500, not end the process every other request is also relying on.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection (recovered, not crashing):', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception (recovered, not crashing):', err);
});

const express = require('express');
const session = require('express-session');
const KnexSessionStore = require('connect-session-knex')(session);
const path = require('path');
const https = require('https');
const fs = require('fs');

const db = require('./db');
const { logSystemEvent } = require('./auditLog');
const mqttClient = require('./mqttClient');
const { runBootstrap } = require('./dynsecBootstrap');
const { startHealthchecks } = require('./healthcheck');
const { startTailing, getClients } = require('./mosquittoLog');
const { startUdpServer } = require('./loxoneUdpServer');
const { startMonitorCollector } = require('./monitorCollector');
const { startLogCollector } = require('./logCollector');
const { startHeartbeat } = require('./heartbeat');
const { geoBlockMiddleware, startGeoBlockUpdater } = require('./geoBlock');
const { startHardwarePolling } = require('./loxoneHardware');
const { startLiveConnections } = require('./loxoneWebSocket');
const { shutdownOcppBridges } = require('./ocppBridge');
const mcpClient = require('./mcpClient');
const requireAuth = require('./middleware/requireAuth');
const loadUserContext = require('./middleware/loadUserContext');
const i18n = require('./i18n');
const { requirePermission, requireAdmin } = require('./middleware/requirePermission');
const { attachCsrfToken, verifyCsrfToken } = require('./middleware/csrf');
const asyncHandler = require('./middleware/asyncHandler');

const authRoutes = require('./routes/auth');
const miniserverRoutes = require('./routes/miniservers');
const liveDataRoutes = require('./routes/liveData');
const mappingRoutes = require('./routes/mappings');
const loxoneInboundRoutes = require('./routes/loxoneInbound');
const incomingRoutes = require('./routes/incoming');
const settingsRoutes = require('./routes/settings');
const mqttUsersRoutes = require('./routes/mqttUsers');
const mqttRolesRoutes = require('./routes/mqttRoles');
const transformationsRoutes = require('./routes/transformations');
const tablePrefsRoutes = require('./routes/tablePrefs');
const navPrefsRoutes = require('./routes/navPrefs');
const monitorRoutes = require('./routes/monitor');
const hardwareRoutes = require('./routes/hardware');
const ocppRoutes = require('./routes/ocpp');
const knxRoutes = require('./routes/knx');
const vehicleRoutes = require('./routes/vehicles');
const energyRoutes = require('./routes/energy');
const plannerRoutes = require('./routes/planner');
const learnedRoutes = require('./routes/learned');
const drivingRoutes = require('./routes/driving');
const energyManagerRoutes = require('./routes/energyManager');
const modulesRoutes = require('./routes/modules');
const modules = require('./modules');
const agendaRoutes = require('./routes/agenda');
const appRoutes = require('./routes/app');
const logsRoutes = require('./routes/logs');
const dashboardsRoutes = require('./routes/dashboards');
const aiChatRoutes = require('./routes/aiChat');
// Requires routes/dashboards itself (for serializeThresholdLadder/serializeAnnotations) — kept
// below dashboardsRoutes above so that module is already fully loaded first: dashboards.js's own
// top-level require('./monitor') would otherwise see monitor.js's exports still mid-assembly if
// this loaded any earlier, since monitor.js requires dashboards.js lazily inside its own route
// handlers for the exact same reason (see routes/monitor.js's chart-settings route).
const chartFieldHelpers = require('./chartFieldHelpers');
const adminRoutes = require('./routes/admin');
const backupRoutes = require('./routes/backup');
const notificationsRoutes = require('./routes/notifications');
const notificationCenterRoutes = require('./routes/notificationCenter');
const setupRoutes = require('./routes/setup');
const profileRoutes = require('./routes/profile');
const avatarRoutes = require('./routes/avatar');
const { icon } = require('./icons');
const { toggleSwitch } = require('./toggleSwitch');
const backup = require('./backup');
const scheduledDeviceCommands = require('./scheduledDeviceCommands');
const { formatDateTime, getDisplayTimezone, loadTimezoneCache } = require('./dateFormat');
const { formatCount, formatBytes, formatHeapStatus, miniserverGenerationLabel, formatDuration, PLC_STATE_LABELS, plcStateLabel } = require('./format');
const panelTypeDefaults = require('./panelTypeDefaults');
const { getVersionStatus, startVersionCheck } = require('./versionCheck');
const { startSqliteImportCheck, getSqliteImportStatus } = require('./sqliteImportStatus');
const { notificationSourceLink } = require('./notificationLinks');

// Everything from here down used to run at plain module-load time — safe when the DB was a
// synchronous, already-open better-sqlite3 handle, but the async facade (db.js) needs an awaited
// db.init() to run first: it opens the connection, applies the schema/migrations, and only then is
// it safe for the session store (which needs a live Knex instance) or any route/background worker
// to touch the database at all. Wrapped in one async main() so that ordering is explicit and
// enforced, rather than relying on every module happening to not need the DB at require time (only
// one place in the whole app ever did — see mosquittoLog.js's own comment on lastPersistedAt).
async function main() {
  await db.init();
  // Which modules are on (Administration > Modules); seeded on the first start after the update.
  await modules.init().catch((err) => console.error('Modules init failed:', err.message));
  if (process.env.LOXSUITE_DEMO === '1') await require('./dev/demo').seed().catch((err) => console.error('Demo seed failed:', err.message));
  // Languages and translations (Administration > Languages, Translations page).
  await i18n.init().catch((err) => console.error('Languages init failed:', err.message));
  // Eagerly, once — getDisplayTimezone() (formatDateTime, res.locals.displayTimezone below) is
  // called synchronously all over template rendering and can't itself await a DB read. See
  // dateFormat.js's own comment on loadTimezoneCache/getDisplayTimezone for the full reasoning.
  await loadTimezoneCache();
  // Loads the real, saved login rate-limit settings — routes/auth.js's own module-level
  // loginLimiter starts out as a hardcoded default (its `buildLoginLimiter()` needs an awaited DB
  // read it can't do at plain require() time), so this replaces it with the real one before the
  // app starts accepting login attempts. Also reloaded from Administration whenever those settings
  // are saved (see routes/admin.js).
  await authRoutes.reloadLoginLimiter();
  // See sqliteImportStatus.js — a no-op unless this backend just switched away from SQLite while a
  // real, already-used SQLite file is still sitting at DB_PATH.
  await startSqliteImportCheck();

  const app = express();

  // Opt-in only — Express's own req.protocol/req.ip trust nothing by default, so a reverse proxy
  // or tunnel (Cloudflare Tunnel, Nginx, Traefik...) that terminates TLS and forwards over plain
  // HTTP internally leaves every request looking like plain HTTP with the proxy's own address as
  // the client, no matter what the real visitor used. That silently breaks two things: SSO/MCP
  // OAuth callback URLs get built as http://... (most identity providers, including Loxone's
  // cloud, reject a redirect_uri that isn't HTTPS — see mcpClient.js), and the SSO break-glass
  // local-login exemption (see network.js's isPrivateNetworkRequest) looks permanently "private"
  // since the proxy's own address is always local, silently defeating that check for every real
  // remote visitor. Any value Express's own trust-proxy setting accepts works here — e.g. "1" for
  // exactly one hop back (most single-proxy/tunnel setups), "loopback"/"uniquelocal" to trust any
  // proxy on a private address, or a specific proxy IP/CIDR. Left unset (the default), nothing
  // about how requests are read changes from today.
  if (process.env.TRUST_PROXY) {
    const trustProxy = process.env.TRUST_PROXY;
    app.set('trust proxy', /^-?\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  }

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  // Cache-busting query string for /style.css, /tables.js, /monitor-chart.js (see head.ejs,
  // foot.ejs, monitor-detail.ejs, panel-grid.ejs) — set once at boot rather than per-request, so a
  // browser that cached last version's assets picks up this restart's actual files immediately
  // instead of needing a manual hard-refresh, while every request within the same run still shares
  // one cache-friendly value.
  app.locals.assetVersion = Date.now();
  // t('English text') in every view: the installation default here, the user's own language once
  // loadUserContext knows who is logged in (res.locals.t there).
  app.locals.t = (key, vars) => i18n.translate(i18n.defaultLanguage(), key, vars);
  app.locals.lang = 'en';
  app.locals.uiLocale = 'en-GB';
  app.locals.clock12 = false;
  app.locals.icon = icon;
  app.locals.enIcon = require('./energyIcons').enIcon;
  app.locals.toggleSwitch = toggleSwitch;
  app.locals.formatDateTime = formatDateTime;
  app.locals.formatCount = formatCount;
  app.locals.formatBytes = formatBytes;
  app.locals.formatHeapStatus = formatHeapStatus;
  app.locals.miniserverGenerationLabel = miniserverGenerationLabel;
  app.locals.PLC_STATE_LABELS = PLC_STATE_LABELS;
  app.locals.plcStateLabel = plcStateLabel;
  app.locals.formatDuration = formatDuration;
  app.locals.getVersionStatus = getVersionStatus;
  app.locals.getSqliteImportStatus = getSqliteImportStatus;
  app.locals.notificationSourceLink = notificationSourceLink;
  app.locals.notificationCategoryOf = require('./notificationCategories').categoryOf;
  // The menu as one list (navigation.js): sidebar, phone bar, breadcrumb and search all read it.
  app.locals.navBuild = require('./navigation').build;
  // per Miniserver: how its calls went (live connection / HTTP / HTTP after the live one didn't answer)
  app.locals.loxoneTransport = (id) => require('./loxone').transportStats(id);
  app.locals.navCurrent = require('./navigation').current;
  app.locals.adminGroups = require('./adminHub').groupsFor;
  app.locals.serializeKeyValueLines = dashboardsRoutes.serializeKeyValueLines;
  app.locals.serializeThresholdLadder = dashboardsRoutes.serializeThresholdLadder;
  app.locals.serializeValueMappings = dashboardsRoutes.serializeValueMappings;
  app.locals.serializeAnnotations = dashboardsRoutes.serializeAnnotations;
  app.locals.escAttr = chartFieldHelpers.escAttr;
  app.locals.unitField = chartFieldHelpers.unitField;
  app.locals.scaleField = chartFieldHelpers.scaleField;
  app.locals.valueMappingField = chartFieldHelpers.valueMappingField;
  app.locals.thresholdField = chartFieldHelpers.thresholdField;
  app.locals.annotationField = chartFieldHelpers.annotationField;
  app.locals.rangeField = chartFieldHelpers.rangeField;
  // Design system helpers (src/ds.js): field(), button(), chip(), tabs(), badge(), statusDot(), segmented(); dsRoles is the role map the dialog partial hands to public/ds.js.
  const ds = require('./ds');
  Object.assign(app.locals, { field: ds.field, button: ds.button, chip: ds.chip, tabs: ds.tabs, badge: ds.badge, statusDot: ds.statusDot, segmented: ds.segmented, dsRoles: { roles: ds.ROLES, aliases: ds.ROLE_ALIASES } });
  // Exposed as a global for the client-side chart (public/monitor-chart.js) — everything
  // server-rendered uses formatDateTime() directly and never needs this.
  app.use((req, res, next) => { res.locals.displayTimezone = getDisplayTimezone(); next(); });
  // As early as possible, ahead of static assets/session/routes — a blocked visitor shouldn't even
  // get a session cookie or the login page's CSS, just the plain-text refusal (see geoBlock.js).
  // Exempt for a private/local-network request the same way the SSO break-glass check is (so the
  // admin on the LAN, and a Miniserver's own /api/loxone-in callback, are never affected).
  app.use(geoBlockMiddleware);
  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  // Pages, scripts and data gzipped (a page is a fifth of the size on the wire) — except the answers that
  // are streamed piece by piece (the AI chat, pulling an Ollama model, the setup import), which must not
  // wait in a compression buffer.
  const STREAMED = ['/ai-chat', '/admin/ai', '/setup'];
  app.use(require('compression')({ threshold: 1024, filter: (req, res) => !STREAMED.some((p) => req.path === p || req.path.startsWith(`${p}/`)) && require('compression').filter(req, res) }));
  // Scripts and styles are linked with ?v=<version of this start>, so the browser may keep those a year;
  // the rest (icons, images, the service worker) an hour, sw.js never (a new one must be seen).
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    setHeaders: (res, file) => {
      if (/sw\.js$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
      else if (res.req && res.req.query && res.req.query.v) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'public, max-age=3600');
    },
  }));
  // MCP server for AI assistants (mcp/server.js): its own bearer token, so before the session and CSRF.
  app.use('/mcp', require('./mcp/server').createMcpRouter());
  app.use(
    session({
      // connect-session-knex (replacing better-sqlite3-session-store — see
      // legacy-sqlite-schema.js's own migrateSessionsTableForKnexStore for the one-time table-shape
      // migration this switch needed) takes a live Knex instance directly rather than a raw driver
      // handle, so it works unchanged once Postgres/MySQL backends exist too (Phase 4/5 of the
      // db-backend plan) — the SAME store code, just a different dialect underneath.
      store: new KnexSessionStore({ knex: db.getKnex(), tablename: 'sessions', sidfieldname: 'sid' }),
      secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
      resave: false,
      saveUninitialized: false,
      // sameSite: 'lax' (not 'strict') is deliberate — the Pocket ID SSO callback is a top-level
      // GET redirect back from an external origin, and 'strict' would drop the session cookie on
      // that hop (breaking the codeVerifier/state check in routes/auth.js). 'lax' still excludes
      // the cookie from cross-site POSTs, which is the actual CSRF vector this app cares about.
      cookie: { httpOnly: true, sameSite: 'lax' },
    })
  );
  
  app.get('/healthz', (req, res) => res.status(200).json({ ok: true }));
  // The browser's dictionary for texts its scripts build (public/i18n.js). Public and cacheable:
  // translations are not secret, and the URL carries a version that changes with every edit.
  app.get('/i18n/:lang.js', (req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(`window.LS_I18N=${JSON.stringify(i18n.clientDict(String(req.params.lang)))};`);
  });
  
  // Public: Loxone calls this directly, no login involved.
  app.use('/api/loxone-in', loxoneInboundRoutes);
  
  app.use((req, res, next) => { const lang = i18n.defaultLanguage(); res.locals.lang = lang; res.locals.t = i18n.translator(lang); res.locals.multiLang = i18n.listLanguages().length > 1; res.locals.uiLocale = i18n.localeOf(lang); res.locals.clock12 = i18n.clock12(); res.locals.i18nVersion = i18n.dictVersion(); next(); });
  app.use(attachCsrfToken);
  app.use(verifyCsrfToken);
  
  // Populates req.user/res.locals.currentUser whenever a session exists; a no-op otherwise, so it's
  // safe to run globally ahead of both the public routes above and every authenticated one below.
  app.use(loadUserContext);
  
  app.use(authRoutes);
  // Modules that are off: hidden from the menu (res.locals.moduleOn) and their pages answer "switched off".
  app.use(modules.middleware());
  app.use((req, res, next) => { res.locals.currentPath = req.path; next(); });
  
  app.get('/', requireAuth, requirePermission('dashboard', 'view'), asyncHandler(async (req, res) => {
    const miniserverRows = await db.prepare('SELECT * FROM miniservers ORDER BY sort_order, id').all();
    // Same Gateway/Client labeling as the Miniservers page itself (routes/miniservers.js) — shown
    // as its own column here too, so this summary table doesn't look out of sync with the one on
    // the actual Miniservers page for the exact same Miniservers.
    const msNameById = new Map(miniserverRows.map((ms) => [ms.id, ms.name]));
    const msClientCountByGatewayId = new Map();
    miniserverRows.forEach((ms) => {
      if (!ms.gateway_client_of) return;
      msClientCountByGatewayId.set(ms.gateway_client_of, (msClientCountByGatewayId.get(ms.gateway_client_of) || 0) + 1);
    });
    const miniservers = miniserverRows.map((ms) => ({
      ...ms,
      gatewayClientOfName: ms.gateway_client_of ? msNameById.get(ms.gateway_client_of) || null : null,
      gatewayClientCount: msClientCountByGatewayId.get(ms.id) || 0,
    }));
    const mqttToLoxoneCount = (await db.prepare('SELECT COUNT(*) AS c FROM mappings_mqtt_to_loxone WHERE enabled = 1').get()).c;
    const loxoneToMqttCount = (await db.prepare('SELECT COUNT(*) AS c FROM mappings_loxone_to_mqtt WHERE enabled = 1').get()).c;
    const connectedClientCount = getClients().filter((c) => c.status === 'connected').length;
  
    // The home Dashboard is one ordinary custom_dashboards row with no owner (user_id IS NULL),
    // seeded once by db.js's migrateDashboardWidgetsToSharedPanels — same panel system My
    // Dashboards uses, just shared instead of personal (see routes/dashboards.js). Recreated on the
    // fly if it's somehow missing (defensive only — the migration always seeds it on startup).
    let sharedDashboard = await db.prepare('SELECT * FROM custom_dashboards WHERE user_id IS NULL LIMIT 1').get();
    if (!sharedDashboard) {
      const newId = await db.insertReturningId('INSERT INTO custom_dashboards (user_id, name, position, created_at) VALUES (NULL, ?, 0, ?)', ['Dashboard', new Date().toISOString()]);
      sharedDashboard = { id: newId };
    }
    const dashboardMonitors = await db.prepare('SELECT id, label, source_type FROM monitors ORDER BY label').all();
    const panels = await dashboardsRoutes.loadPanelsWithMonitors(sharedDashboard.id, req.query.range);
  
    // Energy at a glance on the home page (when the Energy module is on): the meters now, today's prices,
    // the heat pump and the solar panels — each with a link to its own page
    let energy = null;
    if (modules.isOn('energy')) {
      const meters = await require('./energyMeters').live().catch(() => null);
      const em = modules.isOn('energy_manager') ? require('./energyModules') : null;
      const dev = async (kind) => { if (!em) return null; const c = await em.getConfig(kind).catch(() => ({})); return c.enabled ? em.statusCached(kind).catch(() => null) : null; };
      energy = { meters, price: await require('./prices').priceSummary().catch(() => null), heatpump: await dev('heatpump'), solar: await dev('solar'), own: await require('./routes/energyManager').ownEnergyCached().catch(() => null) };
    }
    // Home's top: now, what needs you and the day in one look (homeSummary.js)
    const attention = await require('./routes/notificationCenter').attentionFor(req.user.id, ['energy_config', 'energy_device', 'energy_meter_status', 'system_check']).catch(() => []);
    const home = await require('./homeSummary').build({ energy, attention }).catch((e) => { console.error(`[home] ${e.message}`); return null; });
    res.render('dashboard', {
      energy, home,
      username: req.session.username,
      mqttConnected: mqttClient.state.connected,
      miniservers,
      mqttToLoxoneCount,
      loxoneToMqttCount,
      stats: mqttClient.getStats(),
      connectedClientCount,
      dashboard: sharedDashboard,
      panels,
      monitors: dashboardMonitors,
      defaultPanelDecimals: await dashboardsRoutes.getDefaultPanelDecimals(),
      panelTypeDefaultsExist: await panelTypeDefaults.listDefaultTypes(sharedDashboard.id),
    });
  }));
  
  app.use('/miniservers', requireAuth, requirePermission('miniservers', 'view'), miniserverRoutes);
  app.use('/live-data', requireAuth, requirePermission('live_data', 'view'), liveDataRoutes);
  // mappings.js serves three distinct areas (mqtt_to_loxone/loxone_to_mqtt/commands) under one
  // router, so it's gated per-route inside that file instead of once here.
  app.use('/mappings', requireAuth, mappingRoutes);
  app.use('/incoming', requireAuth, requirePermission('incoming', 'view'), incomingRoutes);
  // Settings → Energy & charging (prices, solar, fuel, calendars): part of Smart charging, so its own rights
  // Shared energy settings (price, home & solar, fuel) for every energy function; the charging parts on it need Smart charging.
  app.use('/settings/energy', requireAuth, require('./middleware/requirePermission').requireAnyPermission(['charging', 'energy', 'energy_manager'], 'view'), require('./routes/settingsEnergy'));
  app.use('/settings', requireAuth, requirePermission('settings', 'view'), settingsRoutes);
  app.use('/mqtt-users', requireAuth, requirePermission('mqtt_users', 'view'), mqttUsersRoutes);
  app.use('/mqtt-roles', requireAuth, requirePermission('mqtt_roles', 'view'), mqttRolesRoutes);
  app.use('/transformations', requireAuth, requirePermission('transformations', 'view'), transformationsRoutes);
  app.use('/monitor', requireAuth, requirePermission('monitor', 'view'), monitorRoutes);
  app.use('/hardware', requireAuth, requirePermission('hardware', 'view'), hardwareRoutes);
  app.use('/ocpp', requireAuth, requirePermission('ocpp', 'view'), ocppRoutes);
  app.use('/knx', requireAuth, requirePermission('knx', 'view'), knxRoutes);
  app.use('/vehicles', requireAuth, requirePermission('vehicles', 'view'), vehicleRoutes);
  app.use('/energy', requireAuth, requirePermission('energy', 'view'), energyRoutes);
  app.use('/planner', requireAuth, requirePermission('charging', 'view'), plannerRoutes);
  app.use('/learned', requireAuth, requirePermission('charging', 'view'), learnedRoutes);
  app.use('/driving', requireAuth, requirePermission('vehicles', 'view'), drivingRoutes);
  app.use('/energy-manager', requireAuth, requirePermission('energy_manager', 'view'), energyManagerRoutes);
  app.use('/agenda', requireAuth, requirePermission('charging', 'view'), agendaRoutes);
  app.use('/app', requireAuth, appRoutes);
  // logs.js serves four distinct areas (one per tab: logs_mqtt/logs_loxone/logs_loxone_commands/
  // logs_system), so it's gated per-route inside that file instead of once here — same reasoning as
  // mappings.js above.
  app.use('/logs', requireAuth, logsRoutes);
  // Serves both personal My Dashboards (ownership-gated, not part of the Access Roles matrix) and
  // the shared home Dashboard's panel mutations (gated internally by the `dashboard` area) — see
  // loadAccessibleDashboard/canMutate in routes/dashboards.js.
  app.use('/dashboards', requireAuth, dashboardsRoutes);
  app.use('/ai-chat', requireAuth, requirePermission('ai_chat', 'view'), aiChatRoutes);
  app.use('/api/table-prefs', requireAuth, tablePrefsRoutes);
  app.use('/api/nav-prefs', requireAuth, navPrefsRoutes);
  // What the search in the top bar can find, for this user (searchIndex.js).
  app.get('/api/search-index', requireAuth, (req, res) => { res.set('Cache-Control', 'private, no-cache'); res.json(require('./searchIndex').forUser(res.locals)); });
  // Mounted before the general '/admin' router below so their routes take precedence without
  // relying on that router falling through for a path it doesn't recognize.
  app.use('/admin/modules', requireAuth, requireAdmin, modulesRoutes);
  // The design system reference: tokens and every component (admin only, sample data only).
  app.get('/admin/styleguide', requireAuth, requireAdmin, (req, res) => res.render('admin-styleguide'));
  // The live colour preview: an example page in light and dark next to a token editor (preview only, nothing is stored on the server).
  app.get('/admin/styleguide/preview', requireAuth, requireAdmin, (req, res) => res.render('admin-styleguide-preview'));
  app.use('/admin/languages', requireAuth, requireAdmin, require('./routes/languages'));
  app.use('/translations', requireAuth, requirePermission('translations', 'view'), require('./routes/translations'));
  app.use('/admin/backup', requireAuth, requireAdmin, backupRoutes);
  app.use('/admin/notifications', requireAuth, requireAdmin, notificationsRoutes);
  app.use('/admin/mcp', requireAuth, requireAdmin, require('./routes/adminMcp'));
  // The Administration home: tiles for what this user may open (adminHub.js), so not admin-only.
  app.get('/admin', requireAuth, require('./middleware/asyncHandler')(async (req, res) => {
    const groups = await require('./adminHub').hubFor(res.locals);
    if (!groups.length) return res.status(403).render('forbidden', { area: 'Administration' });
    res.render('admin-home', { groups });
  }));
  app.use('/admin', requireAuth, requireAdmin, adminRoutes);
  // Admin-only, same as the routes just above — the wizard changes global settings (timezone) and
  // adds Miniservers, not personal preferences, so it needs the same standing an Administrator's
  // own hands-on setup of those would.
  app.use('/setup', requireAuth, requireAdmin, setupRoutes);
  app.use('/profile', requireAuth, profileRoutes);
  app.use('/avatar', requireAuth, avatarRoutes);
  // Ambient topbar chrome (the bell's unread-count/mark-read) — any logged-in user, no
  // requirePermission gate, same tier as Help/the account menu (see notificationCenter.js's own
  // header comment for why). The full historical logbook is /logs/notifications instead, which IS
  // gated (see routes/logs.js's requirePermission('logs_notifications', ...)).
  app.use('/notifications', requireAuth, notificationCenterRoutes);
  app.get('/help', requireAuth, (req, res) => res.render('help'));
  // The help text alone, for the help drawer (fetched when it is first opened, see partials/foot.ejs).
  app.get('/help/content', requireAuth, (req, res) => res.render('partials/help-content'));

  // Registered last, after every route — Express's own error-handling convention (a 4-parameter
  // function is what marks this as an error handler rather than a request handler). Anything
  // asyncHandler() forwarded via next(err) (or a synchronous throw in a plain, non-async route)
  // lands here. Previously this just fell through to Express's own built-in default handler — which
  // does send a 500, but ONLY ever logs to console/stderr, invisible to anything that isn't already
  // tailing the container's raw output. That's exactly the gap that meant an uncaught route error
  // (e.g. a Postgres primary-key collision) never showed up in a Tech report (see techReport.js)
  // pulled right after it happened — logged to log_entries here too now, not just the console.
  app.use((err, req, res, next) => {
    console.error(`Unhandled error on ${req.method} ${req.originalUrl}:`, err);
    logSystemEvent(`Unhandled error on ${req.method} ${req.originalUrl}: ${err.stack || err.message}`).catch(() => {});
    if (res.headersSent) return next(err);
    res.status(500).send('Internal Server Error');
  });

  // Each of these async worker-starters does its own real setup (an initial DB read/MQTT connect/
  // history purge/etc.) before settling into a self-perpetuating setInterval loop — none of that
  // startup work is awaited here (every worker starts concurrently rather than serially blocking
  // boot), so a .catch() is the only thing standing between a failure during that startup phase and
  // a bare, hard-to-trace "unhandled promise rejection" warning instead of a clear log line naming
  // which worker failed (the Phase 1 async conversion made these async in the first place; the sync
  // functions below them never had this gap since a thrown error there was never a rejected promise
  // to begin with).
  // A worker whose start fails (the database restarting at the same moment — Unraid updating containers at
  // night — "the database system is shutting down") is tried again: after 10 s, 30 s, 1 min, then every
  // 5 min until it runs. Before, it stayed off until the next restart: no MQTT, no live Loxone values.
  const startWithRetry = (name, fn, attempt = 0) => {
    Promise.resolve().then(fn).then(() => { if (attempt) console.log(`${name}: started (attempt ${attempt + 1}).`); }).catch((err) => {
      const waitS = [10, 30, 60][attempt] || 300;
      console.error(`Failed to start ${name}: ${err.message} — trying again in ${waitS} s.`);
      setTimeout(() => startWithRetry(name, fn, attempt + 1), waitS * 1000).unref?.();
    });
  };
  runBootstrap().catch((err) => console.error('Dynamic security bootstrap failed:', err.message));
  startHealthchecks();
  // The server busy for seconds on end (one long computation) keeps everything waiting, MQTT's keep-alive
  // too: the broker then drops LoxSuite. Logged, so the cause can be found.
  let lagLast = Date.now();
  setInterval(() => {
    const lag = Date.now() - lagLast - 1000;
    if (lag > 3000) console.warn(`[event loop] the server was busy for ${(lag / 1000).toFixed(1)} s without a break.`);
    lagLast = Date.now();
  }, 1000).unref();
  startWithRetry('Mosquitto log tailing', startTailing);
  // Used to self-connect at plain module-load time (see mqttClient.js's own comment on
  // startMqttClient) — now started explicitly here, after db.init(), like every other worker below.
  startWithRetry('MQTT client', () => mqttClient.startMqttClient());
  startUdpServer();
  startWithRetry('monitor collector', startMonitorCollector);
  startWithRetry('log collector', startLogCollector);
  startHardwarePolling();
  startWithRetry('live Loxone connections', startLiveConnections);
  // Energy, vehicles, smart charging, OCPP and the energy manager run only when their module is on
  // (modules.js starts and stops their workers; switching a module needs no restart).
  modules.startEnabledWorkers();
  startWithRetry('MCP clients', () => mcpClient.startMcpClients());
  require('./learningDashboard').startLearningSnapshots();
  // LoxSuite about itself: down time, disk, live connections, quiet MQTT topics, the Loxone program, security
  startWithRetry('system checks', () => require('./systemChecks').startSystemChecks());
  // A restart mid-turn (deploy, crash) abandons any AI Assistant reply still marked 'streaming' —
  // nothing will ever finalize that row otherwise, since the code path that would (routes/aiChat.js's
  // own try/catch around llm.runTurn) never got to run its `finally`-equivalent before the process
  // died. Left alone, the widget would show a reply that looks perpetually "still typing".
  db.prepare(`UPDATE ai_messages SET status = 'error', error = 'Interrupted by a server restart.' WHERE status = 'streaming'`)
    .run()
    .catch((err) => console.error('Failed to clean up interrupted AI messages:', err.message));
  backup.startScheduler();
  scheduledDeviceCommands.startScheduler();
  startVersionCheck();
  startHeartbeat();
  startGeoBlockUpdater();
  
  const port = process.env.PORT || 5582;
  app.listen(port, () => {
    console.log(`LoxSuite listening on port ${port}.`);
  });

  // Self-signed, bootstrapped once by docker-entrypoint.sh into /data/tls — exists purely so
  // Authorize on a Miniserver's edit page can be done over HTTPS (via this port, not the plain-HTTP
  // one above) instead of hitting Loxone cloud's "redirect_uri must be HTTPS or literally
  // http://localhost" rejection (see mcpClient.js). Not required for anything else LoxSuite does;
  // silently skipped if the cert somehow isn't there (e.g. a host without openssl, or /data not
  // writable) rather than failing boot over a feature nothing else depends on.
  const tlsCertPath = '/data/tls/cert.pem';
  const tlsKeyPath = '/data/tls/key.pem';
  if (fs.existsSync(tlsCertPath) && fs.existsSync(tlsKeyPath)) {
    const httpsPort = process.env.HTTPS_PORT || 5583;
    https.createServer({ cert: fs.readFileSync(tlsCertPath), key: fs.readFileSync(tlsKeyPath) }, app).listen(httpsPort, () => {
      console.log(`LoxSuite also listening on HTTPS port ${httpsPort} (self-signed — only needed for Loxone MCP authorization).`);
    });
  }
}

process.on('SIGTERM', () => {
  // publishOffline first — a graceful stop sends a real MQTT DISCONNECT, which tells the broker to
  // discard the registered Will (mqttClient.js's own LWT_TOPIC) without ever publishing it, so
  // without this an intentional restart/stop would leave that status topic frozen on "online"
  // forever instead of reporting the gateway is actually down. A 3s cap either way (a stuck publish
  // waiting on a PUBACK that's never coming, e.g. the broker itself is what's unreachable, must
  // never block the container's own shutdown past its restart policy's grace period) — whichever
  // finishes first still proceeds to the same client.end()/process.exit().
  let settled = false;
  const proceed = () => {
    if (settled) return;
    settled = true;
    const client = mqttClient.getClient();
    if (client) client.end(true, {}, () => process.exit(0));
    else process.exit(0);
  };
  setTimeout(proceed, 3000);
  // OCPP bridges save their state and close their backend connection cleanly (normal 1000 close)
  // alongside the MQTT offline publish, inside the same 3s cap.
  let pending = 3;
  const done = () => { pending -= 1; if (pending === 0) proceed(); };
  shutdownOcppBridges(2000).catch(() => {}).finally(done);
  // KNX gateways publish their retained status "offline" and close their connections (a moment is left
  // for those publishes to leave before the MQTT connection is closed).
  Promise.resolve(require('./knx').stopKnx()).then(() => new Promise((r) => { setTimeout(r, 300); })).catch(() => {}).finally(done);
  mqttClient.publishOffline(done);
});

// A broken/unreachable DB at startup can't be "warned and limped through" the way a missing
// SESSION_SECRET can (see this file's own comment on that near the top) — there's no degraded mode
// that does anything useful without it. Loud and fatal: log the real error and exit non-zero, so
// Docker's own restart policy is what actually recovers instead of a half-started process silently
// accepting connections it can't serve. A real fail-fast connection preflight (retried with
// backoff, clear diagnostics for a bad DB_BACKEND/DATABASE_URL) lands in gateway/src/db/config.js
// once Postgres/MySQL are real options (Phase 4/5 of the db-backend plan) — this is the
// SQLite-only placeholder for that same principle.
main().catch((err) => {
  console.error('Fatal error during startup:', err);
  process.exit(1);
});
