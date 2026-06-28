/**
 * Shared in-memory store backed by data/alerts.json.
 * Indicators are persisted per-file under data/indicators/<name>.json.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';

const __dir = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dir, '..', 'data');
const ALERTS_FILE = join(DATA_DIR, 'alerts.json');
const INDICATORS_DIR = join(DATA_DIR, 'indicators');

// ── bootstrap ────────────────────────────────────────────────────────────────

/** @type {Alert[]} */
let alerts = [];

export function initStore() {
  mkdirSync(INDICATORS_DIR, { recursive: true });
  if (!existsSync(ALERTS_FILE)) writeFileSync(ALERTS_FILE, '[]', 'utf8');
  try {
    alerts = JSON.parse(readFileSync(ALERTS_FILE, 'utf8'));
  } catch {
    alerts = [];
  }
  console.error(`[store] loaded ${alerts.length} alert(s) from disk`);
}

// ── alerts ───────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Alert
 * @property {string} id
 * @property {string} symbol
 * @property {string} time
 * @property {string} interval
 * @property {number} price
 * @property {string} [strategy]
 * @property {Record<string,unknown>} [extra]
 * @property {string} receivedAt
 */

/** Validate, normalise and persist an incoming webhook payload. */
export function addAlert(raw) {
  const { symbol, time, interval, price, strategy, ...rest } = raw;

  if (!symbol || !time || !interval || price == null) {
    throw new Error('Missing required field: symbol, time, interval, price');
  }

  /** @type {Alert} */
  const alert = {
    id: randomUUID(),
    symbol: String(symbol).toUpperCase(),
    time: String(time),
    interval: String(interval),
    price: Number(price),
    strategy: strategy ? String(strategy) : undefined,
    extra: Object.keys(rest).length ? rest : undefined,
    receivedAt: new Date().toISOString(),
  };

  alerts.unshift(alert); // newest first
  _persistAlerts();
  return alert;
}

/**
 * @param {{ limit?: number, symbol?: string }} opts
 */
export function listAlerts({ limit = 20, symbol } = {}) {
  const cap = Math.min(Number(limit) || 20, 100);
  let results = alerts;
  if (symbol) {
    const s = String(symbol).toUpperCase();
    results = results.filter((a) => a.symbol === s);
  }
  return results.slice(0, cap);
}

/** @param {string} id */
export function getAlert(id) {
  return alerts.find((a) => a.id === id) ?? null;
}

function _persistAlerts() {
  try {
    writeFileSync(ALERTS_FILE, JSON.stringify(alerts, null, 2), 'utf8');
  } catch (err) {
    console.error('[store] failed to write alerts.json', err.message);
  }
}

// ── indicators ───────────────────────────────────────────────────────────────

/**
 * @typedef {Object} IndicatorSpec
 * @property {string} name
 * @property {string} symbol
 * @property {string} interval
 * @property {Record<string,unknown>} params
 * @property {string} [notes]
 * @property {string} savedAt
 */

/** Sanitise a name into a safe filename slug. */
function safeName(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 80);
}

/** @param {Omit<IndicatorSpec,'savedAt'>} spec */
export function saveIndicatorSpec(spec) {
  const slug = safeName(spec.name);
  const file = join(INDICATORS_DIR, `${slug}.json`);
  const data = { ...spec, savedAt: new Date().toISOString() };
  writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  return { slug, file: `data/indicators/${slug}.json`, spec: data };
}

export function readAllIndicatorSpecs() {
  if (!existsSync(INDICATORS_DIR)) return [];
  return readdirSync(INDICATORS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(INDICATORS_DIR, f), 'utf8'));
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
