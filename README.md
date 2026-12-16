<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo-light.svg" alt="LoxSuite" width="360">
</picture>

<!-- Commits-since badge points at a fixed tag (shields has no releases-based "latest" to track
     since this repo only publishes git tags, not GitHub Releases) — bump it alongside CHANGELOG.md
     and package.json on every version release. -->
[![Latest version](https://img.shields.io/github/v/tag/DaveRutten/LoxSuite?sort=semver&label=version)](https://github.com/DaveRutten/LoxSuite/tags)
[![Commits since latest tag](https://img.shields.io/github/commits-since/DaveRutten/LoxSuite/v0.68.0-alpha.1)](https://github.com/DaveRutten/LoxSuite/commits/main)
[![Open issues](https://img.shields.io/github/issues/DaveRutten/LoxSuite)](https://github.com/DaveRutten/LoxSuite/issues)
[![License](https://img.shields.io/github/license/DaveRutten/LoxSuite)](LICENSE)

A self-hosted Docker stack for Loxone Miniservers: an MQTT gateway, log viewing, value monitoring,
scheduled backups, and a web UI to manage all of it.

It provides:

- An MQTT broker (Mosquitto), with user/role management built into the web UI.
- A bidirectional bridge between MQTT and one or more Loxone Miniservers:
  - **MQTT → Loxone**: incoming MQTT messages call a Virtual Input on a Miniserver, over HTTP or UDP.
  - **Loxone → MQTT**: a Virtual Output on a Miniserver calls back into the gateway (HTTP or UDP), which
    publishes the value to MQTT.
- **Monitor**: track any MQTT topic or Loxone value over time, with charts, tables, and CSV export.
- **Logs**: live + persisted view of the Mosquitto broker log and each Miniserver's own log.
- **Energy manager**: hot water, the heat pump, the solar inverter and appliances planned together with the car on
  prices, the solar forecast and what it learns — with **modules** for a heat pump and a solar inverter that are
  found in Loxone like Home Connect appliances.
- **KNX (beta)**: KNX bus ↔ MQTT through a KNX IP gateway (tunnelling, routing, KNX IP Secure), with ETS import
  and a bus monitor — off by default.
- **OCPP bridge**: report a Loxone Wallbox to an OCPP 1.6 backend (e.g. Laadloon) as a charge point,
  plus a quarterly Excel/CSV export of all charging sessions with MID meter readings.
- A web interface (with login) to manage all of the above — no manual JSON or config-file editing. Quiet and
  technical, in light and dark: green on anthracite and white, with Administration as one home page of tiles,
  and components after Material (spacing, type and elevation tokens; filled, outlined and text buttons).

## Screenshots

<table>
<tr>
<td width="50%">

**Dashboards** — chart, value, gauge and table panels, freely arranged and resized.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img src="docs/screenshots/dashboard-light.png" alt="A LoxSuite dashboard with chart, value and gauge panels">
</picture>

</td>
<td width="50%">

**Monitor** — any MQTT topic or Loxone value, charted over time with hover tooltips.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/monitor-detail-dark.png">
  <img src="docs/screenshots/monitor-detail-light.png" alt="A Monitor detail page showing a temperature chart and grouped history table">
</picture>

</td>
</tr>
<tr>
<td width="50%">

**Miniservers** — status, firmware, and Gateway/Client relationships at a glance.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/miniservers-dark.png">
  <img src="docs/screenshots/miniservers-light.png" alt="The Miniservers page listing standalone Miniservers alongside two Gateway/Client groups, each Client indented under its Gateway">
</picture>

</td>
<td width="50%">

**Mappings** — MQTT topics bridged to Loxone Virtual Inputs, and back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/mappings-dark.png">
  <img src="docs/screenshots/mappings-light.png" alt="The MQTT to Loxone mappings page">
</picture>

</td>
</tr>
</table>

### Energy & charging

<table>
<tr>
<td width="50%">

**Smart charging** — on time in the cheapest way: solar first, then the cheapest hours. While the car is out it plans from when it is expected home.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/smart-charging-dark.png">
  <img src="docs/screenshots/smart-charging-light.png" alt="Smart charging in two cards: Now (mode, session buttons, the live figures and the last session) and Plan (what fits in the battery, ready by, expected home, the plan with its solar and grid part, and the chart: prices with the planned hours, the expected battery level, hours and days, now, and the details of a tapped hour)">
</picture>

</td>
<td width="50%">

**Meters** — grid, solar, Wallbox and house live from the Miniserver, and per hour.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/energy-meters-dark.png">
  <img src="docs/screenshots/energy-meters-light.png" alt="The Meters page: live grid, solar, Wallbox and house power and an hourly chart of the day">
</picture>

</td>
</tr>
<tr>
<td width="50%">

**Agenda** — calendars (ICS, iCloud, CalDAV) and trips; appointments with the car get the distance and the kWh they need.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/agenda-dark.png">
  <img src="docs/screenshots/agenda-light.png" alt="The agenda week view with a drop-off and pick-up appointment opened: how you drive, driving on to the next appointment after dropping off, the route past both with distances and kWh, and picking up at the end">
</picture>

</td>
<td width="50%">

**Vehicles** — the car's own data (Škoda API, Homey, Home Assistant, MQTT, HTTP), where it is, and its values for Monitor and Loxone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vehicle-dark.png">
  <img src="docs/screenshots/vehicle-light.png" alt="A vehicle page: battery, range, plugged in, at home, odometer, a small map and the values to add to Monitor">
</picture>

</td>
</tr>
<tr>
<td width="50%">

**Energy manager** — hot water, heat pump and appliances planned together with the car, on prices, the solar forecast and the real values.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/energy-manager-dark.png">
  <img src="docs/screenshots/energy-manager-light.png" alt="The energy manager: what it would send now, a 36-hour plan of prices, solar, car charging, hot water, heat pump and washing machine, and a compact card per consumer with what it learned, the last 7 days, its own-solar share and what it could save">
</picture>

</td>
<td width="50%">

**OCPP & charging costs** — a Loxone Wallbox reported to an OCPP backend, with costs, reimbursement and the quarterly export.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/ocpp-dark.png">
  <img src="docs/screenshots/ocpp-light.png" alt="An OCPP bridge with charging statistics, costs and reimbursement per month, quarter and year, and the reimbursement tariff">
</picture>

</td>
</tr>
<tr>
<td width="50%">

**Learned** — departures, energy per trip, driving per weekday from the odometer, the solar forecast and the house profile.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/learned-dark.png">
  <img src="docs/screenshots/learned-light.png" alt="The Learned page: departure times per weekday, energy per trip and driving per weekday">
</picture>

</td>
<td width="50%">

**Driving & costs** — consumption learned from the battery, km on electricity and fuel, cost per km and what driving electric saved.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/driving-dark.png">
  <img src="docs/screenshots/driving-light.png" alt="Driving and costs: consumption, km per month, cost per km and saving">
</picture>

</td>
</tr>
<tr>
<td width="50%">

**Vehicles** — every car with its state of charge, range and a small map of where it is parked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vehicles-dark.png">
  <img src="docs/screenshots/vehicles-light.png" alt="The Vehicles overview: each car with its battery level, range and a small map">
</picture>

</td>
<td width="50%">

**Administration → Energy & charging** — electricity price, solar forecast, fuel, calendars and climate at departure in one place.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-energy-dark.png">
  <img src="docs/screenshots/settings-energy-light.png" alt="Administration, Energy and charging tab: jump links over the page, prices, solar and fuel as fold-outs, the linked calendars and the agenda and climate settings">
</picture>

</td>
</tr>
<tr>
<td width="50%">

**A consumer in detail** — on/off, status, power and energy from Loxone: what it is doing now, the last 48 hours, kWh per hour and what it learned per status.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/energy-load-dark.png">
  <img src="docs/screenshots/energy-load-light.png" alt="A heat pump in the energy manager: state now, a 48-hour timeline of space heating, hot water and off, kWh per hour over a week and typical power per status">
</picture>

</td>
<td width="50%"></td>
</tr>
</table>

### Your language, your layout

<table>
<tr>
<td width="50%">

**In Dutch (or any language)** — the whole interface translates; Dutch is included, other languages can be added and translated in the app.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/smart-charging-nl-dark.png">
  <img src="docs/screenshots/smart-charging-nl-light.png" alt="The Smart charging page in Dutch">
</picture>

</td>
<td width="50%">

**Fold away what you don't need** — every card folds (remembered per device), long explanations shrink to one line with ⓘ, settings only show what applies.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-folded-dark.png">
  <img src="docs/screenshots/settings-folded-light.png" alt="The Settings page with two cards folded and explanations on one line">
</picture>

</td>
</tr>
<tr>
<td width="50%">

**Modules** — switch whole parts on or off; what is off disappears from the menu.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/modules-dark.png">
  <img src="docs/screenshots/modules-light.png" alt="Administration → Modules with the integration and energy modules and their status">
</picture>

</td>
<td width="50%">

**Translations** (Administration) — translate texts in the app, per module, with progress.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/translations-dark.png">
  <img src="docs/screenshots/translations-light.png" alt="The Translations page with progress per module and English next to Dutch">
</picture>

</td>
</tr>
</table>

*(Demo data — light/dark follows your system theme on GitHub. Regenerate them with `dev/screenshots/run.sh` (Docker) or `run-local.sh`.)*

## Quick start

Everything runs as a single Docker container named `loxsuite` — Mosquitto and the gateway are
still two independent processes internally (see `gateway/docker-entrypoint.sh`), but nothing
else shows up in `docker ps`/Docker Desktop. Mosquitto user management runs through the
**dynamic-security** plugin instead of a classic password file, so accounts can be added from
the web UI without restarting the broker. The entire first-boot process is automated — no
`mosquitto_ctrl` needed:

1. Copy `.env.example` to `.env` and fill in your own values — at minimum, set a real
   `MQTT_ADMIN_PASSWORD` (the broker's break-glass account):
   ```
   cp .env.example .env
   ```
2. Start the stack:
   ```
   docker compose up --build -d
   ```
   On an empty `mosquitto/config` directory, this happens automatically, in order:
   - the container's entrypoint script creates `dynamic-security.json` with the
     `MQTT_ADMIN_USERNAME`/`MQTT_ADMIN_PASSWORD` account, then starts Mosquitto with
     dynamic-security enabled;
   - the gateway (started alongside it in the same container) connects once as that admin
     account and creates the `client` role (full read/write on every topic) plus the
     `MQTT_USERNAME`/`MQTT_PASSWORD` account it uses itself;
   - the gateway's own MQTT connection (which had been retrying) then succeeds, usually within a
     few seconds.

   These steps are idempotent — restarting with an existing `dynamic-security.json` does nothing again.
3. Open the web UI at `http://<host>:5582` and log in with `ADMIN_USERNAME`/`ADMIN_PASSWORD` from
   `.env`. This web UI admin account (separate from any MQTT account) is created automatically on
   first boot.

Add new devices (e.g. a Shelly) afterwards from the **Users** page in the web UI — no CLI commands
or restarts needed.

**Try it without a Miniserver**: a local demo with a simulated Miniserver (a Mitsubishi Ecodan heat pump, a
SolarEdge inverter and their own Loxone logic, 14 days of history) in its own container, port and data:
```
docker compose -f dev/docker-compose.demo.yml up --build
```
Then `http://localhost:5590` (the local test login is in that file). Remove it again with
`docker compose -f dev/docker-compose.demo.yml down -v`.

### Unraid

An Unraid Community Applications template is at [`unraid/loxsuite.xml`](unraid/loxsuite.xml) —
same single container, same env vars as above. It pulls a pre-built image from
`ghcr.io/daverutten/loxsuite`, published by [`.github/workflows/docker-publish.yml`](.github/workflows/docker-publish.yml)
on every push to `main` and on version tags — that workflow needs to have run at least once
before the template can pull anything.

To install it before it's listed in Community Applications: Unraid's **Docker** tab →
**Add Container** → **Template repositories** → add this file's raw GitHub URL (or copy
it directly into `/boot/config/plugins/dockerMan/templates-user/` on the Unraid box). Fill in the
same passwords/secrets the `.env` steps above ask for, and set the three path mappings to real
appdata locations — the config one especially, since MQTT Users/Roles management and MQTT-config
backups need it to actually persist.

**Network and KNX**: the template uses the default bridge network. That is enough for everything, including KNX
tunnelling (an outbound connection from the container to the gateway on port 3671, UDP or TCP). KNX **routing**
needs multicast `224.0.23.12:3671`, which does not pass a bridge: set the container's network type to **Host**
(or use a macvlan/custom network with its own IP) and keep the gateway in the same network/VLAN.

### Running on a Raspberry Pi / DietPi

`ghcr.io/daverutten/loxsuite` is a **multi-arch image** (`linux/amd64` + `linux/arm64`, built by
[`.github/workflows/docker-publish.yml`](.github/workflows/docker-publish.yml)) — `docker compose
pull`/`docker run` on an arm64 Pi pulls the arm64 build automatically, no extra flags, no building
from source on the device itself. Covers Raspberry Pi 3B+/4/5 running a 64-bit OS (DietPi's own
64-bit images, or 64-bit Raspberry Pi OS) — **not** the 32-bit `armv7` images DietPi also offers for
older/lower-memory boards; see "Known scope limitations" for why that one isn't built.

1. **Install DietPi** (or Raspberry Pi OS) in **64-bit**. DietPi's own installer/imager lets you
   pick the image per board — pick the `ARMv8`/`aarch64` one, not `ARMv6`/`ARMv7`. Already running a
   32-bit install? There's no in-place switch; DietPi needs reflashing with the 64-bit image.
   Check what you've got: `uname -m` — `aarch64` is 64-bit (works), `armv7l`/`armv6l` is 32-bit
   (doesn't, for this image).
2. **Install Docker.** DietPi ships an optional Docker install right from its own setup menu:
   `dietpi-software` → Software Optimized → **Docker** → Install. On plain Raspberry Pi OS, use
   Docker's own install script instead: `curl -fsSL https://get.docker.com | sh`.
3. **Get the repo onto the Pi** (only `docker-compose.yml`, `.env.example`, and the `mosquitto/`
   folder are actually needed — the image itself is pulled pre-built, not built locally):
   ```
   git clone https://github.com/DaveRutten/LoxSuite.git
   cd LoxSuite
   cp .env.example .env
   ```
   Edit `.env` the same way the Quick start section above describes (at minimum a real
   `MQTT_ADMIN_PASSWORD`).
4. **Start it** — same command as any other host, `docker compose` picks the right image
   architecture on its own:
   ```
   docker compose up -d
   ```
   The first pull of the arm64 image is the slow part on a Pi's own network/SD card — after that,
   startup timing (dynamic-security bootstrap, first admin account, MQTT connecting) matches any
   other install.
5. Open `http://<pi-ip>:5582` and continue exactly as in Quick start above.

A Raspberry Pi (even a 4/5) is meaningfully slower than a typical x86 Docker host for anything
CPU-bound — mainly Monitor/Dashboard chart rendering with a lot of history, and a Postgres/MySQL
backend's own migrations on first upgrade. SQLite (the default — see "Data and persistence" below
for `DB_BACKEND`) is the right backend choice for a single Pi; there's no reason to point it at an
external Postgres/MySQL server unless you're already running one for other reasons. See the manual
verification checklist in [`docs/raspberry-pi-testing.md`](docs/raspberry-pi-testing.md) for what's
actually been checked against real Pi hardware versus what's expected to work from the image being
multi-arch but hasn't been separately verified yet.

## Features

### Dashboard

Broker connection status, active mapping counts, a **shared** panel board (the same 6 panel types
as My Dashboards below — chart/table/current value/gauge/stat with change/threshold — see that
section for details; this one is visible to everyone who logs in and editable by whoever has the
`dashboard` Access Role permission's edit checkbox, rather than by ownership), load statistics
(messages/sec, total messages, unique topics seen, connected client count), and a live status table
of every configured Miniserver.

The "Widget" button on Live Traffic pins a topic here as a current-value panel in one click,
auto-creating a monitor for that topic if one doesn't exist yet. Leave a panel's title blank and one
is generated from the topic (e.g. `shellies/shellyplug-ZWEMBADVerwarming/relay/0/power` becomes
"Zwembad Verwarming - Power") — this is a heuristic (splitting on case changes, stripping
brand/channel noise), so it won't always be perfect, especially for topics that are just an opaque
device ID with no descriptive words in them at all — rename the panel by hand in that case.

### AI Assistant (experimental)

Entirely optional, off by default at two independent levels — with nothing configured, LoxSuite
behaves exactly as it does without this section existing at all. A floating chat launcher
(bottom-right, on every page) that can read — and, if you explicitly allow it per Miniserver —
control a connected Loxone installation, backed by a Gen2 Miniserver's own native MCP server
plugin. Still experimental — see the warning shown on Administration → AI Assistant itself.

- **Turn it on**: Administration → AI Assistant — pick a provider, a model (a short recommended
  list per provider, or type any custom one), and an API key if the provider needs one. Off
  entirely until this is enabled; the widget itself doesn't render at all otherwise.
- **Connect a Miniserver**: that Miniserver's own edit page has an "Authorize" button (a one-time
  Loxone-account OAuth login) and its own read-only/read-write toggle, independent of the global
  switch above — a Miniserver isn't reachable by the assistant just because AI Assistant is on
  globally. **Authorize needs HTTPS**: Loxone's cloud rejects the login redirect unless you're
  visiting LoxSuite over HTTPS (or literally at `http://localhost`) — visit the same edit page at
  `https://<host>:5583/...` (the self-signed HTTPS port, bootstrapped automatically — see
  `HTTPS_PORT`) instead of the usual `:5582` just for that one step; your browser shows a one-time
  self-signed-certificate warning. Already behind a reverse proxy/tunnel with real HTTPS
  (Cloudflare Tunnel, etc.)? Set `TRUST_PROXY` instead (see `.env.example`) and Authorize over that
  hostname directly.
- **Provider — Ollama / OpenWebUI (default)**: runs entirely on your own hardware, no API key
  needed for a bare local instance, no per-token billing. `docker-compose.yml` bundles an `ollama`
  service by default for exactly this — nothing to enable, it's just already there. Point it at
  your own existing Ollama/OpenWebUI instance instead by changing Base URL, or remove the bundled
  service entirely (comment out/delete its block in `docker-compose.yml`) if you'd rather use one
  of the hosted providers below. Once a model is chosen and saved, Administration → AI Assistant
  itself checks whether it's already pulled into the target Ollama and — if not — pulls it right
  there, with a live progress log, instead of a manual `docker exec ... ollama pull`.
- **Provider — Claude (Anthropic) / ChatGPT (OpenAI) / Gemini (Google)**: hosted APIs, each billed
  per token, each needing their own API key
  ([console.anthropic.com](https://console.anthropic.com),
  [platform.openai.com](https://platform.openai.com/api-keys),
  [Google AI Studio](https://aistudio.google.com/apikey)) — separate from any consumer
  claude.ai/ChatGPT Plus/Gemini app subscription.
- Whichever provider, pick a model that actually supports tool/function calling if you want the
  assistant to read/control a Miniserver — one that doesn't will only ever be able to chat.
- Every write-capable action the assistant takes lands in **Logs → Loxone Commands** like any
  other command, tagged with its own source — nothing it does is invisible.
- **Local-data fast path**: for "what's the current value of X" questions, LoxSuite tries to
  answer straight from its own already-live data (the same cache Live Data/dashboards use) before
  ever involving a tool call — faster, and doesn't depend on the model getting a tool call right.
  Falls back to the model's own tools (control_find/control_state and friends, or history/
  statistics) for anything that isn't a simple current-value lookup.
- **Testing status**: exercised end-to-end against a real Miniserver with both Ollama and Claude.
  Small/local models in particular have been observed skipping a lookup step, inventing a value,
  or narrating a tool call instead of making one — double-check anything it reports before acting
  on it. ChatGPT/Gemini are built against each SDK's own real, installed type definitions but not
  yet run against a live API key.

### MCP server for AI assistants

Off by default. Lets an AI assistant such as Claude Code read what LoxSuite knows — mappings, MQTT clients and
topics, the Loxone commands log, logs, notifications, charts — to find out why something doesn't work, without
clicking through the web UI. It is the middle layer next to the **Loxone Config MCP** (how Loxone is programmed:
Virtual Outputs/Inputs, addresses, command recognition) and the **Miniserver's own MCP** (its live state).

- **Turn it on**: Administration → MCP → *MCP server on*. Only from the local network unless *Also from outside
  the local network* is on.
- **Token**: Administration → MCP → *New token*, acting as a user you pick. A token never gets more than that
  user's Access Role (a tool for an area the role can't view answers "No permission"). Shown once; LoxSuite only
  keeps a hash. Add it to Claude Code:
  `claude mcp add --transport http loxsuite http://<loxsuite>:5582/mcp --header "Authorization: Bearer lxs_…"`
- **Reading**: `overview`, `trace`, `miniservers`, `mappings`, `mqtt_clients`, `mqtt_topics`, `mqtt_messages`,
  `loxone_commands`, `logs`, `notifications`, `loxone_find`, `chart_health`, `dashboards`.
  `trace("shellyplug-WERKWcd")` walks one device through the chain — Loxone → MQTT mapping, commands arriving
  from Loxone, the broker, the device connected to *this* broker, its state topics, the MQTT → Loxone mapping
  back (with the Miniserver's UDP port and the Command Recognition the Virtual UDP Input needs) and its charts —
  and marks every step ✓/✗ with the evidence.
- **Setting up** (token with *May set things up*): `plan_change` → the assistant shows the preview → `apply_change`
  after your OK → `undo_change` puts it back (refused when the row was changed since, unless forced). Actions:
  create a Loxone → MQTT or MQTT → Loxone mapping, change or switch a mapping on/off, create a monitor, repair a
  monitor (on/off, label, new topic or uuid), create a dashboard, add a panel, and build a whole dashboard from a
  list of topics/Loxone states. Carrying out only works while **Writing** is on (or *on for a while*, then it
  switches itself off). Every change is listed on Administration → MCP (with an Undo button) and in the System log.
- **Not through MCP**: passwords, MQTT users, Miniserver settings, backups, deleting anything without a plan.

### Notification Center

A bell icon next to Help in the topbar, visible to every logged-in user, polling for new events
every 60 seconds. Opening it just shows the most recent events — the unread badge only clears via
**Mark all read**, **View all**, or once there's genuinely nothing left unread, not from merely
glancing at the list. **View all** links to a full history under **Logs → Notifications** (its own
permission area, separate from the other Logs tabs). Every event logged here also went through the
existing
[Apprise](https://github.com/caronc/apprise) rule engine for delivery — Monitor threshold,
Miniserver/MQTT client status, backup failure or success, Miniserver firmware changed, LoxSuite update
available, and (see Hardware above) Loxone device battery weak/firmware changed/online-offline are
all real, admin-creatable rule types, sendable to any channel exactly like the others — the three
hardware ones also carry their own configurable severity — except one:

- **Threshold ladder** — any threshold row on a Monitor or Dashboard chart can be flagged
  **Notify** (alongside its existing color); crossing into a flagged rung logs an event here
  directly, no rule or channel to set up at all — the only event source that's genuinely in-app
  only, everything else above can also reach Teams/Slack/Telegram/email/etc.
- **LoxSuite update available** — the sidebar's own version badge (a plain daily GitHub tags
  check, see `versionCheck.js`) already shows this passively; creating a rule for this trigger type
  additionally logs it here and can notify a channel, the same way a Miniserver's own firmware
  change can.

Each trigger type's own **message template** (title and body) is customizable from its admin page —
type `{{` in either field for an autocomplete menu of that trigger's own available placeholders, see
a live preview rendered against sample data as you type, and send a real test message to any
configured channel before saving.

Each item has its own **&times;** to dismiss just that one — personal to you, not a delete; the
underlying event still shows in Logs → Notifications and in every other user's own popover.
**Mark all read** at the bottom dismisses everything currently listed in one go and resets the
unread badge, same as opening the popover already does on its own.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/notification-center-dark.png">
  <img src="docs/screenshots/notification-center-light.png" alt="The notification center popover open, showing recent events with severity-colored bars">
</picture>



### Support LoxSuite

A heart button next to Help/Notifications in the topbar opens a small **Support LoxSuite** dialog
— a star on [GitHub](https://github.com/DaveRutten/LoxSuite) and a one-time
[PayPal](https://paypal.me/LoxSuite) donation, the project's only two asks anywhere in the app.

### Monitor

Track a value over time and view it as a chart and/or a raw table, with a CSV export. Two sources:

- **MQTT topic** — records every message on a topic you pick (or add one straight from the "Monitor"
  button on Live Traffic).
- **Loxone (direct)** — pick a Miniserver, then a control/state from its structure export
  (`LoxAPP3.json`). Values come from one persistent, shared websocket connection per Miniserver
  (`getLiveValue` in `loxoneWebSocket.js`, also used by Live Data) that receives Loxone's own
  pushed state updates in real time — the interval you choose (5s&ndash;5min) controls how often a
  *history row* gets written from that live cache, not how fresh the value itself is. A plain HTTP
  request (`/jdev/sps/io/<uuid>`) is used only as a fallback, for the small slice of states that
  endpoint actually answers for (most sub-states are websocket-only), and only until the live
  connection has pushed a first value.
- **Miniserver diagnostic** — CPU load, heap, or task count from a Miniserver's own diagnostics
  (see Miniservers below). Fed from that page's existing background check, not polled a second
  time — a reading only lands here on the same interval the Miniservers page already refreshes on.

Readings are stored in SQLite and survive a gateway restart. Old readings are purged automatically
after a configurable retention period (default 30 days, editable on the Monitor page). A monitor's
detail page shows a line chart (Chart.js, bundled locally — no CDN) for monitors with at least one
numeric reading, plus the full raw-values table, both filterable by time range (1h/24h/7d/30d/all or
a custom range — type an absolute date like `1-8-2026` or `1-8-2026/-now`, Grafana-style) and
exportable as a plain `timestamp,value` CSV file. The chart itself gets the same configurability as
a Dashboard chart panel — appearance, thresholds (with the optional per-rung **Notify**, see
Notification Center above), Y-axis, annotations — via an edit drawer with a live preview, resizable
by dragging its edge; **star**/**reset** save that style as the default for every Monitor's chart at
once, so they can all share one look in a couple of clicks. The monitor list's own **Notification**
column flags which monitors currently have a Notify-flagged rung, without opening each one's chart
settings to check.

### My Dashboards

Personal (per logged-in user), saved, reusable dashboards built out of the monitors tracked on the
Monitor page — the same panel system the shared home Dashboard above uses, just scoped to your own
account instead of shared, and always editable by you regardless of Access Role (ownership is enough).
Create any number of named dashboards, each holding **panels**:

- **Chart** — a line chart by default; pick more than one monitor to overlay them for comparison. Per
  panel: legend position, Y-axis unit, straight or stepped line, optional point markers,
  fill-under-line, linear or logarithmic Y-axis with an optional fixed min/max,
  scroll-to-zoom/drag-to-pan, threshold lines *or* filled bands, and time-anchored annotations. Per
  series: rename, its own unit/scale/decimals, the right-hand axis, a fixed color, a line style
  (solid/thick/dashed/dotted), and any combination of **min/max/avg/current** shown as their own
  columns in the legend — laid out as a compact table (Grafana-style) rather than one long sentence
  per series, capped to a share of the panel's own height with its own scrollbar past that so a
  chart with many series never squeezes the plot itself down to a sliver. **Chart type** can also be
  switched to **Bar (compare)**,
  **Doughnut**, **Pie**, **Polar Area**, or **Radar** — these five are snapshots (each monitor's
  *current* value, side by side) rather than a time series, for comparing several monitors at a
  glance instead of tracking one over time.
- **Table** — one monitor's raw values (single-monitor by design — a true multi-series comparison
  table would need aligning independently-sampled timestamps, which a chart panel already covers).
- **Current value** — a compact tile listing the latest reading for one or more monitors, stacked or
  in a row, each with its own optional rename/unit/scale/decimals override. An optional "Hide name"
  toggle drops the monitor label and blows the value itself up to a big centered size instead, for
  a panel whose title already says what it's showing.
- **Gauge** — a fill-bar meter against a configurable min/max range, with an optional unit.
- **Stat with change** — current value plus the change vs. the start of the panel's time range, with
  an up/down arrow; optionally colored once you specify whether higher or lower is "better".
- **Threshold indicator** — a colored badge (with customizable normal/alert labels) that flips once
  the value crosses a configured limit.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-chart-types-dark.png">
  <img src="docs/screenshots/dashboard-chart-types-light.png" alt="Six dashboard panels comparing the same five monitors: a time-series line chart, a bar chart, a doughnut, a radar chart, a gauge, and a stat-with-change tile">
</picture>

*(Demo data — a line chart plus three of the five snapshot chart types (bar compare, doughnut,
radar), all comparing the same five monitors, alongside a gauge and a stat-with-change tile to show
the non-chart panel types too.)*

Every panel type's Edit form is grouped into the same labeled sections (Appearance, Axis, Range,
Condition, ...) regardless of type, so a given kind of setting always lives under the same heading.
Chart and current-value panels can hold several monitors at once; gauge/stat/threshold panels are
single-monitor, since each is inherently one number. Panels are drag-reorderable (top-left handle) and
drag-resizable (bottom-right corner), snapped to a 12-column grid so a size means the same thing
regardless of window width — or click **Auto order** to resize every panel to fit its own content and
repack them with the fewest gaps in one pass. Chart panels refresh via their own polling loop; every
other panel type rides the same 5-second auto-refresh the home Dashboard uses. Deleting a monitor
removes it from any panel referencing it automatically.

Panels can also be bundled into **groups** — a named, collapsible header that holds a set of panels
in their own zone. Drag a panel straight onto a group's header bar to move it in, drag it back out to
the top level, and drag a group's own header bar to reorder groups relative to each other (they
always sort amongst themselves, never mixed in with ungrouped panels).

Any panel's Edit form has a star and a reset icon: **star** saves that panel's whole appearance
(colors, legend, thresholds, line styles, ...) as the default for every panel of that type *on this
specific dashboard* — not global, so a chart's house style on one dashboard doesn't affect another.
**Reset** applies whatever's currently saved back onto that panel. Line/series colors are remapped
by position rather than by monitor id, so "line 1 is always red" holds even when you reset a panel
wired to entirely different monitors than whichever panel the default was saved from.

A dashboard can be **shared** with specific other users (viewer or editor access) or with an entire
Access Role, from the list's own **Share** button — the owner keeps full control regardless of what a
shared editor changes. The star button on any dashboard (in the list, or at the top of the dashboard
itself) pins it into the sidebar under **Monitor → Favorite Dashboards**, its own collapsible section,
for quick access to the boards you actually check often.

### Miniservers

Add one entry per physical Miniserver: name, host, HTTP port (with an HTTPS toggle for
self-signed-certificate Miniservers — certificate errors are ignored for this connection only),
optional UDP port, and a webservice username/password. The gateway checks every Miniserver in the
background on an interval you set (Settings, default 60s) and shows an Online/Offline/Unknown
badge plus its firmware version; **Test now** runs that check immediately, plus a **Loxone API**
line specifically confirming the response actually looks like a Loxone Miniserver's own API
(distinct from the plain Local/External reachability checks, which only prove *something*
answered HTTP there).

A Miniserver that's reachable but rejecting its configured credentials (the account was disabled,
its password changed on the Miniserver side, ...) gets its own **Auth failed** badge instead of a
plain Offline — reachable and unreachable have different, useful meanings here, and unlike a
Miniserver that's genuinely offline (worth quietly re-checking every cycle in case it comes back
on its own), a credentials rejection won't resolve itself. Both the background check and Monitor
polling stop retrying it automatically the moment this happens, rather than hammering it with the
exact same doomed request forever; **Test now** (or saving new credentials) always retries for
real regardless, since that's an explicit ask.

The live connection (the websocket behind Live Data, Meters, the Energy manager, ...) has the same
brake: a login the Miniserver refuses is tried at most **3 times**, a minute and then two minutes
apart, and then left alone with a message saying so — a wrong password (Loxone's 401) is not tried
again at all. **Test now** or saving the Miniserver starts a fresh attempt.

#### Login code (Multi-Factor Authentication, Loxone Config 17.3)

Loxone Config 17.3 can switch on a **login code** per user or user group: logging in then needs the
password plus a 6-digit code the Miniserver mails to that user, valid for 10 minutes; after 10 failed
logins the user is locked (and mailed). For the LoxSuite user on the Miniserver:

1. Give the Loxone user an e-mail address in Loxone Config and make sure the Miniserver can send mail
   (Loxone's mail service, or a mail server of your own).
2. Open the Miniserver's **Edit** page and click **Test** (or **Send login code**). The Miniserver
   mails a code; the **Login code** step under the form shows the (masked) address it went to and
   until when it is valid. Switching the code on for a Loxone user LoxSuite was already logged in with
   makes the Miniserver refuse its login on the next connection, so this step is needed once then too.
3. Type or paste the six digits — LoxSuite logs in as soon as all six are in. **Send a new code**
   logs in again without a code, so the Miniserver mails a new one; only the newest code counts. Not
   the code from your authenticator app or password manager: that one is for LoxSuite itself (the
   boxes are kept out of password managers' reach for that reason).

After that LoxSuite keeps the login token it got (encrypted, like the password) and logs in with it,
like the Loxone app, renewing it before it runs out — no code again, also not after a restart. Only
when the Miniserver refuses that token (the user's password changed, the user was removed) does
LoxSuite stop (after 3 tries), forget the token and wait for you to click **Send login code**; it
never logs in with the password by itself while a code is needed, since every such login mails a
code. Live Data shows **Login code needed** meanwhile. A refused token answer is shown and logged by
its shape only (field names; values only where they can't be a secret, other text by its length) under
**Technical details** — never a password, code, token or the e-mail address.

How Loxone asks for the code isn't in its protocol document (v17.0); LoxSuite does what the
Miniserver's own web interface (17.3) does. The code goes along with the token request
(`jdev/sys/getjwt/…?otp=…`), not readable: as HMAC-SHA256 of the digits, keyed with the one-time key
the Miniserver gives for that one request. The Miniserver answers with a code per situation, each
with its own message: 460 code mailed, 461 mailing failed, 462 no e-mail address, 463 wrong code,
464 expired (a new one mailed), 465 replaced by a newer login, 466 locked for a while, 467 refused.
After 462 or 467 no code can come: LoxSuite stops and says what to fix. A wrong password stays
Loxone's 401.

For a Miniserver whose user has the login code, LoxSuite never sends the password over HTTP (Basic
auth) at all: a Miniserver may refuse that for such a user, and every refusal could count towards the
lock and mail the user. Everything else LoxSuite asks of that Miniserver — Virtual Inputs (MQTT →
Loxone, the Energy manager, heat pump and charging control), the structure file, Monitor polling,
Diagnostics, the Logbook, Hardware, the OCPP user list, firmware update — goes over the live connection
instead, which is logged in with the token. While LoxSuite waits for the code those calls say so, and
the Miniserver shows **Auth failed** with the reason; entering the code clears it right away. **Test**
then shows Local/External as plain reachability (without the password) and the Loxone API and Logbook
lines over the live connection.

Not yet verified on a real Miniserver: a complete login with the code (the code request, its 460 and
the HMAC were seen or taken from the Miniserver's web interface), and the files over the live
connection other than the structure file (`data/status` for Hardware, `dev/fsget/log/def.log` for the
Logbook). The AI Assistant logs in on the Miniserver's own page (OAuth), which asks for the code itself.

A **Generation** column (Miniserver Gen 1/Gen 2, Miniserver Go Gen 1/Gen 2, or
Compact) reads `msInfo.miniserverType` from the structure file once per Miniserver — confirmed
against Loxone's own Structure File documentation — and never needs fetching again, since a
physical device's generation doesn't change. Editing a Miniserver never displays its stored
password — leave the field blank to keep it, or type a new one to change it.

Sparse or rarely-needed columns (Generation, UDP port, External URL) start hidden and can be
switched back on from the same **Columns** button every table has (see Other UI features below).
Drag any standalone or Gateway row to reorder Miniservers (a Client stays fixed under its own
Gateway) — this order isn't just cosmetic here: it's the one shared, authoritative order every
other page that lists Miniservers (Logs, Mappings, Monitor, Notifications, Hardware, Live Data,
...) now queries by too, instead of each picking its own.

Open a row's actions menu and pick **Diagnostics** to see PLC run state (Loxone's own documented 0–8
values, e.g. "Running"), CPU load, heap usage, task count, firmware date, and update channel — all
read via a handful of Miniserver HTTP commands that aren't in Loxone's official API reference but
were individually verified to work on real firmware. **Check for update** reads the current
release channel (Loxone doesn't expose a plain yes/no "update available" flag over HTTP, so this
can't tell you for certain whether you're already current) and unlocks **Update to latest
release**, which sends a real update command — an actual firmware update and reboot on that
Miniserver, with a confirmation dialog spelling out the consequences. **Add to Dashboard** / **Add
to Monitor** pin CPU load, heap, and task count as history-tracking monitors in one click — the
former also adds each as a widget on the shared home Dashboard, the latter only starts recording
history without pinning anything. All four actions are disabled (visible, not clickable) while a
Miniserver is offline.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/miniservers-diag-dark.png">
  <img src="docs/screenshots/miniservers-diag-light.png" alt="A Miniserver's Diagnostics dialog: PLC state, CPU load, heap, task count, firmware date and update channel, with Check for update, Update to latest release, Add to Dashboard and Add to Monitor buttons">
</picture>

*(Demo data.)*

An optional **External URL** (a full base address — DynDNS hostname with port, or a Loxone
DNS/Cloud address) can also be set. Every HTTP call this gateway makes to that Miniserver — Virtual
Inputs, Monitor polling, structure lookups, Common commands, Logs, and Test now — tries the local
Host/IP first and only falls back to the external URL if the local one fails at the network level
(timeout, refused, DNS), so one Miniserver entry stays usable both on the local network and
remotely without switching configuration.

There is no Loxone-sourced autocomplete for Virtual Input names: they are pure programming blocks
in Loxone Config and don't appear anywhere in a Miniserver's structure export (`LoxAPP3.json`) —
confirmed against a real Miniserver with 365 controls and zero Virtual Inputs in the export. Type
the name exactly as configured in Loxone Config — the field on the MQTT → Loxone mapping form
does suggest names you've already used in other mappings, which covers the common case of one
Virtual Input receiving several different mapped commands, but there's nothing to suggest for a
name you haven't typed anywhere yet.

### Live Data

Every control a Miniserver's structure export knows about, grouped by room and then by category —
the same grouping Loxone Config itself uses. Rooms, categories, and values are all only fetched
once actually expanded (a structure file can list hundreds of controls, so reading all of them up
front just to open the page would mean hundreds of requests before you've looked at any of them);
open values refresh automatically every few seconds. A **Suggest dashboard** button per room turns
its controls into a starter personal dashboard (lighting, climate, shading, energy) in one step —
toggle it off in Settings if you'd rather always add monitors/panels one at a time. The preview lets
you fine-tune before creating anything: uncheck any auto-picked item, **+ Add** another state of a
control already in a bucket (e.g. a climate control's target alongside its actual temperature), and
override which panel type or which bucket any individual item ends up in.

Check any number of individual control states across the page and the toolbar shows a running
count with **Monitor selected** and **Widget selected**, to act on a whole selection at once instead
of one row at a time. A state you never want cluttering the table (e.g. one that never meaningfully
changes) can be hidden from Settings.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/live-data-dark.png">
  <img src="docs/screenshots/live-data-light.png" alt="The Live Data page showing a room's categories and live control values">
</picture>

### Hardware

Every piece of hardware a Miniserver's own `/data/status` endpoint reports — the Miniserver
itself, Extensions, Audioserver zones, and the Air/Tree/1-Wire/Plugin devices attached to it — all
in one flat, filterable, sortable table (category dropdown, free-text search, and every column's
usual click-to-sort/drag-to-reorder/resize/hide). Polled every 5 minutes in the background, so this
can lag Loxone Config by a few minutes; entirely skipped for a Miniserver that's currently offline
(or rebooting), so a reboot never floods the table — or an alert rule — with every attached device
briefly looking "offline" at once. A **battery** reading of 127 means mains-powered (AC/DC adapter),
not a real percentage, and is shown as **External power** instead; weak-battery flags
(`BattWeak`/`BatTooWeakForUpdate`) come straight from the Miniserver's own judgment, not a threshold
this app invented.

An Audioserver and its zones are the one exception to `/data/status` alone: that endpoint never
reports an online status for either, so both come from the Structure File's own `AudioZoneV2`
control instead — a real Online/Offline per zone, which Audioserver it belongs to (**Zone of**
column, grouped together), and a **Stereo** badge when a Stereo Extension is physically attached.

One rule already covers every device of a given kind automatically — current and any added
later — there's no per-device setup. The 3 buttons next to the search bar create (first click) or
toggle (every click after) a default "Any Miniserver" alert rule for a weak battery, a device
firmware change, or a device going offline, each with its own configurable severity (fine-tune
scoping, severity, or channels on Notifications). Every transition is also written to the Logs
→ Loxone Miniservers log unconditionally, whether or not an alert rule exists for it — logging
and alerting are independent.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hardware-dark.png">
  <img src="docs/screenshots/hardware-light.png" alt="The Hardware page listing a Miniserver, its Extensions, Audioserver zones, and attached devices, with three Alert quick-toggle buttons next to the search bar">
</picture>

*(Real data from a live installation.)*

### Smart charging (Wallbox menu)

Charges the car on time in the cheapest way, from your own data. Starts in **Advise** mode (it shows what it
would do); set *Output* to *Live* under Administration → Energy & charging → Smart charging to let it control the
Wallbox through a Loxone virtual input. Its settings (charging, output, reminders) all live there; the Smart
charging page itself is the overview.

- **Modes**: *Off*, *Now* (full power), *Solar* (only solar surplus, with start/stop delays), *Min + Solar*
  (minimum power plus surplus) and *Smart plan* (ready by the deadline at the lowest cost). *Charge now* / *Pause*
  apply until the car is unplugged. A **"ready by"** can be set by hand — for this session, or while the car is
  out for when it comes back (one time, kept over a plug-in or restart) — optionally with how far you go
  ("120 km", "30 kWh" or "full").
- **Plan**: how much the car needs (from its own state of charge when a vehicle data source gives it, otherwise
  learned from the energy of the trip it came back from) and by when (the agenda or the learned weekday pattern,
  whichever is first). **While the car is out** the plan starts at the time it is expected home (a car
  appointment that is going on, else the learned end of the day's last trip from the odometer, or the usual
  plug-in time); the page shows *Expected home* and, next to it, what it would do if the car (or another car)
  came home right now. The km the car usually still drives that day are added to what it needs. Solar surplus is valued at what exporting it earns (net metering = the price of that
  moment until the end of 2026, from 1 January 2027 automatically the bare market price; or the market price or a
  fixed feed-in tariff) minus *prefer own solar* (default € 0.05/kWh, also for the energy manager), grid energy at
  the all-in price; the cheapest intervals win — so a sunny hour runs at the minimum power before grid power is
  added in an equally cheap one. Tap an hour to see what its solar counts as. For a plug-in
  hybrid intervals above the fuel break-even price (fuel price x l/100 km vs kWh/km) are skipped. Every planned
  interval shows its solar and grid part (e.g. *11.0 kWh (2.9 ☀️ + 8.1 ⚡)*), also in the chart.
- **The chart**: four panels over one time axis, each with its own scale — **price** (the planned intervals in
  the car's blue, the rest gray, cheaper = lighter; a **negative price** — you are paid to use power — hangs below
  a zero line, in green), **charging** (kW, the solar part yellow), the **expected battery level** (%; up while
  charging, down during the drives in the agenda or the usual drive of that day, with the level at the start,
  when it has to be ready and around each drive) and **solar surplus with the import from the grid** (kW). Soft
  fills, smooth lines with a light wash, a tick every hour, the days below, *now*, *ready by* and *expected home*
  over all panels. Every legend, the summary when you point and the details show a key shaped like the mark — a
  stripe for a line (solar surplus yellow, import from the grid pink, the battery violet), a square for columns.
  Point at an hour for a summary, **tap** it for the details: its price (per quarter), what is
  planned (kWh, kW, solar part), solar and house, import from the grid, what it costs and the battery after it.
- **One chart style** in the whole energy part (Smart charging, Meters, energy manager, consumers, Learned, Driving
  & costs, charge log): smooth lines, a light wash, soft columns, hairline grid, point at a chart for the values,
  and one palette for light and dark (solar yellow, import red, export green, car blue, house gray, battery violet).
- **Consumption**: what the car's own electric range says (its energy for the km it shows — that follows the
  weather), before what LoxSuite learned over time; your own kWh/km in the vehicle settings goes before both.
  While the car is out on a drive from the agenda, what is left of that drive counts (its km minus what the
  odometer counted since it left) instead of the usual km of the day.
- **Full and ready**: plugged in before a trip, only the trip + reserve has to be in before leaving; the trip's
  own kWh come out of the battery, so after it is back the car is charged **full again before it is needed
  next** (its next departure in the agenda or the learned one) — in the cheapest hours it is home, never while
  it is away; appointments right after each other count as one trip. A **buffer** (default 40 km) comes first
  after plugging in or coming home, within a few hours, so an unexpected trip is always possible. And an hour
  that is only slightly dearer but earlier wins (*earlier is worth*, default € 0.03/kWh per day), so the
  battery is full sooner for a few cents. Or choose *only what the next departure usually needs + buffer*.
- **Last session**: a tile on Smart charging with the newest session — the one going on, or the last one:
  when it was plugged in and out, when it actually charged (and up to how many kW), the kWh, what it cost (each
  hour at its price, the solar part at its value) and the battery before and after, with a link to that session
  in the charge log. In the morning: what happened at night.
- **Control** every 30 s: the charging power is written to a Loxone virtual input (kW, 0 = stop; optional 1/0
  "charging allowed" input) on change and at least every 5 minutes, never above the grid connection limit.
  A *Send test value* button checks the wiring. Published as `loxsuite/planner/{setpoint_kw,mode,need_kwh,…}`.
- **Prices**: EnergyZero (free, public API, per quarter) or ENTSO-E (API key; what it lacks is filled from
  EnergyZero) day-ahead prices, turned into all-in prices by a tariff formula, or calibrated automatically
  against a Loxone *Spot Price Optimizer* (samples every 15 min, linear fit over two weeks). Your contract bills
  **per hour** (the average of the four quarters, most suppliers) or **per quarter** (both sources deliver
  quarters). After 13:00 LoxSuite checks every 15 minutes until tomorrow's prices are in. A **fixed contract**
  can have a normal and a low (dal) tariff with low hours (default weekdays 23:00–07:00) and the whole weekend.
  Without internet prices: an estimate per hour of day from the Spot Price Optimizer.
- **Fuel**: manual price, or the CBS national average pump price (incl. VAT and excise) of what you tank —
  Euro95 (E10), diesel or LPG — with an optional surcharge per litre (Super 98, a dearer station).

Electricity price, home & solar forecast, fuel, the calendars and the agenda settings live under
**Administration → Energy & charging**, since the other energy pages use them too. The **Charge log** (every
Wallbox session with automatic checks of the output to Loxone) is under **Logs**.

### Meters

Wallbox → Meters: pick the Loxone grid (bidirectional), PV, Wallbox and optional home-battery meters. Live power,
per-minute samples (14 days) and kWh per hour (kept); house load = grid + solar − Wallbox − battery. *Import*
reads the Miniserver's own hourly statistics (via its MCP server) so learning doesn't start from zero. A meter
that stops reporting for 10 minutes triggers *Energy meter failing/recovered*. MQTT: `loxsuite/energy/<role>/…`.
**Import and export apart**: the grid tile shows what was taken from the grid (▲) and fed in (▼) today and this
month, the chart per hour shows import as bars above zero and export below, and MQTT has
`loxsuite/energy/grid/{today,week,month}_{import,export}_kwh` (today's import stays `grid/today_kwh`) for Monitor
and dashboards. Smart charging's chart adds the expected import from the grid (house beyond the solar + the grid
part of the planned charging) as a dashed line.

### Learned

What the planner learned, viewable: **departures per weekday** (unplug times, median, "ready by" = early
quartile − 15 min, overridable per weekday), **energy per trip** (weekday × part of day × time away; trips that
emptied a hybrid's battery are marked), the **solar forecast** (Open-Meteo irradiance on your panel plane x kWp,
corrected per hour of the day with what the PV meter really produced; error band and the last 28 days) and the
**house profile** (workday/weekend per hour) with tomorrow's expected surplus, and **driving per weekday**
from the car's odometer (last 8 weeks: on how many days, how far, when it leaves and is back). Every Wallbox
session is kept beyond the Wallbox's own log of ~100.

### Agenda

Day, week, month and year views of your calendars plus trips planned in LoxSuite (one-off or weekly). As many
calendars as you like: **ICS links** (Google's private "secret address in iCal format", Outlook, Nextcloud;
several at once, one per line) or **iCloud / CalDAV** — iCloud only offers a *public* ICS link, so LoxSuite signs
in with an **app-specific password** (appleid.apple.com), lists the account's calendars and you tick which to
add; also Nextcloud, Fastmail and other CalDAV servers. Addresses and passwords are stored encrypted, LoxSuite
reads them. A calendar's name, colour and car can be changed in the settings (in LoxSuite only).

**Add an appointment** in LoxSuite with *+ Appointment* (or click an empty spot in the week, day or month view):
a name, when (or all day), an address and the car choices, and which calendar it goes into — a calendar over
**iCloud / CalDAV** gets it too (written with the same app password), so it is on your phone; *LoxSuite only*
keeps it in LoxSuite's own calendar. A calendar added as an ICS link can only be read (shown, but not to choose).
An appointment added in LoxSuite can be removed again there (from the calendar on your phone too); others are
only read. An appointment needs the car when its title
holds a marker (🚗 / #auto by default) or when you switch *Car needed* on in LoxSuite (stored in LoxSuite only).
Hints like `🚗 120 km`, `🚗 30 kWh` or `🚗 full` are understood. For car appointments with an address LoxSuite
looks up the driving distance and time from home (OpenStreetMap Nominatim + OSRM, Valhalla for a route without
ferries / toll roads / motorways; only those addresses are sent, results cached), adds the margin (default 20 km) and turns it into kWh; the planner makes sure the car is ready
before you have to leave. An appointment's details show a **small map** with the address and home (OpenStreetMap; a
click opens it larger), the agenda settings a map of home and where the car goes in the next two weeks, and the
home location in the settings its own map while you type it. **Route options**: by default the shortest route, or avoid ferries, toll roads and/or
motorways for every address (agenda settings); where an appointment's route takes one of them (or you avoid it),
the appointment shows a chip like *without the ferry* to choose otherwise for that address — on or off, ↺ back to
the default. With **more than one car** in LoxSuite an appointment has a *Which car* choice (default: the
calendar's car, else the first) for that day or the whole series; the planner charges that car for it. Learned departures, planned charging and past sessions are shown in the views. A
**"ready" line can be changed**: drag it up or down to move that one day, or click it to set a time or *no
departure* — for that day only or for every week on that weekday (also under Learned). A day you corrected counts,
once it has passed, for what LoxSuite learns (a real departure that morning goes first); change the same weekday
a few times and it offers to make it your time for every week.

**How you drive** to an appointment: by default the car stays there. **Drop off and pick up** (`#brengen` and
`#halen` in the title or description, or chosen in LoxSuite per day or for the whole series) means there and back
at the start, home in between (so it can charge), and there and back again at the end; also *only drop off* or
*only pick up*. In the week view drop off and pick up show as a solid band at the start and the end with a light,
dashed middle; *the car stays there* is one solid block. A **series is linked by name**: what you choose for the
whole series counts for every appointment in that calendar with the same name ("&" = "en"), also when two
appointments are swapped by renaming them or when every week is a separate appointment. For a repeating
appointment you first pick *only this day* or *the whole series*. The choices are short rows of chips (*Car
needed*, *Which car*, *Trip*: there and back / drop off / pick up / both, *After dropping off*, *Afterwards*), each
saved straight away; a row only shows when it matters, a small note says when a choice comes from the calendar
or the series, and ↺ goes back (to the series, or to automatic). After a stop you can **drive on** to the next appointment with the car instead of going home:
the stops become one route (home → 1 → 2 → 3 → home) — or back home via where it started (home → 1 → 2 → 1 →
home, e.g. to pick up) — with the road distances between them (OSRM, cached; an
estimate until looked up), the margin once, and leave/back times for the whole route. The planner, the plug-in
reminders, the expected arrival and climate at departure all work per drive from home. A repeating appointment
moved to another day keeps the series' choices, and a choice made for that one day moves with it.

**Climate at departure** (cars on the Škoda API): switch it on per appointment or trip with a temperature
(16–26 °C); a set time before you leave (default 20 min) LoxSuite starts the car's air conditioning, once per
departure, retried twice when the car doesn't answer. For a weekly trip switching it off skips just that week.
Global switch: off, **log only** (default — writes down what it would send) or on; a notification rule *Car:
climate at departure* reports started / failed.

### App & push

On a phone LoxSuite gets a bottom tab bar and fits the screen; it also installs as an app on the phone's home screen (manifest + service worker) and can send **web push**
notifications (VAPID keys generated per installation). Switch push on per device under the account menu → App & push;
use the channel `loxsuite-push://all` (one click) for admin rules, and under Profile → Notifications switch on
**Push to my devices**: per subscribed alert you choose *Channel and push*, *Only my channel* (e.g. Telegram for
"device offline") or *Only push*. Requires LoxSuite over HTTPS with a valid certificate; on iPhone from iOS 16.4
when added to the home screen. Notification triggers for the car: **plug-in / swap reminders** (the car is home,
not plugged in and needed soon; for a hybrid only when the saving against fuel is above your threshold; push
buttons *Remind me at 22:00* / *Not today*; reminders that keep being ignored raise the threshold for that
weekday) and **charging plan warnings** (a trip longer than the battery, a plan that won't make it).

### Several cars on one Wallbox

Per vehicle NFC tags and Loxone users identify which car is plugged in (or the cars' own data sources, or a push
question "Which car is plugged in?"); the planner plans for that car and suggests when to swap. *Report over OCPP*
off for a car (e.g. a private car next to the company car) keeps its sessions away from the OCPP backend and out of
the quarterly export.

### Vehicles

The cars charged at home (Wallbox → Vehicles), with what the charging planner needs to know about each
one and, optionally, the car's own live state. Works for full-electric cars and plug-in hybrids (a
hybrid can run its battery empty and drive on fuel, so its reserve defaults to 0).

- **Per vehicle**: type, usable battery (kWh), the car's own charge limit, reserve, consumption
  (kWh/km, optional) and, for a plug-in hybrid, fuel use (l/100 km).
- **Data source** (optional):
  - **Škoda** — the official MyŠkoda API with an API key from the MyŠkoda app and the VIN: battery %, ranges,
    plugged in, charging state and power, charge limit, odometer, parking position and fuel level. Škoda allows
    20 requests per hour per car; LoxSuite reads every 10 minutes (every 4 while plugged in) and shows how many
    requests are left and until when the key is valid. Used for *Climate at departure* (see Agenda).
  
  Or, instead of one integration per car brand, from something that already talks to the car:
  - **Homey Pro** — local Web API with an API key (Homey → Settings → API Keys). *Load devices* lists
    the Homey's devices (cars first); pick the car and which capability is which value.
  - **Home Assistant** — REST API with a long-lived access token. *Load entities* lists the entities
    with their current state; a field can use an entity's state or one of its attributes (a
    device_tracker's latitude/longitude).
  - **MQTT topics** on LoxSuite's broker, for Node-RED, evcc, TeslaMate, Homey's MQTT app and the like —
    pick from the topics the broker has seen, with an optional JSON path. Presets for evcc and Home
    Assistant's MQTT Statestream fill in typical topic names.
  - **HTTP / JSON URL** with optional headers.
  Values read: state of charge, electric range, total range incl. fuel (hybrids — a single "range" from
  Homey is usually the combined one), plugged in, charging, charge limit, odometer, coordinates and a location
  text. Without an electric range it is estimated from the battery % and the consumption. *Test source* reads once with the form's settings and shows raw and interpreted
  values side by side. API keys, tokens and headers are stored encrypted.
- **At home**: within a radius of the home coordinates, or when the location text equals e.g. `home`;
  plugged in always counts as home.
- **Monitoring**: the source is marked *failing* when reading keeps failing (twice in a row; MQTT after
  10 minutes without the mapped topics) or when the car's data hasn't changed for longer than *Alert
  when no update for* (default 24 h, 0 = off). A notification rule of type *Vehicle data source
  failing/recovered* reports both transitions.
- **Use elsewhere**: the values are published as retained MQTT topics `loxsuite/vehicles/<id>/{soc,
  range_km,plugged,charging,home,energy_kwh,limit_soc,odometer_km}`; *Use in Monitor, dashboards &
  Loxone* shows which ones are already monitors and adds the ones you tick; they can be mapped to Loxone like
  any topic. A history of readings is kept for learning consumption and driving patterns.
- **Where it is**: a small street map (OpenStreetMap) on the vehicles overview and the vehicle page.

### Driving & costs

Wallbox → Driving & costs, per car, from its own odometer and battery %: trips, km per month, **electric
consumption** learned from the battery drop per km (used for planning unless you set one), for a hybrid the km on
electricity vs. fuel, the **charging cost** per kWh (grid at that hour's price, solar at its feed-in value), cost
per km electric vs. fuel and what driving electric saved.

### Energy manager

The other big consumers — **hot water**, a **heat pump** (heating/cooling) and **appliances** (washing machine,
dryer…) — planned together with the car from the prices, the solar forecast and the learned house load, in
priority order for the solar surplus (the car takes its own place). Runs in **shadow mode**: it measures, plans and
shows per load what it would send to Loxone (virtual inputs) and why, so you can compare with your own Loxone
logic first. The consumers themselves are set up under Administration → Energy & charging; the Energy manager page
is the overview. It learns usage **patterns** (hot water every day around 07:00, the washing machine on Wednesday
morning) and plans ahead of them, works with the **real values** as well as the forecast (the current hour from
the meters, the next hours corrected when the solar forecast is off; an hour planned on solar that isn't there
waits), and shows per day what each load cost and what better timing would have saved.

The **plan** is drawn like the other energy charts: lanes over one time axis, each with its label above it — the
price per quarter (a negative price below a zero line, green), the solar surplus as a smooth line, the car's
planned charging at its real times, and per consumer what it would do (a run of hours as one bar, a setpoint up
or down in orange / blue with its value). Point at it for everything at that quarter; tap for the details of that
hour. The consumers themselves are planned per hour.

Each consumer can have several **signals from Loxone**, all optional next to its meter: **on/off** (the basis —
when and how long it runs), a **status** (an enumerator such as *0 = Off, 1 = Washing, 2 = Spinning*, with the
values that count as running), a **power** (W or kW) and an **energy counter** (kWh or Wh). LoxSuite books the
minutes and kWh per status, keeps every change, and learns the typical power per status (*space heating 1.45 kW,
hot water 2.3 kW*); without power or energy it estimates from the consumer's kW. An appliance's runs follow its
on/off or status when it has one. Every consumer has its own page with its state now, a 48-hour timeline, kWh per
hour over a week and what it learned per status.

**It keeps learning, and checks itself.** Every plan writes down what it expects (solar, house and each
consumer per hour, when the car is ready and home) and compares it with what really happened — the Learned page
shows *How good are my predictions?* — and LoxSuite corrects itself with it (house and consumers scaled,
learned departures earlier when the car often left too early). Newer data counts more, and a clear change in use
(a new appliance, another season) makes it learn from the last week. The **weather** is part of it: a heat
pump's and the house's use follow the heating degrees of the forecast, and with a room or tank temperature it
learns how fast it cools down — a heat pump is never held off longer than the room keeps half a degree. It
knows the **kind of day**: away (agenda words like *vakantie*, a period you set, or Loxone presence), Dutch
public holidays (planned like a weekend), working from home — away days are left out of what is learned and
planned with the base load only. While an appliance runs it shows how long and how many kWh are still to come;
it flags a consumer that uses clearly more than before or than the weather explains, finds **unknown
consumers** in the house use (a recurring block you can name), and you can mark a learned pattern as *not
right*.

### Energy manager modules (heat pump, solar inverter)

Energy manager → **Modules: heat pump and solar panels**. The existing energy-manager views stay; this is where
the heat pump and the solar inverter are linked and tuned.

- **Found in Loxone** like the Home Connect appliances: the outputs of one Modbus device share the start of their
  uuid in the Loxone structure, and their names (those of the Modbus template) say which output is which. Your own
  Loxone logic is found as well — power-limit relays, the outdoor sensor (NTC) and its setpoint, outdoor
  temperature and humidity, a hot-water pipe sensor, a heat meter (Kamstrup), the room controllers. Only objects
  that are visible in the Loxone app show up. Built in: **Mitsubishi Ecodan (MelcoBEMS MINI A1M)** and
  **SolarEdge**; a Loxone Library template (`.LxAddon` / `.xml`) can be imported as a backup.
- **Per role**: read from the object found or an own one (a virtual output…); send **direct** to the Loxone
  object, through a **virtual input** (your Loxone logic has the last word) or **not at all**. A warning appears
  when the Loxone logic sets back an output that LoxSuite drives.
- **History from Loxone** (*Read history*): the statistics of the linked objects — not every object keeps them —
  fill the learning at once, through the Miniserver's AI-assistant connection. What is learned is kept 60 days.
- **Tap water**: draws learned from the tank temperature, or exactly from a pipe sensor; heated in the hour with
  the lowest cost per kWh of **heat** (the price ÷ the COP expected in that hour's weather), before or after
  pre-heating the room, never in between; comfort minimum, target, buffer on solar, what the heat pump reaches
  by itself and an absolute maximum; the **legionella** cycle planned on a cheap or sunny block, the unit's own
  program as a safety net.
- **Weather**: air / water, water / water or ground / water; defrosting and COP learned per outdoor temperature and
  humidity.
- **Room**: the Loxone room controller (actual, target, humidity); the comfort schedule learned per weekday from
  its target, the warm-up time per outdoor temperature, so pre-heating starts earlier on a cold morning.
- **Fine-tuning for long, calm runs**: per weather the flow setpoint, power step and NTC setting with the longest
  runs, the best COP and the fewest defrosts — advise only, or steer. On a fixed flow temperature the zone target
  is the flow: a room temperature never goes into it.
- **Solar panels**: limited only when exporting costs money under your contract (net metering, a fixed feed-in
  tariff or the market price, minus the **feed-in costs** set with Smart charging); for SolarEdge the two enables
  once (AdvancedPwrControlEn = 4, ReactivePwrConfig = 1), then only the Active Power Limit (100 % = no limit). The
  grid meter's sign can be inverted.
- Start with **Shadow**: it shows what it would send and why; **Live** sends it.

### OCPP (Loxone Wallbox → OCPP backend)

Reports a Loxone Wallbox to an OCPP 1.6 backend (for example [Laadloon](https://www.laadloon.nl))
as a charge point, from the live Wallbox data LoxSuite already receives. Use it when Loxone's own
OCPP Server Connector can't be used — that connector needs the Wallbox and its Charging Point on the
same current-generation Miniserver, so a Wallbox on a Gen 1 Client of a Gen 2 Gateway never comes
online there.

- **Setup**: Wallbox → OCPP (charging costs) → *Add OCPP bridge*: pick the Wallbox, enter the backend's Server URL
  (`wss://…`, without the ID), ChargePoint ID, password and the ID tag you registered at the backend.
- **ID tag**: *Fixed*, or *Automatic* — taken from an NFC Code Touch badge read around plug-in or from
  the Loxone user of the session ("User = TAG" mapping), falling back to the fixed tag. *Choose a Loxone
  NFC tag* lists the tags in the Miniserver's user management to pick from.
- **Dry run first**: logs every OCPP message it *would* send without connecting; switch Mode to Live
  once a test session looks right. **Test connection** checks the saved backend settings (a short
  connection, no OCPP messages) and the Wallbox's live data.
- **Sessions**: start at plug-in, stop shortly after unplug (Stop delay, default 90 s, so the last
  MID meter update is included). Transaction messages are queued persistently and re-sent after an
  outage or restart; on a container stop the connection is closed cleanly, and a car unplugged while
  LoxSuite was down is stopped at the unplug time Loxone recorded. Make sure Loxone's own OCPP connector
  isn't using the same ChargePoint ID.
- **Quarterly export**: Excel or CSV of all sessions in a quarter with meter readings at start/end,
  for manual uploads when sessions can't go over OCPP.
- **Costs & reimbursement**: what the charged kWh cost (the real hourly price with solar at its feed-in
  value, or a fixed price) against the reimbursement tariff(s) you get, per session, month, quarter and year,
  in the statistics, the export and over MQTT.
- **Statistics**: today / week / month / quarter / previous quarter / year tiles, a per-month chart and
  the last session's kWh. The same values are published as retained MQTT topics
  (`loxsuite/ocpp/<id>/…`); *Use in Monitor & dashboards* adds them as monitors in one click.

The bridge identifies itself as `Loxone / WallboxTree-LoxSuite`, so the backend can see the data
comes through LoxSuite — check with your provider that they accept this kind of connection.

### KNX (beta)

Connects one or more KNX installations to MQTT through a KNX IP gateway or router (library
[knxultimate](https://github.com/Supergiovane/KNX-Ultimate), in Node, no extra process): group address
telegrams on the bus are decoded and published to MQTT, and a message on a `/set` topic becomes a telegram on the
bus. From there the usual LoxSuite parts apply — Monitor, dashboards, notifications and the MQTT → Loxone
mappings (so also a Gen 2 Miniserver without KNX of its own). The module is **off by default**, needs the **MQTT**
module and is marked **beta** in Administration → Modules.

- **Connection types**: *Tunnelling (UDP)*, *Tunnelling (TCP)*, *Routing* (multicast) and **KNX IP Secure**: a
  Tunnelling (TCP) connection with a tunnel user ID + password, or an ETS keyring (`.knxkeys`) + its password (the
  keyring wins; Data Secure goes through the keyring). The tunnel password, the keyring and its password are stored
  encrypted and never appear in an export, the technical report or the logs; changing the type, address or port
  clears the stored secrets, so they can't be sent to another host.
- **Individual address**: for tunnelling the gateway assigns a free tunnel, so the field is a preference (with a
  keyring it selects the tunnel) and the status shows the address actually assigned; for routing it is LoxSuite's
  own sender address on the bus. With a keyring the settings page lists its tunnels (address and user ID): pick one of
  those, or leave the field empty when the keyring has a single tunnel; another address needs the tunnel user ID.
- **Pages**: the overview (*KNX gateways*) works like Miniservers — a table with live status, a **Test** button
  (a short temporary connection, nothing saved) and a collapsible *add gateway* panel; each gateway has a settings
  page (connection, KNX Secure, on/off, remove) and a gateway page with the group addresses and the **bus monitor**
  (the last 1000 telegrams, in memory only), where an unknown address has an **Add** button (name + DPT). Both tables
  have a search field (address, name, DPT, and in the monitor also sender and value).
- **ETS import**: the group address export of ETS as XML or CSV (with or without a header row; formats 1/1 and 3/1).
  Importing again is a sync: new addresses are added, existing ones updated. The DPT is needed to decode a value;
  addresses without one are counted in the result. Imported addresses start with direction *read*.
  **Create monitor for the selected addresses** adds monitors (and so dashboard panels) for the ticked addresses.
- **MQTT topics**: `loxsuite/knx/<gateway>/<main>/<middle>/<sub>` holds the decoded value (retained, plain payload:
  `21.5`, DPT 1 as `1`/`0`). `…/set` writes a value (plain or JSON `{"value": …}`) and only works for addresses with
  direction *write* or *both*; a retained `/set` message is ignored and a refused one is logged. `…/read` sends a
  GroupValueRead. An address can have its **own topic** instead (it must be under `loxsuite/knx/`).
  `loxsuite/knx/<gateway>/status` is `online`/`offline` (retained). Unknown addresses are never published.
- **Reading and limits**: addresses marked *Read on start* are read after connecting, paced at 10 per second. One
  GroupValueRead per address at a time, and at most 20 `/set` writes per second per gateway (the rest is dropped).
- **Write access**: the shared `client` role can publish everywhere, so also to the KNX `/set` topics. For a
  restricted MQTT client the optional role **`knx_write`** (button on the KNX page) gives publish rights on the KNX
  `/set` topics only; assign it in *MQTT Users* to an account without the `client` role.
- **Offline**: a gateway that drops reconnects with a growing wait (5 s up to 5 min). The notification trigger
  *KNX gateway offline for more than 5 minutes / back online* works with the Notification Center rules.
- **Persistence**: only the configuration is in the database; telegrams and last values live in memory and as the
  retained MQTT messages.
- **Troubleshooting**: *Invalid Connection Type* (`E_CONNECTION_TYPE`) means the gateway's tunnels accept only
  KNX Secure — use Tunnelling (TCP) with a keyring or tunnel user ID + password. *Secure session authentication
  failed* means a wrong tunnel password/keyring password. A secure tunnel user allows **one connection at a time**: if
  ETS or another connection holds it the gateway stays silent and you get a time-out. After a reset or a firmware
  update of the gateway, program it again from ETS first.
- **Network**: tunnelling is an outbound connection from the container to the gateway on port 3671 (UDP or TCP)
  and works on the default Docker bridge network. Routing needs multicast `224.0.23.12:3671`, so **host networking**
  (or macvlan) and the gateway in the same network/VLAN — see Quick start.

### MQTT → Loxone

Subscribe to a topic (wildcards `+`/`#` supported) and forward each message to a Virtual Input on
a chosen Miniserver, via HTTP (`/dev/sps/io/<target>/<value>`) or UDP. Available value transforms:

- **Pass through unchanged**
- **on/off → 1/0**
- **JSON path** — pull one field out of a JSON payload
- **Translation table** — a free-form lookup you manage per mapping (e.g. `False → 0`, `open → 1`)

An optional **minimum interval (ms)** throttles a mapping so a fast-changing sensor can't flood the
Miniserver — messages arriving sooner than the interval since the last forwarded one are dropped.

### Loxone → MQTT

Each mapping gets a random token and publishes to one MQTT topic.

- **HTTP** — the mapping's row shows a ready-to-use callback URL
  (`http://<gateway-host>:5582/api/loxone-in/<token>?value=\v`) for a Virtual Output's HTTP command
  in Loxone Config; `\v` is replaced with the actual value on every call. This endpoint
  intentionally has no login (the Miniserver can't hold a session) — the unpredictable token is
  the security boundary.
- **UDP** — send `<token>=\v` as a Virtual UDP Output to the gateway on the port shown (11884 by
  default, configurable via `LOXONE_UDP_PORT`).

A **translation table** transform is available here too, e.g. for turning Loxone's `1`/`0` into
the `on`/`off` text a device expects.

Every mapping also has a **Test** action: publish a value straight to its topic without touching
Loxone at all, running through the same transform a real call would use — useful for confirming a
device reacts before wiring up the actual Virtual Output. A Shelly RGBW/White mapping's color modes
get a real color picker instead of a raw HSV/packed value to type by hand (with a few quick-pick
palettes to choose from); its White mode and the **Dimmer (0-100%)** value transform both get a
0-100% slider. Both have an Off/On toggle that remembers and restores whatever it was on, and a
"Paste JSON instead" option for sending an exact payload verbatim.

### Common commands & Common data

An interactive builder for devices with well-known MQTT topic shapes — 16 named Shelly Gen1 device
types (Plug, Plug S, Dimmer, Bulb, Bulb Duo, RGBW2, EM, 3EM, Uni, ...) plus Shelly Gen2/Gen3 (both
the full JSON-RPC form and the simpler `command/switch:N`/`command/cover:N` form some devices also
support). **Common commands** covers relay/roller/light/color/white/reboot commands; **Common data** covers
the matching telemetry (power, energy, temperature, position, ...). Pick a device — from every device
the broker has actually seen traffic for — and its type fills in automatically; correct it manually
if it guessed wrong or the device hasn't been seen yet. Each device entry is individually editable
(rename it, add/remove its own commands or data points), and the whole catalog can be exported to —
or re-imported from — JSON or XML, or reset back to the built-in defaults at any time. On **Live
traffic** → *Connected Clients*, devices that look like a Shelly link here with the device
pre-selected; a data point's "Use as Monitor" link jumps straight to a pre-filled Monitor form.

A separate, file-based way to add or override a device: drop a `.json` or `.xml` file into the
bind-mounted `device-templates/user/` folder next to `docker-compose.yml` (same shape this page's
own export/import already uses — see `gateway/device-templates/README.md`). Meant for a device
definition you'd rather hand-write, keep in version control, or share, without going through the UI
at all; a file naming an existing key (built-in or another file's) replaces that device, and an
invalid file is skipped with a message in the gateway's log naming the file and the problem, rather
than failing the whole catalog. `gateway/device-templates/heatmeister.json` and `heatmeister-ha.json`
(see below) are real, working examples of the format, not placeholders.

Built-in devices load from three tiers, each able to override an earlier one's same device: this
app's own built-ins (always current with whatever image you're running), anything fetched via
**Administration → General → Device templates**' "Fetch latest built-ins from GitHub" button
(pulls straight from the project's `main` branch, ahead of a full app release — into
`device-templates/synced/`), then your own files in `device-templates/user/` above. Neither of the
first two is something you edit by hand; "Reload from disk" on that same page picks up any of the
three without needing a restart.

A Loxone → MQTT mapping also has a **Shelly RGBW/White/Tunable-white** value transform, which
converts Loxone's own RGB ("H,S,V") or Lumitech tunable-white ("brightness,kelvin") output format
into the JSON payload a Shelly RGBW2/Bulb/Duo actually expects — built in, no separate UDP
transformer plugin needed.

Also covers [SDR Innovation's HeatMeister](https://www.sdr-engineering.nl) (radiator/fan-coil
controller) — confirmed against its own protocol spec (firmware v2.8.2) and a real installation, all
under `heatbooster/<module name>/...`: fan boost/control mode, fan speed, ambient temperature
control, and the external sensor-override topics as commands; control state, fan speed, all four
temperatures, WiFi/firmware/runtime as data. A separate **SDR HeatMeister (Home Assistant
discovery)** family publishes Home Assistant MQTT Discovery configs for the same topics — this is
LoxSuite's own addition, not part of HeatMeister's own spec, since Home Assistant has no native
integration with it; tick **Retain** on whichever Loxone → MQTT mapping sends these; or Home
Assistant forgets the entity on its own next restart.

### Transformations

Every mapping (either direction) using the "Translation table" transform, in one place, with a
per-mapping entry count and a shortcut to manage it.

### Live traffic

Two views, both refreshing automatically (without a full page reload) every 5 seconds and both
in-memory only (cleared on a gateway restart):

- **Live Messages** — one row per topic seen (a running total shown at the top), with its actual
  and previous value, a message count (abbreviated past 1000 — `1.2K`, `3.4M` — for a broker that's
  been running for months, full number on hover), and a ready-to-copy **Command Recognition**
  string (`MQTT:\i<topic>=\i\v`) for a Loxone Virtual UDP Input. **Map** jumps to a pre-filled MQTT
  → Loxone mapping, **Widget** pins the value on the Dashboard.
- **Connected Clients** — which MQTT clients are connected or have been, split into a **Devices**
  tab and a **LoxSuite itself** tab (the gateway's own persistent connection, its one-shot
  dynamic-security bootstrap, and any ad-hoc Test button use — each with a stable `loxsuite-...`
  client ID, so real IoT traffic isn't buried among them). The **Device** column shows the topic
  prefix seen in that device's own MQTT traffic when one is known (hover to see the raw MQTT
  client ID), falling back to the raw client ID otherwise. Renaming a Shelly's MQTT topic prefix in
  its own web UI never changes its underlying connect client ID (that stays the factory
  model+MAC value forever), so the two can end up sharing no text in common — resolved anyway using
  the MAC address the device itself broadcasts on `shellies/announce` whenever it (re)connects,
  matched against the same MAC embedded in that factory client ID. Anything short of that confirmed
  link falls back to a best-effort text match, since there's no protocol-level way to ask the broker
  "who published this topic". Devices that look like a Shelly get a "Suggest commands" shortcut.
  **Clear list** removes disconnected entries only — clients that are still actually connected stay
  listed, since they won't send a new "connected" event just because the view was cleared.

Any device resolved to a known **Common Commands** family (see below) also gets a **Schedule
command** shortcut, opening its own page to have one of that family's commands re-sent on a
repeating schedule — daily, every N days, or weekly on specific days, at a time evaluated in the
gateway's own configured display timezone (Settings), not the container's. Entirely opt-in per
device (e.g. a nightly Shelly reboot, added as a real command for the built-in Shelly Gen1/Gen2/Gen3
families). A **Test** button sends the picked command once immediately, before committing to a
schedule; each saved schedule has its own **Run now**, enable/disable switch, inline edit (time and
repeat pattern), and delete, plus a **Last run**/**Next run** column so a silent failure (broker not
connected, ...) is visible instead of just quietly not happening.

### Logs

Different from Monitor: real **log files** and structured events, not tracked values. Five tabs,
each with its own view/edit permission area, all live (refreshing every 5 seconds where it applies)
and persisted in SQLite (kept for a configurable retention, purged automatically — same model as
Monitor's history):

- **MQTT broker** — the raw Mosquitto broker log file, tailed the same way Connected Clients already
  reads it for connect/disconnect events, except every line is stored here.
- **Loxone Miniservers** — each configured Miniserver's own system log (`GET
  /dev/fsget/log/def.log`, Basic Auth), falling back to its External URL if the local address
  can't be reached. There's no push channel
  for this on the Loxone side, so the gateway polls once a minute and stores only newly appended
  lines; the first poll for a Miniserver backfills the last 500 lines instead of its full history. A
  Miniserver filter dropdown appears once more than one is configured.
- **Loxone commands** — every Virtual Output command Loxone sends this gateway (UDP or HTTP),
  accepted or rejected, with who sent it, when, which MQTT topic it targeted, and the value
  transition. A rejected row caused by a missing mapping gets a one-click **+ Mapping** button
  (pre-fills the Loxone → MQTT add form with that exact topic); an accepted row gets **+ Reject**
  to disable its mapping on the spot if it's misbehaving. A rejected row is a snapshot of what
  happened at the time — once a mapping exists for it, it shows **Pending** instead of staying
  Rejected forever, since Loxone itself never retries the exact same command on its own. A **Send
  test command** form above the table fires an arbitrary token/value at the gateway's own UDP
  listener (the same packet a real Virtual UDP Output would) to see that whole Rejected → add a
  mapping → Pending → send again → Accepted arc play out on demand.
- **System** — everything else worth an audit trail: settings changes, account/role changes,
  scheduled-job results, and any single database query that took 200ms or longer (a symptom worth
  seeing on its own, e.g. slow storage on some self-hosting setups, without needing to reproduce it
  live).
- **Notifications** — every event the Notification Center has ever recorded, filterable the same way
  as the other tabs; see Notification Center above. Its **Source** column links straight to
  whatever the event was actually about, where there's a single entity to land on — a Monitor's own
  detail page for a threshold breach/notify rung, or the Miniservers page with that row's
  diagnostics panel already open for a status/firmware change.

Each line gets a best-effort **Level** badge (info/warning/error), guessed from its own wording
since most sources don't tag lines with a real severity — a scanning aid, not a guarantee.

Every tab has a filter bar: **From**/**To** (date/time range), **Level**, and **Contains** (plain
substring search). Filters combine, live in the URL, and survive the 5-second live refresh; the
table still caps out at 1000 rows even when filtered. **Export .log** on any tab downloads
everything currently retained as plain text, unfiltered.

### Users (MQTT accounts)

Add a username/password/role for a new device — no broker restart needed, changes take effect
immediately. Backed by Mosquitto's dynamic-security plugin rather than a password file, precisely
so this can be managed live from the UI. Change a device's role right in the table, or reset its
password without recreating the account. The gateway's own account (`gateway` by default) can't be
edited or deleted here, since that would lock the gateway itself out of the broker.

With **Per-device MQTT roles** turned on (Settings → MQTT Broker, off by default), the Add form
gains an optional **Device topic prefix** field — filling it in (e.g. `shellies/shellydimmer-Toilet`)
creates (or reuses) a role scoped to just `<prefix>/#` and assigns that instead of the shared
`client` role, so a compromised device credential can't read or write topics belonging to any other
device. Leaving it blank falls back to the Role dropdown, same as when the setting is off.

### Roles

A role is a named set of ACL rules (publish/subscribe permissions on topic patterns); a user is
assigned one or more roles. Out of the box, `client` has full publish/subscribe on every topic
(`#`) and `admin` is Mosquitto's own built-in role. Both are protected from *deletion* (the
gateway's bootstrap and every device account depend on them) but their ACL rules can still be
edited like any other role. An existing ACL's type/topic/allow can be changed in place (**Edit**)
instead of removing and re-adding it — Mosquitto's dynamic-security plugin has no native "modify"
command, so this does an add-then-remove behind the scenes when the topic or type actually
changes, ordered so a failed add never leaves a role with neither the old nor the new grant.

### Modules

Administration → Modules: switch whole parts of LoxSuite on or off — the MQTT bridge (the broker itself stops),
Monitor & dashboards, Loxone logs, the AI assistant, Energy, Vehicles, Smart charging, OCPP & charging costs, KNX (beta) and
the Energy manager. What is off disappears from the menu, its notification triggers and access-role areas; its
data stays. Per module: a status with a setup checklist, an export (zip) and *Remove data*.

### Languages & display

The whole interface is translatable; **Dutch** ships with LoxSuite. Administration → Languages adds languages and
picks the default; each user can choose their own (Profile). The **Translations** tab under Administration (its own access right)
translates every text in the app, per module, with progress; translations are kept in the database and can be
exported/imported. Language, **24-hour or 12-hour clock** and **time zone** are set under Administration → Settings →
Display; dates and numbers follow the chosen language.

### Settings

- **Broker connection** — host/port/username/password/TLS the gateway itself uses to connect to
  MQTT. Defaults to the bundled Mosquitto process running in the same container, but can point at
  any external broker; saving reconnects immediately. The `MQTT_URL`/`MQTT_USERNAME`/`MQTT_PASSWORD`
  environment variables only seed this setting on the very first start.
- The bundled broker also listens for **MQTT over WebSocket** on port `9001` (`ws://<gateway-host>:9001`),
  alongside plain MQTT on `1883` — same accounts, roles, and ACLs either way, for browser-based MQTT
  clients/dashboards that can't open a raw TCP socket. Only written into a genuinely fresh
  `mosquitto.conf` (an empty `Mosquitto Config` volume) the same way the rest of that file is —
  add `listener 9001` / `protocol websockets` to an existing one yourself to pick it up on upgrade.
- **Auto-create Loxone → MQTT mappings** — off by default. When enabled, a call to
  `/api/loxone-in/<anything>` that doesn't match an existing token is treated as a literal MQTT
  topic and a new passthrough mapping is created on the spot instead of returning 404. Convenient
  for wiring up Loxone quickly, but it means any string reaching that endpoint becomes a real
  topic — leave it off unless you specifically want that.
- **Per-device MQTT roles** — off by default; see Users (MQTT accounts) above. When enabled, adding
  a device account with a topic prefix filled in scopes its role to just that device's own topics
  instead of the shared `client` role.
- **Miniservers check interval** — how often every configured Miniserver is re-checked for
  reachability, firmware version, and diagnostics (default 60s, 10s minimum). Takes effect on the
  very next check, no gateway restart needed.

### Administration & Access Roles

**Administration** opens on a home page with tiles in five groups: *Access* (Users, Access Roles, Security),
*System* (General, Settings, Modules, Backups, Languages, Translations), *Notifications*, *Energy & charging* and
*AI & integrations* (AI Assistant, MCP). Every tile has a live status line — the last backup, geo-blocking and
SSO, MCP and its tokens, the version — and whatever needs attention is listed on top. The search field filters
the tiles and finds a setting on its page. On a part's page, the other parts of its group are chips above the
content, with *All parts* for the rest.

Most parts are visible only to users whose Access Role has **Administrator** checked; Settings, Energy &
charging and Translations follow their own access rights, and such a user sees the home page with just those tiles:

- **General** — re-run the guided first-run setup wizard any time: admin password, timezone,
  Miniserver, MQTT broker connection, SSO, backups, and notifications, each step skippable and
  each with a **Test** button where a live connection makes sense (Miniserver, MQTT, notification
  channel). Re-running doesn't undo anything already configured — every step is pre-filled with
  whatever's currently set, and a step's badge only gets a checkmark once you've actually gone
  through it (Skip or a real save).
- **Users** — every web UI account (distinct from **Users (MQTT accounts)** above, which is about
  IoT devices connecting to the broker). Add a local account, change anyone's Access Role, reset a
  local user's password, or delete an account. The gateway always keeps at least one administrator
  — deleting, demoting, or reassigning the last remaining admin is blocked with an error.
- **Access Roles** — named permission sets. Each role has a fixed matrix of one **view**/**edit**
  pair per page in the app (Monitor, Miniservers, MQTT Users, Settings, and so on), plus a separate
  matrix underneath for the four Logs tabs specifically (a role can be trusted with the System log
  without also seeing the MQTT broker log) — a **None** button clears every log checkbox in one
  click instead of unchecking each individually. An **Administrator** role bypasses the matrix
  entirely and always has full access — that flag is separate from the matrix so a role can never
  grant itself more power through it. A page a role has no rights to at all doesn't appear in its
  nav either, not just blocked on request; the server enforces every request regardless of what the
  UI shows.
- **Backups** — schedule (a standard 5-field cron expression) or manually trigger a zip of the
  gateway's own SQLite database and, optionally, Mosquitto's dynamic-security/broker config, with a
  **Keep last** retention count so it can run indefinitely without slowly filling the disk. An
  optional **offsite copy (rclone)** step additionally pushes every backup to any of rclone's 70+
  supported storage backends right after it's created — **S3-compatible** (AWS S3, MinIO, Wasabi,
  DigitalOcean Spaces, Cloudflare R2, ...), **SFTP**, **WebDAV** (Nextcloud, ownCloud, ...), and
  **Backblaze B2** each get a plain field-by-field form that builds the underlying `rclone.conf`
  for you (passwords obscured via rclone's own `rclone obscure`, never stored in plain text) —
  pasting a hand-written `rclone.conf` (any of rclone's 70+ backends, not just these four) is still
  there as the general-purpose option.
- **Notifications** — alert rules for a Monitor crossing a threshold, a Miniserver or MQTT client
  going online/offline, a backup failing, a Miniserver's firmware changing, or a newer LoxSuite
  release becoming available, sent through
  [Apprise](https://github.com/caronc/apprise) to Teams, Slack, Telegram, Email, or 100+ other
  services. **Channels** (a name plus one Apprise URL) and **Rules** (which event, and which
  channel(s) it fires to) are kept as two separate, reusable lists. A channel's **Service** picker
  offers **Email (SMTP)**, **Telegram**, **Slack**, **Microsoft Teams**, and **Discord** — paste
  the webhook URL/bot token/SMTP details the service itself gives you and the actual Apprise URL is
  built for you, with a live preview before saving; **Custom (Apprise URL)** still takes any raw
  Apprise URL directly, for the 100+ services without their own form here. Every user can *also* set
  up their own, entirely independent notifications — see Profile below.
- **Security** — the login page's rate limit (max attempts and time window), and **Single Sign-On**:
  connect a self-hosted [Pocket ID](https://pocket-id.org) instance so people can log in with it
  *alongside* (not instead of) the existing username/password login. The first sign-in via Pocket ID
  auto-creates an account with a configurable default Access Role. When creating the OIDC client in
  Pocket ID, set the **Callback URL** to `http://<gateway-host>:5582/auth/sso/callback` (shown on
  this page) and, if you want LoxSuite to appear as a launchable app on the Pocket ID home screen,
  set the **Client Launch URL** ("User URL") to `http://<gateway-host>:5582/`.

<table>
<tr>
<td width="50%">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/backup-dark.png">
  <img src="docs/screenshots/backup-light.png" alt="The Backups admin page with a schedule, a manual backup, and offsite rclone copy">
</picture>

</td>
<td width="50%">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/notifications-dark.png">
  <img src="docs/screenshots/notifications-light.png" alt="The Notifications admin page with a channel and a rule">
</picture>

</td>
</tr>
</table>

*(The Backups screenshot above shows the graphical S3-compatible rclone form; below is the
Notifications page's graphical Discord channel form, both filled in but not yet saved.)*

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/notifications-add-channel-dark.png">
  <img src="docs/screenshots/notifications-add-channel-light.png" alt="The Add channel form with Service set to Discord, a pasted webhook URL, and a live preview of the Apprise URL it will save">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/security-dark.png">
  <img src="docs/screenshots/security-light.png" alt="The Security admin page with the login rate limit and Single Sign-On settings">
</picture>

### Profile

Every logged-in user's own account, in two tabs. **Account**: avatar, display name, email, Access
Role, and sign-in method. Pocket ID (SSO) accounts get their avatar/name/email from Pocket ID
automatically (refreshed on every login); local (username/password) accounts can set a display
name/email themselves and change their password here — SSO accounts have no local password to
change, that's managed by Pocket ID.

**Notifications** is personal, self-service alerting, independent of anything an administrator sets
up: your own [Apprise](https://github.com/caronc/apprise) channel URL (**My channel**), your own
trigger rules (**My rules** — the same trigger types the admin Notifications page offers, but
private to you and needing no admin involvement, always delivered to your own channel), and the
option to subscribe yourself to any of the admin-configured rules too (**Subscriptions**), on top of
whatever channel(s) they already send to.

### Other UI features

- **Per-user table customization** — drag a column header to reorder it, use the **Columns**
  button to show/hide columns (a handful of rarely-needed ones, e.g. Miniservers' Generation/UDP
  port/External URL, start hidden until you turn them on). Stored server-side per logged-in user,
  so it follows you across browsers/devices (not `localStorage`).
- **Remember me** on login keeps a session for 30 days. Sessions live in the same SQLite database
  as everything else, so a remembered login also survives a gateway restart — it isn't just a
  longer cookie on top of an in-memory session.
- **Light/dark theme** toggle in the sidebar, remembered per browser, applied before first paint
  (no flash of the wrong theme).
- **Fold cards away** — every card with a title has a chevron; folded cards show only their title. Remembered
  per device, so phone and PC each keep their own layout.
- **Compact explanations** — long explanations show as one line with ⓘ (hover for the whole text, click to
  unfold); the lightbulb in the top bar shows them all in full. Settings only show the fields that apply to
  the current choice (e.g. the ENTSO-E token only for ENTSO-E).
- An interactive **Help** page (in the sidebar) walks through everything above from inside the app.

## Security

- **CSRF protection** — a synchronizer token, stamped onto every form client-side and checked on
  every state-changing request. Session cookies use `SameSite=Lax` (not `Strict`, which would
  break the Pocket ID SSO redirect callback).
- **Login rate-limiting** — configurable from Administration → Security (default 10 attempts
  per 15 minutes per IP on `/login`).
- **Geo-blocking** — Administration → Security can block, or allow only, visitors from specific
  countries, looked up locally against a free [MaxMind GeoLite2](https://dev.maxmind.com/geoip/geolite2-free-geolocation-data)
  database (your own free MaxMind account downloads and auto-refreshes it — no per-request call to
  a third party, and the database file itself is never bundled or committed, per MaxMind's own
  license). Applies to the whole app on every request, not just the login form. A request from your
  own local network is always exempt, so misconfiguring this can't lock you out from home, and a
  Loxone Miniserver's own callback (always LAN-local in a normal setup) is unaffected either way.
  The page shows how *your* connection is seen right now (a phone network or VPN often comes in
  through another country), says live whether the rule you're editing would lock you out — and
  won't save such a rule without an extra tick — and lists who was refused in the last 24 hours per
  country, with *Let in* to allow one. Until the database is downloaded nobody is refused.
- **Secrets encrypted at rest** — Miniserver passwords, the MQTT broker password, the SSO client
  secret, OCPP backend passwords, and any saved `rclone.conf` are stored encrypted (AES-256-GCM) in `gateway.db`, not
  plain text. The key is derived from `SESSION_SECRET` (see Environment variables below) — **that
  value has to stay the same across restarts**, or these secrets become unreadable (they aren't
  lost, just unrecoverable until you re-enter them). Set it once to a real random value and don't
  change it afterward. If it's ever missing at boot (e.g. a container edit that blanked the field
  out — a known Unraid gotcha, see the Unraid section above), the container log prints an
  unmissable warning rather than silently limping along on an insecure fallback whose only other
  symptoms are confusing, seemingly unrelated errors (MQTT "not authorised", a Miniserver HTTP 403).
  Recovering just means setting a stable value again and re-entering each affected password/secret
  once through the web UI — it doesn't have to be the original value.
- **Emergency password reset** — if you're ever locked out of the web UI, drop a file named
  `reset-password.txt` into the same directory as `gateway.db` (the `Data` volume/path), containing
  just the affected username. On the next boot, that account gets a fresh random password (printed
  once to the container's own log, then the file is deleted), and every existing session is signed
  out. Needs the same filesystem access restoring the database from a backup already does — this
  doesn't add a new way in, just a safer one than editing the SQLite file by hand.
- The web UI itself has no built-in TLS. If you expose it beyond a trusted LAN, put a
  TLS-terminating reverse proxy (Caddy, nginx, Traefik, ...) in front of it.

## Known scope limitations

- **No 32-bit ARM (`armv7`) image** — the published image is `linux/amd64` + `linux/arm64` only, so
  it works on a 64-bit-OS Raspberry Pi 3B+/4/5 (see "Running on a Raspberry Pi / DietPi" above) but
  not on an older/32-bit install. Node and Alpine both still technically support armv7, but with
  less consistent long-term maintenance than arm64, and every Pi capable of running this comfortably
  already defaults to a 64-bit OS today — not worth roughly doubling every build's (already
  QEMU-emulated) compile time for.
- No autocomplete for a brand-new Virtual Input name — see the Miniservers section above (the
  mapping form does suggest names you've already used elsewhere).
- MQTT device accounts share one `client` role with access to every topic by default; per-device
  topic restriction is opt-in (**Per-device MQTT roles** in Settings, see Users (MQTT accounts)
  above), not automatic for accounts already created before turning it on.
- **KNX module (beta)**: KNX *routing* has not been verified on real hardware yet (it needs host networking and an
  IP router that forwards group telegrams to IP). Against a real gateway (MDT IP Router Secure) KNX IP Secure over a
  TCP tunnel is verified, with a tunnel user ID + password and with a keyring; plain (non-secure) UDP and TCP
  tunnelling only against a simulated gateway, and not through a Docker bridge. Data Secure group addresses have
  not been tested, and they do not work over a UDP tunnel. There is no direct ETS sync — export the group addresses
  from ETS and import them.

## Data and persistence

- Mosquitto data/logs and its dynamic-security state live in Docker volumes / `./mosquitto/config`.
- By default, all mappings, Miniserver configuration, users, and sessions live in one SQLite file
  at `./data/gateway.db` (bind-mounted, so it's easy to back up). No setup required — this is the
  default for a reason and is fine for the vast majority of installs.
- **Optional: external PostgreSQL or MySQL/MariaDB.** If you'd rather point LoxSuite at a database
  server you already run (e.g. alongside other self-hosted services), set `DB_BACKEND=postgres` or
  `DB_BACKEND=mysql` (works against MySQL or MariaDB servers alike) and either `DATABASE_URL` or
  the discrete `DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_PASSWORD` vars in `.env` — see the
  commented-out example in `.env.example` (`docker-compose.yml` itself passes all of these through
  automatically, no editing it directly required). This is read once at boot (restart required to
  change), not a live Settings-page toggle. Administration → General shows which backend is
  active. **Recommended for larger installations** — many Monitors polled often, a long retention
  window, a busy Loxone Commands log — since SQLite is a single local file with no concurrent-
  writer support of its own; Postgres/MySQL handle that write load better.
  - **Moving an existing SQLite install over**: `docker compose exec loxsuite node
    src/db/transfer.js --from-sqlite /data/gateway.db --to "$DATABASE_URL" [--backend mysql]`
    builds the schema on the target, copies every table over, and resets the target's own
    sequences/AUTO_INCREMENT counters afterward. Run it with `--dry-run` first to see a row-count
    report and check for orphaned rows (SQLite never enforced foreign keys the way a real server
    does) without touching the target at all; `--prune-orphans` skips any such rows instead of
    aborting. Requires the target database to already exist and be empty (or pass `--force` to
    overwrite one this tool already populated).
  - **Backups/restore** work the same either way from the Backups page — a SQLite install backs up
    via an online file copy, Postgres via `pg_dump`/`pg_restore`, MySQL/MariaDB via
    `mysqldump`/`mysql`; a backup made under one backend can't be restored into an install running
    a different one (use the transfer tool instead).
- The KNX module adds the tables `knx_gateways` and `knx_group_addresses` — configuration only. Telegrams (the bus
  monitor) and last values live in memory and as retained MQTT messages; nothing is written to the database per
  telegram.
- Common Commands/Data device templates (built-in examples plus any of your own) live as plain
  `.json`/`.xml` files under `./device-templates` — see that folder's own `README.md`.

## Environment variables

| Variable | Purpose |
|---|---|
| `MQTT_USERNAME` / `MQTT_PASSWORD` | Account the gateway itself connects to the broker with. Created automatically on first boot. |
| `MQTT_ADMIN_USERNAME` / `MQTT_ADMIN_PASSWORD` | Break-glass dynamic-security admin account, used once on first boot to bootstrap the `client` role and the gateway's own account. Keep the password somewhere safe. |
| `SESSION_SECRET` | Random long string used to sign session cookies *and* to derive the key that encrypts Miniserver/MQTT/SSO/rclone secrets at rest — set it once, keep it the same afterward (see Security above). |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Web UI admin account, created on first boot if the `users` table is empty. |
| `DB_PATH` | SQLite database path (set in `docker-compose.yml`, rarely needs changing). Ignored unless `DB_BACKEND=sqlite`. |
| `DB_BACKEND` | `sqlite` (default), `postgres`, or `mysql` (works against MySQL or MariaDB servers alike) — see Data and persistence above. |
| `DATABASE_URL` | Connection URL (`postgres://user:pass@host:5432/db` or `mysql://user:pass@host:3306/db`), only used when `DB_BACKEND` is `postgres`/`mysql`. Alternative to the discrete `DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_PASSWORD` vars below. |
| `DB_HOST` / `DB_PORT` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` | Discrete Postgres/MySQL connection settings, used if `DATABASE_URL` isn't set. |
| `DB_SSL` | `false` (default), `require`, or `verify-full` — Postgres/MySQL TLS mode. |
| `DB_POOL_MAX` / `DB_CONNECT_TIMEOUT_MS` / `DB_CONNECT_RETRIES` | Postgres/MySQL connection pool size and boot-time connectivity retry/backoff settings. |
| `LOXONE_UDP_PORT` | UDP port the gateway listens on for Loxone → MQTT UDP mappings (default 11884). |
| `DEVICE_TEMPLATES_PATH` | Directory the gateway reads Common Commands/Data device template files from at startup (set in `docker-compose.yml`, rarely needs changing). |

## Security notes

- Change `SESSION_SECRET`, `ADMIN_PASSWORD`, `MQTT_PASSWORD`, and `MQTT_ADMIN_PASSWORD` in `.env`
  before exposing this beyond your local network.
- `/api/loxone-in/:token` has no login by design (the Miniserver can't hold a session) — its
  security is the unpredictable per-mapping token, not authentication.
