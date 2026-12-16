const { execFile } = require('child_process');
const db = require('./db');
const { logSystemEvent } = require('./auditLog');
const { matchedRung } = require('./thresholdLadder');
const { formatDateTime } = require('./dateFormat');

// The five trigger types selectable when creating a rule — kept here since routes/notifications.js
// and this file are the only two places that need the list.
// `module`: only selectable (and only fires) while that module is on — see triggerTypesFor().
const TRIGGER_TYPES = [
  { key: 'monitor_threshold', label: 'Monitor threshold breached', module: 'monitor' },
  { key: 'miniserver_status', label: 'Miniserver online/offline' },
  { key: 'mqtt_client_status', label: 'MQTT client online/offline', module: 'mqtt' },
  { key: 'backup_failed', label: 'Backup failed' },
  { key: 'backup_succeeded', label: 'Backup succeeded' },
  { key: 'firmware_changed', label: 'Miniserver firmware changed' },
  { key: 'gateway_client_firmware_mismatch', label: 'Gateway/Client firmware mismatch' },
  { key: 'loxsuite_update_available', label: 'LoxSuite update available' },
  { key: 'battery_weak', label: 'Loxone device battery weak' },
  { key: 'device_firmware_changed', label: 'Loxone device firmware changed' },
  { key: 'device_offline', label: 'Loxone device online/offline' },
  { key: 'vehicle_source_status', label: 'Vehicle data source failing/recovered', module: 'vehicles' },
  { key: 'knx_gateway_status', label: 'KNX gateway offline for more than 5 minutes / back online', module: 'knx' },
  { key: 'energy_meter_status', label: 'Energy meter (grid/PV/Wallbox) failing/recovered', module: 'energy' },
  { key: 'car_reminder', label: 'Car: plug in / swap reminders', module: 'charging' },
  { key: 'charging_plan', label: 'Car: charging plan warnings (won\'t be ready, trip longer than the battery)', module: 'charging' },
  { key: 'car_climate', label: 'Car: climate at departure (started, failed)', module: 'charging' },
  { key: 'energy_device', label: 'Energy manager: heat pump and solar panels (legionella, tank, fault, defrosting, limit, heartbeat)', module: 'energy_manager' },
  { key: 'system_check', label: 'LoxSuite itself: down time, disk, live connections, quiet MQTT topics, Loxone program saved, security' },
  { key: 'energy_config', label: 'Energy manager: set-up and data quality (links, implausible values, data gaps, advice, settings)', module: 'energy_manager' },
];

// Sending goes through Apprise (https://github.com/caronc/apprise, installed as a CLI in the
// Docker image — see Dockerfile) rather than hand-rolled Teams/Slack/Telegram/SMTP integrations
// of our own: one battle-tested tool that already speaks 100+ services' own APIs correctly
// (retries, rate limits, the right payload shape per service), the same "shell out to the one
// established tool for this" choice already made for offsite backup copies (see backup.js's
// uploadToRclone / rclone). A channel is just a name plus one Apprise URL — e.g.
// `msteams://TokenA/TokenB/TokenC/`, `slack://TokenA/TokenB/TokenC/Channel`,
// `tgram://bottoken/ChatID`, `mailtos://user:pass@smtp.example.com?to=you@example.com` — built by
// following Apprise's own docs for the target service, not something this app tries to construct
// from separate host/token/etc. fields itself.
// -v is required for apprise to actually explain a failure at all — quiet by default, it exits 1
// on a failed send with completely empty stdout/stderr, which would otherwise leave every error
// this app ever surfaces (the admin page's "Send test", a rule's own failure logged via
// logSystemEvent) as a useless generic "Command failed: apprise ...".
function runApprise(url, title, body, notifyType, timeoutMs = 15000, extraArgs = []) {
  return new Promise((resolve, reject) => {
    execFile('apprise', ['-t', title, '-b', body, '-n', notifyType, '-v', ...extraArgs, url], { timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        // apprise's own -v logging actually writes to stdout (confirmed by testing — despite most
        // CLI conventions putting diagnostic/log output on stderr), so that's checked first here;
        // stderr is still passed as a fallback in case a future apprise version changes that.
        reject(new Error(extractAppriseError(stdout) || extractAppriseError(stderr) || err.message || 'apprise failed'));
        return;
      }
      resolve();
    });
  });
}

// apprise -v logs each line as "<timestamp> - <LEVEL> - <message>" — strips that down to just the
// message, and to just the last WARNING/ERROR line specifically (earlier INFO lines are just
// "loading this plugin"/"querying that URL" noise, not the actual reason it failed).
function extractAppriseError(output) {
  const lines = (output || '').toString().trim().split('\n').filter(Boolean);
  const relevant = lines.filter((l) => / - (WARNING|ERROR) - /.test(l));
  const line = relevant[relevant.length - 1] || lines[lines.length - 1];
  if (!line) return null;
  const match = line.match(/ - (?:WARNING|ERROR) - (.*)$/);
  return match ? match[1] : line;
}

function apLevel(severity) {
  // Apprise's own -n values — most services map these to a color/icon/prefix on their end.
  return severity === 'critical' ? 'failure' : severity === 'warning' ? 'warning' : 'info';
}

function renderBody(event) {
  if (!event.fields || event.fields.length === 0) return event.message;
  return `${event.message}\n\n${event.fields.map((f) => `${f.label}: ${f.value}`).join('\n')}`;
}

// One optional {title, body} override per trigger_type (see db.js's migrateNotificationTemplatesSetting
// and admin-notifications.ejs's own "Message templates" card) — {{title}}/{{message}}/{{severity}}
// plus every one of this event's own fields[].label are available as {{placeholders}}, substituted
// against the SAME event data every check* function already builds below, so a custom template
// never needs its own separate variable-gathering step.
async function getNotificationTemplates() {
  const row = await db.prepare('SELECT notification_templates FROM gateway_settings WHERE id = 1').get();
  try {
    const parsed = JSON.parse((row && row.notification_templates) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

async function saveNotificationTemplates(templates) {
  await db.prepare('UPDATE gateway_settings SET notification_templates = ? WHERE id = 1').run(JSON.stringify(templates));
}

// Exported separately from getNotificationTemplates/applyTemplate so the admin page's own live
// preview (client-side) and this real send path substitute the exact same placeholders the exact
// same way — one JS implementation, not a second one re-typed into the view for the preview box.
function substituteTemplate(text, context) {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, key) => (
    Object.prototype.hasOwnProperty.call(context, key) ? String(context[key]) : whole
  ));
}

// Sample event data per trigger type, used ONLY for the admin page's own template preview (never
// actually sent anywhere) — mirrors exactly what each check*/fireRule call site below builds for a
// REAL event, so the preview's available {{placeholders}} always match what a real notification
// would actually have to substitute.
const TEMPLATE_PREVIEW_SAMPLES = {
  car_reminder: {
    title: 'Car not plugged in',
    message: 'Tomorrow 07:00 work (±20 kWh). Plugging in now saves about € 1.70 compared to fuel; it charges 02:00–04:45 at € 0.24/kWh.',
    severity: 'info',
    fields: [{ label: 'Vehicle', value: 'Skoda' }, { label: 'Departure', value: 'Mon 07:00' }],
  },
  charging_plan: {
    title: 'Skoda: trip longer than the battery',
    message: 'Saturday 08:55 birthday, Utrecht needs about 38.8 kWh; the battery holds 26 kWh. It will be full before you leave; the rest is driven on fuel.',
    severity: 'warning',
    fields: [{ label: 'Vehicle', value: 'Skoda' }, { label: 'Trip', value: 'Utrecht' }],
  },
  system_check: {
    title: 'MQTT: topics gone quiet',
    message: 'shellies/plug-1/relay/0/power (Kitchen plug, last 47 min ago) — normally every few minutes. Is the device or the bridge that publishes them still running?',
    severity: 'warning',
    fields: [],
  },
  energy_config: {
    title: 'Heat pump: power use not linked',
    message: 'Link "Meter WarmtePomp" as the heat pump\'s electric power (or give the consumer "heat pump" in the energy manager that meter) for COP, SCOP and advice.',
    severity: 'warning',
    fields: [{ label: 'Device', value: 'Heat pump' }],
  },
  energy_device: {
    title: 'Heat pump: legionella overdue',
    message: 'The tank was last held at 60 °C 9 days ago (every 7 days). Planned: Saturday 11:00–13:00 on solar.',
    severity: 'warning',
    fields: [{ label: 'Device', value: 'Heat pump' }],
  },
  car_climate: {
    title: 'Skoda: Climate started',
    message: 'Air conditioning started at 20 °C for "Work" (leave 07:40).',
    severity: 'info',
    fields: [{ label: 'Vehicle', value: 'Skoda' }, { label: 'Trip', value: 'Work' }, { label: 'Temperature', value: '20 °C' }],
  },
  energy_meter_status: {
    title: 'Solar (PV) meter: failing',
    message: 'The Solar (PV) meter has stopped reporting: no value from the Miniserver for over 10 minutes.',
    severity: 'warning',
    fields: [{ label: 'Meter', value: 'Solar (PV)' }, { label: 'Status', value: 'failing' }],
  },
  knx_gateway_status: {
    title: 'KNX gateway Villa: offline',
    message: 'The KNX gateway "Villa" has been offline for more than 5 minutes: The gateway did not answer.',
    severity: 'warning',
    fields: [{ label: 'Gateway', value: 'Villa' }, { label: 'Status', value: 'offline' }, { label: 'Detail', value: 'The gateway did not answer.' }],
  },
  vehicle_source_status: {
    title: 'Skoda: data source failing',
    message: 'The Home Assistant data source of vehicle "Skoda" is failing: no update for 3 h (limit 2 h).',
    severity: 'warning',
    fields: [{ label: 'Vehicle', value: 'Skoda' }, { label: 'Source', value: 'Home Assistant' }, { label: 'Status', value: 'failing' }, { label: 'Detail', value: 'no update for 3 h (limit 2 h)' }],
  },
  monitor_threshold: {
    title: 'Living room temp: threshold breached',
    message: 'Living room temp is now > 25 (current: 26.4).',
    severity: 'warning',
    fields: [{ label: 'Monitor', value: 'Living room temp' }, { label: 'Current value', value: 26.4 }, { label: 'Threshold', value: '> 25' }],
  },
  miniserver_status: {
    title: 'Miniserver Villa: offline',
    message: 'Miniserver "Miniserver Villa" (192.168.1.10) is now offline.',
    severity: 'critical',
    fields: [{ label: 'Miniserver', value: 'Miniserver Villa' }, { label: 'Host', value: '192.168.1.10' }, { label: 'Status', value: 'offline' }],
  },
  firmware_changed: {
    title: 'Miniserver Villa: firmware changed',
    message: 'Miniserver "Miniserver Villa" firmware changed from 15.2.3.1 to 15.3.1.2.',
    severity: 'info',
    fields: [{ label: 'Miniserver', value: 'Miniserver Villa' }, { label: 'Previous version', value: '15.2.3.1' }, { label: 'New version', value: '15.3.1.2' }],
  },
  gateway_client_firmware_mismatch: {
    title: 'Gateway/Client: firmware mismatch',
    message: 'Gateway "Miniserver Villa" is running 15.3.1.2, Client "Pool House" is running 15.2.3.1 — both are online and running, but their firmware doesn\'t match.',
    severity: 'warning',
    fields: [{ label: 'Gateway', value: 'Miniserver Villa (15.3.1.2)' }, { label: 'Client', value: 'Pool House (15.2.3.1)' }],
  },
  loxsuite_update_available: {
    title: 'LoxSuite v0.11.0 available',
    message: 'A newer LoxSuite release (v0.11.0) is available on GitHub — currently running v0.10.1-alpha.1.',
    severity: 'info',
    fields: [{ label: 'Running version', value: 'v0.10.1-alpha.1' }, { label: 'Latest version', value: 'v0.11.0' }],
  },
  mqtt_client_status: {
    title: 'shelly-plug-1: disconnected',
    message: 'MQTT client "shelly-plug-1" is now disconnected.',
    severity: 'warning',
    fields: [{ label: 'Client', value: 'shelly-plug-1' }, { label: 'Status', value: 'disconnected' }],
  },
  backup_failed: {
    title: 'Backup failed',
    message: 'rclone exited with code 1: connection refused.',
    severity: 'critical',
    fields: [{ label: 'Step', value: 'offsite copy' }],
  },
  backup_succeeded: {
    title: 'Backup succeeded',
    message: 'Backup completed successfully (scheduled backup).',
    severity: 'info',
    fields: [{ label: 'Step', value: 'scheduled backup' }],
  },
  battery_weak: {
    title: 'Hallway motion sensor: battery weak',
    message: '"Hallway motion sensor" on "Miniserver Villa" reports a weak battery (18%).',
    severity: 'warning',
    fields: [
      { label: 'Device', value: 'Hallway motion sensor' }, { label: 'Miniserver', value: 'Miniserver Villa' },
      { label: 'Battery', value: '18%' }, { label: 'Too weak to update', value: 'No' },
    ],
  },
  device_firmware_changed: {
    title: 'Kitchen Shelly: firmware changed',
    message: '"Kitchen Shelly" on "Miniserver Villa" firmware changed from 1.2.0 to 1.3.0.',
    severity: 'info',
    fields: [
      { label: 'Device', value: 'Kitchen Shelly' }, { label: 'Miniserver', value: 'Miniserver Villa' },
      { label: 'Previous version', value: '1.2.0' }, { label: 'New version', value: '1.3.0' },
    ],
  },
  device_offline: {
    title: 'Garden sensor: offline',
    message: '"Garden sensor" on "Miniserver Villa" is now offline.',
    severity: 'warning',
    fields: [{ label: 'Device', value: 'Garden sensor' }, { label: 'Miniserver', value: 'Miniserver Villa' }, { label: 'Status', value: 'offline' }],
  },
};

async function applyTemplate(event, triggerType) {
  const tpl = (await getNotificationTemplates())[triggerType];
  if (!tpl || (!tpl.title && !tpl.body)) return event;
  const context = { title: event.title, message: event.message, severity: event.severity };
  (event.fields || []).forEach((f) => { context[f.label] = f.value; });
  return {
    ...event,
    title: tpl.title ? substituteTemplate(tpl.title, context) : event.title,
    // A custom body fully replaces the auto-appended field list below it (renderBody) — the
    // template itself is expected to reference whichever fields it cares about by name instead.
    message: tpl.body ? substituteTemplate(tpl.body, context) : event.message,
    fields: tpl.body ? [] : event.fields,
  };
}

const TELEGRAM_SEVERITY_EMOJI = { critical: '\u{1F534}', warning: '\u{1F7E0}', info: 'ℹ️' };

// The installed apprise's major version (cached): 2.x (in the Docker image since October 2026)
// converts Markdown into Telegram's own flavour itself — it bolds the title, and escapes what each
// Telegram parse mode needs — while 1.x sent our text as it was. Unknown (no answer): taken as 2.
let appriseMajorP = null;
function appriseMajor() {
  if (!appriseMajorP) {
    appriseMajorP = new Promise((resolve) => {
      execFile('apprise', ['--version'], { timeout: 5000 }, (err, stdout) => {
        const m = /v?(\d+)\.\d+/.exec(String(stdout || ''));
        resolve(m ? Number(m[1]) : 2);
      });
    });
  }
  return appriseMajorP;
}

// Pure: text that Markdown (CommonMark) shows exactly as written — every character that could
// start formatting, a list or a heading escaped (CommonMark allows a backslash before any ASCII
// punctuation; apprise 2.x turns that into what Telegram's parse mode needs).
function escapeCommonMark(text) {
  return String(text).replace(/([\\`*_{}[\]()<>#+\-.!|~&])/g, '\\$1');
}

// Pure: what goes to apprise for a Telegram channel. apprise 2.x: Markdown in (-i markdown), the
// title plain (apprise bolds it), field labels in italics, and MarkdownV2 out — V2, because there
// an escaped character inside bold/italic stays escaped, where legacy Markdown v1 ends the bold
// at the first escaped '*' ("can't parse entities: can't find end of the entity"). apprise 1.x: as
// before, our own legacy-Markdown (v1) text.
function telegramMessage(event, url, major = 2) {
  const emoji = TELEGRAM_SEVERITY_EMOJI[event.severity] || TELEGRAM_SEVERITY_EMOJI.info;
  if (major < 2) return { url: ensureTelegramMarkdown(url, 'v1'), title: renderTelegramTitle(event), body: renderTelegramBody(event), args: [] };
  const message = escapeCommonMark(event.message);
  const fields = (event.fields || []).map((f) => `*${escapeCommonMark(f.label)}:* ${escapeCommonMark(f.value)}`).join('\n');
  return {
    url: ensureTelegramMarkdown(url, 'v2'),
    title: `${emoji} ${escapeCommonMark(event.title)}`,
    body: fields ? `${message}\n\n${fields}` : message,
    args: ['-i', 'markdown'],
  };
}

function isTelegramUrl(url) {
  return /^tgram:\/\//i.test(url || '');
}

// apprise 1.x: its Telegram plugin sends the message as Markdown once the URL says so (see
// ensureTelegramMarkdown below) — legacy Markdown (mdv=v1), since v1 only treats `_*\`[` as
// special, so real content (a monitor label, a raw value) needs far less escaping.
function escapeTelegramMarkdown(text) {
  return String(text).replace(/([_*`[])/g, '\\$1');
}

function renderTelegramTitle(event) {
  const emoji = TELEGRAM_SEVERITY_EMOJI[event.severity] || TELEGRAM_SEVERITY_EMOJI.info;
  return `${emoji} *${escapeTelegramMarkdown(event.title)}*`;
}

function renderTelegramBody(event) {
  const message = escapeTelegramMarkdown(event.message);
  if (!event.fields || event.fields.length === 0) return message;
  const fieldLines = event.fields.map((f) => `_${escapeTelegramMarkdown(f.label)}:_ ${escapeTelegramMarkdown(f.value)}`).join('\n');
  return `${message}\n\n${fieldLines}`;
}

// Applied at send time (not just when a channel is first saved) so an already-configured Telegram
// channel gets the nicer formatting immediately too, without needing to re-save it — appends
// rather than replaces so a URL someone already hand-edited with its own format= keeps that choice.
function ensureTelegramMarkdown(url, mdv = 'v1') {
  if (/[?&]format=/.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + 'format=markdown&mdv=' + mdv;
}

async function sendToChannel(channel, event) {
  if (!channel.url) throw new Error('This channel has no Apprise URL configured.');
  // LoxSuite's own web push (the app on the phone's home screen) instead of Apprise.
  const webPush = require('./webPush');
  if (webPush.isPushUrl(channel.url)) {
    const target = webPush.parseTarget(channel.url);
    if (!target) throw new Error('Push URL must be loxsuite-push://all or loxsuite-push://user/<id>.');
    await webPush.send(target, webPush.eventToPayload(event));
    return;
  }
  if (isTelegramUrl(channel.url)) {
    const m = telegramMessage(event, channel.url, await appriseMajor());
    await runApprise(m.url, m.title, m.body, apLevel(event.severity), 15000, m.args);
    return;
  }
  await runApprise(channel.url, event.title, renderBody(event), apLevel(event.severity));
}

// Exercised directly by the Notifications admin page's own "Send test" button per channel — same
// send path a real rule uses, just with a canned event, so a successful test is a genuine
// end-to-end proof the URL actually works rather than just "it looks like a URL".
async function sendTestMessage(channel) {
  await sendToChannel(channel, {
    title: 'Test notification',
    message: 'This is a test message from LoxSuite — if you can read this, the channel is configured correctly.',
    severity: 'info',
    fields: [{ label: 'Channel', value: channel.name }, { label: 'Sent at', value: formatDateTime(new Date().toISOString()) }],
    timestamp: new Date().toISOString(),
  });
}

// Exercised by the Message templates card's own per-template "Send test" — builds a canned event
// from this trigger type's own TEMPLATE_PREVIEW_SAMPLES entry (the exact same sample data the
// admin page's own live preview renders against), then runs it through the SAVED template
// (applyTemplate) so a real send actually reflects the current title/body override, not just the
// trigger's stock wording — same "genuine end-to-end proof" reasoning as sendTestMessage's own
// per-channel test just above.
async function sendTemplateTestMessage(channel, triggerType) {
  const sample = TEMPLATE_PREVIEW_SAMPLES[triggerType];
  if (!sample) throw new Error('Unknown trigger type.');
  const event = await applyTemplate({
    title: sample.title,
    message: sample.message,
    severity: sample.severity,
    fields: sample.fields,
    timestamp: new Date().toISOString(),
  }, triggerType);
  await sendToChannel(channel, event);
}

// ---- Rule dispatch ----

async function getChannelsForRule(ruleId) {
  return db.prepare(`
    SELECT nc.* FROM notification_channels nc
    JOIN notification_rule_channels nrc ON nrc.channel_id = nc.id
    WHERE nrc.rule_id = ? AND nc.enabled = 1
  `).all(ruleId);
}

// Every user who personally opted into this rule from their own Profile page (see
// notification_rule_subscribers, set by routes/profile.js), and actually has a channel URL of
// their own configured — a subscription with no URL yet has nowhere to send to, so it's silently
// skipped here rather than surfaced as a failure (there's nothing to retry or fix on this end;
// the user just hasn't filled in their channel yet).
async function getSubscriberChannelsForRule(ruleId) {
  // Per subscription the user chooses where it goes (Profile > Notifications): their own channel,
  // push to their devices (the app), or both. NULL = both.
  const rows = await db.prepare(`
    SELECT users.id, users.username, users.notify_url AS url, users.push_on, nrs.via FROM notification_rule_subscribers nrs
    JOIN users ON users.id = nrs.user_id
    WHERE nrs.rule_id = ?
  `).all(ruleId);
  return subscriberTargets(rows);
}

// Pure: subscriber rows -> delivery targets ({ id, username, url, kind }).
function subscriberTargets(rows) {
  const out = [];
  for (const r of rows) {
    const via = r.via === 'channel' || r.via === 'push' ? r.via : 'both';
    const url = String(r.url || '').trim();
    const urlIsPush = /^loxsuite-push:\/\//i.test(url);
    if (url && via !== (urlIsPush ? 'channel' : 'push')) out.push({ id: r.id, username: r.username, url, kind: urlIsPush ? 'push' : 'channel' });
    if (Number(r.push_on) === 1 && via !== 'channel' && !urlIsPush) out.push({ id: r.id, username: r.username, url: `loxsuite-push://user/${r.id}`, kind: 'push' });
  }
  return out;
}

// Pure, in place: drop a target whose URL is already there, and personal push targets
// (loxsuite-push://user/<id>) when loxsuite-push://all is one of them.
function dedupeTargets(targets) {
  const norm = (u) => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
  const all = targets.some((t) => norm(t.url) === 'loxsuite-push://all');
  const kept = new Set();
  const out = targets.filter((t) => {
    const u = norm(t.url);
    if ((all && u.startsWith('loxsuite-push://user/')) || kept.has(u)) return false;
    kept.add(u);
    return true;
  });
  targets.splice(0, targets.length, ...out);
  return targets;
}

// One row per logical event (not per channel/subscriber delivery below — a rule with 3 channels
// is still one alert, not three) — the Notification Center's own persisted history, independent of
// whether any channel is even configured or a send succeeds. See db.js's notification_events
// comment for why rule_id carries no REFERENCES/cascade.
async function recordNotificationEvent(event, opts) {
  await db.prepare(
    'INSERT INTO notification_events (event_type, severity, title, message, source_id, source_label, source_ref, rule_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    opts.eventType,
    event.severity || 'info',
    event.title,
    event.message,
    event.sourceId != null ? event.sourceId : null,
    event.sourceLabel || null,
    event.sourceRef != null ? event.sourceRef : null,
    opts.ruleId != null ? opts.ruleId : null,
    event.timestamp || new Date().toISOString()
  );
}

// Delivery retry schedule. Apprise itself already retries at each target service's own API level,
// but if the apprise invocation as a WHOLE fails (a timeout, the box briefly offline, a 5xx it
// gives up on) the send was simply lost before this change — the event still sat in the
// Notification Center, but nothing ever reached Telegram. These are the delays (ms) before each
// follow-up attempt after the initial one; running out of them means giving up. Deliberately short
// and few — a handful of minutes rides out the typical transient blip without turning a genuinely
// wrong channel URL into an endless retry storm.
const DELIVERY_RETRY_DELAYS_MS = [30 * 1000, 2 * 60 * 1000, 5 * 60 * 1000];

// attempt is 1-based (1 = the initial try). Returns the ms to wait before the NEXT attempt, or null
// when no attempts are left. Pure, so a test can pin the schedule without real timers.
function retryDelayMs(attempt) {
  return DELIVERY_RETRY_DELAYS_MS[attempt - 1] ?? null;
}

// Sends one event to one target ({ name, url }), retrying a transient failure on the backoff above
// before giving up. Detached (never awaited by fireRule) so a slow or retrying send never stalls
// the poller that fired the rule, and each target is independent of the others. Owns its own
// delivery-status bookkeeping on the rule row (migration 015): ANY success stamps last_sent_at and
// clears the error; a FINAL give-up records last_error. Never throws — a rejection here would be an
// unhandled one.
async function deliverWithRetry(rule, target, event, attempt = 1) {
  try {
    await sendToChannel(target, event);
    await logSystemEvent(`Notification "${rule.name}" sent via "${target.name}"${attempt > 1 ? ` (attempt ${attempt})` : ''}.`);
    await db.prepare('UPDATE notification_rules SET last_sent_at = ?, last_error = NULL, last_error_at = NULL WHERE id = ?')
      .run(new Date().toISOString(), rule.id);
  } catch (err) {
    const delay = retryDelayMs(attempt);
    await logSystemEvent(`Notification "${rule.name}" via "${target.name}" failed (attempt ${attempt}${delay === null ? ', giving up' : ', will retry'}): ${err.message}`);
    if (delay === null) {
      await db.prepare('UPDATE notification_rules SET last_error = ?, last_error_at = ? WHERE id = ?')
        .run(`${target.name}: ${err.message}`, new Date().toISOString(), rule.id);
      return;
    }
    const timer = setTimeout(() => { deliverWithRetry(rule, target, event, attempt + 1).catch(() => {}); }, delay);
    timer.unref?.();
  }
}

// record: false when the event is already in the bell (notifyBell records it once for every rule)
async function fireRule(rule, rawEvent, { record = true } = {}) {
  const event = await applyTemplate(rawEvent, rule.trigger_type);
  if (record) await recordNotificationEvent(event, { eventType: rule.trigger_type, ruleId: rule.id });

  // sendToChannel only needs { name, url }, so channels and personal subscribers collapse to the
  // same target shape and share one delivery path (and the same retry behaviour).
  const targets = [];
  for (const channel of await getChannelsForRule(rule.id)) {
    targets.push({ name: channel.name, url: channel.url });
  }
  for (const subscriber of await getSubscriberChannelsForRule(rule.id)) {
    targets.push({ name: subscriber.kind === 'push' ? `${subscriber.username}'s devices (push)` : `${subscriber.username}'s notifications`, url: subscriber.url });
  }

  // A push to all devices already reaches every subscriber's devices, and the same URL twice is one
  // send (the devices themselves are deduplicated in webPush.send).
  dedupeTargets(targets);

  // Detached on purpose — a slow or retrying send to one target must not hold up the others or the
  // poller that fired this rule. Delivery status on the rule row is maintained inside
  // deliverWithRetry. A rule with no targets just records the event above; its "no channel" state
  // is surfaced by its own badge, not treated as a delivery error.
  for (const target of targets) {
    deliverWithRetry(rule, target, event).catch(() => {});
  }
}

// For the rule forms: every type (existing rules still need their label), with `off` set for the
// types of modules that are switched off so the dropdowns leave them out.
function triggerTypesFor() {
  const { isOn } = require('./modules');
  return TRIGGER_TYPES.map((t) => ({ ...t, off: !!(t.module && !isOn(t.module)) }));
}

async function getRulesByTrigger(triggerType) {
  // A rule whose module is switched off (Administration > Modules) doesn't fire; it stays stored.
  const t = TRIGGER_TYPES.find((x) => x.key === triggerType);
  if (t?.module && !require('./modules').isOn(t.module)) return [];
  return db.prepare('SELECT * FROM notification_rules WHERE trigger_type = ? AND enabled = 1').all(triggerType);
}

async function updateRuleState(ruleId, state) {
  await db.prepare('UPDATE notification_rules SET last_state = ? WHERE id = ?').run(JSON.stringify(state), ruleId);
}

function compareThreshold(value, operator, threshold) {
  switch (operator) {
    case 'gt': return value > threshold;
    case 'gte': return value >= threshold;
    case 'lt': return value < threshold;
    case 'lte': return value <= threshold;
    case 'eq': return value === threshold;
    default: return false;
  }
}

function operatorLabel(operator) {
  return { gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '=' }[operator] || operator;
}

// Called by monitorCollector.js after every newly-recorded *numeric* reading (by id, not the full
// row — insertHistory() is a hot path shared by every MQTT message and Loxone poll, so the monitor
// itself is only fetched below once a rule actually matches, rather than on every single reading
// regardless of whether any rule cares about it). last_state tracks whether this specific rule was
// already breached so only the ok->breached (and, opt-in, breached->ok) *transition* fires —
// without it, a monitor sitting above its threshold for hours would re-notify on every single
// reading instead of once when it first crossed the line.
async function checkMonitorThreshold(monitorId, numericValue) {
  const allRules = await getRulesByTrigger('monitor_threshold');
  const rules = allRules.filter((rule) => Number(JSON.parse(rule.config || '{}').monitor_id) === monitorId);
  if (rules.length === 0) return;
  const monitor = await db.prepare('SELECT id, label FROM monitors WHERE id = ?').get(monitorId);
  if (!monitor) return;

  for (const rule of rules) {
    const cfg = JSON.parse(rule.config || '{}');
    const state = JSON.parse(rule.last_state || '{}');
    const breached = compareThreshold(numericValue, cfg.operator, Number(cfg.value));
    if (breached === !!state.breached) continue;
    await updateRuleState(rule.id, { breached });

    if (breached) {
      await fireRule(rule, {
        title: `${monitor.label}: threshold breached`,
        message: `${monitor.label} is now ${operatorLabel(cfg.operator)} ${cfg.value} (current: ${numericValue}).`,
        severity: 'warning',
        fields: [
          { label: 'Monitor', value: monitor.label },
          { label: 'Current value', value: numericValue },
          { label: 'Threshold', value: `${operatorLabel(cfg.operator)} ${cfg.value}` },
        ],
        sourceId: monitor.id,
        sourceLabel: monitor.label,
        timestamp: new Date().toISOString(),
      });
    } else if (cfg.notify_on_recover) {
      await fireRule(rule, {
        title: `${monitor.label}: back to normal`,
        message: `${monitor.label} is no longer ${operatorLabel(cfg.operator)} ${cfg.value} (current: ${numericValue}).`,
        severity: 'info',
        fields: [{ label: 'Monitor', value: monitor.label }, { label: 'Current value', value: numericValue }],
        sourceId: monitor.id,
        sourceLabel: monitor.label,
        timestamp: new Date().toISOString(),
      });
    }
  }
}

// A monitor's OWN threshold ladder (monitors.config.thresholds, the Monitor detail page's own
// chart — see thresholdLadder.js) firing a notification when a reading enters a rung marked
// notify:true, entirely separate from the monitor_threshold rule above: no rule to create, no
// channel to pick — the user just checks a box on the threshold row itself, and it lands straight
// in the Notification Center (rule_id NULL below — see db.js's notification_events comment for
// why). Deliberately NOT evaluated against a dashboard panel's own ladder — a monitor can sit on
// several panels each with a different ladder, so there's no single unambiguous one to check
// there; only this page's own ladder is unambiguous.
//
// lastMatchedRung is in-memory only (keyed by monitor id -> last matched rung's numeric *value*,
// not array index — an index would misfire if the ladder itself is reordered/edited) — same
// simplicity/tradeoff as the existing lastAutoReconnectAt Map in monitorCollector.js: resets on a
// process restart, which can cost at most one possibly-redundant or (rarely) missed notification
// right after a restart, not an ongoing correctness issue.
const lastMatchedRung = new Map();
async function checkThresholdLadderNotify(monitorId, numericValue) {
  const monitor = await db.prepare('SELECT id, label, config FROM monitors WHERE id = ?').get(monitorId);
  if (!monitor) return;

  let config;
  try { config = JSON.parse(monitor.config || '{}'); } catch (err) { return; }
  const ladder = config.thresholds;
  if (!ladder || ladder.length === 0) return;

  const rung = matchedRung(numericValue, ladder);
  const rungKey = rung ? rung.value : null;
  const hadPrevious = lastMatchedRung.has(monitorId);
  const previousKey = lastMatchedRung.get(monitorId);
  lastMatchedRung.set(monitorId, rungKey);
  // No baseline to compare against yet (nothing to "transition" from), so the first reading ever
  // seen for a monitor never fires — same reasoning as checkFirmwareChanged's own !miniserver.
  // firmware_version guard just below: without it, `null === undefined` is false, so a monitor
  // that starts out below every rung (rungKey null) would wrongly look like a transition on read 1.
  if (!hadPrevious) return;
  if (rungKey === previousKey) return; // still in the same rung (or still below every rung)
  if (!rung || !rung.notify) return;

  await recordNotificationEvent({
    title: `${monitor.label}: ${rung.value}`,
    message: `${monitor.label} reached ${rung.value} (current: ${numericValue}).`,
    severity: 'warning',
    sourceId: monitor.id,
    sourceLabel: monitor.label,
    timestamp: new Date().toISOString(),
  }, { eventType: 'threshold_ladder', ruleId: null });
}

// Called by healthcheck.js's checkMiniserver whenever a poll's outcome differs from the status
// already on record. A rule left scoped to "any Miniserver" (cfg.miniserver_id unset) still tracks
// each one's last-known status independently — keyed by id in last_state — rather than one shared
// flag that would otherwise misfire ("already notified") the moment a second, unrelated Miniserver
// changes state first.
async function checkMiniserverStatus(miniserver, newStatus) {
  for (const rule of await getRulesByTrigger('miniserver_status')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.miniserver_id && Number(cfg.miniserver_id) !== miniserver.id) continue;

    const state = JSON.parse(rule.last_state || '{}');
    const key = String(miniserver.id);
    if (state[key] === newStatus) continue;
    await updateRuleState(rule.id, { ...state, [key]: newStatus });

    // 'auth_failed' reads oddly as raw status text ("is now auth_failed") next to the naturally
    // readable 'online'/'offline' — a friendlier phrase just for the message body, without
    // changing newStatus itself (still what's compared/stored in last_state above).
    const statusPhrase = newStatus === 'auth_failed' ? 'rejecting its configured credentials' : newStatus;
    await fireRule(rule, {
      title: `${miniserver.name}: ${newStatus === 'auth_failed' ? 'Auth failed' : newStatus}`,
      message: `Miniserver "${miniserver.name}" (${miniserver.host}) is now ${statusPhrase}.`,
      severity: (newStatus === 'offline' || newStatus === 'auth_failed') ? 'critical' : 'info',
      fields: [{ label: 'Miniserver', value: miniserver.name }, { label: 'Host', value: miniserver.host }, { label: 'Status', value: newStatus }],
      sourceId: miniserver.id,
      sourceLabel: miniserver.name,
      timestamp: new Date().toISOString(),
    });
  }
}

// Called by healthcheck.js's checkMiniserver on the SUCCESS path only, right after
// checkMiniserverStatus — comparing the freshly-fetched version string against whatever was
// already on record before this tick's UPDATE overwrites it. Loxone doesn't expose a plain
// update-available flag over HTTP (see the Miniservers page's own "Check for update" button and
// its tooltip explaining exactly this), so this deliberately only detects that the version
// CHANGED, not that a newer one is available — an honest, checkable signal instead of a guess at
// an external release feed this app doesn't talk to. No last_state needed: the version-string
// comparison itself already IS the transition check, no separate persisted flag required.
async function checkFirmwareChanged(miniserver, newVersion) {
  // The !miniserver.firmware_version guard matters — without it, a brand-new Miniserver's very
  // first successful read (previous version genuinely unknown, not "unchanged") would look like a
  // change from nothing and fire a spurious alert.
  if (!newVersion || !miniserver.firmware_version || newVersion === miniserver.firmware_version) return;

  for (const rule of await getRulesByTrigger('firmware_changed')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.miniserver_id && Number(cfg.miniserver_id) !== miniserver.id) continue;

    await fireRule(rule, {
      title: `${miniserver.name}: firmware changed`,
      message: `Miniserver "${miniserver.name}" firmware changed from ${miniserver.firmware_version} to ${newVersion}.`,
      severity: 'info',
      fields: [
        { label: 'Miniserver', value: miniserver.name },
        { label: 'Previous version', value: miniserver.firmware_version },
        { label: 'New version', value: newVersion },
      ],
      sourceId: miniserver.id,
      sourceLabel: miniserver.name,
      timestamp: new Date().toISOString(),
    });
  }
}

// Called once per healthcheck sweep (see healthcheck.js's checkAllMiniservers), after every
// Miniserver's own row has already been updated with this cycle's fresh status/firmware_version/
// plc_state. A Gateway and its Client Miniservers (see the "Gateway Client setup" section on the
// Miniserver edit page) share one merged Loxone Config project and are expected to run identical
// firmware — a mismatch usually means one side didn't get updated when the other did. Scoped to
// pairs where BOTH sides are confirmed PLC state 5 ("Running", see PLC_STATE_LABELS in
// miniservers.ejs) rather than just "online": a Miniserver mid-boot/mid-update can briefly report
// a stale or blank firmware_version, which would otherwise misfire this the moment either side
// restarts — exactly the situation an update is already in progress for, not a real mismatch to
// alert on. State is tracked per rule (last_state, keyed by Client id) the same way
// checkMiniserverStatus tracks per-Miniserver status above, so a rule scoped to "any Gateway"
// still tracks each Gateway/Client pair's own mismatched/not-mismatched flag independently, and a
// resolved mismatch clears cleanly so a later, genuinely new one can fire again.
async function checkGatewayClientFirmwareMismatch() {
  const rules = await getRulesByTrigger('gateway_client_firmware_mismatch');
  if (rules.length === 0) return;

  const clients = await db.prepare('SELECT * FROM miniservers WHERE gateway_client_of IS NOT NULL').all();
  const selectMiniserver = db.prepare('SELECT * FROM miniservers WHERE id = ?');
  const pairs = (await Promise.all(clients.map(async (client) => ({ client, gateway: await selectMiniserver.get(client.gateway_client_of) }))))
    .filter((pair) => pair.gateway);
  if (pairs.length === 0) return;

  for (const rule of rules) {
    const cfg = JSON.parse(rule.config || '{}');
    const state = JSON.parse(rule.last_state || '{}');
    let stateChanged = false;

    for (const { client, gateway } of pairs) {
      if (cfg.miniserver_id && Number(cfg.miniserver_id) !== gateway.id) continue;

      const bothRunning = gateway.plc_state === '5' && client.plc_state === '5';
      const mismatched = !!(bothRunning && gateway.firmware_version && client.firmware_version
        && gateway.firmware_version !== client.firmware_version);

      const key = String(client.id);
      if (!!state[key] === mismatched) continue; // no transition for this pair
      state[key] = mismatched;
      stateChanged = true;
      if (!mismatched) continue; // silently cleared — no "back in sync" notification

      await fireRule(rule, {
        title: `${gateway.name}/${client.name}: firmware mismatch`,
        message: `Gateway "${gateway.name}" is running ${gateway.firmware_version}, Client "${client.name}" is running ${client.firmware_version} — both are online and running, but their firmware doesn't match.`,
        severity: cfg.severity || 'warning',
        fields: [
          { label: 'Gateway', value: `${gateway.name} (${gateway.firmware_version})` },
          { label: 'Client', value: `${client.name} (${client.firmware_version})` },
        ],
        sourceId: client.id,
        sourceLabel: client.name,
        timestamp: new Date().toISOString(),
      });
    }

    if (stateChanged) await updateRuleState(rule.id, state);
  }
}

// Called by versionCheck.js whenever its own daily GitHub tags check finds a latest tag that
// differs from the version currently running (see that file for why this is a plain string
// inequality, not real semver ranking). No per-instance scoping needed — there's only ever one
// LoxSuite install to be "this rule" about, so unlike the trigger types above, a rule here has
// nothing in its own config to match against. last_state just remembers the last version already
// notified about, so this doesn't refire on every one of versionCheck's daily re-checks — only
// once a genuinely different tag shows up.
async function checkLoxSuiteUpdate(currentVersion, latestVersion) {
  for (const rule of await getRulesByTrigger('loxsuite_update_available')) {
    const state = JSON.parse(rule.last_state || '{}');
    if (state.notifiedVersion === latestVersion) continue;
    await updateRuleState(rule.id, { notifiedVersion: latestVersion });

    await fireRule(rule, {
      title: `LoxSuite v${latestVersion} available`,
      message: `A newer LoxSuite release (v${latestVersion}) is available on GitHub — currently running v${currentVersion}.`,
      severity: 'info',
      fields: [
        { label: 'Running version', value: `v${currentVersion}` },
        { label: 'Latest version', value: `v${latestVersion}` },
      ],
      sourceLabel: 'LoxSuite',
      timestamp: new Date().toISOString(),
    });
  }
}

// Called by loxoneHardware.js's poller the moment a device's own BattWeak/BatTooWeakForUpdate flag
// — as reported by the Miniserver itself, not a threshold this app invented — flips from not-weak
// to weak. No last_state/transition bookkeeping needed here the way the other check* functions
// need it: the loxone_hardware_devices table itself already IS the "last known state" the poller
// diffs against before calling this, so this only ever fires once per genuine transition.
// cfg.severity is user-configurable per rule (see admin-notifications.ejs's "Severity" field for
// this trigger type) — defaults to 'warning' rather than forcing one on every install, since how
// urgent a weak battery is depends entirely on the device (a hallway motion sensor vs. a smoke
// detector aren't the same emergency).
async function checkBatteryWeak(miniserver, item) {
  for (const rule of await getRulesByTrigger('battery_weak')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.miniserver_id && Number(cfg.miniserver_id) !== miniserver.id) continue;

    const label = hardwareLabel(item);
    await fireRule(rule, {
      title: `${label}: battery weak`,
      message: `"${label}" on "${miniserver.name}" reports a weak battery${item.battery != null ? ` (${item.battery}%)` : ''}.`,
      severity: cfg.severity || 'warning',
      fields: [
        { label: 'Device', value: label },
        { label: 'Miniserver', value: miniserver.name },
        { label: 'Battery', value: item.battery != null ? `${item.battery}%` : 'unknown' },
        { label: 'Too weak to update', value: item.batTooWeakForUpdate ? 'Yes' : 'No' },
      ],
      sourceId: miniserver.id,
      sourceLabel: label,
      sourceRef: item.deviceKey,
      timestamp: new Date().toISOString(),
    });
  }
}

// Hardware notifications (device_firmware_changed, device_offline) arrive per poll per Miniserver
// as a list, not one call per device: a Loxone update changes the firmware of the Miniserver's
// whole Tree/Air/Audio family in the same poll (seen 2026-12-16: ~19 separate alerts within 4 s),
// and one failing Tree Extension takes every device behind it offline at once. One device keeps
// the usual single notification (linked to that device); several become ONE summary with the list
// in its "Devices" field, linked to the Miniserver's hardware list. The summary still fills the
// single notification's own fields (Device, Previous/New version, Status), so a custom message
// template written for the single form keeps working.
const HARDWARE_LIST_MAX = 30;

// A hardware device as notifications and the Loxone log name it (loxoneHardware.js uses it too).
function hardwareLabel(item) {
  return item.name || item.type || item.deviceKey;
}

// Pure: one line per device, sorted by name, cut off after HARDWARE_LIST_MAX lines with a count
// of the rest — a chat message has a length limit, and a list that long is read as "all of them".
function hardwareList(entries) {
  const lines = [...entries].sort((a, b) => a.label.localeCompare(b.label)).map((e) => e.line);
  if (lines.length <= HARDWARE_LIST_MAX) return lines.join('\n');
  return [...lines.slice(0, HARDWARE_LIST_MAX), `… and ${lines.length - HARDWARE_LIST_MAX} more`].join('\n');
}

function distinctList(values) {
  return [...new Set(values.filter((v) => v != null && v !== ''))].join(', ');
}

// Pure: the event for one poll's firmware changes on one Miniserver. changes: [{ item, previousVersion }].
function deviceFirmwareEvent(miniserver, changes, severity) {
  if (changes.length === 1) {
    const { item, previousVersion } = changes[0];
    const label = hardwareLabel(item);
    return {
      title: `${label}: firmware changed`,
      message: `"${label}" on "${miniserver.name}" firmware changed from ${previousVersion} to ${item.version}.`,
      severity,
      fields: [
        { label: 'Device', value: label },
        { label: 'Miniserver', value: miniserver.name },
        { label: 'Previous version', value: previousVersion },
        { label: 'New version', value: item.version },
      ],
      sourceId: miniserver.id,
      sourceLabel: label,
      sourceRef: item.deviceKey,
    };
  }
  const n = changes.length;
  return {
    title: `${miniserver.name}: ${n} devices have new firmware`,
    message: `${n} devices on "${miniserver.name}" have new firmware.`,
    severity,
    fields: [
      { label: 'Device', value: `${n} devices` },
      { label: 'Miniserver', value: miniserver.name },
      { label: 'Previous version', value: distinctList(changes.map((c) => c.previousVersion)) },
      { label: 'New version', value: distinctList(changes.map((c) => c.item.version)) },
      {
        label: 'Devices',
        value: hardwareList(changes.map((c) => {
          const label = hardwareLabel(c.item);
          return { label, line: `${label}: ${c.previousVersion} → ${c.item.version}` };
        })),
      },
    ],
    sourceId: miniserver.id,
    sourceLabel: miniserver.name,
    sourceRef: null,
  };
}

// Pure: the event for one poll's devices that went offline (isOnline false) or came back online
// (true) on one Miniserver. offlineSeverity applies to the offline direction only; coming back
// online is always 'info' (see checkDeviceOffline).
function deviceStatusEvent(miniserver, items, isOnline, offlineSeverity) {
  const status = isOnline ? 'online' : 'offline';
  const severity = isOnline ? 'info' : offlineSeverity;
  if (items.length === 1) {
    const item = items[0];
    const label = hardwareLabel(item);
    return {
      title: `${label}: ${status}`,
      message: `"${label}" on "${miniserver.name}" is now ${status}.`,
      severity,
      fields: [
        { label: 'Device', value: label },
        { label: 'Miniserver', value: miniserver.name },
        { label: 'Status', value: status },
      ],
      sourceId: miniserver.id,
      sourceLabel: label,
      sourceRef: item.deviceKey,
    };
  }
  const n = items.length;
  // Whole sentences per direction (not one with the status filled in), so each translates as one.
  return {
    title: isOnline ? `${miniserver.name}: ${n} devices back online` : `${miniserver.name}: ${n} devices offline`,
    message: isOnline ? `${n} devices on "${miniserver.name}" are now online.` : `${n} devices on "${miniserver.name}" are now offline.`,
    severity,
    fields: [
      { label: 'Device', value: `${n} devices` },
      { label: 'Miniserver', value: miniserver.name },
      { label: 'Status', value: status },
      {
        label: 'Devices',
        value: hardwareList(items.map((item) => {
          const label = hardwareLabel(item);
          return { label, line: item.place ? `${label} (${item.place})` : label };
        })),
      },
    ],
    sourceId: miniserver.id,
    sourceLabel: miniserver.name,
    sourceRef: null,
  };
}

// Called by loxoneHardware.js's poller once per poll with every device whose own reported firmware
// Version differs from what was stored for it on the previous poll — the per-device equivalent of
// checkFirmwareChanged above (which only ever compares the Miniserver's OWN firmware string), same
// "detects CHANGED, not that a newer one is available" honesty. cfg.severity defaults to 'info' —
// a firmware bump is usually just informational, but configurable since not every install agrees.
async function checkDeviceFirmwareChanged(miniserver, changes) {
  if (!changes.length) return;
  for (const rule of await getRulesByTrigger('device_firmware_changed')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.miniserver_id && Number(cfg.miniserver_id) !== miniserver.id) continue;
    await fireRule(rule, { ...deviceFirmwareEvent(miniserver, changes, cfg.severity || 'info'), timestamp: new Date().toISOString() });
  }
}

// Called by loxoneHardware.js's poller once per poll per direction, with every device whose own
// Online flag flipped that way — the per-device equivalent of checkMiniserverStatus above, for the
// hardware attached TO a Miniserver rather than the Miniserver itself. cfg.severity configures the
// OFFLINE direction's severity only (defaults to 'warning'); coming back online is always reported
// as 'info' regardless — an unconfigurable second severity for the recovery half would be one
// control nobody's asked for, mirroring monitor_threshold's own asymmetric treatment of breach vs.
// recover.
async function checkDeviceOffline(miniserver, items, isOnline) {
  if (!items.length) return;
  for (const rule of await getRulesByTrigger('device_offline')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.miniserver_id && Number(cfg.miniserver_id) !== miniserver.id) continue;
    await fireRule(rule, { ...deviceStatusEvent(miniserver, items, isOnline, cfg.severity || 'warning'), timestamp: new Date().toISOString() });
  }
}

// Subscribed to mosquittoLog.js's client-status events (see server.js wiring it up at boot).
// Anonymous connections (no username — shouldn't normally happen, the broker requires auth, but a
// malformed/edge-case log line could still parse one out) aren't meaningful to alert on by
// username and are skipped outright.
async function checkMqttClientStatus(username, status) {
  if (!username) return;
  for (const rule of await getRulesByTrigger('mqtt_client_status')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.username && cfg.username !== username) continue;

    const state = JSON.parse(rule.last_state || '{}');
    if (state[username] === status) continue;
    await updateRuleState(rule.id, { ...state, [username]: status });

    await fireRule(rule, {
      title: `${username}: ${status}`,
      message: `MQTT client "${username}" is now ${status}.`,
      severity: status === 'disconnected' ? 'warning' : 'info',
      fields: [{ label: 'Client', value: username }, { label: 'Status', value: status }],
      sourceLabel: username,
      timestamp: new Date().toISOString(),
    });
  }
}

// Called from backup.js's own error handling (scheduled run, manual "Backup now", and the rclone
// offsite-copy step) — every failure is independently worth its own notification, unlike the
// status triggers above, so there's no last_state/transition logic here at all.
async function notifyBackupFailed(errorMessage, context) {
  for (const rule of await getRulesByTrigger('backup_failed')) {
    await fireRule(rule, {
      title: 'Backup failed',
      message: errorMessage,
      severity: 'critical',
      fields: [{ label: 'Step', value: context || 'backup' }],
      sourceLabel: context || 'backup',
      timestamp: new Date().toISOString(),
    });
  }
}

// A separate trigger from backup_failed above (not the same rule also firing on success) — an
// existing "Backup failed" rule someone already set up keeps meaning exactly what its name says;
// this is its own opt-in for anyone who also wants to hear about a backup actually completing,
// same "called from backup.js's own success paths" shape as notifyBackupFailed.
async function notifyBackupSucceeded(context) {
  for (const rule of await getRulesByTrigger('backup_succeeded')) {
    await fireRule(rule, {
      title: 'Backup succeeded',
      message: `Backup completed successfully (${context || 'backup'}).`,
      severity: 'info',
      fields: [{ label: 'Step', value: context || 'backup' }],
      sourceLabel: context || 'backup',
      timestamp: new Date().toISOString(),
    });
  }
}

// Called by vehicles.js's watchdog every tick with the current health of each vehicle's data source
// ('ok' | 'failing'). Fires only on a transition; the very first observation of a vehicle that is
// fine is recorded silently (nobody needs "it works" right after a restart), a first observation
// that is already failing does fire. Optional config.vehicle_id scopes a rule to one vehicle.
async function checkVehicleSourceStatus(vehicle, status, detail, sourceLabel) {
  for (const rule of await getRulesByTrigger('vehicle_source_status')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.vehicle_id && Number(cfg.vehicle_id) !== Number(vehicle.id)) continue;
    const state = JSON.parse(rule.last_state || '{}');
    const key = String(vehicle.id);
    const previous = state[key];
    if (previous === status) continue;
    await updateRuleState(rule.id, { ...state, [key]: status });
    if (previous === undefined && status === 'ok') continue;
    const failing = status !== 'ok';
    await fireRule(rule, {
      title: `${vehicle.name}: data source ${failing ? 'failing' : 'working again'}`,
      message: failing
        ? `The ${sourceLabel} data source of vehicle "${vehicle.name}" is failing: ${detail}.`
        : `The ${sourceLabel} data source of vehicle "${vehicle.name}" is working again.`,
      severity: failing ? 'warning' : 'info',
      fields: [{ label: 'Vehicle', value: vehicle.name }, { label: 'Source', value: sourceLabel },
        { label: 'Status', value: failing ? 'failing' : 'ok' }, ...(failing ? [{ label: 'Detail', value: detail }] : [])],
      sourceId: vehicle.id,
      sourceLabel: vehicle.name,
      timestamp: new Date().toISOString(),
    });
  }
}

// Called by knx.js: a KNX gateway has been offline for more than 5 minutes ('failing') or is connected
// again ('ok', only after a 'failing' was reported). Same transition rules as checkVehicleSourceStatus.
async function checkKnxGatewayStatus(gateway, status, detail) {
  for (const rule of await getRulesByTrigger('knx_gateway_status')) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.gateway_id && Number(cfg.gateway_id) !== Number(gateway.id)) continue;
    const state = JSON.parse(rule.last_state || '{}');
    const key = String(gateway.id);
    const previous = state[key];
    if (previous === status) continue;
    await updateRuleState(rule.id, { ...state, [key]: status });
    if (previous === undefined && status === 'ok') continue;
    const failing = status !== 'ok';
    await fireRule(rule, {
      title: `KNX gateway ${gateway.name}: ${failing ? 'offline' : 'back online'}`,
      message: failing
        ? `The KNX gateway "${gateway.name}" has been offline for more than 5 minutes${detail ? `: ${detail}` : ''}.`
        : `The KNX gateway "${gateway.name}" is connected again.`,
      severity: failing ? 'warning' : 'info',
      fields: [{ label: 'Gateway', value: gateway.name }, { label: 'Status', value: failing ? 'offline' : 'online' }, ...(failing && detail ? [{ label: 'Detail', value: detail }] : [])],
      sourceId: gateway.id,
      sourceLabel: gateway.name,
      timestamp: new Date().toISOString(),
    });
  }
}

// Called by energyMeters.js when a meter role's live data stops or comes back. Same transition
// rules as checkVehicleSourceStatus.
async function checkEnergyMeterStatus(role, label, status, detail) {
  for (const rule of await getRulesByTrigger('energy_meter_status')) {
    const state = JSON.parse(rule.last_state || '{}');
    const previous = state[role];
    if (previous === status) continue;
    await updateRuleState(rule.id, { ...state, [role]: status });
    if (previous === undefined && status === 'ok') continue;
    const failing = status !== 'ok';
    await fireRule(rule, {
      title: `${label} meter: ${failing ? 'failing' : 'working again'}`,
      message: failing ? `The ${label} meter has stopped reporting: ${detail}.` : `The ${label} meter reports values again.`,
      severity: failing ? 'warning' : 'info',
      fields: [{ label: 'Meter', value: label }, { label: 'Status', value: failing ? 'failing' : 'ok' }],
      sourceLabel: label,
      timestamp: new Date().toISOString(),
    });
  }
}

// Car notifications (reminders.js / planner): fired once per `key` (e.g. "plug|2026-10-05T04:45")
// so a reminder isn't repeated every check; `event` may carry push actions and a link.
// Always in the bell, also without a rule of this type: set-up and data-quality checks are for whoever
// looks at LoxSuite, not only for whoever made a rule. With rules, those send it (and put it in the bell);
// without, it is recorded once per key (kept 14 days).
// An event with English templates (event.i18n: { title: { t, p }, message: { t, p } }, see energyChecks.made)
// is made in LoxSuite's default language — the bell, Telegram and the other channels then all show it in
// that language. Field labels and values that are a known text are translated too. Without i18n: as given.
function localizeEvent(event) {
  if (!event) return event;
  let lang;
  try { lang = require('./i18n').defaultLanguage(); } catch { return event; }
  if (!lang || lang === 'en') { const { i18n, ...rest } = event; return rest; }
  const tr = (k) => require('./i18n').translate(lang, k);
  const { fillText } = require('./energyChecks');
  const { i18n, ...rest } = event;
  const out = { ...rest };
  if (i18n?.title) out.title = fillText(i18n.title.t, i18n.title.p, tr);
  if (i18n?.message) out.message = fillText(i18n.message.t, i18n.message.p, tr);
  if (Array.isArray(out.fields)) out.fields = out.fields.map((f) => ({ ...f, label: tr(f.label), value: typeof f.value === 'string' ? tr(f.value) : f.value }));
  return out;
}

async function notifyBell(triggerType, key, event) {
  event = localizeEvent(event);
  // once in the bell, however many rules (and personal auto rules) there are; the rules then only send
  const settings = require('./wallboxSettings');
  const seen = await settings.get('notify_bell_keys', {}).catch(() => ({}));
  const k = `${triggerType}|${key}`;
  if (seen[k]) return;
  const now = Date.now();
  const pruned = Object.fromEntries(Object.entries(seen).filter(([, at]) => now - Date.parse(at) < 14 * 86400000));
  await settings.set('notify_bell_keys', { ...pruned, [k]: new Date(now).toISOString() });
  await recordNotificationEvent({ severity: 'info', timestamp: new Date(now).toISOString(), ...event }, { eventType: triggerType, ruleId: null });
  await fireCarEvent(triggerType, key, event, { record: false });
}

async function fireCarEvent(triggerType, key, event, { record = true } = {}) {
  event = localizeEvent(event);
  for (const rule of await getRulesByTrigger(triggerType)) {
    const cfg = JSON.parse(rule.config || '{}');
    if (cfg.vehicle_id && event.vehicleId && Number(cfg.vehicle_id) !== Number(event.vehicleId)) continue;
    const state = JSON.parse(rule.last_state || '{}');
    if (state[key]) continue;
    const pruned = Object.fromEntries(Object.entries(state).filter(([, at]) => Date.now() - Date.parse(at) < 14 * 86400000));
    await updateRuleState(rule.id, { ...pruned, [key]: new Date().toISOString() });
    await fireRule(rule, { severity: 'info', timestamp: new Date().toISOString(), ...event }, { record });
  }
}

module.exports = {
  notifyBell,
  localizeEvent,
  dedupeTargets,
  telegramMessage,
  escapeCommonMark,
  TRIGGER_TYPES,
  triggerTypesFor,
  retryDelayMs,
  sendTestMessage,
  sendTemplateTestMessage,
  checkMonitorThreshold,
  checkThresholdLadderNotify,
  checkMiniserverStatus,
  checkFirmwareChanged,
  checkGatewayClientFirmwareMismatch,
  checkLoxSuiteUpdate,
  checkMqttClientStatus,
  checkBatteryWeak,
  checkDeviceFirmwareChanged,
  checkDeviceOffline,
  checkVehicleSourceStatus,
  checkEnergyMeterStatus,
  checkKnxGatewayStatus,
  fireCarEvent,
  subscriberTargets,
  notifyBackupFailed,
  notifyBackupSucceeded,
  // Not a formal rule-driven trigger type (no notification_rules.trigger_type CHECK entry, no
  // Apprise channel delivery, no admin-facing rule to create) — just the bell/Notification Center
  // history half of that, for a one-off event with no configured rule behind it at all. See
  // ollamaPullState.js's own use of this for exactly that: "tell whoever's using LoxSuite, in the
  // one place every page already polls for it" without inventing a whole rule-configuration UI for
  // a single background job's own completion.
  recordNotificationEvent,
  // Pure helpers, exported mainly so test/notifications.test.js can exercise them directly rather
  // than only indirectly through the DB-driven check*/fireRule functions above.
  compareThreshold,
  operatorLabel,
  hardwareLabel,
  deviceFirmwareEvent,
  deviceStatusEvent,
  extractAppriseError,
  getNotificationTemplates,
  saveNotificationTemplates,
  substituteTemplate,
  TEMPLATE_PREVIEW_SAMPLES,
};
