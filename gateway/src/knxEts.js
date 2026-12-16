// KNX module: reading an ETS group address export (ETS > Export group addresses) as XML or CSV.
// Built tolerantly because the layout differs between ETS versions and nobody has a test project
// at hand: columns/elements are found by their NAME, not their position; the separator (; , or tab),
// quotes and a BOM are handled; rows that are not a group address (the "1/-/-" main group lines) are
// skipped. Pure: text in, { format, entries, skipped, withoutDpt } out.
//
//   entries: [{ address: '1/2/3', name, dpt: '9.001' | '1' | null, description }]
//   skipped: [{ line, reason }]   (what could not be used, for the result message)
const { XMLParser } = require('fast-xml-parser');
const { normalizeGroupAddress, normalizeDpt } = require('./knxHelpers');

const stripBom = (s) => String(s ?? '').replace(/^﻿/, '');

// ------------------------------------------------------------------ CSV

// The separator that fits the header line best, counted outside quotes: ';' , or tab.
function detectSeparator(text) {
  const head = text.split(/\r?\n/).find((l) => l.trim() !== '') || '';
  const count = { ';': 0, ',': 0, '\t': 0 };
  let quoted = false;
  for (const ch of head) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in count) count[ch] += 1;
  }
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ';';
}

// RFC-4180-ish: quoted fields, "" as an escaped quote, newlines inside quotes.
function parseCsv(text, sep) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = stripBom(text);
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 1; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (h) => String(h ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
const isNumeric = (v) => /^[\d\s/.,-]*$/.test(String(v ?? ''));

function parseEtsCsv(text) {
  const sep = detectSeparator(stripBom(text));
  const rows = parseCsv(text, sep);
  if (!rows.length) return { format: 'csv', entries: [], skipped: [], withoutDpt: 0, error: 'The file is empty.' };
  // The header row: the first row that has an address column.
  let headerIndex = rows.findIndex((r) => r.some((c) => /^(address|adres|adresse|group address|groupaddress|ga|groepsadres|gruppenadresse)$/.test(norm(c))));
  if (headerIndex < 0) headerIndex = 0;
  const header = rows[headerIndex].map(norm);
  const col = (...tests) => header.findIndex((h) => tests.some((t) => (t instanceof RegExp ? t.test(h) : h === t)));
  const iAddress = col(/^(address|adres|adresse|group address|groupaddress|ga|groepsadres|gruppenadresse)$/);
  if (iAddress < 0) return parseHeaderlessCsv(rows);
  const iDpt = col(/dpt|datapoint|datenpunkt|datapunt/);
  const iName = col('name', 'group name', 'groupname', 'groepsnaam', 'gruppenname', 'naam');
  const iDesc = col('description', 'omschrijving', 'beschreibung', 'comment');
  // ETS5/6: the names sit in Main / Middle / Sub (the last level is the address's own name).
  const nameCols = ['sub', 'middle', 'main', 'sub group', 'middle group', 'main group'].map((n) => header.indexOf(n)).filter((i) => i >= 0);
  const entries = [];
  const skipped = [];
  let withoutDpt = 0;
  for (let r = headerIndex + 1; r < rows.length; r += 1) {
    const row = rows[r];
    const rawAddress = String(row[iAddress] ?? '').trim();
    if (!rawAddress) continue;
    const address = normalizeGroupAddress(rawAddress);
    if (!address) {
      // "1/-/-" and "1/1/-" are group lines, not addresses: no message for those
      if (!/-/.test(rawAddress)) skipped.push({ line: r + 1, reason: `"${rawAddress.slice(0, 30)}" is not a group address` });
      continue;
    }
    let name = iName >= 0 ? String(row[iName] ?? '').trim() : '';
    if (!name) {
      for (const i of nameCols) { const v = String(row[i] ?? '').trim(); if (v && !isNumeric(v)) { name = v; break; } }
    }
    const description = iDesc >= 0 ? String(row[iDesc] ?? '').trim() : '';
    if (!name) name = description;
    let dpt = null;
    if (iDpt >= 0) dpt = firstDpt(row[iDpt]);
    if (!dpt) withoutDpt += 1;
    entries.push({ address, name, dpt, description });
  }
  return { format: 'csv', entries, skipped, withoutDpt };
}

// ETS6 exports without a header row (its default): the address column is the one where most rows hold a group
// address (x/y/z; the group lines x/-/- and x/y/- do not count), the DPT column the one with DPST-/DPT- values.
// The name is the last non-empty cell before the address: the Name column of format "1/1", the sub group of
// format "3/1" (Main; Middle; Sub; Address; ...).
const GA_CELL = /^\d{1,2}\/\d{1,4}(\/\d{1,3})?$/;
const DPT_CELL = /^(DPST-\d+-\d+|DPT-\d+|\d+\.\d{3})\b/i;

function parseHeaderlessCsv(rows) {
  const width = Math.max(...rows.map((r) => r.length));
  const countCol = (test) => {
    const counts = new Array(width).fill(0);
    for (const row of rows) row.forEach((c, i) => { if (test(String(c ?? '').trim())) counts[i] += 1; });
    const best = Math.max(...counts);
    return best > 0 ? counts.indexOf(best) : -1;
  };
  const iAddress = countCol((v) => GA_CELL.test(v) && !!normalizeGroupAddress(v));
  if (iAddress < 0) return { format: 'csv', entries: [], skipped: [], withoutDpt: 0, error: 'No group addresses found in that file. Export the group addresses from ETS as CSV (with or without a header row).' };
  const iDpt = countCol((v) => DPT_CELL.test(v));
  const entries = [];
  const skipped = [];
  let withoutDpt = 0;
  rows.forEach((row, r) => {
    const rawAddress = String(row[iAddress] ?? '').trim();
    if (!rawAddress) return;
    const address = GA_CELL.test(rawAddress) ? normalizeGroupAddress(rawAddress) : null;
    if (!address) {
      if (!/-/.test(rawAddress)) skipped.push({ line: r + 1, reason: `"${rawAddress.slice(0, 30)}" is not a group address` });
      return;
    }
    let name = '';
    for (let i = iAddress - 1; i >= 0; i -= 1) { const v = String(row[i] ?? '').trim(); if (v) { name = v; break; } }
    const dpt = iDpt >= 0 ? firstDpt(row[iDpt]) : null;
    if (!dpt) withoutDpt += 1;
    entries.push({ address, name, dpt, description: '' });
  });
  return { format: 'csv', entries, skipped, withoutDpt };
}

// 'DPST-9-1', 'DPST-1-1 DPT-1', '9.001', '' -> the first usable DPT in canonical form, or null.
function firstDpt(value) {
  for (const part of String(value ?? '').split(/[\s,;|]+/)) {
    const d = normalizeDpt(part);
    if (d) return d;
  }
  return null;
}

// ------------------------------------------------------------------ XML

const xml = new XMLParser({ removeNSPrefix: true, ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, parseAttributeValue: false, trimValues: true });

// The text of a field that may be an attribute (Address="1/2/3") or a child element (<Address>1/2/3</Address>).
function field(node, ...names) {
  for (const n of names) {
    for (const key of [`@_${n}`, n]) {
      const v = node[key];
      if (typeof v === 'string' && v.trim() !== '') return v.trim();
      if (v && typeof v === 'object' && typeof v['#text'] === 'string') return v['#text'].trim();
    }
  }
  return '';
}

function parseEtsXml(text) {
  let doc;
  try { doc = xml.parse(stripBom(text)); } catch (e) { return { format: 'xml', entries: [], skipped: [], withoutDpt: 0, error: `The XML could not be read: ${e.message}` }; }
  const entries = [];
  const skipped = [];
  let withoutDpt = 0;
  let seen = 0;
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    for (const [key, val] of Object.entries(node)) {
      if (key.startsWith('@_') || key === '#text') continue;
      if (key === 'GroupAddress') {
        for (const item of [].concat(val)) {
          if (!item || typeof item !== 'object') continue;
          seen += 1;
          const rawAddress = field(item, 'Address');
          const address = normalizeGroupAddress(rawAddress);
          if (!address) { skipped.push({ line: seen, reason: `"${rawAddress.slice(0, 30)}" is not a group address` }); continue; }
          const dpt = firstDpt(field(item, 'DPTs', 'DPT', 'DatapointType', 'DataPointType'));
          if (!dpt) withoutDpt += 1;
          const description = field(item, 'Description');
          entries.push({ address, name: field(item, 'Name') || description, dpt, description });
        }
      } else walk(val);
    }
  };
  walk(doc);
  if (!seen) return { format: 'xml', entries: [], skipped: [], withoutDpt: 0, error: 'No <GroupAddress> elements found. Export the group addresses from ETS as XML.' };
  return { format: 'xml', entries, skipped, withoutDpt };
}

// ------------------------------------------------------------------ entry point

// File text -> result. XML when it starts with '<', else CSV. The last entry wins for a repeated address.
function parseEtsExport(text) {
  const s = stripBom(text).trim();
  if (!s) return { format: null, entries: [], skipped: [], withoutDpt: 0, error: 'The file is empty.' };
  const result = s.startsWith('<') ? parseEtsXml(s) : parseEtsCsv(s);
  const byAddress = new Map();
  for (const e of result.entries) byAddress.set(e.address, e);
  const entries = [...byAddress.values()];
  return { ...result, entries, withoutDpt: entries.filter((e) => !e.dpt).length };
}

module.exports = { parseEtsExport, parseEtsCsv, parseEtsXml, parseCsv, detectSeparator, firstDpt };
