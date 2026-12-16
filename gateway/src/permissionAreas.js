// The four Logs tabs, each its own area so a role can be trusted with one log (e.g. System) but
// not another (e.g. MQTT broker, which can contain client IDs/topics some roles shouldn't see) —
// 'view' and 'edit' mean "see this log" and "export/download it" respectively (there's nothing
// else on a Logs tab to edit; retention itself lives under the single, unrelated 'settings' area).
// Rendered as their own View/Download table in Access Roles (see admin-roles.ejs) rather than
// folded into the main matrix, where a bare "Edit" column would misleadingly suggest they can be
// changed rather than just read back out.
const LOG_AREAS = [
  { key: 'logs_mqtt', label: 'MQTT broker' },
  { key: 'logs_loxone', label: 'Loxone Miniservers' },
  { key: 'logs_loxone_commands', label: 'Loxone commands' },
  { key: 'logs_system', label: 'System' },
  { key: 'logs_notifications', label: 'Notifications' },
];

// The fixed set of view/edit-gated pages (Access Roles' permission matrix). Shared between the
// DB seed (db.js), the permission-check middleware, and the Administration UI so the list only
// exists in one place.
const AREAS = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'monitor', label: 'Monitor' },
  { key: 'miniservers', label: 'Miniservers' },
  { key: 'live_data', label: 'Live Data (Loxone)' },
  { key: 'hardware', label: 'Hardware' },
  { key: 'mqtt_to_loxone', label: 'MQTT → Loxone' },
  { key: 'loxone_to_mqtt', label: 'Loxone → MQTT' },
  { key: 'commands', label: 'Common commands' },
  { key: 'transformations', label: 'Transformations' },
  { key: 'incoming', label: 'Live Data (MQTT)' },
  ...LOG_AREAS,
  { key: 'mqtt_users', label: 'MQTT Users' },
  { key: 'mqtt_roles', label: 'MQTT Roles' },
  { key: 'settings', label: 'Settings' },
  // Edit here means "can grant a whole Access Role access to a dashboard they own" (see
  // dashboards.js's canManageRoleShares) — separate from the plain 'dashboard' area's edit, which
  // only covers a single dashboard's own panels/sharing with individual users. Deliberately not
  // folded into 'dashboard' itself: handing out access to an entire group at once is a bigger,
  // less reversible action than either of those, so a role can be trusted with one but not both.
  { key: 'dashboard_group_share', label: 'Dashboard: share with groups' },
  // Edit here means "can rename/delete a personal dashboard someone else owns, when shared with
  // this user as an editor" (see dashboards.js's canManageDashboard) — normally that stays
  // owner-only no matter how permissive the share is, since deleting someone else's dashboard is
  // a step beyond editing its panels; a role granted this can go that one step further.
  { key: 'dashboard_manage_shared', label: 'Dashboard: rename/delete dashboards shared with you' },
  // A new area added after this app's original baseline — no backfill migration needed for
  // existing installs: loadUserContext.js's canView/canEdit already default to false when a role
  // has no row for a given area, and an Administrator bypasses the matrix entirely via isAdmin. So
  // every existing custom role simply has no access to this until an admin explicitly grants it,
  // which is also the safe default for a brand new AI-powered feature.
  { key: 'ai_chat', label: 'AI Assistant', module: 'ai' },
  // One area per energy module (modules.js) instead of everything hanging off 'miniservers'. Only
  // shown in Access Roles while that module is on; migration 029 copies each role's 'miniservers'
  // rights into these so nobody loses access with the update.
  { key: 'energy', label: 'Energy (meters, prices)', module: 'energy' },
  { key: 'vehicles', label: 'Vehicles & driving', module: 'vehicles' },
  { key: 'charging', label: 'Smart charging (planner, charge log, agenda)', module: 'charging' },
  { key: 'energy_manager', label: 'Energy manager', module: 'energy_manager' },
  { key: 'ocpp', label: 'OCPP & charging costs', module: 'ocpp' },
  // New in the KNX module: no backfill migration (like ai_chat): a role without a row has no access,
  // an Administrator always has (requirePermission lets isAdmin through without a row). Only the legacy
  // SQLite schema (db/legacy-sqlite-schema.js) has a backfillNewAreaPermissions() that adds rows.
  { key: 'knx', label: 'KNX (gateways, group addresses, bus monitor)', module: 'knx' },
  // View = see the Translations page, Edit = translate (Administration > Languages stays admin-only).
  { key: 'translations', label: 'Translate' },
];

// The areas added in 029 (copied from 'miniservers' for existing roles).
const MODULE_AREAS = ['energy', 'vehicles', 'charging', 'energy_manager', 'ocpp'];

const AREA_KEYS = AREAS.map((a) => a.key);

// The main Access Roles matrix renders this (AREAS minus the Logs tabs, which get their own
// View/Download table instead) — kept as a derived list so LOG_AREAS only has to be defined once.
const MAIN_AREAS = AREAS.filter((a) => !LOG_AREAS.includes(a));

// For Access Roles: hide the areas of modules that are switched off (their stored rights stay).
function visibleAreas(list, isOn) { return list.filter((a) => !a.module || isOn(a.module)); }

module.exports = { AREAS, AREA_KEYS, LOG_AREAS, MAIN_AREAS, MODULE_AREAS, visibleAreas };
