// KNX module (beta): one or more KNX IP gateways/routers, and the group addresses LoxSuite maps to
// MQTT topics (see knx.js).
//   knx_gateways         one row per gateway. mode: 'tunnel_udp' | 'tunnel_tcp' | 'routing'. `host` is the
//                        gateway's IP (for routing: the multicast address, normally 224.0.23.12), `port`
//                        3671 unless changed. `physical_address` = our own individual address on the bus
//                        (required for routing; for secure tunnelling the tunnel's address from ETS).
//                        `slug` is the gateway's part of the MQTT topics (loxsuite/knx/<slug>/...).
//                        KNX Secure settings (tunnel user id + password, the ETS keyring file and its
//                        password) are stored encrypted via secretCrypto, like every other secret; they are
//                        never shown again in the UI, never exported and never logged.
//   knx_group_addresses  the group addresses of a gateway: `address` 'main/middle/sub', `dpt` (e.g. '9.001',
//                        '1'), `direction` 'read' (bus -> MQTT only), 'write' (MQTT /set -> bus only) or
//                        'both'. `read_on_start` = send a GroupValueRead after connecting. `custom_topic`
//                        replaces the default MQTT topic loxsuite/knx/<slug>/<main>/<middle>/<sub>.
// No telegram history table on purpose: the bus monitor is an in-memory ring buffer and the last value
// per address lives in memory and as a retained MQTT message (see knx.js).
const { createTableIfMissing, stringOnMysql } = require('../migrationHelpers');
const { setNotificationTriggerTypes, BASE_TRIGGER_TYPES } = require('../notificationTriggerCheck');

const PREVIOUS = [...BASE_TRIGGER_TYPES, 'energy_meter_status', 'charging_plan', 'car_reminder', 'car_climate', 'energy_device', 'energy_config', 'system_check'];

exports.up = async function up(knex) {
  await createTableIfMissing(knex, 'knx_gateways', (t) => {
    t.increments('id');
    t.text('name').notNullable();
    stringOnMysql(t, knex, 'slug', 64).notNullable().unique();
    t.text('mode').notNullable().defaultTo('tunnel_udp');
    t.text('host').notNullable();
    t.integer('port').notNullable().defaultTo(3671);
    t.text('physical_address');
    t.integer('enabled').notNullable().defaultTo(1);
    t.text('tunnel_user_id');
    t.text('tunnel_password');
    t.text('keyring', 'longtext');
    t.text('keyring_name');
    t.text('keyring_password');
    t.text('created_at').notNullable();
    t.text('updated_at');
    t.check('?? IN (?, ?, ?)', ['mode', 'tunnel_udp', 'tunnel_tcp', 'routing'], 'chk_knx_gateways_mode');
  });
  await createTableIfMissing(knex, 'knx_group_addresses', (t) => {
    t.increments('id');
    t.integer('gateway_id').unsigned().notNullable().references('id').inTable('knx_gateways').onDelete('CASCADE');
    stringOnMysql(t, knex, 'address', 16).notNullable();
    t.text('name').notNullable().defaultTo('');
    t.text('dpt');
    t.text('direction').notNullable().defaultTo('read');
    t.integer('read_on_start').notNullable().defaultTo(0);
    t.text('custom_topic');
    t.text('created_at').notNullable();
    t.text('updated_at');
    t.unique(['gateway_id', 'address'], 'uq_knx_group_addresses_gateway_address');
    t.check('?? IN (?, ?, ?)', ['direction', 'read', 'write', 'both'], 'chk_knx_group_addresses_direction');
  });
  // Notification trigger: a KNX gateway offline for more than 5 minutes / back again (knx.js).
  await setTriggerTypes(knex, true);
};

exports.down = async function down(knex) {
  await knex('notification_rules').where({ trigger_type: 'knx_gateway_status' }).del();
  await setTriggerTypes(knex, false);
  await knex.schema.dropTableIfExists('knx_group_addresses');
  await knex.schema.dropTableIfExists('knx_gateways');
};

async function setTriggerTypes(knex, withKnx) {
  await setNotificationTriggerTypes(knex, withKnx ? [...PREVIOUS, 'knx_gateway_status'] : PREVIOUS);
}
