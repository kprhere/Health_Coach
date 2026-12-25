// ============================================================
// healthPull.js - automatic steps and calories from Apple Health.
// A web app cannot read Apple Health, and a link opened by Shortcuts lands in
// Safari, whose storage is separate from the Home Screen app. So the iPhone
// saves each day's totals to the user's own sync worker and the app collects
// them when it opens. Two senders are supported:
//   - the Recomp Health iPhone app (ios/), which encrypts with the backup's key
//   - an Apple Shortcut, which cannot encrypt, so its totals are readable in
//     the user's own Cloudflare account
//
// It uses the worker's existing PUT /sync/:id with one id per day, so the
// worker needs no change. The id comes from the passphrase, is not guessable,
// and differs from the backup's id.
// ============================================================
import { parseHealthParams } from './helpers.js';
import { decryptJSON, deriveSync, sha256Hex } from './sync.js';

// These only grow during a day, so a lower reading is a partial one.
const DAY_TOTALS = ['steps', 'activeCal', 'basalCal'];

// Strict https:// worker origin check: blocks cleartext http://, embedded
// credentials, query strings and fragments before any sync id is derived/sent.
export function normalizeHealthUrl(url) {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch { throw new Error('Sync URL must start with https://'); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Sync URL must be a plain https:// address');
  }
  const path = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${path}`;
}

export function isValidHealthUrl(url) {
  try { normalizeHealthUrl(url); return true; } catch { return false; }
}

// Wait for initial cloud hydration when Auto-sync is on, so an unhydrated
// device cannot overwrite a newer manual watch correction from another device.
export const canCollectHealth = (settings, syncPhase) => !!(
  settings && settings.healthAuto && isValidHealthUrl(settings.syncUrl)
  && (!settings.syncAuto || ['hydrated', 'synced'].includes(syncPhase))
);

// Everything of the address except the date the Shortcut adds at the end.
export async function healthPrefix(url, passphrase) {
  const base = normalizeHealthUrl(url);
  const id = (await sha256Hex(`${passphrase}|acp-health-id|v1`)).slice(0, 40);
  return `${base}/sync/${id}-`;
}

// Shortcuts may add thousands commas or a unit: "9,412 count" -> 9412.
function cleanNumbers(text) {
  const params = new URLSearchParams(text);
  for (const [key, value] of [...params]) {
    if (key === 'date') continue;
    const match = value.trim().match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*(?:counts?|steps?|kcal|cal|bpm|ms|hours?|h))?$/i);
    if (match) params.set(key, match[1].replace(/,/g, ''));
    else params.delete(key);
  }
  return params.toString();
}

// "date=2026-12-23&steps=9412" -> { date, patch }, or null if nothing is usable.
function parseDay(raw) {
  const parsed = parseHealthParams(cleanNumbers(raw));
  if (!parsed || new URLSearchParams(raw).get('date') !== parsed.date) return null;
  const patch = { ...parsed.patch };
  DAY_TOTALS.forEach((key) => { if (key in patch) patch[key] = String(Math.round(Number(patch[key]))); });
  return { date: parsed.date, patch };
}

// Returns [{ date, raw, patch }] for the days that have usable numbers.
// Throws only when no day at all could be read (offline, wrong address).
export async function fetchHealthDays(url, passphrase, dates, options) {
  return (await fetchHealthReport(url, passphrase, dates, options)).days;
}

export async function fetchHealthReport(url, passphrase, dates, optionsOrSignal = {}) {
  const isSignal = optionsOrSignal && typeof optionsOrSignal.aborted === 'boolean';
  const signal = isSignal ? optionsOrSignal : (optionsOrSignal?.signal ?? AbortSignal.timeout(15000));
  const allowPlaintext = !isSignal && !!optionsOrSignal?.allowPlaintext;
  const prefix = await healthPrefix(url, passphrase);
  const { key } = await deriveSync(passphrase);
  let responses = 0;
  const results = await Promise.allSettled(dates.map(async (date) => {
    const res = await fetch(`${prefix}${date}`, { cache: 'no-store', redirect: 'error', signal });
    if (!res.ok) throw new Error(`server ${res.status}`);
    const { cipher, found } = await res.json();
    responses++;
    if (found === false) return null;
    if (typeof cipher !== 'string') throw new Error('Missing Apple Health payload');
    // raw is always the readable text: ciphertext differs on every upload, so
    // comparing it would make old totals look new. Plaintext Shortcut payloads
    // are rejected unless explicitly opted in so they cannot silently downgrade
    // encrypted Recomp Health uploads.
    const raw = (allowPlaintext && cipher.startsWith('date=')) ? cipher : await decryptJSON(key, cipher);
    if (typeof raw !== 'string') throw new Error('Invalid Apple Health payload');
    const day = parseDay(raw);
    if (!day || day.date !== date) throw new Error('Invalid Apple Health day');
    return { ...day, raw };
  }));
  if (dates.length && !responses) throw results[0].reason;
  return {
    days: results.map((r) => r.value).filter(Boolean),
    failed: results.filter((r) => r.status === 'rejected').length,
  };
}

// Merges uploads into the watch logs. Only values that changed since the last
// upload are applied, so a value the user corrects by hand stays until the
// phone sends a different one.
export function applyHealthDays(state, days, at = Date.now()) {
  const watchLogs = { ...state.watchLogs };
  let newest;
  for (const { date, raw, patch } of days) {
    const old = watchLogs[date] || {};
    if (old.autoRaw === raw) continue;
    const seen = (old.autoRaw && parseDay(old.autoRaw)?.patch) || {};
    const changed = Object.fromEntries(Object.entries(patch).filter(([key, value]) => seen[key] !== value));
    if (!Object.keys(changed).length) continue;
    // One field keeps the complete baseline together during cross-device merges.
    // A partial upload must not erase the previous reading for an omitted field.
    const autoRaw = new URLSearchParams({ date, ...seen, ...patch }).toString();
    const next = { ...old, ...changed, autoRaw };
    DAY_TOTALS.forEach((key) => { if (Number(old[key]) > Number(next[key])) next[key] = old[key]; });
    watchLogs[date] = next;
    if (!newest || date > newest.date) newest = { date, patch: changed };
  }
  if (!newest) return state;
  const fields = Object.keys(newest.patch);
  return { ...state, watchLogs, lastHealthSync: { at, date: newest.date, count: fields.length, fields } };
}
